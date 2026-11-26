// Keyboard + mouse input. Keys are read every frame; one-shot actions
// (confirm, pause, camera, restart, mute) are queued and taken once.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_CAMERA = 4;
export const ACTION_RESTART = 8;
export const ACTION_MUTE = 16;

export function createInput(canvas) {
  const keys = new Set();
  let queued = 0;
  let click = null;

  function keyDown(event) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(event.key)) {
      event.preventDefault();
    }
    if (event.repeat) return;
    keys.add(event.key.toLowerCase());
    if (event.key === ' ' || event.key === 'Enter') queued |= ACTION_CONFIRM;
    if (event.key.toLowerCase() === 'p' || event.key === 'Escape') queued |= ACTION_PAUSE;
    if (event.key.toLowerCase() === 'c') queued |= ACTION_CAMERA;
    if (event.key.toLowerCase() === 'r') queued |= ACTION_RESTART;
    if (event.key.toLowerCase() === 'm') queued |= ACTION_MUTE;
  }

  function keyUp(event) {
    keys.delete(event.key.toLowerCase());
  }

  function pointerDown(event) {
    const rect = canvas.getBoundingClientRect();
    click = {
      x: ((event.clientX - rect.left) / rect.width) * 1280,
      y: ((event.clientY - rect.top) / rect.height) * 720,
    };
    queued |= ACTION_CONFIRM;
  }

  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  canvas.addEventListener('pointerdown', pointerDown);

  function takeActions() {
    const actions = queued;
    queued = 0;
    return actions;
  }

  function takeClick() {
    const point = click;
    click = null;
    return point;
  }

  /** Steering from the held keys: bank -1..1, pitch -1..1 (up positive), throttle 0..1. */
  function controls() {
    const left = keys.has('arrowleft') || keys.has('a');
    const right = keys.has('arrowright') || keys.has('d');
    const up = keys.has('arrowup');
    const down = keys.has('arrowdown');
    const throttleUp = keys.has('w');
    const throttleDown = keys.has('s');
    return {
      bank: (right ? 1 : 0) - (left ? 1 : 0),
      pitch: (up ? 1 : 0) - (down ? 1 : 0),
      throttleUp,
      throttleDown,
    };
  }

  return { takeActions, takeClick, controls };
}
