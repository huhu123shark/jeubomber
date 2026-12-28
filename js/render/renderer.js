'use strict';

// =========================================================================
// MOTEUR DE RENDU MODERNE & ÉPURÉ — THÈMES DYNAMIQUES CARTE × MUTATEUR
// =========================================================================

const Renderer = (() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d', { alpha: false });
  const stageWrap = document.getElementById('stage-wrap');

  // Palettes de base par carte (esthétique moderne, contraste net, profondeur douce)
  const MAP_THEMES = {
    classic: {
      bg: '#0b101b',
      floorA: '#1d2638', floorB: '#182030', floorLine: 'rgba(255,255,255,0.028)',
      hardTop: '#64748b', hardMid: '#455368', hardSide: '#1b2436', hardRim: 'rgba(226,232,240,0.34)',
      softTop: '#e0ad7b', softMid: '#be834f', softSide: '#784922', softSlat: 'rgba(54,28,8,0.22)',
      accent: '#64748b', ambient: 'none'
    },
    ice: {
      bg: '#061524',
      floorA: '#1a4264', floorB: '#153856', floorLine: 'rgba(186,230,253,0.09)',
      hardTop: '#93c5fd', hardMid: '#3b82f6', hardSide: '#172e63', hardRim: 'rgba(224,242,254,0.58)',
      softTop: '#e0f2fe', softMid: '#7dd3fc', softSide: '#0284c7', softSlat: 'rgba(255,255,255,0.45)',
      accent: '#38bdf8', ambient: 'ice'
    },
    random: {
      bg: '#130d0f',
      floorA: '#282022', floorB: '#211a1c', floorLine: 'rgba(251,146,60,0.04)',
      hardTop: '#6c635f', hardMid: '#4c4542', hardSide: '#231e1c', hardRim: 'rgba(251,146,60,0.28)',
      softTop: '#e19d5d', softMid: '#ba7137', softSide: '#6d3914', softSlat: 'rgba(42,16,6,0.26)',
      accent: '#f97316', ambient: 'volcano'
    },
    open: {
      bg: '#09151d',
      floorA: '#19323a', floorB: '#152b32', floorLine: 'rgba(148,233,215,0.04)',
      hardTop: '#64748b', hardMid: '#435264', hardSide: '#16202c', hardRim: 'rgba(226,232,240,0.34)',
      softTop: '#cbd5e1', softMid: '#94a3b8', softSide: '#475569', softSlat: 'rgba(15,23,42,0.22)',
      accent: '#2dd4bf', ambient: 'stadium'
    },
    cross: {
      bg: '#0e0f17',
      floorA: '#252635', floorB: '#1f202d', floorLine: 'rgba(214,211,209,0.035)',
      hardTop: '#a8a29e', hardMid: '#746e6a', hardSide: '#2b2826', hardRim: 'rgba(250,245,235,0.35)',
      softTop: '#eab87d', softMid: '#c5874c', softSide: '#78491f', softSlat: 'rgba(45,22,6,0.22)',
      accent: '#d6b37c', ambient: 'none'
    },
    blackout: {
      bg: '#04060c',
      floorA: '#171e2d', floorB: '#131926', floorLine: 'rgba(56,189,248,0.04)',
      hardTop: '#5b6c84', hardMid: '#3d4c61', hardSide: '#171f2e', hardRim: 'rgba(125,211,252,0.3)',
      softTop: '#cf9b68', softMid: '#a26e3e', softSide: '#5e391a', softSlat: 'rgba(28,14,4,0.26)',
      accent: '#38bdf8', ambient: 'none'
    }
  };

  // Surcharges visuelles par mutateur : l'arène reflète immédiatement la règle active !
  const MUTATOR_OVERRIDES = {
    ice_surface: {
      bg: '#061626',
      floorA: '#1b476b', floorB: '#163d5e', floorLine: 'rgba(186,230,253,0.11)',
      softTop: '#e0f2fe', softMid: '#7dd3fc', softSide: '#0284c7', softSlat: 'rgba(255,255,255,0.45)',
      accent: '#38bdf8', ambient: 'ice'
    },
    hyper_speed: {
      floorA: '#162f2c', floorB: '#122725', floorLine: 'rgba(52,211,153,0.07)',
      accent: '#34d399', ambient: 'speed'
    },
    long_blast: {
      floorA: '#2c1d1c', floorB: '#241717', floorLine: 'rgba(251,146,60,0.065)',
      accent: '#fb923c', ambient: 'embers'
    },
    extra_bombs: {
      floorA: '#19243b', floorB: '#141d31', floorLine: 'rgba(96,165,250,0.065)',
      accent: '#60a5fa'
    },
    shield_start: {
      floorA: '#142c38', floorB: '#10242f', floorLine: 'rgba(6,182,212,0.075)',
      accent: '#22d3ee'
    },
    loot_rain: {
      floorA: '#2a2419', floorB: '#231d14', floorLine: 'rgba(251,191,36,0.065)',
      accent: '#fbbf24', ambient: 'gold'
    },
    quick_fuse: {
      floorA: '#2b1823', floorB: '#23131d', floorLine: 'rgba(244,63,94,0.07)',
      accent: '#f43f5e', ambient: 'danger'
    },
    smoke_zones: {
      floorA: '#222434', floorB: '#1c1e2c', floorLine: 'rgba(203,213,225,0.05)',
      accent: '#94a3b8'
    }
  };

  function resolveTheme(mapKey, mutator) {
    const base = MAP_THEMES[mapKey] || MAP_THEMES.classic;
    const ov = mutator && mutator !== 'none' ? MUTATOR_OVERRIDES[mutator] : null;
    if (!ov) return base;
    // Si on est déjà sur la carte Patinoire, on conserve son ambiance glace même avec un autre mutateur
    const keepIce = mapKey === 'ice';
    return {
      ...base,
      ...ov,
      ambient: ov.ambient || (keepIce ? 'ice' : base.ambient)
    };
  }

  let zoomMode = false;
  let tileSize = 28;
  let camX = 0;
  let camY = 0;
  let introZoomStartMs = -1;
  let lastTrackedRound = -1;
  let lastTrackedPhase = '';

  let fogMemory = null;
  let fogKey = '';
  const FOG_VISION_RADIUS = 5.4;

  function ensureFogMemory() {
    const key = `${engine.roundNumber}:${engine.cols}x${engine.rows}:${engine.config.seed}`;
    if (fogKey !== key || !fogMemory || fogMemory.length !== engine.rows) {
      fogKey = key;
      fogMemory = Array.from({ length: engine.rows }, () => new Array(engine.cols).fill(null));
    }
  }

  function hasLineOfSight(ox, oy, tx, ty) {
    const otx = Math.floor(ox);
    const oty = Math.floor(oy);
    if (tx === otx && ty === oty) return true;
    const dx = (tx + 0.5) - ox;
    const dy = (ty + 0.5) - oy;
    const dist = Math.hypot(dx, dy);
    if (dist > FOG_VISION_RADIUS) return false;
    const steps = Math.max(2, Math.ceil(dist / 0.22));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const cx = Math.floor(ox + dx * t);
      const cy = Math.floor(oy + dy * t);
      if (cx === tx && cy === ty) return true;
      if (cx === otx && cy === oty) continue;
      if (cx < 0 || cy < 0 || cx >= engine.cols || cy >= engine.rows) return false;
      const cell = engine.grid[cy][cx];
      if (cell === TILE_HARD || cell === TILE_SOFT || cell === TILE_PRESSURE) return false;
    }
    return true;
  }

  function computeFogVisibility(observer) {
    ensureFogMemory();
    const vis = Array.from({ length: engine.rows }, () => new Uint8Array(engine.cols));
    if (!observer) return vis;
    const ox = observer.x;
    const oy = observer.y;
    const rCeil = Math.ceil(FOG_VISION_RADIUS);
    const minX = Math.max(0, Math.floor(ox) - rCeil);
    const maxX = Math.min(engine.cols - 1, Math.floor(ox) + rCeil);
    const minY = Math.max(0, Math.floor(oy) - rCeil);
    const maxY = Math.min(engine.rows - 1, Math.floor(oy) + rCeil);

    const itemMap = new Map();
    for (const it of engine.items) itemMap.set(`${it.tx},${it.ty}`, it.type);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (hasLineOfSight(ox, oy, x, y)) {
          vis[y][x] = 1;
          fogMemory[y][x] = {
            cell: engine.grid[y][x],
            item: itemMap.get(`${x},${y}`) || null
          };
        }
      }
    }
    return vis;
  }

  function setZoomMode(enabled) { zoomMode = !!enabled; resizeCanvas(); }
  function isZoomMode() { return zoomMode; }

  function getViewDims() {
    if (zoomMode) return { viewCols: Math.min(engine.cols, 19), viewRows: Math.min(engine.rows, 15) };
    return { viewCols: engine.cols, viewRows: engine.rows };
  }

  function resizeCanvas() {
    const rect = stageWrap.getBoundingClientRect();
    const isMenu = engine.phase === 'menu' || document.body.classList.contains('in-menu');
    const isTouch = document.body.classList.contains('touch-active');
    const availW = Math.max(200, isMenu ? rect.width : (rect.width - 20));
    const availH = Math.max(200, isMenu ? rect.height : (rect.height - (isTouch ? 18 : 66)));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { viewCols, viewRows } = getViewDims();
    tileSize = Math.max(10, Math.floor(Math.min(availW / viewCols, availH / viewRows)));
    const cssW = tileSize * viewCols;
    const cssH = tileSize * viewRows;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function renderGame(nowMs) {
    const T = tileSize;
    const tSec = nowMs * 0.001;
    const { viewCols, viewRows } = getViewDims();
    const mapKey = engine.effectiveMap || (engine.config.mapType !== 'random_pick' ? engine.config.mapType : 'classic');
    const mutKey = engine.roundMutator || 'none';
    const theme = resolveTheme(mapKey, mutKey);
    const isIce = mapKey === 'ice' || mutKey === 'ice_surface';

    if (zoomMode) {
      const lp = engine.players.find((p) => p.id === engine.localPlayerId);
      const target = (lp && (lp.alive || lp.revenge)) ? lp : (engine.players.find((p) => p.alive) || null);
      const desiredX = Math.max(0, Math.min(engine.cols - viewCols, (target ? target.x : engine.cols / 2) - viewCols / 2));
      const desiredY = Math.max(0, Math.min(engine.rows - viewRows, (target ? target.y : engine.rows / 2) - viewRows / 2));
      camX += (desiredX - camX) * 0.16;
      camY += (desiredY - camY) * 0.16;
    } else {
      camX = 0; camY = 0;
    }

    ctx.save();
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, viewCols * T, viewRows * T);

    // Zoom de repérage au démarrage effectif de la manche
    const startedPlaying = (
      engine.phase === 'playing' &&
      (lastTrackedPhase === 'intro' || lastTrackedPhase === 'countdown' || lastTrackedRound !== engine.roundNumber)
    );
    if (startedPlaying) introZoomStartMs = nowMs;
    if (engine.phase === 'menu' || engine.phase === 'intro' || engine.phase === 'countdown') {
      introZoomStartMs = -1;
    }
    lastTrackedPhase = engine.phase;
    lastTrackedRound = engine.roundNumber;

    let introZoom = 1;
    let showSpawnRing = false;
    if (introZoomStartMs >= 0 && engine.phase === 'playing') {
      const elapsed = (nowMs - introZoomStartMs) * 0.001;
      if (elapsed < 1.65) {
        showSpawnRing = true;
        if (elapsed <= 0.45) introZoom = 2.15;
        else {
          const p = (elapsed - 0.45) / 1.2;
          introZoom = 2.15 + (1 - 2.15) * (1 - Math.pow(1 - p, 3));
        }
      } else {
        introZoomStartMs = -1;
      }
    }

    if (introZoom > 1.001) {
      const lp = engine.players.find((p) => p.id === engine.localPlayerId);
      if (lp) {
        const viewW = viewCols * T;
        const viewH = viewRows * T;
        let tx = viewW / 2 - (lp.x - camX) * T * introZoom;
        let ty = viewH / 2 - (lp.y - camY) * T * introZoom;
        tx = Math.min(0, Math.max(viewW - viewW * introZoom, tx));
        ty = Math.min(0, Math.max(viewH - viewH * introZoom, ty));
        ctx.translate(tx, ty);
        ctx.scale(introZoom, introZoom);
      }
    }

    if (engine.shakeTimer > 0) {
      ctx.translate((Math.random() * 2 - 1) * engine.shakeAmp, (Math.random() * 2 - 1) * engine.shakeAmp);
    }
    ctx.translate(-camX * T, -camY * T);

    const x0 = Math.max(0, Math.floor(camX) - 1);
    const y0 = Math.max(0, Math.floor(camY) - 1);
    const x1 = Math.min(engine.cols - 1, Math.ceil(camX + viewCols) + 1);
    const y1 = Math.min(engine.rows - 1, Math.ceil(camY + viewRows) + 1);

    const lp = engine.players.find((p) => p.id === engine.localPlayerId);
    const isPlayingVis = engine.phase === 'playing' || engine.phase === 'round_over';
    const isBlinded = isPlayingVis && lp && lp.alive && engine.hasCurse(lp, 'blind');
    const isFogMap = engine.phase === 'playing' && mapKey === 'blackout' && (!lp || lp.alive);

    if (engine.phase === 'menu' || engine.phase === 'intro' || engine.phase === 'countdown') {
      fogKey = '';
      fogMemory = null;
    }

    if (isBlinded) {
      ctx.fillStyle = '#030408';
      ctx.fillRect(x0 * T, y0 * T, (x1 - x0 + 2) * T, (y1 - y0 + 2) * T);
      drawPlayer(lp, T, tSec, false);
      ctx.restore();
      return;
    }

    let fogVis = null;
    if (isFogMap) {
      const obs = (lp && (lp.alive || lp.revenge)) ? lp : null;
      fogVis = computeFogVisibility(obs);
    }
    const isFogTileVis = (tx, ty) => {
      if (!fogVis) return true;
      if (ty < 0 || tx < 0 || ty >= engine.rows || tx >= engine.cols) return false;
      return fogVis[ty][tx] === 1;
    };
    const isFogPosVis = (px, py) => isFogTileVis(Math.floor(px), Math.floor(py));

    const insideSmokeIds = new Set();
    if (engine.smokeZones && engine.smokeZones.length > 0 && lp && (lp.alive || lp.revenge)) {
      for (const z of engine.smokeZones) {
        if (Math.hypot(lp.x - z.x, lp.y - z.y) <= z.radius) insideSmokeIds.add(z.id);
      }
    }
    const isObscuredBySmoke = (px, py) => {
      if (!isFogPosVis(px, py)) return true;
      if (!engine.smokeZones || engine.smokeZones.length === 0) return false;
      for (const z of engine.smokeZones) {
        if (insideSmokeIds.has(z.id)) continue;
        const age = z.maxLife - z.life;
        if (age < 0.25 || z.life < 0.35) continue;
        if (Math.hypot(px - z.x, py - z.y) <= z.radius * 0.96) return true;
      }
      return false;
    };

    // 1. Sol moderne + marquages d'ambiance (patinoire, stade, etc.) + blocs
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x * T;
        const py = y * T;
        const visNow = isFogTileVis(x, y);
        const mem = (isFogMap && fogMemory && fogMemory[y]) ? fogMemory[y][x] : null;

        if (isFogMap && !visNow && !mem) {
          ctx.fillStyle = '#04060c';
          ctx.fillRect(px, py, T, T);
          continue;
        }

        const cell = visNow ? engine.grid[y][x] : mem.cell;
        const checker = (x + y) % 2 === 0;
        ctx.fillStyle = checker ? theme.floorA : theme.floorB;
        ctx.fillRect(px, py, T, T);

        // Micro-bordure de dalle subtile
        if (cell === TILE_EMPTY) {
          ctx.strokeStyle = theme.floorLine;
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 0.5, py + 0.5, T - 1, T - 1);

          // Détails de surface Patinoire / Verglas : reflets glacés diagonaux + éclats de givre
          if (isIce) {
            const hash = (x * 19 + y * 37) % 11;
            if (hash === 0 || hash === 4) {
              ctx.strokeStyle = 'rgba(224, 242, 254, 0.16)';
              ctx.lineWidth = Math.max(1.2, T * 0.055);
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(px + T * 0.18, py + T * 0.72);
              ctx.lineTo(px + T * 0.68, py + T * 0.22);
              ctx.stroke();
            }
            if (hash === 2) {
              const glint = 0.18 + 0.22 * Math.sin(tSec * 2.6 + x * 1.7 + y * 2.3);
              ctx.fillStyle = `rgba(224, 242, 254, ${glint.toFixed(2)})`;
              const sx = px + T * 0.5;
              const sy = py + T * 0.5;
              const sr = Math.max(1.5, T * 0.09);
              ctx.beginPath();
              ctx.moveTo(sx, sy - sr);
              ctx.lineTo(sx + sr * 0.65, sy);
              ctx.lineTo(sx, sy + sr);
              ctx.lineTo(sx - sr * 0.65, sy);
              ctx.closePath();
              ctx.fill();
            }
          }
        }

        // Ombre portée douce sous les blocs du dessus
        const upCell = y > 0
          ? (isFogMap && !isFogTileVis(x, y - 1) ? (fogMemory[y - 1][x] ? fogMemory[y - 1][x].cell : TILE_EMPTY) : engine.grid[y - 1][x])
          : TILE_EMPTY;
        if (cell === TILE_EMPTY && y > 0 && upCell !== TILE_EMPTY) {
          const shGrad = ctx.createLinearGradient(px, py, px, py + T * 0.26);
          shGrad.addColorStop(0, 'rgba(2, 6, 23, 0.34)');
          shGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
          ctx.fillStyle = shGrad;
          ctx.fillRect(px, py, T, T * 0.26);
        }

        if (cell === TILE_HARD) drawHardBlock(px, py, T, theme, isIce, mapKey === 'random');
        else if (cell === TILE_SOFT) drawSoftBlock(px, py, T, theme, isIce);
        else if (cell === TILE_PRESSURE) drawPressureBlock(px, py, T);

        if (isFogMap && !visNow && mem) {
          if (mem.item && cell === TILE_EMPTY) {
            drawItem({ id: x * 31 + y, tx: x, ty: y, type: mem.item }, T, 0);
          }
          ctx.fillStyle = 'rgba(4, 7, 15, 0.66)';
          ctx.fillRect(px, py, T, T);
        }
      }
    }

    // 1a. Couche d'ambiance dynamique (reflet global patinoire, cercle stade, braises, paillettes dorées)
    if (!isFogMap) drawArenaAmbiance(T, tSec, theme, isIce);

    // 1b. Blocs en cours d'effondrement lors de la fermeture de la zone
    if (engine.crumblingBlocks && engine.crumblingBlocks.length > 0) {
      for (const cb of engine.crumblingBlocks) {
        if (!cb.started) continue;
        if (isFogMap && !isFogTileVis(cb.x, cb.y)) continue;
        drawCrumblingBlock(cb, T, theme, isIce);
      }
    }

    // 2. Marques de brûlure & traînées de feu Napalm
    RenderEffects.drawScorches(ctx, T, isFogMap ? isFogTileVis : null);
    RenderEffects.drawFireTrails(ctx, T, tSec, isFogMap ? isFogTileVis : null);

    // 3. Zones de danger dédupliquées
    RenderEffects.drawBombRangeHints(ctx, T, tSec, isObscuredBySmoke);

    // 4. Flammes fusionnées en faisceaux continus
    drawFlamesMerged(T, isFogMap ? isFogTileVis : null);

    // 5. Objets au sol
    for (const it of engine.items) {
      if (isFogMap && !isFogTileVis(it.tx, it.ty)) continue;
      drawItem(it, T, tSec);
    }

    // 6. Bombes
    for (const b of engine.bombs) {
      if (isObscuredBySmoke(b.x, b.y)) continue;
      drawBomb(b, T, tSec);
    }

    // 7. Joueurs vivants
    const speedGlow = mutKey === 'hyper_speed';
    const aliveSorted = engine.players.filter((p) => p.alive).sort((a, b) => a.y - b.y);
    for (const p of aliveSorted) {
      if (p.id !== engine.localPlayerId && isObscuredBySmoke(p.x, p.y)) continue;
      drawPlayer(p, T, tSec, speedGlow);
    }

    // 8. Zones de Smoke
    RenderEffects.drawSmokeZones(ctx, T, tSec, insideSmokeIds);

    // 9. Largages & Bombes Fantômes
    for (const ad of engine.airdrops) {
      if (isFogMap && !isFogTileVis(ad.tx, ad.ty)) continue;
      RenderEffects.drawAirdrop(ctx, ad, T, tSec);
    }
    for (const tb of engine.thrownBombs) {
      if (isFogMap && !isFogTileVis(tb.tx, tb.ty)) continue;
      RenderEffects.drawThrownBomb(ctx, tb, T);
    }

    // 10. Fantômes Vengeurs
    const ghosts = engine.players.filter((p) => !p.alive && p.revenge);
    for (const g of ghosts) {
      if (g.id !== engine.localPlayerId && isFogMap && !isFogPosVis(g.x, g.y)) continue;
      drawGhost(g, T, tSec);
    }

    // 11. Anneau discret "TOI" au début de la manche
    if (showSpawnRing && lp && lp.alive) drawSpawnIndicator(lp, T, tSec);

    // 12. Blocs de mort subite
    for (const fb of engine.fallingBlocks) {
      if (isFogMap && !isFogTileVis(fb.x, fb.y)) continue;
      const px = fb.x * T;
      const py = fb.y * T;
      const prog = Math.max(0, Math.min(1, fb.progress));
      ctx.fillStyle = `rgba(244, 63, 94, ${(0.16 + 0.34 * prog).toFixed(2)})`;
      ctx.fillRect(px + 1, py + 1, T - 2, T - 2);
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(px + 1.5, py + 1.5, T - 3, T - 3);
      drawPressureBlock(px, py - (1 - prog) * T * 2.0, T);
    }

    RenderEffects.drawParticlesAndText(ctx, T, isFogMap ? isFogPosVis : null);
    ctx.restore();

    // Vignette d'arène très douce + teinte périphérique du mutateur actif
    drawFrameOverlay(viewCols * T, viewRows * T, tSec, theme, isIce);

    if (engine.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.12, engine.flashAlpha).toFixed(2)})`;
      ctx.fillRect(0, 0, viewCols * T, viewRows * T);
    }
  }

  function drawArenaAmbiance(T, tSec, theme, isIce) {
    const innerX = T;
    const innerY = T;
    const innerW = (engine.cols - 2) * T;
    const innerH = (engine.rows - 2) * T;
    const cx = (engine.cols * 0.5) * T;
    const cy = (engine.rows * 0.5) * T;

    ctx.save();
    if (isIce) {
      // Grande bande de reflet glacé diagonale sur toute la patinoire
      const sheenShift = ((tSec * 0.06) % 1) * (innerW + innerH) - innerH;
      ctx.beginPath();
      ctx.rect(innerX, innerY, innerW, innerH);
      ctx.clip();
      const grad = ctx.createLinearGradient(innerX + sheenShift, innerY, innerX + sheenShift + T * 5, innerY + T * 5);
      grad.addColorStop(0, 'rgba(186, 230, 253, 0)');
      grad.addColorStop(0.5, 'rgba(224, 242, 254, 0.075)');
      grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(innerX, innerY, innerW, innerH);

      // Halo glacé frais sur le pourtour intérieur
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.24)';
      ctx.lineWidth = Math.max(2, T * 0.09);
      ctx.strokeRect(innerX + 1, innerY + 1, innerW - 2, innerH - 2);
    } else if (theme.ambient === 'stadium') {
      // Lignes discrètes de stade au centre
      ctx.strokeStyle = 'rgba(148, 233, 215, 0.09)';
      ctx.lineWidth = Math.max(1.5, T * 0.06);
      ctx.beginPath();
      ctx.arc(cx, cy, T * 2.1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, innerY);
      ctx.lineTo(cx, innerY + innerH);
      ctx.stroke();
    } else if (theme.ambient === 'embers' || theme.ambient === 'volcano') {
      // Braises flottantes très subtiles (Longue portée / Volcanique)
      for (let i = 0; i < 14; i++) {
        const px = innerX + ((i * 73.1 + tSec * (8 + (i % 3) * 4)) % innerW);
        const py = innerY + innerH - ((i * 51.7 + tSec * (11 + (i % 4) * 3)) % innerH);
        const a = 0.22 + 0.2 * Math.sin(tSec * 4 + i);
        ctx.fillStyle = `rgba(251, 146, 60, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.2, T * 0.045), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (theme.ambient === 'gold') {
      // Paillettes dorées subtiles (Pluie de bonus)
      for (let i = 0; i < 12; i++) {
        const px = innerX + ((i * 89.3 + Math.sin(tSec + i) * T * 0.4) % innerW);
        const py = innerY + ((i * 61.7 + tSec * 7) % innerH);
        const a = 0.16 + 0.22 * Math.abs(Math.sin(tSec * 3 + i * 1.4));
        ctx.fillStyle = `rgba(253, 224, 71, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.3, T * 0.05), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (theme.ambient === 'speed') {
      // Halo dynamique vert menthe sur les bords (Turbos)
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.20)';
      ctx.lineWidth = Math.max(2, T * 0.08);
      ctx.strokeRect(innerX + 1, innerY + 1, innerW - 2, innerH - 2);
    } else if (theme.ambient === 'danger') {
      // Bordure pulsante rouge douce (Mèches courtes)
      const a = 0.14 + 0.12 * Math.sin(tSec * 6);
      ctx.strokeStyle = `rgba(244, 63, 94, ${a.toFixed(2)})`;
      ctx.lineWidth = Math.max(2, T * 0.09);
      ctx.strokeRect(innerX + 1, innerY + 1, innerW - 2, innerH - 2);
    }
    ctx.restore();
  }

  function drawFrameOverlay(w, h, tSec, theme, isIce) {
    // Très légère vignette aux coins pour un rendu moderne cinéma
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.38, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, isIce ? 'rgba(4, 20, 38, 0.28)' : 'rgba(2, 6, 18, 0.30)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // Pulsation discrète rouge sur les bords en Sudden Death
    if (engine.hurryTriggered && engine.phase === 'playing') {
      const a = 0.14 + 0.10 * Math.sin(tSec * 7);
      ctx.strokeStyle = `rgba(244, 63, 94, ${a.toFixed(2)})`;
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, w - 6, h - 6);
    }
  }

  function drawSpawnIndicator(lp, T, tSec) {
    const pulse = 0.62 + 0.14 * Math.sin(tSec * 12);
    ctx.strokeStyle = 'rgba(255, 184, 0, 0.92)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(lp.x * T, lp.y * T, T * pulse, 0, Math.PI * 2);
    ctx.stroke();

    const labelY = (lp.y - 0.92) * T;
    ctx.font = `900 ${Math.max(10, Math.floor(T * 0.34))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = 'rgba(12, 14, 20, 0.88)';
    ctx.strokeText('TOI', lp.x * T, labelY);
    ctx.fillStyle = '#ffb800';
    ctx.fillText('TOI', lp.x * T, labelY);
  }

  function drawHardBlock(px, py, T, theme, isIce = false, isVolcano = false) {
    const lip = Math.max(3, Math.floor(T * 0.18));
    const r = Math.max(2, T * 0.15);

    // Base sombre (profondeur 2.5D)
    ctx.fillStyle = theme.hardSide;
    RenderEffects.roundRectPath(ctx, px + 0.5, py + 0.5, T - 1, T - 1, r);
    ctx.fill();

    // Face supérieure principale
    ctx.fillStyle = theme.hardMid;
    RenderEffects.roundRectPath(ctx, px + 1, py + 1, T - 2, T - lip, r);
    ctx.fill();

    // Biseau haut lumineux
    ctx.fillStyle = theme.hardTop;
    RenderEffects.roundRectPath(ctx, px + 2, py + 2, T - 4, Math.max(3, T * 0.36), Math.max(2, r * 0.7));
    ctx.fill();

    // Liseré supérieur net
    ctx.fillStyle = theme.hardRim;
    ctx.fillRect(px + Math.max(3, T * 0.14), py + 2, T - Math.max(6, T * 0.28), Math.max(1, T * 0.05));

    if (isIce) {
      // Reflet cristallin sur les piliers en Patinoire / Verglas
      ctx.fillStyle = 'rgba(224, 242, 254, 0.28)';
      ctx.beginPath();
      ctx.moveTo(px + T * 0.2, py + T * 0.2);
      ctx.lineTo(px + T * 0.52, py + T * 0.2);
      ctx.lineTo(px + T * 0.2, py + T * 0.52);
      ctx.closePath();
      ctx.fill();
    } else if (isVolcano) {
      // Petite veine de lave subtile
      ctx.fillStyle = 'rgba(251, 146, 60, 0.32)';
      ctx.fillRect(px + T * 0.28, py + T * 0.44, T * 0.44, Math.max(1.2, T * 0.06));
    }
  }

  function drawSoftBlock(px, py, T, theme, isIce = false) {
    const pad = Math.max(1.2, T * 0.055);
    const w = T - pad * 2;
    const lip = Math.max(2.5, Math.floor(T * 0.16));
    const r = Math.max(2.5, T * 0.18);

    // Base ombre
    ctx.fillStyle = theme.softSide;
    RenderEffects.roundRectPath(ctx, px + pad, py + pad, w, w, r);
    ctx.fill();

    // Corps principal
    ctx.fillStyle = theme.softMid;
    RenderEffects.roundRectPath(ctx, px + pad, py + pad, w, w - lip * 0.85, r);
    ctx.fill();

    // Reflet haut doux
    ctx.fillStyle = theme.softTop;
    RenderEffects.roundRectPath(ctx, px + pad + 1.5, py + pad + 1.5, w - 3, w * 0.34, Math.max(2, r * 0.65));
    ctx.fill();

    if (isIce) {
      // Bloc de glace cristallin (diagonale brillante)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.lineWidth = Math.max(1.4, T * 0.065);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px + T * 0.26, py + T * 0.58);
      ctx.lineTo(px + T * 0.60, py + T * 0.24);
      ctx.stroke();
    } else {
      // Cadre interne discret de caisse destructible (plus propre que la grosse croix X)
      ctx.strokeStyle = theme.softSlat;
      ctx.lineWidth = Math.max(1, T * 0.05);
      const inset = pad + T * 0.14;
      const iw = T - inset * 2;
      const ih = Math.max(2, w - lip * 0.85 - T * 0.28);
      if (iw > 3 && ih > 3) {
        RenderEffects.roundRectPath(ctx, px + inset, py + pad + T * 0.14, iw, ih, Math.max(1.5, T * 0.08));
        ctx.stroke();
      }
    }
  }

  function drawCrumblingBlock(cb, T, theme, isIce) {
    const p = Math.max(0, Math.min(1, cb.progress));
    const cx = (cb.x + 0.5) * T;
    const cy = (cb.y + 0.5) * T;
    const shake = Math.sin(p * 44) * T * 0.07 * (1 - p);
    const scale = 1 - p * 0.68;
    const rot = (p * 0.28) * (((cb.x + cb.y) % 2 === 0) ? 1 : -1);

    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - p * 0.95);
    ctx.translate(cx + shake, cy + p * T * 0.12);
    ctx.rotate(rot);
    ctx.scale(scale, scale);
    if (cb.kind === TILE_HARD) drawHardBlock(-T * 0.5, -T * 0.5, T, theme, isIce, false);
    else drawSoftBlock(-T * 0.5, -T * 0.5, T, theme, isIce);

    if (p < 0.55) {
      ctx.fillStyle = `rgba(254, 240, 138, ${((0.55 - p) * 0.95).toFixed(2)})`;
      RenderEffects.roundRectPath(ctx, -T * 0.46, -T * 0.46, T * 0.92, T * 0.92, Math.max(2, T * 0.15));
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPressureBlock(px, py, T) {
    const r = Math.max(2, T * 0.14);
    ctx.fillStyle = '#0f172a';
    RenderEffects.roundRectPath(ctx, px + 0.5, py + 0.5, T - 1, T - 1, r);
    ctx.fill();
    ctx.fillStyle = '#263244';
    RenderEffects.roundRectPath(ctx, px + 1.5, py + 1.5, T - 3, T - Math.max(3, T * 0.18), r);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // Bandeau alerte ambre fin
    ctx.fillStyle = '#f59e0b';
    RenderEffects.roundRectPath(ctx, px + T * 0.24, py + T * 0.4, T * 0.52, Math.max(2, T * 0.12), T * 0.06);
    ctx.fill();
  }

  // Flammes fusionnées en faisceaux plasma-feu continus & lumineux
  function drawFlamesMerged(T, isVisTileFn = null) {
    if (engine.flames.length === 0) return;
    const prio = { orange: 1, napalm: 2, revenge: 3, nuke: 4 };
    const merged = new Map();
    for (const f of engine.flames) {
      if (isVisTileFn && !isVisTileFn(f.tx, f.ty)) continue;
      const key = `${f.tx},${f.ty}`;
      const prev = merged.get(key);
      if (!prev || (prio[f.color] || 0) > (prio[prev.color] || 0) || (prev.color === f.color && f.timer > prev.timer)) {
        merged.set(key, f);
      }
    }

    const paletteFor = (color) => {
      if (color === 'nuke') return { outer: '#65a30d', mid: '#bef264', core: '#f7fee7' };
      if (color === 'napalm') return { outer: '#dc2626', mid: '#ff5722', core: '#fef08a' };
      if (color === 'revenge') return { outer: '#0284c7', mid: '#38bdf8', core: '#e0f2fe' };
      return { outer: '#ea580c', mid: '#fb923c', core: '#fef9c3' };
    };

    // Passe 1 : couche externe connectée entre cases adjacentes
    for (const f of merged.values()) {
      const px = f.tx * T;
      const py = f.ty * T;
      const ratio = Math.max(0, Math.min(1, f.timer / f.maxTimer));
      const isLethal = ratio > 0.45;
      const scale = isLethal ? (0.78 + Math.sin(ratio * Math.PI) * 0.22) : (0.36 + ratio * 0.8);
      const alpha = isLethal ? 0.94 : Math.max(0.12, ratio * 1.4);
      const pal = paletteFor(f.color);

      const hasL = merged.has(`${f.tx - 1},${f.ty}`);
      const hasR = merged.has(`${f.tx + 1},${f.ty}`);
      const hasU = merged.has(`${f.tx},${f.ty - 1}`);
      const hasD = merged.has(`${f.tx},${f.ty + 1}`);

      const inset = T * (1 - scale) * 0.44;
      const drawConnected = (pad, fillColor) => {
        const x = px + (hasL ? 0 : pad);
        const y = py + (hasU ? 0 : pad);
        const w = T - (hasL ? 0 : pad) - (hasR ? 0 : pad);
        const h = T - (hasU ? 0 : pad) - (hasD ? 0 : pad);
        if (w <= 1 || h <= 1) return;
        ctx.fillStyle = fillColor;
        RenderEffects.roundRectPath(ctx, x, y, w, h, T * 0.26);
        ctx.fill();
      };

      ctx.globalAlpha = alpha;
      drawConnected(inset, pal.outer);
      drawConnected(inset + T * 0.13, pal.mid);
      drawConnected(inset + T * 0.26, pal.core);
    }
    ctx.globalAlpha = 1;
  }

  function drawItem(it, T, tSec) {
    const def = ITEM_DEFS[it.type];
    if (!def) return;
    const cx = (it.tx + 0.5) * T;
    const cy = (it.ty + 0.5) * T + Math.sin(tSec * 4.2 + it.id) * 1.6;
    const r = T * 0.33;

    // Halo doux au sol coloré selon le bonus
    const glow = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.55);
    glow.addColorStop(0, `${def.color}44`);
    glow.addColorStop(1, `${def.color}00`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.55, 0, Math.PI * 2);
    ctx.fill();

    // Ombre au sol
    ctx.fillStyle = 'rgba(2, 6, 23, 0.34)';
    ctx.beginPath();
    ctx.ellipse(cx, (it.ty + 0.82) * T, r * 0.72, r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();

    // Jeton verre sombre moderne
    ctx.fillStyle = 'rgba(10, 15, 28, 0.92)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = def.color;
    ctx.lineWidth = Math.max(1.6, T * 0.062);
    ctx.stroke();

    // Reflet interne haut
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.82, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.max(9, Math.floor(T * 0.37))}px sans-serif`;
    ctx.fillText(def.short, cx, cy + 0.5);
  }

  function drawBomb(b, T, tSec) {
    const cx = b.x * T;
    const cy = b.y * T;
    const maxF = Math.max(0.1, b.maxFuse || 2.35);
    const ratio = Math.max(0, Math.min(1, b.fuse / maxF));
    const soon = !b.isRemote && b.fuse < 0.72;
    const pulse = 1 + Math.sin(tSec * (soon ? 24 : 9)) * (soon ? 0.08 : 0.03);
    const r = T * 0.30 * pulse;
    const isNuke = b.range >= Math.min(engine.cols, engine.rows) - 2;

    // Ombre douce
    ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + T * 0.26, r * 0.92, r * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    // Anneau de mèche épuré
    const ringR = r * 1.24;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.5)';
    ctx.lineWidth = Math.max(2, T * 0.068);
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.stroke();

    if (b.isRemote) ctx.strokeStyle = '#a3e635';
    else if (b.isNapalm) ctx.strokeStyle = '#ff5722';
    else if (b.isRevenge) ctx.strokeStyle = '#38bdf8';
    else if (isNuke) ctx.strokeStyle = '#facc15';
    else ctx.strokeStyle = soon ? '#f43f5e' : '#fbbf24';

    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (b.isRemote ? 1 : ratio));
    ctx.stroke();

    // Sphère ombrée 3D moderne
    const g = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.34, r * 0.1, cx, cy, r);
    if (b.isRevenge) {
      g.addColorStop(0, '#38bdf8');
      g.addColorStop(1, '#082f49');
    } else if (b.isNapalm) {
      g.addColorStop(0, '#f97316');
      g.addColorStop(1, '#450a0a');
    } else if (isNuke) {
      g.addColorStop(0, '#fef08a');
      g.addColorStop(1, '#a16207');
    } else {
      g.addColorStop(0, '#334155');
      g.addColorStop(1, '#090d16');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = b.isRevenge ? '#7dd3fc' : (b.isNapalm ? '#fb923c' : (b.isRemote ? '#bef264' : 'rgba(148,163,184,0.35)'));
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Reflet spéculaire net
    ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.32, cy - r * 0.32, r * 0.24, r * 0.14, -0.6, 0, Math.PI * 2);
    ctx.fill();

    // Étincelle / LED
    const sparkColor = b.isRemote
      ? ((Math.floor(tSec * 6) % 2 === 0) ? '#bef264' : '#4d7c0f')
      : (b.isRevenge ? '#e0f2fe' : '#fef08a');
    ctx.fillStyle = sparkColor;
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.86, Math.max(2, r * 0.22), 0, Math.PI * 2);
    ctx.fill();
  }

  function formatPlayerLabel(name) {
    if (!name) return '';
    const cleaned = String(name).replace(/\s*\(Vous\)$/i, '').trim();
    return cleaned.length > 11 ? `${cleaned.slice(0, 10)}…` : cleaned;
  }

  function drawPlayerName(p, cx, labelY, T, isLocal, isGhost = false) {
    if (engine.phase === 'menu') return;
    const label = formatPlayerLabel(p.name);
    if (!label) return;
    const fontSize = Math.max(8, Math.min(11, Math.round(T * 0.26)));
    ctx.save();
    ctx.font = `${isLocal ? 700 : 600} ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = isGhost ? 'rgba(2, 6, 23, 0.48)' : 'rgba(2, 6, 23, 0.72)';
    ctx.strokeText(label, cx, labelY);
    if (isGhost) {
      ctx.fillStyle = isLocal ? 'rgba(125, 211, 252, 0.75)' : 'rgba(186, 230, 253, 0.45)';
    } else if (isLocal) {
      ctx.fillStyle = 'rgba(125, 211, 252, 0.92)';
    } else {
      ctx.fillStyle = T < 16 ? 'rgba(241, 245, 249, 0.56)' : 'rgba(241, 245, 249, 0.72)';
    }
    ctx.fillText(label, cx, labelY);
    ctx.restore();
  }

  // Nouveau Bouclier moderne : orbe énergétique Fresnel (centre transparent !) + 2 arcs lumineux en orbite
  function drawModernShield(cx, cy, T, tSec) {
    const r = T * (0.45 + 0.015 * Math.sin(tSec * 5));
    ctx.save();

    // Dégradé Fresnel : centre 100% transparent pour garder le perso ultra net, bord lumineux cyan-aqua
    const fresnel = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, r);
    fresnel.addColorStop(0, 'rgba(56, 189, 248, 0)');
    fresnel.addColorStop(0.68, 'rgba(56, 189, 248, 0.06)');
    fresnel.addColorStop(0.92, 'rgba(56, 189, 248, 0.32)');
    fresnel.addColorStop(1, 'rgba(186, 230, 253, 0.52)');
    ctx.fillStyle = fresnel;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Contour extérieur fin et net
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.65)';
    ctx.lineWidth = Math.max(1.2, T * 0.042);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // 2 arcs d'énergie opposés qui orbitent fluidement
    const spin = tSec * 2.6;
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = Math.max(2, T * 0.068);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, spin, spin + Math.PI * 0.34);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r, spin + Math.PI, spin + Math.PI * 1.34);
    ctx.stroke();

    ctx.restore();
  }

  function drawPlayer(p, T, tSec, speedGlow = false) {
    const pal = PLAYER_PALETTES[p.colorIndex % PLAYER_PALETTES.length];
    const cx = p.x * T;
    const cy = p.y * T;
    const isLocal = p.id === engine.localPlayerId;
    const isWinner = engine.phase === 'round_over' && p.id === engine.roundWinnerId;
    const isInvuln = p.invulnTimer > 0;
    const walkBob = (p.moving ? Math.abs(Math.sin(p.animTime)) * (T * 0.075) : 0) + (isWinner ? Math.abs(Math.sin(tSec * 10)) * (T * 0.28) : 0);

    // Traînée de vitesse subtile quand le joueur est rapide (Turbos / vitesse >= 4 / curse turbo)
    const fast = p.moving && (speedGlow || (p.speedLevel || 1) >= 4 || engine.hasCurse(p, 'turbo'));
    if (fast) {
      const fDir = DIRS[p.dir] || DIRS[1];
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = pal.gem;
      ctx.beginPath();
      ctx.arc(cx - fDir.dx * T * 0.24, cy - fDir.dy * T * 0.24 - T * 0.06, T * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    if (isInvuln) {
      ctx.globalAlpha = (Math.floor(tSec * 14) % 2 === 0) ? 0.68 : 1.0;
    }

    // Anneau au sol discret pour le joueur local
    if (isLocal) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = Math.max(1.8, T * 0.058);
      ctx.beginPath();
      ctx.ellipse(cx, cy + T * 0.27, T * 0.39, T * 0.19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Aura malédiction
    if (p.curses && p.curses.length > 0) {
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.85)';
      ctx.lineWidth = p.curses.length > 1 ? 2.5 : 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy - T * 0.03, T * (0.43 + 0.04 * Math.sin(tSec * 12)), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Ombre de contact douce
    ctx.fillStyle = 'rgba(2, 6, 23, 0.38)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + T * 0.3, T * 0.27, T * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pieds
    const footSwing = p.moving ? Math.sin(p.animTime) * (T * 0.09) : 0;
    ctx.fillStyle = pal.gem;
    ctx.beginPath(); ctx.ellipse(cx - T * 0.13, cy + T * 0.24 + footSwing * 0.35, T * 0.11, T * 0.08, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + T * 0.13, cy + T * 0.24 - footSwing * 0.35, T * 0.11, T * 0.08, 0, 0, Math.PI * 2); ctx.fill();

    // Torse
    ctx.fillStyle = pal.shade;
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = Math.max(1.2, T * 0.038);
    ctx.beginPath(); ctx.ellipse(cx, cy + T * 0.06 - walkBob, T * 0.23, T * 0.18, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Tête casque avec dégradé lisse moderne
    const headY = cy - T * 0.17 - walkBob;
    const headGrad = ctx.createRadialGradient(cx - T * 0.09, headY - T * 0.1, T * 0.04, cx, headY, T * 0.32);
    headGrad.addColorStop(0, '#ffffff');
    headGrad.addColorStop(0.24, pal.body);
    headGrad.addColorStop(1, pal.shade);
    ctx.fillStyle = headGrad;
    ctx.strokeStyle = isLocal ? 'rgba(248, 250, 252, 0.92)' : '#090d16';
    ctx.lineWidth = Math.max(1.3, T * 0.045);
    ctx.beginPath(); ctx.ellipse(cx, headY, T * 0.285, T * 0.255, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Antenne gemme lumineuse
    ctx.fillStyle = pal.gem;
    ctx.beginPath(); ctx.arc(cx, headY - T * 0.275, Math.max(2, T * 0.08), 0, Math.PI * 2); ctx.fill();

    // Visière & yeux
    const face = DIRS[p.dir] || DIRS[1];
    if (p.dir !== 0) {
      const vx = cx + face.dx * T * 0.07;
      const vy = headY + T * 0.02;
      ctx.fillStyle = pal.visor;
      ctx.beginPath(); ctx.ellipse(vx, vy, T * 0.185, T * 0.12, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pal.visor === '#0f172a' ? '#f8fafc' : '#0f172a';
      const spread = T * 0.072;
      ctx.fillRect(vx - spread - 1, vy - T * 0.045, Math.max(2, T * 0.052), Math.max(3, T * 0.09));
      ctx.fillRect(vx + spread - 1, vy - T * 0.045, Math.max(2, T * 0.052), Math.max(3, T * 0.09));
    }

    // Bouclier Fresnel moderne (propre & lisible)
    if (p.shield) {
      drawModernShield(cx, cy - T * 0.04 - walkBob, T, tSec);
    }

    // Aura d'invincibilité dorée + arc de compte à rebours (conservée et raffinée)
    if (isInvuln) {
      const invY = cy - T * 0.04 - walkBob;
      const invR = T * (0.47 + 0.03 * Math.sin(tSec * 18));
      const maxInv = p.invulnTimer > (BM.HIT_INVULN_DURATION || 1.1) + 0.05 ? 2.0 : (BM.HIT_INVULN_DURATION || 1.1);
      const frac = Math.max(0, Math.min(1, p.invulnTimer / maxInv));

      ctx.save();
      ctx.globalAlpha = 1;
      const invG = ctx.createRadialGradient(cx, invY, invR * 0.55, cx, invY, invR);
      invG.addColorStop(0, 'rgba(250, 204, 21, 0)');
      invG.addColorStop(0.85, 'rgba(250, 204, 21, 0.24)');
      invG.addColorStop(1, 'rgba(255, 255, 255, 0.45)');
      ctx.fillStyle = invG;
      ctx.beginPath(); ctx.arc(cx, invY, invR, 0, Math.PI * 2); ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = Math.max(1.4, T * 0.045);
      ctx.beginPath(); ctx.arc(cx, invY, invR, 0, Math.PI * 2); ctx.stroke();

      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = Math.max(2.6, T * 0.088);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, invY, invR + T * 0.03, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
      ctx.restore();
    }

    // Chevron local discret
    if (isLocal) {
      const indY = headY - T * 0.54 + Math.sin(tSec * 6) * 1.8;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(cx, indY + T * 0.14);
      ctx.lineTo(cx - T * 0.11, indY);
      ctx.lineTo(cx + T * 0.11, indY);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();

    // Pseudo discret sous les pieds
    drawPlayerName(p, cx, cy + T * 0.38, T, isLocal, false);

    if (p.emote && p.emoteTimer > 0) {
      const ey = headY - T * 0.84;
      ctx.fillStyle = 'rgba(10, 14, 24, 0.88)';
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, ey, T * 0.32, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `${Math.max(11, Math.floor(T * 0.4))}px sans-serif`;
      ctx.fillText(p.emote, cx, ey + 1);
    }
  }

  function drawGhost(g, T, tSec) {
    const isLocal = g.id === engine.localPlayerId;
    const cx = g.x * T;
    const floatY = g.y * T + Math.sin(tSec * 4.5 + g.id) * T * 0.08;
    const cd = Math.max(0, g.revengeCooldown || 0);
    const maxCd = Math.max(0.1, g.revengeMaxCd || 2.6);
    const readyFrac = 1 - Math.min(1, cd / maxCd);

    if (isLocal) {
      const tx = Math.max(1, Math.min(engine.cols - 2, Math.floor(g.x)));
      const ty = Math.max(1, Math.min(engine.rows - 2, Math.floor(g.y)));
      const rx = (tx + 0.5) * T;
      const ry = (ty + 0.5) * T;
      const ready = cd <= 0.01;
      ctx.save();
      ctx.strokeStyle = ready ? 'rgba(56, 189, 248, 0.9)' : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(rx, ry, T * 0.42, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (ready) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.beginPath();
        ctx.arc(rx, ry, T * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = isLocal ? 0.9 : 0.44;

    if (isLocal) {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.5)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(cx, floatY, T * 0.37, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = readyFrac >= 1 ? '#38bdf8' : '#a78bfa';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, floatY, T * 0.37, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * readyFrac);
      ctx.stroke();
    }

    const r = T * 0.24;
    const ghG = ctx.createRadialGradient(cx, floatY - r * 0.3, r * 0.1, cx, floatY, r * 1.2);
    ghG.addColorStop(0, '#f0f9ff');
    ghG.addColorStop(1, '#7dd3fc');
    ctx.fillStyle = ghG;
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, floatY - r * 0.18, r, Math.PI, 0);
    ctx.lineTo(cx + r, floatY + r * 0.72);
    ctx.quadraticCurveTo(cx + r * 0.5, floatY + r * 0.45, cx, floatY + r * 0.75);
    ctx.quadraticCurveTo(cx - r * 0.5, floatY + r * 0.45, cx - r, floatY + r * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0c4a6e';
    ctx.beginPath();
    ctx.arc(cx - r * 0.35, floatY - r * 0.15, Math.max(1.5, r * 0.15), 0, Math.PI * 2);
    ctx.arc(cx + r * 0.35, floatY - r * 0.15, Math.max(1.5, r * 0.15), 0, Math.PI * 2);
    ctx.fill();

    if (isLocal) {
      let nearest = null;
      let bestD = Infinity;
      for (const pl of engine.players) {
        if (!pl.alive) continue;
        const d = Math.hypot(pl.x - g.x, pl.y - g.y);
        if (d < bestD) { bestD = d; nearest = pl; }
      }
      if (nearest && bestD > 2.2) {
        const ang = Math.atan2(nearest.y - g.y, nearest.x - g.x);
        const ax = cx + Math.cos(ang) * T * 0.6;
        const ay = floatY + Math.sin(ang) * T * 0.6;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(ang);
        ctx.fillStyle = '#00d4ff';
        ctx.beginPath();
        ctx.moveTo(T * 0.13, 0);
        ctx.lineTo(-T * 0.08, -T * 0.085);
        ctx.lineTo(-T * 0.08, T * 0.085);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();

    drawPlayerName(g, cx, floatY + r * 0.95, T, isLocal, true);
  }

  window.addEventListener('resize', resizeCanvas);
  return { canvas, resizeCanvas, renderGame, setZoomMode, isZoomMode };
})();
