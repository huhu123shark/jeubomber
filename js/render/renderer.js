'use strict';

// =========================================================================
// MOTEUR DE RENDU PRINCIPAL — PALETTES ÉPURÉES, LISIBILITÉ MAXIMALE, FANTÔME
// =========================================================================

const Renderer = (() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d', { alpha: false });
  const stageWrap = document.getElementById('stage-wrap');

  const THEMES = {
    classic: {
      bg: '#0b1120',
      floorA: '#233042', floorB: '#1e293b',
      hardTop: '#64748b', hardMid: '#475569', hardSide: '#1e293b',
      softTop: '#d6a26f', softMid: '#b57c47', softSide: '#784820'
    },
    ice: {
      bg: '#081726',
      floorA: '#1f4260', floorB: '#1b3a55',
      hardTop: '#93c5fd', hardMid: '#3b82f6', hardSide: '#1e3a8a',
      softTop: '#e0f2fe', softMid: '#93c5fd', softSide: '#3b82f6'
    },
    random: {
      bg: '#140f12',
      floorA: '#2b2629', floorB: '#242022',
      hardTop: '#78716c', hardMid: '#57534e', hardSide: '#292524',
      softTop: '#d99a5b', softMid: '#b46f38', softSide: '#713f12'
    },
    open: {
      bg: '#0a1622',
      floorA: '#1e3342', floorB: '#1a2d3a',
      hardTop: '#64748b', hardMid: '#475569', hardSide: '#0f172a',
      softTop: '#cbd5e1', softMid: '#94a3b8', softSide: '#475569'
    },
    cross: {
      bg: '#101218',
      floorA: '#2a2e39', floorB: '#242832',
      hardTop: '#a8a29e', hardMid: '#78716c', hardSide: '#292524',
      softTop: '#eab375', softMid: '#c28347', softSide: '#784a20'
    },
    blackout: {
      bg: '#04060b',
      floorA: '#1d2433', floorB: '#181e2b',
      hardTop: '#64748b', hardMid: '#475569', hardSide: '#1e293b',
      softTop: '#c99563', softMid: '#9f6c3d', softSide: '#643d1b'
    }
  };

  let zoomMode = false;
  let tileSize = 28;
  let camX = 0;
  let camY = 0;
  let introZoomStartMs = -1;
  let lastTrackedRound = -1;
  let lastTrackedPhase = '';

  // Mémoire du Brouillard de Guerre (carte 'blackout') : garde l'état vu la dernière fois (non mis à jour)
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

    // Index rapide des items au sol actuels pour mémoriser l'état vu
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
    const isMenu = engine.phase === 'menu';
    const availW = Math.max(200, isMenu ? rect.width : (rect.width - 10));
    const availH = Math.max(200, isMenu ? rect.height : (rect.height - 10));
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
    const theme = THEMES[mapKey] || THEMES.classic;
    const isIce = mapKey === 'ice' || engine.roundMutator === 'ice_surface';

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

    // Déclenche le zoom de repérage AU MOMENT où la partie démarre vraiment (après la roulette !)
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
      if (elapsed < 1.85) {
        showSpawnRing = true;
        if (elapsed <= 0.55) introZoom = 2.25;
        else {
          const p = (elapsed - 0.55) / 1.3;
          introZoom = 2.25 + (1 - 2.25) * (1 - Math.pow(1 - p, 3));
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
    // Brouillard de guerre actif tant que tu es vivant sur la carte 'blackout' (tout révélé une fois mort ou en fin de manche)
    const isFogMap = engine.phase === 'playing' && mapKey === 'blackout' && (!lp || lp.alive);

    if (engine.phase === 'menu' || engine.phase === 'intro' || engine.phase === 'countdown') {
      fogKey = '';
      fogMemory = null;
    }

    // === MODE CÉCITÉ (Malédiction Blindness) : noir complet, SEUL ton personnage est visible ! ===
    if (isBlinded) {
      ctx.fillStyle = '#030408';
      ctx.fillRect(x0 * T, y0 * T, (x1 - x0 + 2) * T, (y1 - y0 + 2) * T);
      drawPlayer(lp, T, tSec);
      ctx.restore();
      return;
    }

    // Calcul du raycast de vision + mise à jour de la mémoire des zones vues (si carte Brouillard)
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

    // Zones de Smoke (mutateur) : détermine dans quelles zones le joueur local se trouve actuellement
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

    // 1. Sol & Blocs (en Brouillard de Guerre : live si visible, mémoire figée + voile sombre si déjà visité, noir sinon)
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x * T;
        const py = y * T;
        const visNow = isFogTileVis(x, y);
        const mem = (isFogMap && fogMemory && fogMemory[y]) ? fogMemory[y][x] : null;

        if (isFogMap && !visNow && !mem) {
          ctx.fillStyle = '#04060b';
          ctx.fillRect(px, py, T, T);
          continue;
        }

        const cell = visNow ? engine.grid[y][x] : mem.cell;
        const checker = (x + y) % 2 === 0;
        if (isIce && mapKey !== 'ice') {
          ctx.fillStyle = checker ? '#1f4260' : '#1b3a55';
        } else {
          ctx.fillStyle = checker ? theme.floorA : theme.floorB;
        }
        ctx.fillRect(px, py, T, T);

        if (isIce && cell === TILE_EMPTY && (x * 7 + y * 13) % 5 === 0) {
          ctx.fillStyle = 'rgba(186, 230, 253, 0.08)';
          ctx.fillRect(px + T * 0.16, py + T * 0.16, T * 0.3, Math.max(1.5, T * 0.06));
        }

        const upCell = y > 0
          ? (isFogMap && !isFogTileVis(x, y - 1) ? (fogMemory[y - 1][x] ? fogMemory[y - 1][x].cell : TILE_EMPTY) : engine.grid[y - 1][x])
          : TILE_EMPTY;
        if (cell === TILE_EMPTY && y > 0 && upCell !== TILE_EMPTY) {
          ctx.fillStyle = 'rgba(2, 6, 23, 0.24)';
          ctx.fillRect(px, py, T, Math.max(2, T * 0.14));
        }

        if (cell === TILE_HARD) drawHardBlock(px, py, T, theme);
        else if (cell === TILE_SOFT) drawSoftBlock(px, py, T, theme);
        else if (cell === TILE_PRESSURE) drawPressureBlock(px, py, T);

        // Si zone mémorisée (non visible en direct) : afficher l'item mémorisé + voile sombre de mémoire
        if (isFogMap && !visNow && mem) {
          if (mem.item && cell === TILE_EMPTY) {
            drawItem({ id: x * 31 + y, tx: x, ty: y, type: mem.item }, T, 0);
          }
          ctx.fillStyle = 'rgba(4, 7, 15, 0.64)';
          ctx.fillRect(px, py, T, T);
        }
      }
    }

    // 1b. Blocs en cours d'effondrement lors de la fermeture de la zone
    if (engine.crumblingBlocks && engine.crumblingBlocks.length > 0) {
      for (const cb of engine.crumblingBlocks) {
        if (!cb.started) continue;
        if (isFogMap && !isFogTileVis(cb.x, cb.y)) continue;
        drawCrumblingBlock(cb, T, theme);
      }
    }

    // 2. Marques de brûlure & traînées de feu Napalm (masquées hors vision en Brouillard)
    RenderEffects.drawScorches(ctx, T, isFogMap ? isFogTileVis : null);
    RenderEffects.drawFireTrails(ctx, T, tSec, isFogMap ? isFogTileVis : null);

    // 3. Zones de danger dédupliquées (masquées hors vision & smoke)
    RenderEffects.drawBombRangeHints(ctx, T, tSec, isObscuredBySmoke);

    // 4. Flammes dédupliquées (en Brouillard : pas visibles hors de ton champ de vision, mais toujours audibles !)
    drawFlamesMerged(T, isFogMap ? isFogTileVis : null);

    // 5. Objets au sol (live uniquement dans la zone visible)
    for (const it of engine.items) {
      if (isFogMap && !isFogTileVis(it.tx, it.ty)) continue;
      drawItem(it, T, tSec);
    }

    // 6. Bombes (masquées hors vision & dans la smoke)
    for (const b of engine.bombs) {
      if (isObscuredBySmoke(b.x, b.y)) continue;
      drawBomb(b, T, tSec);
    }

    // 7. Joueurs vivants (masqués hors vision & dans la smoke, sauf toi)
    const aliveSorted = engine.players.filter((p) => p.alive).sort((a, b) => a.y - b.y);
    for (const p of aliveSorted) {
      if (p.id !== engine.localPlayerId && isObscuredBySmoke(p.x, p.y)) continue;
      drawPlayer(p, T, tSec);
    }

    // 8. Zones de Smoke rendues AU-DESSUS des bombes/joueurs
    RenderEffects.drawSmokeZones(ctx, T, tSec, insideSmokeIds);

    // 9. Largages & Bombes Fantômes (masqués hors vision en Brouillard)
    for (const ad of engine.airdrops) {
      if (isFogMap && !isFogTileVis(ad.tx, ad.ty)) continue;
      RenderEffects.drawAirdrop(ctx, ad, T, tSec);
    }
    for (const tb of engine.thrownBombs) {
      if (isFogMap && !isFogTileVis(tb.tx, tb.ty)) continue;
      RenderEffects.drawThrownBomb(ctx, tb, T);
    }

    // 10. Fantômes Vengeurs (masqués hors vision sauf toi)
    const ghosts = engine.players.filter((p) => !p.alive && p.revenge);
    for (const g of ghosts) {
      if (g.id !== engine.localPlayerId && isFogMap && !isFogPosVis(g.x, g.y)) continue;
      drawGhost(g, T, tSec);
    }

    // 11. Anneau + badge "TOI" au début de la partie
    if (showSpawnRing && lp && lp.alive) drawSpawnIndicator(lp, T, tSec);

    // 12. Blocs de mort subite (masqués hors vision en Brouillard)
    for (const fb of engine.fallingBlocks) {
      if (isFogMap && !isFogTileVis(fb.x, fb.y)) continue;
      const px = fb.x * T;
      const py = fb.y * T;
      const prog = Math.max(0, Math.min(1, fb.progress));
      ctx.fillStyle = `rgba(244, 63, 94, ${(0.18 + 0.34 * prog).toFixed(2)})`;
      ctx.fillRect(px + 1, py + 1, T - 2, T - 2);
      ctx.strokeStyle = 'rgba(251, 113, 133, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 1.5, py + 1.5, T - 3, T - 3);
      drawPressureBlock(px, py - (1 - prog) * T * 2.1, T);
    }

    RenderEffects.drawParticlesAndText(ctx, T, isFogMap ? isFogPosVis : null);
    ctx.restore();

    // Flash très doux (jamais aveuglant)
    if (engine.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.14, engine.flashAlpha).toFixed(2)})`;
      ctx.fillRect(0, 0, viewCols * T, viewRows * T);
    }
  }

  function drawSpawnIndicator(lp, T, tSec) {
    const pulse = 0.65 + 0.16 * Math.sin(tSec * 12);
    ctx.strokeStyle = 'rgba(255, 184, 0, 0.95)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(lp.x * T, lp.y * T, T * pulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 107, 43, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(lp.x * T, lp.y * T, T * (pulse + 0.25), 0, Math.PI * 2);
    ctx.stroke();

    const labelY = (lp.y - 0.95) * T;
    ctx.font = `900 ${Math.max(10, Math.floor(T * 0.36))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(12, 14, 20, 0.9)';
    ctx.strokeText('TOI', lp.x * T, labelY);
    ctx.fillStyle = '#ffb800';
    ctx.fillText('TOI', lp.x * T, labelY);
  }

  function drawHardBlock(px, py, T, theme) {
    const lip = Math.max(3, Math.floor(T * 0.18));
    ctx.fillStyle = theme.hardSide;
    ctx.fillRect(px, py, T, T);

    ctx.fillStyle = theme.hardMid;
    RenderEffects.roundRectPath(ctx, px + 1, py + 1, T - 2, T - lip, Math.max(2, T * 0.12));
    ctx.fill();

    ctx.fillStyle = theme.hardTop;
    RenderEffects.roundRectPath(ctx, px + 2, py + 2, T - 4, Math.max(3, T * 0.36), Math.max(2, T * 0.1));
    ctx.fill();
  }

  function drawSoftBlock(px, py, T, theme) {
    const pad = Math.max(1, T * 0.04);
    const w = T - pad * 2;
    const lip = Math.max(3, Math.floor(T * 0.18));
    // Base / ombre
    ctx.fillStyle = theme.softSide;
    RenderEffects.roundRectPath(ctx, px + pad, py + pad, w, w, Math.max(2, T * 0.14));
    ctx.fill();
    // Face supérieure claire (très distincte des blocs durs !)
    ctx.fillStyle = theme.softMid;
    RenderEffects.roundRectPath(ctx, px + pad, py + pad, w, w - lip * 0.85, Math.max(2, T * 0.14));
    ctx.fill();
    // Reflet haut
    ctx.fillStyle = theme.softTop;
    RenderEffects.roundRectPath(ctx, px + pad + 2, py + pad + 2, w - 4, w * 0.34, Math.max(2, T * 0.08));
    ctx.fill();
    // Motif croix discrète "destructible"
    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = Math.max(1, T * 0.045);
    ctx.beginPath();
    ctx.moveTo(px + T * 0.28, py + T * 0.24);
    ctx.lineTo(px + T * 0.72, py + T * 0.62);
    ctx.moveTo(px + T * 0.72, py + T * 0.24);
    ctx.lineTo(px + T * 0.28, py + T * 0.62);
    ctx.stroke();
  }

  function drawCrumblingBlock(cb, T, theme) {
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
    if (cb.kind === TILE_HARD) drawHardBlock(-T * 0.5, -T * 0.5, T, theme);
    else drawSoftBlock(-T * 0.5, -T * 0.5, T, theme);

    // Flash chaud de fracture au moment où le bloc cède
    if (p < 0.55) {
      ctx.fillStyle = `rgba(254, 240, 138, ${((0.55 - p) * 0.95).toFixed(2)})`;
      RenderEffects.roundRectPath(ctx, -T * 0.46, -T * 0.46, T * 0.92, T * 0.92, Math.max(2, T * 0.12));
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPressureBlock(px, py, T) {
    ctx.fillStyle = '#334155';
    ctx.fillRect(px + 1, py + 1, T - 2, T - 2);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(px + 1.5, py + 1.5, T - 3, T - 3);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(px + T * 0.25, py + T * 0.44, T * 0.5, T * 0.12);
  }

  // Fusionne les flammes superposées pour un rendu limpide (filtrées par vision en Brouillard de Guerre)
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

    for (const f of merged.values()) {
      const px = f.tx * T;
      const py = f.ty * T;
      const ratio = Math.max(0, Math.min(1, f.timer / f.maxTimer));
      const isLethal = ratio > 0.45;
      const scale = isLethal ? (0.72 + Math.sin(ratio * Math.PI) * 0.26) : (0.35 + ratio * 0.8);
      const inset = T * (1 - scale) * 0.45;
      const alpha = isLethal ? 0.94 : Math.max(0.12, ratio * 1.45);

      let outer = '#f97316';
      let mid = '#fbbf24';
      let core = '#fef9c3';
      if (f.color === 'nuke') { outer = '#65a30d'; mid = '#bef264'; core = '#f7fee7'; }
      else if (f.color === 'napalm') { outer = '#dc2626'; mid = '#ff5722'; core = '#fde047'; }
      else if (f.color === 'revenge') { outer = '#0284c7'; mid = '#38bdf8'; core = '#e0f2fe'; }

      ctx.globalAlpha = alpha;
      ctx.fillStyle = outer;
      RenderEffects.roundRectPath(ctx, px + inset, py + inset, T - inset * 2, T - inset * 2, T * 0.28);
      ctx.fill();

      const i2 = inset + T * 0.13;
      if (T - i2 * 2 > 2) {
        ctx.fillStyle = mid;
        RenderEffects.roundRectPath(ctx, px + i2, py + i2, T - i2 * 2, T - i2 * 2, T * 0.22);
        ctx.fill();
      }
      const i3 = inset + T * 0.25;
      if (T - i3 * 2 > 2) {
        ctx.fillStyle = core;
        RenderEffects.roundRectPath(ctx, px + i3, py + i3, T - i3 * 2, T - i3 * 2, T * 0.18);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawItem(it, T, tSec) {
    const def = ITEM_DEFS[it.type];
    if (!def) return;
    const cx = (it.tx + 0.5) * T;
    const cy = (it.ty + 0.5) * T + Math.sin(tSec * 4.5 + it.id) * 1.4;
    const r = T * 0.34;

    // Ombre douce
    ctx.fillStyle = 'rgba(2, 6, 23, 0.32)';
    ctx.beginPath();
    ctx.ellipse(cx, (it.ty + 0.8) * T, r * 0.82, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    // Aura discrète seulement pour les malédictions
    if (it.type === 'skull') {
      ctx.fillStyle = `rgba(192, 132, 252, ${(0.22 + 0.12 * Math.sin(tSec * 8)).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.24, 0, Math.PI * 2);
      ctx.fill();
    }

    // Badge circulaire moderne
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = def.color;
    ctx.lineWidth = Math.max(1.6, T * 0.06);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.max(9, Math.floor(T * 0.39))}px sans-serif`;
    ctx.fillText(def.short, cx, cy + 0.5);
  }

  function drawBomb(b, T, tSec) {
    const cx = b.x * T;
    const cy = b.y * T;
    const maxF = Math.max(0.1, b.maxFuse || 2.35);
    const ratio = Math.max(0, Math.min(1, b.fuse / maxF));
    const soon = !b.isRemote && b.fuse < 0.72;
    const pulse = 1 + Math.sin(tSec * (soon ? 24 : 9)) * (soon ? 0.08 : 0.035);
    const r = T * 0.31 * pulse;
    const isNuke = b.range >= Math.min(engine.cols, engine.rows) - 2;

    // Ombre
    ctx.fillStyle = 'rgba(2, 6, 23, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + T * 0.25, r * 0.9, r * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();

    // Anneau de mèche circulaire (compte à rebours limpide sans clignotement agresif)
    const ringR = r * 1.22;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = Math.max(2, T * 0.07);
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
    ctx.stroke();

    if (b.isRemote) ctx.strokeStyle = '#a3e635';
    else if (b.isNapalm) ctx.strokeStyle = '#ff4d2e';
    else if (b.isRevenge) ctx.strokeStyle = '#38bdf8';
    else if (isNuke) ctx.strokeStyle = '#facc15';
    else ctx.strokeStyle = soon ? '#f43f5e' : '#f59e0b';

    ctx.lineWidth = Math.max(2, T * 0.07);
    ctx.beginPath();
    ctx.arc(cx, cy, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (b.isRemote ? 1 : ratio));
    ctx.stroke();

    // Corps sphérique lisse
    ctx.fillStyle = b.isRevenge ? '#0c4a6e' : (b.isNapalm ? '#7f1d1d' : (isNuke ? '#eab308' : '#0f172a'));
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = b.isRevenge ? '#7dd3fc' : (b.isNapalm ? '#ff7a45' : (b.isRemote ? '#bef264' : '#334155'));
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Reflet glossy
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.beginPath();
    ctx.arc(cx - r * 0.3, cy - r * 0.3, r * 0.24, 0, Math.PI * 2);
    ctx.fill();

    // Voyant télécommandé ou étincelle mèche
    ctx.fillStyle = b.isRemote
      ? ((Math.floor(tSec * 6) % 2 === 0) ? '#bef264' : '#4d7c0f')
      : (b.isRevenge ? '#bae6fd' : '#fde047');
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.88, Math.max(2, r * 0.2), 0, Math.PI * 2);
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
    const fontSize = Math.max(8, Math.min(11, Math.round(T * 0.27)));
    ctx.save();
    ctx.font = `${isLocal ? 700 : 600} ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = isGhost ? 'rgba(2, 6, 23, 0.5)' : 'rgba(2, 6, 23, 0.72)';
    ctx.strokeText(label, cx, labelY);
    if (isGhost) {
      ctx.fillStyle = isLocal ? 'rgba(125, 211, 252, 0.75)' : 'rgba(186, 230, 253, 0.45)';
    } else if (isLocal) {
      ctx.fillStyle = 'rgba(125, 211, 252, 0.92)';
    } else {
      ctx.fillStyle = T < 16 ? 'rgba(241, 245, 249, 0.58)' : 'rgba(241, 245, 249, 0.74)';
    }
    ctx.fillText(label, cx, labelY);
    ctx.restore();
  }

  function drawPlayer(p, T, tSec) {
    const pal = PLAYER_PALETTES[p.colorIndex % PLAYER_PALETTES.length];
    const cx = p.x * T;
    const cy = p.y * T;
    const isLocal = p.id === engine.localPlayerId;
    const isWinner = engine.phase === 'round_over' && p.id === engine.roundWinnerId;
    const isInvuln = p.invulnTimer > 0;
    const walkBob = (p.moving ? Math.abs(Math.sin(p.animTime)) * (T * 0.08) : 0) + (isWinner ? Math.abs(Math.sin(tSec * 10)) * (T * 0.3) : 0);

    ctx.save();
    if (isInvuln) {
      ctx.globalAlpha = (Math.floor(tSec * 14) % 2 === 0) ? 0.62 : 1.0;
    }

    // Halo au sol pour le joueur local — impossible de se perdre même à 32 joueurs !
    if (isLocal) {
      ctx.strokeStyle = '#38bdf8';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = Math.max(2, T * 0.065);
      ctx.beginPath();
      ctx.ellipse(cx, cy + T * 0.26, T * 0.42, T * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Aura malédiction discrète (dès qu'au moins une malédiction est active)
    if (p.curses && p.curses.length > 0) {
      ctx.strokeStyle = 'rgba(192, 132, 252, 0.85)';
      ctx.lineWidth = p.curses.length > 1 ? 2.8 : 2;
      ctx.beginPath();
      ctx.arc(cx, cy - T * 0.02, T * (0.42 + 0.05 * Math.sin(tSec * 12)), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Ombre au sol
    ctx.fillStyle = 'rgba(2, 6, 23, 0.35)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + T * 0.3, T * 0.28, T * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pieds
    const footSwing = p.moving ? Math.sin(p.animTime) * (T * 0.1) : 0;
    ctx.fillStyle = pal.gem;
    ctx.beginPath(); ctx.ellipse(cx - T * 0.14, cy + T * 0.24 + footSwing * 0.35, T * 0.12, T * 0.085, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + T * 0.14, cy + T * 0.24 - footSwing * 0.35, T * 0.12, T * 0.085, 0, 0, Math.PI * 2); ctx.fill();

    // Torse
    ctx.fillStyle = pal.shade;
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = Math.max(1.2, T * 0.04);
    ctx.beginPath(); ctx.ellipse(cx, cy + T * 0.06 - walkBob, T * 0.24, T * 0.19, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Tête casque épurée
    const headY = cy - T * 0.17 - walkBob;
    ctx.fillStyle = pal.body;
    ctx.strokeStyle = isLocal ? '#f8fafc' : '#020617';
    ctx.lineWidth = Math.max(1.4, T * 0.048);
    ctx.beginPath(); ctx.ellipse(cx, headY, T * 0.29, T * 0.26, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    // Antenne gemme
    ctx.fillStyle = pal.gem;
    ctx.beginPath(); ctx.arc(cx, headY - T * 0.28, Math.max(2, T * 0.085), 0, Math.PI * 2); ctx.fill();

    // Visière & yeux
    const face = DIRS[p.dir] || DIRS[1];
    if (p.dir !== 0) {
      const vx = cx + face.dx * T * 0.07;
      const vy = headY + T * 0.02;
      ctx.fillStyle = pal.visor;
      ctx.beginPath(); ctx.ellipse(vx, vy, T * 0.19, T * 0.125, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = pal.visor === '#0f172a' ? '#f8fafc' : '#0f172a';
      const spread = T * 0.075;
      ctx.fillRect(vx - spread - 1, vy - T * 0.05, Math.max(2, T * 0.055), Math.max(3, T * 0.095));
      ctx.fillRect(vx + spread - 1, vy - T * 0.05, Math.max(2, T * 0.055), Math.max(3, T * 0.095));
    }

    // Bouclier bien visible (bulle cyan brillante + anneau énergétique + reflet)
    if (p.shield) {
      const shY = cy - T * 0.04 - walkBob;
      const shR = T * (0.45 + 0.025 * Math.sin(tSec * 6));
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.26)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(2.5, T * 0.085);
      ctx.beginPath(); ctx.arc(cx, shY, shR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      // Anneau rotatif pointillé intérieur
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.82)';
      ctx.lineWidth = Math.max(1.4, T * 0.045);
      ctx.setLineDash([Math.max(4, T * 0.16), Math.max(3, T * 0.12)]);
      ctx.save();
      ctx.translate(cx, shY);
      ctx.rotate(tSec * 2.2);
      ctx.beginPath(); ctx.arc(0, 0, shR * 0.86, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      ctx.setLineDash([]);

      // Reflet glossy haut-gauche
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = Math.max(1.8, T * 0.06);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, shY, shR * 0.76, -Math.PI * 0.82, -Math.PI * 0.42); ctx.stroke();
      ctx.restore();
    }

    // Aura d'invincibilité très lisible (halo doré-blanc + arc de durée restante)
    if (isInvuln) {
      const invY = cy - T * 0.04 - walkBob;
      const invR = T * (0.49 + 0.04 * Math.sin(tSec * 18));
      const maxInv = p.invulnTimer > (BM.HIT_INVULN_DURATION || 1.1) + 0.05 ? 2.0 : (BM.HIT_INVULN_DURATION || 1.1);
      const frac = Math.max(0, Math.min(1, p.invulnTimer / maxInv));

      ctx.save();
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(250, 204, 21, 0.24)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = Math.max(2.2, T * 0.075);
      ctx.beginPath(); ctx.arc(cx, invY, invR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      // Arc de compte à rebours doré autour du joueur
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = Math.max(3, T * 0.1);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, invY, invR + T * 0.05, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();
      ctx.restore();
    }

    // Chevron local discret et ultra net
    if (isLocal) {
      const indY = headY - T * 0.56 + Math.sin(tSec * 6) * 2;
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(cx, indY + T * 0.15);
      ctx.lineTo(cx - T * 0.12, indY);
      ctx.lineTo(cx + T * 0.12, indY);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();

    // Pseudo discret sous les pieds (sans fond opaque pour ne pas gêner la lisibilité)
    drawPlayerName(p, cx, cy + T * 0.38, T, isLocal, false);

    if (p.emote && p.emoteTimer > 0) {
      const ey = headY - T * 0.86;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, ey, T * 0.34, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `${Math.max(11, Math.floor(T * 0.42))}px sans-serif`;
      ctx.fillText(p.emote, cx, ey + 1);
    }
  }

  // Fantôme Vengeur moderne : léger, clair, avec réticule visible SEULEMENT par toi !
  function drawGhost(g, T, tSec) {
    const isLocal = g.id === engine.localPlayerId;
    const cx = g.x * T;
    const floatY = g.y * T + Math.sin(tSec * 4.5 + g.id) * T * 0.08;
    const cd = Math.max(0, g.revengeCooldown || 0);
    const maxCd = Math.max(0.1, g.revengeMaxCd || 2.6);
    const readyFrac = 1 - Math.min(1, cd / maxCd);

    // Réticule de frappe visible UNIQUEMENT pour le joueur local afin d'éviter le bazar
    if (isLocal) {
      const tx = Math.max(1, Math.min(engine.cols - 2, Math.floor(g.x)));
      const ty = Math.max(1, Math.min(engine.rows - 2, Math.floor(g.y)));
      const rx = (tx + 0.5) * T;
      const ry = (ty + 0.5) * T;
      const ready = cd <= 0.01;
      ctx.save();
      ctx.strokeStyle = ready ? 'rgba(56, 189, 248, 0.92)' : 'rgba(148, 163, 184, 0.5)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(rx, ry, T * 0.44, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (ready) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.beginPath();
        ctx.arc(rx, ry, T * 0.44, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = isLocal ? 0.88 : 0.42;

    // Anneau de recharge autour du fantôme (visible surtout par toi)
    if (isLocal) {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, floatY, T * 0.38, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = readyFrac >= 1 ? '#38bdf8' : '#a78bfa';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, floatY, T * 0.38, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * readyFrac);
      ctx.stroke();
    }

    // Silhouette spectrale douce
    const r = T * 0.25;
    ctx.fillStyle = isLocal ? '#e0f2fe' : '#bae6fd';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, floatY - r * 0.18, r, Math.PI, 0);
    ctx.lineTo(cx + r, floatY + r * 0.72);
    ctx.quadraticCurveTo(cx + r * 0.5, floatY + r * 0.45, cx, floatY + r * 0.75);
    ctx.quadraticCurveTo(cx - r * 0.5, floatY + r * 0.45, cx - r, floatY + r * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Yeux lumineux
    ctx.fillStyle = '#0c4a6e';
    ctx.beginPath();
    ctx.arc(cx - r * 0.35, floatY - r * 0.15, Math.max(1.5, r * 0.16), 0, Math.PI * 2);
    ctx.arc(cx + r * 0.35, floatY - r * 0.15, Math.max(1.5, r * 0.16), 0, Math.PI * 2);
    ctx.fill();

    // Flèche directionnelle vers la cible vivante la plus proche (pour toi uniquement)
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
        const ax = cx + Math.cos(ang) * T * 0.62;
        const ay = floatY + Math.sin(ang) * T * 0.62;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(ang);
        ctx.fillStyle = '#00d4ff';
        ctx.beginPath();
        ctx.moveTo(T * 0.14, 0);
        ctx.lineTo(-T * 0.08, -T * 0.09);
        ctx.lineTo(-T * 0.08, T * 0.09);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();

    // Pseudo très discret sous le fantôme
    drawPlayerName(g, cx, floatY + r * 0.95, T, isLocal, true);
  }

  window.addEventListener('resize', resizeCanvas);
  return { canvas, resizeCanvas, renderGame, setZoomMode, isZoomMode };
})();
