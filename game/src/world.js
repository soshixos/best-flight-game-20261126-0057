// The world: the coastal valley, the ring course, the plane's flight model and
// the rules (rings, fuel, crashes, landing). Pure simulation — no drawing here.

import { COURSE, PLANE, SCORE, STEP } from './config.js';
import { makeNoise1D, makeNoise2D } from './random.js';

export const EVENT_RING = 1;
export const EVENT_MISS = 2;
export const EVENT_OVER = 4;
export const EVENT_WIN = 8;
export const EVENT_TOUCHDOWN = 16;

const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth01 = (t) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/** Build the ring course from the seed: lateral sway and altitude per ring. */
function buildRings(seed) {
  const rings = [];
  for (let i = 0; i < COURSE.ringCount; i += 1) {
    rings.push({
      z: COURSE.firstRingAt + i * COURSE.ringSpacing,
      x: 170 * Math.sin(i * 0.85 + 0.6),
      y: 130 + 50 * Math.sin(i * 1.25 + 0.3),
      radius: COURSE.ringRadius,
      hit: false,
    });
  }
  return rings;
}

/** Where the coastline sits at distance z (sea is to the left of it). */
export function coastX(z) {
  return -300 + 130 * Math.sin(z * 0.00035) + 70 * Math.sin(z * 0.0011 + 2.1);
}

