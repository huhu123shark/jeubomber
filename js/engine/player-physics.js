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

    const isIce = eng.config.mapType === 'ice';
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
    const minX = 0.5;
    const maxX = eng.cols - 0.5;
    const minY = 0.5;
    const maxY = eng.rows - 0.5;
    const dTop = p.y - minY;
    const dBot = maxY - p.y;
    const dLeft = p.x - minX;
    const dRight = maxX - p.x;
    const m = Math.min(dTop, dBot, dLeft, dRight);
    if (m === dTop) { p.y = minY; p.dir = 1; }
    else if (m === dBot) { p.y = maxY; p.dir = 0; }
    else if (m === dLeft) { p.x = minX; p.dir = 3; }
    else { p.x = maxX; p.dir = 2; }
    p.x = Math.max(minX, Math.min(maxX, p.x));
    p.y = Math.max(minY, Math.min(maxY, p.y));
    p.revenge = true;
    p.revengeCooldown = 1.4;
    eng.addFloatingText(p.x, p.y - 0.4, 'Mode Vengeance !', '#f97316');
  }

  function updateRevengePlayer(eng, p, inp, dt) {
    if (p.revengeCooldown > 0) p.revengeCooldown = Math.max(0, p.revengeCooldown - dt);
    const minX = 0.5;
    const maxX = eng.cols - 0.5;
    const minY = 0.5;
    const maxY = eng.rows - 0.5;
    const spd = 5.2 * dt;

    const dx = Math.abs(inp.dx || 0) > 0.2 ? Math.sign(inp.dx) : 0;
    const dy = Math.abs(inp.dy || 0) > 0.2 ? Math.sign(inp.dy) : 0;
    const onTop = p.y <= minY + 0.05;
    const onBot = p.y >= maxY - 0.05;
    const onLeft = p.x <= minX + 0.05;
    const onRight = p.x >= maxX - 0.05;

    let moved = false;
    if ((onTop || onBot) && dx !== 0) { p.x = Math.max(minX, Math.min(maxX, p.x + dx * spd)); moved = true; }
    else if ((onLeft || onRight) && dy !== 0) { p.y = Math.max(minY, Math.min(maxY, p.y + dy * spd)); moved = true; }
    else if (onTop && dy > 0 && (onLeft || onRight)) { p.y = Math.min(maxY, p.y + spd); moved = true; }
    else if (onBot && dy < 0 && (onLeft || onRight)) { p.y = Math.max(minY, p.y - spd); moved = true; }
    else if (onLeft && dx > 0 && (onTop || onBot)) { p.x = Math.min(maxX, p.x + spd); moved = true; }
    else if (onRight && dx < 0 && (onTop || onBot)) { p.x = Math.max(minX, p.x - spd); moved = true; }

    if (p.y <= minY + 0.05) p.dir = 1;
    else if (p.y >= maxY - 0.05) p.dir = 0;
    else if (p.x <= minX + 0.05) p.dir = 3;
    else p.dir = 2;

    p.moving = moved;
    if (moved) p.animTime += dt * 8;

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
