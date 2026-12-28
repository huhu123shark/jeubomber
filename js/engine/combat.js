'use strict';

// =========================================================================
// COMBAT : BOMBES, DÉTONATEUR, EXPLOSIONS, LARGAGES, LOOT & KILLFEED
// =========================================================================

const Combat = (() => {
  function tryPlaceBomb(eng, p, tx, ty) {
    if (tx <= 0 || ty <= 0 || tx >= eng.cols - 1 || ty >= eng.rows - 1) return null;
    if (eng.grid[ty][tx] !== TILE_EMPTY) return null;
    if (eng.getBombAt(tx, ty)) return null;
    if (eng.countActiveBombs(p.id) >= p.maxBombs) return null;

    const passSet = new Set();
    const r = PlayerPhysics.PLAYER_RADIUS + 0.03;
    for (const pl of eng.players) {
      if (pl.alive && PlayerPhysics.circleOverlapsTile(pl.x, pl.y, r, tx, ty)) passSet.add(pl.id);
    }

    const isRemote = (p.remoteCharges || 0) > 0;
    const isNapalm = (p.napalmCharges || 0) > 0;
    if (isRemote) p.remoteCharges--;
    if (isNapalm) p.napalmCharges--;

    const baseFuse = eng.roundMutator === 'quick_fuse' ? 1.65 : 2.35;
    const fuseDur = isRemote ? 8.0 : baseFuse;
    const bomb = {
      id: eng.nextBombId++,
      ownerId: p.id,
      tx, ty,
      x: tx + 0.5,
      y: ty + 0.5,
      fuse: fuseDur,
      maxFuse: fuseDur,
      range: eng.getEffectiveRange(p),
      isRemote,
      isNapalm,
      isRevenge: false,
      passThroughPlayers: passSet
    };

    eng.bombs.push(bomb);
    eng.ensureStat(p.id).bombsPlaced++;
    sfx.playPlace();
    return bomb;
  }

  function detonateOldestRemote(eng, p) {
    let oldest = null;
    for (const b of eng.bombs) {
      if (b.ownerId === p.id && b.isRemote && (!oldest || b.id < oldest.id)) oldest = b;
    }
    if (oldest) {
      detonateBomb(eng, oldest);
      return true;
    }
    return false;
  }

  function throwRevengeBomb(eng, p) {
    // Trouver la case libre la plus proche sous le fantôme (rayon 1 si sur un bloc)
    const cx = Math.max(1, Math.min(eng.cols - 2, Math.floor(p.x)));
    const cy = Math.max(1, Math.min(eng.rows - 2, Math.floor(p.y)));
    let tx = cx;
    let ty = cy;
    const isValid = (x, y) => x >= 1 && y >= 1 && x <= eng.cols - 2 && y <= eng.rows - 2 && eng.grid[y][x] === TILE_EMPTY && !eng.getBombAt(x, y);

    if (!isValid(tx, ty)) {
      let found = false;
      for (let r = 1; r <= 2 && !found; r++) {
        for (let dy = -r; dy <= r && !found; dy++) {
          for (let dx = -r; dx <= r && !found; dx++) {
            if (isValid(cx + dx, cy + dy)) {
              tx = cx + dx; ty = cy + dy; found = true;
            }
          }
        }
      }
      if (!found) return;
    }

    const gStats = eng.getGhostStats();
    p.revengeMaxCd = gStats.cooldown;
    p.revengeCooldown = gStats.cooldown;
    eng.thrownBombs.push({
      id: eng.nextBombId++,
      ownerId: p.id,
      sx: p.x, sy: p.y, tx, ty,
      progress: 0,
      dropDuration: gStats.dropDuration,
      fuse: gStats.fuse,
      range: gStats.range
    });
    sfx.playThrow();
  }

  function updateThrownBombs(eng, dt) {
    for (let i = eng.thrownBombs.length - 1; i >= 0; i--) {
      const tb = eng.thrownBombs[i];
      const dur = tb.dropDuration || 0.75;
      tb.progress += dt / dur;
      if (tb.progress >= 1) {
        eng.thrownBombs.splice(i, 1);
        if (eng.grid[tb.ty][tb.tx] === TILE_EMPTY && !eng.getBombAt(tb.tx, tb.ty)) {
          const passSet = new Set();
          const r = PlayerPhysics.PLAYER_RADIUS + 0.03;
          for (const pl of eng.players) {
            if (pl.alive && PlayerPhysics.circleOverlapsTile(pl.x, pl.y, r, tb.tx, tb.ty)) passSet.add(pl.id);
          }
          const fuse = tb.fuse || 1.35;
          eng.bombs.push({
            id: tb.id, ownerId: tb.ownerId, tx: tb.tx, ty: tb.ty,
            x: tb.tx + 0.5, y: tb.ty + 0.5,
            fuse, maxFuse: fuse, range: tb.range || 1,
            isRemote: false, isRevenge: true,
            passThroughPlayers: passSet
          });
          sfx.playBounce();
        }
      }
    }
  }

  function updateBombs(eng, dt) {
    const toDetonate = [];
    for (const b of eng.bombs) {
      b.fuse -= dt;
      if (b.fuse <= 0) toDetonate.push(b);
    }
    for (const b of toDetonate) {
      if (eng.bombs.includes(b)) detonateBomb(eng, b);
    }
  }

  function detonateBomb(eng, bomb) {
    const idx = eng.bombs.indexOf(bomb);
    if (idx === -1) return;
    eng.bombs.splice(idx, 1);

    const mapSpan = Math.min(eng.cols, eng.rows) - 2;
    const isNuke = bomb.range >= mapSpan;
    sfx.playExplode(isNuke);

    if (isNuke) {
      eng.triggerImpact(0.035, 0.14, 4.5);
      eng.pushKillFeed('☢️ NUKE !', '#facc15');
    } else {
      eng.shakeTimer = Math.max(eng.shakeTimer, 0.09);
      eng.shakeAmp = Math.max(eng.shakeAmp, 1.8);
    }

    const blastCells = [{ tx: bomb.tx, ty: bomb.ty, dirX: 0, dirY: 0, isCenter: true }];
    for (const d of DIRS) {
      for (let step = 1; step <= bomb.range; step++) {
        const tx = bomb.tx + d.dx * step;
        const ty = bomb.ty + d.dy * step;
        if (tx < 0 || ty < 0 || tx >= eng.cols || ty >= eng.rows) break;
        const cell = eng.grid[ty][tx];
        if (cell === TILE_HARD || cell === TILE_PRESSURE) break;
        blastCells.push({ tx, ty, dirX: d.dx, dirY: d.dy, isCenter: false });
        if (cell === TILE_SOFT) break;
      }
    }

    for (const c of blastCells) {
      if (eng.grid[c.ty][c.tx] === TILE_SOFT) destroySoftBlock(eng, c.tx, c.ty);

      const chainMode = eng.config.chainMode || 'all';
      if (chainMode !== 'off') {
        for (const other of eng.bombs) {
          if (other.tx === c.tx && other.ty === c.ty) {
            if (chainMode === 'enemies' && other.ownerId === bomb.ownerId) continue;
            other.fuse = Math.min(other.fuse, 0.07);
          }
        }
      }

      for (let k = eng.items.length - 1; k >= 0; k--) {
        const it = eng.items[k];
        if (it.tx === c.tx && it.ty === c.ty && it.graceTimer <= 0) {
          eng.spawnBurst(it.tx + 0.5, it.ty + 0.5, '#fbbf24', 8);
          eng.items.splice(k, 1);
        }
      }

      eng.addScorch(c.tx, c.ty);

      eng.flames.push({
        tx: c.tx, ty: c.ty,
        originX: bomb.tx + 0.5, originY: bomb.ty + 0.5,
        dirX: c.dirX, dirY: c.dirY, isCenter: c.isCenter,
        color: isNuke ? 'nuke' : (bomb.isNapalm ? 'napalm' : (bomb.isRevenge ? 'revenge' : 'orange')),
        ownerId: bomb.ownerId, isRevenge: !!bomb.isRevenge,
        timer: 0.28, maxTimer: 0.28
      });

      // Bombe Napalm : laisse une traînée de feu mortelle (2.6 s) sur chaque case libre
      if (bomb.isNapalm && eng.grid[c.ty][c.tx] === TILE_EMPTY) {
        addFireTrail(eng, c.tx, c.ty, bomb.ownerId, 2.6);
      }
    }

    eng.spawnBurst(bomb.tx + 0.5, bomb.ty + 0.5, isNuke ? '#a3e635' : (bomb.isNapalm ? '#ff4d2e' : '#fb923c'), isNuke ? 22 : 12);
  }

  function addFireTrail(eng, tx, ty, ownerId, duration = 2.6) {
    const existing = eng.fireTrails.find((t) => t.tx === tx && t.ty === ty);
    if (existing) {
      existing.timer = Math.max(existing.timer, duration);
      existing.maxTimer = Math.max(existing.maxTimer, duration);
      existing.ownerId = ownerId;
      return;
    }
    eng.fireTrails.push({ tx, ty, ownerId, timer: duration, maxTimer: duration });
  }

  function absorbHitWithShield(eng, p, burstCount = 16) {
    p.shield = false;
    p.invulnTimer = BM.HIT_INVULN_DURATION || 1.1;
    sfx.playShield();
    eng.spawnBurst(p.x, p.y, '#38bdf8', burstCount);
    if (p.id === eng.localPlayerId) {
      eng.addFloatingText(p.x, p.y - 0.55, '🛡️ Sauvé !', '#fde047');
    }
  }

  function updateFireTrails(eng, dt) {
    for (let i = eng.fireTrails.length - 1; i >= 0; i--) {
      const tr = eng.fireTrails[i];
      tr.timer -= dt;
      if (tr.timer <= 0 || eng.grid[tr.ty][tr.tx] !== TILE_EMPTY) {
        eng.fireTrails.splice(i, 1);
        continue;
      }
      // Les 0.45 dernières secondes sont un fondu visuel inoffensif
      if (tr.timer > 0.45) {
        for (const p of eng.players) {
          if (!p.alive || p.invulnTimer > 0) continue;
          // Hitbox alignée sur les braises visuelles (pad = 0.1 -> rayon 0.40) pour éviter les touches fantômes
          if (Math.abs(p.x - (tr.tx + 0.5)) < 0.40 && Math.abs(p.y - (tr.ty + 0.5)) < 0.40) {
            if (p.shield) {
              absorbHitWithShield(eng, p, 14);
              continue;
            }
            killPlayer(eng, p, tr.ownerId, Math.hypot(p.x - (tr.tx + 0.5), p.y - (tr.ty + 0.5)), false);
          }
        }
      }
    }
  }

  function destroySoftBlock(eng, tx, ty) {
    eng.grid[ty][tx] = TILE_EMPTY;
    eng.spawnBurst(tx + 0.5, ty + 0.5, '#b45309', 9);
    const hidden = eng.hiddenItems[ty][tx];
    if (hidden) {
      eng.hiddenItems[ty][tx] = null;
      eng.items.push({ id: eng.nextItemId++, tx, ty, type: hidden, graceTimer: 0.48, anim: 0 });
    }
  }

  function updateFlames(eng, dt) {
    for (let i = eng.flames.length - 1; i >= 0; i--) {
      const f = eng.flames[i];
      f.timer -= dt;
      if (f.timer <= 0) {
        eng.flames.splice(i, 1);
        continue;
      }
      // Fenêtre létale courte (~0.15s) : les résidus qui s'estompent ne tuent plus
      if (f.timer > f.maxTimer * 0.45) {
        for (const p of eng.players) {
          if (!p.alive || p.invulnTimer > 0) continue;
          if (Math.abs(p.x - (f.tx + 0.5)) < 0.52 && Math.abs(p.y - (f.ty + 0.5)) < 0.52) {
            if (p.shield) {
              absorbHitWithShield(eng, p, 18);
              continue;
            }
            const ox = f.originX !== undefined ? f.originX : (f.tx + 0.5);
            const oy = f.originY !== undefined ? f.originY : (f.ty + 0.5);
            killPlayer(eng, p, f.ownerId, Math.hypot(p.x - ox, p.y - oy), !!f.isRevenge);
          }
        }
      }
    }
  }

  function dropLootOnDeath(eng, victim) {
    const drops = [];
    const baseB = eng.config.startBombs || 1;
    const baseR = eng.config.startRange || 1;
    const baseS = eng.config.startSpeed || 1;
    for (let i = 0; i < Math.min(2, Math.max(0, victim.maxBombs - baseB)); i++) drops.push('bomb_up');
    for (let i = 0; i < Math.min(2, Math.max(0, victim.fire - baseR)); i++) drops.push('range_up');
    for (let i = 0; i < Math.min(1, Math.max(0, victim.speedLevel - baseS)); i++) drops.push('speed_up');
    if ((victim.remoteCharges || 0) > 0) drops.push('remote');
    if ((victim.napalmCharges || 0) > 0) drops.push('napalm');
    if (drops.length === 0) return;

    const vtx = Math.floor(victim.x);
    const vty = Math.floor(victim.y);
    const slots = [];
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = vtx + dx;
        const ty = vty + dy;
        if (tx <= 0 || ty <= 0 || tx >= eng.cols - 1 || ty >= eng.rows - 1) continue;
        if (eng.grid[ty][tx] !== TILE_EMPTY) continue;
        if (eng.items.some((it) => it.tx === tx && it.ty === ty)) continue;
        slots.push({ tx, ty });
      }
    }
    for (let i = slots.length - 1; i > 0; i--) {
      const j = Math.floor(eng.rng() * (i + 1));
      const tmp = slots[i]; slots[i] = slots[j]; slots[j] = tmp;
    }
    const count = Math.min(4, drops.length, slots.length);
    for (let i = 0; i < count; i++) {
      eng.items.push({ id: eng.nextItemId++, tx: slots[i].tx, ty: slots[i].ty, type: drops[i], graceTimer: 0.9, anim: 0 });
    }
  }

  function killPlayer(eng, victim, killerId, deathDist = 0, viaRevenge = false) {
    if (!victim.alive) return;
    victim.alive = false;
    victim.curses = [];
    victim.shield = false;
    victim.remoteCharges = 0;
    victim.napalmCharges = 0;

    for (const b of eng.bombs) {
      if (b.ownerId === victim.id && b.isRemote) {
        b.isRemote = false;
        b.fuse = Math.min(b.fuse, 0.8);
      }
    }

    if (eng.tick > eng.lastDeathTick) {
      eng.lastDeathTick = eng.tick;
      eng.lastDeathCandidates = [{ player: victim, dist: deathDist }];
    } else if (eng.tick === eng.lastDeathTick) {
      eng.lastDeathCandidates.push({ player: victim, dist: deathDist });
    }

    dropLootOnDeath(eng, victim);

    const killer = eng.players.find((pl) => pl.id === killerId);
    const vStat = eng.ensureStat(victim.id);
    const vClean = String(victim.name || '').replace(/\s*\(Vous\)$/i, '').trim();
    if (killerId === victim.id) {
      vStat.selfKills++;
      if (victim.id === eng.localPlayerId) eng.addFloatingText(victim.x, victim.y - 0.55, 'Auto-K.O.', '#f87171');
      eng.pushKillFeed(`💀 ${vClean}`, '#f87171');
    } else if (killer) {
      const kClean = String(killer.name || '').replace(/\s*\(Vous\)$/i, '').trim();
      eng.ensureStat(killer.id).kills++;
      if (!eng.firstBloodDone) {
        eng.firstBloodDone = true;
        eng.pushKillFeed(`🩸 ${kClean} → ${vClean}`, '#fbbf24');
      } else {
        eng.pushKillFeed(`💥 ${kClean} → ${vClean}`, '#f8fafc');
      }
      const rec = eng.multiKillMap.get(killer.id) || { count: 0, timer: 1.2 };
      rec.count++;
      rec.timer = 1.2;
      eng.multiKillMap.set(killer.id, rec);
      if (rec.count === 2) {
        eng.showBanner('DOUBLE K.O.', kClean, 1.15);
      } else if (rec.count >= 3) {
        eng.showBanner(`MÉGA K.O. ×${rec.count}`, kClean, 1.3);
      }

      if (viaRevenge && killer.revenge && !eng.hurryTriggered) {
        killer.revenge = false;
        killer.alive = true;
        killer.x = Math.floor(victim.x) + 0.5;
        killer.y = Math.floor(victim.y) + 0.5;
        killer.invulnTimer = 2.0;
        killer.shield = true;
        killer.maxBombs = Math.min(BM.MAX_BOMBS, Math.max(2, (eng.roundStartBombs || 1) + 1));
        killer.fire = Math.max(2, (eng.roundStartRange || 1) + 1);
        killer.speedLevel = Math.min(BM.MAX_SPEED, Math.max(2, (eng.roundStartSpeed || 1) + 1));
        eng.ensureStat(killer.id).revengeKills++;
        // Ne pas polluer l'écran avec les résurrections des autres joueurs (garder le jeu simple & lisible)
        if (killer.id === eng.localPlayerId) {
          eng.spawnBurst(killer.x, killer.y, '#00d4ff', 14);
          eng.showBanner('RESSUSCITÉ !', '+1 Bombe · +1 Portée · Bouclier', 1.6);
        }
      }
    } else {
      eng.pushKillFeed(`🪨 ${victim.name} écrasé`, '#94a3b8');
    }

    sfx.playDeath();
    eng.triggerImpact(0.03, 0.12, 3.0);
    eng.spawnBurst(victim.x, victim.y, PLAYER_PALETTES[victim.colorIndex].body, 14);
    eng.emitEvent('player_killed', { victimId: victim.id, killerId });

    const aliveLeft = eng.players.filter((pl) => pl.alive).length;
    if (eng.config.enableRevenge && eng.effectiveMap !== 'blackout' && !eng.hurryTriggered && aliveLeft >= 2 && !victim.revengeUsed) {
      PlayerPhysics.enterRevengeMode(eng, victim);
    }
  }

  function checkItemPickup(eng, p, tx, ty) {
    for (let i = eng.items.length - 1; i >= 0; i--) {
      const it = eng.items[i];
      if (it.tx === tx && it.ty === ty) {
        eng.items.splice(i, 1);
        applyItem(eng, p, it.type);
        break;
      }
    }
  }

  function applyItem(eng, p, type) {
    const def = ITEM_DEFS[type];
    if (!def) return;
    eng.ensureStat(p.id).itemsPicked++;
    const isLocal = p.id === eng.localPlayerId;

    if (type === 'bomb_up') {
      p.maxBombs = Math.min(BM.MAX_BOMBS, p.maxBombs + 1);
      sfx.playPickup(true);
      if (isLocal) eng.addFloatingText(p.x, p.y - 0.55, '+1 💣', '#7dd3fc');
    } else if (type === 'range_up') {
      const mapMaxRange = Math.max(BM.MAX_RANGE, Math.max(eng.cols, eng.rows) - 2);
      p.fire = Math.min(mapMaxRange, p.fire + 1);
      sfx.playPickup(true);
      if (isLocal) eng.addFloatingText(p.x, p.y - 0.55, '+1 🔥', '#fb923c');
    } else if (type === 'speed_up') {
      p.speedLevel = Math.min(BM.MAX_SPEED, (p.speedLevel || 1) + 1);
      sfx.playPickup(true);
      if (isLocal) eng.addFloatingText(p.x, p.y - 0.55, '+1 ⚡', '#4ade80');
    } else if (type === 'shield') {
      p.shield = true;
      sfx.playShield();
      if (isLocal) eng.addFloatingText(p.x, p.y - 0.55, '🛡️ Bouclier', '#38bdf8');
    } else if (type === 'remote') {
      p.remoteCharges = Math.min(BM.MAX_REMOTE_CHARGES, (p.remoteCharges || 0) + BM.REMOTE_PICKUP_CHARGES);
      sfx.playPickup(true);
      if (isLocal) eng.addFloatingText(p.x, p.y - 0.55, `📡 ×${p.remoteCharges}`, '#a3e635');
    } else if (type === 'napalm') {
      p.napalmCharges = Math.min(BM.MAX_NAPALM_CHARGES, (p.napalmCharges || 0) + BM.NAPALM_PICKUP_CHARGES);
      sfx.playPickup(true);
      if (isLocal) eng.addFloatingText(p.x, p.y - 0.55, `🌋 ×${p.napalmCharges}`, '#ff4d2e');
    } else if (type === 'skull') {
      // Privilégie une malédiction que le joueur n'a pas encore pour des cumuls fun !
      const activeSet = new Set((p.curses || []).map((c) => c.type));
      const fresh = CURSE_KEYS.filter((k) => !activeSet.has(k));
      const pool = fresh.length > 0 ? fresh : CURSE_KEYS;
      const cKey = pool[Math.floor(eng.rng() * pool.length)];
      eng.addCurse(p, cKey, cKey === 'blind' ? 7.5 : 8.5);
      p.curseTransferCd = 0.6;
      sfx.playPickup(false);
      if (isLocal) eng.addFloatingText(p.x, p.y - 0.55, `${CURSE_DEFS[cKey].icon} ${CURSE_DEFS[cKey].label}`, '#d8b4fe');
    }
    eng.emitEvent('powerup_pickup', { playerId: p.id, item: type });
  }

  function updateAirdrops(eng, dt) {
    for (let i = eng.airdrops.length - 1; i >= 0; i--) {
      const ad = eng.airdrops[i];
      ad.progress += dt / 1.1;
      if (ad.progress >= 1) {
        eng.airdrops.splice(i, 1);
        if (eng.grid[ad.ty][ad.tx] === TILE_EMPTY) {
          eng.items.push({ id: eng.nextItemId++, tx: ad.tx, ty: ad.ty, type: ad.itemType, graceTimer: 0.7, anim: 0 });
          sfx.playBounce();
          eng.spawnBurst(ad.tx + 0.5, ad.ty + 0.5, '#fbbf24', 16);
          eng.addFloatingText(ad.tx + 0.5, ad.ty + 0.1, ITEM_DEFS[ad.itemType].label, '#fde047');
        }
      }
    }
    eng.airdropTimer -= dt;
    if (eng.airdropTimer <= 0) {
      eng.airdropTimer = eng.roundMutator === 'loot_rain' ? 9.5 : 20;
      spawnCenterAirdrop(eng);
    }
  }

  function spawnCenterAirdrop(eng) {
    const cx = Math.floor(eng.cols / 2);
    const cy = Math.floor(eng.rows / 2);
    const cands = [];
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx <= 0 || ty <= 0 || tx >= eng.cols - 1 || ty >= eng.rows - 1) continue;
        if (eng.grid[ty][tx] !== TILE_EMPTY || eng.getBombAt(tx, ty)) continue;
        if (eng.items.some((it) => it.tx === tx && it.ty === ty)) continue;
        cands.push({ tx, ty });
      }
    }
    if (cands.length === 0) return;
    const pick = cands[Math.floor(eng.rng() * cands.length)];
    const pool = ['shield', 'remote', 'napalm', 'speed_up', 'bomb_up', 'range_up'];
    eng.airdrops.push({
      id: eng.nextItemId++, tx: pick.tx, ty: pick.ty,
      progress: 0, itemType: pool[Math.floor(eng.rng() * pool.length)]
    });
    sfx.playPickup(true);
    eng.pushKillFeed('📦 Largage au centre', '#fbbf24');
  }

  function triggerZoneCrumble(eng) {
    const maxRing = Math.max(1, Math.min(Math.floor((eng.cols - 2) / 2), Math.floor((eng.rows - 2) / 2)));
    for (let y = 1; y < eng.rows - 1; y++) {
      for (let x = 1; x < eng.cols - 1; x++) {
        const cell = eng.grid[y][x];
        if (cell !== TILE_SOFT && cell !== TILE_HARD) continue;
        const distFromEdge = Math.min(x - 1, eng.cols - 2 - x, y - 1, eng.rows - 2 - y);
        const delay = (distFromEdge / maxRing) * 0.65 + eng.rng() * 0.14;
        eng.crumblingBlocks.push({
          x, y,
          kind: cell,
          delay,
          started: false,
          progress: 0
        });
      }
    }
    if (eng.crumblingBlocks.length > 0) {
      eng.shakeTimer = Math.max(eng.shakeTimer, 0.35);
      eng.shakeAmp = Math.max(eng.shakeAmp, 2.8);
    }
  }

  function updateCrumblingBlocks(eng, dt) {
    if (!eng.crumblingBlocks || eng.crumblingBlocks.length === 0) return;
    let burstBudget = 4;
    for (let i = eng.crumblingBlocks.length - 1; i >= 0; i--) {
      const cb = eng.crumblingBlocks[i];
      if (!cb.started) {
        cb.delay -= dt;
        if (cb.delay <= 0) {
          cb.started = true;
          cb.progress = 0;
          if (eng.grid[cb.y] && eng.grid[cb.y][cb.x] !== TILE_PRESSURE) {
            eng.grid[cb.y][cb.x] = TILE_EMPTY;
          }
          if (eng.hiddenItems[cb.y]) eng.hiddenItems[cb.y][cb.x] = null;
          if (burstBudget > 0) {
            burstBudget--;
            eng.spawnBurst(cb.x + 0.5, cb.y + 0.5, cb.kind === TILE_HARD ? '#94a3b8' : '#d6a26f', 4);
          }
        }
        continue;
      }
      cb.progress += dt / 0.34;
      if (cb.progress >= 1) {
        eng.crumblingBlocks.splice(i, 1);
      }
    }
  }

  function updateSuddenDeath(eng, dt) {
    for (let i = eng.fallingBlocks.length - 1; i >= 0; i--) {
      const fb = eng.fallingBlocks[i];
      fb.progress += dt / 0.22;
      if (fb.progress >= 1) {
        eng.fallingBlocks.splice(i, 1);
        placePressureBlock(eng, fb.x, fb.y);
      }
    }
    if (eng.timeRemaining <= 0 && !eng.suddenDeathAccelAnnounced && eng.suddenDeathQueue.length > 0) {
      eng.suddenDeathAccelAnnounced = true;
      sfx.playHurry();
      eng.showBanner('⚡ ZONE ACCÉLÉRÉE !', 'Fermeture finale imminente', 1.6);
      eng.pushKillFeed('⚡ Fermeture finale : la zone accélère !', '#fb7185');
    }
    if (eng.suddenDeathQueue.length === 0) {
      if (eng.fallingBlocks.length === 0 && !eng.zoneClosedAnnounced) {
        eng.zoneClosedAnnounced = true;
        eng.showBanner('🏁 ZONE FERMÉE !', 'Plus aucun abri', 1.8);
        eng.pushKillFeed('🏁 La zone est complètement fermée !', '#f43f5e');
      }
      return;
    }
    eng.suddenDeathTimer -= dt;
    if (eng.suddenDeathTimer <= 0) {
      eng.suddenDeathTimer = eng.timeRemaining <= 0 ? 0.12 : 0.28;
      const batch = eng.suddenDeathQueue.shift();
      for (const c of batch) {
        if (eng.grid[c.y][c.x] === TILE_HARD || eng.grid[c.y][c.x] === TILE_PRESSURE) continue;
        eng.fallingBlocks.push({ x: c.x, y: c.y, progress: 0 });
      }
    }
  }

  function placePressureBlock(eng, tx, ty) {
    eng.grid[ty][tx] = TILE_PRESSURE;
    eng.hiddenItems[ty][tx] = null;
    sfx.playPressure();
    eng.shakeTimer = Math.max(eng.shakeTimer, 0.06);
    eng.shakeAmp = Math.max(eng.shakeAmp, 1.8);
    eng.items = eng.items.filter((it) => !(it.tx === tx && it.ty === ty));
    eng.bombs = eng.bombs.filter((b) => !(b.tx === tx && b.ty === ty));
    eng.fireTrails = eng.fireTrails.filter((tr) => !(tr.tx === tx && tr.ty === ty));
    for (const p of eng.players) {
      if (p.alive && Math.floor(p.x) === tx && Math.floor(p.y) === ty) {
        killPlayer(eng, p, -1, Math.hypot(p.x - (tx + 0.5), p.y - (ty + 0.5)));
      }
    }
  }

  return {
    tryPlaceBomb,
    detonateOldestRemote,
    throwRevengeBomb,
    updateThrownBombs,
    updateBombs,
    detonateBomb,
    updateFlames,
    updateFireTrails,
    killPlayer,
    checkItemPickup,
    updateAirdrops,
    triggerZoneCrumble,
    updateCrumblingBlocks,
    updateSuddenDeath
  };
})();
