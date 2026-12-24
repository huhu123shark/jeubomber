'use strict';

// =========================================================================
// PHYSIQUE JOUEURS — DÉPLACEMENT LIBRE 360° / DIAGONALES + GLISSADE ANGLES
// =========================================================================

const PlayerPhysics = (() => {
  // Rayon de collision doux (< 0.5 pour passer facilement entre deux piliers)
  const PLAYER_RADIUS = 0.32;

  function overlapsSolidAt(eng, p, cx, cy, r = PLAYER_RADIUS) {
    const minTx = Math.floor(cx - r);
    const maxTx = Math.floor(cx + r);
    const minTy = Math.floor(cy - r);
    const maxTy = Math.floor(cy + r);
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (!eng.isTileSolidForWalk(tx, ty, p)) continue;
        // Distance la plus proche entre le centre du cercle et la case carrée [tx, tx+1] x [ty, ty+1]
        const closestX = Math.max(tx, Math.min(cx, tx + 1));
        const closestY = Math.max(ty, Math.min(cy, ty + 1));
        const dx = cx - closestX;
        const dy = cy - closestY;
        if (dx * dx + dy * dy < r * r) return true;
      }
    }
    return false;
  }

  // Résout le mouvement sur un axe avec glissade automatique autour d'un coin de pilier
  function moveWithSlide(eng, p, dx, dy) {
    const maxCornerNudge = Math.hypot(dx, dy) * 0.85 + 0.001;

    // 1. Axe X
    if (dx !== 0) {
      const tryX = p.x + dx;
      if (!overlapsSolidAt(eng, p, tryX, p.y)) {
        p.x = tryX;
      } else {
        // Si on pousse purement horizontalement contre un coin, aide douce vers le couloir ouvert
        if (Math.abs(dy) < Math.abs(dx) * 0.35) {
          const baseTy = Math.floor(p.y);
          const offset = p.y - (baseTy + 0.5);
          if (Math.abs(offset) > 0.05 && Math.abs(offset) < 0.48) {
            const sign = Math.sign(offset);
            if (!overlapsSolidAt(eng, p, tryX, baseTy + sign + 0.5)) {
              const nudgedY = p.y + sign * Math.min(maxCornerNudge, 0.5 - Math.abs(offset) + 0.1);
              if (!overlapsSolidAt(eng, p, p.x, nudgedY)) p.y = nudgedY;
            }
          }
        }
        // Avance au plus près du mur sans traverser
        const stepX = Math.sign(dx) * 0.02;
        while (Math.abs(p.x - tryX) > 0.02 && !overlapsSolidAt(eng, p, p.x + stepX, p.y)) {
          p.x += stepX;
        }
      }
    }

    // 2. Axe Y
    if (dy !== 0) {
      const tryY = p.y + dy;
      if (!overlapsSolidAt(eng, p, p.x, tryY)) {
        p.y = tryY;
      } else {
        if (Math.abs(dx) < Math.abs(dy) * 0.35) {
          const baseTx = Math.floor(p.x);
          const offset = p.x - (baseTx + 0.5);
          if (Math.abs(offset) > 0.05 && Math.abs(offset) < 0.48) {
            const sign = Math.sign(offset);
            if (!overlapsSolidAt(eng, p, baseTx + sign + 0.5, tryY)) {
              const nudgedX = p.x + sign * Math.min(maxCornerNudge, 0.5 - Math.abs(offset) + 0.1);
              if (!overlapsSolidAt(eng, p, nudgedX, p.y)) p.x = nudgedX;
            }
          }
        }
        const stepY = Math.sign(dy) * 0.02;
        while (Math.abs(p.y - tryY) > 0.02 && !overlapsSolidAt(eng, p, p.x, p.y + stepY)) {
          p.y += stepY;
        }
      }
    }

    // Sécurité limites intérieures
    p.x = Math.max(1 + PLAYER_RADIUS, Math.min(eng.cols - 1 - PLAYER_RADIUS, p.x));
    p.y = Math.max(1 + PLAYER_RADIUS, Math.min(eng.rows - 1 - PLAYER_RADIUS, p.y));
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

    // Libère la traversée des bombes dès que le joueur est sorti de leur rayon
    for (const b of eng.bombs) {
      if (b.passThroughPlayers && b.passThroughPlayers.has(p.id)) {
        const dx = p.x - (b.tx + 0.5);
        const dy = p.y - (b.ty + 0.5);
        if (Math.hypot(dx, dy) > 0.80) {
          b.passThroughPlayers.delete(p.id);
        }
      }
    }

    const invSign = p.curse === 'invert' ? -1 : 1;
    let rawDx = (inp.dx || 0) * invSign;
    let rawDy = (inp.dy || 0) * invSign;
    const rawLen = Math.hypot(rawDx, rawDy);
    const hasInput = rawLen > 0.12;

    // Normalisation parfaite pour des diagonales à la même vitesse que les lignes droites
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
      // Inertie douce et agréable sur la glace (accélération / freinage progressifs)
      const accel = hasInput ? 7.5 : 3.2;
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
      // Réponse immédiate et ultra fluide sans inertie parasite hors glace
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
      moveWithSlide(eng, p, vx * dt, vy * dt);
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
    p.revengeCooldown = 1.1;
    p.revengeMaxCd = 2.6;
    p.moving = false;
    p.iceVx = 0;
    p.iceVy = 0;
    eng.addFloatingText(p.x, p.y - 0.45, 'FANTÔME !', '#00d4ff');
    eng.emitEvent('ghost_enter', { playerId: p.id });
    if (p.id === eng.localPlayerId && !eng.networkMode) {
      sfx.playGhostEnter();
      eng.showBanner('TU ES FANTÔME !', 'Plane librement · Espace = Frappe (1 kill = retour)', 2.4);
    }
  }

  function updateRevengePlayer(eng, p, inp, dt) {
    if (p.revengeCooldown > 0) p.revengeCooldown = Math.max(0, p.revengeCooldown - dt);

    const minX = 1.5;
    const maxX = eng.cols - 1.5;
    const minY = 1.5;
    const maxY = eng.rows - 1.5;

    // Vol spectral 360° ultra fluide dans toute l'arène (traverse blocs et bombes)
    const rx = inp.dx || 0;
    const ry = inp.dy || 0;
    const rawLen = Math.hypot(rx, ry);
    if (rawLen > 0.12) {
      const mag = Math.min(1, rawLen);
      const spd = 5.6 * mag * dt;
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
