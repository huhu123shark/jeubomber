'use strict';

// =========================================================================
// CLIENT MQTT 3.1.1 SUR WEBSOCKET (relais universel HTTPS port 443)
// Fonctionne derrière tous les NAT symétriques, 4G/5G, pare-feu, GitHub Pages et file://.
// =========================================================================

class MqttWssClient {
  static _enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  static _dec = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

  constructor(brokerUrl, opts = {}) {
    this.brokerUrl = brokerUrl;
    this.clientId = opts.clientId || ('game_' + Math.random().toString(36).slice(2, 10));
    this.willTopic = opts.willTopic || null;
    this.willMessage = opts.willMessage || '';
    this.keepAliveSec = opts.keepAliveSec || 20;
    this.onMessage = opts.onMessage || (() => {});
    this.onClose = opts.onClose || (() => {});

    this.ws = null;
    this.connected = false;
    this.closed = false;
    this._pktId = 1;
    this._rx = new Uint8Array(0);
    this._pingTimer = null;
    this._subWaiters = new Map();
  }

  static _utf8Bytes(str) {
    const s = String(str);
    if (MqttWssClient._enc) return MqttWssClient._enc.encode(s);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0x7f;
    return out;
  }

  static _utf8Str(bytes) {
    if (MqttWssClient._dec) return MqttWssClient._dec.decode(bytes);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  static _strField(str) {
    const b = MqttWssClient._utf8Bytes(str);
    const out = new Uint8Array(2 + b.length);
    out[0] = (b.length >> 8) & 0xff;
    out[1] = b.length & 0xff;
    out.set(b, 2);
    return out;
  }

  static _encodeRemLen(len) {
    const bytes = [];
    let x = len;
    do {
      let b = x & 127;
      x >>>= 7;
      if (x > 0) b |= 128;
      bytes.push(b);
    } while (x > 0);
    return new Uint8Array(bytes);
  }

  static _buildPacket(headerByte, chunks) {
    let bodyLen = 0;
    for (const c of chunks) bodyLen += c.length;
    const remLen = MqttWssClient._encodeRemLen(bodyLen);
    const out = new Uint8Array(1 + remLen.length + bodyLen);
    out[0] = headerByte;
    out.set(remLen, 1);
    let off = 1 + remLen.length;
    for (const c of chunks) {
      out.set(c, off);
      off += c.length;
    }
    return out;
  }

  connect(timeoutMs = 4500) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.close(false);
        reject(err instanceof Error ? err : new Error(String(err || 'MQTT connect failed')));
      };
      const succeed = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.connected = true;
        this._pingTimer = setInterval(() => {
          if (this.connected && this.ws && this.ws.readyState === 1) {
            try { this.ws.send(new Uint8Array([0xc0, 0x00])); } catch (e) {}
          }
        }, Math.max(5000, Math.floor(this.keepAliveSec * 550)));
        resolve();
      };

      const timer = setTimeout(() => fail(new Error('MQTT timeout')), timeoutMs);

      let ws;
      try {
        ws = new window.WebSocket(this.brokerUrl, 'mqtt');
        ws.binaryType = 'arraybuffer';
      } catch (e) {
        fail(e);
        return;
      }
      this.ws = ws;

      ws.onopen = () => {
        if (this.closed || this.ws !== ws) return;
        const hasWill = !!this.willTopic;
        const flags = 0x02 | (hasWill ? 0x04 : 0);
        const varHdr = new Uint8Array([
          0x00, 0x04, 0x4d, 0x51, 0x54, 0x54,
          0x04,
          flags,
          (this.keepAliveSec >> 8) & 0xff,
          this.keepAliveSec & 0xff
        ]);
        const parts = [varHdr, MqttWssClient._strField(this.clientId)];
        if (hasWill) {
          parts.push(MqttWssClient._strField(this.willTopic));
          parts.push(MqttWssClient._strField(this.willMessage));
        }
        try {
          ws.send(MqttWssClient._buildPacket(0x10, parts));
        } catch (e) {
          fail(e);
        }
      };

      ws.onmessage = (ev) => {
        if (this.closed || this.ws !== ws) return;
        let chunk;
        if (ev.data instanceof ArrayBuffer) {
          chunk = new Uint8Array(ev.data);
        } else if (ArrayBuffer.isView(ev.data)) {
          chunk = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
        } else {
          return;
        }
        this._appendRx(chunk, succeed, fail);
      };

      ws.onerror = () => {
        if (!settled) fail(new Error('MQTT WebSocket error'));
      };

      ws.onclose = () => {
        const wasConn = this.connected;
        this.connected = false;
        if (this._pingTimer) { clearInterval(this._pingTimer); this._pingTimer = null; }
        if (!settled) {
          fail(new Error('MQTT WebSocket closed'));
        } else if (wasConn && !this.closed) {
          this.closed = true;
          this.onClose();
        }
      };
    });
  }

  _appendRx(chunk, onConnackOk, onConnackFail) {
    const merged = new Uint8Array(this._rx.length + chunk.length);
    merged.set(this._rx, 0);
    merged.set(chunk, this._rx.length);
    this._rx = merged;

    let offset = 0;
    while (offset + 2 <= this._rx.length) {
      const hdr = this._rx[offset];
      let mult = 1;
      let remLen = 0;
      let idx = offset + 1;
      let complete = false;
      while (idx < this._rx.length) {
        const digit = this._rx[idx++];
        remLen += (digit & 127) * mult;
        if ((digit & 128) === 0) {
          complete = true;
          break;
        }
        mult *= 128;
        if (mult > 2097152) {
          this.close(false);
          return;
        }
      }
      if (!complete || idx + remLen > this._rx.length) break;
      const body = this._rx.subarray(idx, idx + remLen);
      offset = idx + remLen;
      this._handlePacket(hdr, body, onConnackOk, onConnackFail);
    }
    if (offset > 0) {
      this._rx = this._rx.slice(offset);
    }
  }

  _handlePacket(hdr, body, onConnackOk, onConnackFail) {
    const type = hdr >> 4;
    if (type === 2) {
      if (body.length >= 2 && body[1] === 0) onConnackOk();
      else onConnackFail(new Error('CONNACK rejected'));
      return;
    }
    if (type === 9) {
      if (body.length >= 2) {
        const pid = (body[0] << 8) | body[1];
        const w = this._subWaiters.get(pid);
        if (w) {
          this._subWaiters.delete(pid);
          w();
        }
      }
      return;
    }
    if (type === 3) {
      if (body.length < 2) return;
      const topicLen = (body[0] << 8) | body[1];
      let pos = 2 + topicLen;
      if (pos > body.length) return;
      const topic = MqttWssClient._utf8Str(body.subarray(2, pos));
      const qos = (hdr >> 1) & 3;
      if (qos > 0) pos += 2;
      if (pos > body.length) return;
      const payloadStr = MqttWssClient._utf8Str(body.subarray(pos));
      this.onMessage(topic, payloadStr);
    }
  }

  subscribe(topics, timeoutMs = 4000) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) {
      return Promise.reject(new Error('Not connected'));
    }
    const list = Array.isArray(topics) ? topics : [topics];
    const pid = this._pktId = (this._pktId % 65530) + 1;
    const chunks = [new Uint8Array([(pid >> 8) & 0xff, pid & 0xff])];
    for (const t of list) {
      chunks.push(MqttWssClient._strField(t));
      chunks.push(new Uint8Array([0x00]));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._subWaiters.delete(pid);
        reject(new Error('SUBACK timeout'));
      }, timeoutMs);
      this._subWaiters.set(pid, () => {
        clearTimeout(timer);
        resolve();
      });
      try {
        this.ws.send(MqttWssClient._buildPacket(0x82, chunks));
      } catch (e) {
        clearTimeout(timer);
        this._subWaiters.delete(pid);
        reject(e);
      }
    });
  }

  publish(topic, text) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return false;
    try {
      const pkt = MqttWssClient._buildPacket(0x30, [
        MqttWssClient._strField(topic),
        MqttWssClient._utf8Bytes(text)
      ]);
      this.ws.send(pkt);
      return true;
    } catch (e) {
      return false;
    }
  }

  close(sendDisconnect = true) {
    if (this.closed) return;
    this.closed = true;
    this.connected = false;
    if (this._pingTimer) { clearInterval(this._pingTimer); this._pingTimer = null; }
    for (const w of this._subWaiters.values()) {
      try { w(); } catch (e) {}
    }
    this._subWaiters.clear();
    if (this.ws) {
      if (sendDisconnect && this.ws.readyState === 1) {
        try { this.ws.send(new Uint8Array([0xe0, 0x00])); } catch (e) {}
      }
      try { this.ws.close(); } catch (e) {}
      this.ws = null;
    }
  }
}

