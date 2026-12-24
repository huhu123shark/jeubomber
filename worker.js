import { DurableObject } from 'cloudflare:workers';

// Worker autonome de JeuBomber :
// - Sert les fichiers statiques du jeu via le binding ASSETS
// - Relaie le multijoueur (WebSocket) via un Durable Object par salle
const ROOM_ROUTE_RE = /^\/api\/bomberman\/room\/([A-Z0-9]{4,8})$/;
const MAX_GUEST_MSG_BYTES = 16384;
const MAX_HOST_MSG_BYTES = 65536;

const GAME_LIMITS = {
  defaultMax: 32,
  minPlayers: 2,
  maxPlayers: 32
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return Response.json({ ok: true, game: 'bomberman' });
    }

    const match = ROOM_ROUTE_RE.exec(url.pathname);
    if (match) {
      const upgrade = request.headers.get('Upgrade');
      if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
        return new Response('Expected Upgrade: websocket', { status: 426 });
      }
      if (!env.GAME_ROOMS) {
        return new Response('Room binding unavailable', { status: 503 });
      }
      const code = match[1];
      const id = env.GAME_ROOMS.idFromName(`bomberman:${code}`);
      const stub = env.GAME_ROOMS.get(id);
      return stub.fetch(request);
    }

    if (url.pathname.startsWith('/api/')) {
      return new Response('Not found', { status: 404 });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not found', { status: 404 });
  }
};

export class GameRoom extends DurableObject {
  _getHostWs() {
    const hosts = this.ctx.getWebSockets('host');
    for (const ws of hosts) {
      if (ws.readyState === 1 || ws.readyState === 0) return ws;
    }
    return hosts[0] || null;
  }

