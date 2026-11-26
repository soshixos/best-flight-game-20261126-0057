// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical area;
// the renderer scales it to the window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** The course: a coastal valley flight from the home strip to the far strip. */
export const COURSE = {
  length: 6800, // metres of course; the landing strip starts at this distance
  ringCount: 12,
  ringRadius: 30, // metres; fly through the glowing ring to score
  firstRingAt: 500,
  ringSpacing: 460,
  startRunway: { from: 0, to: 320, halfWidth: 14 },
  landRunway: { from: 6800, to: 7160, halfWidth: 14 },
  /** Where the best score is kept between visits (this browser only). */
  bestKey: 'merpati-runway.best',
};

export const PLANE = {
  /** Cruise speed the throttle aims for at full power, m/s. */
  cruiseSpeed: 58,
  minSpeed: 26, // below this the wing stops flying: the nose drops
  maxSpeed: 96,
  accel: 14, // m/s^2 gained at full throttle
  drag: 0.055, // per-second speed loss fraction
  climbRate: 9.5, // m/s at full up pitch and cruise speed
  sinkRate: 12, // m/s at full down pitch
  turnRate: 26, // degrees of heading per second at full bank
  maxBank: 55, // degrees of roll
  bankSpeed: 140, // degrees of roll per second toward the commanded bank
  pitchSpeed: 90, // degrees of pitch command per second
  maxPitch: 24, // degrees nose up / down
  fuelBurn: 0.42, // fuel points per second at cruise throttle
  fuelPerRing: 9, // fuel points refunded for each ring flown through
  startFuel: 100,
  startAlt: 2, // metres above the home strip at the start of the takeoff roll
  startSpeed: 0,
};

export const SCORE = {
  ringBase: 100,
  comboStep: 25, // extra points per step of the combo chain
  landBase: 500,
  landFuelBonus: 4, // points per fuel point left on landing
  landTimeBonus: 2, // points per second left on the sortie clock
  sortieSeconds: 240, // the sortie clock; land before it runs out
};

export const PALETTE = {
  skyTop: '#2f6fb4',
  skyMid: '#7db6e4',
  skyLow: '#cfe8f7',
  sun: '#fff3c4',
  sea: '#1d6f9e',
  seaDeep: '#155a82',
  sand: '#e8d194',
  fieldA: '#5da244',
  fieldB: '#74b957',
  fieldC: '#8a9a3f',
  paddy: '#3f8f4f',
  forest: '#2e6b34',
  hill: '#7d8a6a',
  mountain: '#5c6b7a',
  mountainSnow: '#e8eef2',
  runway: '#3a3f45',
  runwayLine: '#f5f0dc',
  ring: '#ffc93c',
  ringCore: '#fff2b0',
  planeRed: '#d43d2a',
  planeWhite: '#f7f4ec',
  planeDark: '#23272e',
  panel: '#1d2733',
  panelEdge: '#0e141b',
  gaugeFace: '#101820',
  gaugeLit: '#7ef0c1',
  gaugeAmber: '#ffb347',
  gaugeRed: '#ff5a4e',
  hudText: '#ffffff',
  hudShadow: 'rgba(8, 20, 32, 0.85)',
  text: '#eef4f8',
  muted: '#b9c8d4',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export const BEST_KEY = COURSE.bestKey;
