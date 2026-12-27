'use strict';

// =========================================================================
// PRÉSENTATION ANIMÉE DE DÉBUT DE MANCHE — TIRAGE ROULETTE DES RÉGLAGES
// =========================================================================

const MatchIntro = (() => {
  let active = false;
  let startedAtMs = 0;
  let timers = [];
  let intervals = [];
  let finishCb = null;

  function clearAll() {
    for (const id of timers) clearTimeout(id);
    for (const id of intervals) clearInterval(id);
    timers = [];
    intervals = [];
  }

  function hide() {
    clearAll();
    active = false;
    finishCb = null;
    const el = document.getElementById('introOverlay');
    if (el) {
      el.classList.remove('visible');
      el.classList.add('hidden');
    }
  }

  function skip() {
    if (!active || engine.networkMode) return;
    // Petit délai de grâce (380 ms) pour qu'un appui Espace en fin de manche ne zappe pas la manche suivante !
    if (performance.now() - startedAtMs < 380) return;
    const cb = finishCb;
    hide();
    engine.requestSkipIntro();
    if (typeof cb === 'function') cb();
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.round(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function setCardVisual(cardEl, { icon, title, sub, accent, tag, spinning }) {
    if (!cardEl) return;
    const ico = cardEl.querySelector('.rc-icon');
    const nm = cardEl.querySelector('.rc-name');
    const sb = cardEl.querySelector('.rc-sub');
    const tg = cardEl.querySelector('.rc-tag');
    if (ico) ico.textContent = icon;
    if (nm) nm.textContent = title;
    if (sb) sb.textContent = sub;
    if (tg) tg.textContent = tag || '';
    if (accent) cardEl.style.setProperty('--rc-accent', accent);
    cardEl.classList.toggle('spinning', !!spinning);
  }

  function lockCard(cardEl, payload, pitch) {
    if (!cardEl) return;
    setCardVisual(cardEl, { ...payload, spinning: false });
    cardEl.classList.remove('locked');
    void cardEl.offsetWidth;
    cardEl.classList.add('locked');
    try { sfx.playLockIn(pitch); } catch (e) {}
  }

  function runRouletteSlot({ cardEl, pool, finalItem, isRandom, lockDelayMs, pitch, onTickSound }) {
    if (!isRandom) {
      // Fixé manuellement : verrouillage rapide sans suspense inutile
      timers.push(setTimeout(() => {
        lockCard(cardEl, finalItem, pitch);
      }, Math.min(280, lockDelayMs * 0.45)));
      return;
    }

    let idx = Math.floor(Math.random() * pool.length);
    setCardVisual(cardEl, { ...pool[idx], tag: 'TIRAGE…', spinning: true });

    const stepMs = 70;
    const iv = setInterval(() => {
      idx = (idx + 1) % pool.length;
      setCardVisual(cardEl, { ...pool[idx], tag: 'TIRAGE…', spinning: true });
      if (onTickSound) {
        try { sfx.playTick(); } catch (e) {}
      }
    }, stepMs);
    intervals.push(iv);

    timers.push(setTimeout(() => {
      clearInterval(iv);
      lockCard(cardEl, finalItem, pitch);
    }, lockDelayMs));
  }

  function play(opts = {}) {
    clearAll();
    const el = document.getElementById('introOverlay');
    if (!el) return;

    const round = opts.round || engine.roundNumber || 1;
    const totalMs = Math.max(2600, opts.durationMs || 5200);
    const isMulti = !!engine.networkMode;
    startedAtMs = performance.now();
    const mapKey = opts.map || engine.effectiveMap || 'classic';
    const presetKey = opts.preset || engine.effectivePreset || 'classic';
    const mutKey = opts.mutator || engine.roundMutator || 'none';
    const randomMap = opts.randomMap !== undefined ? !!opts.randomMap : (engine.config.mapType === 'random_pick');
    const randomPreset = opts.randomPreset !== undefined ? !!opts.randomPreset : (engine.config.preset === 'random');
    const randomMut = opts.randomMutator !== undefined ? !!opts.randomMutator : (engine.config.enableMutators !== false);

    const cols = opts.cols || engine.cols;
    const rows = opts.rows || engine.rows;
    const timeLimit = opts.timeLimit || engine.roundTimeLimit || engine.config.timeLimit || 120;
    const startBombs = opts.startBombs || engine.roundStartBombs || 1;
    const startRange = opts.startRange || engine.roundStartRange || 1;
    const startSpeed = opts.startSpeed || engine.roundStartSpeed || 1;

    finishCb = typeof opts.onComplete === 'function' ? opts.onComplete : null;
    active = true;

    // En-tête manche + taille arène + skip hint
    document.getElementById('introRoundBadge').textContent = `MANCHE ${round}`;
    document.getElementById('introMetaLine').textContent =
      `${engine.players.length} joueurs  •  Arène ${cols}×${rows}  •  Objectif ${engine.config.setsToWin} trophée${engine.config.setsToWin > 1 ? 's' : ''}`;
    const skipHint = document.getElementById('introSkipHint');
    if (skipHint) skipHint.classList.toggle('hidden', isMulti);

    // Préparer la barre des règles détaillées
    const chainLbl = engine.config.chainMode === 'off' ? 'Off' : (engine.config.chainMode === 'enemies' ? 'Ennemies' : 'Toutes');
    const rules = [
      { k: 'Départ', v: `💣 ${startBombs}  🔥 ${startRange}  ⚡ ${startSpeed}` },
      { k: 'Chrono', v: fmtTime(timeLimit) },
      { k: 'Chaînes', v: chainLbl },
      { k: 'Fantôme', v: engine.config.enableRevenge ? 'ACTIF' : 'OFF', on: !!engine.config.enableRevenge },
      { k: 'Malédictions', v: engine.config.enableSkulls ? 'ACTIF' : 'OFF', on: !!engine.config.enableSkulls },
      { k: 'Spawns', v: engine.config.randomPositions ? 'ALÉATOIRES' : 'FIXES', on: !!engine.config.randomPositions }
    ];
    const rulesEl = document.getElementById('introRulesStrip');
    if (rulesEl) {
      rulesEl.innerHTML = rules.map((r, i) => `
        <div class="intro-rule ${r.on ? 'on' : ''}" style="animation-delay:${(0.18 + i * 0.05).toFixed(2)}s;">
          <span class="ir-k">${escapeHtml(r.k)}</span>
          <span class="ir-v">${escapeHtml(r.v)}</span>
        </div>`).join('');
    }

    // Barre de progression du tirage
    const barFill = document.getElementById('introProgressFill');
    if (barFill) {
      barFill.style.transition = 'none';
      barFill.style.transform = 'scaleX(0)';
      void barFill.offsetWidth;
      barFill.style.transition = `transform ${totalMs}ms linear`;
      barFill.style.transform = 'scaleX(1)';
    }

    // Préparer les pools des 3 roulettes
    const mapPool = REAL_MAP_KEYS.map((k) => ({
      icon: MAP_DEFS[k].icon,
      title: MAP_DEFS[k].label,
      sub: MAP_DEFS[k].desc,
      accent: MAP_DEFS[k].swatch[1]
    }));
    const finalMapDef = MAP_DEFS[mapKey] || MAP_DEFS.classic;
    const finalMap = {
      icon: finalMapDef.icon,
      title: finalMapDef.label,
      sub: finalMapDef.desc,
      accent: finalMapDef.swatch[1],
      tag: randomMap ? 'TIRÉ AU SORT' : 'ARÈNE FIXE'
    };

    const presetPool = REAL_PRESET_KEYS.map((k) => ({
      icon: GAME_PRESETS[k].icon,
      title: GAME_PRESETS[k].label,
      sub: GAME_PRESETS[k].desc,
      accent: '#ffb800'
    }));
    const finalPreDef = GAME_PRESETS[presetKey] || GAME_PRESETS.classic;
    const finalPre = {
      icon: finalPreDef.icon,
      title: finalPreDef.label,
      sub: `💣 ${startBombs} • 🔥 ${startRange} • ⚡ ${startSpeed}`,
      accent: '#ffb800',
      tag: randomPreset ? 'TIRÉ AU SORT' : 'MODE FIXE'
    };

    const mutPool = RANDOM_MUTATOR_POOL.map((k) => ({
      icon: MUTATOR_DEFS[k].icon,
      title: MUTATOR_DEFS[k].label,
      sub: MUTATOR_DEFS[k].desc,
      accent: MUTATOR_DEFS[k].color
    }));
    const finalMutDef = MUTATOR_DEFS[mutKey] || MUTATOR_DEFS.none;
    const finalMut = {
      icon: finalMutDef.icon,
      title: finalMutDef.label,
      sub: finalMutDef.desc,
      accent: finalMutDef.color,
      tag: randomMut ? 'MUTATEUR TIRÉ' : 'DÉSACTIVÉ'
    };

    const cMap = document.getElementById('introCardMap');
    const cPre = document.getElementById('introCardPreset');
    const cMut = document.getElementById('introCardMutator');
    [cMap, cPre, cMut].forEach((c) => c && c.classList.remove('locked', 'spinning'));

    // Afficher l'overlay (reset propre pour ne jamais bugger entre deux manches)
    el.classList.remove('visible', 'hidden');
    void el.offsetWidth;
    el.classList.add('visible');

    // Lancer les 3 roulettes en cascade (fin à ~48 % du temps -> laisse ~2.5 s pour lire !)
    runRouletteSlot({ cardEl: cMap, pool: mapPool, finalItem: finalMap, isRandom: randomMap, lockDelayMs: Math.round(totalMs * 0.19), pitch: 0.9, onTickSound: true });
    runRouletteSlot({ cardEl: cPre, pool: presetPool, finalItem: finalPre, isRandom: randomPreset, lockDelayMs: Math.round(totalMs * 0.34), pitch: 1.08, onTickSound: false });
    runRouletteSlot({ cardEl: cMut, pool: mutPool, finalItem: finalMut, isRandom: randomMut, lockDelayMs: Math.round(totalMs * 0.49), pitch: 1.28, onTickSound: true });

    // Compte à rebours final punchy dans les ~1.6 dernières secondes
    const goBadge = document.getElementById('introGoLabel');
    if (goBadge) {
      goBadge.textContent = '';
      goBadge.classList.remove('show');
    }
    const cdSteps = ['3', '2', '1'];
    const cdStart = Math.round(totalMs * 0.68);
    const cdStepMs = Math.max(320, Math.floor((totalMs - cdStart - 160) / 3));
    cdSteps.forEach((txt, i) => {
      timers.push(setTimeout(() => {
        if (!active || !goBadge) return;
        goBadge.textContent = txt;
        goBadge.classList.remove('show');
        void goBadge.offsetWidth;
        goBadge.classList.add('show');
        try { sfx.playCountdown(false); } catch (e) {}
      }, cdStart + i * cdStepMs));
    });

    timers.push(setTimeout(() => {
      if (!active) return;
      const cb = finishCb;
      hide();
      try { sfx.playCountdown(true); } catch (e) {}
      if (typeof cb === 'function') cb();
    }, totalMs));
  }

  function isActive() { return active; }

  return { play, hide, skip, isActive };
})();
