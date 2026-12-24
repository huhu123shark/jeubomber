'use strict';

// =========================================================================
// HUD EN PARTIE, KILLFEED, ÉMOTES, ÉQUIPEMENT & PODIUM FINAL AVEC TITRES
// =========================================================================

const HUD = (() => {
  const elTimer = document.getElementById('timer-box');
  const elScoreboard = document.getElementById('scoreboard-list');
  const elStBombs = document.getElementById('st-bombs');
  const elStRange = document.getElementById('st-range');
  const elStSpeed = document.getElementById('st-speed');
  const elEquipStatus = document.getElementById('equip-status');
  const elMobStats = document.getElementById('mhud-stats');
  const elMobScores = document.getElementById('mhud-scores');
  const elBanner = document.getElementById('banner');
  const elBannerMain = document.getElementById('banner-main');
  const elBannerSub = document.getElementById('banner-sub');
  const elKillFeed = document.getElementById('killfeed');
  const elModeBadge = document.getElementById('mode-info-text');
  const btnDetonate = document.getElementById('btn-touch-detonate');

  let lastHudUpdate = 0;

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

    // Killfeed overlay
    if (elKillFeed) {
      elKillFeed.innerHTML = engine.killFeed.map((kf) => {
        const op = Math.min(1, kf.timer / 0.6).toFixed(2);
        return `<div class="kf-item" style="color:${kf.color}; opacity:${op};">${escapeHtml(kf.text)}</div>`;
      }).join('');
    }

    // Scoreboard
    let sbHtml = '';
    let mobScoreHtml = '';
    for (const p of engine.players) {
      const pal = PLAYER_PALETTES[p.colorIndex % PLAYER_PALETTES.length];
      const cls = ['player-row'];
      if (p.id === engine.localPlayerId) cls.push('local');
      if (p.revenge) cls.push('revenge');
      else if (p.disconnected || !p.alive) cls.push('dead');
      const statusTxt = p.disconnected ? 'DÉCO.' : (p.revenge ? '👻 VENGEANCE' : (p.alive ? '' : 'K.O.'));
      sbHtml += `
        <div class="${cls.join(' ')}">
          <div class="player-left">
            <span class="color-dot" style="background:${pal.body};"></span>
            <span class="player-name">${escapeHtml(p.name)}</span>
            ${statusTxt ? `<span class="player-tag">${statusTxt}</span>` : ''}
          </div>
          <span class="trophies">${engine.scores[p.slot] || 0}/${engine.config.setsToWin}</span>
        </div>`;
      mobScoreHtml += `<span class="mhud-pill" style="border-left:3px solid ${pal.body};">${engine.scores[p.slot] || 0}</span>`;
    }
    elScoreboard.innerHTML = sbHtml;
    elMobScores.innerHTML = mobScoreHtml;

    if (elModeBadge) {
      const mapLbl = (MAP_DEFS[engine.config.mapType] || MAP_DEFS.classic).label;
      const preLbl = (GAME_PRESETS[engine.config.preset] || GAME_PRESETS.classic).label;
      elModeBadge.innerHTML = `${engine.networkMode ? '🌐 <strong>En ligne</strong>' : '🤖 <strong>Solo vs Bots</strong>'} • ${mapLbl} • ${preLbl}`;
    }

    const lp = engine.players.find((p) => p.id === engine.localPlayerId) || engine.players[0];
    if (lp) {
      if (elStBombs) elStBombs.textContent = lp.maxBombs;
      if (elStRange) elStRange.textContent = engine.getEffectiveRange(lp);
      if (elStSpeed) elStSpeed.textContent = lp.speedLevel || 1;

      if (elEquipStatus) {
        const items = [];
        items.push(`<div class="equip-item ${lp.shield ? 'active' : ''}"><span>🛡️ Bouclier</span><strong>${lp.shield ? 'Actif' : 'Non'}</strong></div>`);
        items.push(`<div class="equip-item ${lp.hasRemote ? 'active' : ''}"><span>⚡ Détonateur</span><strong>${lp.hasRemote ? 'Actif (E/K)' : 'Non'}</strong></div>`);
        if (lp.curse && CURSE_DEFS[lp.curse]) {
          items.push(`<div class="equip-item cursed"><span>💀 Malédiction</span><strong>${CURSE_DEFS[lp.curse].icon} ${Math.ceil(lp.curseTimer)}s</strong></div>`);
        }
        elEquipStatus.innerHTML = items.join('');
      }

      let mobHtml = `
        <span class="mhud-pill">💣 ${lp.maxBombs}</span>
        <span class="mhud-pill">🔥 ${engine.getEffectiveRange(lp)}</span>
        <span class="mhud-pill">👟 ${lp.speedLevel || 1}</span>
      `;
      if (lp.shield) mobHtml += `<span class="mhud-pill active">🛡️</span>`;
      if (lp.hasRemote) mobHtml += `<span class="mhud-pill active">⚡</span>`;
      if (lp.curse && CURSE_DEFS[lp.curse]) {
        mobHtml += `<span class="mhud-pill curse">💀 ${CURSE_DEFS[lp.curse].icon} ${Math.ceil(lp.curseTimer)}s</span>`;
      }
      elMobStats.innerHTML = mobHtml;

      // Bouton tactile Détonateur intelligent : s'illumine quand on a une bombe télécommandée posée
      if (btnDetonate) {
        const hasRemote = !!lp.hasRemote && lp.alive;
        const armed = hasRemote && engine.hasRemoteBombsOut(lp.id);
        btnDetonate.classList.toggle('hidden', !hasRemote);
        btnDetonate.classList.toggle('ready', armed);
      }
    }
  }

  function renderAwards(awards) {
    const box = document.getElementById('res-awards');
    if (!box) return;
    if (!Array.isArray(awards) || awards.length === 0) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');
    box.innerHTML = awards.map((a) => `
      <div class="award-chip">
        <strong>${escapeHtml(a.badge)}</strong>
        <span>${escapeHtml(a.name)} (${a.value})</span>
      </div>
    `).join('');
  }

  function showSoloResultModal(winnerIdx) {
    const winner = engine.players[winnerIdx];
    document.getElementById('res-title').textContent = `🏆 Victoire : ${winner.name}`;
    document.getElementById('res-sub').textContent = `${engine.scores[winnerIdx]} trophées remportés sur ${engine.config.setsToWin}.`;
    document.getElementById('goRenameRow').classList.add('hidden');
    document.getElementById('btn-host-config').classList.add('hidden');
    document.getElementById('btn-rematch').disabled = false;
    document.getElementById('btn-rematch').textContent = '🔄 Rejouer';
    document.getElementById('btn-back-menu').textContent = 'Menu principal';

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
    renderAwards(engine.computeAwards());
    document.getElementById('result-modal').classList.remove('hidden');
  }

  function renderMultiResultBoard(roster, myId) {
    const sorted = [...engine.players].sort((a, b) => (engine.scores[b.slot] || 0) - (engine.scores[a.slot] || 0));
    const frag = document.createDocumentFragment();
    sorted.forEach((ep, rank) => {
      const rp = roster.find((r) => r.id === ep.id);
      const pal = PLAYER_PALETTES[ep.colorIndex % PLAYER_PALETTES.length];
      const row = document.createElement('div');
      row.className = 'player-row' + (ep.id === myId ? ' local' : '');

      const left = document.createElement('div');
      left.className = 'player-left';
      const rk = document.createElement('strong'); rk.textContent = `#${rank + 1}`; left.appendChild(rk);
      const dot = document.createElement('span'); dot.className = 'color-dot'; dot.style.background = pal.body; left.appendChild(dot);
      const nm = document.createElement('span'); nm.className = 'player-name';
      nm.textContent = (rp ? rp.name : ep.name) + (ep.id === myId ? ' (toi)' : '') + (rp && rp.rematch ? ' ✅' : '');
      left.appendChild(nm);

      const right = document.createElement('span'); right.className = 'trophies';
      right.textContent = `${engine.scores[ep.slot] || 0} trophée(s)`;

      row.appendChild(left); row.appendChild(right);
      frag.appendChild(row);
    });
    document.getElementById('res-standings').replaceChildren(frag);
  }

  function showMultiResultModal(roster, myId, winnerId, playerName, awards = [], isHost = false) {
    const winner = roster.find((p) => p.id === winnerId) || engine.players.find((p) => p.id === winnerId);
    const won = (winnerId !== null && winnerId === myId);
    document.getElementById('res-title').textContent = winner
      ? (won ? '🏆 VICTOIRE !' : `🏆 Victoire : ${winner.name}`)
      : 'Fin de partie';
    document.getElementById('res-sub').textContent = winner
      ? (won ? 'Tu remportes le match en ligne ! Le groupe reste connecté.' : `${winner.name} remporte le match (${engine.config.setsToWin} trophées).`)
      : 'Match terminé.';
    document.getElementById('goName').value = playerName;
    document.getElementById('goRenameRow').classList.remove('hidden');
    document.getElementById('btn-host-config').classList.toggle('hidden', !isHost);
    document.getElementById('btn-back-menu').textContent = 'Quitter le groupe';
    renderMultiResultBoard(roster, myId);
    renderAwards(awards);
    document.getElementById('result-modal').classList.remove('hidden');
  }

  function updateRematchUi(roster, myId, gone = false) {
    SharedRoom.updateRematchButton({
      btnEl: document.getElementById('btn-rematch'),
      roster,
      myId,
      gone
    });
  }

  function showDisconnectModal(reason) {
    document.getElementById('res-title').textContent = '🔌 CONNEXION PERDUE';
    document.getElementById('res-sub').textContent = reason;
    document.getElementById('res-standings').replaceChildren();
    renderAwards([]);
    document.getElementById('goRenameRow').classList.add('hidden');
    document.getElementById('btn-host-config').classList.add('hidden');
    document.getElementById('btn-rematch').disabled = true;
    document.getElementById('btn-rematch').textContent = 'Salle fermée';
    document.getElementById('btn-back-menu').textContent = 'Menu';
    document.getElementById('result-modal').classList.remove('hidden');
  }

  return {
    updateHUD,
    showSoloResultModal,
    renderMultiResultBoard,
    showMultiResultModal,
    updateRematchUi,
    showDisconnectModal
  };
})();
