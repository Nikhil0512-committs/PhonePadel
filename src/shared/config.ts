import type { CharacterId, CourtTheme, Difficulty, ShotType } from './types.js';

export interface CharacterProfile {
  id: CharacterId;
  name: string;
  modelUrl: string;
  accentColor: string;
  styleTag: string;
  speedMult: number;
  powerMult: number;
  spinMult: number;
  timingBonusMs: number;
  touchPrecision: number;
  superName: string;
  superShot: ShotType;
  displayStats: {
    pwr: number; // 1..10
    spd: number;
    spn: number;
  };
}

export interface CourtThemeConfig {
  id: CourtTheme;
  label: string;
  sky: string;
  fog: string;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunColor: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  fillColor: string;
  fillIntensity: number;
  grass: string;
  apron: string;
  inner: string;
  kitchen: string;
  lineColor: string;
  cloudColor: string;
  fogNear: number;
  fogFar: number;
  exposure: number;
}

export interface DifficultyConfig {
  label: string;
  reactionDelayMs: number;
  moveSpeedMps: number;
  reachX: number;
  reachZ: number;
  aimErrorM: number;
  mistakeChance: number;
  smashAggression: number;
  dinkPreference: number;
  powerScale: number;
  timingJitterMs: number;
}

export interface ShotProfile {
  minSpeed: number;
  maxSpeed: number;
  defaultSpinTop: number;
  targetClearanceM: number;
  maxArcHeightM: number;
}

/**
 * Single source of truth for all PhonePadel tuning constants.
 * No gameplay, physics, rules, networking, or swing thresholds should be scattered outside this file.
 */
