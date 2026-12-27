'use strict';

// =========================================================================
// CONTRÔLEUR D'ENTRÉES (CLAVIER + JOYSTICK ANALOGIQUE + DÉTONATEUR + ÉMOTES)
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

  window.addEventListener('blur', () => {
    inputState.keys.clear();
    inputState.touchDx = 0;
    inputState.touchDy = 0;
    inputState.touchBtns = { A: false, B: false };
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
    const maxRadius = 46;
    const deadzone = 7;

    function resetJoystickVisual() {
      joyBase.classList.remove('active');
      padKnob.style.transform = 'translate(-50%, -50%)';
    }

    function updateFixedOrigin() {
      const baseRect = joyBase.getBoundingClientRect();
      padOriginX = baseRect.left + baseRect.width * 0.5;
      padOriginY = baseRect.top + baseRect.height * 0.5;
    }

    function handlePadPointer(clientX, clientY, isStart = false) {
      if (isStart) {
        // Joystick ANCRÉ : ne dérive jamais pendant le déplacement du pouce !
        updateFixedOrigin();
        joyBase.classList.add('active');
      }

      const rx = clientX - padOriginX;
      const ry = clientY - padOriginY;
      const dist = Math.hypot(rx, ry);
      if (dist < deadzone) {
        inputState.touchDx = 0;
        inputState.touchDy = 0;
        padKnob.style.transform = 'translate(-50%, -50%)';
        return;
      }

      const nr = Math.min(maxRadius, dist);
      const nx = rx / dist;
      const ny = ry / dist;
      padKnob.style.transform = `translate(calc(-50% + ${(nx * nr).toFixed(1)}px), calc(-50% + ${(ny * nr).toFixed(1)}px))`;

      const mag = Math.min(1, (dist - deadzone) / (maxRadius - deadzone));
      inputState.touchDx = +(nx * mag).toFixed(3);
      inputState.touchDy = +(ny * mag).toFixed(3);
      inputState.touchLastAxis = Math.abs(nx) >= Math.abs(ny) ? 'x' : 'y';
    }

    padZone.addEventListener('pointerdown', (e) => {
      sfx.unlock(); e.preventDefault();
      padPointerId = e.pointerId;
      padZone.setPointerCapture(e.pointerId);
      handlePadPointer(e.clientX, e.clientY, true);
    });
    padZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== padPointerId) return;
      e.preventDefault();
      handlePadPointer(e.clientX, e.clientY, false);
    });
    const releasePad = (e) => {
      if (e.pointerId !== padPointerId) return;
      padPointerId = null;
      inputState.touchDx = 0;
      inputState.touchDy = 0;
      resetJoystickVisual();
    };
    padZone.addEventListener('pointerup', releasePad);
    padZone.addEventListener('pointercancel', releasePad);

    const btnPointers = new Map();
    document.querySelectorAll('.pad-btn').forEach((btn) => {
      const key = btn.dataset.btn;
      btn.addEventListener('pointerdown', (e) => {
        sfx.unlock(); e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        btnPointers.set(e.pointerId, { btn, key });
        inputState.touchBtns[key] = true;
        btn.classList.add('pressed');
        if (navigator.vibrate) { try { navigator.vibrate(15); } catch (_) {} }
      });
      const endBtn = (e) => {
        const rec = btnPointers.get(e.pointerId);
        if (!rec) return;
        btnPointers.delete(e.pointerId);
        inputState.touchBtns[rec.key] = false;
        rec.btn.classList.remove('pressed');
      };
      btn.addEventListener('pointerup', endBtn);
      btn.addEventListener('pointercancel', endBtn);
    });

    if (('ontouchstart' in window) || (navigator.maxTouchPoints > 0)) {
      document.body.classList.add('touch-active');
      const toggle = document.getElementById('btn-touch-toggle');
      if (toggle) toggle.classList.add('active');
    }
  }

  return { readLocalInput, initControls, setEmoteHandler };
})();