// =========================================================================
// TRANSPORT RÉSEAU MULTIJOUEUR (DuelNetwork) — JeuBomber
// Mode 'room' :
//   1. Relais WebSocket Cloudflare (/api/bomberman/room/:code)
//   2. Relais universel MQTT-over-WSS (port 443)
//   3. Repli PeerJS WebRTC P2P
// =========================================================================

class DuelNetwork {
  static GAME_PRESETS = {
    'bomberman': {
      mode: 'room',
      peerPrefix: 'bomberman-room-v1-',
      mqttPrefix: 'bomberman/v1/',
      clientPrefix: 'bm_',
      minPlayers: 2,
      maxPlayers: 32,
      defaultMaxPlayers: 32,
      waitingText: (code) => `Salle ${code} prête (en attente de joueurs…)`
    }
  };

  static PEERJS_CDNS = [
    'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
    'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'
  ];
  static PEERJS_INTEGRITY = 'sha384-nlUQ8ZqCbvStErob+biJNzSgltf6urV3VGqhfIfzhmg9RXmpeRm76ELw0pYnKlTR';
  static ICE_SERVERS = [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' }
  ];
  static MQTT_BROKERS = [
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://broker.emqx.io:8084/mqtt'
  ];
  static CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  static MAX_HOST_PAYLOAD_BYTES = 16384;
  static MAX_GUEST_PAYLOAD_BYTES = 65536;
  static RATE_BURST = 40;
  static RATE_REFILL_PER_SEC = 25;
  static OPEN_TIMEOUT_MS = 18000;
  static JOIN_TIMEOUT_MS = 20000;
  static WS_CONNECT_TIMEOUT_MS = 2500;
  static MQTT_JOIN_TIMEOUT_MS = 4500;

  constructor(callbacks = {}) {
    const preset = DuelNetwork.GAME_PRESETS[callbacks.game] || {};
    this.gameSlug = callbacks.game || 'bomberman';
    this.mode = callbacks.mode || preset.mode || 'room';
    this.peerPrefix = callbacks.peerPrefix || preset.peerPrefix || `${this.gameSlug}-room-v1-`;
    this.mqttPrefix = callbacks.mqttPrefix || preset.mqttPrefix || `${this.gameSlug}/v1/`;
    this.clientPrefix = callbacks.clientPrefix || preset.clientPrefix || 'gm_';
    this.minPlayers = callbacks.minPlayers || preset.minPlayers || 2;
    this.maxPlayersLimit = callbacks.maxPlayers || preset.maxPlayers || 100;
    this.defaultMaxPlayers = callbacks.defaultMaxPlayers || preset.defaultMaxPlayers || 2;
    this.waitingText = callbacks.waitingText || preset.waitingText || ((code) => `Salle ${code} prête (en attente de joueurs…)`);
    this.localChannel = callbacks.localChannel || preset.localChannel || 'duel-local-v1';
    this.localStorageKey = callbacks.localStorageKey || preset.localStorageKey || 'duelBus_v1';

    this.onStatus = callbacks.onStatus || (() => {});
    this.onConnect = callbacks.onConnect || (() => {});
    this.onPeerJoin = callbacks.onPeerJoin || (() => {});
    this.onPeerLeave = callbacks.onPeerLeave || (() => {});
    this.onMessage = callbacks.onMessage || (() => {});
    this.onDisconnect = callbacks.onDisconnect || (() => {});
    this.onError = callbacks.onError || (() => {});

    this.transport = this.mode === 'duel1v1' ? 'online' : 'mqtt';
    this.role = null;
    this.roomCode = '';
    this.maxPlayers = this.defaultMaxPlayers;
    this.locked = false;
    this.connected = false;

    this.ws = null;
    this.mqtt = null;
    this.mqttPeerId = '';
    this.peer = null;
    this.conn = null;
    this.conns = new Map();
    this._joinTimeout = null;
    this._pingInterval = null;
    this._lastPongAt = 0;
    this._opSeq = 0;
    this._cancelPendingOp = null;

    // État bus local (duel1v1)
    this.clientId = 'c_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
    this.bc = null;
    this._storageListener = null;
    this._localJoinRetry = null;
    this._remoteClientId = null;
  }

  static canUseSameOriginWs() {
    try {
      const host = String(window.location.hostname || '');
      return typeof window.WebSocket === 'function' &&
        (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
        !host.endsWith('.github.io');
    } catch (e) {
      return false;
    }
  }

  static canUseMqttWss() {
    return typeof window.WebSocket === 'function';
  }

  buildRoomWsUrl(code, params) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const qs = new URLSearchParams(params).toString();
    return `${proto}//${window.location.host}/api/${this.gameSlug}/room/${encodeURIComponent(code)}?${qs}`;
  }

