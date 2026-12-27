'use strict';

// =========================================================================
// EFFETS VISUELS MODERNES & ÉPURÉS (DÉDUPLIQUÉS, LISIBLES, SANS BRUIT)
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
    for (const sc of engine.scorches) {
      if (engine.grid[sc.ty] && engine.grid[sc.ty][sc.tx] !== TILE_EMPTY) continue;
      if (isVisTileFn && !isVisTileFn(sc.tx, sc.ty)) continue;
      const alpha = Math.min(0.22, (sc.life / sc.maxLife) * 0.24);
      ctx.fillStyle = `rgba(2, 6, 23, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(sc.tx * T + T * 0.5, sc.ty * T + T * 0.52, T * 0.34, T * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Déduplique les cases menacées entre toutes les bombes (masquées si dans une zone de smoke hors-joueur)
  function drawBombRangeHints(ctx, T, tSec, isObscuredFn = null) {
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
        const key = `${tx},${ty}`;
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
    for (const cell of dangerMap.values()) {
      const px = cell.x * T;
      const py = cell.y * T;
      const pad = Math.max(2, T * 0.08);
      const w = T - pad * 2;
      if (cell.isRemote) {
        ctx.fillStyle = 'rgba(163, 230, 53, 0.12)';
        ctx.strokeStyle = 'rgba(163, 230, 53, 0.35)';
      } else if (cell.isRevenge) {
        const a = (0.14 + cell.urgency * 0.22) * pulse;
        ctx.fillStyle = `rgba(56, 189, 248, ${a.toFixed(2)})`;
        ctx.strokeStyle = `rgba(125, 211, 252, ${(a + 0.18).toFixed(2)})`;
      } else if (cell.isNapalm) {
        const a = (0.16 + cell.urgency * 0.26) * pulse;
        ctx.fillStyle = `rgba(255, 77, 46, ${a.toFixed(2)})`;
        ctx.strokeStyle = `rgba(255, 160, 80, ${(a + 0.18).toFixed(2)})`;
      } else {
        const a = (0.12 + cell.urgency * 0.24) * pulse;
        ctx.fillStyle = `rgba(244, 63, 94, ${a.toFixed(2)})`;
        ctx.strokeStyle = `rgba(251, 113, 133, ${(a + 0.14).toFixed(2)})`;
      }
      ctx.lineWidth = 1;
      roundRectPath(ctx, px + pad, py + pad, w, w, Math.max(3, T * 0.16));
      ctx.fill();
      ctx.stroke();
    }
  }

  // Traînées de feu Napalm (mortelles jusqu'aux 0.45 dernières secondes)
  function drawFireTrails(ctx, T, tSec, isVisTileFn = null) {
    if (!engine.fireTrails || engine.fireTrails.length === 0) return;
    for (const tr of engine.fireTrails) {
      if (isVisTileFn && !isVisTileFn(tr.tx, tr.ty)) continue;
      const px = tr.tx * T;
      const py = tr.ty * T;
      const lethal = tr.timer > 0.45;
      const fade = lethal ? 1 : Math.max(0, tr.timer / 0.45);
      const flick = 0.85 + 0.15 * Math.sin(tSec * 16 + tr.tx * 2.1 + tr.ty * 3.7);

      ctx.save();
      ctx.globalAlpha = fade * 0.9;
      // Lit de braises cramoisies
      const pad = T * 0.1;
      ctx.fillStyle = '#b91c1c';
      roundRectPath(ctx, px + pad, py + pad, T - pad * 2, T - pad * 2, T * 0.22);
      ctx.fill();

      // Flammes vacillantes
      ctx.fillStyle = '#ff5722';
      const p2 = T * (0.18 + (1 - flick) * 0.12);
      roundRectPath(ctx, px + p2, py + p2, T - p2 * 2, T - p2 * 2, T * 0.2);
      ctx.fill();

      // Cœur jaune vif si toujours mortel
      if (lethal) {
        ctx.fillStyle = '#fde047';
        const r = T * (0.16 * flick);
        ctx.beginPath();
        ctx.arc(px + T * 0.5 + Math.sin(tSec * 11 + tr.tx) * T * 0.08, py + T * 0.48 + Math.cos(tSec * 13 + tr.ty) * T * 0.08, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Zones de Smoke temporaires : opaques vues de l'extérieur, translucides quand tu es dedans !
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
        // À l'intérieur : brouillard très léger + bordure pointillée nette -> tu vois TOUT !
        ctx.globalAlpha = env * 0.16;
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = env * 0.65;
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        // À l'extérieur : nuage de fumée dense & stylisé masquant bombes et joueurs dedans
        ctx.globalAlpha = env * 0.94;
        const grad = ctx.createRadialGradient(cx, cy, r * 0.25, cx, cy, r * 1.04);
        grad.addColorStop(0, '#3b4558');
        grad.addColorStop(0.75, '#2b3342');
        grad.addColorStop(1, 'rgba(30, 38, 52, 0.72)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();

        // Volutes douces animées autour du bord du nuage
        ctx.fillStyle = 'rgba(148, 163, 184, 0.24)';
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2 + tSec * 0.28 + z.id;
          const px = cx + Math.cos(ang) * r * 0.62;
          const py = cy + Math.sin(ang) * r * 0.62;
          ctx.beginPath();
          ctx.arc(px, py, r * 0.34, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.strokeStyle = 'rgba(203, 213, 225, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawAirdrop(ctx, ad, T, tSec) {
    const px = ad.tx * T;
    const py = ad.ty * T;
    const cx = px + T * 0.5;
    const cyGround = py + T * 0.5;
    const prog = Math.max(0, Math.min(1, ad.progress));
    const dropH = (1 - prog * prog) * T * 3.4;

    // Anneau cible fin et net
    const ringR = T * (0.22 + (1 - prog) * 0.28);
    ctx.strokeStyle = `rgba(251, 191, 36, ${(0.35 + 0.35 * prog).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cyGround, ringR, 0, Math.PI * 2);
    ctx.stroke();

    const boxSize = T * 0.62;
    const by = cyGround - dropH;
    // Ombre au sol
    ctx.fillStyle = 'rgba(2, 6, 23, 0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, cyGround + T * 0.12, T * (0.18 + 0.12 * prog), T * 0.08, 0, 0, Math.PI * 2);
    ctx.fill();

    // Caisse dorée moderne
    ctx.fillStyle = '#f59e0b';
    roundRectPath(ctx, cx - boxSize / 2, by - boxSize / 2, boxSize, boxSize, T * 0.16);
    ctx.fill();
    ctx.strokeStyle = '#fef3c7';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = '#451a03';
    ctx.font = `900 ${Math.max(10, Math.floor(T * 0.38))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', cx, by + 1);

    if (prog < 0.9) {
      ctx.fillStyle = 'rgba(254, 249, 195, 0.85)';
      ctx.beginPath();
      ctx.arc(cx, by - boxSize * 0.58 + Math.sin(tSec * 8) * 1.5, T * 0.34, Math.PI, 0);
      ctx.fill();
    }
  }

  // Bombe Fantôme en chute libre avec télégraphe ultra lisible
  function drawThrownBomb(ctx, tb, T) {
    const p = Math.max(0, Math.min(1, tb.progress));
    const tx = (tb.tx + 0.5) * T;
    const ty = (tb.ty + 0.5) * T;

    // Anneau télégraphe qui se resserre exactement sur la case d'impact
    const outerR = T * (0.58 - 0.2 * p);
    ctx.fillStyle = `rgba(56, 189, 248, ${(0.08 + p * 0.18).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(tx, ty, T * 0.42, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(125, 211, 252, ${(0.45 + p * 0.5).toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tx, ty, outerR, 0, Math.PI * 2);
    ctx.stroke();

    // Croix fine de prévisualisation d'impact (portée 2)
    ctx.fillStyle = `rgba(56, 189, 248, ${(0.07 + p * 0.08).toFixed(2)})`;
    for (const d of DIRS) {
      for (let s = 1; s <= (tb.range || 2); s++) {
        const cx = tb.tx + d.dx * s;
        const cy = tb.ty + d.dy * s;
        if (cx < 0 || cy < 0 || cx >= engine.cols || cy >= engine.rows) break;
        const cell = engine.grid[cy][cx];
        if (cell === TILE_HARD || cell === TILE_PRESSURE) break;
        roundRectPath(ctx, cx * T + T * 0.14, cy * T + T * 0.14, T * 0.72, T * 0.72, T * 0.14);
        ctx.fill();
        if (cell === TILE_SOFT) break;
      }
    }

    // Orbe spectrale qui descend depuis le fantôme
    const dropY = ty - (1 - p * p) * T * 2.8;
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.arc(tx, dropY, T * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  function drawParticlesAndText(ctx, T, isVisPosFn = null) {
    for (const pt of engine.particles) {
      if (isVisPosFn && !isVisPosFn(pt.x, pt.y)) continue;
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife) * 0.85;
      ctx.fillStyle = pt.color;
      const r = Math.max(1.5, pt.size * T * 0.55);
      ctx.beginPath();
      ctx.arc(pt.x * T, pt.y * T, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const c of engine.confetti) {
      if (isVisPosFn && !isVisPosFn(c.x, c.y)) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, c.life / 0.5));
      ctx.translate(c.x * T, c.y * T);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-T * 0.1, -T * 0.05, T * 0.2, T * 0.1);
      ctx.restore();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = Math.max(10, Math.floor(T * 0.34));
    ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
    for (const ft of engine.floatingTexts) {
      if (isVisPosFn && !isVisPosFn(ft.x, ft.y)) continue;
      const alpha = Math.min(1, ft.life / 0.3);
      ctx.globalAlpha = alpha;
      const fx = ft.x * T;
      const fy = ft.y * T;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(2, 6, 23, 0.82)';
      ctx.strokeText(ft.text, fx, fy);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, fx, fy);
    }
    ctx.globalAlpha = 1;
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
