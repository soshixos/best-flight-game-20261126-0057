// The renderer: a canvas 2D pseudo-3D chase view over the coastal valley,
// a cockpit view with a lit instrument panel, the HUD, and every screen.
// The playfield is a fixed 1280x720 logical area, scaled to the window.

import { COURSE, FIELD, PALETTE, FONT, SCORE } from './config.js';
import { makeNoise1D, makeNoise2D } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';
export const SCREEN_WIN = 'win';

const DEG = Math.PI / 180;
const FOCAL = 640;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Clouds: fixed seeds, drifting slowly with time. */
function buildClouds() {
  const clouds = [];
  for (let i = 0; i < 16; i += 1) {
    clouds.push({
      x: -900 + (i * 173) % 1800,
      y: 260 + ((i * 97) % 180),
      z: 400 + ((i * 631) % 5200),
      r: 60 + ((i * 53) % 90),
      speed: 2 + (i % 4),
    });
  }
  return clouds;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  canvas.width = FIELD.width;
  canvas.height = FIELD.height;
  const ridge = makeNoise1D(55);
  const fieldNoise = makeNoise2D(77);
  const clouds = buildClouds();

  function sky(horizonY, time) {
    const grad = ctx.createLinearGradient(0, 0, 0, horizonY + 40);
    grad.addColorStop(0, PALETTE.skyTop);
    grad.addColorStop(0.55, PALETTE.skyMid);
    grad.addColorStop(1, PALETTE.skyLow);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, FIELD.width, horizonY + 40);
    // Sun.
    ctx.fillStyle = PALETTE.sun;
    ctx.beginPath();
    ctx.arc(1050, 96, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 243, 196, 0.35)';
    ctx.beginPath();
    ctx.arc(1050, 96, 52, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Distant mountain ridge silhouette along the horizon. */
  function mountains(horizonY, headingDeg, time) {
    ctx.fillStyle = PALETTE.mountain;
    ctx.beginPath();
    ctx.moveTo(0, horizonY + 4);
    for (let sx = 0; sx <= FIELD.width; sx += 16) {
      const n = ridge(sx * 0.012 + headingDeg * 0.05);
      const y = horizonY - 14 - Math.max(0, n) * 90 - Math.max(0, ridge(sx * 0.004 + 3)) * 40;
      ctx.lineTo(sx, y);
    }
    ctx.lineTo(FIELD.width, horizonY + 4);
    ctx.closePath();
    ctx.fill();
    // Snow caps on the tallest peaks.
    ctx.fillStyle = PALETTE.mountainSnow;
    for (let sx = 0; sx <= FIELD.width; sx += 16) {
      const n = ridge(sx * 0.012 + headingDeg * 0.05);
      if (n > 0.55) {
        const y = horizonY - 14 - n * 90 - Math.max(0, ridge(sx * 0.004 + 3)) * 40;
        ctx.fillRect(sx, y, 16, 7);
      }
    }
  }

  /**
   * Project a world point into screen space. Camera sits behind and above the
   * plane, looking along its heading. Returns null when behind the camera.
   */
  function project(state, px, py, pz, horizonY) {
    const headingRad = state.heading * DEG;
    const camX = state.x - Math.sin(headingRad) * 42;
    const camY = state.alt + 11;
    const camZ = state.dist - Math.cos(headingRad) * 42;
    const dx = px - camX;
    const dy = py - camY;
    const dz = pz - camZ;
    const sinH = Math.sin(headingRad);
    const cosH = Math.cos(headingRad);
    const depth = dx * sinH + dz * cosH;
    if (depth < 4) return null;
    const lateral = dx * cosH - dz * sinH;
    const pitchRad = state.pitch * DEG * 0.45;
    const up = dy * Math.cos(pitchRad) - depth * Math.sin(pitchRad);
    const fwd = dy * Math.sin(pitchRad) + depth * Math.cos(pitchRad);
    if (fwd < 4) return null;
    return {
      x: FIELD.width / 2 + (lateral * FOCAL) / fwd,
      y: horizonY - (up * FOCAL) / fwd,
      scale: FOCAL / fwd,
      depth,
    };
  }

  /** Colour of the ground at a point, from the terrain under it. */
  function groundColour(terrainHeight, x, z, coast) {
    if (x < coast) return terrainHeight < -2 ? PALETTE.seaDeep : PALETTE.sea;
    if (Math.abs(x - coast) < 34) return PALETTE.sand;
    const onStart = z >= COURSE.startRunway.from && z <= COURSE.startRunway.to
      && Math.abs(x) < COURSE.startRunway.halfWidth;
    const onLand = z >= COURSE.landRunway.from && z <= COURSE.landRunway.to
      && Math.abs(x) < COURSE.landRunway.halfWidth;
    if (onStart || onLand) {
      if (Math.abs(x) < 2.5) return PALETTE.runwayLine;
      if (Math.abs(x) > 11.5) return '#e8e4d2';
      return PALETTE.runway;
    }
    if (terrainHeight > 150) return PALETTE.mountain;
    if (terrainHeight > 70) return PALETTE.hill;
    const n = fieldNoise(x * 0.006, z * 0.006);
    if (n > 0.55) return PALETTE.forest;
    if (n > 0.2) return PALETTE.fieldA;
    if (n > -0.15) return PALETTE.paddy;
    if (n > -0.45) return PALETTE.fieldB;
    return PALETTE.fieldC;
  }

  /** The ground as perspective quads, far to near. */
  function ground(world, horizonY) {
    const state = world.state;
    const terrainHeight = world.terrainHeight;
    // Base fill: the ground right under the camera, before the first quad row.
    const under = terrainHeight(state.x, state.dist);
    ctx.fillStyle = groundColour(under, state.x, state.dist, world.coastX(state.dist));
    ctx.fillRect(0, horizonY, FIELD.width, FIELD.height - horizonY);
    const headingRad = state.heading * DEG;
    const camZ = state.dist - Math.cos(headingRad) * 42;
    const rows = 26;
    const zStep = 62;
    const cols = 22;
    const xStep = 130;
    for (let r = rows - 1; r >= 0; r -= 1) {
      const z0 = camZ + 8 + r * zStep;
      const z1 = z0 + zStep;
      for (let c = 0; c < cols; c += 1) {
        const x0 = -1430 + c * xStep;
        const x1 = x0 + xStep;
        const cx = (x0 + x1) / 2;
        const cz = (z0 + z1) / 2;
        // Each corner carries its own height, so neighbouring quads share
        // edges exactly and no dark gaps open between them.
        const h00 = terrainHeight(x0, z0);
        const h10 = terrainHeight(x1, z0);
        const h11 = terrainHeight(x1, z1);
        const h01 = terrainHeight(x0, z1);
        const h = (h00 + h10 + h11 + h01) / 4;
        const coast = world.coastX(cz);
        const p00 = project(state, x0, h00, z0, horizonY);
        const p10 = project(state, x1, h10, z0, horizonY);
        const p11 = project(state, x1, h11, z1, horizonY);
        const p01 = project(state, x0, h01, z1, horizonY);
        if (!p00 || !p10 || !p11 || !p01) continue;
        ctx.fillStyle = groundColour(h, cx, cz, coast);
        ctx.beginPath();
        ctx.moveTo(p00.x, p00.y);
        ctx.lineTo(p10.x, p10.y);
        ctx.lineTo(p11.x, p11.y);
        ctx.lineTo(p01.x, p01.y);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  function cloudscape(state, horizonY, time) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (const cloud of clouds) {
      const z = cloud.z + ((time * cloud.speed) % 5200);
      const p = project(state, cloud.x, cloud.y, state.dist + z, horizonY);
      if (!p || p.y > horizonY + 30) continue;
      const rx = cloud.r * p.scale * 0.9;
      const ry = rx * 0.36;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** A glowing target ring, projected as an ellipse with a guide line to the ground. */
  function drawRing(world, ring, horizonY, isNext, time) {
    const state = world.state;
    const p = project(state, ring.x, ring.y, ring.z, horizonY);
    if (!p || p.depth < 150) return; // a ring right at the camera would project enormous
    const r = ring.radius * p.scale;
    if (r < 2 || r > 200) return;
    const ground = project(state, ring.x, world.terrainHeight(ring.x, ring.z), ring.z, horizonY);
    if (ground) {
      ctx.strokeStyle = 'rgba(255, 201, 60, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(ground.x, ground.y);
      ctx.stroke();
    }
    const pulse = isNext ? 1 + 0.12 * Math.sin(time * 5) : 1;
    ctx.save();
    ctx.shadowColor = PALETTE.ring;
    ctx.shadowBlur = isNext ? 26 : 12;
    ctx.strokeStyle = ring.hit ? 'rgba(126, 240, 193, 0.9)' : PALETTE.ring;
    ctx.lineWidth = Math.max(3, r * 0.09);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * pulse, r * 0.92 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = PALETTE.ringCore;
    ctx.lineWidth = Math.max(1.5, r * 0.03);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * 0.86 * pulse, r * 0.79 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** The plane itself, drawn in screen space, banking with the turn. */
  function drawPlane(world, time) {
    const state = world.state;
    const cx = FIELD.width / 2;
    const cy = 468;
    const scale = 1.05;
    // Shadow on the ground below.
    const ground = world.terrainHeight(state.x, state.dist);
    const shadow = project(state, state.x, ground + 1, state.dist + 6, 300);
    if (shadow && state.alt - ground < 220) {
      const alpha = clamp(0.4 - (state.alt - ground) / 500, 0.06, 0.4);
      ctx.fillStyle = `rgba(10, 20, 30, ${alpha})`;
      ctx.beginPath();
      ctx.ellipse(shadow.x, shadow.y, 9 * shadow.scale, 2.5 * shadow.scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.bank * DEG);
    ctx.scale(scale, scale);
    ctx.rotate(-state.pitch * DEG * 0.35);
    // Propeller disc.
    const propAngle = time * 40;
    ctx.save();
    ctx.translate(0, -2);
    ctx.rotate(propAngle % Math.PI);
    ctx.fillStyle = 'rgba(35, 39, 46, 0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 7, 62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // Wings.
    ctx.fillStyle = PALETTE.planeRed;
    ctx.beginPath();
    ctx.moveTo(-14, -4);
    ctx.lineTo(-128, 16);
    ctx.lineTo(-128, 30);
    ctx.lineTo(-12, 12);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(14, -4);
    ctx.lineTo(128, 16);
    ctx.lineTo(128, 30);
    ctx.lineTo(12, 12);
    ctx.closePath();
    ctx.fill();
    // Tail.
    ctx.fillStyle = PALETTE.planeRed;
    ctx.beginPath();
    ctx.moveTo(-8, 26);
    ctx.lineTo(-46, 52);
    ctx.lineTo(-46, 62);
    ctx.lineTo(-4, 40);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(8, 26);
    ctx.lineTo(46, 52);
    ctx.lineTo(46, 62);
    ctx.lineTo(4, 40);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.planeRed;
    ctx.beginPath();
    ctx.moveTo(-4, 24);
    ctx.lineTo(-16, -18);
    ctx.lineTo(-2, -24);
    ctx.lineTo(6, 22);
    ctx.closePath();
    ctx.fill();
    // Fuselage.
    ctx.fillStyle = PALETTE.planeWhite;
    ctx.beginPath();
    ctx.moveTo(0, -64);
    ctx.quadraticCurveTo(16, -40, 13, 0);
    ctx.quadraticCurveTo(11, 34, 0, 46);
    ctx.quadraticCurveTo(-11, 34, -13, 0);
    ctx.quadraticCurveTo(-16, -40, 0, -64);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.planeRed;
    ctx.beginPath();
    ctx.moveTo(-13, -6);
    ctx.quadraticCurveTo(0, 2, 13, -6);
    ctx.lineTo(13, 6);
    ctx.quadraticCurveTo(0, 13, -13, 6);
    ctx.closePath();
    ctx.fill();
    // Canopy.
    ctx.fillStyle = '#9fd8ef';
    ctx.beginPath();
    ctx.ellipse(0, -34, 8, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(-3, -40, 3, 7, 0.3, 0, Math.PI * 2);
    ctx.fill();
    // Registration.
    ctx.fillStyle = PALETTE.planeDark;
    ctx.font = 'bold 11px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText('PK-MRP', 0, 26);
    ctx.restore();
  }

  /** One round lit gauge: face, ticks, needle and label. */
  function gauge(x, y, r, label, value, min, max, unit, warnAt) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = PALETTE.gaugeFace;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3a4a58';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = PALETTE.gaugeLit;
    ctx.font = `bold ${Math.round(r * 0.34)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 10; i += 1) {
      const a = (-225 + i * 27) * DEG;
      const x1 = Math.cos(a) * (r - 4);
      const y1 = Math.sin(a) * (r - 4);
      const x2 = Math.cos(a) * (r - 10);
      const y2 = Math.sin(a) * (r - 10);
      ctx.strokeStyle = i >= 8 && warnAt ? PALETTE.gaugeRed : PALETTE.gaugeLit;
      ctx.lineWidth = i % 5 === 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    const frac = clamp((value - min) / (max - min), 0, 1);
    const angle = (-225 + frac * 270) * DEG;
    ctx.strokeStyle = warnAt && value >= warnAt ? PALETTE.gaugeRed : '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(angle) * (r - 12), Math.sin(angle) * (r - 12));
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.text;
    ctx.font = `bold ${Math.round(r * 0.36)}px ${FONT}`;
    ctx.fillText(String(Math.round(value)), 0, r * 0.42);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `${Math.round(r * 0.24)}px ${FONT}`;
    ctx.fillText(label, 0, -r * 0.52);
    if (unit) {
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `${Math.round(r * 0.2)}px ${FONT}`;
      ctx.fillText(unit, 0, r * 0.72);
    }
    ctx.restore();
  }

  /** Artificial horizon: a lit ball that rolls and pitches with the plane. */
  function artificialHorizon(x, y, r, state) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#3f8fd2';
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.save();
    ctx.rotate(state.bank * DEG);
    const pitchPx = clamp(state.pitch, -24, 24) * (r / 24) * 0.8;
    ctx.fillStyle = '#7a5a34';
    ctx.fillRect(-r, pitchPx, r * 2, r * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-r, pitchPx - 1.5, r * 2, 3);
    ctx.restore();
    // Fixed wings marker.
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-r * 0.62, 0);
    ctx.lineTo(-r * 0.18, 0);
    ctx.moveTo(r * 0.18, 0);
    ctx.lineTo(r * 0.62, 0);
    ctx.stroke();
    ctx.fillStyle = PALETTE.gaugeAmber;
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = '#3a4a58';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = PALETTE.text;
    ctx.font = '11px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText('ATT', x, y + r + 13);
  }

  /** Compass tape: heading numbers sliding past the centre mark. */
  function compassTape(x, y, width, heading) {
    ctx.save();
    ctx.fillStyle = 'rgba(16, 24, 32, 0.92)';
    ctx.beginPath();
    ctx.roundRect(x - width / 2, y - 15, width, 30, 6);
    ctx.fill();
    ctx.strokeStyle = '#3a4a58';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(x - width / 2, y - 15, width, 30);
    ctx.clip();
    const norm = ((heading % 360) + 360) % 360;
    for (let d = -60; d <= 60; d += 10) {
      const h = Math.round((norm + d) / 10) * 10;
      const shown = ((h % 360) + 360) % 360;
      const dx = (d - (norm - Math.round(norm / 10) * 10)) * 3.2;
      const cx = x + dx + (Math.round(norm / 10) * 10 - norm) * 3.2;
      ctx.fillStyle = shown === 0 ? PALETTE.gaugeAmber : PALETTE.text;
      ctx.font = 'bold 13px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(shown).padStart(3, '0'), cx, y);
      ctx.fillStyle = PALETTE.muted;
      ctx.fillRect(cx - 0.5, y + 11, 1, 4);
    }
    ctx.restore();
    ctx.fillStyle = PALETTE.gaugeAmber;
    ctx.beginPath();
    ctx.moveTo(x, y - 15);
    ctx.lineTo(x - 5, y - 22);
    ctx.lineTo(x + 5, y - 22);
    ctx.closePath();
    ctx.fill();
  }

  function hud(state, best, time) {
    ctx.textBaseline = 'alphabetic';
    // Top-left: the three required readouts, big and lit.
    ctx.fillStyle = PALETTE.hudShadow;
    ctx.beginPath();
    ctx.roundRect(16, 14, 330, 92, 10);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.gaugeLit;
    ctx.font = 'bold 15px ' + FONT;
    ctx.fillText('ALT', 30, 40);
    ctx.fillText('SPD', 30, 68);
    ctx.fillText('HDG', 30, 96);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = 'bold 24px ' + FONT;
    ctx.fillText(`${Math.max(0, Math.round(state.alt))} m`, 92, 42);
    ctx.fillText(`${Math.round(state.speed * 3.6)} km/h`, 92, 70);
    ctx.fillText(`${String(Math.round(((state.heading % 360) + 360) % 360)).padStart(3, '0')}°`, 92, 98);
    // Top-right: score, rings, fuel, time.
    ctx.fillStyle = PALETTE.hudShadow;
    ctx.beginPath();
    ctx.roundRect(FIELD.width - 346, 14, 330, 92, 10);
    ctx.fill();
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.gaugeAmber;
    ctx.font = 'bold 15px ' + FONT;
    ctx.fillText('SCORE', FIELD.width - 240, 40);
    ctx.fillText('RINGS', FIELD.width - 240, 68);
    ctx.fillText('TIME', FIELD.width - 240, 96);
    ctx.fillStyle = PALETTE.hudText;
    ctx.font = 'bold 24px ' + FONT;
    ctx.fillText(String(state.score), FIELD.width - 30, 42);
    ctx.fillText(`${state.ringsHit}/${COURSE.ringCount}`, FIELD.width - 30, 70);
    const mins = Math.floor(state.timeLeft / 60);
    const secs = Math.floor(state.timeLeft % 60);
    ctx.fillText(`${mins}:${String(secs).padStart(2, '0')}`, FIELD.width - 30, 98);
    // Fuel bar under the top-right panel.
    ctx.fillStyle = PALETTE.hudShadow;
    ctx.beginPath();
    ctx.roundRect(FIELD.width - 346, 112, 330, 26, 8);
    ctx.fill();
    ctx.fillStyle = '#0c1218';
    ctx.beginPath();
    ctx.roundRect(FIELD.width - 336, 119, 250, 12, 6);
    ctx.fill();
    ctx.fillStyle = state.fuel < 25 ? PALETTE.gaugeRed : PALETTE.gaugeLit;
    ctx.beginPath();
    ctx.roundRect(FIELD.width - 336, 119, Math.max(0, 250 * (state.fuel / 100)), 12, 6);
    ctx.fill();
    ctx.fillStyle = PALETTE.text;
    ctx.font = 'bold 13px ' + FONT;
    ctx.textAlign = 'left';
    ctx.fillText(`FUEL ${Math.round(state.fuel)}%`, FIELD.width - 76, 130);
    // Next-ring pointer.
    const ring = state.ringIndex < state.rings.length ? state.rings[state.ringIndex] : null;
    if (ring) {
      const distTo = Math.max(0, Math.round(ring.z - state.dist));
      ctx.fillStyle = PALETTE.hudShadow;
      ctx.beginPath();
      ctx.roundRect(FIELD.width / 2 - 130, 14, 260, 34, 8);
      ctx.fill();
      ctx.fillStyle = PALETTE.ring;
      ctx.font = 'bold 16px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillText(`◈ RING ${state.ringIndex + 1} — ${distTo} m`, FIELD.width / 2, 37);
    } else if (!state.landed) {
      ctx.fillStyle = PALETTE.hudShadow;
      ctx.beginPath();
      ctx.roundRect(FIELD.width / 2 - 130, 14, 260, 34, 8);
      ctx.fill();
      ctx.fillStyle = PALETTE.gaugeLit;
      ctx.font = 'bold 16px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillText('▸ LAND ON THE RUNWAY', FIELD.width / 2, 37);
    }
    // Centre flash message.
    if (state.messageTime > 0 && state.message) {
      ctx.font = 'bold 30px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(8, 20, 32, 0.55)';
      const w = ctx.measureText(state.message).width + 36;
      ctx.beginPath();
      ctx.roundRect(FIELD.width / 2 - w / 2, 150, w, 46, 10);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(state.message, FIELD.width / 2, 182);
    }
    // Warnings.
    if (state.stalled) {
      ctx.fillStyle = time % 1 < 0.5 ? PALETTE.gaugeRed : '#7a140e';
      ctx.font = 'bold 22px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillText('⚠ STALL — NOSE DOWN, ADD POWER', FIELD.width / 2, 220);
    } else if (state.fuel < 25 && state.fuel > 0) {
      ctx.fillStyle = PALETTE.gaugeAmber;
      ctx.font = 'bold 20px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillText('LOW FUEL — FLY THROUGH A RING FOR +9', FIELD.width / 2, 220);
    }
  }

  /** Compact lit instrument strip along the bottom (chase view). */
  function instrumentStrip(state) {
    ctx.fillStyle = 'rgba(13, 20, 28, 0.92)';
    ctx.beginPath();
    ctx.roundRect(330, FIELD.height - 108, 620, 96, 12);
    ctx.fill();
    ctx.strokeStyle = '#2c3a48';
    ctx.lineWidth = 1;
    ctx.stroke();
    artificialHorizon(392, FIELD.height - 62, 34, state);
    gauge(478, FIELD.height - 62, 34, 'ALT m', Math.max(0, state.alt), 0, 400, '', 0);
    gauge(562, FIELD.height - 62, 34, 'KM/H', state.speed * 3.6, 0, 350, '', 300);
    compassTape(695, FIELD.height - 62, 180, state.heading);
    // Throttle lever.
    ctx.fillStyle = PALETTE.text;
    ctx.font = 'bold 12px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText('THR', 830, FIELD.height - 96);
    ctx.fillStyle = '#0c1218';
    ctx.beginPath();
    ctx.roundRect(822, FIELD.height - 88, 16, 62, 5);
    ctx.fill();
    ctx.fillStyle = PALETTE.gaugeLit;
    const th = clamp(state.throttle, 0, 1);
    ctx.beginPath();
    ctx.roundRect(822, FIELD.height - 88 + (1 - th) * 52, 16, 10, 4);
    ctx.fill();
    // Warning lamps.
    const lamps = [
      { label: 'STALL', on: state.stalled, color: PALETTE.gaugeRed },
      { label: 'FUEL', on: state.fuel < 25, color: PALETTE.gaugeAmber },
      { label: 'GEAR', on: !state.airborne, color: PALETTE.gaugeLit },
    ];
    lamps.forEach((lamp, i) => {
      const lx = 872 + i * 0;
      const ly = FIELD.height - 88 + i * 26;
      ctx.fillStyle = lamp.on ? lamp.color : '#2a3540';
      ctx.beginPath();
      ctx.arc(872, ly + 6, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.text;
      ctx.font = '11px ' + FONT;
      ctx.textAlign = 'left';
      ctx.fillText(lamp.label, 884, ly + 10);
      void lx;
    });
  }

  /** Full cockpit: window pillars, glareshield and a wide lit panel. */
  function cockpit(state, horizonY) {
    // Glareshield + panel.
    ctx.fillStyle = '#141b23';
    ctx.beginPath();
    ctx.moveTo(0, FIELD.height);
    ctx.lineTo(0, 512);
    ctx.quadraticCurveTo(320, 470, 640, 470);
    ctx.quadraticCurveTo(960, 470, 1280, 512);
    ctx.lineTo(1280, FIELD.height);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.panel;
    ctx.beginPath();
    ctx.roundRect(24, 540, 1232, 168, 14);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Window pillars (kept thin so they never cover the HUD or the next ring).
    ctx.fillStyle = '#10161d';
    ctx.fillRect(0, 0, 24, 540);
    ctx.fillRect(1256, 0, 24, 540);
    ctx.beginPath();
    ctx.moveTo(632, 0);
    ctx.lineTo(648, 0);
    ctx.lineTo(644, 470);
    ctx.lineTo(636, 470);
    ctx.closePath();
    ctx.fill();
    // Engine cowl nose at the bottom centre.
    ctx.fillStyle = PALETTE.planeRed;
    ctx.beginPath();
    ctx.moveTo(560, FIELD.height);
    ctx.quadraticCurveTo(640, 560, 720, FIELD.height);
    ctx.closePath();
    ctx.fill();
    // The lit instruments.
    artificialHorizon(150, 624, 52, state);
    gauge(290, 624, 52, 'ALTITUDE', Math.max(0, state.alt), 0, 400, 'm', 0);
    gauge(430, 624, 52, 'AIRSPEED', state.speed * 3.6, 0, 350, 'km/h', 300);
    gauge(570, 624, 52, 'VERT m/s', Math.sin(state.pitch * DEG) * state.speed, -15, 15, '', 0);
    compassTape(760, 600, 220, state.heading);
    ctx.fillStyle = PALETTE.text;
    ctx.font = 'bold 13px ' + FONT;
    ctx.textAlign = 'center';
    ctx.fillText('HEADING', 760, 640);
    // Fuel gauge (vertical bar).
    ctx.fillStyle = PALETTE.text;
    ctx.font = 'bold 12px ' + FONT;
    ctx.fillText('FUEL', 930, 580);
    ctx.fillStyle = '#0c1218';
    ctx.beginPath();
    ctx.roundRect(918, 590, 24, 90, 6);
    ctx.fill();
    ctx.fillStyle = state.fuel < 25 ? PALETTE.gaugeRed : PALETTE.gaugeLit;
    ctx.beginPath();
    ctx.roundRect(918, 590 + (1 - state.fuel / 100) * 90, 24, (state.fuel / 100) * 90, 6);
    ctx.fill();
    // Throttle quadrant.
    ctx.fillStyle = PALETTE.text;
    ctx.fillText('THROTTLE', 1010, 580);
    ctx.fillStyle = '#0c1218';
    ctx.beginPath();
    ctx.roundRect(1000, 590, 20, 90, 6);
    ctx.fill();
    ctx.fillStyle = PALETTE.gaugeLit;
    ctx.beginPath();
    ctx.roundRect(1000, 590 + (1 - clamp(state.throttle, 0, 1)) * 80, 20, 10, 4);
    ctx.fill();
    // Warning lamps row.
    const lamps = [
      { label: 'STALL', on: state.stalled, color: PALETTE.gaugeRed },
      { label: 'LOW FUEL', on: state.fuel < 25, color: PALETTE.gaugeAmber },
      { label: 'RING', on: state.ringIndex > 0, color: PALETTE.gaugeLit },
    ];
    lamps.forEach((lamp, i) => {
      const lx = 1090 + i * 58;
      ctx.fillStyle = lamp.on ? lamp.color : '#2a3540';
      ctx.beginPath();
      ctx.arc(lx, 620, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.text;
      ctx.font = '10px ' + FONT;
      ctx.textAlign = 'center';
      ctx.fillText(lamp.label, lx, 648);
    });
    ctx.fillStyle = PALETTE.muted;
    ctx.font = '12px ' + FONT;
    ctx.textAlign = 'right';
    ctx.fillText('MERPATI RUNWAY  •  PK-MRP  •  C: chase view', 1240, 700);
  }

  function overlay(title, lines, accent) {
    ctx.fillStyle = 'rgba(6, 14, 22, 0.62)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.textAlign = 'center';
    ctx.fillStyle = accent;
    ctx.font = 'bold 64px ' + FONT;
    ctx.fillText(title, FIELD.width / 2, 250);
    ctx.fillStyle = PALETTE.text;
    ctx.font = '22px ' + FONT;
    lines.forEach((line, i) => {
      ctx.fillText(line, FIELD.width / 2, 310 + i * 36);
    });
  }

  function titleScreen(state, best) {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(6, 14, 22, 0.45)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 76px ' + FONT;
    ctx.fillText('MERPATI RUNWAY', FIELD.width / 2, 210);
    ctx.fillStyle = PALETTE.ring;
    ctx.font = 'bold 26px ' + FONT;
    ctx.fillText('Fly the valley. Thread the rings. Land the strip.', FIELD.width / 2, 258);
    ctx.fillStyle = PALETTE.text;
    ctx.font = '20px ' + FONT;
    ctx.fillText('← → / A D  bank & turn      ↑ ↓  pitch      W / S  throttle', FIELD.width / 2, 330);
    ctx.fillText('C  cockpit view      P  pause      R  restart      M  mute', FIELD.width / 2, 362);
    ctx.fillText('Fly through all 12 golden rings, then land on the far runway.', FIELD.width / 2, 402);
    ctx.fillText('Watch your fuel — every ring refunds +9. Mind the mountains and the sea.', FIELD.width / 2, 434);
    if (best > 0) {
      ctx.fillStyle = PALETTE.gaugeAmber;
      ctx.font = 'bold 22px ' + FONT;
      ctx.fillText(`Best score: ${best}`, FIELD.width / 2, 486);
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px ' + FONT;
    const blink = Math.floor(state.time * 1.6) % 2 === 0;
    if (blink) ctx.fillText('— Press Enter or click to fly —', FIELD.width / 2, 560);
  }

  function endScreen(state, best, won) {
    const stars = won ? (state.ringsHit >= 11 ? 3 : state.ringsHit >= 8 ? 2 : 1) : 0;
    if (won) {
      overlay('MISSION COMPLETE', [
        `Landed safely on the far runway — ${state.ringsHit}/${COURSE.ringCount} rings`,
        `Score ${state.score}   •   Best ${Math.max(best, state.score)}`,
        '★'.repeat(stars) + '☆'.repeat(3 - stars),
        'Press R or Enter to fly again',
      ], PALETTE.gaugeLit);
    } else {
      overlay('CRASHED', [
        state.crashReason || 'The flight ended',
        `Score ${state.score}   •   Rings ${state.ringsHit}/${COURSE.ringCount}   •   Best ${best}`,
        'Press R or Enter to fly again',
      ], PALETTE.gaugeRed);
    }
  }

  function draw(world, screen, best, view) {
    const state = world.state;
    const time = state.time;
    const camera = view.camera;
    const horizonY = camera === 'cockpit' ? 330 : 300 - state.pitch * 1.1 - (state.alt - 120) * 0.02;
    const horizon = clamp(horizonY, 180, 380);
    sky(horizon, time);
    mountains(horizon, state.heading, time);
    ground(world, horizon);
    cloudscape(state, horizon, time);
    // Rings, far to near.
    const sorted = [...state.rings].sort((a, b) => b.z - a.z);
    for (const ring of sorted) {
      if (ring.z < state.dist - 60 || ring.z > state.dist + 1600) continue;
      drawRing(world, ring, horizon, ring === state.rings[state.ringIndex], time);
    }
    if (camera === 'chase') {
      drawPlane(world, time);
      hud(state, best, time);
      if (screen === SCREEN_PLAY) instrumentStrip(state);
    } else {
      // The cockpit frame goes down first so the HUD always stays on top of it.
      cockpit(state, horizon);
      hud(state, best, time);
    }
    if (screen === SCREEN_TITLE) titleScreen(state, best);
    else if (screen === SCREEN_PAUSED) {
      overlay('PAUSED', ['Press P or Enter to keep flying', 'C switches the camera'], PALETTE.text);
    } else if (screen === SCREEN_OVER) endScreen(state, best, false);
    else if (screen === SCREEN_WIN) endScreen(state, best, true);
  }

  return { draw };
}
