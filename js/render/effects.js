'use strict';

// =========================================================================
// EFFETS VISUELS CANVAS : BRÛLURES, LARGAGES, BOMBES LANCÉES, CONFETTIS
// =========================================================================

const RenderEffects = (() => {
  function drawScorches(ctx, T) {
    for (const sc of engine.scorches) {
      if (engine.grid[sc.ty] && engine.grid[sc.ty][sc.tx] !== TILE_EMPTY) continue;
      const alpha = Math.min(0.45, (sc.life / sc.maxLife) * 0.48);
      ctx.fillStyle = `rgba(15, 23, 42, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(sc.tx * T + T * 0.5, sc.ty * T + T * 0.52, T * 0.38, T * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBombRangeHint(ctx, b, T, tSec) {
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
      ctx.fillRect(c.tx * T + 2, c.ty * T + 2, T - 4, T - 4);
      ctx.strokeRect(c.tx * T + 2.5, c.ty * T + 2.5, T - 5, T - 5);
    }
  }

  function drawAirdrop(ctx, ad, T, tSec) {
    const px = ad.tx * T;
    const py = ad.ty * T;
    const prog = Math.max(0, Math.min(1, ad.progress));
    const dropH = (1 - prog) * T * 3.8;

    const pulse = 0.35 + 0.25 * Math.sin(tSec * 14);
    ctx.strokeStyle = `rgba(251, 191, 36, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px + T * 0.5, py + T * 0.5, T * (0.28 + 0.16 * (1 - prog)), 0, Math.PI * 2);
    ctx.stroke();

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

  function drawThrownBomb(ctx, tb, T) {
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

  function drawParticlesAndText(ctx, T) {
    for (const pt of engine.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      const s = pt.size * T;
      ctx.fillRect(pt.x * T - s / 2, pt.y * T - s / 2, s, s);
    }
    ctx.globalAlpha = 1;

    for (const c of engine.confetti) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, c.life / 0.5));
      ctx.translate(c.x * T, c.y * T);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.fillRect(-T * 0.12, -T * 0.06, T * 0.24, T * 0.12);
      ctx.restore();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.max(10, Math.floor(T * 0.42))}px sans-serif`;
    for (const ft of engine.floatingTexts) {
      ctx.globalAlpha = Math.min(1, ft.life / 0.35);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(ft.text, ft.x * T, ft.y * T);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x * T, ft.y * T);
    }
    ctx.globalAlpha = 1;
  }

  return { drawScorches, drawBombRangeHint, drawAirdrop, drawThrownBomb, drawParticlesAndText };
})();