  _getGuestWs(peerId) {
    const list = this.ctx.getWebSockets(peerId);
    for (const ws of list) {
      if (ws.readyState === 1 || ws.readyState === 0) return ws;
    }
    return null;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = (url.pathname.split('/').pop() || '');
    const limits = GAME_LIMITS;
    const role = url.searchParams.get('role') === 'host' ? 'host' : 'guest';

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    if (role === 'host') {
      const existingHost = this._getHostWs();
      if (existingHost) {
        this.ctx.acceptWebSocket(server, ['rejected']);
        try {
          server.send(JSON.stringify({
            type: '_ws_error',
            code: 'unavailable-id',
            message: 'Ce code de salle est déjà utilisé. Réessayez.'
          }));
        } catch (e) {}
        try { server.close(1000, 'room-in-use'); } catch (e) {}
        return new Response(null, { status: 101, webSocket: client });
      }

      const rawMax = parseInt(url.searchParams.get('max') || String(limits.defaultMax), 10);
      const maxPlayers = Number.isFinite(rawMax)
        ? Math.max(limits.minPlayers, Math.min(limits.maxPlayers, rawMax))
        : limits.defaultMax;

      this.ctx.acceptWebSocket(server, ['host']);
      server.serializeAttachment({
        role: 'host',
        peerId: 'host',
        maxPlayers,
        locked: false,
        nextGuestSeq: 1
      });
      try {
        server.send(JSON.stringify({ type: '_ws_host_ready', roomCode: code, maxPlayers }));
      } catch (e) {}
      return new Response(null, { status: 101, webSocket: client });
    }

    // Invité
    const hostWs = this._getHostWs();
    if (!hostWs) {
      this.ctx.acceptWebSocket(server, ['rejected']);
      try {
        server.send(JSON.stringify({
          type: '_ws_error',
          code: 'peer-unavailable',
          message: `Aucune salle active avec le code "${code}".`
        }));
      } catch (e) {}
      try { server.close(1000, 'room-unavailable'); } catch (e) {}
      return new Response(null, { status: 101, webSocket: client });
    }

    const hostMeta = hostWs.deserializeAttachment() || { maxPlayers: limits.defaultMax, locked: false, nextGuestSeq: 1 };
    const guests = this.ctx.getWebSockets('guest');
    if (hostMeta.locked || 1 + guests.length >= hostMeta.maxPlayers) {
      const reason = hostMeta.locked
        ? 'La partie a déjà commencé.'
        : `Cette salle est complète (${hostMeta.maxPlayers} joueurs max).`;
      this.ctx.acceptWebSocket(server, ['rejected']);
      try { server.send(JSON.stringify({ type: '_room_full', reason })); } catch (e) {}
      try { server.close(1000, 'room-full'); } catch (e) {}
      return new Response(null, { status: 101, webSocket: client });
    }

    const seq = hostMeta.nextGuestSeq || 1;
    hostMeta.nextGuestSeq = seq + 1;
    hostWs.serializeAttachment(hostMeta);

    const peerId = `g_${seq}`;
    this.ctx.acceptWebSocket(server, ['guest', peerId]);
    server.serializeAttachment({ role: 'guest', peerId });

    try {
      server.send(JSON.stringify({ type: '_ws_guest_open', peerId, roomCode: code }));
    } catch (e) {}
    try {
      hostWs.send(JSON.stringify({ type: '_ws_peer_join', peerId }));
    } catch (e) {}

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, rawMessage) {
    if (typeof rawMessage !== 'string') return;
    const att = ws.deserializeAttachment();
    if (!att || (att.role !== 'host' && att.role !== 'guest')) return;

    const maxBytes = att.role === 'host' ? MAX_HOST_MSG_BYTES : MAX_GUEST_MSG_BYTES;
    if (rawMessage.length > maxBytes) return;

    let msg;
    try {
      msg = JSON.parse(rawMessage);
    } catch (e) {
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

    if (att.role === 'host') {
      if (msg.type === '_ws_lock') {
        att.locked = !!msg.locked;
        ws.serializeAttachment(att);
        return;
      }
      if (msg.type === '_ws_send_to') {
        if (typeof msg.to !== 'string' || !msg.payload) return;
        const target = this._getGuestWs(msg.to);
        if (target) {
          try { target.send(JSON.stringify(msg.payload)); } catch (e) {}
        }
        return;
      }
      if (msg.type === '_ws_broadcast') {
        if (!msg.payload) return;
        const serialized = JSON.stringify(msg.payload);
        const except = typeof msg.except === 'string' ? msg.except : null;
        for (const g of this.ctx.getWebSockets('guest')) {
          const gAtt = g.deserializeAttachment();
          if (except && gAtt && gAtt.peerId === except) continue;
          try { g.send(serialized); } catch (e) {}
        }
        return;
      }
      if (msg.type === '_ws_drop_peer' && typeof msg.peerId === 'string') {
        const target = this._getGuestWs(msg.peerId);
        if (target) {
          try { target.close(1000, 'kicked'); } catch (e) {}
        }
      }
      return;
    }

    // Message invité -> relayé à l'hôte
    const hostWs = this._getHostWs();
    if (!hostWs) {
      try { ws.close(1000, 'host-gone'); } catch (e) {}
      return;
    }
    try {
      hostWs.send(JSON.stringify({ type: '_ws_relay', from: att.peerId, payload: msg }));
    } catch (e) {}
  }

  _handleSocketGone(ws) {
    const att = ws.deserializeAttachment();
    if (!att) return;
    if (att.role === 'guest') {
      const hostWs = this._getHostWs();
      if (hostWs) {
        try {
          hostWs.send(JSON.stringify({ type: '_ws_peer_leave', peerId: att.peerId }));
        } catch (e) {}
      }
      return;
    }
    if (att.role === 'host') {
      for (const g of this.ctx.getWebSockets('guest')) {
        try { g.send(JSON.stringify({ type: '_ws_host_closed' })); } catch (e) {}
        try { g.close(1000, 'host-closed'); } catch (e) {}
      }
    }
  }

  async webSocketClose(ws) {
    this._handleSocketGone(ws);
  }

  async webSocketError(ws) {
    this._handleSocketGone(ws);
  }
}
