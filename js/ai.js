'use strict';

// =========================================================================
// INTELLIGENCE ARTIFICIELLE (BOTS ARÈNE + CHARIOT VENGEANCE + DÉTONATEUR)
// =========================================================================

const BombermanAI = (() => {
  function buildDangerMap(engine) {
    const danger = Array.from({ length: engine.rows }, () => new Uint8Array(engine.cols));
    for (const f of engine.flames) if (danger[f.ty]) danger[f.ty][f.tx] = 2;
    for (const fb of engine.fallingBlocks) if (danger[fb.y]) danger[fb.y][fb.x] = 2;

    for (const b of engine.bombs) {
      const bx = b.tx;
      const by = b.ty;
      if (danger[by]) danger[by][bx] = 2;
      for (const d of DIRS) {
        for (let s = 1; s <= b.range; s++) {
          const nx = bx + d.dx * s;
          const ny = by + d.dy * s;
          if (nx < 0 || ny < 0 || nx >= engine.cols || ny >= engine.rows) break;
          const cell = engine.grid[ny][nx];
          if (cell === TILE_HARD || cell === TILE_PRESSURE) break;
          danger[ny][nx] = 1;
          if (cell === TILE_SOFT) break;
        }
      }
    }
    return danger;
  }

  function canEscapeBombAt(engine, p, bx, by, baseDanger) {
    const simDanger = baseDanger.map((row) => Uint8Array.from(row));
    simDanger[by][bx] = 1;
    const range = engine.getEffectiveRange(p);
    for (const d of DIRS) {
      for (let s = 1; s <= range; s++) {
        const nx = bx + d.dx * s;
        const ny = by + d.dy * s;
        if (nx < 0 || ny < 0 || nx >= engine.cols || ny >= engine.rows) break;
        const cell = engine.grid[ny][nx];
        if (cell === TILE_HARD || cell === TILE_PRESSURE) break;
        simDanger[ny][nx] = 1;
        if (cell === TILE_SOFT) break;
      }
    }

    const visited = new Set([`${bx},${by}`]);
    const q = [{ x: bx, y: by, dist: 0 }];
    while (q.length > 0) {
      const c = q.shift();
      if (c.dist > 5) break;
      if (simDanger[c.y][c.x] === 0) return true;
      for (const d of DIRS) {
        const nx = c.x + d.dx;
        const ny = c.y + d.dy;
        const k = `${nx},${ny}`;
        if (visited.has(k) || engine.isTileSolidForWalk(nx, ny, p) || baseDanger[ny][nx] === 2) continue;
        visited.add(k);
        q.push({ x: nx, y: ny, dist: c.dist + 1 });
      }
    }
    return false;
  }

  function computeInput(engine, p) {
    const out = emptyInput();
    if (!p.alive) return out;

    const danger = buildDangerMap(engine);
    const tx = Math.floor(p.x);
    const ty = Math.floor(p.y);
    const diff = engine.config.aiDifficulty;
    const reactionInterval = diff === 'hard' ? 0.08 : (diff === 'normal' ? 0.16 : 0.28);

    const reachedGoal = !p.aiGoal || (
      Math.abs(p.aiGoal.x + 0.5 - p.x) < 0.12 &&
      Math.abs(p.aiGoal.y + 0.5 - p.y) < 0.12
    );
    p.aiDecisionTimer -= FIXED_DT;
    if (p.aiDecisionTimer <= 0 || reachedGoal) {
      p.aiDecisionTimer = reactionInterval;
      p.aiWantBomb = false;

      const visited = new Set([`${tx},${ty}`]);
      const queue = [{ x: tx, y: ty, firstStep: null, dist: 0 }];
      let bestSafe = null;
      let bestItem = null;
      let bestAttack = null;

      while (queue.length > 0) {
        const cur = queue.shift();
        if (cur.dist > 12) break;

        const isSafe = danger[cur.y][cur.x] === 0;
        if (isSafe && !bestSafe) bestSafe = cur;

        if (isSafe && !bestItem) {
          const it = engine.items.find((item) => item.tx === cur.x && item.ty === cur.y && item.type !== 'skull');
          if (it) bestItem = cur;
        }

        if (isSafe && !bestAttack && cur.dist <= 6) {
          const nearSoft = DIRS.some((d) => engine.grid[cur.y + d.dy] && engine.grid[cur.y + d.dy][cur.x + d.dx] === TILE_SOFT);
          const nearEnemy = engine.players.some(
            (o) => o.alive && o.id !== p.id && Math.hypot(o.x - (cur.x + 0.5), o.y - (cur.y + 0.5)) <= (engine.getEffectiveRange(p) + 0.5)
          );
          if (nearEnemy || nearSoft) bestAttack = cur;
        }

        for (const d of DIRS) {
          const nx = cur.x + d.dx;
          const ny = cur.y + d.dy;
          const key = `${nx},${ny}`;
          if (visited.has(key) || engine.isTileSolidForWalk(nx, ny, p) || danger[ny][nx] === 2) continue;
          if (danger[ty][tx] === 0 && danger[ny][nx] === 1) continue;
          visited.add(key);
          queue.push({ x: nx, y: ny, firstStep: cur.firstStep || d, dist: cur.dist + 1 });
        }
      }

      if (danger[ty][tx] > 0) {
        p.aiGoal = bestSafe
          ? { x: tx + (bestSafe.firstStep ? bestSafe.firstStep.dx : 0), y: ty + (bestSafe.firstStep ? bestSafe.firstStep.dy : 0) }
          : null;
      } else if (bestItem && bestItem.firstStep) {
        p.aiGoal = { x: tx + bestItem.firstStep.dx, y: ty + bestItem.firstStep.dy };
      } else if (bestAttack) {
        if (bestAttack.dist === 0) {
          if (canEscapeBombAt(engine, p, tx, ty, danger)) p.aiWantBomb = true;
          p.aiGoal = null;
        } else if (bestAttack.firstStep) {
          p.aiGoal = { x: tx + bestAttack.firstStep.dx, y: ty + bestAttack.firstStep.dy };
        }
      } else {
        const openDirs = DIRS.filter(
          (d) => !engine.isTileSolidForWalk(tx + d.dx, ty + d.dy, p) && danger[ty + d.dy][tx + d.dx] === 0
        );
        if (openDirs.length > 0) {
          const pick = openDirs[Math.floor(engine.rng() * openDirs.length)];
          p.aiGoal = { x: tx + pick.dx, y: ty + pick.dy };
        }
      }
    }

    if (p.aiWantBomb && engine.countActiveBombs(p.id) < p.maxBombs) {
      out.btnA = true;
      p.aiWantBomb = false;
    }

    if (p.hasRemote && danger[ty][tx] === 0) {
      const ready = engine.bombs.some((b) => b.ownerId === p.id && b.isRemote && b.fuse < 7.2);
      if (ready) out.btnB = true;
    }

    const goalX = p.aiGoal ? p.aiGoal.x : tx;
    const goalY = p.aiGoal ? p.aiGoal.y : ty;
    const targetX = goalX + 0.5;
    const targetY = goalY + 0.5;
    if (Math.abs(targetX - p.x) > 0.06) out.dx = Math.sign(targetX - p.x);
    else if (Math.abs(targetY - p.y) > 0.06) out.dy = Math.sign(targetY - p.y);

    return out;
  }

  function computeRevengeInput(engine, p) {
    const out = emptyInput();
    // Cherche le joueur vivant le plus proche pour une frappe précise
    let target = null;
    let bestD = Infinity;
    for (const pl of engine.players) {
      if (!pl.alive) continue;
      const d = Math.hypot(pl.x - p.x, pl.y - p.y);
      if (d < bestD) { bestD = d; target = pl; }
    }
    if (!target) return out;
    const dx = target.x - p.x;
    const dy = target.y - p.y;
    if (bestD > 0.45) {
      out.dx = dx / bestD;
      out.dy = dy / bestD;
    }
    if (bestD < 1.1 && p.revengeCooldown <= 0) {
      out.btnA = true;
    }
    return out;
  }

  return { computeInput, computeRevengeInput };
})();
