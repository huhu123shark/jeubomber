'use strict';

// =========================================================================
// CONTRÔLEUR D'ENTRÉES PRO MOBILE — JOYSTICK FLOTTANT DYNAMIQUE + MULTI-TOUCH
// =========================================================================

const InputController = (() => {
  const inputState = {
    keys: new Set(),
    lastAxis: 'x',
    touchDx: 0,
    touchDy: 0,
    touchLastAxis: 'x',
    touchBtns: { A: false, B: false }
  };

  let emoteHandler = null;

  const KEY_UP    = new Set(['ArrowUp', 'KeyW']);
  const KEY_DOWN  = new Set(['ArrowDown', 'KeyS']);
  const KEY_LEFT  = new Set(['ArrowLeft', 'KeyA']);
  const KEY_RIGHT = new Set(['ArrowRight', 'KeyD']);
  const KEY_A     = new Set(['Space', 'KeyJ']);
  const KEY_B     = new Set(['KeyE', 'KeyK', 'ShiftLeft', 'ShiftRight']);
  const EMOTE_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4'];

  function isTextInputFocused() {
    const el = document.activeElement;
    return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
  }

  function setEmoteHandler(fn) { emoteHandler = fn; }

  window.addEventListener('keydown', (e) => {
    if (isTextInputFocused()) return;
    sfx.unlock();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    const emIdx = EMOTE_KEYS.indexOf(e.code);
    if (emIdx >= 0 && !e.repeat && typeof emoteHandler === 'function') {
      emoteHandler(EMOTES[emIdx]);
      return;
    }
    if (!inputState.keys.has(e.code)) {
      if (KEY_LEFT.has(e.code) || KEY_RIGHT.has(e.code)) inputState.lastAxis = 'x';
      if (KEY_UP.has(e.code) || KEY_DOWN.has(e.code)) inputState.lastAxis = 'y';
    }
    inputState.keys.add(e.code);
  }, { passive: false });

  window.addEventListener('keyup', (e) => { inputState.keys.delete(e.code); });

  function resetAllTouch() {
    inputState.touchDx = 0;
    inputState.touchDy = 0;
    inputState.touchBtns.A = false;
    inputState.touchBtns.B = false;
  }

  window.addEventListener('blur', () => {
    inputState.keys.clear();
    resetAllTouch();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      inputState.keys.clear();
      resetAllTouch();
    }
  });

  function readLocalInput() {
    let dx = inputState.touchDx;
    let dy = inputState.touchDy;
    const lastAxis = (dx !== 0 || dy !== 0) ? inputState.touchLastAxis : inputState.lastAxis;

    const kUp = [...KEY_UP].some((c) => inputState.keys.has(c));
    const kDown = [...KEY_DOWN].some((c) => inputState.keys.has(c));
    const kLeft = [...KEY_LEFT].some((c) => inputState.keys.has(c));
    const kRight = [...KEY_RIGHT].some((c) => inputState.keys.has(c));

    if (dx === 0 && dy === 0) {
      if (kLeft && !kRight) dx = -1;
      else if (kRight && !kLeft) dx = 1;
      if (kUp && !kDown) dy = -1;
      else if (kDown && !kUp) dy = 1;
    }

    const btnA = inputState.touchBtns.A || [...KEY_A].some((c) => inputState.keys.has(c));
    const btnB = inputState.touchBtns.B || [...KEY_B].some((c) => inputState.keys.has(c));
    return { dx, dy, lastAxis, btnA, btnB };
  }

  function initControls() {
    const padZone = document.getElementById('pad-zone');
    const joyBase = document.getElementById('joystick-base');
    const padKnob = document.getElementById('pad-knob');

    let padPointerId = null;
    let padOriginX = 0;
    let padOriginY = 0;
    let zoneRect = null;
    const maxRadius = 44;
    const deadzone = 6;
    const fullSpeedDist = 26; // Atteint 100% de vitesse tôt pour des virages hyper réactifs en couloir !

    function resetJoystickVisual() {
      joyBase.classList.remove('active');
      joyBase.style.left = '';
      joyBase.style.top = '';
      padKnob.style.transform = 'translate3d(-50%, -50%, 0)';
    }

    function placeDynamicOrigin(clientX, clientY) {
      zoneRect = padZone.getBoundingClientRect();
      const halfBase = 56;
      const localX = Math.max(halfBase, Math.min(zoneRect.width - halfBase, clientX - zoneRect.left));
      const localY = Math.max(halfBase, Math.min(zoneRect.height - halfBase, clientY - zoneRect.top));
      padOriginX = zoneRect.left + localX;
      padOriginY = zoneRect.top + localY;
      joyBase.style.left = `${localX.toFixed(1)}px`;
      joyBase.style.top = `${localY.toFixed(1)}px`;
      joyBase.classList.add('active');
    }

    function handlePadMove(clientX, clientY) {
      const rx = clientX - padOriginX;
      const ry = clientY - padOriginY;
      const dist = Math.hypot(rx, ry);

      if (dist < deadzone) {
        inputState.touchDx = 0;
        inputState.touchDy = 0;
        padKnob.style.transform = 'translate3d(-50%, -50%, 0)';
        return;
      }

      let nx = rx / dist;
      let ny = ry / dist;

      // Aide subtile aux couloirs (snap cardinal doux dans un cône de ±18° autour des 4 axes)
      const ax = Math.abs(nx);
      const ay = Math.abs(ny);
      if (ax > 0.94) { ny = 0; nx = nx < 0 ? -1 : 1; }
      else if (ay > 0.94) { nx = 0; ny = ny < 0 ? -1 : 1; }

      const visualR = Math.min(maxRadius, dist);
      const kx = (rx / dist) * visualR;
      const ky = (ry / dist) * visualR;
      padKnob.style.transform = `translate3d(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px), 0)`;

      // Courbe de réponse nerveuse : pleine vitesse dès ~60% de course du pouce
      const mag = Math.min(1, (dist - deadzone) / (fullSpeedDist - deadzone));
      inputState.touchDx = +(nx * mag).toFixed(2);
      inputState.touchDy = +(ny * mag).toFixed(2);
      inputState.touchLastAxis = ax >= ay ? 'x' : 'y';
    }

    padZone.addEventListener('pointerdown', (e) => {
      if (padPointerId !== null) return;
      sfx.unlock();
      e.preventDefault();
      padPointerId = e.pointerId;
      try { padZone.setPointerCapture(e.pointerId); } catch (_) {}
      // Joystick flottant : se centre instantanément sous le pouce -> zéro à-coup involontaire !
      placeDynamicOrigin(e.clientX, e.clientY);
      padKnob.style.transform = 'translate3d(-50%, -50%, 0)';
      inputState.touchDx = 0;
      inputState.touchDy = 0;
    }, { passive: false });

    padZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== padPointerId) return;
      e.preventDefault();
      handlePadMove(e.clientX, e.clientY);
    }, { passive: false });

    const releasePad = (e) => {
      if (e.pointerId !== padPointerId) return;
      padPointerId = null;
      inputState.touchDx = 0;
      inputState.touchDy = 0;
      resetJoystickVisual();
    };
    padZone.addEventListener('pointerup', releasePad);
    padZone.addEventListener('pointercancel', releasePad);
    padZone.addEventListener('lostpointercapture', releasePad);

    const btnPointers = new Map();
    document.querySelectorAll('.pad-btn').forEach((btn) => {
      const key = btn.dataset.btn;
      btn.addEventListener('pointerdown', (e) => {
        sfx.unlock();
        e.preventDefault();
        try { btn.setPointerCapture(e.pointerId); } catch (_) {}
        btnPointers.set(e.pointerId, { btn, key });
        inputState.touchBtns[key] = true;
        btn.classList.add('pressed');
        if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) {} }
      }, { passive: false });

      const endBtn = (e) => {
        const rec = btnPointers.get(e.pointerId);
        if (!rec) return;
        btnPointers.delete(e.pointerId);
        inputState.touchBtns[rec.key] = false;
        rec.btn.classList.remove('pressed');
      };
      btn.addEventListener('pointerup', endBtn);
      btn.addEventListener('pointercancel', endBtn);
      btn.addEventListener('lostpointercapture', endBtn);
    });

    // Détection tactile fiable (iOS, Android, tablettes)
    const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || window.matchMedia('(pointer: coarse)').matches;
    if (isTouch) {
      document.body.classList.add('touch-active');
      const toggle = document.getElementById('btn-touch-toggle');
      if (toggle) toggle.classList.add('active');
    }
  }

  return { readLocalInput, initControls, setEmoteHandler };
})();
