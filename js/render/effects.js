'use strict';

// =========================================================================
// EFFETS VISUELS MODERNES & ULTRA-FLUIDES (ZÉRO ALLOCATION GRADIENT EN BOUCLE)
// =========================================================================

const RenderEffects = (() => {
  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function drawScorches(ctx, T, isVisTileFn = null) {
    if (engine.scorches.length === 0) return;
    for (const sc of engine.scorches) {
      if (engine.grid[sc.ty] && engine.grid[sc.ty][sc.tx] !== TILE_EMPTY) continue;
      if (isVisTileFn && !isVisTileFn(sc.tx, sc.ty)) continue;
      const alpha = Math.min(0.20, (sc.life / sc.maxLife) * 0.22);
      const cx = (sc.tx + 0.5) * T;
      const cy = (sc.ty + 0.52) * T;
      ctx.fillStyle = `rgba(2, 6, 23, ${(alpha * 0.6).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, T * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(2, 6, 23, ${(alpha * 0.75).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, T * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Déduplique les cases menacées entre toutes les bombes (masquées dans la smoke)
  function drawBombRangeHints(ctx, T, tSec, isObscuredFn = null) {
    if (engine.bombs.length === 0) return;
    const dangerMap = new Map();
    for (const b of engine.bombs) {
      if (isObscuredFn && isObscuredFn(b.x, b.y)) continue;
      if (b.isRemote) {
        if (b.ownerId !== engine.localPlayerId) continue;
      } else if (b.fuse > 0.72) {
        continue;
      }
      const urgency = b.isRemote ? 0.14 : Math.min(1, (0.72 - b.fuse) / 0.72);
      const addCell = (tx, ty) => {
        if (isObscuredFn && isObscuredFn(tx + 0.5, ty + 0.5)) return;
        const key = ty * engine.cols + tx;
        const prev = dangerMap.get(key);
        if (!prev || urgency > prev.urgency) {
          dangerMap.set(key, { x: tx, y: ty, urgency, isRevenge: !!b.isRevenge, isRemote: !!b.isRemote, isNapalm: !!b.isNapalm });
        }
      };
      addCell(b.tx, b.ty);
      for (const d of DIRS) {
        for (let step = 1; step <= b.range; step++) {
          const tx = b.tx + d.dx * step;
          const ty = b.ty + d.dy * step;
          if (tx < 0 || ty < 0 || tx >= engine.cols || ty >= engine.rows) break;
          const cell = engine.grid[ty][tx];
          if (cell === TILE_HARD || cell === TILE_PRESSURE) break;
          addCell(tx, ty);
          if (cell === TILE_SOFT) break;
        }
      }
    }

    if (dangerMap.size === 0) return;
    const pulse = 0.85 + 0.15 * Math.sin(tSec * 14);
    const pad = Math.max(2, T * 0.09);
    const w = T - pad * 2;
    const rad = Math.max(3, T * 0.2);
    ctx.lineWidth = 1;
    for (const cell of dangerMap.values()) {
      const px = cell.x * T;
      const py = cell.y * T;
      if (cell.isRemote) {
        ctx.fillStyle = 'rgba(163, 230, 53, 0.11)';
        ctx.strokeStyle = 'rgba(163, 230, 53, 0.34)';
      } else if (cell.isRevenge) {
        const a = (0.12 + cell.urgency * 0.22) * pulse;
        ctx.fillStyle = `rgba(56, 189, 248, ${a.toFixed(2)})`;
        ctx.strokeStyle = `rgba(125, 211, 252, ${(a + 0.16).toFixed(2)})`;
      } else if (cell.isNapalm) {
        const a = (0.14 + cell.urgency * 0.24) * pulse;
        ctx.fillStyle = `rgba(255, 77, 46, ${a.toFixed(2)})`;
        ctx.strokeStyle = `rgba(255, 160, 80, ${(a + 0.16).toFixed(2)})`;
      } else {
        const a = (0.10 + cell.urgency * 0.22) * pulse;
        ctx.fillStyle = `rgba(244, 63, 94, ${a.toFixed(2)})`;
        ctx.strokeStyle = `rgba(251, 113, 133, ${(a + 0.14).toFixed(2)})`;
      }
      roundRectPath(ctx, px + pad, py + pad, w, w, rad);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Traînées de feu Napalm (sans allocation de gradient -> ultra rapide sur mobile)
  function drawFireTrails(ctx, T, tSec, isVisTileFn = null) {
    if (!engine.fireTrails || engine.fireTrails.length === 0) return;
    const pad = T * 0.1;
    const boxW = T - pad * 2;
    for (const tr of engine.fireTrails) {
      if (isVisTileFn && !isVisTileFn(tr.tx, tr.ty)) continue;
      const cx = (tr.tx + 0.5) * T;
      const cy = (tr.ty + 0.5) * T;
      const px = tr.tx * T;
      const py = tr.ty * T;
      const lethal = tr.timer > 0.45;
      const fade = lethal ? 1 : Math.max(0, tr.timer / 0.45);
      const flick = 0.86 + 0.14 * Math.sin(tSec * 16 + tr.tx * 2.1 + tr.ty * 3.7);

      ctx.globalAlpha = fade * 0.28;
      ctx.fillStyle = '#ff5a1f';
      ctx.beginPath();
      ctx.arc(cx, cy, T * 0.46, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = fade * 0.92;
      ctx.fillStyle = '#991b1b';
      roundRectPath(ctx, px + pad, py + pad, boxW, boxW, T * 0.28);
      ctx.fill();

      ctx.fillStyle = '#f97316';
      const p2 = T * (0.18 + (1 - flick) * 0.09);
      roundRectPath(ctx, px + p2, py + p2, T - p2 * 2, T - p2 * 2, T * 0.24);
      ctx.fill();

      if (lethal) {
        ctx.fillStyle = '#fef08a';
        const r = T * (0.14 * flick);
        ctx.beginPath();
        ctx.arc(cx + Math.sin(tSec * 11 + tr.tx) * T * 0.06, cy + Math.cos(tSec * 13 + tr.ty) * T * 0.06, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Zones de Smoke temporaires : opaques vues de l'extérieur, translucides quand tu es dedans
  function drawSmokeZones(ctx, T, tSec, insideIds) {
    if (!engine.smokeZones || engine.smokeZones.length === 0) return;
    for (const z of engine.smokeZones) {
      const cx = z.x * T;
      const cy = z.y * T;
      const r = z.radius * T;
      const age = z.maxLife - z.life;
      const fadeIn = Math.min(1, age / 0.65);
      const fadeOut = Math.min(1, z.life / 1.0);
      const env = Math.max(0, Math.min(fadeIn, fadeOut));
      const isInside = insideIds && insideIds.has(z.id);

      ctx.save();
      if (isInside) {
        ctx.globalAlpha = env * 0.14;
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = env * 0.58;
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.globalAlpha = env * 0.92;
        ctx.fillStyle = '#283042';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#343e54';
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(148, 163, 184, 0.2)';
        for (let k = 0; k < 5; k++) {
          const ang = (k / 5) * Math.PI * 2 + tSec * 0.28 + z.id;
          const px = cx + Math.cos(ang) * r * 0.58;
          const py = cy + Math.sin(ang) * r * 0.58;
          ctx.beginPath();
          ctx.arc(px, py, r * 0.34, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.strokeStyle = 'rgba(203, 213, 225, 0.28)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawAirdrop(ctx, ad, T, tSec) {
    const cx = (ad.tx + 0.5) * T;
    const cyGround = (ad.ty + 0.5) * T;
    const prog = Math.max(0, Math.min(1, ad.progress));
    const dropH = (1 - prog * prog) * T * 3.4;

    const ringR = T * (0.22 + (1 - prog) * 0.28);
    ctx.strokeStyle = `rgba(251, 191, 36, ${(0.35 + 0.4 * prog).toFixed(2)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cyGround, ringR, 0, Math.PI * 2);
    ctx.stroke();

    const boxSize = T * 0.58;
    const by = cyGround - dropH;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.32)';
    ctx.beginPath();
    ctx.ellipse(cx, cyGround + T * 0.1, T * (0.16 + 0.14 * prog), T * 0.075, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f59e0b';
    roundRectPath(ctx, cx - boxSize / 2, by - boxSize / 2, boxSize, boxSize, T * 0.16);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    roundRectPath(ctx, cx - boxSize / 2 + 1.5, by - boxSize / 2 + 1.5, boxSize - 3, boxSize * 0.38, T * 0.12);
    ctx.fill();
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = 1.4;
    roundRectPath(ctx, cx - boxSize / 2, by - boxSize / 2, boxSize, boxSize, T * 0.16);
    ctx.stroke();

    ctx.fillStyle = '#451a03';
    ctx.font = `900 ${Math.max(10, Math.floor(T * 0.36))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', cx, by + 1);

    if (prog < 0.9) {
      ctx.fillStyle = 'rgba(254, 249, 195, 0.82)';
      ctx.beginPath();
      ctx.arc(cx, by - boxSize * 0.58 + Math.sin(tSec * 8) * 1.4, T * 0.32, Math.PI, 0);
      ctx.fill();
    }
  }

  // Bombe Fantôme en chute libre
  function drawThrownBomb(ctx, tb, T) {
    const p = Math.max(0, Math.min(1, tb.progress));
    const tx = (tb.tx + 0.5) * T;
    const ty = (tb.ty + 0.5) * T;

    const outerR = T * (0.56 - 0.18 * p);
    ctx.fillStyle = `rgba(56, 189, 248, ${(0.08 + p * 0.16).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(tx, ty, T * 0.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(125, 211, 252, ${(0.45 + p * 0.5).toFixed(2)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(tx, ty, outerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = `rgba(56, 189, 248, ${(0.06 + p * 0.08).toFixed(2)})`;
    for (const d of DIRS) {
      for (let s = 1; s <= (tb.range || 2); s++) {
        const cx = tb.tx + d.dx * s;
        const cy = tb.ty + d.dy * s;
        if (cx < 0 || cy < 0 || cx >= engine.cols || cy >= engine.rows) break;
        const cell = engine.grid[cy][cx];
        if (cell === TILE_HARD || cell === TILE_PRESSURE) break;
        roundRectPath(ctx, cx * T + T * 0.15, cy * T + T * 0.15, T * 0.7, T * 0.7, T * 0.16);
        ctx.fill();
        if (cell === TILE_SOFT) break;
      }
    }

    const dropY = ty - (1 - p * p) * T * 2.7;
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.arc(tx, dropY, T * 0.23, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(tx - T * 0.06, dropY - T * 0.06, T * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawParticlesAndText(ctx, T, isVisPosFn = null) {
    if (engine.particles.length > 0) {
      for (const pt of engine.particles) {
        if (isVisPosFn && !isVisPosFn(pt.x, pt.y)) continue;
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife) * 0.85;
        ctx.fillStyle = pt.color;
        const r = Math.max(1.4, pt.size * T * 0.52);
        ctx.beginPath();
        ctx.arc(pt.x * T, pt.y * T, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    if (engine.confetti.length > 0) {
      for (const c of engine.confetti) {
        if (isVisPosFn && !isVisPosFn(c.x, c.y)) continue;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, c.life / 0.5));
        ctx.translate(c.x * T, c.y * T);
        ctx.rotate(c.rot);
        ctx.fillStyle = c.color;
        ctx.fillRect(-T * 0.1, -T * 0.045, T * 0.2, T * 0.09);
        ctx.restore();
      }
    }

    if (engine.floatingTexts.length > 0) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const fontSize = Math.max(9, Math.min(13, Math.floor(T * 0.30)));
      ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.lineWidth = 2.8;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.8)';
      for (const ft of engine.floatingTexts) {
        if (isVisPosFn && !isVisPosFn(ft.x, ft.y)) continue;
        ctx.globalAlpha = Math.min(1, ft.life / 0.3);
        const fx = ft.x * T;
        const fy = ft.y * T;
        ctx.strokeText(ft.text, fx, fy);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, fx, fy);
      }
      ctx.globalAlpha = 1;
    }
  }

  return {
    roundRectPath,
    drawScorches,
    drawBombRangeHints,
    drawFireTrails,
    drawSmokeZones,
    drawAirdrop,
    drawThrownBomb,
    drawParticlesAndText
  };
})();
