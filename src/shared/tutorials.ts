import type { ShotHint, ShotType, SwingSide, TutorialMotionKind, Vec3 } from './types.js';

export interface TutorialValidationSpec {
  minPower: number;
  maxPower: number;
  mustBounceFirst?: boolean;
  requireInKitchen?: boolean;
  acceptedShots: ShotType[];
}

export interface TutorialLessonSpec {
  id: TutorialMotionKind;
  title: string;
  badge: string;
  shotType: ShotType;
  shotHint: ShotHint;
  summary: string;
  phoneCue: string;
  powerLabel: string;
  powerLevel: number;
  angleLabel: string;
  keyHint: string;
  color: string;
  demoP1Pos: Vec3;
  demoBallStart: Vec3;
  demoIsServe?: boolean;
  demoIsVolley?: boolean;
  demoHighlightKitchen?: boolean;
  demoSwingSide: SwingSide;
  demoSwingPower: number;
  demoSwingLift: number;
  demoFaceAngle: number;
  demoFeedFrom?: Vec3;
  validation: TutorialValidationSpec;
}

/**
 * Full 12-lesson animated tutorial with honest per-lesson pass/fail validation rules.
 */
export const TUTORIAL_LESSONS: TutorialLessonSpec[] = [
  {
    id: 'two_bounce',
    title: 'Court & Two-Bounce Rule',
    badge: 'RULE',
    shotType: 'drive',
    shotHint: 'auto',
    summary:
      'The serve AND the return must each bounce once before anyone hits a volley. No volleying while standing in the turquoise kitchen zone!',
    phoneCue: 'Let the serve and return bounce. Then swing forward.',
    powerLabel: 'Medium (30–85%)',
    powerLevel: 0.55,
    angleLabel: 'Hit after bounce',
    keyHint: 'Space after ball bounces once',
    color: '#38e29d',
    demoP1Pos: { x: 1.1, y: 0, z: 5.5 },
    demoBallStart: { x: 1.1, y: 0.92, z: 5.2 },
    demoFeedFrom: { x: -1.1, y: 1.0, z: -5.2 },
    demoHighlightKitchen: true,
    demoSwingSide: 'forehand',
    demoSwingPower: 0.54,
    demoSwingLift: 0.14,
    demoFaceAngle: -0.25,
    validation: {
      minPower: 0.2,
      maxPower: 0.92,
      mustBounceFirst: true,
      acceptedShots: ['drive', 'topspin', 'slice', 'drop', 'dink', 'lob'],
    },
  },
  {
    id: 'serve',
    title: 'Diagonal Underhand Serve',
    badge: 'SERVE',
    shotType: 'serve',
    shotHint: 'auto',
    summary:
      'Stand behind the baseline and swing upward gently into the glowing diagonal box. The serve must land past the kitchen line (kitchen line = short!).',
    phoneCue: 'Start below your waist and lift forward toward the diagonal box.',
    powerLabel: 'Medium (35–85%)',
    powerLevel: 0.55,
    angleLabel: 'Upward lift ↗',
    keyHint: 'Space (behind baseline)',
    color: '#ffe938',
    demoP1Pos: { x: 1.55, y: 0, z: 7.1 },
    demoBallStart: { x: 1.82, y: 0.92, z: 6.8 },
    demoIsServe: true,
    demoSwingSide: 'forehand',
    demoSwingPower: 0.56,
    demoSwingLift: 0.22,
    demoFaceAngle: 0,
    validation: {
      minPower: 0.25,
      maxPower: 0.95,
      acceptedShots: ['serve'],
    },
  },
  {
    id: 'forehand_backhand',
    title: 'Forehand, Backhand & Aim',
    badge: 'AIM',
    shotType: 'drive',
    shotHint: 'auto',
    summary:
      'Sweep across your body right→left for Forehand, left→right for Backhand. Swing slightly early for cross-court, late for down-the-line, or tilt paddle face.',
    phoneCue: 'Sweep toward the side you want to hit. Try both directions.',
    powerLabel: 'Medium (35–88%)',
    powerLevel: 0.6,
    angleLabel: 'Side sweep ↔',
    keyHint: 'Arrows ← / → + Space',
    color: '#56c6ff',
    demoP1Pos: { x: 1.6, y: 0, z: 5.7 },
    demoBallStart: { x: 1.6, y: 0.92, z: 5.4 },
    demoFeedFrom: { x: -1.2, y: 1.0, z: -5.4 },
    demoSwingSide: 'forehand',
    demoSwingPower: 0.62,
    demoSwingLift: 0.12,
    demoFaceAngle: -0.45,
    validation: {
      minPower: 0.3,
      maxPower: 0.92,
      mustBounceFirst: true,
      acceptedShots: ['drive', 'topspin', 'slice', 'lob'],
    },
  },
  {
    id: 'dink',
    title: 'Dink (Soft Kitchen Touch)',
    badge: 'DINK',
    shotType: 'dink',
    shotHint: 'dink',
    summary:
      'A gentle, soft touch from near the kitchen line that barely clears the net and drops softly into the opponent’s kitchen to stop their attack.',
    phoneCue: 'Near the kitchen, use a short, gentle lift after the bounce.',
    powerLabel: 'Soft (15–44%)',
    powerLevel: 0.3,
    angleLabel: 'Soft lift ↗',
    keyHint: 'Shift + Space (near net)',
    color: '#38e29d',
    demoP1Pos: { x: 0.8, y: 0, z: 2.8 },
    demoBallStart: { x: 0.8, y: 0.78, z: 2.55 },
    demoFeedFrom: { x: -0.4, y: 0.9, z: -2.6 },
    demoHighlightKitchen: true,
    demoSwingSide: 'forehand',
    demoSwingPower: 0.3,
    demoSwingLift: 0.18,
    demoFaceAngle: -0.25,
    validation: {
      minPower: 0.08,
      maxPower: 0.46,
      requireInKitchen: true,
      acceptedShots: ['dink', 'drop'],
    },
  },
  {
    id: 'drop',
    title: 'Drop (3rd-Shot Reset)',
    badge: 'DROP',
    shotType: 'drop',
    shotHint: 'drop',
    summary:
      'Hit softly from the baseline with a smooth rainbow arc so the ball dies right inside the opponent’s kitchen, letting you safely move to the net.',
    phoneCue: 'From the back, push softly upward so the ball drops just over the net.',
    powerLabel: 'Soft (18–46%)',
    powerLevel: 0.36,
    angleLabel: 'High soft arc ⌒',
    keyHint: 'C',
    color: '#5ce6b8',
    demoP1Pos: { x: -0.5, y: 0, z: 6.0 },
    demoBallStart: { x: -0.5, y: 0.88, z: 5.7 },
    demoFeedFrom: { x: 0.6, y: 1.0, z: -5.4 },
    demoHighlightKitchen: true,
    demoSwingSide: 'backhand',
    demoSwingPower: 0.36,
    demoSwingLift: 0.24,
    demoFaceAngle: 0.18,
    validation: {
      minPower: 0.12,
      maxPower: 0.48,
      mustBounceFirst: true,
      requireInKitchen: true,
      acceptedShots: ['drop', 'dink'],
    },
  },
  {
    id: 'drive',
    title: 'Drive (Flat Power Shot)',
    badge: 'DRIVE',
    shotType: 'drive',
    shotHint: 'drive',
    summary:
      'Your bread-and-butter penetrating groundstroke. Faster, flatter, and deeper as you swing stronger — keep the wrist level and drive straight through!',
    phoneCue: 'Swing level through the ball with a firm, smooth finish.',
    powerLabel: 'Medium–Fast (45–90%)',
    powerLevel: 0.7,
    angleLabel: 'Level forward →',
    keyHint: 'Space',
    color: '#ffd34e',
    demoP1Pos: { x: 1.0, y: 0, z: 5.9 },
    demoBallStart: { x: 1.0, y: 0.92, z: 5.6 },
    demoFeedFrom: { x: -0.8, y: 1.0, z: -5.6 },
    demoSwingSide: 'forehand',
    demoSwingPower: 0.72,
    demoSwingLift: 0.08,
    demoFaceAngle: -0.25,
    validation: {
      minPower: 0.42,
      maxPower: 0.95,
      mustBounceFirst: true,
      acceptedShots: ['drive'],
    },
  },
  {
    id: 'topspin',
    title: 'Topspin Whip',
    badge: 'TOPSPIN',
    shotType: 'topspin',
    shotHint: 'topspin',
    summary:
      'Brush sharply from low to high! Clears the net with extra safety, then dips dramatically down inside the baseline and kicks forward & higher after bouncing.',
    phoneCue: 'Brush quickly from low to high while driving forward.',
    powerLabel: 'Fast (48–95%)',
    powerLevel: 0.76,
    angleLabel: 'Low → High whip ⤴',
    keyHint: 'Z',
    color: '#c87dff',
    demoP1Pos: { x: 1.2, y: 0, z: 5.95 },
    demoBallStart: { x: 1.2, y: 0.9, z: 5.6 },
    demoFeedFrom: { x: -1.1, y: 1.05, z: -5.5 },
    demoSwingSide: 'forehand',
    demoSwingPower: 0.78,
    demoSwingLift: 0.34,
    demoFaceAngle: -0.35,
    validation: {
      minPower: 0.46,
      maxPower: 0.96,
      acceptedShots: ['topspin'],
    },
  },
  {
    id: 'slice',
    title: 'Slice (Underspin Chop)',
    badge: 'SLICE',
    shotType: 'slice',
    shotHint: 'slice',
    summary:
      'Chop diagonally high-to-low under the ball. It floats flat, curves gently sideways, and stays super low & checks on bounce — tough to attack!',
    phoneCue: 'Brush down and forward with a smooth, controlled stroke.',
    powerLabel: 'Medium (35–82%)',
    powerLevel: 0.58,
    angleLabel: 'High → Low chop ↘',
    keyHint: 'X',
    color: '#4adfff',
    demoP1Pos: { x: -1.1, y: 0, z: 5.2 },
    demoBallStart: { x: -1.1, y: 1.0, z: 4.9 },
    demoFeedFrom: { x: 1.0, y: 1.1, z: -5.2 },
    demoSwingSide: 'backhand',
    demoSwingPower: 0.58,
    demoSwingLift: -0.24,
    demoFaceAngle: 0.32,
    validation: {
      minPower: 0.32,
      maxPower: 0.85,
      acceptedShots: ['slice', 'bandeja'],
    },
  },
  {
    id: 'volley',
    title: 'Punch Volley',
    badge: 'VOLLEY',
    shotType: 'volley',
    shotHint: 'volley',
    summary:
      'After the two-bounce rule is satisfied, step right behind the kitchen line and punch balls out of the air before they bounce! Never step onto the kitchen line.',
    phoneCue: 'Stay behind the kitchen line. Punch forward before the bounce.',
    powerLabel: 'Firm (38–90%)',
    powerLevel: 0.66,
    angleLabel: 'Crisp short punch →',
    keyHint: 'V (before bounce)',
    color: '#ff9e4a',
    demoP1Pos: { x: 0.5, y: 0, z: 2.55 },
    demoBallStart: { x: 0.5, y: 1.18, z: 2.35 },
    demoFeedFrom: { x: -0.6, y: 1.25, z: -3.8 },
    demoIsVolley: true,
    demoHighlightKitchen: true,
    demoSwingSide: 'forehand',
    demoSwingPower: 0.68,
    demoSwingLift: 0.02,
    demoFaceAngle: -0.45,
    validation: {
      minPower: 0.35,
      maxPower: 0.92,
      acceptedShots: ['volley', 'smash', 'bandeja'],
    },
  },
  {
    id: 'lob',
    title: 'Defensive Lob',
    badge: 'LOB',
    shotType: 'lob',
    shotHint: 'lob',
    summary:
      'When your opponent crowds the net, lift the ball high over their head into the deep backcourt to reset the rally and steal the net!',
    phoneCue: 'Lift steeply with medium speed to send the ball high and deep.',
    powerLabel: 'Medium (40–82%)',
    powerLevel: 0.64,
    angleLabel: 'High upward ↑',
    keyHint: 'E  or  ArrowUp + Space',
    color: '#ffffff',
    demoP1Pos: { x: -0.8, y: 0, z: 5.5 },
    demoBallStart: { x: -0.8, y: 0.88, z: 5.2 },
    demoFeedFrom: { x: 0.7, y: 0.9, z: -2.9 },
    demoSwingSide: 'backhand',
    demoSwingPower: 0.65,
    demoSwingLift: 0.62,
    demoFaceAngle: 0.2,
    validation: {
      minPower: 0.38,
      maxPower: 0.86,
      acceptedShots: ['lob'],
    },
  },
  {
    id: 'bandeja',
    title: 'Bandeja (Padel Overhead)',
    badge: 'BANDEJA',
    shotType: 'bandeja',
    shotHint: 'bandeja',
    summary:
      'The signature padel overhead slice! On a medium-high lob, slice smoothly overhead into the deep corner so it skids low without giving an easy counter-attack.',
    phoneCue: 'On a high ball, cut down at an angle with a controlled swing.',
    powerLabel: 'Controlled (42–75%)',
    powerLevel: 0.6,
    angleLabel: 'Side overhead chop ↘',
    keyHint: 'B',
    color: '#36c9f2',
    demoP1Pos: { x: 0.9, y: 0, z: 3.6 },
    demoBallStart: { x: 0.9, y: 1.56, z: 3.4 },
    demoFeedFrom: { x: -0.6, y: 2.3, z: -4.2 },
    demoIsVolley: true,
    demoSwingSide: 'forehand',
    demoSwingPower: 0.6,
    demoSwingLift: -0.32,
    demoFaceAngle: -0.4,
    validation: {
      minPower: 0.4,
      maxPower: 0.78,
      acceptedShots: ['bandeja'],
    },
  },
  {
    id: 'smash',
    title: 'Overhead Smash Winner',
    badge: 'SMASH',
    shotType: 'smash',
    shotHint: 'smash',
    summary:
      'When your opponent pops a ball high and short, attack! Snap downward hard overhead for a blistering put-away with booming audio and camera punch.',
    phoneCue: 'Meet a high ball with a quick downward stroke. Keep your grip secure.',
    powerLabel: 'Explosive (62–100%)',
    powerLevel: 0.92,
    angleLabel: 'Downward slam ⤵',
    keyHint: 'Q  or  ArrowDown + Space',
    color: '#ff4858',
    demoP1Pos: { x: 0.4, y: 0, z: 3.2 },
    demoBallStart: { x: 0.4, y: 1.72, z: 3.05 },
    demoFeedFrom: { x: -0.5, y: 2.4, z: -3.2 },
    demoIsVolley: true,
    demoSwingSide: 'forehand',
    demoSwingPower: 0.88,
    demoSwingLift: -0.54,
    demoFaceAngle: -0.35,
    validation: {
      minPower: 0.6,
      maxPower: 1.0,
      acceptedShots: ['smash'],
    },
  },
];