export const GAME_CONFIG = {
  appName: 'PhonePadel',
  configVersion: '3.0.0',

  characters: [
    {
      id: 'jake',
      name: 'Jake',
      modelUrl: '/models/jake.glb',
      accentColor: '#3b8ef3',
      styleTag: 'All-Rounder',
      speedMult: 1.0,
      powerMult: 1.0,
      spinMult: 1.0,
      timingBonusMs: 35,
      touchPrecision: 1.0,
      superName: 'Golden Drive',
      superShot: 'drive',
      displayStats: { pwr: 8, spd: 8, spn: 7 },
    },
    {
      id: 'marcus',
      name: 'Marcus',
      modelUrl: '/models/marcus.glb',
      accentColor: '#f5b727',
      styleTag: 'Power Hitter',
      speedMult: 0.93,
      powerMult: 1.15,
      spinMult: 0.96,
      timingBonusMs: 0,
      touchPrecision: 0.95,
      superName: 'Thunder Smash',
      superShot: 'smash',
      displayStats: { pwr: 10, spd: 7, spn: 6 },
    },
    {
      id: 'maya',
      name: 'Maya',
      modelUrl: '/models/maya.glb',
      accentColor: '#ff708d',
      styleTag: 'Net Tactician',
      speedMult: 1.12,
      powerMult: 0.95,
      spinMult: 1.06,
      timingBonusMs: 18,
      touchPrecision: 1.25,
      superName: 'Laser Volley',
      superShot: 'volley',
      displayStats: { pwr: 7, spd: 10, spn: 8 },
    },
    {
      id: 'ryan',
      name: 'Ryan',
      modelUrl: '/models/ryan.glb',
      accentColor: '#38c76f',
      styleTag: 'Spin Master',
      speedMult: 1.02,
      powerMult: 0.97,
      spinMult: 1.38,
      timingBonusMs: 10,
      touchPrecision: 1.08,
      superName: 'Banana Slice',
      superShot: 'slice',
      displayStats: { pwr: 7, spd: 8, spn: 10 },
    },
    {
      id: 'kai',
      name: 'Kai',
      modelUrl: '/models/kai.glb',
      accentColor: '#f26a46',
      styleTag: 'Sun Striker',
      speedMult: 1.04,
      powerMult: 1.1,
      spinMult: 0.98,
      timingBonusMs: 12,
      touchPrecision: 1.0,
      superName: 'Sunstrike',
      superShot: 'bandeja',
      displayStats: { pwr: 9, spd: 8, spn: 7 },
    },
    {
      id: 'mira',
      name: 'Mira',
      modelUrl: '/models/mira.glb',
      accentColor: '#59bdba',
      styleTag: 'Rally Ace',
      speedMult: 1.08,
      powerMult: 0.96,
      spinMult: 1.08,
      timingBonusMs: 28,
      touchPrecision: 1.28,
      superName: 'Mirror Drop',
      superShot: 'drop',
      displayStats: { pwr: 7, spd: 9, spn: 9 },
    },
    {
      id: 'rowan',
      name: 'Rowan',
      modelUrl: '/models/rowan.glb',
      accentColor: '#e7b94c',
      styleTag: 'Spin Wizard',
      speedMult: 0.98,
      powerMult: 0.98,
      spinMult: 1.42,
      timingBonusMs: 14,
      touchPrecision: 1.12,
      superName: 'Gold Vortex',
      superShot: 'topspin',
      displayStats: { pwr: 8, spd: 7, spn: 10 },
    },
    {
      id:'nia', name:'Nia', modelUrl:'/models/nia.glb', accentColor:'#dd7cff',
      styleTag:'Net Artist', speedMult:1.07, powerMult:.98, spinMult:1.16,
      timingBonusMs:22, touchPrecision:1.14, superName:'Orchid Flash', superShot:'volley',
      displayStats:{pwr:7,spd:9,spn:9},
    },
    {
      id:'axel', name:'Axel', modelUrl:'/models/axel.glb', accentColor:'#bcff4a',
      styleTag:'Counterpuncher', speedMult:1.01, powerMult:1.09, spinMult:1.04,
      timingBonusMs:18, touchPrecision:1.05, superName:'Lime Lightning', superShot:'drive',
      displayStats:{pwr:9,spd:8,spn:7},
    },
    {
      id:'zane',name:'Zane',modelUrl:'/models/zane.glb',accentColor:'#44efff',
      styleTag:'Legendary · Sprinter',speedMult:1.15,powerMult:.98,spinMult:1.03,
      timingBonusMs:15,touchPrecision:1.05,superName:'Sonic Cut',superShot:'slice',
      displayStats:{pwr:7,spd:10,spn:8},
    },
    {
      id:'aria',name:'Aria',modelUrl:'/models/aria.glb',accentColor:'#ff87ca',
      styleTag:'Legendary · Precision',speedMult:1.04,powerMult:1,spinMult:1.15,
      timingBonusMs:26,touchPrecision:1.2,superName:'Prism Arc',superShot:'topspin',
      displayStats:{pwr:7,spd:8,spn:10},
    },
    {
      id:'rex',name:'Rex',modelUrl:'/models/rex.glb',accentColor:'#ff9145',
      styleTag:'Legendary · Power',speedMult:.98,powerMult:1.12,spinMult:1.02,
      timingBonusMs:12,touchPrecision:1,superName:'Meteor Strike',superShot:'smash',
      displayStats:{pwr:10,spd:7,spn:7},
    },
  ] satisfies readonly CharacterProfile[],

  themes: {
    tokyo: {
      id:'tokyo',label:'Neon Tokyo',sky:'#181037',fog:'#653b89',fogNear:16,fogFar:70,
      hemiSky:'#bdeeff',hemiGround:'#472b77',hemiIntensity:1.55,sunColor:'#fff0ff',sunIntensity:1.95,
      sunPos:[5,14,7],fillColor:'#ff68cc',fillIntensity:.8,grass:'#1e143d',apron:'#111734',
      inner:'#184681',kitchen:'#7037a1',lineColor:'#eeffff',cloudColor:'#f93fb5',exposure:1.1,
    },
    royal: {
      id:'royal',label:'Royal Courtyard',sky:'#f8dbb8',fog:'#ffc498',fogNear:19,fogFar:78,
      hemiSky:'#fff2dd',hemiGround:'#735143',hemiIntensity:1.35,sunColor:'#fff0cd',sunIntensity:2,
      sunPos:[-6,14,7],fillColor:'#aecaff',fillIntensity:.65,grass:'#889463',apron:'#452c4c',
      inner:'#206352',kitchen:'#296d81',lineColor:'#fff5ce',cloudColor:'#fff1d5',exposure:1.1,
    },
    volcano: {
      id:'volcano',label:'Volcanic Island',sky:'#fb6642',fog:'#d45c55',fogNear:16,fogFar:76,
      hemiSky:'#ffd1ca',hemiGround:'#5b3450',hemiIntensity:1.55,sunColor:'#ffefda',sunIntensity:1.98,
      sunPos:[4,13,7],fillColor:'#ff7844',fillIntensity:.77,grass:'#46213b',apron:'#24192d',
      inner:'#293b60',kitchen:'#a04447',lineColor:'#fff8df',cloudColor:'#ffa765',exposure:1.15,
    },
    sakura: {
      id: 'sakura',
      label: 'Sakura Shrine',
      sky: '#ffbb87',
      fog: '#ffb59b',
      hemiSky: '#ffe3dc',
      hemiGround: '#583854',
      hemiIntensity: 1.4,
      sunColor: '#fff4df',
      sunIntensity: 1.9,
      sunPos: [6, 14, 7],
      fillColor: '#9fc0ff',
      fillIntensity: 0.6,
      grass: '#4b9298',
      apron: '#462643',
      inner: '#156466',
      kitchen: '#ae4662',
      lineColor: '#f4f7fb',
      cloudColor: '#232c40',
      fogNear: 14,
      fogFar: 64,
      exposure: 1.12,
    },
    fjord: {
      id: 'fjord',
      label: 'Aurora Fjord',
      sky: '#12345b',
      fog: '#57739c',
      hemiSky: '#bcdeff',
      hemiGround: '#263d72',
      hemiIntensity: 1.4,
      sunColor: '#edf8ff',
      sunIntensity: 1.9,
      sunPos: [6, 14, 7],
      fillColor: '#a8b8ff',
      fillIntensity: 0.45,
      grass: '#11446c',
      apron: '#142d58',
      inner: '#185689',
      kitchen: '#157779',
      lineColor: '#f4f7fb',
      cloudColor: '#ff9a82',
      fogNear: 14,
      fogFar: 64,
      exposure: 1.08,
    },
    orbit: {
      id: 'orbit',
      label: 'Saturn Ring',
      sky: '#140c37',
      fog: '#321c53',
      hemiSky: '#d6cafa',
      hemiGround: '#533882',
      hemiIntensity: 1.4,
      sunColor: '#ffedd7',
      sunIntensity: 1.9,
      sunPos: [6, 14, 7],
      fillColor: '#ff3fb4',
      fillIntensity: 0.4,
      grass: '#1e143f',
      apron: '#212254',
      inner: '#4d398c',
      kitchen: '#196296',
      lineColor: '#f4f7fb',
      cloudColor: '#1d1850',
      fogNear: 45,
      fogFar: 160,
      exposure: 1.14,
    },
    coastline: {
      id: 'coastline',
      label: 'Coastline',
      sky: '#7ec4e0',
      fog: '#bfe0ea',
      hemiSky: '#e8f7ff',
      hemiGround: '#b59773',
      hemiIntensity: 1.55,
      sunColor: '#ffecc9',
      sunIntensity: 2.35,
      sunPos: [10, 22, 11],
      fillColor: '#9ad0eb',
      fillIntensity: 0.55,
      grass: '#4d99b1',
      apron: '#cf9d69',
      inner: '#307d9b',
      kitchen: '#4aafa1',
      lineColor: '#f4f7fb',
      cloudColor: '#ffffff',
      fogNear: 48,
      fogFar: 180,
      exposure: 1.12,
    },
    skyline: {
      id: 'skyline',
      label: 'Skyline',
      sky: '#1d2740',
      fog: '#2c3959',
      hemiSky: '#9ec4ff',
      hemiGround: '#242e40',
      hemiIntensity: 1.15,
      sunColor: '#ffdcb0',
      sunIntensity: 1.65,
      sunPos: [-9, 20, 12],
      fillColor: '#8aaeff',
      fillIntensity: 0.65,
      grass: '#273843',
      apron: '#35495c',
      inner: '#5356a1',
      kitchen: '#268d92',
      lineColor: '#f4f7fb',
      cloudColor: '#2a3758',
      fogNear: 52,
      fogFar: 210,
      exposure: 1.15,
    },
    baseline: {
      id: 'baseline',
      label: 'Baseline',
      sky: '#121821',
      fog: '#17202b',
      hemiSky: '#dfe9ff',
      hemiGround: '#4a4339',
      hemiIntensity: 1.35,
      sunColor: '#fff1d6',
      sunIntensity: 2.05,
      sunPos: [6, 18, 9],
      fillColor: '#b3caff',
      fillIntensity: 0.65,
      grass: '#17202b',
      apron: '#b1a08d',
      inner: '#1e6881',
      kitchen: '#4aa4a7',
      lineColor: '#f4f7fb',
      cloudColor: '#222b38',
      fogNear: 46,
      fogFar: 160,
      exposure: 1.14,
    },
  } satisfies Record<CourtTheme, CourtThemeConfig>,

  padelWalls: {
    backWallZ: 8.15,
    sideWallX: 3.95,
    backWallHeight: 3.3,
    sideWallHeight: 3.0,
    restitution: 0.82,
    spinKick: 0.06,
  },

  superShot: {
    maxCharge: 100,
    chargeOnPerfect: 35,
    chargeOnHit: 16,
    chargeOnPointWon: 12,
    speedMultiplier: 1.24,
    spinMultiplier: 1.45,
  },

  juices: {
    onFireThreshold: 5,
    blazingThreshold: 10,
    slowMoScale: 0.35,
    slowMoDurationMs: 880,
    bigSmashKmh: 82,
  },

  court: {
    width: 6.1, // meters (20 ft)
    length: 13.41, // meters (44 ft)
    halfWidth: 3.05,
    halfLength: 6.705,
    kitchenDepth: 2.13, // meters (7 ft from net on each side)
    netHeightSideline: 0.91, // meters (36 in)
    netHeightCenter: 0.86, // meters (34 in)
    lineWidth: 0.0508, // 2 inches
    /** Numerical tolerance for the ground contact point on a painted line. */
    lineTouchTolerance: 1e-6,
    apronMarginX: 3.2,
    apronMarginZ: 3.8,
  },

  ball: {
    radius: 0.037, // ~74 mm outdoor pickleball diameter
    mass: 0.026, // kg
    gravity: 9.81, // m/s^2
    airDrag: 0.052, // quadratic drag factor (tuned for hollow pickleball + snappy arcade feel)
    magnusFactor: 0.068, // lively spin lift/dip/curve so topspin & slice look unmistakably distinct
    spinDecayPerSec: 0.35,
    restitutionGround: 0.72,
    groundFriction: 0.88,
    spinBounceTransfer: 0.04,
    restitutionNet: 0.18,
    netCordClipSpeedLoss: 0.55,
    netThickness: 0.06,
    wallZ: -2.4, // wall sits slightly past the net side in Stage 3 wall rally
    wallRestitution: 0.78,
    wallHeight: 3.6,
    fixedDt: 1 / 120, // 120 physics steps per second
    maxFrameDt: 0.05,
    maxSubsteps: 10,
    maxSimulationTimePred: 4.0,
    stoppedSpeedThreshold: 0.35,
    stoppedHeightThreshold: 0.06,
  },

  rules: {
    pointsToWin: 11,
    targetScoreOptions: [5, 7, 11, 15, 21] as const,
    winBy: 2,
    serveSeconds: 10,
    /** Match serves use the upward swing of a volley serve. */
    strictUnderhandFault: true,
    /** Minimum lift considered a clean underhand serve (below this shows warning or fault). */
    underhandMinLift: 0.001,
    /** Avatar foot radius used when checking kitchen line contact (line counts as in kitchen). */
    playerFootMargin: 0.05,
  },

  hitting: {
    baseTimingWindowMs: 180, // ±180 ms around ball reaching avatar
    perfectWindowMs: 65,
    maxRttCompensationMs: 180,
    /** Buffers slightly-early phone swings and fires as soon as ball enters the hit window. */
    swingBufferMs: 100,
    playerContactZ: 6.1, // default player baseline zone Z
    playerReachX: 1.48,
    playerReachZ: 1.38,
    autoRunSpeedMps: 6.8,
    /** Assisted depth control (auto X + manual Z via phone rocker / W & S). */
    assistedDepthSpeedMps: 6.0,
    assistedMinZBehindKitchen: 2.38,
    assistedMinZInKitchen: 1.25,
    assistedMaxZ: 7.45,
    /** Legacy bias kept only for reference; human players never receive timing-induced horizontal aim reversal. */
    earlyLateCrossBias: 0,
    /** Maximum lateral aim span factor (applied to halfWidth - 0.34). */
    faceAngleAimShiftM: 2.71,
    aimAssistStrength: 0.78, // 0 = raw, 1 = always snapped inside legal court
    powerRiskStart: 0.94,
    /** Min/max reachable ball height (m) for valid player contact. */
    minContactHeightM: 0.03,
    maxContactHeightM: 2.48,
    /** Thresholds for wide, consistent, noise-resistant motion shot classification. */
    dinkMaxPower: 0.35,
    dinkMaxDistFromNet: 4.0,
    dropMaxPower: 0.35,
    dropMinDistFromNet: 4.0,
    volleyMaxDistFromNet: 4.6,
    volleyMinPower: 0.3,
    topspinMinLift: 0.24,
    topspinMinPower: 0.38,
    sliceMaxLift: -0.2,
    sliceMaxPower: 0.88,
    lobMinLift: 0.45,
    lobMinPower: 0.22,
    bandejaMaxLift: -0.22,
    bandejaMinPower: 0.42,
    bandejaMaxPower: 0.74,
    bandejaMinBallHeight: 1.05,
    smashMaxLift: -0.32,
    smashMinPower: 0.72,
    smashMinBallHeight: 1.05,
    serveMinPower: 0.25,
    serveDefaultPower: 0.56,
    shots: {
      serve: {
        minSpeed: 7.8,
        maxSpeed: 11.4,
        defaultSpinTop: 1.6,
        targetClearanceM: 0.38,
        maxArcHeightM: 2.2,
      },
      dink: {
        minSpeed: 4.2,
        maxSpeed: 6.2,
        defaultSpinTop: 1.1,
        targetClearanceM: 0.2,
        maxArcHeightM: 1.55,
      },
      drop: {
        minSpeed: 5.2,
        maxSpeed: 7.4,
        defaultSpinTop: 2.4,
        targetClearanceM: 0.72,
        maxArcHeightM: 2.8,
      },
      drive: {
        minSpeed: 8.2,
        maxSpeed: 16.4,
        defaultSpinTop: 2.0,
        targetClearanceM: 0.26,
        maxArcHeightM: 2.1,
      },
      topspin: {
        minSpeed: 10.2,
        maxSpeed: 17.6,
        defaultSpinTop: 8.6,
        targetClearanceM: 0.68,
        maxArcHeightM: 3.1,
      },
      slice: {
        minSpeed: 7.8,
        maxSpeed: 13.6,
        defaultSpinTop: -5.8,
        targetClearanceM: 0.22,
        maxArcHeightM: 1.9,
      },
      volley: {
        minSpeed: 12.2,
        maxSpeed: 17.4,
        defaultSpinTop: -1.6,
        targetClearanceM: 0.14,
        maxArcHeightM: 1.65,
      },
      lob: {
        minSpeed: 6.0,
        maxSpeed: 8.8,
        defaultSpinTop: -1.6,
        targetClearanceM: 2.35,
        maxArcHeightM: 5.6,
      },
      bandeja: {
        minSpeed: 10.2,
        maxSpeed: 14.2,
        defaultSpinTop: -6.2,
        targetClearanceM: 0.24,
        maxArcHeightM: 2.1,
      },
      smash: {
        minSpeed: 16.5,
        maxSpeed: 23.0,
        defaultSpinTop: 3.2,
        targetClearanceM: 0.14,
        maxArcHeightM: 2.3,
      },
    } satisfies Record<ShotType, ShotProfile>,
  },

  wallRally: {
    targetMinY: 0.92,
    targetMaxY: 2.35,
    wallZ: -2.2,
    feedHeight: 1.25,
    feedDelayMs: 900,
    idealReboundSpeedMin: 6.2,
    idealReboundSpeedMax: 13.8,
    bounceAllowedBeforeHit: 2, // forgiving arcade practice wall
    playerZ: 5.4,
  },

  ai: {
    easy: {
      label: 'Easy',
      reactionDelayMs: 290,
      moveSpeedMps: 3.05,
      reachX: 1.15,
      reachZ: 1.0,
      aimErrorM: 1.25,
      mistakeChance: 0.12,
      smashAggression: 0.2,
      dinkPreference: 0.2,
      powerScale: 0.58,
      timingJitterMs: 120,
    },
    medium: {
      label: 'Medium',
      reactionDelayMs: 255,
      moveSpeedMps: 3.42,
      reachX: 1.18,
      reachZ: 1.12,
      aimErrorM: 0.78,
      mistakeChance: 0.10,
      smashAggression: 0.38,
      dinkPreference: 0.35,
      powerScale: 0.74,
      timingJitterMs: 75,
    },
    hard: {
      label: 'Hard',
      reactionDelayMs: 120,
      moveSpeedMps: 5.05,
      reachX: 1.48,
      reachZ: 1.22,
      aimErrorM: 0.38,
      mistakeChance: 0.035,
      smashAggression: 0.8,
      dinkPreference: 0.48,
      powerScale: 0.88,
      timingJitterMs: 36,
    },
  } satisfies Record<Difficulty, DifficultyConfig>,

  sensorValidation: {
    maxAccelMps2: 140,
    maxGravityMps2: 180,
    maxGyroDegPerSec: 3600,
    minDtSec: 0.001,
    maxDtSec: 0.14,
    frozenSampleCount: 14,
    stuckZeroAccelMag: 0.0001,
    stuckZeroGravityDelta: 0.85,
  },

  sensorFusion: {
    /** Time constant (s) for gravity low-pass estimation when phone is calm vs actively swinging. */
    gravityTauIdleSec: 0.18,
    gravityTauSwingSec: 1.15,
    /** Complementary filter correction gain pulling gyro quaternion toward measured gravity (1/s). */
    accelTiltCorrectionRate: 2.2,
    /** Max gyro magnitude (deg/s) considered calm enough for full gravity correction. */
    calmGyroDegPerSec: 65,
    /** Max linear accel (m/s^2) considered calm enough for full gravity correction. */
    calmAccelMps2: 3.8,
    /** Exponential decay time constant (s) for short-window velocity during active stroke vs stillness. */
    velocityDecayActiveSec: 0.32,
    velocityDecayIdleSec: 0.035,
    /** Max duration (ms) velocity integration remains live during a stroke to eliminate drift. */
    maxVelocityIntegrationMs: 360,
    /** Ring buffer duration (ms) kept for contact-local window extraction. */
    ringBufferDurationMs: 650,
    /** Resting stillness speed/accel/gyro cutoffs. */
    stillAccelMps2: 2.1,
    stillGyroDegPerSec: 28,
  },

  aiming: {
    /** Neutral aim deadzone in [-1, 1] so micro-jitter aims straight down the center. */
    deadzone: 0.08,
    /** Max fraction of court half-width used by full aimX = ±1. */
    maxTargetFraction: 0.94,
    /** Minimum directional confidence below which aimX falls back deterministically to center (0). */
    minDirectionConfidence: 0.55,
    /** Contact-local velocity extraction window relative to strike timestamp (ms). */
    velocityWindowBeforeMs: 80,
    velocityWindowAfterMs: 25,
    /** Human players NEVER get timing-induced horizontal aim reversal. */
    allowTimingAimBias: false,
    /** Minimum reliable lateral/forward stroke speed (m/s) used as denominator in aimX ratio. */
    minReliableSpeedMps: 0.65,
    /** Hysteresis band preventing rapid aim sign flip near deadzone. */
    deadzoneHysteresis: 0.03,
  },

  spin: {
    maxTopspin: 10.5,
    maxBackspin: -8.0,
    maxSidespin: 4.5,
    /** Per-shot max lateral sidespin driven exclusively by explicit spinIntent (decoupled from aimX & side). */
    shotSideSpinMax: {
      serve: 1.5,
      dink: 0.6,
      drop: 0.8,
      drive: 1.4,
      topspin: 2.2,
      slice: 3.4,
      volley: 1.2,
      lob: 0.5,
      bandeja: 3.8,
      smash: 1.4,
    } satisfies Record<ShotType, number>,
  },

  solver: {
    maxIterations: 12,
    toleranceM: 0.08,
    clearancePasses: 8,
    maxFlightTimeSec: 2.15,
    minFlightTimeSec: 0.28,
  },

  timing: {
    /** Max bounded detection latency subtracted from receive time (ms). */
    maxDetectionLatencyMs: 280,
    /** Max bounded one-way network latency compensated via history lookup (ms). */
    maxOneWayLatencyMs: 140,
    /** Duration (ms) of screen-side timestamped rally snapshot history. */
    historyDurationMs: 550,
  },

  calibration: {
    version: 3,
    storageKey: 'phonepadel.calibration.v3',
    neutralHoldMs: 2000,
    maxNeutralAccelStd: 1.6,
    maxNeutralGyroStd: 22,
    minSamplesPerGesture: 3,
    minLeftRightSeparation: 0.35,
  },

  swingDetection: {
    /** Minimum linear acceleration magnitude (m/s^2) to enter swing candidate (tuned so gentle dinks register). */
    accelStartThreshold: 6.4,
    /** Minimum rotation rate magnitude (deg/s) to enter swing candidate. */
    rotStartThreshold: 105,
    /** Minimum time past peak before emitting a modest impulse so a wind-up waits for the real strike (ms). */
    peakWindowMs: 32,
    /** Extended wait for weak/wind-up impulses (< strongScoreThreshold) so follow-up real strikes replace them (ms). */
    windupWaitMs: 108,
    /** Combined score above which a stroke is unmistakably a real strike and emits promptly. */
    strongScoreThreshold: 4.0,
    /** Hard cap if acceleration keeps climbing before forcing immediate emit (ms). */
    maxPeakWaitMs: 215,
    /** Ignore subsequent swings after emission to suppress follow-through and recovery (ms). */
    cooldownMs: 300,
    /** Recovery threshold ratio below start threshold to allow early re-arming for rapid volleys. */
    recoveryAccelRatio: 0.65,
    recoveryGyroRatio: 0.65,
    recoveryHoldMs: 45,
    /** Floor references so gentle calibration cannot make slow swings saturate to power=1.0. */
    minPracticePeakAccel: 22.0,
    defaultMaxAccel: 34.0,
    minPracticePeakRot: 320,
    defaultMaxRot: 580,
    /** Reference forward stroke speed (m/s) for power curve normalization. */
    minRefStrokeSpeedMps: 2.8,
    /** Power curve mapping parameters: power = clamp(((ratio - floor) / span)^exp). */
    powerCurveFloor: 0.21,
    powerCurveSpan: 0.98,
    powerCurveExp: 0.92,
    /** Stillness / noise floor (m/s^2 and deg/s). */
    noiseFloorAccel: 1.5,
    noiseFloorRot: 20,
    /** Low-pass smoothing alpha fallback (replaced by time-dependent tau in sensorFusion). */
    gravityAlphaIdle: 0.14,
    gravityAlphaSwing: 0.025,
    /** Deadzone on aimX/faceAngle so minor wrist tremor aims straight ahead. */
    faceAngleDeadzone: 0.08,
    /** Number of practice swings during calibration. */
    practiceSwingsRequired: 3,
    /** Hold duration facing the screen during calibration (ms). */
    neutralHoldMs: 2000,
    /** Ring buffer length for debug graphs & recording. */
    graphHistorySamples: 180,
    maxRecordSamples: 1500,
    /**
     * Platform axis sign multipliers.
     * iOS Safari historically reports linear acceleration inverted relative to Android Chrome.
     * Applied EXACTLY ONCE inside sensorFusion.ts.
     */
    platformAccelSign: {
      android: 1,
      ios: -1,
      desktop: 1,
    },
    /** Lift estimation scale relative to player-relative vertical velocity, pitch rotation, and tilt. */
    liftVelYWeight: 0.55,
    liftRotBetaWeight: 0.0018,
    liftAccelUpWeight: 0.028,
    liftGravityZWeight: 0.06,
    /** Directional aim weights (legacy fallback when velocity is unreliable). */
    faceAnglePathWeight: 0.62,
    faceAngleYawWeight: 0.0022,
    faceAngleYawBlend: 0.45,
    faceAngleGravityXWeight: 0.05,
    /** Live sensor telemetry throttle for Stage 1 / debug view on the screen (Hz). */
    telemetryHz: 20,
  },

  server: {
    defaultPort: 3000,
    roomCodeLength: 4,
    roomCodeAlphabet: 'ABCDEFGHJKLMNPQRSTUVWXYZ', // omit I and O to avoid confusion
    maxPlayersPerRoom: 2,
    emptyRoomExpiryMs: 10 * 60 * 1000, // 10 minutes
    cleanupIntervalMs: 30 * 1000,
    pingIntervalMs: 3500,
    pingIntervalP2pActiveMs: 6000,
    maxMessageBytes: 32 * 1024,
    disconnectGraceMs: 600,
  },

  webrtc: {
    enabled: true,
    iceServers: [
      { urls: 'stun:stun.cloudflare.com:3478' },
      { urls: 'stun:stun.l.google.com:19302' },
    ],
    iceCandidatePoolSize: 4,
    directAttemptMs: 3000,
    /** Frequent tiny UDP keepalive pings prevent phone Wi-Fi 802.11 power-save spikes (~100 B/s). */
    pingIntervalMs: 400,
    connectTimeoutMs: 6000,
    reconnectDelayMs: 2200,
    maxReconnectAttempts: 4,
    /** Drop optional telemetry frames above this queue size to prevent SCTP bufferbloat. */
    maxTelemetryBufferedBytes: 8192,
  },

  online: {
    /** Target 20 Hz in play, with congestion-aware WebSocket fallback. */
    snapIntervalMs: 50,
    /** Hard snap guest ball when drift exceeds this distance (m). */
    hardSnapThresholdM: 0.65,
    /** Gentle drift blend ratio per snapshot when below hardSnapThresholdM. */
    softSnapBlend: 0.35,
    /** Fast keepalive ping cadence between Host and Guest screens (ms). */
    pingIntervalMs: 400,
    connectTimeoutMs: 6000,
    reconnectDelayMs: 1800,
    maxReconnectAttempts: 5,
    maxSnapBufferedBytes: 8192,
  },

  audio: {
    masterVolume: 0.55,
    paddleBaseFreq: 420,
    bounceFreq: 250,
    netFreq: 130,
    faultFreq: 170,
  },

  camera: {
    singlesPos: { x: 0, y: 4.55, z: 11.45 },
    singlesLookAt: { x: 0, y: 0.72, z: -1.1 },
    sideViewPos: { x: 10.6, y: 4.2, z: 0 },
    sideViewLookAt: { x: 0, y: 0.9, z: 0 },
    wallRallyPos: { x: 0, y: 3.6, z: 9.8 },
    wallRallyLookAt: { x: 0, y: 1.05, z: -2.0 },
    followLerp: 4.5,
    followXFactor: 0.22,
    fov: 50,
  },

  visuals: {
    pointResetDelayMs: 1750,
    faultBannerDurationMs: 1650,
    hitFeedbackDurationMs: 900,
    shakeDecay: 8.0,
    particlePoolSize: 90,
  },
} as const;
