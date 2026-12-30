import type { ShotHint } from './types.js';

// Keyboard shortcuts emulate explicit shots. Phone strokes use automatic classification.
export const shotPresets: Record<ShotHint, { power: number; lift: number }> = {
  auto: { power: 0.64, lift: 0.14 },
  drive: { power: 0.64, lift: 0.14 },
  dink: { power: 0.34, lift: 0.20 },
  drop: { power: 0.34, lift: 0.20 },
  volley: { power: 0.64, lift: 0.14 },
  topspin: { power: 0.74, lift: 0.30 },
  slice: { power: 0.56, lift: -0.22 },
  lob: { power: 0.66, lift: 0.62 },
  bandeja: { power: 0.60, lift: -0.30 },
  smash: { power: 0.88, lift: -0.52 },
};

// A well-timed power drive clips the back of the court. Late contact risks going long.
export const powerDrive = { power: 0.965, lift: 0.08, shotHint: 'drive' as const };