export function createWorld(random) {
  const noise1 = makeNoise1D(101);
  const noise2 = makeNoise2D(202);
  const seed = Math.floor(random() * 4294967296);
  void seed;

  /** Height of the ground (metres) at lateral x and distance z. */
  function terrainHeight(x, z) {
    const onStartStrip = z >= COURSE.startRunway.from - 40 && z <= COURSE.startRunway.to + 40
      && Math.abs(x) < COURSE.startRunway.halfWidth + 8;
    const onLandStrip = z >= COURSE.landRunway.from - 40 && z <= COURSE.landRunway.to + 40
      && Math.abs(x) < COURSE.landRunway.halfWidth + 8;
    if (onStartStrip || onLandStrip) return 0;
    if (x < coastX(z)) return -6; // the sea
    const rolling = 16 + 22 * noise2(x * 0.004, z * 0.004) + 10 * noise1(z * 0.002);
    const valleyWall = Math.pow(Math.max(0, Math.abs(x) - 420) / 700, 2) * 190;
    const farRidge = Math.pow(Math.max(0, Math.abs(x) - 900) / 500, 2) * 260;
    let height = Math.max(-6, rolling + valleyWall + farRidge);
    // Flatten the approach corridor into the landing strip: the valley floor
    // sinks to the strip so a gentle final approach never meets a hill.
    const corridor = smooth01((z - 5400) / 800) * (1 - smooth01((Math.abs(x) - 60) / 160));
    height *= 1 - corridor * 0.96;
    return height;
  }

  function freshState() {
    return {
      time: 0,
      timeLeft: SCORE.sortieSeconds,
      dist: 0,
      x: 0,
      alt: PLANE.startAlt,
      speed: PLANE.startSpeed,
      heading: 0, // degrees; 0 flies straight down the course
      bank: 0,
      pitch: 0,
      throttle: 0,
      fuel: PLANE.startFuel,
      score: 0,
      combo: 0,
      ringsHit: 0,
      ringIndex: 0,
      rings: buildRings(7),
      airborne: false,
      rolling: false,
      landed: false,
      crashed: false,
      crashReason: '',
      stalled: false,
      message: '',
      messageTime: 0,
    };
  }

  const state = freshState();

  function reset() {
    const next = freshState();
    for (const key of Object.keys(next)) state[key] = next[key];
  }

  /** The next ring the pilot should aim for, or null once the course is done. */
  function nextRing() {
    return state.ringIndex < state.rings.length ? state.rings[state.ringIndex] : null;
  }

  /**
   * The autopilot: steers toward the next ring, then lines up on the landing
   * strip. Used by the title screen, the screenshots and the end scene.
   */
  function autopilot() {
    if (state.landed) {
      // Rollout: stay on the strip, throttle closed, let the brakes stop us.
      return { bank: 0, pitch: 0, throttle: 0 };
    }
    const ring = nextRing();
    let targetX = 0;
    let targetAlt = 120;
    let throttle = 0.85;
    if (ring) {
      targetX = ring.x;
      targetAlt = ring.y;
    } else if (state.dist < COURSE.landRunway.from - 1000) {
      targetX = 0;
      targetAlt = 110;
      throttle = 0.7;
    } else {
      // Final approach: line up on the strip and descend on a gentle slope
      // started a kilometre out, so the plane arrives slow and low.
      targetX = 0;
      targetAlt = Math.max(2, 110 - (state.dist - (COURSE.landRunway.from - 1000)) * 0.108);
      throttle = state.alt < 40 ? 0.38 : 0.45;
    }
    if (!state.airborne) {
      // Takeoff roll: hold the strip, then rotate once flying speed is reached.
      return { bank: 0, pitch: state.speed > 36 ? 0.7 : 0, throttle: 1 };
    }
    const errX = targetX - state.x;
    const bank = clamp(errX * 0.02 - state.heading * 0.06, -1, 1);
    let pitch = clamp((targetAlt - state.alt) / 28, -1, 1);
    // Never dive steeply when low: a gentle flare keeps the approach survivable.
    if (state.alt < 30) pitch = Math.max(pitch, -0.4);
    return { bank, pitch, throttle };
  }

  /**
   * Advance the world one fixed step. `controls` is { bank, pitch, throttle }
   * each in [-1, 1] (throttle in [0, 1]). In attract mode the plane never
   * crashes: a crash restarts the flight instead. Returns an event bitmask.
   */
  function step(dt, controls, attract) {
    const s = state;
    let events = 0;
    s.time += dt;
    if (!attract) s.timeLeft = Math.max(0, s.timeLeft - dt);
    if (s.messageTime > 0) s.messageTime -= dt;

    const throttle = s.landed ? 0 : (s.fuel > 0 ? clamp(controls.throttle ?? 0, 0, 1) : 0);
    s.throttle = throttle;

    // --- speed: throttle pulls toward its target, climb bleeds speed ---
    const targetSpeed = throttle * 96;
    s.speed += (targetSpeed - s.speed) * Math.min(1, 0.45 * dt);
    s.speed -= Math.sin(s.pitch * DEG) * 7 * dt;
    if (s.landed && s.rolling) s.speed = Math.max(0, s.speed - 22 * dt); // braking on the strip
    s.speed = clamp(s.speed, 0, PLANE.maxSpeed);

    // --- bank, heading and lateral motion ---
    const bankTarget = clamp(controls.bank ?? 0, -1, 1) * PLANE.maxBank;
    const bankDelta = clamp(bankTarget - s.bank, -PLANE.bankSpeed * dt, PLANE.bankSpeed * dt);
    s.bank += bankDelta;
    // Turning right (positive bank) swings the nose right: heading grows.
    s.heading += (s.bank / PLANE.maxBank) * PLANE.turnRate * dt;
    s.heading = clamp(s.heading, -70, 70);

    const headingRad = s.heading * DEG;
    const forward = Math.cos(headingRad) * s.speed;
    s.dist += forward * dt;
    s.x += Math.sin(headingRad) * s.speed * dt;
    s.x += Math.sin(s.bank * DEG) * s.speed * 0.3 * dt;

    // --- pitch and altitude ---
    const pitchTarget = clamp(controls.pitch ?? 0, -1, 1) * PLANE.maxPitch;
    s.pitch += clamp(pitchTarget - s.pitch, -PLANE.pitchSpeed * dt, PLANE.pitchSpeed * dt);
    const ground = terrainHeight(s.x, s.dist);
    const onGround = s.alt <= ground + 1.5;

    s.stalled = s.airborne && s.speed < PLANE.minSpeed;
    let vertical = Math.sin(s.pitch * DEG) * s.speed;
    if (s.stalled) vertical = Math.min(vertical, -14); // the nose drops
    if (!s.airborne) {
      if (!s.landed && s.speed > 36 && s.pitch > 4) {
        s.airborne = true;
        s.message = 'Airborne!';
        s.messageTime = 2;
      } else {
        s.alt = ground + PLANE.startAlt;
        s.rolling = true;
      }
    }
    if (s.airborne) {
      s.alt += vertical * dt;
      s.rolling = false;
    }

    // --- fuel ---
    if (s.airborne || s.speed > 5) s.fuel = Math.max(0, s.fuel - PLANE.fuelBurn * (0.35 + throttle) * dt);

    // --- rings: crossing a ring's plane scores or breaks the combo ---
    const ring = nextRing();
    if (ring && s.dist >= ring.z && s.dist - forward * dt < ring.z) {
      const dx = s.x - ring.x;
      const dy = s.alt - ring.y;
      if (Math.hypot(dx, dy) < ring.radius) {
        ring.hit = true;
        s.ringsHit += 1;
        s.combo += 1;
        s.score += SCORE.ringBase + (s.combo - 1) * SCORE.comboStep;
        s.fuel = Math.min(100, s.fuel + PLANE.fuelPerRing);
        s.message = `Ring ${s.ringsHit}/${COURSE.ringCount}  +${SCORE.ringBase + (s.combo - 1) * SCORE.comboStep}`;
        s.messageTime = 2;
        events |= EVENT_RING;
      } else {
        s.combo = 0;
        s.message = 'Ring missed';
        s.messageTime = 1.5;
        events |= EVENT_MISS;
      }
      s.ringIndex += 1;
    }

    // --- the landing strip ---
    const onLandStrip = s.dist >= COURSE.landRunway.from && s.dist <= COURSE.landRunway.to
      && Math.abs(s.x) < COURSE.landRunway.halfWidth;
    if (onLandStrip && s.airborne && s.alt <= ground + 3.5 && s.speed < 58 && Math.abs(s.bank) < 22
      && Math.abs(s.heading) < 14 && vertical > -9) {
      s.airborne = false;
      s.rolling = true;
      s.landed = true;
      s.alt = ground + PLANE.startAlt;
      s.message = 'Touchdown!';
      s.messageTime = 2.5;
      events |= EVENT_TOUCHDOWN;
    }
    if (s.landed && s.rolling && s.speed < 6) {
      const fuelBonus = Math.round(s.fuel) * SCORE.landFuelBonus;
      const timeBonus = Math.round(s.timeLeft) * SCORE.landTimeBonus;
      s.score += SCORE.landBase + fuelBonus + timeBonus;
      events |= EVENT_WIN;
      return events;
    }

    // --- crashes ---
    const nowGround = terrainHeight(s.x, s.dist);
    const overSea = s.x < coastX(s.dist);
    if (s.airborne && s.alt <= nowGround + 0.5) {
      if (attract) {
        reset();
        return 0;
      }
      s.crashed = true;
      if (overSea) s.crashReason = 'Ditched in the sea';
      else if (nowGround > 120) s.crashReason = 'Flew into a mountain';
      else s.crashReason = 'Crashed into the ground';
      events |= EVENT_OVER;
      return events;
    }
    if (!attract && s.timeLeft <= 0 && !s.landed) {
      s.crashed = true;
      s.crashReason = 'Out of time — the sortie clock ran out';
      events |= EVENT_OVER;
      return events;
    }
    if (s.dist > COURSE.landRunway.to + 500 && !s.landed) {
      if (attract) {
        reset();
        return 0;
      }
      s.crashed = true;
      s.crashReason = 'Overshot the landing strip';
      events |= EVENT_OVER;
      return events;
    }
    return events;
  }

  return {
    state,
    reset,
    step,
    terrainHeight,
    coastX,
    nextRing,
    autopilot,
  };
}
