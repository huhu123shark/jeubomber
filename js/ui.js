'use strict';

// =========================================================================
// GESTION DE L'INTERFACE UTILISATEUR (HUD, MODALES, GUIDE DES BONUS)
// =========================================================================

const UI = (() => {
  const elTimer = document.getElementById('timer-box');
  const elScoreboard = document.getElementById('scoreboard-list');
  const elStBombs = document.getElementById('st-bombs');
  const elStRange = document.getElementById('st-range');
  const elMobStats = document.getElementById('mhud-stats');
  const elMobScores = document.getElementById('mhud-scores');
  const elBanner = document.getElementById('banner');
  const elBannerMain = document.getElementById('banner-main');
  const elBannerSub = document.getElementById('banner-sub');
  const elModeBadge = document.getElementById('mode-info-text');

  const MODAL_IDS = ['setup-modal', 'lobby-modal', 'guide-modal', 'result-modal'];
  let lastHudUpdate = 0;

  function hideAllModals() {
    for (const id of MODAL_IDS) {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    }
  }

  function showModal(id) {
    hideAllModals();
    const el = document.getElementById(id);
    if (el) el.classList.remove('hidden');
  }

  function updateHUD(nowMs) {
    if (engine.bannerTimer > 0) {
      elBanner.classList.add('visible');
      elBannerMain.textContent = engine.bannerText;
      elBannerSub.textContent = engine.bannerSub;
    } else {
      elBanner.classList.remove('visible');
    }

    if (nowMs - lastHudUpdate < 100) return;
    lastHudUpdate = nowMs;

    const sec = Math.ceil(engine.timeRemaining);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    elTimer.textContent = `${mm}:${ss}`;
    elTimer.classList.toggle('hurry', engine.hurryTriggered && engine.phase === 'playing');

    let sbHtml = '';
    let mobScoreHtml = '';
    for (const p of engine.players) {
      const pal = PLAYER_PALETTES[p.colorIndex % PLAYER_PALETTES.length];
      const cls = ['player-row'];
      if (p.id === engine.localPlayerId) cls.push('local');
      if (p.disconnected || !p.alive) cls.push('dead');
      const statusTxt = p.disconnected ? 'DÉCO.' : (p.alive ? '' : 'K.O.');
      sbHtml += `
        <div class="${cls.join(' ')}">
          <div class="player-left">
            <span class="color-dot" style="background:${pal.body};"></span>
            <span class="player-name">${escapeHtml(p.name)}</span>
            ${statusTxt ? `<span class="player-tag">${statusTxt}</span>` : ''}
          </div>
          <span class="trophies">${engine.scores[p.slot] || 0} / ${engine.config.setsToWin}</span>
        </div>`;
      mobScoreHtml += `<span class="mhud-pill" style="border-left:3px solid ${pal.body};">${engine.scores[p.slot] || 0}</span>`;
    }
    elScoreboard.innerHTML = sbHtml;
    elMobScores.innerHTML = mobScoreHtml;

    if (elModeBadge) {
      elModeBadge.innerHTML = engine.networkMode
        ? 'Mode <strong>Multijoueur en ligne</strong> actif. La carte s’agrandit selon le nombre de joueurs.'
        : 'Mode <strong>Solo vs Bots</strong> actif. Passez par le menu pour créer ou rejoindre une salle en ligne.';
    }

    const lp = engine.players.find((p) => p.id === engine.localPlayerId) || engine.players[0];
    if (lp) {
      if (elStBombs) elStBombs.textContent = lp.maxBombs;
      if (elStRange) elStRange.textContent = lp.fire;

      elMobStats.innerHTML = `
        <span class="mhud-pill">💣 ${lp.maxBombs}</span>
        <span class="mhud-pill">🔥 ${lp.fire}</span>
      `;
    }
  }

  function showSoloResultModal(winnerIdx) {
    const winner = engine.players[winnerIdx];
    document.getElementById('res-title').textContent = `Victoire : ${winner.name}`;
    document.getElementById('res-sub').textContent = `${engine.scores[winnerIdx]} trophées remportés sur ${engine.config.setsToWin}.`;
    document.getElementById('goRenameRow').classList.add('hidden');
    document.getElementById('btn-rematch').disabled = false;
    document.getElementById('btn-rematch').textContent = 'Rejouer';
    document.getElementById('btn-back-menu').textContent = 'Configuration';

    const sorted = [...engine.players].sort((a, b) => (engine.scores[b.slot] || 0) - (engine.scores[a.slot] || 0));
    document.getElementById('res-standings').innerHTML = sorted.map((p, rank) => {
      const pal = PLAYER_PALETTES[p.colorIndex % PLAYER_PALETTES.length];
      return `
        <div class="player-row ${rank === 0 ? 'local' : ''}">
          <div class="player-left">
            <strong>#${rank + 1}</strong>
            <span class="color-dot" style="background:${pal.body};"></span>
            <span class="player-name">${escapeHtml(p.name)}</span>
          </div>
          <span class="trophies">${engine.scores[p.slot] || 0} trophée(s)</span>
        </div>`;
    }).join('');
    document.getElementById('result-modal').classList.remove('hidden');
  }

  function renderMultiResultBoard(roster, myId, winnerId) {
    const sorted = [...engine.players].sort((a, b) => (engine.scores[b.slot] || 0) - (engine.scores[a.slot] || 0));
    const frag = document.createDocumentFragment();
    sorted.forEach((ep, rank) => {
      const rp = roster.find((r) => r.id === ep.id);
      const pal = PLAYER_PALETTES[ep.colorIndex % PLAYER_PALETTES.length];
      const row = document.createElement('div');
      row.className = 'player-row' + (ep.id === myId ? ' local' : '');

      const left = document.createElement('div');
      left.className = 'player-left';

      const rk = document.createElement('strong');
      rk.textContent = `#${rank + 1}`;
      left.appendChild(rk);

      const dot = document.createElement('span');
      dot.className = 'color-dot';
      dot.style.background = pal.body;
      left.appendChild(dot);

      const nm = document.createElement('span');
      nm.className = 'player-name';
      nm.textContent = (rp ? rp.name : ep.name) + (ep.id === myId ? ' (toi)' : '') + (rp && rp.rematch ? ' ✅' : '');
      left.appendChild(nm);

      const right = document.createElement('span');
      right.className = 'trophies';
      right.textContent = `${engine.scores[ep.slot] || 0} trophée(s)`;

      row.appendChild(left);
      row.appendChild(right);
      frag.appendChild(row);
    });
    document.getElementById('res-standings').replaceChildren(frag);
  }

  function showMultiResultModal(roster, myId, winnerId, playerName) {
    const winner = roster.find((p) => p.id === winnerId) || engine.players.find((p) => p.id === winnerId);
    const won = (winnerId !== null && winnerId === myId);
    document.getElementById('res-title').textContent = winner
      ? (won ? '🏆 VICTOIRE !' : `Victoire : ${winner.name}`)
      : 'Fin de partie';
    document.getElementById('res-sub').textContent = winner
      ? (won ? 'Tu remportes le match en ligne !' : `${winner.name} remporte le match (${engine.config.setsToWin} trophées).`)
      : 'Match terminé.';
    document.getElementById('goName').value = playerName;
    document.getElementById('goRenameRow').classList.remove('hidden');
    document.getElementById('btn-back-menu').textContent = 'Quitter la salle';
    renderMultiResultBoard(roster, myId, winnerId);
    document.getElementById('result-modal').classList.remove('hidden');
  }


  function showDisconnectModal(reason) {
    document.getElementById('res-title').textContent = '🔌 CONNEXION PERDUE';
    document.getElementById('res-sub').textContent = reason;
    document.getElementById('res-standings').replaceChildren();
    document.getElementById('goRenameRow').classList.add('hidden');
    document.getElementById('btn-rematch').disabled = true;
    document.getElementById('btn-rematch').textContent = 'Salle fermée';
    document.getElementById('btn-back-menu').textContent = 'Menu';
    document.getElementById('result-modal').classList.remove('hidden');
  }

  function initBindings() {
    const guideEntries = Object.values(ITEM_DEFS).map((d) => `
      <div class="guide-entry">
        <strong>${d.label}</strong>
        <span>${d.desc}</span>
      </div>
    `).join('') + `
      <div class="guide-entry">
        <strong>Dernier survivant</strong>
        <span>Reste en vie jusqu'au bout : les flammes éliminent au moindre contact.</span>
      </div>
      <div class="guide-entry">
        <strong>Mort subite</strong>
        <span>Quand le temps presse, des blocs de pression tombent et réduisent l'arène.</span>
      </div>
    `;
    document.getElementById('guide-grid').innerHTML = guideEntries;

    document.getElementById('btn-start-match').addEventListener('click', () => {
      sfx.unlock();
      Multi.leave();
      engine.networkMode = false;
      engine.isHost = true;
      engine.localPlayerId = 0;
      const rawPlayers = parseInt(document.getElementById('opt-players').value, 10);
      const cfg = {
        playerCount: Number.isFinite(rawPlayers) ? Math.max(2, Math.min(BM.MAX_MULTI_PLAYERS, rawPlayers)) : 4,
        setsToWin: parseInt(document.getElementById('opt-sets').value, 10),
        timeLimit: parseInt(document.getElementById('opt-time').value, 10),
        aiDifficulty: document.getElementById('opt-ai').value,
        randomPositions: document.getElementById('opt-random-pos').value === '1',
        mapType: document.getElementById('opt-map').value,
        chainMode: document.getElementById('opt-chain').value,
        seed: Date.now() >>> 0
      };
      hideAllModals();
      engine.configureMatch(cfg);
      Renderer.resizeCanvas();
    });

    document.getElementById('btn-open-lobby').addEventListener('click', () => {
      sfx.unlock();
      Multi.openLobby();
    });

    document.getElementById('lobbyCreate').addEventListener('click', () => {
      sfx.unlock();
      Multi.createRoom();
    });
    document.getElementById('lobbyJoin').addEventListener('click', () => {
      sfx.unlock();
      Multi.joinRoom();
    });
    document.getElementById('lobbyStartNow').addEventListener('click', () => {
      sfx.unlock();
      Multi.beginMatch();
    });
    document.getElementById('lobbyBack').addEventListener('click', () => {
      Multi.closeLobby();
    });
    document.getElementById('lobbyJoinCode').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sfx.unlock();
        Multi.joinRoom();
      }
    });
    document.getElementById('lobbyCopyCode').addEventListener('click', () => {
      const code = document.getElementById('lobbyRoomCode').textContent.trim();
      if (!code || code === '------') return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(() => {
          document.getElementById('lobbyCopyCode').textContent = '✅ Copié';
          setTimeout(() => { document.getElementById('lobbyCopyCode').textContent = '📋 Copier'; }, 1400);
        }).catch(() => {});
      }
    });

    document.getElementById('lobbyConfigFields').addEventListener('change', () => {
      Multi.readHostConfigFromUi();
    });

    document.getElementById('goName').addEventListener('input', () => {
      Multi.updateLocalName(document.getElementById('goName').value);
    });

    document.getElementById('btn-rematch').addEventListener('click', () => {
      sfx.unlock();
      if (Multi.isActive()) {
        Multi.rematch();
      } else {
        hideAllModals();
        engine.configureMatch({ ...engine.config, seed: Date.now() >>> 0 });
        Renderer.resizeCanvas();
      }
    });

    document.getElementById('btn-back-menu').addEventListener('click', () => {
      Multi.leave();
      showModal('setup-modal');
    });

    document.getElementById('btn-menu').addEventListener('click', () => {
      if (Multi.isActive()) {
        Multi.openLobby();
      } else {
        showModal('setup-modal');
      }
    });

    document.getElementById('btn-guide').addEventListener('click', () => {
      document.getElementById('guide-modal').classList.remove('hidden');
    });
    document.getElementById('btn-open-guide-from-menu').addEventListener('click', () => {
      document.getElementById('guide-modal').classList.remove('hidden');
    });
    document.getElementById('btn-close-guide').addEventListener('click', () => {
      document.getElementById('guide-modal').classList.add('hidden');
    });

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
  }

  return {
    hideAllModals,
    showModal,
    updateHUD,
    showSoloResultModal,
    renderMultiResultBoard,
    showMultiResultModal,
    showDisconnectModal,
    initBindings
  };
})();

