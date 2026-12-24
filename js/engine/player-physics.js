'use strict';

// =========================================================================
// PHYSIQUE JOUEURS : DÉPLACEMENT FLUIDE, GLACE, VENGEANCE & MALÉDICTIONS
// =========================================================================

const PlayerPhysics = (() => {
  function canAdvance(eng, p, dx, dy) {
    const tx = Math.floor(p.x);
    const ty = Math.floor(p.y);
    if (dx !== 0) {
      const cx = tx + 0.5;
      if ((dx > 0 && p.x < cx - 0.02) || (dx < 0 && p.x > cx + 0.02)) return true;
      return !eng.isTileSolidForWalk(tx + dx, ty, p);
    }
    if (dy !== 0) {
      const cy = ty + 0.5;
      if ((dy > 0 && p.y < cy - 0.02) || (dy < 0 && p.y > cy + 0.02)) return true;
      return !eng.isTileSolidForWalk(tx, ty + dy, p);
    }
    return false;
  }

  function moveAxis(eng, p, dx, dy, step) {
    const tx = Math.floor(p.x);
    const ty = Math.floor(p.y);
    const cx = tx + 0.5;
    const cy = ty + 0.5;

    if (dx !== 0) {
      const nextSolid = eng.isTileSolidForWalk(tx + dx, ty, p);
      const offsetY = p.y - cy;
      if (!nextSolid) {
        p.x += dx * step;
        const align = Math.min(Math.abs(offsetY), step * 0.85);
        if (align > 0) p.y -= Math.sign(offsetY) * align;
      } else {
        const nextX = p.x + dx * step;
        if (dx > 0 && p.x < cx) p.x = Math.min(nextX, cx);
        else if (dx < 0 && p.x > cx) p.x = Math.max(nextX, cx);
        else {
          const canUp = !eng.isTileSolidForWalk(tx + dx, ty - 1, p) && !eng.isTileSolidForWalk(tx, ty - 1, p);
          const canDown = !eng.isTileSolidForWalk(tx + dx, ty + 1, p) && !eng.isTileSolidForWalk(tx, ty + 1, p);
          if (offsetY < -0.02 && canUp) p.y -= step;
          else if (offsetY > 0.02 && canDown) p.y += step;
        }
      }
    } else if (dy !== 0) {
      const nextSolid = eng.isTileSolidForWalk(tx, ty + dy, p);
      const offsetX = p.x - cx;
      if (!nextSolid) {
        p.y += dy * step;
        const align = Math.min(Math.abs(offsetX), step * 0.85);
        if (align > 0) p.x -= Math.sign(offsetX) * align;
      } else {
        const nextY = p.y + dy * step;
        if (dy > 0 && p.y < cy) p.y = Math.min(nextY, cy);
        else if (dy < 0 && p.y > cy) p.y = Math.max(nextY, cy);
        else {
          const canLeft = !eng.isTileSolidForWalk(tx - 1, ty + dy, p) && !eng.isTileSolidForWalk(tx - 1, ty, p);
          const canRight = !eng.isTileSolidForWalk(tx + 1, ty + dy, p) && !eng.isTileSolidForWalk(tx + 1, ty, p);
          if (offsetX < -0.02 && canLeft) p.x -= step;
          else if (offsetX > 0.02 && canRight) p.x += step;
        }
      }
    }
  }

  function updateAlivePlayer(eng, p, inp, dt) {
    if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    if (p.curseTransferCd > 0) p.curseTransferCd = Math.max(0, p.curseTransferCd - dt);

    if (p.curseTimer > 0) {
      p.curseTimer = Math.max(0, p.curseTimer - dt);
      if (p.curseTimer <= 0) {
        p.curse = null;
        eng.addFloatingText(p.x, p.y - 0.5, 'Malédiction finie', '#c4b5fd');
      }
    }

    if (p.stunTimer > 0) {
      p.stunTimer = Math.max(0, p.stunTimer - dt);
      p.moving = false;
      p.prevA = !!inp.btnA;
      p.prevB = !!inp.btnB;
      return;
    }

    for (const b of eng.bombs) {
      if (b.passThroughPlayers && b.passThroughPlayers.has(p.id)) {
        if (Math.abs(p.x - (b.tx + 0.5)) > 0.92 || Math.abs(p.y - (b.ty + 0.5)) > 0.92) {
          b.passThroughPlayers.delete(p.id);
        }
      }
    }

    const invSign = p.curse === 'invert' ? -1 : 1;
    const rawDx = (inp.dx || 0) * invSign;
    const rawDy = (inp.dy || 0) * invSign;
    const mag = Math.min(1, Math.hypot(rawDx, rawDy));
    let dx = Math.abs(rawDx) > 0.25 ? Math.sign(rawDx) : 0;
    let dy = Math.abs(rawDy) > 0.25 ? Math.sign(rawDy) : 0;
    if (mag > 0.02 && dx === 0 && dy === 0) {
      if (Math.abs(rawDx) >= Math.abs(rawDy)) dx = Math.sign(rawDx);
      else dy = Math.sign(rawDy);
    }

    const isIce = eng.effectiveMap === 'ice' || eng.roundMutator === 'ice_surface';
    p.moving = (mag > 0.02 && (dx !== 0 || dy !== 0));
    if (p.moving) {
      const step = eng.getPlayerSpeed(p) * mag * dt;
      let moveX = 0;
      let moveY = 0;

      if (dx !== 0 && dy !== 0) {
        if (inp.lastAxis === 'y') {
          if (canAdvance(eng, p, 0, dy)) moveY = dy;
          else if (canAdvance(eng, p, dx, 0)) moveX = dx;
          else moveY = dy;
        } else {
          if (canAdvance(eng, p, dx, 0)) moveX = dx;
          else if (canAdvance(eng, p, 0, dy)) moveY = dy;
          else moveX = dx;
        }
      } else {
        moveX = dx;
        moveY = dy;
      }

      if (moveX < 0) p.dir = 2;
      else if (moveX > 0) p.dir = 3;
      else if (moveY < 0) p.dir = 0;
      else if (moveY > 0) p.dir = 1;

      if (isIce) {
        p.iceVx = moveX;
        p.iceVy = moveY;
        p.iceSlide = 0.24;
      }

      p.animTime += dt * (eng.getPlayerSpeed(p) * mag * 2.1);
      moveAxis(eng, p, moveX, moveY, step);
    } else if (isIce && p.iceSlide > 0) {
      p.iceSlide = Math.max(0, p.iceSlide - dt);
      const slideStep = eng.getPlayerSpeed(p) * (p.iceSlide / 0.24) * 0.72 * dt;
      if (slideStep > 0.001) moveAxis(eng, p, p.iceVx, p.iceVy, slideStep);
    }

    const ptx = Math.floor(p.x);
    const pty = Math.floor(p.y);
    Combat.checkItemPickup(eng, p, ptx, pty);

    if ((inp.btnA && !p.prevA) || p.curse === 'auto') {
      Combat.tryPlaceBomb(eng, p, ptx, pty);
    }
    if (inp.btnB && !p.prevB && p.hasRemote) {
      Combat.detonateOldestRemote(eng, p);
    }

    p.prevA = !!inp.btnA;
    p.prevB = !!inp.btnB;
  }

  function enterRevengeMode(eng, p) {
    // Le joueur devient un Fantôme Vengeur qui plane librement dans l'arène
    p.x = Math.max(1.5, Math.min(eng.cols - 1.5, p.x));
    p.y = Math.max(1.5, Math.min(eng.rows - 1.5, p.y));
    p.revenge = true;
    p.revengeUsed = true;
    p.revengeCooldown = 1.2;
    p.revengeMaxCd = 2.6;
    p.moving = false;
    eng.addFloatingText(p.x, p.y - 0.45, 'Fantôme Vengeur !', '#38bdf8');
  }

  function updateRevengePlayer(eng, p, inp, dt) {
    if (p.revengeCooldown > 0) p.revengeCooldown = Math.max(0, p.revengeCooldown - dt);

    const minX = 1.5;
    const maxX = eng.cols - 1.5;
    const minY = 1.5;
    const maxY = eng.rows - 1.5;

    // Vol spectral fluide dans toute l'arène (traverse blocs et bombes)
    const rx = inp.dx || 0;
    const ry = inp.dy || 0;
    const mag = Math.min(1, Math.hypot(rx, ry));
    if (mag > 0.14) {
      const spd = 5.4 * mag * dt;
      const nx = rx / Math.hypot(rx, ry);
      const ny = ry / Math.hypot(rx, ry);
      p.x = Math.max(minX, Math.min(maxX, p.x + nx * spd));
      p.y = Math.max(minY, Math.min(maxY, p.y + ny * spd));
      if (Math.abs(nx) > Math.abs(ny)) p.dir = nx < 0 ? 2 : 3;
      else p.dir = ny < 0 ? 0 : 1;
      p.moving = true;
      p.animTime += dt * 7;
    } else {
      p.moving = false;
    }

    // Frappe Fantôme : largue une bombe télégraphée exactement sur la case visée
    if (inp.btnA && !p.prevA && p.revengeCooldown <= 0) {
      Combat.throwRevengeBomb(eng, p);
    }
    p.prevA = !!inp.btnA;
    p.prevB = !!inp.btnB;
  }

  function updateCurseTransfers(eng) {
    for (let i = 0; i < eng.players.length; i++) {
      const a = eng.players[i];
      if (!a.alive || !a.curse || a.curseTransferCd > 0) continue;
      for (let j = 0; j < eng.players.length; j++) {
        if (i === j) continue;
        const b = eng.players[j];
        if (!b.alive || b.curse || b.curseTransferCd > 0) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < 0.72) {
          b.curse = a.curse;
          b.curseTimer = Math.max(4.5, a.curseTimer);
          b.curseTransferCd = 1.0;
          a.curse = null;
          a.curseTimer = 0;
          a.curseTransferCd = 1.0;
          eng.ensureStat(a.id).cursesPassed++;
          sfx.playPickup(false);
          eng.addFloatingText(b.x, b.y - 0.55, 'Malédiction passée !', '#d8b4fe');
          eng.pushKillFeed(`💀 ${a.name} refile sa malédiction à ${b.name}`, '#d8b4fe');
          break;
        }
      }
    }
  }

  return { updateAlivePlayer, enterRevengeMode, updateRevengePlayer, updateCurseTransfers };
})();
