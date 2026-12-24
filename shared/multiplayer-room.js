'use strict';

// =========================================================================
// OUTILS DE SALLE MULTIJOUEUR PARTAGÉS (lobby, décompte, spectateur, revanche)
// =========================================================================

const SharedRoom = (() => {
  function renderLobbyPlayers(opts) {
    const {
      boxEl,
      startBtnEl,
      roster,
      myId,
      isHost,
      inLobby,
      titleText,
      startReadyText,
      startWaitText = 'En attente d\'au moins 1 adversaire…',
      playerIcon = '💣'
    } = opts;

    if (!roster.length) {
      boxEl.classList.add('hidden');
      startBtnEl.classList.add('hidden');
      return;
    }
    boxEl.classList.remove('hidden');

    const frag = document.createDocumentFragment();
    const title = document.createElement('div');
    title.className = 'lobby-players-title';
    title.textContent = titleText;
    frag.appendChild(title);

    roster.forEach((p, idx) => {
      const chip = document.createElement('div');
      chip.className = 'lobby-player-chip';
      chip.appendChild(document.createTextNode(`${idx === 0 ? '👑 ' : playerIcon + ' '}${p.name}`));
      if (p.id === myId) {
        chip.appendChild(document.createTextNode(' '));
        const sm = document.createElement('small');
        sm.textContent = '(toi)';
        chip.appendChild(sm);
      }
      frag.appendChild(chip);
    });
    boxEl.replaceChildren(frag);

    if (isHost && inLobby) {
      startBtnEl.classList.remove('hidden');
      startBtnEl.disabled = roster.length < 2;
      startBtnEl.textContent = roster.length >= 2 ? startReadyText : startWaitText;
    } else {
      startBtnEl.classList.add('hidden');
    }
  }

  function runSyncedCountdown(opts) {
    const {
      matchStartUtcMs,
      clockOffsetMs,
      numEl,
      stepIntervalMs,
      timers,
      isCancelled,
      onStepSound,
      onComplete
    } = opts;

    const delayToStart = clamp(matchStartUtcMs - (Date.now() + clockOffsetMs), 200, 6000);
    const steps = ['3', '2', '1', 'GO !'];
    steps.forEach((txt, i) => {
      const t = i * stepIntervalMs;
      if (t >= delayToStart) return;
      timers.push(setTimeout(() => {
        if (isCancelled()) return;
        numEl.textContent = txt;
        if (typeof onStepSound === 'function') onStepSound(i === 3);
      }, t));
    });

    timers.push(setTimeout(() => {
      if (isCancelled()) return;
      onComplete();
    }, delayToStart));
  }

  function getSpectateCandidates(roster, myId) {
    return roster.filter((p) => p.alive && p.id !== myId);
  }

  function stepSpectateId(candidates, currentId, delta) {
    if (candidates.length <= 1) return currentId;
    const curIdx = Math.max(0, candidates.findIndex((p) => p.id === currentId));
    const nextIdx = (curIdx + delta + candidates.length) % candidates.length;
    return candidates[nextIdx].id;
  }

  function updateRematchButton(opts) {
    const { btnEl, roster, myId, gone, readySuffix = '' } = opts;
    if (gone || roster.length < 2) {
      btnEl.textContent = 'Plus assez de joueurs';
      btnEl.disabled = true;
      return;
    }
    const me = roster.find((p) => p.id === myId);
    const readyCount = roster.filter((p) => p.rematch).length;
    if (me && me.rematch) {
      btnEl.textContent = `Prêt (${readyCount}/${roster.length})…`;
      btnEl.disabled = true;
    } else {
      btnEl.textContent = readyCount > 0
        ? `🔁 Revanche (${readyCount}/${roster.length}${readySuffix})`
        : '🔁 Revanche';
      btnEl.disabled = false;
    }
  }

  return {
    renderLobbyPlayers,
    runSyncedCountdown,
    getSpectateCandidates,
    stepSpectateId,
    updateRematchButton
  };
})();
