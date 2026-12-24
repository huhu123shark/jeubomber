'use strict';

// =========================================================================
// MODE MULTIJOUEUR EN LIGNE (SALON SANS EFFECTIF PRÉDÉFINI)
// Architecture réseau du jeu (DuelNetwork + SharedRoom) :
// - Le salon compte simplement les joueurs connectés (pas de max affiché).
// - La carte s'agrandit automatiquement selon le nombre de joueurs.
// - Simulation autoritaire 60 Hz chez l'hôte + snapshots compacts 20 Hz.
// - Décompte synchronisé UTC, classement final, renommage et Revanche.
// =========================================================================

const Multi = (() => {
  const GUEST_KEEPALIVE_MS = 80;
  const SNAPSHOT_INTERVAL_TICKS = 3; // 20 Hz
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
  let playerName = loadStoredName(BM.NAME_KEY);

  let roomConfig = {
    setsToWin: 3,
    timeLimit: 120,
    randomPositions: false,
    mapType: 'classic',
    chainMode: 'all',
    preset: 'classic',
    enableSkulls: true,
    enableRevenge: true,
    enableAirdrops: true
  };
  let lastAwards = [];

  let pendingEvents = [];
  let lastSentPhase = '';
  let lastInputSig = '';
  let lastInputSentAt = 0;

  function sanitizeRoomConfig(raw) {
    const c = (raw && typeof raw === 'object') ? raw : {};
    const validMaps = ['classic', 'random', 'open', 'cross', 'ice'];
    const validChains = ['all', 'enemies', 'off'];
    const validPresets = ['classic', 'chaos', 'express'];
    const preset = validPresets.includes(c.preset) ? c.preset : 'classic';
    const pDef = GAME_PRESETS[preset] || GAME_PRESETS.classic;
    return {
      setsToWin: sanitizeInt(c.setsToWin, 1, 5, 3),
      timeLimit: sanitizeInt(c.timeLimit, 20, 300, pDef.timeLimit),
      randomPositions: !!c.randomPositions,
      mapType: validMaps.includes(c.mapType) ? c.mapType : 'classic',
      chainMode: validChains.includes(c.chainMode) ? c.chainMode : 'all',
      preset,
      startBombs: pDef.startBombs,
      startRange: pDef.startRange,
      startSpeed: pDef.startSpeed,
      enableSkulls: c.enableSkulls !== false,
      enableRevenge: c.enableRevenge !== false,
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
        id,
        peerId: null,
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
      id: p.id,
      name: p.name,
      colorIndex: p.colorIndex,
      rematch: !!p.rematch,
      connected: p.connected !== false
    }));
  }

  function clearCountdownTimers() {
    for (const id of countdownTimers) clearTimeout(id);
    countdownTimers = [];
  }

  function resetHooks() {
    sfx.onSfxEvent = null;
    engine.onVisualEvent = null;
    pendingEvents = [];
    lastSentPhase = '';
    lastInputSig = '';
    lastInputSentAt = 0;
  }

  function setLobbyStatus(msg, kind) {
    const el = document.getElementById('lobbyStatus');
    el.textContent = msg || '';
    el.dataset.kind = kind || '';
  }

  function setLobbyError(msg) {
    const el = document.getElementById('lobbyError');
    el.textContent = msg || '';
    el.classList.toggle('hidden', !msg);
  }

  function setLobbyBusy(b) {
    document.getElementById('lobbyCreate').disabled = b;
    document.getElementById('lobbyJoin').disabled = b;
  }

  function hideHostLobbyUi() {
    document.getElementById('lobbyRoom').classList.add('hidden');
    document.getElementById('lobbyStartNow').classList.add('hidden');
    document.getElementById('lobbyPlayers').classList.add('hidden');
  }

  function syncHostConfigControls() {
    const isHost = !!(net && net.role === 'host');
    const wrap = document.getElementById('lobbyConfigFields');
    if (wrap) {
      wrap.querySelectorAll('select').forEach((sel) => {
        sel.disabled = net && net.connected && !isHost;
      });
    }
    document.getElementById('lobby-sets').value = String(roomConfig.setsToWin);
    document.getElementById('lobby-time').value = String(roomConfig.timeLimit);
    document.getElementById('lobby-random-pos').value = roomConfig.randomPositions ? '1' : '0';
    document.getElementById('lobby-map').value = roomConfig.mapType;
    document.getElementById('lobby-chain').value = roomConfig.chainMode;
    document.getElementById('lobby-skulls').value = roomConfig.enableSkulls ? '1' : '0';
    document.getElementById('lobby-revenge').value = roomConfig.enableRevenge ? '1' : '0';
    document.querySelectorAll('#lobbyPresetBar .preset-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === roomConfig.preset);
      btn.disabled = !!(net && net.connected && !isHost);
    });
  }

  function applyLobbyPreset(presetKey) {
    if (net && net.connected && net.role !== 'host') return;
    const def = GAME_PRESETS[presetKey] || GAME_PRESETS.classic;
    roomConfig = sanitizeRoomConfig({
      ...roomConfig,
      preset: presetKey,
      timeLimit: def.timeLimit,
      enableSkulls: def.enableSkulls,
      enableRevenge: def.enableRevenge,
      enableAirdrops: def.enableAirdrops,
      chainMode: def.chainMode
    });
    syncHostConfigControls();
    if (net && net.role === 'host' && net.connected && phase === 'lobby') {
      net.broadcast({
        type: 'roster',
        players: publicRoster(),
        config: roomConfig,
        roomCode: net.roomCode
      });
    }
  }

  function readHostConfigFromUi() {
    roomConfig = sanitizeRoomConfig({
      ...roomConfig,
      setsToWin: parseInt(document.getElementById('lobby-sets').value, 10),
      timeLimit: parseInt(document.getElementById('lobby-time').value, 10),
      randomPositions: document.getElementById('lobby-random-pos').value === '1',
      mapType: document.getElementById('lobby-map').value,
      chainMode: document.getElementById('lobby-chain').value,
      enableSkulls: document.getElementById('lobby-skulls').value === '1',
      enableRevenge: document.getElementById('lobby-revenge').value === '1'
    });
    if (net && net.role === 'host' && net.connected && phase === 'lobby') {
      net.broadcast({
        type: 'roster',
        players: publicRoster(),
        config: roomConfig,
        roomCode: net.roomCode
      });
      renderLobbyPlayers();
    }
  }

  function renderLobbyPlayers() {
    SharedRoom.renderLobbyPlayers({
      boxEl: document.getElementById('lobbyPlayers'),
      startBtnEl: document.getElementById('lobbyStartNow'),
      roster,
      myId,
      isHost: !!(net && net.role === 'host'),
      inLobby: phase === 'lobby',
      titleText: `Joueurs dans la salle (${roster.length}) • ${roomConfig.setsToWin} trophées`,
      startReadyText: `▶ Lancer la partie (${roster.length} joueurs)`
    });
  }

  function ensureNet() {
    if (net) return net;
    net = new DuelNetwork({
      game: 'bomberman',
      onStatus: (status, msg) => setLobbyStatus(msg, status),
      onConnect: () => {
        net.send({ type: 'hello', name: playerName });
      },
      onPeerJoin: () => {},
      onPeerLeave: (peerId) => onHostPeerLeave(peerId),
      onMessage: onMessage,
      onDisconnect: onDisconnect,
      onError: (msg) => {
        setLobbyBusy(false);
        setLobbyError(msg);
      }
    });
    return net;
  }

  function applyName() {
    const raw = document.getElementById('lobbyName').value;
    playerName = sanitizeName(raw, playerName);
    saveStoredName(BM.NAME_KEY, playerName);
  }

  function openLobby() {
    clearCountdownTimers();
    resetHooks();
    if (net) net.disconnect(true);
    engine.networkMode = false;
    engine.isHost = true;
    engine.phase = 'menu';
    roster = [];
    phase = 'lobby';
    ensureNet();
    document.getElementById('lobbyName').value = playerName;
    document.getElementById('lobbyJoinCode').value = '';
    hideHostLobbyUi();
    setLobbyError('');
    setLobbyStatus('', '');
    setLobbyBusy(false);
    syncHostConfigControls();
    UI.showModal('lobby-modal');
  }

  function closeLobby() {
    clearCountdownTimers();
    resetHooks();
    if (net) net.disconnect(true);
    engine.networkMode = false;
    engine.isHost = true;
    engine.phase = 'menu';
    roster = [];
    phase = 'idle';
    UI.showModal('setup-modal');
  }

  function pickUnusedColorIndex() {
    const used = new Set(roster.map((p) => p.colorIndex));
    for (let i = 0; i < PLAYER_PALETTES.length; i++) {
      if (!used.has(i)) return i;
    }
    return roster.length % PLAYER_PALETTES.length;
  }

  async function createRoom() {
    applyName();
    document.getElementById('lobbyJoinCode').value = '';
    hideHostLobbyUi();
    roster = [];
    setLobbyError('');
    setLobbyBusy(true);
    readHostConfigFromUi();
    const code = await ensureNet().hostRoom(BM.MAX_MULTI_PLAYERS);
    if (phase !== 'lobby') return;
    setLobbyBusy(false);
    if (!code) return;

    myId = 0;
    roster = [{
      id: 0,
      peerId: 'host',
      name: playerName,
      colorIndex: 0,
      rematch: false,
      connected: true
    }];
    document.getElementById('lobbyRoom').classList.remove('hidden');
    document.getElementById('lobbyRoomCode').textContent = code;
    syncHostConfigControls();
    renderLobbyPlayers();
    setLobbyStatus(`Salle ${code} — 1 joueur connecté`, 'connected');
  }

  async function joinRoom() {
    applyName();
    hideHostLobbyUi();
    roster = [];
    setLobbyError('');
    setLobbyBusy(true);
    const ok = await ensureNet().joinRoom(document.getElementById('lobbyJoinCode').value);
    if (phase !== 'lobby') return;
    if (!ok) setLobbyBusy(false);
  }


  /* ----- DÉMARRAGE & DÉCOMPTE SYNCHRONISÉ ----- */
  function beginMatch() {
    if (!net || net.role !== 'host') return;
    roster = roster.filter((p) => p.connected !== false);
    if (roster.length < 2) {
      updateRematchUi();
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
    runCountdown(seed, roomConfig, startUtcMs, payload.players);
  }

  function runCountdown(seed, cfg, startUtcMs, players) {
    phase = 'countdown';
    resultShown = false;
    lastWinnerId = null;
    resetHooks();
    roomConfig = sanitizeRoomConfig(cfg);
    matchStartUtcMs = Number.isFinite(startUtcMs) ? startUtcMs : (Date.now() + clockOffsetMs + 3300);

    if (net && net.role === 'host') {
      for (const p of roster) p.rematch = false;
    } else {
      roster = sanitizeRosterList(players);
    }

    clearCountdownTimers();
    UI.hideAllModals();

    const isHost = !!(net && net.role === 'host');
    engine.networkMode = true;
    engine.isHost = isHost;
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
    const cdNum = document.getElementById('countdownNum');
    const cdSub = document.getElementById('countdownSub');
    cdNum.textContent = '3';
    cdSub.textContent = `${roster.length} joueurs • carte ${engine.cols}×${engine.rows} • ${roomConfig.setsToWin} trophées`;
    cdOverlay.classList.remove('hidden');

    SharedRoom.runSyncedCountdown({
      matchStartUtcMs,
      clockOffsetMs,
      numEl: cdNum,
      stepIntervalMs: 800,
      timers: countdownTimers,
      isCancelled: () => phase !== 'countdown',
      onStepSound: (isGo) => sfx.playCountdown(isGo),
      onComplete: () => {
        clearCountdownTimers();
        cdOverlay.classList.add('hidden');
        phase = 'playing';
        engine.phase = 'playing';
        engine.showBanner('GO !', '', 0.75);
        if (isHost) {
          sfx.onSfxEvent = (name, arg) => pendingEvents.push(['sfx', name, arg]);
          engine.onVisualEvent = (ev) => pendingEvents.push(ev);
          broadcastSnapshot(true);
        }
      }
    });
  }


  /* ----- SYNCHRONISATION 60 HZ <-> 20 HZ ----- */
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
    const hasEdge = localInput.btnA || localInput.btnB;

    if (sig !== lastInputSig || hasEdge || (now - lastInputSentAt >= GUEST_KEEPALIVE_MS)) {
      lastInputSig = sig;
      lastInputSentAt = now;
      net.send({
        type: 'in',
        dx: localInput.dx,
        dy: localInput.dy,
        la: localInput.lastAxis,
        a: localInput.btnA ? 1 : 0,
        b: localInput.btnB ? 1 : 0
      });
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
    resetHooks();
    document.getElementById('countdownOverlay').classList.add('hidden');
    net.setLocked(false);
    phase = 'lobby';
    engine.phase = 'menu';
    roster = roster.filter((p) => p.connected !== false);
    for (const p of roster) p.rematch = false;
    net.broadcast({
      type: 'back_lobby',
      players: publicRoster(),
      config: roomConfig,
      roomCode: net.roomCode
    });
    document.getElementById('lobbyRoom').classList.remove('hidden');
    document.getElementById('lobbyRoomCode').textContent = net.roomCode || '------';
    syncHostConfigControls();
    renderLobbyPlayers();
    setLobbyStatus(`Salle ${net.roomCode} — groupe conservé (${roster.length} joueurs)`, 'connected');
    UI.showModal('lobby-modal');
  }

  /* ----- MESSAGES RÉSEAU ----- */
  function onMessage(m, fromPeerId) {
    if (net && net.role === 'host') {
      handleHostMessage(m, fromPeerId);
    } else {
      handleGuestMessage(m);
    }
  }

  function handleHostMessage(m, fromPeerId) {
    switch (m.type) {
      case 'hello': {
        if (phase !== 'lobby') return;
        const cleanName = sanitizeName(m.name);
        let player = roster.find((p) => p.peerId === fromPeerId);
        if (!player) {
          if (roster.length >= BM.MAX_MULTI_PLAYERS) return;
          const nextId = roster.reduce((mx, p) => Math.max(mx, p.id), 0) + 1;
          player = {
            id: nextId,
            peerId: fromPeerId,
            name: cleanName,
            colorIndex: pickUnusedColorIndex(),
            rematch: false,
            connected: true
          };
          roster.push(player);
        } else {
          player.name = cleanName;
          player.connected = true;
        }
        net.sendTo(fromPeerId, {
          type: 'welcome',
          yourId: player.id,
          config: roomConfig,
          roomCode: net.roomCode
        });
        net.broadcast({
          type: 'roster',
          players: publicRoster(),
          config: roomConfig,
          roomCode: net.roomCode
        });
        renderLobbyPlayers();
        setLobbyStatus(`Salle ${net.roomCode} — ${roster.length} joueur(s) connecté(s)`, 'connected');
        break;
      }
      case 'in': {
        if (phase !== 'playing') return;
        const p = roster.find((x) => x.peerId === fromPeerId);
        if (!p) return;
        engine.setRemoteInput(p.id, {
          dx: m.dx,
          dy: m.dy,
          lastAxis: m.la,
          btnA: !!m.a,
          btnB: !!m.b
        });
        break;
      }
      case 'em': {
        if (phase !== 'playing' && phase !== 'countdown') return;
        const p = roster.find((x) => x.peerId === fromPeerId);
        if (p && typeof m.emoji === 'string' && EMOTES.includes(m.emoji)) {
          engine.triggerEmote(p.id, m.emoji);
        }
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
          UI.renderMultiResultBoard(roster, myId, lastWinnerId);
        } else if (phase === 'lobby') {
          net.broadcast({
            type: 'roster',
            players: publicRoster(),
            config: roomConfig,
            roomCode: net.roomCode
          });
          renderLobbyPlayers();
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
        UI.renderMultiResultBoard(roster, myId, lastWinnerId);
        updateRematchUi();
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
        syncHostConfigControls();
        break;
      case 'roster': {
        if (phase !== 'lobby') return;
        roster = sanitizeRosterList(m.players);
        roomConfig = sanitizeRoomConfig(m.config);
        syncHostConfigControls();
        const code = DuelNetwork.normalizeCode(m.roomCode) || (net ? net.roomCode : '');
        renderLobbyPlayers();
        setLobbyStatus(`Salle ${code} — ${roster.length} joueur(s) en attente…`, 'connected');
        break;
      }
      case 'start': {
        if (phase !== 'lobby' && phase !== 'finished') return;
        const hostNow = Number.isFinite(m.hostNowMs) ? m.hostNowMs : Date.now();
        clockOffsetMs = hostNow - Date.now();
        const startMs = Number.isFinite(m.matchStartUtcMs) ? m.matchStartUtcMs : (hostNow + 3300);
        runCountdown((m.seed >>> 0), m.config, startMs, m.players);
        break;
      }
      case 'st':
        if (phase !== 'playing' && phase !== 'countdown') return;
        engine.applyCompactSnapshot(m);
        break;
      case 'back_lobby': {
        clearCountdownTimers();
        resetHooks();
        document.getElementById('countdownOverlay').classList.add('hidden');
        phase = 'lobby';
        engine.phase = 'menu';
        roster = sanitizeRosterList(m.players);
        roomConfig = sanitizeRoomConfig(m.config);
        syncHostConfigControls();
        const code = DuelNetwork.normalizeCode(m.roomCode) || (net ? net.roomCode : '');
        document.getElementById('lobbyRoom').classList.remove('hidden');
        document.getElementById('lobbyRoomCode').textContent = code || '------';
        renderLobbyPlayers();
        setLobbyStatus(`Salle ${code} — le chef choisit la prochaine carte…`, 'connected');
        UI.showModal('lobby-modal');
        break;
      }
      case 'game_end':
        if (phase !== 'playing' && phase !== 'countdown') return;
        if (Array.isArray(m.scores)) {
          engine.scores = m.scores.map((s) => sanitizeInt(s, 0, MAX_SCORE, 0));
        }
        if (Array.isArray(m.players)) {
          const clean = sanitizeRosterList(m.players);
          if (clean.length) roster = clean;
        }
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
              cur.name = cp.name;
              cur.rematch = cp.rematch;
              const ep = engine.players.find((x) => x.id === cp.id);
              if (ep) ep.name = cp.name;
            }
          }
          roster = roster.filter((x) => clean.some((cp) => cp.id === x.id));
        }
        UI.renderMultiResultBoard(roster, myId, lastWinnerId);
        updateRematchUi();
        break;
    }
  }

  function onHostPeerLeave(peerId) {
    const idx = roster.findIndex((p) => p.peerId === peerId);
    if (idx < 0) return;
    const leaving = roster[idx];

    if (phase === 'lobby') {
      roster.splice(idx, 1);
      net.broadcast({
        type: 'roster',
        players: publicRoster(),
        config: roomConfig,
        roomCode: net.roomCode
      });
      renderLobbyPlayers();
      setLobbyStatus(`Salle ${net.roomCode} — ${roster.length} joueur(s) connecté(s)`, 'waiting');
      return;
    }

    if (phase === 'playing' || phase === 'countdown') {
      leaving.connected = false;
      const ep = engine.players.find((p) => p.id === leaving.id);
      if (ep) {
        ep.disconnected = true;
        if (ep.alive) engine.killPlayer(ep, -1);
      }
      const connectedRoster = roster.filter((p) => p.connected !== false);
      if (connectedRoster.length < 2) {
        clearCountdownTimers();
        document.getElementById('countdownOverlay').classList.add('hidden');
        engine.phase = 'match_over';
        const survivor = connectedRoster[0];
        net.broadcast({
          type: 'game_end',
          winnerId: survivor ? survivor.id : null,
          scores: [...engine.scores],
          players: publicRoster()
        });
        showMultiResult(survivor ? survivor.id : null, true);
      } else {
        engine.showBanner(`${leaving.name} déconnecté`, `${connectedRoster.length} joueurs restants`, 1.8);
      }
      return;
    }

    if (phase === 'finished') {
      roster.splice(idx, 1);
      net.broadcast({ type: 'rematch_sync', players: publicRoster() });
      UI.renderMultiResultBoard(roster, myId, lastWinnerId);
      updateRematchUi();
      checkAllRematch();
    }
  }


  function onDisconnect(reason) {
    clearCountdownTimers();
    resetHooks();
    document.getElementById('countdownOverlay').classList.add('hidden');

    if (phase === 'playing' || phase === 'countdown') {
      engine.phase = 'match_over';
      phase = 'finished';
      UI.showDisconnectModal(reason || 'Connexion perdue avec la salle.');
    } else if (phase === 'finished') {
      updateRematchUi(true);
    } else if (phase === 'lobby') {
      setLobbyError(reason || 'Connexion perdue.');
      setLobbyBusy(false);
    }
  }

  function showMultiResult(winnerId, gone = false, awards = []) {
    if (resultShown) return;
    resultShown = true;
    clearCountdownTimers();
    resetHooks();
    document.getElementById('countdownOverlay').classList.add('hidden');

    phase = 'finished';
    lastWinnerId = winnerId;
    if (net && net.role === 'host') net.setLocked(false);

    if (net && net.role === 'host') {
      roster = roster.filter((p) => p.connected !== false);
      for (const p of roster) p.rematch = false;
      net.broadcast({ type: 'rematch_sync', players: publicRoster() });
    } else {
      for (const p of roster) p.rematch = false;
    }

    UI.showMultiResultModal(roster, myId, winnerId, playerName, awards, !!(net && net.role === 'host'));
    updateRematchUi(gone || roster.length < 2);
  }

  function updateLocalName(rawName) {
    playerName = sanitizeName(rawName, playerName);
    saveStoredName(BM.NAME_KEY, playerName);
    const me = roster.find((p) => p.id === myId);
    if (me) me.name = playerName;
    const ep = engine.players.find((p) => p.id === myId);
    if (ep) ep.name = `${playerName} (Vous)`;
    if (!net || !net.connected) return;
    if (phase === 'finished') {
      UI.renderMultiResultBoard(roster, myId, lastWinnerId);
      if (net.role === 'host') {
        net.broadcast({ type: 'rematch_sync', players: publicRoster() });
      } else {
        net.send({ type: 'rename', name: playerName });
      }
    }
  }

  function rematch() {
    if (!net || !net.connected || phase !== 'finished') return;
    const goNameEl = document.getElementById('goName');
    if (goNameEl && goNameEl.value.trim()) {
      playerName = sanitizeName(goNameEl.value, playerName);
      saveStoredName(BM.NAME_KEY, playerName);
    }
    const me = roster.find((p) => p.id === myId);
    if (me) {
      me.name = playerName;
      me.rematch = true;
    }
    UI.renderMultiResultBoard(roster, myId, lastWinnerId);
    if (net.role === 'host') {
      net.broadcast({ type: 'rematch_sync', players: publicRoster() });
      updateRematchUi();
      checkAllRematch();
    } else {
      net.send({ type: 'rematch', name: playerName });
      updateRematchUi();
    }
  }

  function checkAllRematch() {
    if (!net || net.role !== 'host' || phase !== 'finished' || roster.length < 2) return;
    if (roster.every((p) => p.rematch)) beginMatch();
  }

  function updateRematchUi(gone = false) {
    SharedRoom.updateRematchButton({
      btnEl: document.getElementById('btn-rematch'),
      roster,
      myId,
      gone
    });
  }

  function leave() {
    clearCountdownTimers();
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

  function isActive() {
    return phase === 'countdown' || phase === 'playing' || phase === 'finished';
  }

  function isHost() {
    return !!(net && net.role === 'host');
  }

  return {
    openLobby,
    closeLobby,
    createRoom,
    joinRoom,
    beginMatch,
    rematch,
    leave,
    readHostConfigFromUi,
    applyLobbyPreset,
    returnGroupToLobby,
    sendEmote,
    updateLocalName,
    onHostTick,
    onGuestTick,
    onHostMatchEnd,
    isActive,
    isHost
  };
})();

