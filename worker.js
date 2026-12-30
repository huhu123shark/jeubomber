import { DurableObject } from 'cloudflare:workers';

// Worker autonome de JeuBomber :
// - Sert les fichiers statiques du jeu via le binding ASSETS
// - Relaie le multijoueur (WebSocket) via GameRoom (un Durable Object par salle)
// - Gère l'annuaire des parties publiques + la salle publique 32j par défaut via LobbyDirectory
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
      return Response.json({ ok: true, game: 'bomberman', publicLobby: true });
    }

    // Annuaire des parties publiques
    if (url.pathname.startsWith('/api/bomberman/public')) {
      if (!env.LOBBY_DIRECTORY) {
        return Response.json({ rooms: [], fallback: true });
      }
      const id = env.LOBBY_DIRECTORY.idFromName('global');
      const stub = env.LOBBY_DIRECTORY.get(id);
      return stub.fetch(request);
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

// =========================================================================
// DURABLE OBJECT : ANNUAIRE DES PARTIES PUBLIQUES (LobbyDirectory)
// - Maintient en permanence 1 salle publique par défaut (32 joueurs max).
// - Dès qu'une salle par défaut passe en statut 'playing', une nouvelle est créée.
// - Expose aussi toutes les parties publiques en attente ou en cours.
// =========================================================================
export class LobbyDirectory extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rooms = new Map();
    this.defaultSeq = 1;
    this.loaded = false;
  }

  async _ensureLoaded() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const saved = await this.ctx.storage.get('directory_v1');
      if (saved && typeof saved === 'object') {
        this.defaultSeq = Number(saved.defaultSeq) || 1;
        if (Array.isArray(saved.rooms)) {
          for (const r of saved.rooms) {
            if (r && r.code) this.rooms.set(r.code, r);
          }
        }
      }
    } catch (e) {}
    this._pruneAndEnsureDefault();
  }

  async _persist() {
    try {
      await this.ctx.storage.put('directory_v1', {
        defaultSeq: this.defaultSeq,
        rooms: Array.from(this.rooms.values())
      });
    } catch (e) {}
  }

  _makeDefaultCode(seq) {
    const num = String(seq % 1000).padStart(3, '0');
    return `PUB${num}`;
  }

  _pruneAndEnsureDefault() {
    const now = Date.now();
    // Nettoyer les salles personnalisées inactives (> 30s) ou les parties par défaut finies/inactives
    for (const [code, r] of this.rooms.entries()) {
      const age = now - (r.updatedAt || 0);
      if (r.isDefault && r.status === 'waiting' && (r.players || 0) === 0) {
        // La salle publique par défaut vide reste toujours ouverte
        continue;
      }
      if (r.status === 'playing' && age > 35000) {
        this.rooms.delete(code);
      } else if (r.status === 'waiting' && age > 30000) {
        if (r.isDefault) {
          // Réinitialiser la salle par défaut si son hôte a disparu sans prévenir
          r.players = 0;
          r.hostName = 'Serveur';
          r.updatedAt = now;
        } else {
          this.rooms.delete(code);
        }
      }
    }

    // Vérifier qu'il existe toujours AU MOINS UNE salle par défaut en statut 'waiting'
    let hasOpenDefault = false;
    for (const r of this.rooms.values()) {
      if (r.isDefault && r.status === 'waiting' && (r.players || 0) < (r.maxPlayers || 32)) {
        hasOpenDefault = true;
        break;
      }
    }

    if (!hasOpenDefault) {
      let code = this._makeDefaultCode(this.defaultSeq);
      while (this.rooms.has(code)) {
        this.defaultSeq++;
        code = this._makeDefaultCode(this.defaultSeq);
      }
      const seqLabel = this.defaultSeq;
      this.defaultSeq++;
      const mapPool = ['random_pick', 'classic', 'ice', 'random', 'open', 'cross', 'blackout'];
      const presetPool = ['random', 'classic', 'chaos', 'express', 'tactical'];
      const pickMap = mapPool[Math.floor(Math.random() * mapPool.length)];
      const pickPreset = presetPool[Math.floor(Math.random() * presetPool.length)];
      this.rooms.set(code, {
        code,
        name: `Arène Publique #${seqLabel}`,
        hostName: 'Ouverte à tous',
        isDefault: true,
        status: 'waiting',
        players: 0,
        maxPlayers: 32,
        mapType: pickMap,
        preset: pickPreset,
        setsToWin: 3,
        timeLimit: pickPreset === 'express' ? 35 : (pickPreset === 'chaos' ? 90 : 120),
        createdAt: now,
        updatedAt: now
      });
    }
  }

  async fetch(request) {
    await this._ensureLoaded();
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'GET' && path === '/api/bomberman/public') {
      this._pruneAndEnsureDefault();
      await this._persist();
      const list = Array.from(this.rooms.values()).sort((a, b) => {
        // Salle par défaut en attente toujours en premier, puis en attente, puis en cours
        const scoreA = (a.isDefault && a.status === 'waiting' ? 0 : (a.status === 'waiting' ? 1 : 2));
        const scoreB = (b.isDefault && b.status === 'waiting' ? 0 : (b.status === 'waiting' ? 1 : 2));
        if (scoreA !== scoreB) return scoreA - scoreB;
        return (b.players || 0) - (a.players || 0);
      });
      return Response.json({ ok: true, now: Date.now(), rooms: list });
    }

    if (request.method === 'POST' && path === '/api/bomberman/public/upsert') {
      let body;
      try { body = await request.json(); } catch (e) { return new Response('Bad JSON', { status: 400 }); }
      const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      if (code.length < 4) return new Response('Invalid code', { status: 400 });

      const existing = this.rooms.get(code);
      const isDefault = existing ? !!existing.isDefault : !!body.isDefault;
      const status = body.status === 'playing' ? 'playing' : 'waiting';
      const now = Date.now();

      const validMaps = ['random_pick', 'classic', 'random', 'open', 'cross', 'ice', 'blackout'];
      const validPresets = ['random', 'classic', 'chaos', 'express', 'tactical'];

      const room = {
        code,
        name: String(body.name || (existing && existing.name) || `Salle ${code}`).trim().slice(0, 32) || `Salle ${code}`,
        hostName: String(body.hostName || (existing && existing.hostName) || 'Hôte').trim().slice(0, 16) || 'Hôte',
        isDefault,
        status,
        players: Math.max(0, Math.min(32, Number(body.players) | 0)),
        maxPlayers: Math.max(2, Math.min(32, Number(body.maxPlayers) || (existing && existing.maxPlayers) || 32)),
        mapType: validMaps.includes(body.mapType) ? body.mapType : (existing ? existing.mapType : 'random_pick'),
        preset: validPresets.includes(body.preset) ? body.preset : (existing ? existing.preset : 'random'),
        setsToWin: Math.max(1, Math.min(5, Number(body.setsToWin) || 3)),
        timeLimit: Math.max(20, Math.min(300, Number(body.timeLimit) || 120)),
        createdAt: existing ? existing.createdAt : now,
        updatedAt: now
      };
      this.rooms.set(code, room);

      // Si une salle par défaut passe en cours, une nouvelle salle par défaut 32j s'ouvre aussitôt !
      this._pruneAndEnsureDefault();
      await this._persist();
      return Response.json({ ok: true, room });
    }

    if (request.method === 'POST' && path === '/api/bomberman/public/remove') {
      let body;
      try { body = await request.json(); } catch (e) { return new Response('Bad JSON', { status: 400 }); }
      const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      const existing = this.rooms.get(code);
      if (existing) {
        if (existing.isDefault && existing.status === 'waiting') {
          existing.players = 0;
          existing.hostName = 'Ouverte à tous';
          existing.updatedAt = Date.now();
        } else {
          this.rooms.delete(code);
        }
      }
      this._pruneAndEnsureDefault();
      await this._persist();
      return Response.json({ ok: true });
    }

    return new Response('Not found', { status: 404 });
  }
}

