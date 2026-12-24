'use strict';

// =========================================================================
// MOTEUR DE RENDU PRINCIPAL CANVAS (TERRAIN, ITEMS, BOMBES, JOUEURS, CAMÉRA)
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

  function setZoomMode(enabled) { zoomMode = !!enabled; resizeCanvas(); }
  function isZoomMode() { return zoomMode; }

  function getViewDims() {
    if (zoomMode) return { viewCols: Math.min(engine.cols, 15), viewRows: Math.min(engine.rows, 13) };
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
      const desiredX = Math.max(0, Math.min(engine.cols - viewCols, (target ? target.x : engine.cols / 2) - viewCols / 2));
      const desiredY = Math.max(0, Math.min(engine.rows - viewRows, (target ? target.y : engine.rows / 2) - viewRows / 2));
      camX += (desiredX - camX) * 0.16;
      camY += (desiredY - camY) * 0.16;
    } else {
      camX = 0; camY = 0;
    }

    ctx.save();
    ctx.fillStyle = '#0d1320';
    ctx.fillRect(0, 0, viewCols * T, viewRows * T);

    const enteredIntro = (
      (engine.phase === 'intro' || engine.phase === 'countdown') &&
      (lastTrackedPhase !== engine.phase || lastTrackedRound !== engine.roundNumber)
    );
    if (enteredIntro) introZoomStartMs = nowMs;
    lastTrackedPhase = engine.phase;
    lastTrackedRound = engine.roundNumber;

    let introZoom = 1;
    let showSpawnRing = false;
    if (introZoomStartMs >= 0 && engine.phase !== 'menu') {
      const elapsed = (nowMs - introZoomStartMs) * 0.001;
      if (elapsed < 1.7) {
        showSpawnRing = true;
        if (elapsed <= 0.65) introZoom = 2.15;
        else {
          const p = (elapsed - 0.65) / 1.05;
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

    RenderEffects.drawScorches(ctx, T);
    for (const it of engine.items) drawItem(it, T, tSec);
    for (const b of engine.bombs) if (b.fuse <= 0.55) RenderEffects.drawBombRangeHint(ctx, b, T, tSec);
    for (const f of engine.flames) drawFlame(f, T);
    for (const b of engine.bombs) drawBomb(b, T, tSec);

    const sortedPlayers = [...engine.players].sort((a, b) => a.y - b.y);
    for (const p of sortedPlayers) {
      if (p.alive) drawPlayer(p, T, tSec, false);
      else if (p.revenge) drawPlayer(p, T, tSec, true);
    }

    for (const tb of engine.thrownBombs) RenderEffects.drawThrownBomb(ctx, tb, T);
    for (const ad of engine.airdrops) RenderEffects.drawAirdrop(ctx, ad, T, tSec);

    if (showSpawnRing) {
      const lp = engine.players.find((p) => p.id === engine.localPlayerId && p.alive);
      if (lp) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(lp.x * T, lp.y * T, T * (0.68 + 0.18 * Math.sin(tSec * 12)), 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    for (const fb of engine.fallingBlocks) {
      const px = fb.x * T;
      const py = fb.y * T;
      const prog = Math.max(0, Math.min(1, fb.progress));
      ctx.fillStyle = `rgba(239, 68, 68, ${(0.22 + 0.42 * prog).toFixed(2)})`;
      ctx.fillRect(px + 1, py + 1, T - 2, T - 2);
      const innerSize = (T - 4) * (0.35 + 0.65 * prog);
      const offset = (T - innerSize) * 0.5;
      ctx.fillStyle = `rgba(185, 28, 28, ${(0.3 + 0.45 * prog).toFixed(2)})`;
      ctx.fillRect(px + offset, py + offset, innerSize, innerSize);
      ctx.strokeStyle = 'rgba(252, 165, 165, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 1.5, py + 1.5, T - 3, T - 3);
      drawPressureBlock(px, py - (1 - prog) * T * 2.4, T);
    }

    RenderEffects.drawParticlesAndText(ctx, T);
    ctx.restore();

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
    ctx.fillRect(px, py, T, b); ctx.fillRect(px, py, b, T);
    ctx.fillStyle = isIce ? '#1e3a8a' : '#475569';
    ctx.fillRect(px, py + T - b, T, b); ctx.fillRect(px + T - b, py, b, T);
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
      bomb_up:  { bg: '#1e3a8a', border: '#93c5fd', glyph: '💣' },
      range_up: { bg: '#b45309', border: '#fef08a', glyph: '🔥' },
      speed_up: { bg: '#15803d', border: '#86efac', glyph: '👟' },
      shield:   { bg: '#0369a1', border: '#7dd3fc', glyph: '🛡️' },
      remote:   { bg: '#365314', border: '#bef264', glyph: '⚡' },
      skull:    { bg: '#581c87', border: '#e879f9', glyph: '💀' }
    };
    const st = styles[it.type];
    if (!st) return;

    if (it.type === 'skull') {
      ctx.fillStyle = `rgba(192, 132, 252, ${(0.25 + 0.2 * Math.sin(tSec * 10)).toFixed(2)})`;
      ctx.fillRect(x - 2, y - 2, w + 4, w + 4);
    }
    ctx.fillStyle = st.bg;
    ctx.fillRect(x, y, w, w);
    ctx.strokeStyle = st.border;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, w - 1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.max(10, Math.floor(w * 0.62))}px sans-serif`;
    ctx.fillText(st.glyph, x + w / 2, y + w / 2 + 1);
  }

  function drawBomb(b, T, tSec) {
    const cx = b.x * T;
    const cy = b.y * T;
    const soon = b.fuse < 0.85;
    const verySoon = b.fuse < 0.4;
    const pulse = 1 + Math.sin(tSec * (verySoon ? 32 : (soon ? 18 : 10))) * (soon ? 0.13 : 0.08);
    const r = T * 0.36 * pulse;
    const flashRed = soon && (Math.sin(tSec * (verySoon ? 34 : 20)) > 0);
    const isNuke = b.range >= Math.min(engine.cols, engine.rows) - 2;

    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(cx, cy + T * 0.28, r * 0.9, r * 0.4, 0, 0, Math.PI * 2); ctx.fill();

    if (flashRed) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.32)';
      ctx.beginPath(); ctx.arc(cx, cy, r * 1.28, 0, Math.PI * 2); ctx.fill();
    }

    if (isNuke) {
      ctx.fillStyle = flashRed ? '#ef4444' : '#facc15';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#111827'; ctx.lineWidth = 1.6; ctx.stroke();
      ctx.fillStyle = '#111827';
      for (let i = 0; i < 3; i++) {
        const a0 = -Math.PI / 2 + i * (Math.PI * 2 / 3) - Math.PI / 6;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.78, a0, a0 + Math.PI / 3);
        ctx.arc(cx, cy, r * 0.24, a0 + Math.PI / 3, a0, true);
        ctx.closePath(); ctx.fill();
      }
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.16, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = flashRed ? '#ef4444' : (b.isRevenge ? '#7c2d12' : '#111827');
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      if (b.isRemote) { ctx.strokeStyle = '#84cc16'; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.fillStyle = flashRed ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.32)';
      ctx.beginPath(); ctx.arc(cx - r * 0.32, cy - r * 0.32, r * 0.28, 0, Math.PI * 2); ctx.fill();
    }

    if (b.isRemote) {
      ctx.strokeStyle = '#a3e635'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy - r * 1.48); ctx.stroke();
      ctx.fillStyle = (Math.floor(tSec * 8) % 2 === 0) ? '#bef264' : '#ef4444';
      ctx.beginPath(); ctx.arc(cx, cy - r * 1.52, r * 0.24, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.35, cy - r * 1.38); ctx.stroke();
      ctx.fillStyle = (Math.floor(tSec * (soon ? 24 : 16)) % 2 === 0) ? '#fde047' : '#ef4444';
      ctx.beginPath(); ctx.arc(cx + r * 0.38, cy - r * 1.4, r * 0.22, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawFlame(f, T) {
    const px = f.tx * T;
    const py = f.ty * T;
    const ratio = Math.max(0, Math.min(1, f.timer / f.maxTimer));
    const pad = T * (1 - Math.max(0.35, Math.sin(ratio * Math.PI))) * 0.35;
    const c1 = f.color === 'nuke' ? '#65a30d' : (f.color === 'revenge' ? '#c2410c' : '#ea580c');
    const c2 = f.color === 'nuke' ? '#bef264' : (f.color === 'revenge' ? '#fb923c' : '#facc15');
    ctx.fillStyle = c1; ctx.fillRect(px + pad * 0.5, py + pad * 0.5, T - pad, T - pad);
    ctx.fillStyle = c2; ctx.fillRect(px + pad * 1.2, py + pad * 1.2, T - pad * 2.4, T - pad * 2.4);
    ctx.fillStyle = '#fef9c3'; ctx.fillRect(px + T * 0.28, py + T * 0.28, T * 0.44, T * 0.44);
  }

  function drawPlayer(p, T, tSec, isRevenge) {
    if (!isRevenge && p.invulnTimer > 0 && Math.floor(tSec * 18) % 2 === 0) return;
    const pal = PLAYER_PALETTES[p.colorIndex % PLAYER_PALETTES.length];
    const cx = p.x * T;
    const cy = p.y * T;
    const isWinner = engine.phase === 'round_over' && p.id === engine.roundWinnerId;
    const walkBob = (p.moving ? Math.abs(Math.sin(p.animTime)) * (T * 0.1) : 0) + (isWinner ? Math.abs(Math.sin(tSec * 10)) * (T * 0.35) : 0);

    if (!isRevenge && p.curse) {
      ctx.fillStyle = 'rgba(168, 85, 247, 0.35)';
      ctx.beginPath(); ctx.arc(cx, cy, T * (0.46 + 0.08 * Math.sin(tSec * 14)), 0, Math.PI * 2); ctx.fill();
    }

    if (isRevenge) {
      ctx.fillStyle = '#ea580c';
      ctx.fillRect(cx - T * 0.36, cy + T * 0.05, T * 0.72, T * 0.28);
      ctx.strokeStyle = '#fde047'; ctx.lineWidth = 1.5;
      ctx.strokeRect(cx - T * 0.36, cy + T * 0.05, T * 0.72, T * 0.28);
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath(); ctx.ellipse(cx, cy + T * 0.33, T * 0.33, T * 0.15, 0, 0, Math.PI * 2); ctx.fill();
      const footSwing = p.moving ? Math.sin(p.animTime) * (T * 0.12) : 0;
      ctx.fillStyle = pal.gem;
      ctx.beginPath(); ctx.ellipse(cx - T * 0.15, cy + T * 0.27 + footSwing * 0.4, T * 0.14, T * 0.1, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + T * 0.15, cy + T * 0.27 - footSwing * 0.4, T * 0.14, T * 0.1, 0, 0, Math.PI * 2); ctx.fill();
    }

    ctx.fillStyle = pal.shade;
    ctx.beginPath(); ctx.ellipse(cx, cy + T * 0.08 - walkBob, T * 0.26, T * 0.22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pal.belt;
    ctx.fillRect(cx - T * 0.24, cy + T * 0.08 - walkBob, T * 0.48, T * 0.08);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx - T * 0.06, cy + T * 0.07 - walkBob, T * 0.12, T * 0.1);

    const headY = cy - T * 0.18 - walkBob;
    ctx.fillStyle = pal.body;
    ctx.strokeStyle = isRevenge ? '#f97316' : '#0f172a'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.ellipse(cx, headY, T * 0.32, T * 0.28, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = pal.gem;
    ctx.beginPath(); ctx.arc(cx, headY - T * 0.31, T * 0.1, 0, Math.PI * 2); ctx.fill();

    const face = DIRS[p.dir] || DIRS[1];
    if (p.dir !== 0) {
      const vx = cx + face.dx * T * 0.08;
      const vy = headY + T * 0.03;
      ctx.fillStyle = pal.visor;
      ctx.beginPath(); ctx.ellipse(vx, vy, T * 0.21, T * 0.14, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0f172a';
      const eyeSpread = T * 0.08;
      ctx.fillRect(vx - eyeSpread - 1.5, vy - T * 0.06, 3, T * 0.11);
      ctx.fillRect(vx + eyeSpread - 1.5, vy - T * 0.06, 3, T * 0.11);
    }

    if (!isRevenge && p.shield) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy - T * 0.04 - walkBob, T * 0.45, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    if (p.id === engine.localPlayerId) {
      const indY = headY - T * 0.56 + Math.sin(tSec * 7) * 2;
      ctx.fillStyle = isRevenge ? '#f97316' : '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(cx, indY + T * 0.16); ctx.lineTo(cx - T * 0.13, indY); ctx.lineTo(cx + T * 0.13, indY);
      ctx.closePath(); ctx.fill();
    }

    if (p.emote && p.emoteTimer > 0) {
      const ey = headY - T * 0.92;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)'; ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(cx, ey, T * 0.38, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `${Math.max(12, Math.floor(T * 0.48))}px sans-serif`;
      ctx.fillText(p.emote, cx, ey + 1);
    }
  }

  window.addEventListener('resize', resizeCanvas);
  return { canvas, resizeCanvas, renderGame, setZoomMode, isZoomMode };
})();
