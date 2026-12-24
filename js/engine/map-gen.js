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
    const ratio = mutator === 'loot_rain' ? 0.68 : 0.52;
    const total = Math.min(softCount, Math.max(5, Math.round(softCount * ratio)));
    const deck = [];
    for (let i = 0; i < total; i++) {
      const r = rng();
      if (r < 0.30) deck.push('bomb_up');
      else if (r < 0.58) deck.push('range_up');
      else if (r < 0.78) deck.push('speed_up');
      else if (r < 0.88) deck.push('shield');
      else if (r < 0.95) deck.push('remote');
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
        if (mapType === 'classic' || mapType === 'ice') {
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
    for (const sp of spawns) {
      safeSet.add(`${sp.x},${sp.y}`);
      for (const d of DIRS) {
        const ax = sp.x + d.dx;
        const ay = sp.y + d.dy;
        if (ax > 0 && ax < cols - 1 && ay > 0 && ay < rows - 1 && grid[ay][ax] === TILE_EMPTY) {
          safeSet.add(`${ax},${ay}`);
        }
      }
    }

    if (mapType === 'random') {
      const hardProb = 0.14 + rng() * 0.12;
      for (let y = 1; y < rows - 1; y++) {
        for (let x = 1; x < cols - 1; x++) {
          if (grid[y][x] !== TILE_EMPTY || safeSet.has(`${x},${y}`)) continue;
          if (rng() < hardProb) grid[y][x] = TILE_HARD;
        }
      }
    }

    // Densité légèrement variée à chaque manche pour éviter la répétition
    const baseDensity = mapType === 'open' ? 0.56 : (mapType === 'ice' ? 0.60 : 0.68);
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

  return { getMapSize, getSpawnPoints, generateArena };
})();
