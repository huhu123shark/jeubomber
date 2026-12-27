'use strict';

// =========================================================================
// POINT D'ENTRÉE & BOUCLE FIXE 60 HZ — JEUBOMBER
// =========================================================================

(function main() {
  InputController.initControls();
  Menus.initBindings();

  engine.onMatchEnd = (winnerIdx) => {
    if (engine.networkMode && Multi.isActive()) {
      Multi.onHostMatchEnd(winnerIdx);
    } else {
      HUD.showSoloResultModal(winnerIdx);
    }
  };

  // Aperçu aléatoire plein écran de l'arène en arrière-plan du hub
  engine.config.playerCount = 8;
  engine.config.mapType = 'random_pick';
  engine.config.preset = 'random';
  engine.startRound(Date.now() >>> 0);
  engine.phase = 'menu';
  Menus.updateBgArenaLabel();
  Renderer.resizeCanvas();

  // Déclenche automatiquement la présentation animée (roulette de tirage) à chaque manche (Solo & Multi manches 2+)
  engine.eventListeners.push((ev) => {
    if (ev.type === 'round_start' && engine.phase === 'intro' && !document.body.classList.contains('in-menu')) {
      MatchIntro.play({
        round: ev.round,
        map: ev.map,
        preset: ev.preset,
        mutator: ev.mutator,
        cols: ev.cols,
        rows: ev.rows,
        startBombs: ev.startBombs,
        startRange: ev.startRange,
        startSpeed: ev.startSpeed,
        timeLimit: ev.timeLimit,
        randomMap: ev.randomMap,
        randomPreset: ev.randomPreset,
        randomMutator: ev.randomMutator,
        durationMs: ev.durationMs || 5200
      });
    }
  });

  let lastFrameTime = performance.now();
  let accumulator = 0;

  function mainLoop(nowMs) {
    const dt = Math.min(0.05, (nowMs - lastFrameTime) * 0.001);
    lastFrameTime = nowMs;
    accumulator += dt;

    while (accumulator >= FIXED_DT) {
      const localInput = InputController.readLocalInput();
      if (engine.phase === 'playing' && engine.inputListeners.length > 0) {
        const packet = { tick: engine.tick, playerId: engine.localPlayerId, ...localInput };
        for (const fn of engine.inputListeners) {
          try { fn(packet); } catch (err) { console.error(err); }
        }
      }

      if (engine.networkMode && !engine.isHost) {
        Multi.onGuestTick(localInput);
        engine.step(localInput);
      } else {
        engine.step(localInput);
        if (engine.networkMode && engine.isHost) {
          Multi.onHostTick();
        }
      }
      accumulator -= FIXED_DT;
    }

    Renderer.renderGame(nowMs);
    HUD.updateHUD(nowMs);
    requestAnimationFrame(mainLoop);
  }

  requestAnimationFrame(mainLoop);
})();
