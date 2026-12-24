'use strict';

// =========================================================================
// MULTIJOUEUR AUTORITAIRE + SALLES PUBLIQUES / PRIVÉES + GROUPE PERSISTANT
// =========================================================================

const Multi = (() => {
  const GUEST_KEEPALIVE_MS = 80;
  const SNAPSHOT_INTERVAL_TICKS = 3;
  const MAX_SCORE = 100;

  let net = null;
  let phase = 'idle'; // idle | lobby | countdown | playing | finished
  let myId = 0;
  let clockOffsetMs = 0;
  let matchStartUtcMs = 0;
  let roster = [];
  let countdownTimers = [];
  let resultShown = false;
  let lastWinnerId = null;
  let lastAwards = [];
  let playerName = loadStoredName(BM.NAME_KEY);

  let roomMeta = {
    isPublic: false,
    isDefault: false,
    name: '',
    maxPlayers: 32
  };

  let roomConfig = {
    setsToWin: 3,
    timeLimit: 105,
    randomPositions: true,
    mapType: 'random_pick',
    chainMode: 'all',
    preset: 'random',
    startBombs: 1,
    startRange: 2,
    startSpeed: 1,
    enableSkulls: true,
    enableRevenge: true,
    enableMutators: true,
    enableAirdrops: true
  };

  let pendingEvents = [];
  let lastSentPhase = '';
  let lastInputSig = '';
  let lastInputSentAt = 0;
  let publicHeartbeatTimer = null;

  function sanitizeRoomConfig(raw) {
    const c = (raw && typeof raw === 'object') ? raw : {};
    const validMaps = Object.keys(MAP_DEFS);
    const validChains = ['all', 'enemies', 'off'];
    const validPresets = Object.keys(GAME_PRESETS);
    const preset = validPresets.includes(c.preset) ? c.preset : 'random';
    const pDef = GAME_PRESETS[preset] || GAME_PRESETS.random;
    return {
      setsToWin: sanitizeInt(c.setsToWin, 1, 5, 3),
      timeLimit: sanitizeInt(c.timeLimit, 20, 300, pDef.timeLimit),
      randomPositions: c.randomPositions !== false,
      mapType: validMaps.includes(c.mapType) ? c.mapType : 'random_pick',
      chainMode: validChains.includes(c.chainMode) ? c.chainMode : 'all',
      preset,
      startBombs: pDef.startBombs,
      startRange: pDef.startRange,
      startSpeed: pDef.startSpeed,
      enableSkulls: c.enableSkulls !== false,
      enableRevenge: c.enableRevenge !== false,
      enableMutators: c.enableMutators !== false,
      enableAirdrops: c.enableAirdrops !== false
    };
  }

  function sanitizeRosterList(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    const limit = Math.min(list.length, BM.MAX_MULTI_PLAYERS);
    for (let i = 0; i < limit; i++) {
      const r = list[i];
      if (!r || typeof r !== 'object') continue;
      const id = sanitizeInt(r.id, 0, 10000, -1);
      if (id < 0 || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id, peerId: null,
        name: sanitizeName(r.name),
        colorIndex: sanitizeInt(r.colorIndex, 0, PLAYER_PALETTES.length - 1, id % PLAYER_PALETTES.length),
        rematch: !!r.rematch,
        connected: r.connected !== false
      });
    }
    return out;
  }

  function publicRoster() {
    return roster.map((p) => ({
      id: p.id, name: p.name, colorIndex: p.colorIndex,
      rematch: !!p.rematch, connected: p.connected !== false
    }));
  }

  function clearCountdownTimers() {
    for (const id of countdownTimers) clearTimeout(id);
    countdownTimers = [];
  }

  function stopPublicHeartbeat(removeFromDir = false) {
    if (publicHeartbeatTimer) {
      clearInterval(publicHeartbeatTimer);
      publicHeartbeatTimer = null;
    }
    if (removeFromDir && roomMeta.isPublic && net && net.role === 'host' && net.roomCode) {
      LobbyAPI.removeRoom(net.roomCode);
    }
  }

  function syncPublicDirectory(statusOverride = null) {
    if (!roomMeta.isPublic || !net || net.role !== 'host' || !net.connected || !net.roomCode) return;
    const status = statusOverride || ((phase === 'playing' || phase === 'countdown') ? 'playing' : 'waiting');
    const connectedCount = roster.filter((p) => p.connected !== false).length;
    LobbyAPI.upsertRoom({
      code: net.roomCode,
      name: roomMeta.name || `Salle ${net.roomCode}`,
      hostName: playerName,
      isDefault: !!roomMeta.isDefault,
      status,
      players: connectedCount,
      maxPlayers: roomMeta.maxPlayers || 32,
      mapType: roomConfig.mapType,
      preset: roomConfig.preset,
      setsToWin: roomConfig.setsToWin,
      timeLimit: roomConfig.timeLimit
    });
  }

  function startPublicHeartbeat() {
    stopPublicHeartbeat(false);
    if (!roomMeta.isPublic) return;
    syncPublicDirectory();
    publicHeartbeatTimer = setInterval(() => syncPublicDirectory(), 10000);
  }

  function resetHooks() {
    sfx.onSfxEvent = null;
    engine.onVisualEvent = null;
    pendingEvents = [];
    lastSentPhase = '';
    lastInputSig = '';
    lastInputSentAt = 0;
  }

  function ensureNet() {
    if (net) return net;
    net = new DuelNetwork({
      game: 'bomberman',
      onStatus: (status, msg) => Menus.setRoomStatus(msg, status),
      onConnect: () => { net.send({ type: 'hello', name: playerName }); },
      onPeerJoin: () => {},
      onPeerLeave: (peerId) => onHostPeerLeave(peerId),
      onMessage: onMessage,
      onDisconnect: onDisconnect,
      onError: (msg) => {
        Menus.setRoomBusy(false);
        Menus.setRoomError(msg);
      }
    });
    return net;
  }

  function pickUnusedColorIndex() {
    const used = new Set(roster.map((p) => p.colorIndex));
    for (let i = 0; i < PLAYER_PALETTES.length; i++) if (!used.has(i)) return i;
    return roster.length % PLAYER_PALETTES.length;
  }

  function setPlayerName(raw) {
    playerName = sanitizeName(raw, playerName);
    saveStoredName(BM.NAME_KEY, playerName);
    return playerName;
  }

  function getPlayerName() { return playerName; }
  function getRoomConfig() { return { ...roomConfig }; }
  function getRoomMeta() { return { ...roomMeta, code: net ? net.roomCode : '' }; }

  function updateHostConfig(partial) {
    roomConfig = sanitizeRoomConfig({ ...roomConfig, ...partial });
    if (net && net.role === 'host' && net.connected && phase === 'lobby') {
      net.broadcast({
        type: 'roster',
        players: publicRoster(),
        config: roomConfig,
        roomCode: net.roomCode,
        roomMeta
      });
      syncPublicDirectory('waiting');
      Menus.renderActiveLobby(roster, myId, true, roomConfig, getRoomMeta());
    }
  }

  async function createRoom({ rawName, roomName, isPublic, maxPlayers, config }) {
    setPlayerName(rawName);
    stopPublicHeartbeat(true);
    clearCountdownTimers();
    resetHooks();
    if (net) net.disconnect(true);

    phase = 'lobby';
    roster = [];
    roomConfig = sanitizeRoomConfig(config || roomConfig);
    roomMeta = {
      isPublic: !!isPublic,
      isDefault: false,
      name: String(roomName || '').trim().slice(0, 32) || `Salle de ${playerName}`,
      maxPlayers: sanitizeInt(maxPlayers, 2, 32, 32)
    };

    Menus.setRoomError('');
    Menus.setRoomBusy(true);
    const code = await ensureNet().hostRoom(roomMeta.maxPlayers);
    if (phase !== 'lobby') return false;
    Menus.setRoomBusy(false);
    if (!code) return false;

    myId = 0;
    roster = [{ id: 0, peerId: 'host', name: playerName, colorIndex: 0, rematch: false, connected: true }];
    if (roomMeta.isPublic) startPublicHeartbeat();
    Menus.openActiveLobbyView(roster, myId, true, roomConfig, getRoomMeta());
    Menus.setRoomStatus(`Salle ${code} ${roomMeta.isPublic ? 'publique' : 'privée'} prête — 1 joueur`, 'connected');
    return true;
  }

  async function joinRoomByCode(rawCode, rawName) {
    setPlayerName(rawName);
    stopPublicHeartbeat(true);
    clearCountdownTimers();
    resetHooks();
    if (net) net.disconnect(true);

    phase = 'lobby';
    roster = [];
    roomMeta = { isPublic: false, isDefault: false, name: '', maxPlayers: 32 };
    Menus.setRoomError('');
    Menus.setRoomBusy(true);
    const ok = await ensureNet().joinRoom(rawCode);
    if (phase !== 'lobby') return false;
    if (!ok) Menus.setRoomBusy(false);
    return ok;
  }

  async function joinPublicRoom(room, rawName) {
    if (!room || !room.code) return false;
    setPlayerName(rawName);
    stopPublicHeartbeat(true);
    clearCountdownTimers();
    resetHooks();
    if (net) net.disconnect(true);

    phase = 'lobby';
    roster = [];
    roomConfig = sanitizeRoomConfig({
      mapType: room.mapType,
      preset: room.preset,
      setsToWin: room.setsToWin,
      timeLimit: room.timeLimit
    });
    roomMeta = {
      isPublic: true,
      isDefault: !!room.isDefault,
      name: room.name || `Salle ${room.code}`,
      maxPlayers: room.maxPlayers || 32
    };

    Menus.setRoomError('');
    Menus.setRoomBusy(true);
    const res = await ensureNet().joinOrHostRoom(room.code, roomMeta.maxPlayers);
    if (phase !== 'lobby') return false;
    Menus.setRoomBusy(false);
    if (!res || !res.ok) return false;

    if (res.role === 'host') {
      myId = 0;
      roster = [{ id: 0, peerId: 'host', name: playerName, colorIndex: 0, rematch: false, connected: true }];
      startPublicHeartbeat();
      Menus.openActiveLobbyView(roster, myId, true, roomConfig, getRoomMeta());
      Menus.setRoomStatus(`${roomMeta.name} (${room.code}) — tu es le chef de la salle !`, 'connected');
    }
    return true;
  }

  function beginMatch() {
    if (!net || net.role !== 'host') return;
    roster = roster.filter((p) => p.connected !== false);
    if (roster.length < 2) {
      HUD.updateRematchUi(roster, myId, false);
      return;
    }

    net.setLocked(true);
    for (const p of roster) p.rematch = false;

    const seed = utcSeed();
    const hostNowMs = Date.now();
    const startUtcMs = hostNowMs + 3300;
    const payload = {
      type: 'start',
      seed,
      config: roomConfig,
      hostNowMs,
      matchStartUtcMs: startUtcMs,
      players: publicRoster()
    };
    net.broadcast(payload);
    clockOffsetMs = 0;
    // Passer la salle en 'playing' -> si c'est la salle publique par défaut, le Worker ouvre aussitôt la suivante !
    syncPublicDirectory('playing');
    runCountdown(seed, roomConfig, startUtcMs, payload.players);
  }

  function runCountdown(seed, cfg, startUtcMs, players) {
    phase = 'countdown';
    resultShown = false;
    lastWinnerId = null;
    lastAwards = [];
    resetHooks();
    roomConfig = sanitizeRoomConfig(cfg);
    matchStartUtcMs = Number.isFinite(startUtcMs) ? startUtcMs : (Date.now() + clockOffsetMs + 3300);

    if (net && net.role === 'host') {
      for (const p of roster) p.rematch = false;
    } else {
      roster = sanitizeRosterList(players);
    }

    clearCountdownTimers();
    Menus.hideAllModals();

    const isHostNow = !!(net && net.role === 'host');
    engine.networkMode = true;
    engine.isHost = isHostNow;
    engine.localPlayerId = myId;

    const matchRoster = roster.map((p) => ({
      id: p.id,
      name: p.id === myId ? `${p.name} (Vous)` : p.name,
      colorIndex: p.colorIndex,
      isBot: false,
      isRemote: p.id !== myId,
      disconnected: false
    }));

    engine.configureMatch({
      ...roomConfig,
      playerCount: matchRoster.length,
      seed: seed >>> 0,
      roster: matchRoster,
      startInCountdown: true
    });
    Renderer.resizeCanvas();

    const cdOverlay = document.getElementById('countdownOverlay');
    cdOverlay.classList.add('hidden');
    const delayToStart = Math.max(2200, Math.min(5500, matchStartUtcMs - (Date.now() + clockOffsetMs)));

    MatchIntro.play({
      round: engine.roundNumber,
      map: engine.effectiveMap,
      preset: engine.effectivePreset,
      mutator: engine.roundMutator,
      cols: engine.cols,
      rows: engine.rows,
      startBombs: engine.roundStartBombs,
      startRange: engine.roundStartRange,
      startSpeed: engine.roundStartSpeed,
      timeLimit: engine.roundTimeLimit,
      randomMap: roomConfig.mapType === 'random_pick',
      randomPreset: roomConfig.preset === 'random',
      randomMutator: roomConfig.enableMutators !== false,
      durationMs: delayToStart,
      onComplete: () => {
        if (phase !== 'countdown') return;
        clearCountdownTimers();
        cdOverlay.classList.add('hidden');
        phase = 'playing';
        engine.phase = 'playing';
        engine.showBanner('GO !', '', 0.75);
        if (isHostNow) {
          sfx.onSfxEvent = (name, arg) => pendingEvents.push(['sfx', name, arg]);
          engine.onVisualEvent = (ev) => pendingEvents.push(ev);
          broadcastSnapshot(true);
        }
      }
    });
  }

  function broadcastSnapshot(force = false) {
    if (!net || net.role !== 'host' || !net.connected) return;
    const phaseChanged = (engine.phase !== lastSentPhase);
    if (!force && !phaseChanged && (engine.tick % SNAPSHOT_INTERVAL_TICKS !== 0)) return;
    lastSentPhase = engine.phase;
    const events = pendingEvents;
    pendingEvents = [];
    net.broadcast(engine.encodeCompactSnapshot(events));
  }

  function onHostTick() {
    if (phase !== 'playing' || !net || net.role !== 'host') return;
    broadcastSnapshot(false);
  }

  function onGuestTick(localInput) {
    if (phase !== 'playing' || !net || net.role === 'host' || !net.connected) return;
    const sig = `${localInput.dx},${localInput.dy},${localInput.lastAxis},${localInput.btnA ? 1 : 0},${localInput.btnB ? 1 : 0}`;
    const now = performance.now();
    if (sig !== lastInputSig || localInput.btnA || localInput.btnB || (now - lastInputSentAt >= GUEST_KEEPALIVE_MS)) {
      lastInputSig = sig;
      lastInputSentAt = now;
      net.send({ type: 'in', dx: localInput.dx, dy: localInput.dy, la: localInput.lastAxis, a: localInput.btnA ? 1 : 0, b: localInput.btnB ? 1 : 0 });
    }
  }

  function sendEmote(emoji) {
    if (!EMOTES.includes(emoji)) return;
    if (!engine.networkMode || engine.isHost) {
      engine.triggerEmote(engine.localPlayerId, emoji);
    } else if (net && net.connected) {
      net.send({ type: 'em', emoji });
    }
  }

  function onHostMatchEnd(winnerIdx) {
    if (!net || net.role !== 'host') return;
    const winner = engine.players[winnerIdx];
    const winnerId = winner ? winner.id : null;
    lastAwards = engine.computeAwards();
    broadcastSnapshot(true);
    net.broadcast({
      type: 'game_end',
      winnerId,
      scores: [...engine.scores],
      players: publicRoster(),
      awards: lastAwards
    });
    showMultiResult(winnerId, false, lastAwards);
  }

  function returnGroupToLobby() {
    if (!net || !net.connected || net.role !== 'host') return;
    clearCountdownTimers();
    MatchIntro.hide();
    resetHooks();
    document.getElementById('countdownOverlay').classList.add('hidden');
    net.setLocked(false);
    phase = 'lobby';
    engine.phase = 'menu';
    roster = roster.filter((p) => p.connected !== false);
    for (const p of roster) p.rematch = false;
    // Une fois la partie par défaut terminée, le groupe reste en salle personnalisée publique
    roomMeta.isDefault = false;
    syncPublicDirectory('waiting');
    net.broadcast({
      type: 'back_lobby',
      players: publicRoster(),
      config: roomConfig,
      roomCode: net.roomCode,
      roomMeta
    });
    Menus.openActiveLobbyView(roster, myId, true, roomConfig, getRoomMeta());
    Menus.setRoomStatus(`Groupe conservé (${roster.length} joueurs) — choisis la prochaine carte !`, 'connected');
  }

  function onMessage(m, fromPeerId) {
    if (net && net.role === 'host') handleHostMessage(m, fromPeerId);
    else handleGuestMessage(m);
  }

  function handleHostMessage(m, fromPeerId) {
    switch (m.type) {
      case 'hello': {
        if (phase !== 'lobby') return;
        const cleanName = sanitizeName(m.name);
        let player = roster.find((p) => p.peerId === fromPeerId);
        if (!player) {
          if (roster.length >= roomMeta.maxPlayers) return;
          const nextId = roster.reduce((mx, p) => Math.max(mx, p.id), 0) + 1;
          player = { id: nextId, peerId: fromPeerId, name: cleanName, colorIndex: pickUnusedColorIndex(), rematch: false, connected: true };
          roster.push(player);
        } else {
          player.name = cleanName;
          player.connected = true;
        }
        net.sendTo(fromPeerId, { type: 'welcome', yourId: player.id, config: roomConfig, roomCode: net.roomCode, roomMeta });
        net.broadcast({ type: 'roster', players: publicRoster(), config: roomConfig, roomCode: net.roomCode, roomMeta });
        syncPublicDirectory('waiting');
        Menus.renderActiveLobby(roster, myId, true, roomConfig, getRoomMeta());
        Menus.setRoomStatus(`Salle ${net.roomCode} — ${roster.length}/${roomMeta.maxPlayers} joueur(s)`, 'connected');
        break;
      }
      case 'in': {
        if (phase !== 'playing') return;
        const p = roster.find((x) => x.peerId === fromPeerId);
        if (p) engine.setRemoteInput(p.id, { dx: m.dx, dy: m.dy, lastAxis: m.la, btnA: !!m.a, btnB: !!m.b });
        break;
      }
      case 'em': {
        if (phase !== 'playing' && phase !== 'countdown') return;
        const p = roster.find((x) => x.peerId === fromPeerId);
        if (p && typeof m.emoji === 'string' && EMOTES.includes(m.emoji)) engine.triggerEmote(p.id, m.emoji);
        break;
      }
      case 'rename': {
        if (phase !== 'finished' && phase !== 'lobby') return;
        const p = roster.find((x) => x.peerId === fromPeerId);
        if (!p || typeof m.name !== 'string') return;
        p.name = sanitizeName(m.name, p.name);
        if (phase === 'finished') {
          const ep = engine.players.find((x) => x.id === p.id);
          if (ep) ep.name = p.name;
          net.broadcast({ type: 'rematch_sync', players: publicRoster() });
          HUD.renderMultiResultBoard(roster, myId, lastWinnerId);
        } else {
          net.broadcast({ type: 'roster', players: publicRoster(), config: roomConfig, roomCode: net.roomCode, roomMeta });
          Menus.renderActiveLobby(roster, myId, true, roomConfig, getRoomMeta());
        }
        break;
      }
      case 'rematch': {
        if (phase !== 'finished') return;
        const p = roster.find((x) => x.peerId === fromPeerId);
        if (!p) return;
        if (typeof m.name === 'string' && m.name.trim()) {
          p.name = sanitizeName(m.name, p.name);
          const ep = engine.players.find((x) => x.id === p.id);
          if (ep) ep.name = p.name;
        }
        p.rematch = true;
        net.broadcast({ type: 'rematch_sync', players: publicRoster() });
        HUD.renderMultiResultBoard(roster, myId, lastWinnerId);
        HUD.updateRematchUi(roster, myId, false);
        checkAllRematch();
        break;
      }
    }
  }

  function handleGuestMessage(m) {
    switch (m.type) {
      case 'welcome':
        if (phase !== 'lobby') return;
        myId = sanitizeInt(m.yourId, 0, 10000, 0);
        roomConfig = sanitizeRoomConfig(m.config);
        if (m.roomMeta) Object.assign(roomMeta, m.roomMeta);
        break;
      case 'roster': {
        if (phase !== 'lobby') return;
        roster = sanitizeRosterList(m.players);
        roomConfig = sanitizeRoomConfig(m.config);
        if (m.roomMeta) Object.assign(roomMeta, m.roomMeta);
        Menus.setRoomBusy(false);
        Menus.openActiveLobbyView(roster, myId, false, roomConfig, getRoomMeta());
        Menus.setRoomStatus(`Salle ${net.roomCode || m.roomCode} — ${roster.length} joueur(s) en attente…`, 'connected');
        break;
      }
      case 'back_lobby': {
        clearCountdownTimers();
        resetHooks();
        document.getElementById('countdownOverlay').classList.add('hidden');
        phase = 'lobby';
        engine.phase = 'menu';
        roster = sanitizeRosterList(m.players);
        roomConfig = sanitizeRoomConfig(m.config);
        if (m.roomMeta) Object.assign(roomMeta, m.roomMeta);
        Menus.openActiveLobbyView(roster, myId, false, roomConfig, getRoomMeta());
        Menus.setRoomStatus(`Le chef prépare la prochaine manche (${roster.length} joueurs)…`, 'connected');
        break;
      }
      case 'start': {
        if (phase !== 'lobby' && phase !== 'finished') return;
        const hostNow = Number.isFinite(m.hostNowMs) ? m.hostNowMs : Date.now();
        clockOffsetMs = hostNow - Date.now();
        runCountdown((m.seed >>> 0), m.config, Number.isFinite(m.matchStartUtcMs) ? m.matchStartUtcMs : (hostNow + 3300), m.players);
        break;
      }
      case 'st':
        if (phase === 'playing' || phase === 'countdown') engine.applyCompactSnapshot(m);
        break;
      case 'game_end':
        if (phase !== 'playing' && phase !== 'countdown') return;
        if (Array.isArray(m.scores)) engine.scores = m.scores.map((s) => sanitizeInt(s, 0, MAX_SCORE, 0));
        if (Array.isArray(m.players)) { const clean = sanitizeRosterList(m.players); if (clean.length) roster = clean; }
        lastAwards = Array.isArray(m.awards) ? m.awards : [];
        engine.phase = 'match_over';
        showMultiResult(m.winnerId === null || m.winnerId === undefined ? null : sanitizeInt(m.winnerId, 0, 10000, 0), false, lastAwards);
        break;
      case 'rematch_sync':
        if (phase !== 'finished') return;
        if (Array.isArray(m.players)) {
          const clean = sanitizeRosterList(m.players);
          for (const cp of clean) {
            const cur = roster.find((x) => x.id === cp.id);
            if (cur) {
              cur.name = cp.name; cur.rematch = cp.rematch;
              const ep = engine.players.find((x) => x.id === cp.id);
              if (ep) ep.name = cp.name;
            }
          }
          roster = roster.filter((x) => clean.some((cp) => cp.id === x.id));
        }
        HUD.renderMultiResultBoard(roster, myId, lastWinnerId);
        HUD.updateRematchUi(roster, myId, false);
        break;
    }
  }

  function onHostPeerLeave(peerId) {
    const idx = roster.findIndex((p) => p.peerId === peerId);
    if (idx < 0) return;
    const leaving = roster[idx];

    if (phase === 'lobby') {
      roster.splice(idx, 1);
      net.broadcast({ type: 'roster', players: publicRoster(), config: roomConfig, roomCode: net.roomCode, roomMeta });
      syncPublicDirectory('waiting');
      Menus.renderActiveLobby(roster, myId, true, roomConfig, getRoomMeta());
      return;
    }

    if (phase === 'playing' || phase === 'countdown') {
      leaving.connected = false;
      const ep = engine.players.find((p) => p.id === leaving.id);
      if (ep) { ep.disconnected = true; ep.revenge = false; if (ep.alive) Combat.killPlayer(engine, ep, -1); }
      const connectedRoster = roster.filter((p) => p.connected !== false);
      if (connectedRoster.length < 2) {
        clearCountdownTimers();
        document.getElementById('countdownOverlay').classList.add('hidden');
        engine.phase = 'match_over';
        const survivor = connectedRoster[0];
        lastAwards = engine.computeAwards();
        net.broadcast({ type: 'game_end', winnerId: survivor ? survivor.id : null, scores: [...engine.scores], players: publicRoster(), awards: lastAwards });
        showMultiResult(survivor ? survivor.id : null, true, lastAwards);
      } else {
        engine.showBanner(`${leaving.name} déconnecté`, `${connectedRoster.length} joueurs restants`, 1.8);
      }
      return;
    }

    if (phase === 'finished') {
      roster.splice(idx, 1);
      net.broadcast({ type: 'rematch_sync', players: publicRoster() });
      HUD.renderMultiResultBoard(roster, myId, lastWinnerId);
      HUD.updateRematchUi(roster, myId, false);
      checkAllRematch();
    }
  }

  function onDisconnect(reason) {
    stopPublicHeartbeat(false);
    clearCountdownTimers();
    MatchIntro.hide();
    resetHooks();
    document.getElementById('countdownOverlay').classList.add('hidden');
    if (phase === 'playing' || phase === 'countdown') {
      engine.phase = 'match_over';
      phase = 'finished';
      HUD.showDisconnectModal(reason || 'Connexion perdue avec la salle.');
    } else if (phase === 'finished') {
      HUD.updateRematchUi(roster, myId, true);
    } else if (phase === 'lobby') {
      Menus.setRoomError(reason || 'Connexion perdue.');
      Menus.setRoomBusy(false);
    }
  }

  function showMultiResult(winnerId, gone = false, awards = []) {
    if (resultShown) return;
    resultShown = true;
    clearCountdownTimers();
    MatchIntro.hide();
    resetHooks();
    document.getElementById('countdownOverlay').classList.add('hidden');
    phase = 'finished';
    lastWinnerId = winnerId;
    if (net && net.role === 'host') {
      net.setLocked(false);
      roster = roster.filter((p) => p.connected !== false);
      for (const p of roster) p.rematch = false;
      net.broadcast({ type: 'rematch_sync', players: publicRoster() });
    } else {
      for (const p of roster) p.rematch = false;
    }
    HUD.showMultiResultModal(roster, myId, winnerId, playerName, awards, !!(net && net.role === 'host'));
    HUD.updateRematchUi(roster, myId, gone || roster.length < 2);
  }

  function updateLocalName(rawName) {
    setPlayerName(rawName);
    const me = roster.find((p) => p.id === myId);
    if (me) me.name = playerName;
    const ep = engine.players.find((p) => p.id === myId);
    if (ep) ep.name = `${playerName} (Vous)`;
    if (!net || !net.connected) return;
    if (phase === 'finished') {
      HUD.renderMultiResultBoard(roster, myId, lastWinnerId);
      if (net.role === 'host') net.broadcast({ type: 'rematch_sync', players: publicRoster() });
      else net.send({ type: 'rename', name: playerName });
    }
  }

  function rematch() {
    if (!net || !net.connected || phase !== 'finished') return;
    const goNameEl = document.getElementById('goName');
    if (goNameEl && goNameEl.value.trim()) setPlayerName(goNameEl.value);
    const me = roster.find((p) => p.id === myId);
    if (me) { me.name = playerName; me.rematch = true; }
    HUD.renderMultiResultBoard(roster, myId, lastWinnerId);
    if (net.role === 'host') {
      net.broadcast({ type: 'rematch_sync', players: publicRoster() });
      HUD.updateRematchUi(roster, myId, false);
      checkAllRematch();
    } else {
      net.send({ type: 'rematch', name: playerName });
      HUD.updateRematchUi(roster, myId, false);
    }
  }

  function checkAllRematch() {
    if (!net || net.role !== 'host' || phase !== 'finished' || roster.length < 2) return;
    if (roster.every((p) => p.rematch)) beginMatch();
  }

  function leave() {
    stopPublicHeartbeat(true);
    clearCountdownTimers();
    MatchIntro.hide();
    resetHooks();
    document.getElementById('countdownOverlay').classList.add('hidden');
    if (net) net.disconnect(true);
    engine.networkMode = false;
    engine.isHost = true;
    engine.phase = 'menu';
    phase = 'idle';
    roster = [];
    resultShown = false;
    lastWinnerId = null;
  }

  window.addEventListener('beforeunload', () => {
    if (roomMeta.isPublic && net && net.role === 'host' && net.roomCode && navigator.sendBeacon) {
      try {
        navigator.sendBeacon('/api/bomberman/public/remove', JSON.stringify({ code: net.roomCode }));
      } catch (e) {}
    }
  });

  function isActive() { return phase === 'countdown' || phase === 'playing' || phase === 'finished'; }
  function isHost() { return !!(net && net.role === 'host'); }

  return {
    getPlayerName,
    setPlayerName,
    getRoomConfig,
    getRoomMeta,
    updateHostConfig,
    createRoom,
    joinRoomByCode,
    joinPublicRoom,
    beginMatch,
    rematch,
    returnGroupToLobby,
    sendEmote,
    leave,
    updateLocalName,
    onHostTick,
    onGuestTick,
    onHostMatchEnd,
    isActive,
    isHost
  };
})();
