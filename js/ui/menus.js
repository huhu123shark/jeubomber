'use strict';

// =========================================================================
// MENUS PLEIN ÉCRAN NÉO-ARCADE — TIROIR LATÉRAL, ALÉATOIRE & PARTIE RAPIDE
// =========================================================================

const Menus = (() => {
  const MODAL_IDS = ['hub-modal', 'active-lobby-modal', 'guide-modal', 'result-modal'];
  const DRAWER_META = {
    public: { title: 'Parties en ligne', sub: 'Rejoins une arène ouverte instantanément' },
    solo:   { title: 'Solo vs Bots',     sub: 'Personnalise ta partie ou laisse faire le hasard' },
    create: { title: 'Salon privé',      sub: 'Rejoins par code ou crée ta propre arène' }
  };

  let currentTab = 'public'; // public | solo | create
  let drawerOpen = false;
  let publicRooms = [];
  let publicPollTimer = null;

  let soloPreset = 'random';
  let soloMap = 'random_pick';
  let createPreset = 'random';
  let createMap = 'random_pick';

  const filters = {
    status: 'all',
    map: 'all',
    preset: 'all',
    onlyOpen: false,
    query: ''
  };

  function setInMenuBody(on) {
    document.body.classList.toggle('in-menu', !!on);
    setTimeout(() => Renderer.resizeCanvas(), 20);
  }

  function closeDrawer() {
    drawerOpen = false;
    stopPublicPoll();
    const drawer = document.getElementById('hubDrawer');
    const backdrop = document.getElementById('drawerBackdrop');
    if (drawer) { drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); }
    if (backdrop) backdrop.classList.remove('open');
  }

  function openDrawer(tab) {
    currentTab = tab;
    drawerOpen = true;
    const meta = DRAWER_META[tab] || DRAWER_META.public;
    document.getElementById('drawerTitle').textContent = meta.title;
    document.getElementById('drawerSub').textContent = meta.sub;

    document.querySelectorAll('#hubDrawer .hub-pane').forEach((p) => {
      p.classList.toggle('hidden', p.dataset.pane !== tab);
    });

    // Footer sticky CTA contextuel
    const foot = document.querySelector('#hubDrawer .drawer-foot');
    const btnSolo = document.getElementById('btn-start-match');
    const btnCreate = document.getElementById('btnCreateRoomSubmit');
    if (btnSolo) btnSolo.classList.toggle('hidden', tab !== 'solo');
    if (btnCreate) btnCreate.classList.toggle('hidden', tab !== 'create');
    if (foot) foot.classList.toggle('hidden', tab === 'public');

    const drawer = document.getElementById('hubDrawer');
    const backdrop = document.getElementById('drawerBackdrop');
    if (drawer) { drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false'); }
    if (backdrop) backdrop.classList.add('open');

    if (tab === 'public') {
      refreshPublicRooms();
      startPublicPoll();
    } else {
      stopPublicPoll();
    }
  }

  function hideAllModals() {
    stopPublicPoll();
    closeDrawer();
    MatchIntro.hide();
    for (const id of MODAL_IDS) {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    }
    setInMenuBody(false);
  }

  function showModal(id) {
    stopPublicPoll();
    closeDrawer();
    MatchIntro.hide();
    for (const mid of MODAL_IDS) {
      const el = document.getElementById(mid);
      if (el) el.classList.add('hidden');
    }
    const target = document.getElementById(id);
    if (target) target.classList.remove('hidden');
    setInMenuBody(id === 'hub-modal');
    if (id === 'hub-modal') updateBgArenaLabel();
  }

  function updateBgArenaLabel() {
    const el = document.getElementById('hubBgArenaLabel');
    if (!el) return;
    const m = MAP_DEFS[engine.effectiveMap] || MAP_DEFS.classic;
    el.textContent = `${m.icon} ${m.label} · ${engine.cols}×${engine.rows}`;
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

  /* ----- SÉLECTEURS VISUELS (MISES À JOUR EN PLACE POUR LES TRANSITIONS) ----- */
  function buildModeCards(containerId, activeKey, onPick, disabled = false) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const keys = Object.keys(GAME_PRESETS);
    if (el.dataset.built !== '1') {
      el.dataset.built = '1';
      el.innerHTML = keys.map((k) => {
        const d = GAME_PRESETS[k];
        return `
          <button class="mode-card ${k === activeKey ? 'active' : ''}" data-preset="${k}" type="button" ${disabled ? 'disabled' : ''}>
            <span class="mc-icon">${d.icon}</span>
            <span class="mc-txt">
              <span class="mc-name">${escapeHtml(d.label)}</span>
              <span class="mc-desc">${escapeHtml(d.desc)}</span>
            </span>
          </button>`;
      }).join('');
      el.querySelectorAll('.mode-card').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.disabled) return;
          onPick(btn.dataset.preset);
        });
      });
      return;
    }
    el.querySelectorAll('.mode-card').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === activeKey);
      btn.disabled = disabled;
    });
  }

  function buildMapTiles(containerId, activeKey, onPick, disabled = false) {
    const el = document.getElementById(containerId);
    if (!el) return;
    const keys = Object.keys(MAP_DEFS);
    if (el.dataset.built !== '1') {
      el.dataset.built = '1';
      el.innerHTML = keys.map((k) => {
        const d = MAP_DEFS[k];
        const grad = `linear-gradient(135deg, ${d.swatch[0]}, ${d.swatch[1]})`;
        return `
          <button class="map-tile ${k === activeKey ? 'active' : ''}" data-map="${k}" type="button" title="${escapeHtml(d.desc)}" ${disabled ? 'disabled' : ''}>
            <span class="map-swatch" style="background:${grad};">${d.icon}</span>
            <span class="mt-name">${escapeHtml(d.label)}</span>
          </button>`;
      }).join('');
      el.querySelectorAll('.map-tile').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.disabled) return;
          onPick(btn.dataset.map);
        });
      });
      return;
    }
    el.querySelectorAll('.map-tile').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.map === activeKey);
      btn.disabled = disabled;
    });
  }

  function triggerShuffleFX(btnId, containerIds) {
    const btn = document.getElementById(btnId);
    if (btn) {
      btn.classList.remove('rolling');
      void btn.offsetWidth;
      btn.classList.add('rolling');
      setTimeout(() => btn.classList.remove('rolling'), 520);
    }
    for (const cid of containerIds) {
      const box = document.getElementById(cid);
      if (!box) continue;
      box.querySelectorAll('.mode-card, .map-tile').forEach((card, i) => {
        card.classList.remove('shuffle-flash');
        setTimeout(() => {
          card.classList.add('shuffle-flash');
          setTimeout(() => card.classList.remove('shuffle-flash'), 300);
        }, i * 28);
      });
    }
  }

  function populateFilterSelects() {
    const mapSel = document.getElementById('pubFilterMap');
    if (mapSel) {
      mapSel.innerHTML = `<option value="all">Toutes arènes</option>` +
        Object.entries(MAP_DEFS).map(([k, d]) => `<option value="${k}">${d.icon} ${escapeHtml(d.label)}</option>`).join('');
    }
    const preSel = document.getElementById('pubFilterPreset');
    if (preSel) {
      preSel.innerHTML = `<option value="all">Tous modes</option>` +
        Object.entries(GAME_PRESETS).map(([k, d]) => `<option value="${k}">${d.icon} ${escapeHtml(d.label)}</option>`).join('');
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

    const defRoom = publicRooms.find((r) => r.isDefault && r.status === 'waiting') || publicRooms.find((r) => r.isDefault);
    if (defRoom) {
      const mapDef = MAP_DEFS[defRoom.mapType] || MAP_DEFS.random_pick;
      const preDef = GAME_PRESETS[defRoom.preset] || GAME_PRESETS.random;
      featuredBox.innerHTML = `
        <div class="featured-arena">
          <div>
            <div class="featured-eyebrow"><span class="live-dot"></span> Arène publique · 32 joueurs</div>
            <div class="featured-title">${escapeHtml(defRoom.name)} <span class="code-pill">${escapeHtml(defRoom.code)}</span></div>
            <div class="featured-meta">
              <span>👥 <strong>${defRoom.players}</strong> / ${defRoom.maxPlayers}</span>
              <span>${mapDef.icon} ${escapeHtml(mapDef.label)}</span>
              <span>${preDef.icon} ${escapeHtml(preDef.label)}</span>
            </div>
          </div>
          <button id="btnJoinDefaultArena" class="btn-primary featured-cta" type="button">Rejoindre</button>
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

    const q = filters.query.trim().toLowerCase();
    const filtered = publicRooms.filter((r) => {
      if (filters.status !== 'all' && r.status !== filters.status) return false;
      if (filters.map !== 'all' && r.mapType !== filters.map) return false;
      if (filters.preset !== 'all' && r.preset !== filters.preset) return false;
      if (filters.onlyOpen && (r.status !== 'waiting' || r.players >= r.maxPlayers)) return false;
      if (q && !`${r.name} ${r.code} ${r.hostName}`.toLowerCase().includes(q)) return false;
      return true;
    });

    if (countLbl) {
      const waitCnt = publicRooms.filter((r) => r.status === 'waiting').length;
      const playCnt = publicRooms.filter((r) => r.status === 'playing').length;
      countLbl.textContent = `${filtered.length} affichée(s) · ${waitCnt} en attente · ${playCnt} en cours`;
    }

    if (filtered.length === 0) {
      listBox.innerHTML = `<div class="empty-rooms">Aucune partie ne correspond à ces filtres.</div>`;
      return;
    }

    listBox.innerHTML = '';
    filtered.forEach((r, idx) => {
      const mapDef = MAP_DEFS[r.mapType] || MAP_DEFS.random_pick;
      const preDef = GAME_PRESETS[r.preset] || GAME_PRESETS.random;
      const isPlaying = r.status === 'playing';
      const isFull = r.players >= r.maxPlayers;

      const card = document.createElement('div');
      card.className = 'room-card';
      card.style.animationDelay = `${Math.min(idx * 0.04, 0.24)}s`;
      card.innerHTML = `
        <div>
          <div class="room-card-head">
            <span class="room-card-name">${escapeHtml(r.name)}</span>
            <span class="code-pill">${escapeHtml(r.code)}</span>
            <span class="${isPlaying ? 'pill-live' : 'pill-wait'}">${isPlaying ? 'En cours' : 'Ouverte'}</span>
          </div>
          <div class="room-card-tags">
            <span>👥 <strong>${r.players}</strong>/${r.maxPlayers}</span>
            <span>${mapDef.icon} ${escapeHtml(mapDef.label)}</span>
            <span>${preDef.icon} ${escapeHtml(preDef.label)}</span>
            <span>🏆 ${r.setsToWin}</span>
          </div>
        </div>
        <div>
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
    });
  }

  /* ----- SOLO & CRÉATION ----- */
  function setSoloPreset(key) {
    soloPreset = key;
    const def = GAME_PRESETS[key] || GAME_PRESETS.random;
    document.getElementById('opt-mutators').checked = def.enableMutators !== false;
    document.getElementById('opt-skulls').checked = def.enableSkulls !== false;
    document.getElementById('opt-revenge').checked = def.enableRevenge !== false;
    buildModeCards('soloPresetBar', soloPreset, setSoloPreset);
  }

  function setSoloMap(key) {
    soloMap = key;
    buildMapTiles('soloMapBar', soloMap, setSoloMap);
    // Met à jour l'arène vivante en arrière-plan
    engine.config.mapType = soloMap;
    engine.startRound(Date.now() >>> 0);
    engine.phase = 'menu';
    Renderer.resizeCanvas();
    updateBgArenaLabel();
  }

  function shuffleSolo() {
    soloPreset = pickRandom(Object.keys(GAME_PRESETS));
    soloMap = pickRandom(Object.keys(MAP_DEFS));
    document.getElementById('opt-mutators').checked = Math.random() < 0.78;
    document.getElementById('opt-skulls').checked = Math.random() < 0.65;
    document.getElementById('opt-revenge').checked = Math.random() < 0.8;
    document.getElementById('opt-random-pos').checked = Math.random() < 0.85;
    document.getElementById('opt-sets').value = String(pickRandom([2, 3, 5]));
    buildModeCards('soloPresetBar', soloPreset, setSoloPreset);
    buildMapTiles('soloMapBar', soloMap, setSoloMap);
    triggerShuffleFX('btnSoloShuffle', ['soloPresetBar', 'soloMapBar']);
    engine.config.mapType = soloMap;
    engine.config.preset = soloPreset;
    engine.startRound(Date.now() >>> 0);
    engine.phase = 'menu';
    Renderer.resizeCanvas();
    updateBgArenaLabel();
  }

  function setCreatePreset(key) {
    createPreset = key;
    const def = GAME_PRESETS[key] || GAME_PRESETS.random;
    document.getElementById('cr-mutators').checked = def.enableMutators !== false;
    document.getElementById('cr-skulls').checked = def.enableSkulls !== false;
    document.getElementById('cr-revenge').checked = def.enableRevenge !== false;
    buildModeCards('createPresetBar', createPreset, setCreatePreset);
  }

  function setCreateMap(key) {
    createMap = key;
    buildMapTiles('createMapBar', createMap, setCreateMap);
  }

  function shuffleCreate() {
    createPreset = pickRandom(Object.keys(GAME_PRESETS));
    createMap = pickRandom(Object.keys(MAP_DEFS));
    document.getElementById('cr-mutators').checked = Math.random() < 0.8;
    document.getElementById('cr-skulls').checked = Math.random() < 0.65;
    document.getElementById('cr-revenge').checked = Math.random() < 0.8;
    document.getElementById('cr-random-pos').checked = Math.random() < 0.85;
    buildModeCards('createPresetBar', createPreset, setCreatePreset);
    buildMapTiles('createMapBar', createMap, setCreateMap);
    triggerShuffleFX('btnCreateShuffle', ['createPresetBar', 'createMapBar']);
  }

  function launchSoloMatch(cfgOverride = null) {
    sfx.unlock();
    Multi.leave();
    engine.networkMode = false;
    engine.isHost = true;
    engine.localPlayerId = 0;

    let cfg;
    if (cfgOverride) {
      cfg = cfgOverride;
    } else {
      const rawPlayers = parseInt(document.getElementById('opt-players').value, 10);
      const pDef = GAME_PRESETS[soloPreset] || GAME_PRESETS.random;
      cfg = {
        playerCount: Number.isFinite(rawPlayers) ? Math.max(2, Math.min(BM.MAX_MULTI_PLAYERS, rawPlayers)) : 6,
        setsToWin: parseInt(document.getElementById('opt-sets').value, 10),
        timeLimit: pDef.timeLimit,
        aiDifficulty: document.getElementById('opt-ai').value,
        randomPositions: document.getElementById('opt-random-pos').checked,
        mapType: soloMap,
        chainMode: pDef.chainMode || 'all',
        preset: soloPreset,
        startBombs: pDef.startBombs,
        startRange: pDef.startRange,
        startSpeed: pDef.startSpeed,
        enableSkulls: document.getElementById('opt-skulls').checked,
        enableRevenge: document.getElementById('opt-revenge').checked,
        enableMutators: document.getElementById('opt-mutators').checked,
        enableAirdrops: true,
        seed: Date.now() >>> 0
      };
    }

    hideAllModals();
    engine.configureMatch(cfg);
    Renderer.resizeCanvas();
  }

  /* ----- SALON ACTIF ----- */
  function openActiveLobbyView(roster, myId, isHost, cfg, meta) {
    const modal = document.getElementById('active-lobby-modal');
    if (modal && modal.classList.contains('hidden')) {
      showModal('active-lobby-modal');
    }
    renderActiveLobby(roster, myId, isHost, cfg, meta);
  }

  function renderActiveLobby(roster, myId, isHost, cfg, meta) {
    document.getElementById('activeRoomTitle').textContent = meta.name || `Salle ${meta.code || ''}`;
    document.getElementById('activeRoomCode').textContent = meta.code || '------';
    const visBadge = document.getElementById('activeRoomVis');
    if (visBadge) {
      visBadge.textContent = meta.isDefault ? 'Arène Publique 32j' : (meta.isPublic ? 'Publique' : 'Privée');
    }

    const wrap = document.getElementById('activeLobbyConfig');
    if (wrap) wrap.querySelectorAll('select').forEach((sel) => { sel.disabled = !isHost; });
    ['al-mutators', 'al-skulls', 'al-revenge', 'al-random-pos'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = !isHost;
    });
    const shuf = document.getElementById('btnActiveShuffle');
    if (shuf) shuf.disabled = !isHost;

    document.getElementById('al-sets').value = String(cfg.setsToWin);
    document.getElementById('al-time').value = String(cfg.timeLimit);
    document.getElementById('al-chain').value = cfg.chainMode;
    document.getElementById('al-mutators').checked = cfg.enableMutators !== false;
    document.getElementById('al-skulls').checked = !!cfg.enableSkulls;
    document.getElementById('al-revenge').checked = !!cfg.enableRevenge;
    document.getElementById('al-random-pos').checked = !!cfg.randomPositions;

    buildModeCards('activePresetBar', cfg.preset, (key) => {
      const def = GAME_PRESETS[key] || GAME_PRESETS.random;
      Multi.updateHostConfig({
        preset: key,
        timeLimit: def.timeLimit,
        enableSkulls: def.enableSkulls,
        enableRevenge: def.enableRevenge,
        enableMutators: def.enableMutators !== false,
        chainMode: def.chainMode
      });
    }, !isHost);

    buildMapTiles('activeMapBar', cfg.mapType, (key) => {
      Multi.updateHostConfig({ mapType: key });
    }, !isHost);

    const lobbyNameEl = document.getElementById('activeLobbyName');
    if (lobbyNameEl && document.activeElement !== lobbyNameEl) {
      lobbyNameEl.value = Multi.getPlayerName();
    }

    SharedRoom.renderLobbyPlayers({
      boxEl: document.getElementById('activeLobbyPlayers'),
      startBtnEl: document.getElementById('btnStartActiveLobby'),
      roster, myId, isHost, inLobby: true,
      titleText: `Joueurs (${roster.length} / ${meta.maxPlayers || 32})`,
      startReadyText: `▶ Lancer (${roster.length} joueurs)`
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

  function syncSoundButtons() {
    const topBtn = document.getElementById('btn-sound');
    if (topBtn) {
      topBtn.textContent = sfx.enabled ? '🔊' : '🔇';
      topBtn.title = sfx.enabled ? 'Son activé' : 'Son coupé';
      topBtn.classList.toggle('active', sfx.enabled);
    }
    const hubBtn = document.getElementById('btnHubSound');
    if (hubBtn) {
      hubBtn.textContent = sfx.enabled ? 'Son' : 'Muet';
      hubBtn.classList.toggle('active', sfx.enabled);
    }
  }

  function initBindings() {
    const nameInput = document.getElementById('globalPlayerName');
    nameInput.value = Multi.getPlayerName();
    nameInput.addEventListener('change', () => Multi.setPlayerName(nameInput.value));

    populateFilterSelects();
    buildModeCards('soloPresetBar', soloPreset, setSoloPreset);
    buildMapTiles('soloMapBar', soloMap, setSoloMap);
    buildModeCards('createPresetBar', createPreset, setCreatePreset);
    buildMapTiles('createMapBar', createMap, setCreateMap);

    // Guide
    document.getElementById('guide-grid').innerHTML = Object.values(ITEM_DEFS).map((d) => `
      <div class="guide-entry ${d.category === 'curse' ? 'curse' : ''}">
        <strong>${d.short} ${escapeHtml(d.label)}</strong>
        <span>${escapeHtml(d.desc)}</span>
      </div>
    `).join('') + `
      <div class="guide-entry">
        <strong>👻 Fantôme Vengeur</strong>
        <span>Éliminé ? Plane librement et appuie sur Espace pour larguer une frappe ciblée. Un kill te ressuscite équipé !</span>
      </div>
      <div class="guide-entry">
        <strong>🎲 Tirage aléatoire</strong>
        <span>À chaque manche, l'arène, le mode et le mutateur peuvent être tirés au sort avec présentation animée.</span>
      </div>
    `;

    // Boutons d'ouverture du tiroir sur le hub plein écran
    document.querySelectorAll('[data-open-drawer]').forEach((b) => {
      b.addEventListener('click', () => {
        sfx.unlock();
        openDrawer(b.dataset.openDrawer);
      });
    });
    document.getElementById('btnCloseDrawer').addEventListener('click', closeDrawer);
    document.getElementById('drawerBackdrop').addEventListener('click', closeDrawer);

    // Partie rapide 100% aléatoire (1 clic !)
    document.getElementById('btnQuickRandomPlay').addEventListener('click', () => {
      launchSoloMatch({
        playerCount: 6,
        setsToWin: 3,
        timeLimit: 105,
        aiDifficulty: 'normal',
        randomPositions: true,
        mapType: 'random_pick',
        chainMode: 'all',
        preset: 'random',
        enableSkulls: true,
        enableRevenge: true,
        enableMutators: true,
        enableAirdrops: true,
        seed: Date.now() >>> 0
      });
    });

    // Skip intro overlay en solo (clic ou Espace/Entrée)
    document.getElementById('introOverlay').addEventListener('click', () => MatchIntro.skip());
    window.addEventListener('keydown', (e) => {
      if (MatchIntro.isActive() && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        MatchIntro.skip();
      } else if (e.code === 'Escape' && drawerOpen) {
        closeDrawer();
      }
    });

    // Filtres navigateur public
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
    document.getElementById('btnRefreshPublic').addEventListener('click', (e) => {
      const btn = e.currentTarget;
      btn.classList.remove('spinning'); void btn.offsetWidth; btn.classList.add('spinning');
      setTimeout(() => btn.classList.remove('spinning'), 560);
      refreshPublicRooms();
    });

    // Shuffle
    document.getElementById('btnSoloShuffle').addEventListener('click', shuffleSolo);
    document.getElementById('btnCreateShuffle').addEventListener('click', shuffleCreate);
    document.getElementById('btnActiveShuffle').addEventListener('click', () => {
      const nextPre = pickRandom(Object.keys(GAME_PRESETS));
      const nextMap = pickRandom(Object.keys(MAP_DEFS));
      const def = GAME_PRESETS[nextPre] || GAME_PRESETS.random;
      Multi.updateHostConfig({
        preset: nextPre, mapType: nextMap, timeLimit: def.timeLimit,
        enableMutators: Math.random() < 0.8, enableSkulls: Math.random() < 0.65,
        enableRevenge: Math.random() < 0.8, randomPositions: Math.random() < 0.85
      });
      triggerShuffleFX('btnActiveShuffle', ['activePresetBar', 'activeMapBar']);
    });

    // Lancer Solo
    document.getElementById('btn-start-match').addEventListener('click', () => launchSoloMatch(null));

    // Créer / Rejoindre
    document.getElementById('btnCreateRoomSubmit').addEventListener('click', () => {
      sfx.unlock();
      const pDef = GAME_PRESETS[createPreset] || GAME_PRESETS.random;
      Multi.createRoom({
        rawName: nameInput.value,
        roomName: document.getElementById('cr-name').value,
        isPublic: document.getElementById('cr-visibility').value === 'public',
        maxPlayers: parseInt(document.getElementById('cr-max').value, 10) || 16,
        config: {
          preset: createPreset, mapType: createMap, setsToWin: 3, timeLimit: pDef.timeLimit,
          chainMode: pDef.chainMode || 'all',
          enableSkulls: document.getElementById('cr-skulls').checked,
          enableRevenge: document.getElementById('cr-revenge').checked,
          enableMutators: document.getElementById('cr-mutators').checked,
          randomPositions: document.getElementById('cr-random-pos').checked,
          enableAirdrops: true,
          startBombs: pDef.startBombs, startRange: pDef.startRange, startSpeed: pDef.startSpeed
        }
      });
    });
    document.getElementById('btnJoinCodeSubmit').addEventListener('click', () => {
      sfx.unlock();
      Multi.joinRoomByCode(document.getElementById('joinPrivateCode').value, nameInput.value);
    });
    document.getElementById('joinPrivateCode').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); sfx.unlock(); Multi.joinRoomByCode(e.target.value, nameInput.value); }
    });

    // Salon actif
    const syncActiveHostOpts = () => {
      Multi.updateHostConfig({
        setsToWin: parseInt(document.getElementById('al-sets').value, 10),
        timeLimit: parseInt(document.getElementById('al-time').value, 10),
        chainMode: document.getElementById('al-chain').value,
        enableMutators: document.getElementById('al-mutators').checked,
        enableSkulls: document.getElementById('al-skulls').checked,
        enableRevenge: document.getElementById('al-revenge').checked,
        randomPositions: document.getElementById('al-random-pos').checked
      });
    };
    document.getElementById('activeLobbyConfig').addEventListener('change', syncActiveHostOpts);
    ['al-mutators', 'al-skulls', 'al-revenge', 'al-random-pos'].forEach((id) => {
      document.getElementById(id).addEventListener('change', syncActiveHostOpts);
    });

    document.getElementById('btnStartActiveLobby').addEventListener('click', () => { sfx.unlock(); Multi.beginMatch(); });
    document.getElementById('btnCopyActiveCode').addEventListener('click', () => {
      const code = document.getElementById('activeRoomCode').textContent.trim();
      if (!code || code === '------') return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(() => {
          const btn = document.getElementById('btnCopyActiveCode');
          btn.textContent = '✓ Copié'; btn.classList.add('copied');
          setTimeout(() => { btn.textContent = 'Copier'; btn.classList.remove('copied'); }, 1400);
        }).catch(() => {});
      }
    });
    document.getElementById('btnLeaveActiveLobby').addEventListener('click', () => {
      Multi.leave(); showModal('hub-modal');
    });

    // Émotes
    document.querySelectorAll('.emote-btn').forEach((b) => {
      b.addEventListener('click', () => { sfx.unlock(); Multi.sendEmote(b.dataset.emote); });
    });
    InputController.setEmoteHandler((em) => Multi.sendEmote(em));

    // Résultat & Revanche
    const activeNameInput = document.getElementById('activeLobbyName');
    if (activeNameInput) {
      activeNameInput.value = Multi.getPlayerName();
      activeNameInput.addEventListener('input', (e) => Multi.updateLocalName(e.target.value, false));
      activeNameInput.addEventListener('change', (e) => Multi.updateLocalName(e.target.value, true));
      activeNameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          Multi.updateLocalName(e.target.value, true);
          activeNameInput.blur();
        }
      });
    }

    document.getElementById('goName').addEventListener('input', (e) => Multi.updateLocalName(e.target.value, false));
    document.getElementById('goName').addEventListener('change', (e) => Multi.updateLocalName(e.target.value, true));
    document.getElementById('btn-rematch').addEventListener('click', () => {
      sfx.unlock();
      if (Multi.isActive()) Multi.rematch();
      else launchSoloMatch({ ...engine.config, seed: Date.now() >>> 0 });
    });
    document.getElementById('btn-host-config').addEventListener('click', () => { sfx.unlock(); Multi.returnGroupToLobby(); });
    document.getElementById('btn-back-menu').addEventListener('click', () => { Multi.leave(); showModal('hub-modal'); });

    // Topbar & Hub utils
    document.getElementById('btn-menu').addEventListener('click', () => {
      if (Multi.isActive() && Multi.isHost()) Multi.returnGroupToLobby();
      else { Multi.leave(); showModal('hub-modal'); }
    });
    document.getElementById('btn-guide').addEventListener('click', () => document.getElementById('guide-modal').classList.remove('hidden'));
    document.getElementById('btnHubGuide').addEventListener('click', () => document.getElementById('guide-modal').classList.remove('hidden'));
    document.getElementById('btn-close-guide').addEventListener('click', () => document.getElementById('guide-modal').classList.add('hidden'));
    document.getElementById('btn-sound').addEventListener('click', () => { sfx.enabled = !sfx.enabled; syncSoundButtons(); });
    document.getElementById('btnHubSound').addEventListener('click', () => { sfx.enabled = !sfx.enabled; syncSoundButtons(); });
    document.getElementById('btn-touch-toggle').addEventListener('click', (e) => {
      document.body.classList.toggle('touch-active');
      e.target.classList.toggle('active', document.body.classList.contains('touch-active'));
      setTimeout(Renderer.resizeCanvas, 30);
    });
    document.getElementById('btn-zoom').addEventListener('click', (e) => {
      const next = !Renderer.isZoomMode();
      Renderer.setZoomMode(next);
      e.target.textContent = next ? '🎯' : '🔍';
      e.target.title = next ? 'Vue : Caméra suivie' : 'Vue : Arène complète';
      e.target.classList.toggle('active', next);
    });

    setInMenuBody(true);
    updateBgArenaLabel();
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
    updateBgArenaLabel,
    initBindings
  };
})();