// =========================================================================
// DURABLE OBJECT : RELAIS WEBSOCKET DE SALLE (GameRoom)
// Supporte role=host, role=guest, et role=auto (devient hôte si salle vide,
// sinon invité — idéal pour la salle publique 32j toujours ouverte !)
// =========================================================================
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
    const requestedRole = url.searchParams.get('role') || 'guest';

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const existingHost = this._getHostWs();
    const effectiveRole = requestedRole === 'auto'
      ? (existingHost ? 'guest' : 'host')
      : (requestedRole === 'host' ? 'host' : 'guest');

    if (effectiveRole === 'host') {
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
        server.send(JSON.stringify({ type: '_ws_host_ready', roomCode: code, maxPlayers, promoted: requestedRole === 'auto' }));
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

    if (att.role === 'host') {
      // Voie rapide zéro-copie pour les snapshots broadcastés : pas de JSON.parse ni JSON.stringify côté serveur !
      if (rawMessage.startsWith('B:')) {
        const rawPayload = rawMessage.slice(2);
        if (!rawPayload) return;
        for (const g of this.ctx.getWebSockets('guest')) {
          try { g.send(rawPayload); } catch (e) {}
        }
        return;
      }

      let msg;
      try { msg = JSON.parse(rawMessage); } catch (e) { return; }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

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

    // Invité -> Hôte : validation légère + relais direct sans double sérialisation JSON
    const hostWs = this._getHostWs();
    if (!hostWs) {
      try { ws.close(1000, 'host-gone'); } catch (e) {}
      return;
    }
    const trimmed = rawMessage.trim();
    if (trimmed.length < 2 || trimmed[0] !== '{' || trimmed[trimmed.length - 1] !== '}') return;
    try {
      hostWs.send(`{"type":"_ws_relay","from":"${att.peerId}","payload":${trimmed}}`);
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
