'use strict';

// =========================================================================
// MOTEUR DE RENDU HAUTE PERFORMANCE (CACHE TERRAIN OFFSCREEN + MOBILE 60FPS)
// =========================================================================

const Renderer = (() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true }) || canvas.getContext('2d', { alpha: false });
  const stageWrap = document.getElementById('stage-wrap');

  // Cache offscreen du terrain (sol + blocs + ombres portées) : 1 seul drawImage par frame au lieu de 2500 appels !
  const terrainCanvas = document.createElement('canvas');
  const tctx = terrainCanvas.getContext('2d', { alpha: false });
  let terrainKey = '';
  let terrainSnap = null; // Uint8Array copie du dernier état dessiné sur terrainCanvas

  // Cache offscreen de la vignette périphérique
  const vigCanvas = document.createElement('canvas');
  const vctx = vigCanvas.getContext('2d');
  let vigKey = '';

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
    const keepIce = mapKey === 'ice';
    return { ...base, ...ov, ambient: ov.ambient || (keepIce ? 'ice' : base.ambient) };
  }

  let zoomMode = false;
  let userZoomOverride = false;
  let tileSize = 28;
  let currentDpr = 1;
  let camX = 0;
  let camY = 0;
  let introZoomStartMs = -1;
  let lastTrackedRound = -1;
  let lastTrackedPhase = '';
  let lastMenuFrameMs = 0;

  let fogMemory = null;
  let fogKey = '';
  const FOG_VISION_RADIUS = 5.4;

  function isMobileDevice() {
    return document.body.classList.contains('touch-active') ||
      window.matchMedia('(pointer: coarse)').matches ||
      window.innerWidth <= 820;
  }

  function isLandscapePhone() {
    return document.body.classList.contains('touch-active') &&
      window.innerWidth > window.innerHeight &&
      window.innerHeight <= 540;
  }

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
    const steps = Math.max(2, Math.ceil(dist / 0.25));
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
    for (const it of engine.items) itemMap.set(it.ty * engine.cols + it.tx, it.type);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (hasLineOfSight(ox, oy, x, y)) {
          vis[y][x] = 1;
          fogMemory[y][x] = {
            cell: engine.grid[y][x],
            item: itemMap.get(y * engine.cols + x) || null
          };
        }
      }
    }
    return vis;
  }

  function syncZoomButton() {
    const btn = document.getElementById('btn-zoom');
    if (!btn) return;
    btn.textContent = zoomMode ? '🎯' : '🔍';
    btn.title = zoomMode ? 'Vue : Caméra suivie' : 'Vue : Arène complète';
    btn.classList.toggle('active', zoomMode);
  }

  function setZoomMode(enabled, manual = true) {
    zoomMode = !!enabled;
    if (manual) userZoomOverride = true;
    syncZoomButton();
    resizeCanvas();
  }
  function isZoomMode() { return zoomMode; }

  function getViewDims(availW, availH, isMenu = false) {
    if (isMenu || !zoomMode) return { viewCols: engine.cols, viewRows: engine.rows };
    const landscape = availW > availH;
    if (isMobileDevice()) {
      // Fenêtre caméra confortable sur téléphone : cases larges & lisibles (26–38 px)
      const targetCols = landscape ? 17 : 13;
      const targetRows = landscape ? 11 : 13;
      return {
        viewCols: Math.min(engine.cols, targetCols),
        viewRows: Math.min(engine.rows, targetRows)
      };
    }
    return { viewCols: Math.min(engine.cols, 19), viewRows: Math.min(engine.rows, 15) };
  }

  function resizeCanvas() {
    const rect = stageWrap.getBoundingClientRect();
    const isMenu = engine.phase === 'menu' || document.body.classList.contains('in-menu');
    const isTouch = document.body.classList.contains('touch-active');
    const landPhone = isLandscapePhone();

    const padX = isMenu ? 0 : (isTouch ? (landPhone ? 6 : 8) : 20);
    const padY = isMenu ? 0 : (isTouch ? (landPhone ? 6 : 10) : 66);
    const availW = Math.max(180, rect.width - padX);
    const availH = Math.max(160, rect.height - padY);

    // Auto-caméra intelligente sur téléphone : si la carte complète rend les cases trop petites (< 22px), on active la caméra suivie !
    if (!isMenu && !userZoomOverride && isMobileDevice()) {
      const fullTile = Math.floor(Math.min(availW / engine.cols, availH / engine.rows));
      const shouldZoom = fullTile < 22;
      if (shouldZoom !== zoomMode) {
        zoomMode = shouldZoom;
        syncZoomButton();
      }
    }

    // DPR plafonné à 1.5 sur mobile (coupe 44% du fill-rate GPU tout en restant ultra-net sur OLED)
    const rawDpr = window.devicePixelRatio || 1;
    currentDpr = Math.min(rawDpr, isMobileDevice() ? 1.5 : 2);

    const { viewCols, viewRows } = getViewDims(availW, availH, isMenu);
    tileSize = Math.max(10, Math.floor(Math.min(availW / viewCols, availH / viewRows)));
    const cssW = tileSize * viewCols;
    const cssH = tileSize * viewRows;

    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.width = Math.floor(cssW * currentDpr);
    canvas.height = Math.floor(cssH * currentDpr);
    ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);

    // Invalide les caches offscreen sur redimensionnement
    terrainKey = '';
    vigKey = '';
  }

  // ----- CACHE TERRAIN OFFSCREEN (DESSINÉ UNE FOIS + MIS À JOUR PAR CASE MODIFIÉE) -----
  function drawStaticTile(targetCtx, x, y, T, theme, isIce, isVolcano) {
    const px = x * T;
    const py = y * T;
    const cell = engine.grid[y][x];
    const checker = (x + y) % 2 === 0;
    targetCtx.fillStyle = checker ? theme.floorA : theme.floorB;
    targetCtx.fillRect(px, py, T, T);

    if (cell === TILE_EMPTY) {
      targetCtx.strokeStyle = theme.floorLine;
      targetCtx.lineWidth = 1;
      targetCtx.strokeRect(px + 0.5, py + 0.5, T - 1, T - 1);

      if (isIce) {
        const hash = (x * 19 + y * 37) % 11;
        if (hash === 0 || hash === 4) {
          targetCtx.strokeStyle = 'rgba(224, 242, 254, 0.16)';
          targetCtx.lineWidth = Math.max(1.2, T * 0.055);
          targetCtx.lineCap = 'round';
          targetCtx.beginPath();
          targetCtx.moveTo(px + T * 0.18, py + T * 0.72);
          targetCtx.lineTo(px + T * 0.68, py + T * 0.22);
          targetCtx.stroke();
        }
      }

      if (y > 0 && engine.grid[y - 1][x] !== TILE_EMPTY) {
        targetCtx.fillStyle = 'rgba(2, 6, 23, 0.22)';
        targetCtx.fillRect(px, py, T, Math.max(2, T * 0.14));
        targetCtx.fillStyle = 'rgba(2, 6, 23, 0.10)';
        targetCtx.fillRect(px, py + Math.max(2, T * 0.14), T, Math.max(1.5, T * 0.10));
      }
    } else if (cell === TILE_HARD) {
      drawHardBlock(targetCtx, px, py, T, theme, isIce, isVolcano);
    } else if (cell === TILE_SOFT) {
      drawSoftBlock(targetCtx, px, py, T, theme, isIce);
    } else if (cell === TILE_PRESSURE) {
      drawPressureBlock(targetCtx, px, py, T);
    }
  }

  function syncTerrainCache(T, mapKey, mutKey, theme, isIce) {
    const isVolcano = mapKey === 'random';
    const key = `${engine.cols}x${engine.rows}:${T}:${currentDpr}:${mapKey}:${mutKey}`;
    const total = engine.cols * engine.rows;

    if (terrainKey !== key || !terrainSnap || terrainSnap.length !== total) {
      terrainKey = key;
      const cssW = engine.cols * T;
      const cssH = engine.rows * T;
      terrainCanvas.width = Math.max(1, Math.floor(cssW * currentDpr));
      terrainCanvas.height = Math.max(1, Math.floor(cssH * currentDpr));
      tctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
      terrainSnap = new Uint8Array(total);

      for (let y = 0; y < engine.rows; y++) {
        const off = y * engine.cols;
        for (let x = 0; x < engine.cols; x++) {
          terrainSnap[off + x] = engine.grid[y][x];
          drawStaticTile(tctx, x, y, T, theme, isIce, isVolcano);
        }
      }
      return;
    }

    // Mise à jour incrémentale : ne redessine QUE les cases qui viennent de changer (+ la case dessous pour l'ombre !)
    for (let y = 0; y < engine.rows; y++) {
      const off = y * engine.cols;
      for (let x = 0; x < engine.cols; x++) {
        const v = engine.grid[y][x];
        if (terrainSnap[off + x] !== v) {
          terrainSnap[off + x] = v;
          drawStaticTile(tctx, x, y, T, theme, isIce, isVolcano);
          if (y + 1 < engine.rows && engine.grid[y + 1][x] === TILE_EMPTY) {
            drawStaticTile(tctx, x, y + 1, T, theme, isIce, isVolcano);
          }
        }
      }
    }
  }

  function ensureVignetteCache(w, h, isIce) {
    const key = `${w}x${h}:${isIce ? 1 : 0}`;
    if (vigKey === key) return;
    vigKey = key;
    vigCanvas.width = Math.max(1, w);
    vigCanvas.height = Math.max(1, h);
    vctx.clearRect(0, 0, w, h);
    const vig = vctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.38, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, isIce ? 'rgba(4, 20, 38, 0.28)' : 'rgba(2, 6, 18, 0.30)');
    vctx.fillStyle = vig;
    vctx.fillRect(0, 0, w, h);
  }

  function renderGame(nowMs) {
    // Dans le menu, limite le rendu d'arrière-plan à ~18 FPS pour préserver batterie & fluidité des menus sur téléphone
    if (engine.phase === 'menu') {
      if (nowMs - lastMenuFrameMs < 55) return;
      lastMenuFrameMs = nowMs;
    }

    const T = tileSize;
    const tSec = nowMs * 0.001;
    const viewW = canvas.width / currentDpr;
    const viewH = canvas.height / currentDpr;
    const viewCols = Math.max(1, Math.round(viewW / T));
    const viewRows = Math.max(1, Math.round(viewH / T));
    const mapKey = engine.effectiveMap || (engine.config.mapType !== 'random_pick' ? engine.config.mapType : 'classic');
    const mutKey = engine.roundMutator || 'none';
    const theme = resolveTheme(mapKey, mutKey);
    const isIce = mapKey === 'ice' || mutKey === 'ice_surface';

    const lp = engine.players.find((p) => p.id === engine.localPlayerId);

    if (zoomMode && engine.phase !== 'menu') {
      const target = (lp && (lp.alive || lp.revenge)) ? lp : (engine.players.find((p) => p.alive) || null);
      const desiredX = Math.max(0, Math.min(engine.cols - viewCols, (target ? target.x : engine.cols / 2) - viewCols / 2));
      const desiredY = Math.max(0, Math.min(engine.rows - viewRows, (target ? target.y : engine.rows / 2) - viewRows / 2));
      camX += (desiredX - camX) * 0.20;
      camY += (desiredY - camY) * 0.20;
    } else {
      camX = 0; camY = 0;
    }

    ctx.save();
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, viewW, viewH);

    // Zoom de repérage au démarrage (uniquement si pas déjà en caméra suivie mobile)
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
      if (elapsed < 1.55) {
        showSpawnRing = true;
        if (!zoomMode) {
          if (elapsed <= 0.42) introZoom = 2.05;
          else {
            const p = (elapsed - 0.42) / 1.13;
            introZoom = 2.05 + (1 - 2.05) * (1 - Math.pow(1 - p, 3));
          }
        }
      } else {
        introZoomStartMs = -1;
      }
    }

    if (introZoom > 1.001 && lp) {
      let tx = viewW / 2 - (lp.x - camX) * T * introZoom;
      let ty = viewH / 2 - (lp.y - camY) * T * introZoom;
      tx = Math.min(0, Math.max(viewW - viewW * introZoom, tx));
      ty = Math.min(0, Math.max(viewH - viewH * introZoom, ty));
      ctx.translate(tx, ty);
      ctx.scale(introZoom, introZoom);
    }

    if (engine.shakeTimer > 0) {
      ctx.translate((Math.random() * 2 - 1) * engine.shakeAmp, (Math.random() * 2 - 1) * engine.shakeAmp);
    }
    ctx.translate(-camX * T, -camY * T);

    const x0 = Math.max(0, Math.floor(camX) - 1);
    const y0 = Math.max(0, Math.floor(camY) - 1);
    const x1 = Math.min(engine.cols - 1, Math.ceil(camX + viewCols) + 1);
    const y1 = Math.min(engine.rows - 1, Math.ceil(camY + viewRows) + 1);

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

    // 1. Sol & Blocs : 1 seul blit offscreen ultra-rapide (ou rendu fog en Brouillard de Guerre)
    if (!isFogMap) {
      syncTerrainCache(T, mapKey, mutKey, theme, isIce);
      ctx.drawImage(terrainCanvas, 0, 0, engine.cols * T, engine.rows * T);
      drawArenaAmbiance(T, tSec, theme, isIce);
    } else {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const px = x * T;
          const py = y * T;
          const visNow = isFogTileVis(x, y);
          const mem = (fogMemory && fogMemory[y]) ? fogMemory[y][x] : null;
          if (!visNow && !mem) {
            ctx.fillStyle = '#04060c';
            ctx.fillRect(px, py, T, T);
            continue;
          }
          const cell = visNow ? engine.grid[y][x] : mem.cell;
          ctx.fillStyle = ((x + y) % 2 === 0) ? theme.floorA : theme.floorB;
          ctx.fillRect(px, py, T, T);
          if (cell === TILE_HARD) drawHardBlock(ctx, px, py, T, theme, false, false);
          else if (cell === TILE_SOFT) drawSoftBlock(ctx, px, py, T, theme, false);
          else if (cell === TILE_PRESSURE) drawPressureBlock(ctx, px, py, T);
          if (!visNow && mem) {
            if (mem.item && cell === TILE_EMPTY) drawItem({ id: x * 31 + y, tx: x, ty: y, type: mem.item }, T, 0);
            ctx.fillStyle = 'rgba(4, 7, 15, 0.66)';
            ctx.fillRect(px, py, T, T);
          }
        }
      }
    }

    // 1b. Blocs en cours d'effondrement
    if (engine.crumblingBlocks && engine.crumblingBlocks.length > 0) {
      for (const cb of engine.crumblingBlocks) {
        if (!cb.started) continue;
        if (isFogMap && !isFogTileVis(cb.x, cb.y)) continue;
        drawCrumblingBlock(cb, T, theme, isIce);
      }
    }

    // 2. Marques de brûlure & Napalm
    RenderEffects.drawScorches(ctx, T, isFogMap ? isFogTileVis : null);
    RenderEffects.drawFireTrails(ctx, T, tSec, isFogMap ? isFogTileVis : null);

    // 3. Zones de danger dédupliquées
    RenderEffects.drawBombRangeHints(ctx, T, tSec, isObscuredBySmoke);

    // 4. Flammes fusionnées en faisceaux continus
    drawFlamesMerged(T, isFogMap ? isFogTileVis : null);

    // 5. Objets au sol
    for (const it of engine.items) {
      if (it.tx < x0 || it.tx > x1 || it.ty < y0 || it.ty > y1) continue;
      if (isFogMap && !isFogTileVis(it.tx, it.ty)) continue;
      drawItem(it, T, tSec);
    }

    // 6. Bombes
    for (const b of engine.bombs) {
      if (b.tx < x0 || b.tx > x1 || b.ty < y0 || b.ty > y1) continue;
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
      drawPressureBlock(ctx, px, py - (1 - prog) * T * 2.0, T);
    }

    RenderEffects.drawParticlesAndText(ctx, T, isFogMap ? isFogPosVis : null);
    ctx.restore();

    // Vignette offscreen en cache (0 allocation par frame !)
    ensureVignetteCache(Math.round(viewW), Math.round(viewH), isIce);
    ctx.drawImage(vigCanvas, 0, 0, viewW, viewH);

    if (engine.hurryTriggered && engine.phase === 'playing') {
      const a = 0.14 + 0.10 * Math.sin(tSec * 7);
      ctx.strokeStyle = `rgba(244, 63, 94, ${a.toFixed(2)})`;
      ctx.lineWidth = 5;
      ctx.strokeRect(2.5, 2.5, viewW - 5, viewH - 5);
    }

    if (engine.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.12, engine.flashAlpha).toFixed(2)})`;
      ctx.fillRect(0, 0, viewW, viewH);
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
      // Halo glacé frais sur le pourtour + quelques éclats animés légers
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.24)';
      ctx.lineWidth = Math.max(2, T * 0.09);
      ctx.strokeRect(innerX + 1, innerY + 1, innerW - 2, innerH - 2);
      for (let i = 0; i < 8; i++) {
        const sx = innerX + ((i * 97.3) % innerW);
        const sy = innerY + ((i * 63.1) % innerH);
        const glint = 0.14 + 0.22 * Math.abs(Math.sin(tSec * 2.4 + i * 1.3));
        ctx.fillStyle = `rgba(224, 242, 254, ${glint.toFixed(2)})`;
        const sr = Math.max(1.8, T * 0.11);
        ctx.beginPath();
        ctx.moveTo(sx, sy - sr);
        ctx.lineTo(sx + sr * 0.6, sy);
        ctx.lineTo(sx, sy + sr);
        ctx.lineTo(sx - sr * 0.6, sy);
        ctx.closePath();
        ctx.fill();
      }
    } else if (theme.ambient === 'stadium') {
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
      for (let i = 0; i < 10; i++) {
        const px = innerX + ((i * 73.1 + tSec * (8 + (i % 3) * 4)) % innerW);
        const py = innerY + innerH - ((i * 51.7 + tSec * (11 + (i % 4) * 3)) % innerH);
        const a = 0.2 + 0.18 * Math.sin(tSec * 4 + i);
        ctx.fillStyle = `rgba(251, 146, 60, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.2, T * 0.045), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (theme.ambient === 'gold') {
      for (let i = 0; i < 10; i++) {
        const px = innerX + ((i * 89.3 + Math.sin(tSec + i) * T * 0.4) % innerW);
        const py = innerY + ((i * 61.7 + tSec * 7) % innerH);
        const a = 0.16 + 0.2 * Math.abs(Math.sin(tSec * 3 + i * 1.4));
        ctx.fillStyle = `rgba(253, 224, 71, ${a.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.3, T * 0.05), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (theme.ambient === 'speed') {
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.20)';
      ctx.lineWidth = Math.max(2, T * 0.08);
      ctx.strokeRect(innerX + 1, innerY + 1, innerW - 2, innerH - 2);
    } else if (theme.ambient === 'danger') {
      const a = 0.14 + 0.12 * Math.sin(tSec * 6);
      ctx.strokeStyle = `rgba(244, 63, 94, ${a.toFixed(2)})`;
      ctx.lineWidth = Math.max(2, T * 0.09);
      ctx.strokeRect(innerX + 1, innerY + 1, innerW - 2, innerH - 2);
    }
    ctx.restore();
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

  function drawHardBlock(c, px, py, T, theme, isIce = false, isVolcano = false) {
    const lip = Math.max(3, Math.floor(T * 0.18));
    const r = Math.max(2, T * 0.15);

    c.fillStyle = theme.hardSide;
    RenderEffects.roundRectPath(c, px + 0.5, py + 0.5, T - 1, T - 1, r);
    c.fill();

    c.fillStyle = theme.hardMid;
    RenderEffects.roundRectPath(c, px + 1, py + 1, T - 2, T - lip, r);
    c.fill();

    c.fillStyle = theme.hardTop;
    RenderEffects.roundRectPath(c, px + 2, py + 2, T - 4, Math.max(3, T * 0.36), Math.max(2, r * 0.7));
    c.fill();

    c.fillStyle = theme.hardRim;
    c.fillRect(px + Math.max(3, T * 0.14), py + 2, T - Math.max(6, T * 0.28), Math.max(1, T * 0.05));

    if (isIce) {
      c.fillStyle = 'rgba(224, 242, 254, 0.28)';
      c.beginPath();
      c.moveTo(px + T * 0.2, py + T * 0.2);
      c.lineTo(px + T * 0.52, py + T * 0.2);
      c.lineTo(px + T * 0.2, py + T * 0.52);
      c.closePath();
      c.fill();
    } else if (isVolcano) {
      c.fillStyle = 'rgba(251, 146, 60, 0.32)';
      c.fillRect(px + T * 0.28, py + T * 0.44, T * 0.44, Math.max(1.2, T * 0.06));
    }
  }

  function drawSoftBlock(c, px, py, T, theme, isIce = false) {
    const pad = Math.max(1.2, T * 0.055);
    const w = T - pad * 2;
    const lip = Math.max(2.5, Math.floor(T * 0.16));
    const r = Math.max(2.5, T * 0.18);

    c.fillStyle = theme.softSide;
    RenderEffects.roundRectPath(c, px + pad, py + pad, w, w, r);
    c.fill();

    c.fillStyle = theme.softMid;
    RenderEffects.roundRectPath(c, px + pad, py + pad, w, w - lip * 0.85, r);
    c.fill();

    c.fillStyle = theme.softTop;
    RenderEffects.roundRectPath(c, px + pad + 1.5, py + pad + 1.5, w - 3, w * 0.34, Math.max(2, r * 0.65));
    c.fill();

    if (isIce) {
      c.strokeStyle = 'rgba(255, 255, 255, 0.58)';
      c.lineWidth = Math.max(1.4, T * 0.065);
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(px + T * 0.26, py + T * 0.58);
      c.lineTo(px + T * 0.60, py + T * 0.24);
      c.stroke();
    } else {
      c.strokeStyle = theme.softSlat;
      c.lineWidth = Math.max(1, T * 0.05);
      const inset = pad + T * 0.14;
      const iw = T - inset * 2;
      const ih = Math.max(2, w - lip * 0.85 - T * 0.28);
      if (iw > 3 && ih > 3) {
        RenderEffects.roundRectPath(c, px + inset, py + pad + T * 0.14, iw, ih, Math.max(1.5, T * 0.08));
        c.stroke();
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
    if (cb.kind === TILE_HARD) drawHardBlock(ctx, -T * 0.5, -T * 0.5, T, theme, isIce, false);
    else drawSoftBlock(ctx, -T * 0.5, -T * 0.5, T, theme, isIce);

    if (p < 0.55) {
      ctx.fillStyle = `rgba(254, 240, 138, ${((0.55 - p) * 0.95).toFixed(2)})`;
      RenderEffects.roundRectPath(ctx, -T * 0.46, -T * 0.46, T * 0.92, T * 0.92, Math.max(2, T * 0.15));
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPressureBlock(c, px, py, T) {
    const r = Math.max(2, T * 0.14);
    c.fillStyle = '#0f172a';
    RenderEffects.roundRectPath(c, px + 0.5, py + 0.5, T - 1, T - 1, r);
    c.fill();
    c.fillStyle = '#263244';
    RenderEffects.roundRectPath(c, px + 1.5, py + 1.5, T - 3, T - Math.max(3, T * 0.18), r);
    c.fill();
    c.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = '#f59e0b';
    RenderEffects.roundRectPath(c, px + T * 0.24, py + T * 0.4, T * 0.52, Math.max(2, T * 0.12), T * 0.06);
    c.fill();
  }

  function drawFlamesMerged(T, isVisTileFn = null) {
    if (engine.flames.length === 0) return;
    const prio = { orange: 1, napalm: 2, revenge: 3, nuke: 4 };
    const cols = engine.cols;
    const merged = new Map();
    for (const f of engine.flames) {
      if (isVisTileFn && !isVisTileFn(f.tx, f.ty)) continue;
      const key = f.ty * cols + f.tx;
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

    for (const f of merged.values()) {
      const px = f.tx * T;
      const py = f.ty * T;
      const ratio = Math.max(0, Math.min(1, f.timer / f.maxTimer));
      const isLethal = ratio > 0.45;
      const scale = isLethal ? (0.78 + Math.sin(ratio * Math.PI) * 0.22) : (0.36 + ratio * 0.8);
      const alpha = isLethal ? 0.94 : Math.max(0.12, ratio * 1.4);
      const pal = paletteFor(f.color);

      const baseK = f.ty * cols + f.tx;
      const hasL = merged.has(baseK - 1);
      const hasR = merged.has(baseK + 1);
      const hasU = merged.has(baseK - cols);
      const hasD = merged.has(baseK + cols);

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
    const cy = (it.ty + 0.5) * T + Math.sin(tSec * 4.2 + it.id) * 1.5;
    const r = T * 0.33;

    // Halo doux sans allocation de gradient
    ctx.fillStyle = `${def.color}28`;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.36, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(2, 6, 23, 0.34)';
    ctx.beginPath();
    ctx.ellipse(cx, (it.ty + 0.82) * T, r * 0.72, r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(10, 15, 28, 0.92)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = def.color;
    ctx.lineWidth = Math.max(1.6, T * 0.062);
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

    ctx.fillStyle = 'rgba(2, 6, 23, 0.40)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + T * 0.26, r * 0.92, r * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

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

    // Corps sphérique léger (0 gradient allocation par bombe)
    ctx.fillStyle = b.isRevenge ? '#0c4a6e' : (b.isNapalm ? '#7f1d1d' : (isNuke ? '#ca8a04' : '#111827'));
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = b.isRevenge ? '#0284c7' : (b.isNapalm ? '#dc2626' : (isNuke ? '#facc15' : '#263247'));
    ctx.beginPath();
    ctx.arc(cx - r * 0.14, cy - r * 0.14, r * 0.72, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = b.isRevenge ? '#7dd3fc' : (b.isNapalm ? '#fb923c' : (b.isRemote ? '#bef264' : 'rgba(148,163,184,0.35)'));
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.32, cy - r * 0.32, r * 0.24, r * 0.14, -0.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = b.isRemote
      ? ((Math.floor(tSec * 6) % 2 === 0) ? '#bef264' : '#4d7c0f')
      : (b.isRevenge ? '#e0f2fe' : '#fef08a');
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

  // Bouclier moderne épuré : bordure Fresnel lumineuse (centre 100% net) + 2 arcs en orbite
  function drawModernShield(cx, cy, T, tSec) {
    const r = T * (0.45 + 0.015 * Math.sin(tSec * 5));
    ctx.save();

    // Halo rim sans gradient (double anneau fin concentrique -> 0 allocation, rendu net)
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = Math.max(4, T * 0.14);
    ctx.beginPath();
    ctx.arc(cx, cy, r - T * 0.05, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.72)';
    ctx.lineWidth = Math.max(1.2, T * 0.042);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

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

    if (isLocal) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.lineWidth = Math.max(1.8, T * 0.058);
      ctx.beginPath();
      ctx.ellipse(cx, cy + T * 0.27, T * 0.39, T * 0.19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (p.curses && p.curses.length > 0) {
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.85)';
      ctx.lineWidth = p.curses.length > 1 ? 2.5 : 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy - T * 0.03, T * (0.43 + 0.04 * Math.sin(tSec * 12)), 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(2, 6, 23, 0.38)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + T * 0.3, T * 0.27, T * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();

    const footSwing = p.moving ? Math.sin(p.animTime) * (T * 0.09) : 0;
    ctx.fillStyle = pal.gem;
    ctx.beginPath(); ctx.ellipse(cx - T * 0.13, cy + T * 0.24 + footSwing * 0.35, T * 0.11, T * 0.08, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + T * 0.13, cy + T * 0.24 - footSwing * 0.35, T * 0.11, T * 0.08, 0, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = pal.shade;
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = Math.max(1.2, T * 0.038);
    ctx.beginPath(); ctx.ellipse(cx, cy + T * 0.06 - walkBob, T * 0.23, T * 0.18, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Casque moderne avec reflet spéculaire (sans allocation de gradient par frame)
    const headY = cy - T * 0.17 - walkBob;
    ctx.fillStyle = pal.body;
    ctx.strokeStyle = isLocal ? 'rgba(248, 250, 252, 0.92)' : '#090d16';
    ctx.lineWidth = Math.max(1.3, T * 0.045);
    ctx.beginPath(); ctx.ellipse(cx, headY, T * 0.285, T * 0.255, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.beginPath();
    ctx.ellipse(cx - T * 0.09, headY - T * 0.11, T * 0.11, T * 0.06, -0.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pal.gem;
    ctx.beginPath(); ctx.arc(cx, headY - T * 0.275, Math.max(2, T * 0.08), 0, Math.PI * 2); ctx.fill();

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

    if (p.shield) {
      drawModernShield(cx, cy - T * 0.04 - walkBob, T, tSec);
    }

    if (isInvuln) {
      const invY = cy - T * 0.04 - walkBob;
      const invR = T * (0.47 + 0.03 * Math.sin(tSec * 18));
      const maxInv = p.invulnTimer > (BM.HIT_INVULN_DURATION || 1.1) + 0.05 ? 2.0 : (BM.HIT_INVULN_DURATION || 1.1);
      const frac = Math.max(0, Math.min(1, p.invulnTimer / maxInv));

      ctx.save();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.24)';
      ctx.lineWidth = Math.max(4, T * 0.14);
      ctx.beginPath(); ctx.arc(cx, invY, invR - T * 0.05, 0, Math.PI * 2); ctx.stroke();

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
    ctx.fillStyle = isLocal ? '#e0f2fe' : '#bae6fd';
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
  window.addEventListener('orientationchange', () => setTimeout(resizeCanvas, 120));
  return { canvas, resizeCanvas, renderGame, setZoomMode, isZoomMode };
})();
