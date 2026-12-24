'use strict';

// =========================================================================
// MOTEUR DE RENDU CANVAS (EFFETS VISUELS, GLACE, VENGEANCE, LARGAGES, EMOTES)
// =========================================================================

const Renderer = (() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d', { alpha: false });
  const stageWrap = document.getElementById('stage-wrap');

  let zoomMode = false;
  let tileSize = 28;
  let camX = 0;
  let camY = 0;
  let introZoomStartMs = -1;
  let lastTrackedRound = -1;
  let lastTrackedPhase = '';

  function setZoomMode(enabled) {
    zoomMode = !!enabled;
    resizeCanvas();
  }

  function isZoomMode() {
    return zoomMode;
  }

  function getViewDims() {
    if (zoomMode) {
      return {
        viewCols: Math.min(engine.cols, 15),
        viewRows: Math.min(engine.rows, 13)
      };
    }
    return { viewCols: engine.cols, viewRows: engine.rows };
  }

  function resizeCanvas() {
    const rect = stageWrap.getBoundingClientRect();
    const availW = Math.max(200, rect.width - 12);
    const availH = Math.max(200, rect.height - 12);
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
    const isIce = engine.config.mapType === 'ice';

    if (zoomMode) {
      const lp = engine.players.find((p) => p.id === engine.localPlayerId);
      const target = (lp && (lp.alive || lp.revenge)) ? lp : (engine.players.find((p) => p.alive) || null);
      const fx = target ? target.x : engine.cols / 2;
      const fy = target ? target.y : engine.rows / 2;
      const desiredX = Math.max(0, Math.min(engine.cols - viewCols, fx - viewCols / 2));
      const desiredY = Math.max(0, Math.min(engine.rows - viewRows, fy - viewRows / 2));
      camX += (desiredX - camX) * 0.16;
      camY += (desiredY - camY) * 0.16;
    } else {
      camX = 0;
      camY = 0;
    }

    ctx.save();
    ctx.fillStyle = '#0d1320';
    ctx.fillRect(0, 0, viewCols * T, viewRows * T);

    // Zoom d'intro sur le joueur local au début de chaque manche
    const enteredIntro = (
      (engine.phase === 'intro' || engine.phase === 'countdown') &&
      (lastTrackedPhase !== engine.phase || lastTrackedRound !== engine.roundNumber)
    );
    if (enteredIntro) {
      introZoomStartMs = nowMs;
    }
    lastTrackedPhase = engine.phase;
    lastTrackedRound = engine.roundNumber;

    let introZoom = 1;
    let showSpawnRing = false;
    if (introZoomStartMs >= 0 && engine.phase !== 'menu') {
      const elapsed = (nowMs - introZoomStartMs) * 0.001;
      const holdSec = 0.65;
      const zoomOutSec = 1.05;
      const totalSec = holdSec + zoomOutSec;
      const maxZoom = 2.15;

      if (elapsed < totalSec) {
        showSpawnRing = true;
        if (elapsed <= holdSec) {
          introZoom = maxZoom;
        } else {
          const p = (elapsed - holdSec) / zoomOutSec;
          const easeOut = 1 - Math.pow(1 - p, 3);
          introZoom = maxZoom + (1 - maxZoom) * easeOut;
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
        const focusX = (lp.x - camX) * T;
        const focusY = (lp.y - camY) * T;
        let tx = viewW / 2 - focusX * introZoom;
        let ty = viewH / 2 - focusY * introZoom;
        tx = Math.min(0, Math.max(viewW - viewW * introZoom, tx));
        ty = Math.min(0, Math.max(viewH - viewH * introZoom, ty));
        ctx.translate(tx, ty);
        ctx.scale(introZoom, introZoom);
      }
    }

    if (engine.shakeTimer > 0) {
      const sx = (Math.random() * 2 - 1) * engine.shakeAmp;
      const sy = (Math.random() * 2 - 1) * engine.shakeAmp;
      ctx.translate(sx, sy);
    }
    ctx.translate(-camX * T, -camY * T);

    const x0 = Math.max(0, Math.floor(camX) - 1);
    const y0 = Math.max(0, Math.floor(camY) - 1);
    const x1 = Math.min(engine.cols - 1, Math.ceil(camX + viewCols) + 1);
    const y1 = Math.min(engine.rows - 1, Math.ceil(camY + viewRows) + 1);

    // Sol + Blocs
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x * T;
        const py = y * T;
        const cell = engine.grid[y][x];
        const checker = (x + y) % 2 === 0;

        if (isIce) {
          ctx.fillStyle = checker ? '#7dd3fc' : '#67c8f7';
          ctx.fillRect(px, py, T, T);
          if (cell === TILE_EMPTY) {
            ctx.fillStyle = 'rgba(255,255,255,0.22)';
            ctx.fillRect(px + T * 0.14, py + T * 0.14, T * 0.34, Math.max(2, T * 0.08));
          }
        } else {
          ctx.fillStyle = checker ? '#3c8c40' : '#357f39';
          ctx.fillRect(px, py, T, T);
        }

        if (y > 0 && (engine.grid[y - 1][x] === TILE_HARD || engine.grid[y - 1][x] === TILE_SOFT || engine.grid[y - 1][x] === TILE_PRESSURE)) {
          ctx.fillStyle = isIce ? 'rgba(12,74,110,0.22)' : 'rgba(0,0,0,0.22)';
          ctx.fillRect(px, py, T, Math.max(3, T * 0.16));
        }

        if (cell === TILE_HARD) drawHardBlock(px, py, T, isIce);
        else if (cell === TILE_SOFT) drawSoftBlock(px, py, T, isIce);
        else if (cell === TILE_PRESSURE) drawPressureBlock(px, py, T);
      }
    }

    // Traces de brûlures au sol
    for (const sc of engine.scorches) {
      if (engine.grid[sc.ty] && engine.grid[sc.ty][sc.tx] !== TILE_EMPTY) continue;
      const alpha = Math.min(0.45, (sc.life / sc.maxLife) * 0.48);
      ctx.fillStyle = `rgba(15, 23, 42, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(sc.tx * T + T * 0.5, sc.ty * T + T * 0.52, T * 0.38, T * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const it of engine.items) drawItem(it, T, tSec);

    // Indicateurs de portée 0.55s avant explosion
    for (const b of engine.bombs) {
      if (b.fuse <= 0.55) drawBombRangeHint(b, T, tSec);
    }

    for (const f of engine.flames) drawFlame(f, T);
    for (const b of engine.bombs) drawBomb(b, T, tSec);

    // Joueurs vivants & Chariots Vengeance
    const sortedPlayers = [...engine.players].sort((a, b) => a.y - b.y);
    for (const p of sortedPlayers) {
      if (p.alive) drawPlayer(p, T, tSec, false);
      else if (p.revenge) drawPlayer(p, T, tSec, true);
    }

    // Bombes lancées par les chariots Vengeance
    for (const tb of engine.thrownBombs) drawThrownBomb(tb, T);

    // Largages de caisses mystères
    for (const ad of engine.airdrops) drawAirdrop(ad, T, tSec);

    if (showSpawnRing) {
      const lp = engine.players.find((p) => p.id === engine.localPlayerId && p.alive);
      if (lp) {
        const ringR = T * (0.68 + 0.18 * Math.sin(tSec * 12));
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(lp.x * T, lp.y * T, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Blocs de mort subite avec carré rouge d'alerte
    for (const fb of engine.fallingBlocks) {
      const px = fb.x * T;
      const py = fb.y * T;
      const prog = Math.max(0, Math.min(1, fb.progress));
      const dropH = (1 - prog) * T * 2.4;

      ctx.fillStyle = `rgba(239, 68, 68, ${(0.22 + 0.42 * prog).toFixed(2)})`;
      ctx.fillRect(px + 1, py + 1, T - 2, T - 2);
      const innerSize = (T - 4) * (0.35 + 0.65 * prog);
      const offset = (T - innerSize) * 0.5;
      ctx.fillStyle = `rgba(185, 28, 28, ${(0.3 + 0.45 * prog).toFixed(2)})`;
      ctx.fillRect(px + offset, py + offset, innerSize, innerSize);
      ctx.strokeStyle = 'rgba(252, 165, 165, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 1.5, py + 1.5, T - 3, T - 3);

      drawPressureBlock(px, py - dropH, T);
    }

    // Particules
    for (const pt of engine.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      const s = pt.size * T;
      ctx.fillRect(pt.x * T - s / 2, pt.y * T - s / 2, s, s);
    }
    ctx.globalAlpha = 1;

    // Confettis de victoire
    for (const c of engine.confetti) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, c.life / 0.5));
      ctx.translate(c.x * T, c.y * T);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-T * 0.12, -T * 0.06, T * 0.24, T * 0.12);
      ctx.restore();
    }

    // Textes flottants
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.max(10, Math.floor(T * 0.42))}px sans-serif`;
    for (const ft of engine.floatingTexts) {
      const alpha = Math.min(1, ft.life / 0.35);
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(ft.text, ft.x * T, ft.y * T);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x * T, ft.y * T);
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    // Flash blanc d'impact par-dessus tout le canvas
    if (engine.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.6, engine.flashAlpha).toFixed(2)})`;
      ctx.fillRect(0, 0, viewCols * T, viewRows * T);
    }
  }

  function drawHardBlock(px, py, T, isIce) {
    ctx.fillStyle = isIce ? '#3b82f6' : '#7b8798';
    ctx.fillRect(px, py, T, T);
    const b = Math.max(2, Math.floor(T * 0.12));
    ctx.fillStyle = isIce ? '#93c5fd' : '#b2becd';
    ctx.fillRect(px, py, T, b);
    ctx.fillRect(px, py, b, T);
    ctx.fillStyle = isIce ? '#1e3a8a' : '#475569';
    ctx.fillRect(px, py + T - b, T, b);
    ctx.fillRect(px + T - b, py, b, T);
    ctx.fillStyle = isIce ? '#60a5fa' : '#8c99aa';
    ctx.fillRect(px + b, py + b, T - b * 2, T - b * 2);
  }

  function drawSoftBlock(px, py, T, isIce) {
    ctx.fillStyle = isIce ? '#e0f2fe' : '#c27a3e';
    ctx.fillRect(px, py, T, T);
    ctx.fillStyle = isIce ? '#7dd3fc' : '#8b4e1e';
    ctx.fillRect(px, py + Math.floor(T * 0.48), T, Math.max(1, Math.floor(T * 0.08)));
    ctx.fillRect(px, py + T - Math.max(2, Math.floor(T * 0.1)), T, Math.max(2, Math.floor(T * 0.1)));
    ctx.fillRect(px + Math.floor(T * 0.48), py, Math.max(1, Math.floor(T * 0.08)), Math.floor(T * 0.48));
    ctx.fillStyle = isIce ? '#ffffff' : '#dfa067';
    ctx.fillRect(px + 1, py + 1, T - 2, Math.max(2, Math.floor(T * 0.1)));
  }

  function drawPressureBlock(px, py, T) {
    ctx.fillStyle = '#475569';
    ctx.fillRect(px, py, T, T);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 1.5, py + 1.5, T - 3, T - 3);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(px + T * 0.22, py + T * 0.42, T * 0.56, T * 0.16);
  }

  function drawItem(it, T, tSec) {
    const px = it.tx * T;
    const py = it.ty * T;
    const bob = Math.sin(tSec * 5 + it.id) * 1.5;
    const pad = Math.max(2, T * 0.08);
    const w = T - pad * 2;
    const x = px + pad;
    const y = py + pad + bob;

    const styles = {
      bomb_up:  { bg: '#1e3a8a', border: '#93c5fd', glyph: '💣', sub: '+' },
      range_up: { bg: '#b45309', border: '#fef08a', glyph: '🔥', sub: '+' },
      speed_up: { bg: '#15803d', border: '#86efac', glyph: '👟', sub: '' },
      shield:   { bg: '#0369a1', border: '#7dd3fc', glyph: '🛡️', sub: '' },
      remote:   { bg: '#365314', border: '#bef264', glyph: '⚡', sub: '' },
      skull:    { bg: '#581c87', border: '#e879f9', glyph: '💀', sub: '' }
    };
    const st = styles[it.type];
    if (!st) return;

    if (it.type === 'skull') {
      const pulse = 0.25 + 0.2 * Math.sin(tSec * 10);
      ctx.fillStyle = `rgba(192, 132, 252, ${pulse.toFixed(2)})`;
      ctx.fillRect(x - 2, y - 2, w + 4, w + 4);
    }

    ctx.fillStyle = st.bg;
    ctx.fillRect(x, y, w, w);
    ctx.strokeStyle = st.border;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, w - 1);

    const cx = x + w / 2;
    const cy = y + w / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.max(10, Math.floor(w * 0.62))}px sans-serif`;
    ctx.fillText(st.glyph, cx, cy + 1);
  }

  function drawAirdrop(ad, T, tSec) {
    const px = ad.tx * T;
    const py = ad.ty * T;
    const prog = Math.max(0, Math.min(1, ad.progress));
    const dropH = (1 - prog) * T * 3.8;

    // Cible dorée au sol
    const pulse = 0.35 + 0.25 * Math.sin(tSec * 14);
    ctx.strokeStyle = `rgba(251, 191, 36, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px + T * 0.5, py + T * 0.5, T * (0.28 + 0.16 * (1 - prog)), 0, Math.PI * 2);
    ctx.stroke();

    // Caisse dorée + parachute
    const cy = py - dropH;
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(px + T * 0.16, cy + T * 0.16, T * 0.68, T * 0.68);
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + T * 0.16, cy + T * 0.16, T * 0.68, T * 0.68);
    ctx.fillStyle = '#78350f';
    ctx.font = `900 ${Math.max(10, Math.floor(T * 0.45))}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', px + T * 0.5, cy + T * 0.52);

    if (prog < 0.92) {
      ctx.fillStyle = 'rgba(254, 243, 199, 0.9)';
      ctx.beginPath();
      ctx.arc(px + T * 0.5, cy - T * 0.15, T * 0.42, Math.PI, 0);
      ctx.fill();
    }
  }

  function drawThrownBomb(tb, T) {
    const p = Math.max(0, Math.min(1, tb.progress));
    const x = (tb.sx + (tb.tx + 0.5 - tb.sx) * p) * T;
    const y = (tb.sy + (tb.ty + 0.5 - tb.sy) * p) * T;
    const arc = Math.sin(p * Math.PI) * T * 1.6;

    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(x, y + T * 0.15, T * 0.26, T * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(x, y - arc, T * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  function drawBombRangeHint(b, T, tSec) {
    const pulse = 0.24 + 0.14 * Math.sin(tSec * 26);
    const cells = [{ tx: b.tx, ty: b.ty }];
    for (const d of DIRS) {
      for (let step = 1; step <= b.range; step++) {
        const tx = b.tx + d.dx * step;
        const ty = b.ty + d.dy * step;
        if (tx < 0 || ty < 0 || tx >= engine.cols || ty >= engine.rows) break;
        const cell = engine.grid[ty][tx];
        if (cell === TILE_HARD || cell === TILE_PRESSURE) break;
        cells.push({ tx, ty });
        if (cell === TILE_SOFT) break;
      }
    }
    ctx.fillStyle = `rgba(239, 68, 68, ${pulse.toFixed(2)})`;
    ctx.strokeStyle = 'rgba(254, 202, 202, 0.55)';
    ctx.lineWidth = 1.5;
    for (const c of cells) {
      const px = c.tx * T;
      const py = c.ty * T;
      ctx.fillRect(px + 2, py + 2, T - 4, T - 4);
      ctx.strokeRect(px + 2.5, py + 2.5, T - 5, T - 5);
    }
  }

  function drawBomb(b, T, tSec) {
    const cx = b.x * T;
    const cy = b.y * T;
    const soon = b.fuse < 0.85;
    const verySoon = b.fuse < 0.4;
    const pulseSpeed = verySoon ? 32 : (soon ? 18 : 10);
    const pulse = 1 + Math.sin(tSec * pulseSpeed) * (soon ? 0.13 : 0.08);
    const r = T * 0.36 * pulse;
    const flashRed = soon && (Math.sin(tSec * (verySoon ? 34 : 20)) > 0);
    const mapSpan = Math.min(engine.cols, engine.rows) - 2;
    const isNuke = b.range >= mapSpan;

    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + T * 0.28, r * 0.9, r * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();

    if (flashRed) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.32)';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.28, 0, Math.PI * 2);
      ctx.fill();
    }

    if (isNuke) {
      ctx.fillStyle = flashRed ? '#ef4444' : '#facc15';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = '#111827';
      const innerR = r * 0.24;
      const outerR = r * 0.78;
      for (let i = 0; i < 3; i++) {
        const a0 = -Math.PI / 2 + i * (Math.PI * 2 / 3) - Math.PI / 6;
        const a1 = a0 + Math.PI / 3;
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, a0, a1);
        ctx.arc(cx, cy, innerR, a1, a0, true);
        ctx.closePath();
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = flashRed ? '#ef4444' : (b.isRevenge ? '#7c2d12' : '#111827');
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      if (b.isRemote) {
        ctx.strokeStyle = '#84cc16';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.fillStyle = flashRed ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.32)';
      ctx.beginPath();
      ctx.arc(cx - r * 0.32, cy - r * 0.32, r * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }

    // Antenne télécommandée ou mèche classique
    if (b.isRemote) {
      ctx.strokeStyle = '#a3e635';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx, cy - r * 1.48);
      ctx.stroke();
      ctx.fillStyle = (Math.floor(tSec * 8) % 2 === 0) ? '#bef264' : '#ef4444';
      ctx.beginPath();
      ctx.arc(cx, cy - r * 1.52, r * 0.24, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r * 0.35, cy - r * 1.38);
      ctx.stroke();

      ctx.fillStyle = (Math.floor(tSec * (soon ? 24 : 16)) % 2 === 0) ? '#fde047' : '#ef4444';
      ctx.beginPath();
      ctx.arc(cx + r * 0.38, cy - r * 1.4, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFlame(f, T) {
    const px = f.tx * T;
    const py = f.ty * T;
    const ratio = Math.max(0, Math.min(1, f.timer / f.maxTimer));
    const scale = Math.sin(ratio * Math.PI);
    const pad = T * (1 - Math.max(0.35, scale)) * 0.35;

    if (f.color === 'nuke') {
      ctx.fillStyle = '#65a30d';
      ctx.fillRect(px + pad * 0.4, py + pad * 0.4, T - pad * 0.8, T - pad * 0.8);
      ctx.fillStyle = '#bef264';
      ctx.fillRect(px + pad * 1.1, py + pad * 1.1, T - pad * 2.2, T - pad * 2.2);
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(px + T * 0.28, py + T * 0.28, T * 0.44, T * 0.44);
    } else if (f.color === 'revenge') {
      ctx.fillStyle = '#c2410c';
      ctx.fillRect(px + pad * 0.5, py + pad * 0.5, T - pad, T - pad);
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(px + pad * 1.2, py + pad * 1.2, T - pad * 2.4, T - pad * 2.4);
      ctx.fillStyle = '#ffedd5';
      ctx.fillRect(px + T * 0.3, py + T * 0.3, T * 0.4, T * 0.4);
    } else {
      ctx.fillStyle = '#ea580c';
      ctx.fillRect(px + pad * 0.5, py + pad * 0.5, T - pad, T - pad);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(px + pad * 1.2, py + pad * 1.2, T - pad * 2.4, T - pad * 2.4);
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(px + T * 0.28, py + T * 0.28, T * 0.44, T * 0.44);
    }
  }

  function drawPlayer(p, T, tSec, isRevenge) {
    if (!isRevenge && p.invulnTimer > 0 && Math.floor(tSec * 18) % 2 === 0) return;

    const pal = PLAYER_PALETTES[p.colorIndex % PLAYER_PALETTES.length];
    const cx = p.x * T;
    const cy = p.y * T;
    const isWinner = engine.phase === 'round_over' && p.id === engine.roundWinnerId;
    const victoryHop = isWinner ? Math.abs(Math.sin(tSec * 10)) * (T * 0.35) : 0;
    const walkBob = (p.moving ? Math.abs(Math.sin(p.animTime)) * (T * 0.1) : 0) + victoryHop;

    // Aura de malédiction violette
    if (!isRevenge && p.curse) {
      const auraR = T * (0.46 + 0.08 * Math.sin(tSec * 14));
      ctx.fillStyle = 'rgba(168, 85, 247, 0.35)';
      ctx.beginPath();
      ctx.arc(cx, cy, auraR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Chariot Vengeance sur la bordure
    if (isRevenge) {
      ctx.fillStyle = '#ea580c';
      ctx.fillRect(cx - T * 0.36, cy + T * 0.05, T * 0.72, T * 0.28);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx - T * 0.36, cy + T * 0.05, T * 0.72, T * 0.28);
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + T * 0.33, T * 0.33, T * 0.15, 0, 0, Math.PI * 2);
      ctx.fill();

      const footSwing = p.moving ? Math.sin(p.animTime) * (T * 0.12) : 0;
      ctx.fillStyle = pal.gem;
      ctx.beginPath();
      ctx.ellipse(cx - T * 0.15, cy + T * 0.27 + footSwing * 0.4, T * 0.14, T * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + T * 0.15, cy + T * 0.27 - footSwing * 0.4, T * 0.14, T * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = pal.shade;
    ctx.beginPath();
    ctx.ellipse(cx, cy + T * 0.08 - walkBob, T * 0.26, T * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pal.belt;
    ctx.fillRect(cx - T * 0.24, cy + T * 0.08 - walkBob, T * 0.48, T * 0.08);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx - T * 0.06, cy + T * 0.07 - walkBob, T * 0.12, T * 0.1);

    const headY = cy - T * 0.18 - walkBob;
    ctx.fillStyle = pal.body;
    ctx.strokeStyle = isRevenge ? '#f97316' : '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(cx, headY, T * 0.32, T * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = pal.gem;
    ctx.beginPath();
    ctx.arc(cx, headY - T * 0.31, T * 0.1, 0, Math.PI * 2);
    ctx.fill();

    const face = DIRS[p.dir] || DIRS[1];
    if (p.dir !== 0) {
      const vx = cx + face.dx * T * 0.08;
      const vy = headY + T * 0.03;
      ctx.fillStyle = pal.visor;
      ctx.beginPath();
      ctx.ellipse(vx, vy, T * 0.21, T * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      const eyeSpread = T * 0.08;
      if (p.stunTimer > 0) {
        ctx.fillRect(vx - eyeSpread - 2, vy - 1, 4, 2);
        ctx.fillRect(vx + eyeSpread - 2, vy - 1, 4, 2);
      } else {
        ctx.fillRect(vx - eyeSpread - 1.5, vy - T * 0.06, 3, T * 0.11);
        ctx.fillRect(vx + eyeSpread - 1.5, vy - T * 0.06, 3, T * 0.11);
      }
    }

    // Bulle Bouclier cyan
    if (!isRevenge && p.shield) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy - T * 0.04 - walkBob, T * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Flèche joueur local
    if (p.id === engine.localPlayerId) {
      const indY = headY - T * 0.56 + Math.sin(tSec * 7) * 2;
      ctx.fillStyle = isRevenge ? '#f97316' : '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(cx, indY + T * 0.16);
      ctx.lineTo(cx - T * 0.13, indY);
      ctx.lineTo(cx + T * 0.13, indY);
      ctx.closePath();
      ctx.fill();
    }

    // Bulle d'émote au-dessus du perso
    if (p.emote && p.emoteTimer > 0) {
      const ey = headY - T * 0.92;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, ey, T * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `${Math.max(12, Math.floor(T * 0.48))}px sans-serif`;
      ctx.fillText(p.emote, cx, ey + 1);
    }
  }

  window.addEventListener('resize', resizeCanvas);

  return {
    canvas,
    resizeCanvas,
    renderGame,
    setZoomMode,
    isZoomMode
  };
})();
