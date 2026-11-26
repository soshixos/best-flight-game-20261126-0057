// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The game
// moves between five screens: title, play, paused, game over and mission complete.
//
// ?seed=N fixes the course. ?shot=start|play|cockpit|end (with &seed=N) stages that scene
// instead of running the loop, paints it twice and sets window.__shotReady for a screenshot.
import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_OVER, EVENT_RING, EVENT_TOUCHDOWN, EVENT_WIN } from './world.js';
import { ACTION_CAMERA, ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, ACTION_RESTART, createInput } from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

/** Procedural sound: engine hum, ring chime and crash thud. No audio files. */
const sound = (() => {
  let audio = null;
  let engine = null;
  let engineGain = null;
  let muted = false;
  function ensure() {
    if (audio) return;
    try {
      audio = new (window.AudioContext || window.webkitAudioContext)();
      engine = audio.createOscillator();
      engine.type = 'sawtooth';
      engine.frequency.value = 70;
      engineGain = audio.createGain();
      engineGain.gain.value = 0;
      const filter = audio.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      engine.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(audio.destination);
      engine.start();
    } catch {
      audio = null;
    }
  }
  function blip(frequency, seconds, type, volume) {
    if (!audio || muted) return;
    try {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(volume, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + seconds);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + seconds);
    } catch {
      // Sound is garnish: never let it break the game.
    }
  }
  return {
    unlock() { ensure(); if (audio && audio.resume) audio.resume().catch(() => {}); },
    toggleMute() { muted = !muted; if (engineGain) engineGain.gain.value = 0; return muted; },
    engine(throttle, airborne) {
      if (!audio || muted || !engineGain) return;
      engineGain.gain.value = airborne ? 0.02 + throttle * 0.05 : throttle * 0.04;
      engine.frequency.value = 55 + throttle * 75;
    },
    ring() { blip(880, 0.35, 'sine', 0.25); setTimeout(() => blip(1318, 0.4, 'sine', 0.2), 90); },
    crash() { blip(60, 0.7, 'sawtooth', 0.4); },
    touchdown() { blip(523, 0.25, 'sine', 0.2); setTimeout(() => blip(784, 0.35, 'sine', 0.2), 120); },
    win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => blip(f, 0.4, 'sine', 0.22), i * 130)); },
  };
})();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world, scene.screen, scene.best, { camera: scene.camera });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let camera = 'chase';
  let throttle = 0;
  let accumulator = 0;
  let last = performance.now();

  // Screen readers (and anyone watching the page's text) hear the screen changes and each ring.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    world.reset();
    throttle = 0;
    accumulator = 0;
    screen = SCREEN_PLAY;
    sound.unlock();
    announce('Flying. Throttle with W and S, steer with the arrow keys.');
  }

  function endGame(won) {
    screen = won ? SCREEN_WIN : SCREEN_OVER;
    if (world.state.score > best) {
      best = world.state.score;
      saveBest(best);
    }
    sound.engine(0, false);
    if (won) {
      sound.win();
      announce(`Mission complete. Score ${world.state.score}. Best ${best}.`);
    } else {
      sound.crash();
      announce(`${world.state.crashReason}. Score ${world.state.score}. Best ${best}.`);
    }
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = sound.toggleMute();
      announce(muted ? 'Muted.' : 'Sound on.');
    }
    if (actions & ACTION_CAMERA) {
      camera = camera === 'chase' ? 'cockpit' : 'chase';
      announce(camera === 'cockpit' ? 'Cockpit view.' : 'Chase view.');
    }
    if (actions & ACTION_RESTART && screen !== SCREEN_TITLE) startGame();
    else if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER || screen === SCREEN_WIN)) startGame();
    else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      sound.engine(0, false);
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Flying.');
    }
    if (actions & ACTION_CONFIRM) sound.unlock();
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      world.step(STEP, world.autopilot(), true);
      return;
    }
    const keys = input.controls();
    if (keys.throttleUp) throttle = Math.min(1, throttle + 0.9 * STEP);
    if (keys.throttleDown) throttle = Math.max(0, throttle - 0.9 * STEP);
    const events = world.step(STEP, { bank: keys.bank, pitch: keys.pitch, throttle }, false);
    sound.engine(throttle, world.state.airborne);
    if (events & EVENT_RING) {
      sound.ring();
      announce(`Ring ${world.state.ringsHit}. Score ${world.state.score}.`);
    }
    if (events & EVENT_TOUCHDOWN) sound.touchdown();
    if (events & EVENT_WIN) endGame(true);
    else if (events & EVENT_OVER) endGame(false);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world, screen, best, { camera });
  }

  // Exposed for play-testing and debugging (read-only use): the live world.
  window.__merpati = world;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      sound.engine(0, false);
      announce('Paused.');
    }
  });

  announce('Merpati Runway. Press Enter or click to fly.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
