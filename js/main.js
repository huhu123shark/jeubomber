'use strict';

// =========================================================================
// POINT D'ENTRÉE, API MULTIJOUEUR EXTERNE & BOUCLE FIXE 60 HZ
// =========================================================================

window.BombermanMultiplayerAPI = {
  setNetworkMode(enabled, localPlayerId = 0) {
    engine.networkMode = !!enabled;
    engine.localPlayerId = localPlayerId;
  },
  configureMatch(config) {
    UI.hideAllModals();
    engine.configureMatch(config);
    Renderer.resizeCanvas();
  },
  onLocalInput(callback) {
    if (typeof callback === 'function') engine.inputListeners.push(callback);
  },
  applyRemoteInput(playerId, inputPacket) {
    engine.setRemoteInput(playerId, inputPacket);
  },
  exportSnapshot() { return engine.exportSnapshot(); },
  importSnapshot(snapshot) { engine.importSnapshot(snapshot); },
  onGameEvent(callback) {
    if (typeof callback === 'function') engine.eventListeners.push(callback);
  },
  getTick() { return engine.tick; },
  getLocalPlayerId() { return engine.localPlayerId; }
};

(function main() {
  InputController.initControls();
  UI.initBindings();

  engine.onMatchEnd = (winnerIdx) => {
    if (engine.networkMode && Multi.isActive()) {
      Multi.onHostMatchEnd(winnerIdx);
    } else {
      UI.showSoloResultModal(winnerIdx);
    }
  };

  // Aperçu de l'arène derrière le menu d'accueil
  engine.startRound(20050519);
  engine.phase = 'menu';
  Renderer.resizeCanvas();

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
    UI.updateHUD(nowMs);
    requestAnimationFrame(mainLoop);
  }

  requestAnimationFrame(mainLoop);
})();
