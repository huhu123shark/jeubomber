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
  const elArenaPill = document.getElementById('arena-pill');
  const elArenaPillIcon = document.getElementById('arena-pill-icon');
  const elArenaPillText = document.getElementById('arena-pill-text');
  const elAliveCount = document.getElementById('alive-count');
  const btnDetonate = document.getElementById('btn-touch-detonate');
  const btnTouchAction = document.getElementById('btn-touch-action');
  const elTouchAIcon = document.getElementById('touch-a-icon');
  const elTouchASub = document.getElementById('touch-a-sub');
  const elCanvasShell = document.getElementById('canvas-shell');
  const elGhostBar = document.getElementById('ghostHudBar');
  const elGhostCd = document.getElementById('ghostHudCd');

  let lastHudUpdate = 0;
  let lastKillFeedSig = '';
  let lastArenaSig = '';
  let lastCdText = '';
  let lastTimerTxt = '';
  let lastAliveTxt = '';
  let lastSbSig = '';
  let lastEquipSig = '';
  let lastMobStatsSig = '';
  let lastBannerSig = '';
  let lastLocalState = 'alive'; // alive | ghost | dead

  function updateHUD(nowMs) {
    // Priorité à la bannière personnelle locale (Fantôme, Résurrection, Éliminé), sinon bannière globale de manche
    let bSig = '';
    if (engine.localBannerTimer > 0) bSig = `L|${engine.localBannerText}|${engine.localBannerSub}`;
    else if (engine.bannerTimer > 0) bSig = `G|${engine.bannerText}|${engine.bannerSub}`;

    if (bSig !== lastBannerSig) {
      lastBannerSig = bSig;
      if (bSig) {
        elBanner.classList.add('visible');
        elBannerMain.textContent = engine.localBannerTimer > 0 ? engine.localBannerText : engine.bannerText;
        elBannerSub.textContent = engine.localBannerTimer > 0 ? engine.localBannerSub : engine.bannerSub;
      } else {
        elBanner.classList.remove('visible');
      }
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

    if (nowMs - lastHudUpdate < 110) return;
    lastHudUpdate = nowMs;

    const sec = Math.ceil(engine.timeRemaining);
    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
    const ss = String(sec % 60).padStart(2, '0');
    const timerTxt = `${mm}:${ss}`;
    if (timerTxt !== lastTimerTxt) {
      lastTimerTxt = timerTxt;
      elTimer.textContent = timerTxt;
    }
    const isHurry = engine.hurryTriggered && engine.phase === 'playing';
    const isHurryWarn = !engine.hurryTriggered && engine.phase === 'playing' && engine.timeRemaining <= engine.getHurryThreshold() + 5;
    elTimer.classList.toggle('hurry', isHurry);
    elTimer.classList.toggle('hurry-warn', isHurryWarn);

    // Killfeed overlay : ne reconstruit que si un message a été ajouté/retiré
    if (elKillFeed) {
      const kfSig = engine.killFeed.map((kf) => kf.id).join(',');
      if (kfSig !== lastKillFeedSig) {
        lastKillFeedSig = kfSig;
        elKillFeed.innerHTML = engine.killFeed.map((kf) =>
          `<div class="kf-item" data-kfid="${kf.id}" style="color:${kf.color};">${escapeHtml(kf.text)}</div>`
        ).join('');
      }
      if (engine.killFeed.length > 0) {
        for (const kf of engine.killFeed) {
          const node = elKillFeed.querySelector(`[data-kfid="${kf.id}"]`);
          if (node) node.style.opacity = Math.min(1, kf.timer / 0.6).toFixed(2);
        }
      }
    }

    // Compteur en vie + Classement compact flottant (diff-caché : 0 écriture DOM inutile !)
    const aliveTotal = engine.players.filter((p) => p.alive).length;
    const aliveTxt = `${aliveTotal}/${engine.players.length}`;
    if (elAliveCount && aliveTxt !== lastAliveTxt) {
      lastAliveTxt = aliveTxt;
      elAliveCount.textContent = aliveTxt;
    }

    const sbSig = engine.players.map((p) =>
      `${p.id}:${p.name}:${p.alive ? 1 : 0}:${p.revenge ? 1 : 0}:${p.disconnected ? 1 : 0}:${engine.scores[p.slot] || 0}`
    ).join('|') + `:${engine.config.setsToWin}:${engine.localPlayerId}`;

    if (sbSig !== lastSbSig) {
      lastSbSig = sbSig;
      let displayPlayers = engine.players;
      if (displayPlayers.length > 8) {
        const sorted = [...displayPlayers].sort((a, b) => {
          if (a.id === engine.localPlayerId) return -1;
          if (b.id === engine.localPlayerId) return 1;
          const scDiff = (engine.scores[b.slot] || 0) - (engine.scores[a.slot] || 0);
          if (scDiff !== 0) return scDiff;
          return (b.alive ? 1 : 0) - (a.alive ? 1 : 0);
        });
        displayPlayers = sorted.slice(0, 6);
      }

      let sbHtml = '';
      let mobScoreHtml = '';
      for (const p of displayPlayers) {
        const pal = PLAYER_PALETTES[p.colorIndex % PLAYER_PALETTES.length];
        const cls = ['player-row'];
        if (p.id === engine.localPlayerId) cls.push('local');
        if (p.revenge) cls.push('revenge');
        else if (p.disconnected || !p.alive) cls.push('dead');
        const statusTxt = p.disconnected ? '✕' : (p.revenge ? '👻' : '');
        const cleanName = String(p.name || '').replace(/\s*\(Vous\)$/i, '').trim();
        sbHtml += `
          <div class="${cls.join(' ')}">
            <div class="player-left">
              <span class="color-dot" style="background:${pal.body};"></span>
              <span class="player-name">${escapeHtml(cleanName)}</span>
              ${statusTxt ? `<span class="player-tag">${statusTxt}</span>` : ''}
            </div>
            <span class="trophies">${engine.scores[p.slot] || 0}/${engine.config.setsToWin}</span>
          </div>`;
        mobScoreHtml += `<span class="mhud-pill" style="border-left:3px solid ${pal.body};">${engine.scores[p.slot] || 0}</span>`;
      }
      if (elScoreboard) elScoreboard.innerHTML = sbHtml;
      if (elMobScores) elMobScores.innerHTML = mobScoreHtml;
    }

    // Pill compacte Carte / Mutateur + accent visuel du cadre d'arène
    const effMap = engine.effectiveMap || engine.config.mapType || 'classic';
    const mutKey = engine.roundMutator || 'none';
    const arenaSig = `${effMap}:${mutKey}`;
    if (arenaSig !== lastArenaSig) {
      lastArenaSig = arenaSig;
      const mapDef = MAP_DEFS[effMap] || MAP_DEFS.classic;
      const mutDef = MUTATOR_DEFS[mutKey] || MUTATOR_DEFS.none;
      const hasMut = mutKey !== 'none';
      const accent = hasMut ? mutDef.color : (mapDef.swatch ? mapDef.swatch[1] : '#64748b');
      if (elArenaPillIcon) elArenaPillIcon.textContent = hasMut ? mutDef.icon : mapDef.icon;
      if (elArenaPillText) {
        elArenaPillText.textContent = hasMut ? `${mapDef.label} · ${mutDef.label}` : mapDef.label;
      }
      if (elArenaPill) {
        elArenaPill.style.setProperty('--arena-accent', `${accent}88`);
        elArenaPill.style.background = `${accent}1c`;
        elArenaPill.title = hasMut ? `${mutDef.label} : ${mutDef.desc}` : mapDef.desc;
      }
      if (elCanvasShell) {
        elCanvasShell.style.setProperty('--arena-accent', `${accent}66`);
      }
    }

    // Ne JAMAIS retomber sur engine.players[0] (l'hôte) en multijoueur !
    const lp = engine.players.find((p) => p.id === engine.localPlayerId) || (!engine.networkMode ? engine.players[0] : null);
    if (lp) {
      const effRange = engine.getEffectiveRange(lp);
      const remCh = lp.remoteCharges || 0;
      const napCh = lp.napalmCharges || 0;
      const curseSig = Array.isArray(lp.curses) ? lp.curses.map((c) => `${c.type}:${Math.ceil(c.timer)}`).join(',') : '';
      const equipSig = `${lp.maxBombs}|${effRange}|${lp.speedLevel || 1}|${lp.shield ? 1 : 0}|${remCh}|${napCh}|${curseSig}`;

      if (equipSig !== lastEquipSig) {
        lastEquipSig = equipSig;
        if (elStBombs) elStBombs.textContent = lp.maxBombs;
        if (elStRange) elStRange.textContent = effRange;
        if (elStSpeed) elStSpeed.textContent = lp.speedLevel || 1;

        if (elEquipStatus) {
          const chips = [];
          if (lp.shield) chips.push(`<span class="dock-chip" title="Bouclier actif">🛡️</span>`);
          if (remCh > 0) chips.push(`<span class="dock-chip remote" title="Détonateur (E / Shift)">📡 ×${remCh}</span>`);
          if (napCh > 0) chips.push(`<span class="dock-chip napalm" title="Bombes Napalm">🌋 ×${napCh}</span>`);
          if (Array.isArray(lp.curses)) {
            for (const c of lp.curses) {
              const def = CURSE_DEFS[c.type];
              if (!def) continue;
              chips.push(`<span class="dock-chip cursed" title="${escapeHtml(def.label)}">${def.icon} ${Math.ceil(c.timer)}s</span>`);
            }
          }
          elEquipStatus.innerHTML = chips.join('');
        }

        if (elMobStats && equipSig !== lastMobStatsSig) {
          lastMobStatsSig = equipSig;
          let mobHtml = `
            <span class="mhud-pill">💣 ${lp.maxBombs}</span>
            <span class="mhud-pill">🔥 ${effRange}</span>
            <span class="mhud-pill">⚡ ${lp.speedLevel || 1}</span>
          `;
          if (lp.shield) mobHtml += `<span class="mhud-pill active">🛡️</span>`;
          if (remCh > 0) mobHtml += `<span class="mhud-pill active">📡×${remCh}</span>`;
          if (napCh > 0) mobHtml += `<span class="mhud-pill active">🌋×${napCh}</span>`;
          if (Array.isArray(lp.curses)) {
            for (const c of lp.curses) {
              const def = CURSE_DEFS[c.type];
              if (def) mobHtml += `<span class="mhud-pill curse">${def.icon} ${Math.ceil(c.timer)}s</span>`;
            }
          }
          elMobStats.innerHTML = mobHtml;
        }
      }

      // Transition locale Vivant ↔ Fantôme Vengeur ↔ Éliminé (strictement locale, uniquement en phase playing)
      if (engine.phase !== 'playing') {
        lastLocalState = lp.alive ? 'alive' : (lp.revenge ? 'ghost' : 'dead');
      } else {
        const curState = lp.alive ? 'alive' : (lp.revenge ? 'ghost' : 'dead');
        if (curState !== lastLocalState) {
          if (curState === 'ghost' && lastLocalState === 'alive') {
            try { sfx.playGhostEnter(); } catch (e) {}
            engine.showLocalBanner('TU ES FANTÔME !', 'Plane librement · Frappe (1 kill = retour)', 2.2);
          } else if (curState === 'alive' && lastLocalState === 'ghost') {
            try { sfx.playShield(true); } catch (e) {}
            engine.showLocalBanner('RESSUSCITÉ !', '+1 Bombe · +1 Portée · Bouclier', 1.6);
          } else if (curState === 'dead' && lastLocalState !== 'dead') {
            engine.showLocalBanner('ÉLIMINÉ', 'Fin de la manche en cours…', 1.5);
          }
          lastLocalState = curState;
        }
      }

      const isLocalGhost = engine.phase === 'playing' && !lp.alive && !!lp.revenge;
      const isLocalDead = engine.phase === 'playing' && !lp.alive && !lp.revenge;

      if (elCanvasShell) {
        elCanvasShell.classList.toggle('ghost-active', isLocalGhost);
        elCanvasShell.classList.toggle('eliminated-active', isLocalDead);
      }
      if (elGhostBar) {
        elGhostBar.classList.toggle('hidden', !isLocalGhost);
        if (isLocalGhost && elGhostCd) {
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
        btnTouchAction.classList.toggle('ghost-mode', isLocalGhost);
        elTouchAIcon.textContent = isLocalGhost ? '👻' : '💣';
        elTouchASub.textContent = isLocalGhost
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
