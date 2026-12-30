'use strict';

// =========================================================================
// PHYSIQUE JOUEURS — COLLISION CERCLE-VS-CASE SANS BLOCAGE + GLISSADE ANGLES
// =========================================================================

const PlayerPhysics = (() => {
  // Rayon de collision doux (< 0.5 pour passer facilement entre deux piliers)
  const PLAYER_RADIUS = 0.31;

  function circleOverlapsTile(cx, cy, r, tx, ty) {
    const closestX = Math.max(tx, Math.min(cx, tx + 1));
    const closestY = Math.max(ty, Math.min(cy, ty + 1));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return (dx * dx + dy * dy) < (r * r);
  }

  // Résolution géométrique exacte cercle vs toutes les cases solides autour (impossible de rester bloqué)
  function resolveSolidCollisions(eng, p, r = PLAYER_RADIUS) {
    for (let iter = 0; iter < 3; iter++) {
      let pushed = false;
      const minTx = Math.floor(p.x - r) - 1;
      const maxTx = Math.floor(p.x + r) + 1;
      const minTy = Math.floor(p.y - r) - 1;
      const maxTy = Math.floor(p.y + r) + 1;

      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          if (!eng.isTileSolidForWalk(tx, ty, p)) continue;
          const closestX = Math.max(tx, Math.min(p.x, tx + 1));
          const closestY = Math.max(ty, Math.min(p.y, ty + 1));
          let dx = p.x - closestX;
          let dy = p.y - closestY;
          const distSq = dx * dx + dy * dy;

          if (distSq < r * r) {
            pushed = true;
            if (distSq > 1e-8) {
              const dist = Math.sqrt(distSq);
              const overlap = r - dist;
              p.x += (dx / dist) * overlap;
              p.y += (dy / dist) * overlap;
            } else {
              // Centre exactement à l'intérieur de la case : éjection vers le bord le plus proche
              const dl = p.x - tx;
              const dr = (tx + 1) - p.x;
              const dt = p.y - ty;
              const db = (ty + 1) - p.y;
              const m = Math.min(dl, dr, dt, db);
              if (m === dl) p.x = tx - r;
              else if (m === dr) p.x = tx + 1 + r;
              else if (m === dt) p.y = ty - r;
              else p.y = ty + 1 + r;
            }
          }
        }
      }
      if (!pushed) break;
    }

    p.x = Math.max(1 + r, Math.min(eng.cols - 1 - r, p.x));
    p.y = Math.max(1 + r, Math.min(eng.rows - 1 - r, p.y));
  }

  function moveAndSlide(eng, p, stepX, stepY) {
    // Déplacement libre en sous-pas courts pour éviter tout saut d'angle en grande vitesse
    const totalDist = Math.hypot(stepX, stepY);
    const subSteps = Math.max(1, Math.ceil(totalDist / 0.14));
    const sx = stepX / subSteps;
    const sy = stepY / subSteps;

    for (let i = 0; i < subSteps; i++) {
      p.x += sx;
      p.y += sy;
      resolveSolidCollisions(eng, p, PLAYER_RADIUS);
    }
  }

  function updateAlivePlayer(eng, p, inp, dt) {
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.curseTransferCd > 0) p.curseTransferCd = Math.max(0, p.curseTransferCd - dt);

    // Décompte indépendant de toutes les malédictions cumulées
    if (Array.isArray(p.curses) && p.curses.length > 0) {
      for (let i = p.curses.length - 1; i >= 0; i--) {
        p.curses[i].timer -= dt;
        if (p.curses[i].timer <= 0) {
          const ended = p.curses.splice(i, 1)[0];
          if (p.id === eng.localPlayerId && CURSE_DEFS[ended.type]) {
            eng.addFloatingText(p.x, p.y - 0.5, `${CURSE_DEFS[ended.type].label} fini`, '#c4b5fd');
          }
        }
      }
    }

    if (p.stunTimer > 0) {
      p.stunTimer = Math.max(0, p.stunTimer - dt);
      p.moving = false;
      p.prevA = !!inp.btnA;
      p.prevB = !!inp.btnB;
      return;
    }

    // Ne retire passThrough QUE lorsque le cercle du joueur a COMPLÈTEMENT quitté la case de la bombe !
    for (const b of eng.bombs) {
      if (b.passThroughPlayers && b.passThroughPlayers.has(p.id)) {
        if (!circleOverlapsTile(p.x, p.y, PLAYER_RADIUS + 0.03, b.tx, b.ty)) {
          b.passThroughPlayers.delete(p.id);
        }
      }
    }

    const invSign = eng.hasCurse(p, 'invert') ? -1 : 1;
    const rawDx = (inp.dx || 0) * invSign;
    const rawDy = (inp.dy || 0) * invSign;
    const rawLen = Math.hypot(rawDx, rawDy);
    const hasInput = rawLen > 0.12;

    let wishX = 0;
    let wishY = 0;
    if (hasInput) {
      const mag = Math.min(1, rawLen);
      wishX = (rawDx / rawLen) * mag;
      wishY = (rawDy / rawLen) * mag;
    }

    const maxSpd = eng.getPlayerSpeed(p);
    const isIce = eng.effectiveMap === 'ice' || eng.roundMutator === 'ice_surface';

    let vx = 0;
    let vy = 0;
    if (isIce) {
      const accel = hasInput ? 7.8 : 3.4;
      const blend = 1 - Math.exp(-accel * dt);
      p.iceVx = (p.iceVx || 0) + (wishX * maxSpd - (p.iceVx || 0)) * blend;
      p.iceVy = (p.iceVy || 0) + (wishY * maxSpd - (p.iceVy || 0)) * blend;
      if (!hasInput && Math.hypot(p.iceVx, p.iceVy) < 0.08) {
        p.iceVx = 0;
        p.iceVy = 0;
      }
      vx = p.iceVx;
      vy = p.iceVy;
    } else {
      vx = wishX * maxSpd;
      vy = wishY * maxSpd;
      p.iceVx = 0;
      p.iceVy = 0;
    }

    const spd = Math.hypot(vx, vy);
    p.moving = spd > 0.08;
    if (p.moving) {
      if (Math.abs(vx) >= Math.abs(vy)) p.dir = vx < 0 ? 2 : 3;
      else p.dir = vy < 0 ? 0 : 1;
      p.animTime += dt * (spd * 2.1);
      moveAndSlide(eng, p, vx * dt, vy * dt);
    }

    const ptx = Math.floor(p.x);
    const pty = Math.floor(p.y);
    Combat.checkItemPickup(eng, p, ptx, pty);

    // Malédiction Auto-bombe nerfée : pose périodique toutes les 1.65s (au lieu du spam 60Hz)
    let triggerAutoBomb = false;
    if (eng.hasCurse(p, 'auto')) {
      p.autoBombCd = (p.autoBombCd || 0) - dt;
      if (p.autoBombCd <= 0) {
        p.autoBombCd = 1.65;
        triggerAutoBomb = true;
      }
    } else {
      p.autoBombCd = 0;
    }

    if ((inp.btnA && !p.prevA) || triggerAutoBomb) {
      Combat.tryPlaceBomb(eng, p, ptx, pty);
    }
    if (inp.btnB && !p.prevB && eng.hasRemoteBombsOut(p.id)) {
      Combat.detonateOldestRemote(eng, p);
    }

    p.prevA = !!inp.btnA;
    p.prevB = !!inp.btnB;
  }

  function enterRevengeMode(eng, p) {
    p.x = Math.max(1.5, Math.min(eng.cols - 1.5, p.x));
    p.y = Math.max(1.5, Math.min(eng.rows - 1.5, p.y));
    p.revenge = true;
    p.revengeUsed = true;
    const gStats = eng.getGhostStats();
    p.revengeMaxCd = gStats.cooldown;
    p.revengeCooldown = Math.max(1.2, gStats.cooldown * 0.5);
    p.moving = false;
    p.iceVx = 0;
    p.iceVy = 0;
    eng.emitEvent('ghost_enter', { playerId: p.id });
    if (p.id === eng.localPlayerId && !eng.networkMode) {
      sfx.playGhostEnter();
      eng.addFloatingText(p.x, p.y - 0.45, 'FANTÔME !', '#00d4ff', true);
      eng.showLocalBanner('TU ES FANTÔME !', 'Plane librement · Espace = Frappe (1 kill = retour)', 2.2);
    }
  }

  function updateRevengePlayer(eng, p, inp, dt) {
    if (p.revengeCooldown > 0) p.revengeCooldown = Math.max(0, p.revengeCooldown - dt);

    const minX = 1.5;
    const maxX = eng.cols - 1.5;
    const minY = 1.5;
    const maxY = eng.rows - 1.5;

    const rx = inp.dx || 0;
    const ry = inp.dy || 0;
    const rawLen = Math.hypot(rx, ry);
    if (rawLen > 0.12) {
      const mag = Math.min(1, rawLen);
      const ghostSpd = eng.getGhostStats().speed || 5.4;
      const spd = ghostSpd * mag * dt;
      const nx = rx / rawLen;
      const ny = ry / rawLen;
      p.x = Math.max(minX, Math.min(maxX, p.x + nx * spd));
      p.y = Math.max(minY, Math.min(maxY, p.y + ny * spd));
      if (Math.abs(nx) >= Math.abs(ny)) p.dir = nx < 0 ? 2 : 3;
      else p.dir = ny < 0 ? 0 : 1;
      p.moving = true;
      p.animTime += dt * 7;
    } else {
      p.moving = false;
    }

    if (inp.btnA && !p.prevA && p.revengeCooldown <= 0) {
      Combat.throwRevengeBomb(eng, p);
    }
    p.prevA = !!inp.btnA;
    p.prevB = !!inp.btnB;
  }

  function updateCurseTransfers(eng) {
    for (let i = 0; i < eng.players.length; i++) {
      const a = eng.players[i];
      if (!a.alive || !a.curses || a.curses.length === 0 || a.curseTransferCd > 0) continue;
      for (let j = 0; j < eng.players.length; j++) {
        if (i === j) continue;
        const b = eng.players[j];
        if (!b.alive || b.invulnTimer > 0 || b.curseTransferCd > 0) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < 0.72) {
          // Transfère la dernière malédiction active vers b (qui peut la cumuler avec les siennes !)
          const curse = a.curses.pop();
          eng.addCurse(b, curse.type, Math.max(4.5, curse.timer));
          b.curseTransferCd = 1.0;
          a.curseTransferCd = 1.0;
          eng.ensureStat(a.id).cursesPassed++;
          sfx.playPickup(false);
          if (b.id === eng.localPlayerId || a.id === eng.localPlayerId) {
            eng.addFloatingText(b.x, b.y - 0.55, `${CURSE_DEFS[curse.type].icon} Refilé !`, '#d8b4fe');
          }
          break;
        }
      }
    }
  }

  return {
    PLAYER_RADIUS,
    circleOverlapsTile,
    updateAlivePlayer,
    enterRevengeMode,
    updateRevengePlayer,
    updateCurseTransfers
  };
})();
