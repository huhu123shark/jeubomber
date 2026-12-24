'use strict';

// =========================================================================
// MENUS MODERNES, NAVIGATEUR DE PARTIES PUBLIQUES AVEC FILTRES & SALON ACTIF
// =========================================================================

const Menus = (() => {
  const MODAL_IDS = ['hub-modal', 'active-lobby-modal', 'guide-modal', 'result-modal'];

  let currentTab = 'public'; // public | solo | create
  let publicRooms = [];
  let publicPollTimer = null;
  let soloPreset = 'classic';
  let createPreset = 'classic';

  const filters = {
    status: 'all', // all | waiting | playing
    map: 'all',
    preset: 'all',
    onlyOpen: false,
    query: ''
  };

  function hideAllModals() {
    stopPublicPoll();
    for (const id of MODAL_IDS) {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    }
  }

  function showModal(id) {
    hideAllModals();
    const el = document.getElementById(id);
    if (el) el.classList.remove('hidden');
    if (id === 'hub-modal' && currentTab === 'public') startPublicPoll();
  }

  function switchHubTab(tab) {
    currentTab = tab;
    document.querySelectorAll('#hubTabs .hub-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    document.querySelectorAll('.hub-pane').forEach((p) => {
      p.classList.toggle('hidden', p.dataset.pane !== tab);
    });
    if (tab === 'public') {
      refreshPublicRooms();
      startPublicPoll();
    } else {
      stopPublicPoll();
    }
  }

  function startPublicPoll() {
    stopPublicPoll();
    publicPollTimer = setInterval(refreshPublicRooms, 4000);
  }

  function stopPublicPoll() {
    if (publicPollTimer) {
      clearInterval(publicPollTimer);
      publicPollTimer = null;
    }
  }

  async function refreshPublicRooms() {
    const res = await LobbyAPI.fetchRooms();
    publicRooms = res.rooms || [];
    const note = document.getElementById('pubOfflineNote');
    if (note) note.classList.toggle('hidden', !res.offline);
    renderPublicBrowser();
  }

  function renderPublicBrowser() {
    const featuredBox = document.getElementById('pubFeaturedArena');
    const listBox = document.getElementById('pubRoomsList');
    const countLbl = document.getElementById('pubRoomCount');
    if (!featuredBox || !listBox) return;

    // 1. Carte mise en avant : la salle publique 32j toujours ouverte
    const defRoom = publicRooms.find((r) => r.isDefault && r.status === 'waiting') || publicRooms.find((r) => r.isDefault);
    if (defRoom) {
      const mapDef = MAP_DEFS[defRoom.mapType] || MAP_DEFS.classic;
      const preDef = GAME_PRESETS[defRoom.preset] || GAME_PRESETS.classic;
      featuredBox.innerHTML = `
        <div class="featured-arena">
          <div class="featured-left">
            <div class="featured-eyebrow">🌍 ARÈNE PUBLIQUE PERMANENTE • 32 JOUEURS MAX</div>
            <div class="featured-title">${escapeHtml(defRoom.name)} <span class="code-pill">${escapeHtml(defRoom.code)}</span></div>
            <div class="featured-meta">
              <span>👥 <strong>${defRoom.players}</strong> / ${defRoom.maxPlayers}</span>
              <span>${mapDef.icon} ${mapDef.label}</span>
              <span>${preDef.icon} ${preDef.label}</span>
              <span class="pill-wait">🟢 Ouverte</span>
            </div>
          </div>
          <button id="btnJoinDefaultArena" class="btn-primary featured-cta" type="button">▶ Rejoindre l'Arène</button>
        </div>
      `;
      const btn = document.getElementById('btnJoinDefaultArena');
      if (btn) {
        btn.addEventListener('click', () => {
          sfx.unlock();
          Multi.joinPublicRoom(defRoom, document.getElementById('globalPlayerName').value);
        });
      }
    } else {
      featuredBox.innerHTML = '';
    }

    // 2. Liste filtrée de toutes les parties publiques (en attente & en cours)
    const q = filters.query.trim().toLowerCase();
    const filtered = publicRooms.filter((r) => {
      if (filters.status !== 'all' && r.status !== filters.status) return false;
      if (filters.map !== 'all' && r.mapType !== filters.map) return false;
      if (filters.preset !== 'all' && r.preset !== filters.preset) return false;
      if (filters.onlyOpen && (r.status !== 'waiting' || r.players >= r.maxPlayers)) return false;
      if (q) {
        const hay = `${r.name} ${r.code} ${r.hostName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (countLbl) {
      const waitCnt = publicRooms.filter((r) => r.status === 'waiting').length;
      const playCnt = publicRooms.filter((r) => r.status === 'playing').length;
      countLbl.textContent = `${filtered.length} affichée(s) • ${waitCnt} en attente • ${playCnt} en cours`;
    }

    if (filtered.length === 0) {
      listBox.innerHTML = `<div class="empty-rooms">Aucune partie publique ne correspond à ces filtres. Crée la tienne dans l'onglet <strong>Créer / Privé</strong> !</div>`;
      return;
    }

    listBox.innerHTML = '';
    for (const r of filtered) {
      const mapDef = MAP_DEFS[r.mapType] || MAP_DEFS.classic;
      const preDef = GAME_PRESETS[r.preset] || GAME_PRESETS.classic;
      const isPlaying = r.status === 'playing';
      const isFull = r.players >= r.maxPlayers;

      const card = document.createElement('div');
      card.className = `room-card ${isPlaying ? 'playing' : 'waiting'} ${r.isDefault ? 'is-default' : ''}`;
      card.innerHTML = `
        <div class="room-card-main">
          <div class="room-card-head">
            <span class="room-card-name">${r.isDefault ? '🌍 ' : ''}${escapeHtml(r.name)}</span>
            <span class="code-pill">${escapeHtml(r.code)}</span>
            <span class="${isPlaying ? 'pill-live' : 'pill-wait'}">${isPlaying ? '🔥 En cours' : '🟢 En attente'}</span>
          </div>
          <div class="room-card-tags">
            <span>👥 <strong>${r.players}</strong>/${r.maxPlayers}</span>
            <span>${mapDef.icon} ${mapDef.label}</span>
            <span>${preDef.icon} ${preDef.label}</span>
            <span>🏆 ${r.setsToWin}</span>
            <span class="muted">Chef : ${escapeHtml(r.hostName || 'Serveur')}</span>
          </div>
        </div>
        <div class="room-card-act">
          ${isPlaying
            ? `<span class="live-badge">En jeu</span>`
            : `<button class="btn-sm join-pub-btn" type="button" ${isFull ? 'disabled' : ''}>${isFull ? 'Complet' : 'Rejoindre'}</button>`}
        </div>
      `;
      const joinBtn = card.querySelector('.join-pub-btn');
      if (joinBtn) {
        joinBtn.addEventListener('click', () => {
          sfx.unlock();
          Multi.joinPublicRoom(r, document.getElementById('globalPlayerName').value);
        });
      }
      listBox.appendChild(card);
    }
  }

  /* ----- SALON ACTIF (LORSQU'ON EST CONNECTÉ À UNE SALLE) ----- */
  function openActiveLobbyView(roster, myId, isHost, cfg, meta) {
    showModal('active-lobby-modal');
    renderActiveLobby(roster, myId, isHost, cfg, meta);
  }

  function renderActiveLobby(roster, myId, isHost, cfg, meta) {
    document.getElementById('activeRoomTitle').textContent = meta.name || `Salle ${meta.code || ''}`;
    document.getElementById('activeRoomCode').textContent = meta.code || '------';
    const visBadge = document.getElementById('activeRoomVis');
    if (visBadge) {
      visBadge.textContent = meta.isDefault ? '🌍 Arène Publique 32j' : (meta.isPublic ? '🌐 Publique' : '🔐 Privée');
    }

    // Sync config controls
    const wrap = document.getElementById('activeLobbyConfig');
    if (wrap) {
      wrap.querySelectorAll('select').forEach((sel) => { sel.disabled = !isHost; });
    }
    document.getElementById('al-map').value = cfg.mapType;
    document.getElementById('al-sets').value = String(cfg.setsToWin);
    document.getElementById('al-time').value = String(cfg.timeLimit);
    document.getElementById('al-chain').value = cfg.chainMode;
    document.getElementById('al-skulls').value = cfg.enableSkulls ? '1' : '0';
    document.getElementById('al-revenge').value = cfg.enableRevenge ? '1' : '0';
    document.querySelectorAll('#activePresetBar .preset-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === cfg.preset);
      btn.disabled = !isHost;
    });

    SharedRoom.renderLobbyPlayers({
      boxEl: document.getElementById('activeLobbyPlayers'),
      startBtnEl: document.getElementById('btnStartActiveLobby'),
      roster,
      myId,
      isHost,
      inLobby: true,
      titleText: `Joueurs connectés (${roster.length} / ${meta.maxPlayers || 32})`,
      startReadyText: `▶ Lancer la partie (${roster.length} joueurs)`
    });
  }

  function setRoomStatus(msg, kind) {
    ['hubStatus', 'activeLobbyStatus'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) { el.textContent = msg || ''; el.dataset.kind = kind || ''; }
    });
  }

  function setRoomError(msg) {
    ['hubError', 'activeLobbyError'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) { el.textContent = msg || ''; el.classList.toggle('hidden', !msg); }
    });
  }

  function setRoomBusy(busy) {
    ['btnCreateRoomSubmit', 'btnJoinCodeSubmit'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = busy;
    });
  }

  function applySoloPreset(key) {
    soloPreset = key;
    const def = GAME_PRESETS[key] || GAME_PRESETS.classic;
    document.querySelectorAll('#soloPresetBar .preset-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === key);
    });
    document.getElementById('opt-time').value = String(def.timeLimit);
    document.getElementById('opt-skulls').value = def.enableSkulls ? '1' : '0';
    document.getElementById('opt-revenge').value = def.enableRevenge ? '1' : '0';
    document.getElementById('opt-chain').value = def.chainMode;
  }

  function applyCreatePreset(key) {
    createPreset = key;
    const def = GAME_PRESETS[key] || GAME_PRESETS.classic;
    document.querySelectorAll('#createPresetBar .preset-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === key);
    });
    document.getElementById('cr-time').value = String(def.timeLimit);
    document.getElementById('cr-skulls').value = def.enableSkulls ? '1' : '0';
    document.getElementById('cr-revenge').value = def.enableRevenge ? '1' : '0';
  }

  function initBindings() {
    // Pseudo global mémorisé
    const nameInput = document.getElementById('globalPlayerName');
    nameInput.value = Multi.getPlayerName();
    nameInput.addEventListener('change', () => Multi.setPlayerName(nameInput.value));

    // Guide des bonus & règles
    const guideEntries = Object.values(ITEM_DEFS).map((d) => `
      <div class="guide-entry ${d.category === 'curse' ? 'curse' : ''}">
        <strong>${d.short} ${d.label}</strong>
        <span>${d.desc}</span>
      </div>
    `).join('') + `
      <div class="guide-entry">
        <strong>👻 Mode Vengeance</strong>
        <span>Éliminé ? Pilote le chariot sur la bordure et lance des bombes pour revenir en jeu !</span>
      </div>
      <div class="guide-entry">
        <strong>📦 Largages & Mort subite</strong>
        <span>Caisses dorées au centre toutes les 22 s. En fin de chrono, l'arène se ferme entièrement !</span>
      </div>
    `;
    document.getElementById('guide-grid').innerHTML = guideEntries;

    // Onglets du Hub
    document.querySelectorAll('#hubTabs .hub-tab').forEach((b) => {
      b.addEventListener('click', () => switchHubTab(b.dataset.tab));
    });

    // Filtres du navigateur de parties publiques
    document.querySelectorAll('#pubStatusFilters .filter-chip').forEach((b) => {
      b.addEventListener('click', () => {
        filters.status = b.dataset.status;
        document.querySelectorAll('#pubStatusFilters .filter-chip').forEach((x) => x.classList.toggle('active', x === b));
        renderPublicBrowser();
      });
    });
    document.getElementById('pubFilterMap').addEventListener('change', (e) => { filters.map = e.target.value; renderPublicBrowser(); });
    document.getElementById('pubFilterPreset').addEventListener('change', (e) => { filters.preset = e.target.value; renderPublicBrowser(); });
    document.getElementById('pubFilterOpen').addEventListener('change', (e) => { filters.onlyOpen = e.target.checked; renderPublicBrowser(); });
    document.getElementById('pubFilterSearch').addEventListener('input', (e) => { filters.query = e.target.value; renderPublicBrowser(); });
    document.getElementById('btnRefreshPublic').addEventListener('click', () => refreshPublicRooms());

    // Préréglages Solo
    document.querySelectorAll('#soloPresetBar .preset-pill').forEach((b) => {
      b.addEventListener('click', () => applySoloPreset(b.dataset.preset));
    });
    document.getElementById('btn-start-match').addEventListener('click', () => {
      sfx.unlock();
      Multi.leave();
      engine.networkMode = false;
      engine.isHost = true;
      engine.localPlayerId = 0;
      const rawPlayers = parseInt(document.getElementById('opt-players').value, 10);
      const pDef = GAME_PRESETS[soloPreset] || GAME_PRESETS.classic;
      const cfg = {
        playerCount: Number.isFinite(rawPlayers) ? Math.max(2, Math.min(BM.MAX_MULTI_PLAYERS, rawPlayers)) : 4,
        setsToWin: parseInt(document.getElementById('opt-sets').value, 10),
        timeLimit: parseInt(document.getElementById('opt-time').value, 10),
        aiDifficulty: document.getElementById('opt-ai').value,
        randomPositions: document.getElementById('opt-random-pos').value === '1',
        mapType: document.getElementById('opt-map').value,
        chainMode: document.getElementById('opt-chain').value,
        preset: soloPreset,
        startBombs: pDef.startBombs,
        startRange: pDef.startRange,
        startSpeed: pDef.startSpeed,
        enableSkulls: document.getElementById('opt-skulls').value === '1',
        enableRevenge: document.getElementById('opt-revenge').value === '1',
        enableAirdrops: true,
        seed: Date.now() >>> 0
      };
      hideAllModals();
      engine.configureMatch(cfg);
      Renderer.resizeCanvas();
    });

    // Créer salle publique ou privée
    document.querySelectorAll('#createPresetBar .preset-pill').forEach((b) => {
      b.addEventListener('click', () => applyCreatePreset(b.dataset.preset));
    });
    document.getElementById('btnCreateRoomSubmit').addEventListener('click', () => {
      sfx.unlock();
      const pDef = GAME_PRESETS[createPreset] || GAME_PRESETS.classic;
      Multi.createRoom({
        rawName: nameInput.value,
        roomName: document.getElementById('cr-name').value,
        isPublic: document.getElementById('cr-visibility').value === 'public',
        maxPlayers: parseInt(document.getElementById('cr-max').value, 10) || 32,
        config: {
          preset: createPreset,
          mapType: document.getElementById('cr-map').value,
          setsToWin: parseInt(document.getElementById('cr-sets').value, 10),
          timeLimit: parseInt(document.getElementById('cr-time').value, 10),
          chainMode: document.getElementById('cr-chain').value,
          enableSkulls: document.getElementById('cr-skulls').value === '1',
          enableRevenge: document.getElementById('cr-revenge').value === '1',
          enableAirdrops: true,
          startBombs: pDef.startBombs,
          startRange: pDef.startRange,
          startSpeed: pDef.startSpeed
        }
      });
    });

    // Rejoindre par code privé
    document.getElementById('btnJoinCodeSubmit').addEventListener('click', () => {
      sfx.unlock();
      Multi.joinRoomByCode(document.getElementById('joinPrivateCode').value, nameInput.value);
    });
    document.getElementById('joinPrivateCode').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); sfx.unlock(); Multi.joinRoomByCode(e.target.value, nameInput.value); }
    });

    // Salon actif (chef modifie carte / preset / options en direct)
    document.querySelectorAll('#activePresetBar .preset-pill').forEach((b) => {
      b.addEventListener('click', () => {
        const key = b.dataset.preset;
        const def = GAME_PRESETS[key] || GAME_PRESETS.classic;
        Multi.updateHostConfig({
          preset: key, timeLimit: def.timeLimit,
          enableSkulls: def.enableSkulls, enableRevenge: def.enableRevenge, chainMode: def.chainMode
        });
      });
    });
    document.getElementById('activeLobbyConfig').addEventListener('change', () => {
      Multi.updateHostConfig({
        mapType: document.getElementById('al-map').value,
        setsToWin: parseInt(document.getElementById('al-sets').value, 10),
        timeLimit: parseInt(document.getElementById('al-time').value, 10),
        chainMode: document.getElementById('al-chain').value,
        enableSkulls: document.getElementById('al-skulls').value === '1',
        enableRevenge: document.getElementById('al-revenge').value === '1'
      });
    });
    document.getElementById('btnStartActiveLobby').addEventListener('click', () => { sfx.unlock(); Multi.beginMatch(); });
    document.getElementById('btnCopyActiveCode').addEventListener('click', () => {
      const code = document.getElementById('activeRoomCode').textContent.trim();
      if (!code || code === '------') return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(() => {
          const btn = document.getElementById('btnCopyActiveCode');
          btn.textContent = '✅ Copié';
          setTimeout(() => { btn.textContent = '📋 Copier'; }, 1400);
        }).catch(() => {});
      }
    });
    document.getElementById('btnLeaveActiveLobby').addEventListener('click', () => {
      Multi.leave();
      showModal('hub-modal');
      refreshPublicRooms();
    });

    // Émotes rapides
    document.querySelectorAll('.emote-btn').forEach((b) => {
      b.addEventListener('click', () => { sfx.unlock(); Multi.sendEmote(b.dataset.emote); });
    });
    InputController.setEmoteHandler((em) => Multi.sendEmote(em));

    // Résultat & Revanche / Groupe persistant
    document.getElementById('goName').addEventListener('input', (e) => Multi.updateLocalName(e.target.value));
    document.getElementById('btn-rematch').addEventListener('click', () => {
      sfx.unlock();
      if (Multi.isActive()) Multi.rematch();
      else {
        hideAllModals();
        engine.configureMatch({ ...engine.config, seed: Date.now() >>> 0 });
        Renderer.resizeCanvas();
      }
    });
    document.getElementById('btn-host-config').addEventListener('click', () => {
      sfx.unlock();
      Multi.returnGroupToLobby();
    });
    document.getElementById('btn-back-menu').addEventListener('click', () => {
      Multi.leave();
      showModal('hub-modal');
      refreshPublicRooms();
    });

    // Topbar
    document.getElementById('btn-menu').addEventListener('click', () => {
      if (Multi.isActive() && Multi.isHost()) Multi.returnGroupToLobby();
      else { Multi.leave(); showModal('hub-modal'); refreshPublicRooms(); }
    });
    document.getElementById('btn-guide').addEventListener('click', () => document.getElementById('guide-modal').classList.remove('hidden'));
    document.getElementById('btn-close-guide').addEventListener('click', () => document.getElementById('guide-modal').classList.add('hidden'));
    document.getElementById('btn-sound').addEventListener('click', (e) => {
      sfx.enabled = !sfx.enabled;
      e.target.textContent = sfx.enabled ? 'Son: ON' : 'Son: OFF';
      e.target.classList.toggle('active', sfx.enabled);
    });
    document.getElementById('btn-touch-toggle').addEventListener('click', (e) => {
      document.body.classList.toggle('touch-active');
      e.target.classList.toggle('active', document.body.classList.contains('touch-active'));
      setTimeout(Renderer.resizeCanvas, 30);
    });
    document.getElementById('btn-zoom').addEventListener('click', (e) => {
      const next = !Renderer.isZoomMode();
      Renderer.setZoomMode(next);
      e.target.textContent = next ? 'Vue: Caméra' : 'Vue: Complète';
      e.target.classList.toggle('active', next);
    });

    // Lancer le chargement initial de l'annuaire public
    switchHubTab('public');
  }

  return {
    hideAllModals,
    showModal,
    openActiveLobbyView,
    renderActiveLobby,
    setRoomStatus,
    setRoomError,
    setRoomBusy,
    refreshPublicRooms,
    initBindings
  };
})();
