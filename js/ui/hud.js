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
  const elMutatorBox = document.getElementById('mutator-box');
  const btnDetonate = document.getElementById('btn-touch-detonate');
  const btnTouchAction = document.getElementById('btn-touch-action');
  const elTouchAIcon = document.getElementById('touch-a-icon');
  const elTouchASub = document.getElementById('touch-a-sub');
  const elCanvasShell = document.getElementById('canvas-shell');
  const elGhostBar = document.getElementById('ghostHudBar');
  const elGhostCd = document.getElementById('ghostHudCd');

  let lastHudUpdate = 0;
  let lastKillFeedSig = '';
  let lastMutatorKey = '';
  let lastCdText = '';
  let lastLocalState = 'alive'; // alive | ghost | dead

  function updateHUD(nowMs) {
    if (engine.bannerTimer > 0) {
      elBanner.classList.add('visible');
      elBannerMain.textContent = engine.bannerText;
      elBannerSub.textContent = engine.bannerSub;
    } else {
      elBanner.classList.remove('visible');
    }

    // Punch animation sur les chiffres du compte à rebours
    const cdEl = document.getElementById('countdownNum');
    if (cdEl && !cdEl.parentElement.classList.contains('hidden')) {
      const txt = cdEl.textContent;
      if (txt !== lastCdText) {
        lastCdText = txt;
        cdEl.classList.remove('punch');
        void cdEl.offsetWidth;
        cdEl.classList.add('punch');
      }
    } else {
      lastCdText = '';
    }

    if (nowMs - lastHudUpdate < 100) return;
    lastHudUpdate = nowMs;

    const sec = Math.ceil(engine.timeRemaining);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    elTimer.textContent = `${mm}:${ss}`;
    const isHurry = engine.hurryTriggered && engine.phase === 'playing';
    const isHurryWarn = !engine.hurryTriggered && engine.phase === 'playing' && engine.timeRemaining <= engine.getHurryThreshold() + 5;
    elTimer.classList.toggle('hurry', isHurry);
    elTimer.classList.toggle('hurry-warn', isHurryWarn);

    // Killfeed overlay : ne reconstruit que si un message a été ajouté/retiré (animations fluides !)
    if (elKillFeed) {
      const kfSig = engine.killFeed.map((kf) => kf.id).join(',');
      if (kfSig !== lastKillFeedSig) {
        lastKillFeedSig = kfSig;
        elKillFeed.innerHTML = engine.killFeed.map((kf) =>
          `<div class="kf-item" data-kfid="${kf.id}" style="color:${kf.color};">${escapeHtml(kf.text)}</div>`
        ).join('');
      }
      engine.killFeed.forEach((kf) => {
        const node = elKillFeed.querySelector(`[data-kfid="${kf.id}"]`);
        if (node) node.style.opacity = Math.min(1, kf.timer / 0.6).toFixed(2);
      });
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
      const statusTxt = p.disconnected ? 'DÉCO.' : (p.revenge ? '👻 FANTÔME' : (p.alive ? '' : 'K.O.'));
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

    if (elMutatorBox && engine.roundMutator !== lastMutatorKey) {
      lastMutatorKey = engine.roundMutator;
      const mut = MUTATOR_DEFS[engine.roundMutator] || MUTATOR_DEFS.none;
      elMutatorBox.innerHTML = `
        <div class="mutator-badge" style="border-color:${mut.color}55; background:${mut.color}1a;">
          <span style="font-size:18px;">${mut.icon}</span>
          <div>
            <strong>${escapeHtml(mut.label)}</strong>
            <small>${escapeHtml(mut.desc)}</small>
          </div>
        </div>`;
    }

    if (elModeBadge) {
      const effMap = engine.effectiveMap || engine.config.mapType;
      const effPre = engine.effectivePreset || engine.config.preset;
      const mapLbl = (MAP_DEFS[effMap] || MAP_DEFS.classic).label;
      const preLbl = (GAME_PRESETS[effPre] || GAME_PRESETS.classic).label;
      elModeBadge.innerHTML = `${engine.networkMode ? '🌐 <strong>En ligne</strong>' : '🤖 <strong>Solo</strong>'} • ${escapeHtml(mapLbl)} • ${escapeHtml(preLbl)}`;
    }

    const lp = engine.players.find((p) => p.id === engine.localPlayerId) || engine.players[0];
    if (lp) {
      if (elStBombs) elStBombs.textContent = lp.maxBombs;
      if (elStRange) elStRange.textContent = engine.getEffectiveRange(lp);
      if (elStSpeed) elStSpeed.textContent = lp.speedLevel || 1;

      if (elEquipStatus) {
        const items = [];
        const remCh = lp.remoteCharges || 0;
        const napCh = lp.napalmCharges || 0;
        items.push(`<div class="equip-item ${lp.shield ? 'active' : ''}"><span>🛡️ Bouclier</span><strong>${lp.shield ? 'Actif' : 'Non'}</strong></div>`);
        items.push(`<div class="equip-item ${remCh > 0 ? 'active' : ''}"><span>📡 Détonateur</span><strong>${remCh > 0 ? `×${remCh} (E/K)` : 'Non'}</strong></div>`);
        items.push(`<div class="equip-item ${napCh > 0 ? 'active' : ''}"><span>🌋 Napalm</span><strong>${napCh > 0 ? `×${napCh}` : 'Non'}</strong></div>`);
        if (Array.isArray(lp.curses)) {
          for (const c of lp.curses) {
            const def = CURSE_DEFS[c.type];
            if (!def) continue;
            items.push(`<div class="equip-item cursed"><span>${def.icon} ${escapeHtml(def.label)}</span><strong>${Math.ceil(c.timer)}s</strong></div>`);
          }
        }
        elEquipStatus.innerHTML = items.join('');
      }

      let mobHtml = `
        <span class="mhud-pill">💣 ${lp.maxBombs}</span>
        <span class="mhud-pill">🔥 ${engine.getEffectiveRange(lp)}</span>
        <span class="mhud-pill">⚡ ${lp.speedLevel || 1}</span>
      `;
      if (lp.shield) mobHtml += `<span class="mhud-pill active">🛡️</span>`;
      if ((lp.remoteCharges || 0) > 0) mobHtml += `<span class="mhud-pill active">📡×${lp.remoteCharges}</span>`;
      if ((lp.napalmCharges || 0) > 0) mobHtml += `<span class="mhud-pill active">🌋×${lp.napalmCharges}</span>`;
      if (Array.isArray(lp.curses)) {
        for (const c of lp.curses) {
          const def = CURSE_DEFS[c.type];
          if (def) mobHtml += `<span class="mhud-pill curse">${def.icon} ${Math.ceil(c.timer)}s</span>`;
        }
      }
      elMobStats.innerHTML = mobHtml;

      // Transition claire Vivant ↔ Fantôme Vengeur ↔ Éliminé (marche aussi pour les invités en multi !)
      const curState = engine.phase === 'playing'
        ? (lp.alive ? 'alive' : (lp.revenge ? 'ghost' : 'dead'))
        : 'alive';

      if (curState !== lastLocalState) {
        if (curState === 'ghost' && lastLocalState === 'alive') {
          try { sfx.playGhostEnter(); } catch (e) {}
          if (engine.networkMode) {
            engine.showBanner('TU ES FANTÔME !', 'Plane librement · Espace = Frappe (1 kill = retour)', 2.4);
          }
        } else if (curState === 'alive' && lastLocalState === 'ghost') {
          try { sfx.playShield(); } catch (e) {}
          if (engine.networkMode) {
            engine.showBanner('RESSUSCITÉ !', '+1 Bombe · +1 Portée · Bouclier', 1.6);
          }
        } else if (curState === 'dead' && lastLocalState !== 'dead') {
          engine.showBanner('ÉLIMINÉ', 'Fin de la manche en cours…', 1.7);
        }
        lastLocalState = curState;
      }

      if (elCanvasShell) {
        elCanvasShell.classList.toggle('ghost-active', curState === 'ghost');
        elCanvasShell.classList.toggle('eliminated-active', curState === 'dead');
      }
      if (elGhostBar) {
        elGhostBar.classList.toggle('hidden', curState !== 'ghost');
        if (curState === 'ghost' && elGhostCd) {
          const cd = lp.revengeCooldown || 0;
          if (cd > 0.05) {
            elGhostCd.textContent = `${cd.toFixed(1)}s`;
            elGhostCd.classList.add('charging');
          } else {
            elGhostCd.textContent = 'PRÊT';
            elGhostCd.classList.remove('charging');
          }
        }
      }

      // Bouton tactile principal : Bombe ou Frappe Fantôme !
      if (btnTouchAction && elTouchAIcon && elTouchASub) {
        const isGhost = !lp.alive && !!lp.revenge;
        btnTouchAction.classList.toggle('ghost-mode', isGhost);
        elTouchAIcon.textContent = isGhost ? '👻' : '💣';
        elTouchASub.textContent = isGhost
          ? (lp.revengeCooldown > 0.05 ? `${lp.revengeCooldown.toFixed(1)}s` : 'FRAPPE')
          : 'BOMBE';
      }

      // Bouton tactile Détonateur intelligent (visible tant qu'il reste des charges OU des bombes télécommandées posées)
      if (btnDetonate) {
        const armed = lp.alive && engine.hasRemoteBombsOut(lp.id);
        const showDet = lp.alive && ((lp.remoteCharges || 0) > 0 || armed);
        btnDetonate.classList.toggle('hidden', !showDet);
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