  static generateRoomCode(len = 6) {
    let out = '';
    const alpha = DuelNetwork.CODE_ALPHABET;
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(len);
      window.crypto.getRandomValues(bytes);
      for (let i = 0; i < len; i++) {
        out += alpha[bytes[i] & 31];
      }
      return out;
    }
    for (let i = 0; i < len; i++) {
      out += alpha[Math.floor(Math.random() * alpha.length)];
    }
    return out;
  }

  static normalizeCode(raw) {
    return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  }

  static _isValidPayload(payload, maxBytes) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
    if (typeof payload.type !== 'string' || payload.type.length === 0 || payload.type.length > 32) return false;
    try {
      if (JSON.stringify(payload).length > maxBytes) return false;
    } catch (e) {
      return false;
    }
    return true;
  }

  static loadPeerJS() {
    if (typeof window.Peer === 'function') return Promise.resolve();
    if (DuelNetwork._peerLoadPromise) return DuelNetwork._peerLoadPromise;

    const tryUrl = (index) => new Promise((resolve, reject) => {
      if (index >= DuelNetwork.PEERJS_CDNS.length) {
        reject(new Error('Impossible de charger le module en ligne (vérifiez votre connexion Internet).'));
        return;
      }
      const script = document.createElement('script');
      script.src = DuelNetwork.PEERJS_CDNS[index];
      script.crossOrigin = 'anonymous';
      script.integrity = DuelNetwork.PEERJS_INTEGRITY;
      script.async = true;
      script.onload = () => {
        if (typeof window.Peer === 'function') resolve();
        else {
          script.remove();
          tryUrl(index + 1).then(resolve, reject);
        }
      };
      script.onerror = () => {
        script.remove();
        tryUrl(index + 1).then(resolve, reject);
      };
      document.head.appendChild(script);
    });

    DuelNetwork._peerLoadPromise = tryUrl(0).catch((err) => {
      DuelNetwork._peerLoadPromise = null;
      throw err;
    });
    return DuelNetwork._peerLoadPromise;
  }

  setLocked(locked) {
    this.locked = !!locked;
    if (this.transport === 'ws' && this.role === 'host' && this.ws && this.ws.readyState === 1) {
      try {
        this.ws.send(JSON.stringify({ type: '_ws_lock', locked: this.locked }));
      } catch (e) {}
    }
  }

  // ---------- Création de salle ----------
  async hostRoom(maxOrTransport = this.defaultMaxPlayers, customCode = null) {
    if (this.mode === 'duel1v1') {
      return this._hostDuel1v1(maxOrTransport, customCode);
    }

    this.disconnect(true);
    const opSeq = ++this._opSeq;
    this.role = 'host';
    this.maxPlayers = clamp(maxOrTransport | 0, this.minPlayers, this.maxPlayersLimit);
    this.locked = false;
    this.roomCode = DuelNetwork.normalizeCode(customCode) || DuelNetwork.generateRoomCode(6);

    this.onStatus('connecting', 'Création de la salle en ligne...');

    if (DuelNetwork.canUseSameOriginWs()) {
      const wsRes = await this._hostViaWebSocket(opSeq);
      if (opSeq !== this._opSeq) return null;
      if (wsRes.ok) return this.roomCode;
      if (!wsRes.fallback) {
        this.disconnect(true);
        this.onError(wsRes.error || 'Erreur lors de la création de la salle.');
        return null;
      }
    }

    if (DuelNetwork.canUseMqttWss()) {
      const mqttOk = await this._hostViaMqtt(opSeq);
      if (opSeq !== this._opSeq) return null;
      if (mqttOk) return this.roomCode;
    }

    return this._hostViaPeerJS(opSeq);
  }

  async _hostViaMqtt(opSeq) {
    const baseTopic = this.mqttPrefix + this.roomCode;
    for (const broker of DuelNetwork.MQTT_BROKERS) {
      if (opSeq !== this._opSeq) return false;
      const client = new MqttWssClient(broker, {
        clientId: `${this.clientPrefix}h_${this.roomCode}_${Math.random().toString(36).slice(2, 7)}`,
        willTopic: baseTopic + '/b',
        willMessage: JSON.stringify({ _m: 'host_closed' }),
        keepAliveSec: 20,
        onMessage: (topic, raw) => {
          if (opSeq !== this._opSeq || this.mqtt !== client) return;
          if (topic !== baseTopic + '/h') return;
          let msg;
          try { msg = JSON.parse(raw); } catch (e) { return; }
          if (!msg || typeof msg !== 'object') return;

          if (msg._m === 'join' && typeof msg.peerId === 'string') {
            const peerId = msg.peerId.slice(0, 32);
            const gTopic = baseTopic + '/g/' + peerId;
            if (this.conns.has(peerId)) {
              client.publish(gTopic, JSON.stringify({ _m: 'welcome', reqId: msg.reqId || '' }));
              return;
            }
            if (this.locked || 1 + this.conns.size >= this.maxPlayers) {
              const reason = this.locked
                ? 'La partie a déjà commencé.'
                : `Cette salle est complète (${this.maxPlayers} joueurs max).`;
              client.publish(gTopic, JSON.stringify({ _m: 'full', reason }));
              return;
            }
            const now = Date.now();
            this.conns.set(peerId, {
              conn: null,
              peerId,
              lastPongAt: now,
              opened: true,
              openTimer: null,
              tokens: DuelNetwork.RATE_BURST,
              lastTokenAt: now,
              lastPingReplyAt: 0
            });
            client.publish(gTopic, JSON.stringify({ _m: 'welcome', reqId: msg.reqId || '' }));
            this.onPeerJoin(peerId);
            return;
          }

          if (msg._m === 'leave' && typeof msg.peerId === 'string') {
            if (this.conns.delete(msg.peerId)) {
              this.onPeerLeave(msg.peerId, 'déconnecté');
            }
            return;
          }

          if (msg._m === 'msg' && typeof msg.from === 'string') {
            const entry = this.conns.get(msg.from);
            if (!entry) return;
            const t = Date.now();
            entry.lastPongAt = t;
            if (!this._consumeRateToken(entry, t)) return;
            if (!DuelNetwork._isValidPayload(msg.payload, DuelNetwork.MAX_HOST_PAYLOAD_BYTES)) return;

            if (msg.payload.type === '_ping') {
              if (t - entry.lastPingReplyAt >= 1000) {
                entry.lastPingReplyAt = t;
                this.sendTo(msg.from, { type: '_pong' });
              }
              return;
            }
            if (msg.payload.type === '_pong') {
              entry.lastPongAt = t;
              return;
            }
            this.onMessage(msg.payload, msg.from);
          }
        },
        onClose: () => {
          if (opSeq !== this._opSeq || this.mqtt !== client) return;
          const wasConn = this.connected;
          this.disconnect(true);
          if (wasConn) this.onDisconnect('Connexion perdue avec la salle.');
        }
      });

      this.mqtt = client;
      try {
        await client.connect(4000);
        if (opSeq !== this._opSeq) { client.close(false); return false; }
        await client.subscribe(baseTopic + '/h', 3500);
        if (opSeq !== this._opSeq) { client.close(false); return false; }
        this.transport = 'mqtt';
        this.connected = true;
        this._startHeartbeat();
        this.onStatus('waiting', this.waitingText(this.roomCode, this.maxPlayers));
        return true;
      } catch (e) {
        if (this.mqtt === client) this.mqtt = null;
        client.close(false);
      }
    }
    return false;
  }

  _hostViaWebSocket(opSeq) {
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      let ws;
      const done = (res) => {
        if (settled) return;
        settled = true;
        if (timer) { clearTimeout(timer); timer = null; }
        if (this._cancelPendingOp === cancel) this._cancelPendingOp = null;
        resolve(res);
      };
      const cancel = () => {
        try { if (ws) ws.close(); } catch (e) {}
        done({ ok: false, fallback: false });
      };
      this._cancelPendingOp = cancel;

      try {
        const url = this.buildRoomWsUrl(this.roomCode, { role: 'host', max: this.maxPlayers });
        ws = new window.WebSocket(url);
      } catch (e) {
        done({ ok: false, fallback: true });
        return;
      }
      this.ws = ws;

      timer = setTimeout(() => {
        if (settled || opSeq !== this._opSeq) return;
        if (this.ws === ws) this.ws = null;
        try { ws.close(); } catch (e) {}
        done({ ok: false, fallback: true });
      }, DuelNetwork.WS_CONNECT_TIMEOUT_MS);

      ws.onmessage = (ev) => {
        if (opSeq !== this._opSeq || this.ws !== ws || typeof ev.data !== 'string') return;
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (!msg || typeof msg !== 'object') return;

        if (!settled) {
          if (msg.type === '_ws_host_ready') {
            this.transport = 'ws';
            this.connected = true;
            this._startHeartbeat();
            this.onStatus('waiting', this.waitingText(this.roomCode, this.maxPlayers));
            done({ ok: true });
            return;
          }
          if (msg.type === '_ws_error') {
            if (this.ws === ws) this.ws = null;
            try { ws.close(); } catch (e) {}
            done({ ok: false, fallback: false, error: msg.message || 'Erreur lors de la création de la salle.' });
            return;
          }
          return;
        }

        if (msg.type === '_ws_peer_join' && typeof msg.peerId === 'string') {
          const now = Date.now();
          this.conns.set(msg.peerId, {
            conn: null,
            peerId: msg.peerId,
            lastPongAt: now,
            opened: true,
            openTimer: null,
            tokens: DuelNetwork.RATE_BURST,
            lastTokenAt: now,
            lastPingReplyAt: 0
          });
          this.onPeerJoin(msg.peerId);
          return;
        }

        if (msg.type === '_ws_peer_leave' && typeof msg.peerId === 'string') {
          if (this.conns.delete(msg.peerId)) {
            this.onPeerLeave(msg.peerId, 'déconnecté');
          }
          return;
        }

        if (msg.type === '_ws_relay' && typeof msg.from === 'string') {
          const entry = this.conns.get(msg.from);
          if (!entry) return;
          const t = Date.now();
          entry.lastPongAt = t;
          if (!this._consumeRateToken(entry, t)) return;
          if (!DuelNetwork._isValidPayload(msg.payload, DuelNetwork.MAX_HOST_PAYLOAD_BYTES)) return;

          if (msg.payload.type === '_ping') {
            if (t - entry.lastPingReplyAt >= 1000) {
              entry.lastPingReplyAt = t;
              this.sendTo(msg.from, { type: '_pong' });
            }
            return;
          }
          if (msg.payload.type === '_pong') {
            entry.lastPongAt = t;
            return;
          }
          this.onMessage(msg.payload, msg.from);
        }
      };

      ws.onerror = () => {
        if (opSeq !== this._opSeq) return;
        if (!settled) {
          if (this.ws === ws) this.ws = null;
          done({ ok: false, fallback: true });
        }
      };

      ws.onclose = () => {
        if (opSeq !== this._opSeq) return;
        if (!settled) {
          if (this.ws === ws) this.ws = null;
          done({ ok: false, fallback: true });
          return;
        }
        if (this.ws === ws && this.connected) {
          this.disconnect(true);
          this.onDisconnect('Connexion perdue avec la salle.');
        }
      };
    });
  }

  async _hostViaPeerJS(opSeq) {
    try {
      await DuelNetwork.loadPeerJS();
    } catch (err) {
      if (opSeq !== this._opSeq) return null;
      this.onError(err.message || 'Connexion Internet requise pour jouer en ligne.');
      return null;
    }
    if (opSeq !== this._opSeq) return null;

    return new Promise((resolve) => {
      const peerId = this.peerPrefix + this.roomCode;
      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        if (this._cancelPendingOp === cancel) this._cancelPendingOp = null;
        resolve(val);
      };
      const cancel = () => finish(null);
      this._cancelPendingOp = cancel;

      let peer;
      try {
        peer = new window.Peer(peerId, {
          debug: 0,
          config: { iceServers: DuelNetwork.ICE_SERVERS }
        });
      } catch (e) {
        this.onError('Erreur lors de la création de la salle en ligne.');
        finish(null);
        return;
      }
      this.transport = 'peerjs';
      this.peer = peer;

      peer.on('open', () => {
        if (opSeq !== this._opSeq) {
          try { peer.destroy(); } catch (e) {}
          finish(null);
          return;
        }
        this.connected = true;
        this._startHeartbeat();
        this.onStatus('waiting', this.waitingText(this.roomCode, this.maxPlayers));
        finish(this.roomCode);
      });

      peer.on('connection', (conn) => {
        if (opSeq !== this._opSeq) {
          try { conn.close(); } catch (e) {}
          return;
        }
        if (this.locked || 1 + this.conns.size >= this.maxPlayers) {
          const reason = this.locked ? 'La partie a déjà commencé.' : `Cette salle est complète (${this.maxPlayers} joueurs max).`;
          const rejectTimer = setTimeout(() => { try { conn.close(); } catch (e) {} }, 2500);
          conn.on('open', () => {
            clearTimeout(rejectTimer);
            try { conn.send({ type: '_room_full', reason }); } catch (e) {}
            setTimeout(() => { try { conn.close(); } catch (e) {} }, 150);
          });
          conn.on('error', () => clearTimeout(rejectTimer));
          return;
        }
        this._attachHostClient(conn, opSeq);
      });

      peer.on('error', (err) => {
        if (opSeq !== this._opSeq) return;
        const msg = this._translatePeerError(err);
        if (!settled) {
          this.disconnect(true);
          finish(null);
        }
        this.onError(msg);
      });

      peer.on('disconnected', () => {
        if (opSeq !== this._opSeq) return;
        if (this.peer && !this.peer.destroyed) {
          try { this.peer.reconnect(); } catch (e) {}
        }
      });
    });
  }

  // ---------- Rejoindre une salle ----------
  async joinRoom(rawCode, transport = 'online') {
    if (this.mode === 'duel1v1') {
      return this._joinDuel1v1(rawCode, transport);
    }

    const code = DuelNetwork.normalizeCode(rawCode);
    if (code.length < 4) {
      this.onError('Veuillez saisir un code de salle valide (6 caractères).');
      return false;
    }

    this.disconnect(true);
    const opSeq = ++this._opSeq;
    this.role = 'guest';
    this.roomCode = code;

    this.onStatus('connecting', `Connexion à la salle ${code}...`);

    if (DuelNetwork.canUseSameOriginWs()) {
      const wsRes = await this._joinViaWebSocket(opSeq, code);
      if (opSeq !== this._opSeq) return false;
      if (wsRes.ok) return true;
      if (!wsRes.fallback) {
        this.disconnect(true);
        this.onError(wsRes.error || `Impossible de rejoindre la salle ${code}.`);
        return false;
      }
    }

    if (DuelNetwork.canUseMqttWss()) {
      const mqttRes = await this._joinViaMqtt(opSeq, code);
      if (opSeq !== this._opSeq) return false;
      if (mqttRes.ok) return true;
      if (!mqttRes.fallback) {
        this.disconnect(true);
        this.onError(mqttRes.error || `Aucune salle active avec le code "${code}".`);
        return false;
      }
    }

    return this._joinViaPeerJS(opSeq, code);
  }

  async _joinViaMqtt(opSeq, code) {
    const baseTopic = this.mqttPrefix + code;
    const peerId = 'g_' + Math.random().toString(36).slice(2, 9);
    const reqId = Math.random().toString(36).slice(2, 8);
    let anyBrokerConnected = false;

    for (const broker of DuelNetwork.MQTT_BROKERS) {
      if (opSeq !== this._opSeq) return { ok: false, fallback: false };
      let res = null;
      const client = new MqttWssClient(broker, {
        clientId: `${this.clientPrefix}g_${code}_${peerId}`,
        willTopic: baseTopic + '/h',
        willMessage: JSON.stringify({ _m: 'leave', peerId }),
        keepAliveSec: 20,
        onMessage: (topic, raw) => {
          if (opSeq !== this._opSeq || this.mqtt !== client) return;
          let msg;
          try { msg = JSON.parse(raw); } catch (e) { return; }
          if (!msg || typeof msg !== 'object') return;

          if (!this.connected) {
            if (topic === baseTopic + '/g/' + peerId) {
              if (msg._m === 'welcome' && msg.reqId === reqId) {
                if (typeof res === 'function') res({ ok: true });
                return;
              }
              if (msg._m === 'full') {
                if (typeof res === 'function') res({ ok: false, fallback: false, error: msg.reason || 'Cette salle est complète.' });
                return;
              }
            }
            return;
          }

          if (topic === baseTopic + '/b') {
            if (msg._m === 'host_closed') {
              this.disconnect(true);
              this.onDisconnect('L\'hôte a fermé la salle.');
              return;
            }
            if (msg._m === 'bcast') {
              if (msg.except && msg.except === peerId) return;
              if (!DuelNetwork._isValidPayload(msg.payload, DuelNetwork.MAX_GUEST_PAYLOAD_BYTES)) return;
              this._handleGuestPayload(msg.payload);
            }
            return;
          }

          if (topic === baseTopic + '/g/' + peerId && msg._m === 'msg') {
            if (!DuelNetwork._isValidPayload(msg.payload, DuelNetwork.MAX_GUEST_PAYLOAD_BYTES)) return;
            this._handleGuestPayload(msg.payload);
          }
        },
        onClose: () => {
          if (opSeq !== this._opSeq || this.mqtt !== client) return;
          const wasConn = this.connected;
          this.disconnect(true);
          if (wasConn) this.onDisconnect('L\'hôte a fermé la salle.');
          else if (typeof res === 'function') res({ ok: false, fallback: true });
        }
      });

      this.mqtt = client;
      this.mqttPeerId = peerId;

      try {
        await client.connect(4000);
        if (opSeq !== this._opSeq) { client.close(false); return { ok: false, fallback: false }; }
        await client.subscribe([baseTopic + '/g/' + peerId, baseTopic + '/b'], 3500);
        if (opSeq !== this._opSeq) { client.close(false); return { ok: false, fallback: false }; }
        anyBrokerConnected = true;

        const outcome = await new Promise((resolve) => {
          let done = false;
          let retryTimer = null;
          let joinTimer = null;
          res = (val) => {
            if (done) return;
            done = true;
            if (retryTimer) clearTimeout(retryTimer);
            if (joinTimer) clearTimeout(joinTimer);
            if (this._cancelPendingOp === cancel) this._cancelPendingOp = null;
            resolve(val);
          };
          const cancel = () => res({ ok: false, fallback: false });
          this._cancelPendingOp = cancel;

          const sendJoin = () => {
            if (done || opSeq !== this._opSeq) return;
            client.publish(baseTopic + '/h', JSON.stringify({ _m: 'join', peerId, reqId }));
          };
          sendJoin();
          retryTimer = setTimeout(sendJoin, 1200);
          joinTimer = setTimeout(() => {
            res({ ok: false, fallback: false, timedOut: true, error: `Aucune salle active avec le code "${code}".` });
          }, DuelNetwork.MQTT_JOIN_TIMEOUT_MS);
        });

        if (opSeq !== this._opSeq) { client.close(false); return { ok: false, fallback: false }; }
        if (outcome.ok) {
          this.transport = 'mqtt';
          this.connected = true;
          this._lastPongAt = Date.now();
          this._startHeartbeat();
          this.onStatus('connected', `Connecté à la salle ${this.roomCode} !`);
          this.onConnect({ role: this.role, roomCode: this.roomCode, transport: this.transport });
          return { ok: true };
        }
        client.close(false);
        if (this.mqtt === client) this.mqtt = null;
        if (!outcome.fallback && !outcome.timedOut) return outcome;
      } catch (e) {
        if (this.mqtt === client) this.mqtt = null;
        client.close(false);
      }
    }

    if (anyBrokerConnected) {
      return { ok: false, fallback: false, error: `Aucune salle active avec le code "${code}".` };
    }
    return { ok: false, fallback: true };
  }

  _handleGuestPayload(payload) {
    this._lastPongAt = Date.now();
    if (payload.type === '_ping') {
      this.send({ type: '_pong' });
      return;
    }
    if (payload.type === '_pong') {
      return;
    }
    if (payload.type === '_room_full') {
      const reason = typeof payload.reason === 'string' && payload.reason.trim()
        ? payload.reason.trim().slice(0, 140)
        : 'Cette salle est déjà complète.';
      this.disconnect(true);
      this.onError(reason);
      return;
    }
    this.onMessage(payload, 'host');
  }

  _joinViaWebSocket(opSeq, code) {
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      let ws;
      const done = (res) => {
        if (settled) return;
        settled = true;
        if (timer) { clearTimeout(timer); timer = null; }
        if (this._cancelPendingOp === cancel) this._cancelPendingOp = null;
        resolve(res);
      };
      const cancel = () => {
        try { if (ws) ws.close(); } catch (e) {}
        done({ ok: false, fallback: false });
      };
      this._cancelPendingOp = cancel;

      try {
        const url = this.buildRoomWsUrl(code, { role: 'guest' });
        ws = new window.WebSocket(url);
      } catch (e) {
        done({ ok: false, fallback: true });
        return;
      }
      this.ws = ws;

      timer = setTimeout(() => {
        if (settled || opSeq !== this._opSeq) return;
        if (this.ws === ws) this.ws = null;
        try { ws.close(); } catch (e) {}
        done({ ok: false, fallback: true });
      }, DuelNetwork.WS_CONNECT_TIMEOUT_MS);

      ws.onmessage = (ev) => {
        if (opSeq !== this._opSeq || this.ws !== ws || typeof ev.data !== 'string') return;
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (!DuelNetwork._isValidPayload(msg, DuelNetwork.MAX_GUEST_PAYLOAD_BYTES)) return;

        if (!settled) {
          if (msg.type === '_ws_guest_open') {
            this.transport = 'ws';
            this.connected = true;
            this._lastPongAt = Date.now();
            this._startHeartbeat();
            this.onStatus('connected', `Connecté à la salle ${this.roomCode} !`);
            done({ ok: true });
            this.onConnect({ role: this.role, roomCode: this.roomCode, transport: this.transport });
            return;
          }
          if (msg.type === '_room_full') {
            const reason = typeof msg.reason === 'string' && msg.reason.trim()
              ? msg.reason.trim().slice(0, 140)
              : 'Cette salle est déjà complète.';
            if (this.ws === ws) this.ws = null;
            try { ws.close(); } catch (e) {}
            done({ ok: false, fallback: false, error: reason });
            return;
          }
          if (msg.type === '_ws_error') {
            if (this.ws === ws) this.ws = null;
            try { ws.close(); } catch (e) {}
            done({ ok: false, fallback: msg.code === 'peer-unavailable', error: msg.message });
            return;
          }
          return;
        }

        if (msg.type === '_ws_host_closed') {
          this.disconnect(true);
          this.onDisconnect('L\'hôte a fermé la salle.');
          return;
        }
        this._handleGuestPayload(msg);
      };

      ws.onerror = () => {
        if (opSeq !== this._opSeq) return;
        if (!settled) {
          if (this.ws === ws) this.ws = null;
          done({ ok: false, fallback: true });
        }
      };

      ws.onclose = () => {
        if (opSeq !== this._opSeq) return;
        if (!settled) {
          if (this.ws === ws) this.ws = null;
          done({ ok: false, fallback: true });
          return;
        }
        if (this.ws === ws && this.connected) {
          this.disconnect(true);
          this.onDisconnect('L\'hôte a fermé la salle.');
        }
      };
    });
  }

  // Rejoint une salle publique existante, ou devient automatiquement l'hôte si elle est vide
  async joinOrHostRoom(rawCode, maxPlayers = this.defaultMaxPlayers) {
    const code = DuelNetwork.normalizeCode(rawCode);
    if (!code || code.length < 4) {
      this.onError('Code de salle invalide.');
      return { ok: false };
    }
    this.disconnect(true);
    const opSeq = ++this._opSeq;
    this.roomCode = code;
    this.maxPlayers = clamp(maxPlayers | 0, this.minPlayers, this.maxPlayersLimit);
    this.locked = false;
    this.onStatus('connecting', `Connexion à la salle publique ${code}...`);

    if (DuelNetwork.canUseSameOriginWs()) {
      const res = await new Promise((resolve) => {
        let settled = false;
        let timer = null;
        let ws;
        const done = (r) => {
          if (settled) return;
          settled = true;
          if (timer) { clearTimeout(timer); timer = null; }
          if (this._cancelPendingOp === cancel) this._cancelPendingOp = null;
          resolve(r);
        };
        const cancel = () => {
          try { if (ws) ws.close(); } catch (e) {}
          done({ ok: false, fallback: false });
        };
        this._cancelPendingOp = cancel;

        try {
          const url = this.buildRoomWsUrl(code, { role: 'auto', max: this.maxPlayers });
          ws = new window.WebSocket(url);
        } catch (e) {
          done({ ok: false, fallback: true });
          return;
        }
        this.ws = ws;

        timer = setTimeout(() => {
          if (settled || opSeq !== this._opSeq) return;
          if (this.ws === ws) this.ws = null;
          try { ws.close(); } catch (e) {}
          done({ ok: false, fallback: true });
        }, DuelNetwork.WS_CONNECT_TIMEOUT_MS);

        ws.onmessage = (ev) => {
          if (opSeq !== this._opSeq || this.ws !== ws || typeof ev.data !== 'string') return;
          let msg;
          try { msg = JSON.parse(ev.data); } catch (e) { return; }
          if (!msg || typeof msg !== 'object') return;

          if (!settled) {
            if (msg.type === '_ws_host_ready') {
              this.role = 'host';
              this.transport = 'ws';
              this.connected = true;
              this._startHeartbeat();
              this.onStatus('waiting', this.waitingText(this.roomCode, this.maxPlayers));
              done({ ok: true, role: 'host', roomCode: this.roomCode });
              return;
            }
            if (msg.type === '_ws_guest_open') {
              this.role = 'guest';
              this.transport = 'ws';
              this.connected = true;
              this._lastPongAt = Date.now();
              this._startHeartbeat();
              this.onStatus('connected', `Connecté à la salle ${this.roomCode} !`);
              done({ ok: true, role: 'guest', roomCode: this.roomCode });
              this.onConnect({ role: this.role, roomCode: this.roomCode, transport: this.transport });
              return;
            }
            if (msg.type === '_room_full' || msg.type === '_ws_error') {
              const reason = msg.reason || msg.message || 'Impossible de rejoindre cette salle.';
              if (this.ws === ws) this.ws = null;
              try { ws.close(); } catch (e) {}
              done({ ok: false, fallback: false, error: reason });
              return;
            }
            return;
          }

          if (this.role === 'host') {
            if (msg.type === '_ws_peer_join' && typeof msg.peerId === 'string') {
              const now = Date.now();
              this.conns.set(msg.peerId, {
                conn: null, peerId: msg.peerId, lastPongAt: now, opened: true,
                openTimer: null, tokens: DuelNetwork.RATE_BURST, lastTokenAt: now, lastPingReplyAt: 0
              });
              this.onPeerJoin(msg.peerId);
              return;
            }
            if (msg.type === '_ws_peer_leave' && typeof msg.peerId === 'string') {
              if (this.conns.delete(msg.peerId)) this.onPeerLeave(msg.peerId, 'déconnecté');
              return;
            }
            if (msg.type === '_ws_relay' && typeof msg.from === 'string') {
              const entry = this.conns.get(msg.from);
              if (!entry) return;
              const t = Date.now();
              entry.lastPongAt = t;
              if (!this._consumeRateToken(entry, t)) return;
              if (!DuelNetwork._isValidPayload(msg.payload, DuelNetwork.MAX_HOST_PAYLOAD_BYTES)) return;
              if (msg.payload.type === '_ping') {
                if (t - entry.lastPingReplyAt >= 1000) {
                  entry.lastPingReplyAt = t;
                  this.sendTo(msg.from, { type: '_pong' });
                }
                return;
              }
              if (msg.payload.type === '_pong') { entry.lastPongAt = t; return; }
              this.onMessage(msg.payload, msg.from);
            }
          } else {
            if (msg.type === '_ws_host_closed') {
              this.disconnect(true);
              this.onDisconnect('L\'hôte a fermé la salle.');
              return;
            }
            this._handleGuestPayload(msg);
          }
        };

        ws.onerror = () => {
          if (opSeq !== this._opSeq) return;
          if (!settled) { if (this.ws === ws) this.ws = null; done({ ok: false, fallback: true }); }
        };
        ws.onclose = () => {
          if (opSeq !== this._opSeq) return;
          if (!settled) { if (this.ws === ws) this.ws = null; done({ ok: false, fallback: true }); return; }
          if (this.ws === ws && this.connected) {
            this.disconnect(true);
            this.onDisconnect('Connexion perdue avec la salle.');
          }
        };
      });

      if (opSeq !== this._opSeq) return { ok: false };
      if (res.ok) return res;
      if (!res.fallback) {
        this.onError(res.error || 'Impossible de rejoindre la salle.');
        return { ok: false };
      }
    }

    // Repli hors Worker : tenter de rejoindre, sinon créer la salle
    const joined = await this.joinRoom(code);
    if (joined) return { ok: true, role: 'guest', roomCode: code };
    const hosted = await this.hostRoom(this.maxPlayers, code);
    if (hosted) return { ok: true, role: 'host', roomCode: hosted };
    return { ok: false };
  }

  async _joinViaPeerJS(opSeq, code) {
    try {
      await DuelNetwork.loadPeerJS();
    } catch (err) {
      if (opSeq !== this._opSeq) return false;
      this.onError(err.message || 'Connexion Internet requise pour jouer en ligne.');
      return false;
    }
    if (opSeq !== this._opSeq) return false;

    let peer;
    try {
      peer = new window.Peer(undefined, {
        debug: 0,
        config: { iceServers: DuelNetwork.ICE_SERVERS }
      });
    } catch (e) {
      this.onError('Impossible d\'initialiser la connexion en ligne.');
      return false;
    }
    this.transport = 'peerjs';
    this.peer = peer;

    this._joinTimeout = setTimeout(() => {
      if (opSeq !== this._opSeq) return;
      if (!this.connected) {
        this.disconnect(true);
        this.onError(`Salle ${code} introuvable ou délai expiré. Vérifiez le code.`);
      }
    }, DuelNetwork.JOIN_TIMEOUT_MS);

    peer.on('open', () => {
      if (opSeq !== this._opSeq) {
        try { peer.destroy(); } catch (e) {}
        return;
      }
      const targetId = this.peerPrefix + code;
      const conn = peer.connect(targetId, { reliable: true });
      this._attachGuestConnection(conn, opSeq);
    });

    peer.on('disconnected', () => {
      if (opSeq !== this._opSeq) return;
      if (!this.connected && this.peer && !this.peer.destroyed) {
        try { this.peer.reconnect(); } catch (e) {}
      }
    });

    peer.on('error', (err) => {
      if (opSeq !== this._opSeq) return;
      const msg = this._translatePeerError(err);
      const wasConnected = this.connected;
      this.disconnect(true);
      if (wasConnected) {
        this.onDisconnect(msg);
      } else {
        this.onError(msg);
      }
    });

    return true;
  }

  // -------------------------------------------------------------------------
  // MODE DUEL 1v1 (PeerJS direct + bus local 2 onglets pour Découpeur Express)
  // -------------------------------------------------------------------------
  async _hostDuel1v1(transport = 'online', customCode = null) {
    this.disconnect(true);
    const opSeq = ++this._opSeq;
    this.transport = transport === 'local' ? 'local' : 'online';
    this.role = 'host';
    this.roomCode = DuelNetwork.normalizeCode(customCode) || DuelNetwork.generateRoomCode(6);

    if (this.transport === 'local') {
      this._openLocalBus();
      this.onStatus('waiting', `Salle locale ${this.roomCode} prête — ouvrez un 2e onglet et rejoignez !`);
      return this.roomCode;
    }

    this.onStatus('connecting', 'Connexion au serveur en ligne...');
    try {
      await DuelNetwork.loadPeerJS();
    } catch (err) {
      this.onError(err.message || 'Connexion Internet requise pour le mode en ligne.');
      return null;
    }
    if (opSeq !== this._opSeq) return null;

    return new Promise((resolve) => {
      const peerId = this.peerPrefix + this.roomCode;
      let settled = false;
      try {
        this.peer = new window.Peer(peerId, {
          debug: 0,
          config: { iceServers: DuelNetwork.ICE_SERVERS }
        });
      } catch (e) {
        this.onError('Erreur lors de la création de la salle en ligne.');
        resolve(null);
        return;
      }

      this.peer.on('open', () => {
        if (settled || opSeq !== this._opSeq) return;
        settled = true;
        this.onStatus('waiting', `Salle ${this.roomCode} prête — en attente d'un adversaire...`);
        resolve(this.roomCode);
      });

      this.peer.on('connection', (conn) => {
        if (this.connected || this.conn) {
          conn.on('open', () => {
            try { conn.send({ type: '_room_full' }); } catch (e) {}
            setTimeout(() => { try { conn.close(); } catch (e) {} }, 150);
          });
          return;
        }
        this._attachGuestConnection(conn, opSeq, true);
      });

      this.peer.on('error', (err) => {
        const msg = this._translatePeerError(err);
        if (!settled) {
          settled = true;
          resolve(null);
        }
        this.onError(msg);
      });

      this.peer.on('disconnected', () => {
        if (!this.connected && this.peer && !this.peer.destroyed) {
          try { this.peer.reconnect(); } catch (e) {}
        }
      });
    });
  }

  async _joinDuel1v1(rawCode, transport = 'online') {
    const code = DuelNetwork.normalizeCode(rawCode);
    if (code.length < 4) {
      this.onError('Veuillez saisir un code de salle valide (6 caractères).');
      return false;
    }

    this.disconnect(true);
    const opSeq = ++this._opSeq;
    this.transport = transport === 'local' ? 'local' : 'online';
    this.role = 'guest';
    this.roomCode = code;

    if (this.transport === 'local') {
      this._startLocalGuest();
      return true;
    }

    this.onStatus('connecting', `Connexion à la salle ${code}...`);
    try {
      await DuelNetwork.loadPeerJS();
    } catch (err) {
      this.onError(err.message || 'Connexion Internet requise pour le mode en ligne.');
      return false;
    }
    if (opSeq !== this._opSeq) return false;

    try {
      this.peer = new window.Peer(undefined, {
        debug: 0,
        config: { iceServers: DuelNetwork.ICE_SERVERS }
      });
    } catch (e) {
      this.onError('Impossible d\'initialiser la connexion en ligne.');
      return false;
    }

    this._joinTimeout = setTimeout(() => {
      if (!this.connected && opSeq === this._opSeq) {
        this.disconnect(true);
        this.onError(`Salle ${code} introuvable ou délai expiré. Vérifiez le code.`);
      }
    }, 12000);

    this.peer.on('open', () => {
      if (opSeq !== this._opSeq) return;
      const targetId = this.peerPrefix + code;
      const conn = this.peer.connect(targetId, { reliable: true });
      this._attachGuestConnection(conn, opSeq, true);
    });

    this.peer.on('error', (err) => {
      const msg = this._translatePeerError(err);
      this._clearJoinTimeout();
      this.onError(msg);
    });

    return true;
  }

  _openLocalBus() {
    if (typeof window.BroadcastChannel === 'function') {
      try {
        this.bc = new BroadcastChannel(this.localChannel);
        this.bc.onmessage = (ev) => this._handleLocalEnvelope(ev.data);
      } catch (e) {
        this.bc = null;
      }
    }
    this._storageListener = (ev) => {
      if (ev.key !== this.localStorageKey || !ev.newValue) return;
      try {
        this._handleLocalEnvelope(JSON.parse(ev.newValue));
      } catch (e) {}
    };
    window.addEventListener('storage', this._storageListener);
  }

  _postLocalEnvelope(type, data = null) {
    const env = {
      roomCode: this.roomCode,
      from: this.clientId,
      to: this._remoteClientId || null,
      type,
      data,
      ts: Date.now(),
      nonce: Math.random()
    };
    if (this.bc) {
      try { this.bc.postMessage(env); } catch (e) {}
    }
    try {
      window.localStorage.setItem(this.localStorageKey, JSON.stringify(env));
    } catch (e) {}
  }

  _startLocalGuest() {
    this._openLocalBus();
    this.onStatus('connecting', `Recherche de la salle locale ${this.roomCode}...`);
    let tries = 0;
    const tryJoin = () => {
      if (this.connected) return;
      tries++;
      this._postLocalEnvelope('_local_join');
      if (tries >= 14) {
        clearInterval(this._localJoinRetry);
        this._localJoinRetry = null;
        if (!this.connected) {
          this.disconnect(true);
          this.onError(`Salle locale ${this.roomCode} introuvable dans un autre onglet.`);
        }
      }
    };
    tryJoin();
    this._localJoinRetry = setInterval(tryJoin, 450);
  }

  _handleLocalEnvelope(env) {
    if (!env || env.roomCode !== this.roomCode || env.from === this.clientId) return;
    if (env.to && env.to !== this.clientId) return;

    if (env.type === '_local_join' && this.role === 'host') {
      if (this.connected && this._remoteClientId !== env.from) return;
      this._remoteClientId = env.from;
      this.connected = true;
      this._postLocalEnvelope('_local_accept');
      this._startHeartbeat();
      this.onStatus('connected', 'Adversaire connecté (Local) !');
      this.onConnect({ role: this.role, roomCode: this.roomCode, transport: this.transport });
      return;
    }

    if (env.type === '_local_accept' && this.role === 'guest' && !this.connected) {
      if (this._localJoinRetry) {
        clearInterval(this._localJoinRetry);
        this._localJoinRetry = null;
      }
      this._remoteClientId = env.from;
      this.connected = true;
      this._startHeartbeat();
      this.onStatus('connected', 'Connecté à la salle locale !');
      this.onConnect({ role: this.role, roomCode: this.roomCode, transport: this.transport });
      return;
    }

    if (env.type === '_local_bye' && this.connected) {
      this._stopHeartbeat();
      this.connected = false;
      this.onDisconnect('L\'adversaire a quitté la salle.');
      return;
    }

    if (env.type === '_local_msg' && this.connected && env.data) {
      if (env.data.type === '_ping') {
        this.send({ type: '_pong' });
        return;
      }
      if (env.data.type === '_pong') {
        this._lastPongAt = Date.now();
        return;
      }
      this.onMessage(env.data);
    }
  }

  _consumeRateToken(entry, now) {
    const dtSec = Math.max(0, (now - entry.lastTokenAt) / 1000);
    entry.lastTokenAt = now;
    entry.tokens = Math.min(DuelNetwork.RATE_BURST, entry.tokens + dtSec * DuelNetwork.RATE_REFILL_PER_SEC);
    if (entry.tokens < 1) return false;
    entry.tokens -= 1;
    return true;
  }

  _attachHostClient(conn, opSeq) {
    const peerId = (typeof conn.peer === 'string' && conn.peer) ? conn.peer : ('g_' + Math.random().toString(36).slice(2, 9));

    const existing = this.conns.get(peerId);
    if (existing) {
      if (existing.conn && existing.conn.open) {
        try { conn.close(); } catch (e) {}
        return;
      }
      if (existing.openTimer) clearTimeout(existing.openTimer);
      this.conns.delete(peerId);
      try { existing.conn.close(); } catch (e) {}
    }

    const now = Date.now();
    const entry = {
      conn,
      peerId,
      lastPongAt: now,
      opened: false,
      openTimer: null,
      tokens: DuelNetwork.RATE_BURST,
      lastTokenAt: now,
      lastPingReplyAt: 0
    };
    this.conns.set(peerId, entry);

    const dropEntry = (reason, notifyLeave) => {
      if (entry.openTimer) {
        clearTimeout(entry.openTimer);
        entry.openTimer = null;
      }
      if (this.conns.get(peerId) !== entry) return;
      this.conns.delete(peerId);
      if (notifyLeave && opSeq === this._opSeq) {
        this.onPeerLeave(peerId, reason);
      }
    };

    entry.openTimer = setTimeout(() => {
      if (this.conns.get(peerId) !== entry || entry.opened) return;
      dropEntry('délai ouverture', false);
      try { conn.close(); } catch (e) {}
    }, DuelNetwork.OPEN_TIMEOUT_MS);

    conn.on('open', () => {
      if (opSeq !== this._opSeq || this.conns.get(peerId) !== entry) {
        try { conn.close(); } catch (e) {}
        return;
      }
      entry.opened = true;
      if (entry.openTimer) {
        clearTimeout(entry.openTimer);
        entry.openTimer = null;
      }
      entry.lastPongAt = Date.now();
      this.onPeerJoin(peerId);
    });

    conn.on('data', (payload) => {
      if (opSeq !== this._opSeq || this.conns.get(peerId) !== entry) return;
      const t = Date.now();
      if (!this._consumeRateToken(entry, t)) return;
      if (!DuelNetwork._isValidPayload(payload, DuelNetwork.MAX_HOST_PAYLOAD_BYTES)) return;

      if (payload.type === '_ping') {
        if (t - entry.lastPingReplyAt >= 1000) {
          entry.lastPingReplyAt = t;
          this.sendTo(peerId, { type: '_pong' });
        }
        return;
      }
      if (payload.type === '_pong') {
        entry.lastPongAt = t;
        return;
      }
      this.onMessage(payload, peerId);
    });

    conn.on('close', () => dropEntry('déconnecté', entry.opened));
    conn.on('error', () => dropEntry('erreur réseau', entry.opened));
  }

  _attachGuestConnection(conn, opSeq, isDuel1v1 = false) {
    this.conn = conn;

    if (!isDuel1v1) {
      const watchIce = () => {
        const pc = conn && conn.peerConnection;
        if (!pc) return;
        const checkIce = () => {
          if (opSeq !== this._opSeq || this.conn !== conn || this.connected) return;
          const st = pc.iceConnectionState || pc.connectionState;
          if (st === 'failed') {
            this.disconnect(true);
            this.onError('La connexion P2P a échoué (réseau/pare-feu restrictif).');
          }
        };
        if (typeof pc.addEventListener === 'function') {
          pc.addEventListener('iceconnectionstatechange', checkIce);
          pc.addEventListener('connectionstatechange', checkIce);
        }
      };
      setTimeout(watchIce, 50);
    }

    conn.on('open', () => {
      if (opSeq !== this._opSeq || this.conn !== conn) {
        try { conn.close(); } catch (e) {}
        return;
      }
      this._clearJoinTimeout();
      this.connected = true;
      this._lastPongAt = Date.now();
      this._startHeartbeat();
      this.onStatus('connected', isDuel1v1 ? 'Adversaire connecté !' : `Connecté à la salle ${this.roomCode} !`);
      this.onConnect({ role: this.role, roomCode: this.roomCode, transport: this.transport });
    });

    conn.on('data', (payload) => {
      if (opSeq !== this._opSeq || this.conn !== conn) return;
      if (!DuelNetwork._isValidPayload(payload, DuelNetwork.MAX_GUEST_PAYLOAD_BYTES)) return;
      this._handleGuestPayload(payload);
    });

    conn.on('close', () => {
      if (opSeq !== this._opSeq || this.conn !== conn) return;
      const wasConnected = this.connected;
      this._stopHeartbeat();
      this.connected = false;
      this.conn = null;
      if (!isDuel1v1) this.disconnect(true);
      if (wasConnected) {
        this.onDisconnect(isDuel1v1 ? 'L\'adversaire s\'est déconnecté.' : 'L\'hôte a fermé la salle.');
      }
    });

    conn.on('error', () => {
      if (opSeq !== this._opSeq || this.conn !== conn) return;
      const wasConnected = this.connected;
      if (!isDuel1v1) this.disconnect(true);
      else this._clearJoinTimeout();
      if (wasConnected && !isDuel1v1) {
        this.onDisconnect('Erreur de connexion avec la salle.');
      } else {
        this.onError('La connexion P2P a échoué.');
      }
    });
  }

  _translatePeerError(err) {
    const t = err && err.type ? err.type : '';
    if (t === 'peer-unavailable') return `Aucune salle active avec le code "${this.roomCode}".`;
    if (t === 'unavailable-id') return 'Ce code de salle est déjà utilisé. Réessayez.';
    if (t === 'network' || t === 'server-error' || t === 'socket-error') {
      return 'Impossible de joindre le serveur en ligne (vérifiez votre connexion Internet).';
    }
    return 'Erreur de connexion réseau.';
  }

  sendTo(peerId, payload) {
    const entry = this.conns.get(peerId);
    if (!entry) return false;
    if (this.transport === 'mqtt') {
      if (!this.mqtt || !this.mqtt.connected) return false;
      const topic = this.mqttPrefix + this.roomCode + '/g/' + peerId;
      return this.mqtt.publish(topic, JSON.stringify({ _m: 'msg', payload }));
    }
    if (this.transport === 'ws') {
      if (!this.ws || this.ws.readyState !== 1) return false;
      try {
        this.ws.send(JSON.stringify({ type: '_ws_send_to', to: peerId, payload }));
        return true;
      } catch (e) {
        return false;
      }
    }
    if (!entry.conn || !entry.conn.open) return false;
    try {
      entry.conn.send(payload);
      return true;
    } catch (e) {
      return false;
    }
  }

  getBufferedAmount() {
    if (this.transport === 'ws' && this.ws) return this.ws.bufferedAmount || 0;
    if (this.transport === 'mqtt' && this.mqtt && this.mqtt.ws) return this.mqtt.ws.bufferedAmount || 0;
    return 0;
  }

  broadcast(payload, exceptPeerId = null) {
    if (this.transport === 'mqtt') {
      if (!this.mqtt || !this.mqtt.connected) return;
      const topic = this.mqttPrefix + this.roomCode + '/b';
      this.mqtt.publish(topic, JSON.stringify({ _m: 'bcast', except: exceptPeerId, payload }));
      return;
    }
    if (this.transport === 'ws') {
      if (!this.ws || this.ws.readyState !== 1) return;
      try {
        if (!exceptPeerId) {
          // Voie rapide zéro-copie côté Worker Cloudflare (préfixe 'B:')
          this.ws.send('B:' + JSON.stringify(payload));
        } else {
          this.ws.send(JSON.stringify({ type: '_ws_broadcast', except: exceptPeerId, payload }));
        }
      } catch (e) {}
      return;
    }
    for (const [pid, entry] of this.conns) {
      if (pid === exceptPeerId) continue;
      if (entry.conn && entry.conn.open) {
        try { entry.conn.send(payload); } catch (e) {}
      }
    }
  }

  send(payload) {
    if (!this.connected) return false;
    if (this.mode === 'duel1v1') {
      if (this.transport === 'local') {
        this._postLocalEnvelope('_local_msg', payload);
        return true;
      }
      if (this.conn && this.conn.open) {
        try {
          this.conn.send(payload);
          return true;
        } catch (e) {
          return false;
        }
      }
      return false;
    }
    if (this.role === 'host') {
      this.broadcast(payload);
      return true;
    }
    if (this.transport === 'mqtt') {
      if (!this.mqtt || !this.mqtt.connected) return false;
      const topic = this.mqttPrefix + this.roomCode + '/h';
      return this.mqtt.publish(topic, JSON.stringify({ _m: 'msg', from: this.mqttPeerId, payload }));
    }
    if (this.transport === 'ws') {
      if (!this.ws || this.ws.readyState !== 1) return false;
      try {
        this.ws.send(JSON.stringify(payload));
        return true;
      } catch (e) {
        return false;
      }
    }
    if (this.conn && this.conn.open) {
      try {
        this.conn.send(payload);
        return true;
      } catch (e) {
        return false;
      }
    }
    return false;
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    this._lastPongAt = Date.now();
    const opSeq = this._opSeq;
    this._pingInterval = setInterval(() => {
      if (!this.connected || opSeq !== this._opSeq) return;
      const now = Date.now();
      if (this.mode !== 'duel1v1' && this.role === 'host') {
        const timedOut = [];
        for (const [pid, entry] of this.conns) {
          if (now - entry.lastPongAt > 15000) {
            timedOut.push([pid, entry]);
          } else if (entry.opened) {
            this.sendTo(pid, { type: '_ping' });
          }
        }
        for (const [pid, entry] of timedOut) {
          if (entry.openTimer) {
            clearTimeout(entry.openTimer);
            entry.openTimer = null;
          }
          if (this.conns.get(pid) !== entry) continue;
          this.conns.delete(pid);
          if (this.transport === 'ws' && this.ws && this.ws.readyState === 1) {
            try { this.ws.send(JSON.stringify({ type: '_ws_drop_peer', peerId: pid })); } catch (e) {}
          } else if (entry.conn) {
            try { entry.conn.close(); } catch (e) {}
          }
          if (entry.opened) this.onPeerLeave(pid, 'délai dépassé');
        }
      } else {
        if (now - this._lastPongAt > (this.mode === 'duel1v1' ? 14000 : 15000)) {
          if (this.mode === 'duel1v1') {
            this.connected = false;
            this._stopHeartbeat();
            this.onDisconnect('Connexion perdue avec l\'adversaire.');
          } else {
            this.disconnect(true);
            this.onDisconnect('Connexion perdue avec la salle.');
          }
          return;
        }
        this.send({ type: '_ping' });
      }
    }, 3500);
  }

  _stopHeartbeat() {
    if (this._pingInterval) {
      clearInterval(this._pingInterval);
      this._pingInterval = null;
    }
  }

  _clearJoinTimeout() {
    if (this._joinTimeout) {
      clearTimeout(this._joinTimeout);
      this._joinTimeout = null;
    }
  }

  disconnect(silent = false) {
    this._opSeq++;
    if (this._cancelPendingOp) {
      const cancel = this._cancelPendingOp;
      this._cancelPendingOp = null;
      cancel();
    }
    this._clearJoinTimeout();
    this._stopHeartbeat();
    if (this._localJoinRetry) {
      clearInterval(this._localJoinRetry);
      this._localJoinRetry = null;
    }
    if (this.mode === 'duel1v1' && this.transport === 'local' && this.connected) {
      this._postLocalEnvelope('_local_bye');
    }
    const wasConnected = this.connected;
    this.connected = false;
    this.locked = false;
    this._remoteClientId = null;

    for (const [, entry] of this.conns) {
      if (entry.openTimer) clearTimeout(entry.openTimer);
      if (entry.conn) {
        try { entry.conn.close(); } catch (e) {}
      }
    }
    this.conns.clear();

    if (this.mqtt) {
      if (wasConnected && this.mqtt.connected && this.roomCode) {
        const baseTopic = this.mqttPrefix + this.roomCode;
        if (this.role === 'host') {
          this.mqtt.publish(baseTopic + '/b', JSON.stringify({ _m: 'host_closed' }));
        } else if (this.mqttPeerId) {
          this.mqtt.publish(baseTopic + '/h', JSON.stringify({ _m: 'leave', peerId: this.mqttPeerId }));
        }
      }
      this.mqtt.close(true);
      this.mqtt = null;
    }
    this.mqttPeerId = '';

    if (this.ws) {
      try { this.ws.close(); } catch (e) {}
      this.ws = null;
    }
    if (this.conn) {
      try { this.conn.close(); } catch (e) {}
      this.conn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch (e) {}
      this.peer = null;
    }
    if (this.bc) {
      try { this.bc.close(); } catch (e) {}
      this.bc = null;
    }
    if (this._storageListener) {
      window.removeEventListener('storage', this._storageListener);
      this._storageListener = null;
    }

    if (!silent && wasConnected) {
      this.onDisconnect('Déconnecté de la salle.');
    }
  }
}
