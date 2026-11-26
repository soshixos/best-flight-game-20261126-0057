// The screenshot scenes behind ?shot=start|play|cockpit|end. Each one plays the real rules
// forward from a fresh world for a fixed time, steered by the world's autopilot, so the frame
// is what a real flight looks like and the same seed always gives the same frame.
import { STEP } from './config.js';
import { EVENT_OVER, EVENT_WIN } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN } from './render.js';

const START_SECONDS = 6;
const PLAY_SECONDS = 30;
const END_LIMIT_SECONDS = 600;

/**
 * Fly the autopilot for up to `seconds`, stopping early on win or crash.
 * Returns the event bitmask that ended the flight (0 if time ran out).
 */
function fly(world, seconds) {
  let events = 0;
  for (let i = 0; i < seconds / STEP; i += 1) {
    events = world.step(STEP, world.autopilot(), false);
    if (events & (EVENT_OVER | EVENT_WIN)) break;
  }
  return events;
}

/**
 * Set `world` to the named scene (start, play, cockpit or end; any other name is
 * start) and return the screen to draw over it, the best score to show and the
 * camera to draw it with.
 */
export function stageShot(name, world) {
  world.reset();
  if (name !== 'play' && name !== 'cockpit' && name !== 'end') {
    for (let i = 0; i < START_SECONDS / STEP; i += 1) world.step(STEP, world.autopilot(), true);
    return { screen: SCREEN_TITLE, best: 0, camera: 'chase' };
  }
  if (name === 'end') {
    let events = fly(world, END_LIMIT_SECONDS);
    if (events & EVENT_OVER) {
      // The autopilot crashed: fly again and stop mid-course for a played end frame.
      world.reset();
      events = fly(world, 150);
    }
    const won = (events & EVENT_WIN) !== 0;
    return { screen: won ? SCREEN_WIN : SCREEN_OVER, best: world.state.score, camera: 'chase' };
  }
  // Play / cockpit: a mid-course frame with rings already scored and one ahead.
  let events = fly(world, PLAY_SECONDS);
  if (events & EVENT_OVER) {
    world.reset();
    fly(world, 14);
  }
  return { screen: SCREEN_PLAY, best: world.state.score, camera: name === 'cockpit' ? 'cockpit' : 'chase' };
}
