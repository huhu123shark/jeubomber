'use strict';

// =========================================================================
// GÉNÉRATION DES CARTES, SPAWNS, BONUS & SPIRALE DE MORT SUBITE
// =========================================================================

const MapGen = (() => {
  function makeOdd(n) {
    const v = Math.max(5, Math.floor(n));
    return v % 2 === 0 ? v + 1 : v;
  }

  function getMapSize(count) {
    const n = Math.max(2, Math.min(BM.MAX_MULTI_PLAYERS, Math.floor(count) || 2));
    return {
      cols: makeOdd(Math.max(15, Math.ceil(Math.sqrt(n) * 5.6) + 5)),
      rows: makeOdd(Math.max(11, Math.ceil(Math.sqrt(n) * 4.4) + 3))
    };
  }

  function getSpawnPoints(cols, rows, count) {
    const cands = [];
    for (let x = 1; x <= cols - 2; x += 2) cands.push({ x, y: 1 });
    for (let y = 3; y <= rows - 2; y += 2) cands.push({ x: cols - 2, y });
    for (let x = cols - 4; x >= 1; x -= 2) cands.push({ x, y: rows - 2 });
    for (let y = rows - 4; y >= 3; y -= 2) cands.push({ x: 1, y });
    for (let y = 3; y <= rows - 4; y += 2) {
      for (let x = 3; x <= cols - 4; x += 2) cands.push({ x, y });
    }

    const n = Math.min(count, cands.length);
    const picks = [];
    const used = new Uint8Array(cands.length);
    const minDists = new Float64Array(cands.length);
    minDists.fill(Infinity);

    if (n > 0) {
      picks.push(cands[0]);
      used[0] = 1;
      for (let i = 1; i < cands.length; i++) {
        minDists[i] = Math.abs(cands[i].x - cands[0].x) + Math.abs(cands[i].y - cands[0].y);
      }
    }
    while (picks.length < n) {
      let bestIdx = -1;
      let bestDist = -1;
      for (let i = 0; i < cands.length; i++) {
        if (used[i]) continue;
        if (minDists[i] > bestDist) {
          bestDist = minDists[i];
          bestIdx = i;
        }
      }
      if (bestIdx < 0) break;
      used[bestIdx] = 1;
      const p = cands[bestIdx];
      picks.push(p);
      for (let i = 0; i < cands.length; i++) {
        if (used[i]) continue;
        const d = Math.abs(cands[i].x - p.x) + Math.abs(cands[i].y - p.y);
        if (d < minDists[i]) minDists[i] = d;
      }
    }

    const out = picks.map((p) => ({ ...p }));
    for (let i = picks.length; i < count; i++) out.push({ ...cands[i % cands.length] });
    return out;
  }

  function buildItemDeck(softCount, rng, enableSkulls, mutator = 'none') {
    const ratio = mutator === 'loot_rain' ? 0.68 : 0.54;
    const total = Math.min(softCount, Math.max(5, Math.round(softCount * ratio)));
    const deck = [];
    for (let i = 0; i < total; i++) {
      const r = rng();
      if (r < 0.28) deck.push('bomb_up');
      else if (r < 0.54) deck.push('range_up');
      else if (r < 0.74) deck.push('speed_up');
      else if (r < 0.83) deck.push('shield');
      else if (r < 0.90) deck.push('remote');
      else if (r < 0.94) deck.push('napalm');
      else deck.push(enableSkulls ? 'skull' : 'speed_up');
    }
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp;
    }
    return deck;
  }

  function buildSuddenDeathSpiral(cols, rows, rng = null) {
    const seq = [];
    let left = 1;
    let right = cols - 2;
    let top = 1;
    let bottom = rows - 2;
    while (left <= right && top <= bottom) {
      for (let x = left; x <= right; x++) seq.push({ x, y: top });
      top++;
      for (let y = top; y <= bottom; y++) seq.push({ x: right, y });
      right--;
      if (top <= bottom) {
        for (let x = right; x >= left; x--) seq.push({ x, y: bottom });
        bottom--;
      }
      if (left <= right) {
        for (let y = bottom; y >= top; y--) seq.push({ x: left, y });
        left++;
      }
    }
    // Parfois inverser le sens de la spirale pour plus de variété
    if (rng && rng() < 0.35) {
      for (let i = 0; i < Math.min(seq.length, cols * 2); i++) {
        const j = i + Math.floor(rng() * 3);
        if (j < seq.length) {
          const t = seq[i]; seq[i] = seq[j]; seq[j] = t;
        }
      }
    }
    return seq.map((c) => [c]);
  }

  function generateArena(cols, rows, count, config, rng, effectiveMap = null, mutator = 'none') {
    const grid = Array.from({ length: rows }, () => new Array(cols).fill(TILE_EMPTY));
    const hiddenItems = Array.from({ length: rows }, () => new Array(cols).fill(null));
    const mapType = effectiveMap || (config.mapType && config.mapType !== 'random_pick' ? config.mapType : rollRandomMap(rng));
    const cx = Math.floor(cols / 2);
    const cy = Math.floor(rows / 2);

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (x === 0 || x === cols - 1 || y === 0 || y === rows - 1) {
          grid[y][x] = TILE_HARD;
          continue;
        }
        if (mapType === 'classic' || mapType === 'ice' || mapType === 'blackout') {
          if (x % 2 === 0 && y % 2 === 0) grid[y][x] = TILE_HARD;
        } else if (mapType === 'open') {
          if (x % 4 === 0 && y % 4 === 0) grid[y][x] = TILE_HARD;
        } else if (mapType === 'cross') {
          const onCross = (x === cx || y === cy) && Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2;
          const cornerPillar = (x % 2 === 0 && y % 2 === 0) && (Math.abs(x - cx) > 2 || Math.abs(y - cy) > 2);
          if (onCross || cornerPillar) grid[y][x] = TILE_HARD;
        }
      }
    }

    const spawns = getSpawnPoints(cols, rows, count);
    if (config.randomPositions) {
      for (let i = spawns.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = spawns[i]; spawns[i] = spawns[j]; spawns[j] = tmp;
      }
    }

    const safeSet = new Set();
    const hardSafeSet = new Set();
    for (const sp of spawns) {
      safeSet.add(`${sp.x},${sp.y}`);
      hardSafeSet.add(`${sp.x},${sp.y}`);
      for (const d of DIRS) {
        const ax = sp.x + d.dx;
        const ay = sp.y + d.dy;
        if (ax > 0 && ax < cols - 1 && ay > 0 && ay < rows - 1 && grid[ay][ax] === TILE_EMPTY) {
          safeSet.add(`${ax},${ay}`);
          hardSafeSet.add(`${ax},${ay}`);
          // Empêcher les murs indestructibles juste derrière la case de sortie du spawn
          const bx = ax + d.dx;
          const by = ay + d.dy;
          if (bx > 0 && bx < cols - 1 && by > 0 && by < rows - 1) hardSafeSet.add(`${bx},${by}`);
        }
      }
      // Diagonales immédiates protégées contre les murs indestructibles (angle L garanti pour esquiver)
      for (const dx of [-1, 1]) {
        for (const dy of [-1, 1]) {
          const cx = sp.x + dx;
          const cy = sp.y + dy;
          if (cx > 0 && cx < cols - 1 && cy > 0 && cy < rows - 1) hardSafeSet.add(`${cx},${cy}`);
        }
      }
    }

    if (mapType === 'random') {
      const hardProb = 0.14 + rng() * 0.10;
      for (let y = 1; y < rows - 1; y++) {
        for (let x = 1; x < cols - 1; x++) {
          if (grid[y][x] !== TILE_EMPTY || hardSafeSet.has(`${x},${y}`)) continue;
          if (rng() < hardProb) grid[y][x] = TILE_HARD;
        }
      }
    }

    // Garantir que chaque spawn dispose d'un coude en L libre (jamais enfermé ni en ligne droite)
    ensureSpawnSafeLPocket(grid, spawns, cols, rows, safeSet);

    // Garantir par BFS que 100% des spawns sont connectés entre eux (aucun joueur enfermé)
    ensureSpawnsConnected(grid, spawns, cols, rows);

    // Supprimer les poches isolées de cases vides entourées de murs indestructibles
    pruneIsolatedPockets(grid, spawns, cols, rows);

    // Re-vérifier qu'aucune case de safeSet n'a été remplie
    for (const key of safeSet) {
      const [sx, sy] = key.split(',').map(Number);
      if (inBoundsInner(sx, sy, cols, rows)) grid[sy][sx] = TILE_EMPTY;
    }

    // Densité légèrement variée à chaque manche pour éviter la répétition
    const baseDensity = mapType === 'open' ? 0.56 : (mapType === 'blackout' ? 0.50 : (mapType === 'ice' ? 0.60 : 0.68));
    const softDensity = baseDensity + (rng() - 0.5) * 0.16;
    const softCoords = [];
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        if (grid[y][x] !== TILE_EMPTY || safeSet.has(`${x},${y}`)) continue;
        if (rng() < softDensity) {
          grid[y][x] = TILE_SOFT;
          softCoords.push({ x, y });
        }
      }
    }

    const deck = buildItemDeck(softCoords.length, rng, !!config.enableSkulls, mutator);
    for (let i = softCoords.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = softCoords[i]; softCoords[i] = softCoords[j]; softCoords[j] = tmp;
    }
    for (let i = 0; i < deck.length; i++) {
      hiddenItems[softCoords[i].y][softCoords[i].x] = deck[i];
    }

    return {
      grid,
      hiddenItems,
      spawns,
      mapType,
      suddenDeathQueue: buildSuddenDeathSpiral(cols, rows, rng)
    };
  }

  function inBoundsInner(x, y, cols, rows) {
    return x > 0 && y > 0 && x < cols - 1 && y < rows - 1;
  }

  function ensureSpawnSafeLPocket(grid, spawns, cols, rows, safeSet) {
    const horiz = [{ dx: -1, dy: 0 }, { dx: 1, dy: 0 }];
    const vert  = [{ dx: 0, dy: -1 }, { dx: 0, dy: 1 }];

    for (const sp of spawns) {
      grid[sp.y][sp.x] = TILE_EMPTY;
      safeSet.add(`${sp.x},${sp.y}`);

      // Protéger tous les voisins orthogonaux non-HARD immédiats
      const openH = [];
      const openV = [];
      for (const d of horiz) {
        const nx = sp.x + d.dx, ny = sp.y + d.dy;
        if (inBoundsInner(nx, ny, cols, rows) && grid[ny][nx] !== TILE_HARD) {
          openH.push({ x: nx, y: ny });
          safeSet.add(`${nx},${ny}`);
        }
      }
      for (const d of vert) {
        const nx = sp.x + d.dx, ny = sp.y + d.dy;
        if (inBoundsInner(nx, ny, cols, rows) && grid[ny][nx] !== TILE_HARD) {
          openV.push({ x: nx, y: ny });
          safeSet.add(`${nx},${ny}`);
        }
      }

      // Déjà un coude en L (1 voisin horizontal + 1 voisin vertical libres) : on peut toujours esquiver !
      if (openH.length >= 1 && openV.length >= 1) continue;

      // Sinon, vérifier si depuis un voisin ouvert on peut tourner à 90° (L décalé : sp -> A -> B)
      let foundL = false;
      const allOpen = [...openH, ...openV];
      for (const a of allOpen) {
        const isStepH = a.y === sp.y;
        const perp = isStepH ? vert : horiz;
        for (const d of perp) {
          const bx = a.x + d.dx, by = a.y + d.dy;
          if (inBoundsInner(bx, by, cols, rows) && grid[by][bx] !== TILE_HARD) {
            safeSet.add(`${a.x},${a.y}`);
            safeSet.add(`${bx},${by}`);
            foundL = true;
            break;
          }
        }
        if (foundL) break;
      }
      if (foundL) continue;

      // En dernier recours (spawn coincé dans un couloir droit ou un cul-de-sac), on creuse un vrai coude en L
      if (openH.length === 0) {
        for (const d of horiz) {
          const nx = sp.x + d.dx, ny = sp.y + d.dy;
          if (inBoundsInner(nx, ny, cols, rows)) {
            grid[ny][nx] = TILE_EMPTY;
            safeSet.add(`${nx},${ny}`);
            break;
          }
        }
      }
      if (openV.length === 0) {
        for (const d of vert) {
          const nx = sp.x + d.dx, ny = sp.y + d.dy;
          if (inBoundsInner(nx, ny, cols, rows)) {
            grid[ny][nx] = TILE_EMPTY;
            safeSet.add(`${nx},${ny}`);
            break;
          }
        }
      }
    }
  }

  function floodNonHard(grid, sx, sy, cols, rows) {
    const visited = new Set([`${sx},${sy}`]);
    const q = [{ x: sx, y: sy }];
    while (q.length > 0) {
      const cur = q.shift();
      for (const d of DIRS) {
        const nx = cur.x + d.dx;
        const ny = cur.y + d.dy;
        const k = `${nx},${ny}`;
        if (!inBoundsInner(nx, ny, cols, rows) || visited.has(k) || grid[ny][nx] === TILE_HARD) continue;
        visited.add(k);
        q.push({ x: nx, y: ny });
      }
    }
    return visited;
  }

  function carvePathTo(grid, from, to, cols, rows) {
    let x = from.x;
    let y = from.y;
    const stepX = to.x >= x ? 1 : -1;
    const stepY = to.y >= y ? 1 : -1;
    while (x !== to.x) {
      x += stepX;
      if (inBoundsInner(x, y, cols, rows) && grid[y][x] === TILE_HARD) grid[y][x] = TILE_EMPTY;
    }
    while (y !== to.y) {
      y += stepY;
      if (inBoundsInner(x, y, cols, rows) && grid[y][x] === TILE_HARD) grid[y][x] = TILE_EMPTY;
    }
  }

  function ensureSpawnsConnected(grid, spawns, cols, rows) {
    if (!spawns || spawns.length < 2) return;
    const root = spawns[0];
    let reachable = floodNonHard(grid, root.x, root.y, cols, rows);
    for (let i = 1; i < spawns.length; i++) {
      const sp = spawns[i];
      if (!reachable.has(`${sp.x},${sp.y}`)) {
        carvePathTo(grid, sp, root, cols, rows);
        reachable = floodNonHard(grid, root.x, root.y, cols, rows);
      }
    }
  }

  function pruneIsolatedPockets(grid, spawns, cols, rows) {
    if (!spawns || spawns.length === 0) return;
    const reachable = floodNonHard(grid, spawns[0].x, spawns[0].y, cols, rows);
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        if (grid[y][x] !== TILE_HARD && !reachable.has(`${x},${y}`)) {
          // Remplit en mur dur toute poche inaccessible pour éviter les bonus/zones mortes
          grid[y][x] = TILE_HARD;
        }
      }
    }
  }

  return { getMapSize, getSpawnPoints, generateArena };
})();
