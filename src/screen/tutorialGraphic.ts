import type { TutorialMotionKind } from '../shared/types.js';

interface MotionVisualSpec {
  pathD: string;
  animClass: string;
  impactX: number;
  impactY: number;
  tag: string;
}

const VISUAL_MAP: Record<TutorialMotionKind, MotionVisualSpec> = {
  two_bounce: {
    pathD: 'M 26 80 Q 68 20 112 88 Q 140 50 166 86 Q 190 46 214 34',
    animClass: 'motion-two-bounce',
    impactX: 112,
    impactY: 88,
    tag: 'Bounce × 2 before Volley!',
  },
  serve: {
    pathD: 'M 44 92 Q 112 96 184 36',
    animClass: 'motion-serve',
    impactX: 120,
    impactY: 74,
    tag: 'Gentle upward underhand lift',
  },
  forehand_backhand: {
    pathD: 'M 38 66 Q 120 34 202 66',
    animClass: 'motion-sweep',
    impactX: 120,
    impactY: 49,
    tag: 'Sweep R→L (FH) or L→R (BH)',
  },
  dink: {
    pathD: 'M 66 86 Q 118 82 162 56',
    animClass: 'motion-dink',
    impactX: 118,
    impactY: 76,
    tag: 'Short, soft gentle scoop',
  },
  drop: {
    pathD: 'M 44 92 Q 118 32 192 50',
    animClass: 'motion-drop',
    impactX: 114,
    impactY: 56,
    tag: 'Calm rainbow arc reset',
  },
  drive: {
    pathD: 'M 38 62 L 198 60',
    animClass: 'motion-drive',
    impactX: 122,
    impactY: 61,
    tag: 'Crisp level forward drive',
  },
  topspin: {
    pathD: 'M 46 96 Q 118 76 184 22',
    animClass: 'motion-topspin',
    impactX: 120,
    impactY: 66,
    tag: 'Fast LOW → HIGH brush whip',
  },
  slice: {
    pathD: 'M 48 28 Q 116 56 190 88',
    animClass: 'motion-slice',
    impactX: 120,
    impactY: 58,
    tag: 'Crisp HIGH → LOW chop',
  },
  volley: {
    pathD: 'M 72 60 L 166 56',
    animClass: 'motion-volley',
    impactX: 124,
    impactY: 58,
    tag: 'Short firm punch at net',
  },
  lob: {
    pathD: 'M 46 98 Q 112 52 178 14',
    animClass: 'motion-lob',
    impactX: 114,
    impactY: 56,
    tag: 'Smooth upward moon-ball lift',
  },
  bandeja: {
    pathD: 'M 64 20 Q 124 44 196 66',
    animClass: 'motion-bandeja',
    impactX: 122,
    impactY: 42,
    tag: 'Controlled overhead side slice',
  },
  smash: {
    pathD: 'M 76 14 Q 130 34 182 96',
    animClass: 'motion-smash',
    impactX: 128,
    impactY: 44,
    tag: 'Fast overhead downward slam!',
  },
};

/**
 * Renders a crisp, looping SVG animation showing how to move your phone like a paddle
 * for the selected tutorial lesson.
 */
export function renderPhoneMotionSvg(kind: TutorialMotionKind, accentColor: string): string {
  const spec = VISUAL_MAP[kind];
  return `
    <div class="motion-diagram">
      <svg viewBox="0 0 240 112" width="100%" height="112" role="img" aria-label="${spec.tag}">
        <defs>
          <marker id="arrow-${kind}" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="${accentColor}" />
          </marker>
        </defs>
        <!-- Subtle background lines -->
        <line x1="16" y1="98" x2="224" y2="98" stroke="rgba(255,255,255,0.14)" stroke-width="1.5" stroke-dasharray="4 4" />
        <line x1="16" y1="56" x2="224" y2="56" stroke="rgba(255,255,255,0.06)" stroke-width="1" />

        <!-- Motion path -->
        <path
          d="${spec.pathD}"
          fill="none"
          stroke="${accentColor}"
          stroke-width="3.5"
          stroke-linecap="round"
          stroke-dasharray="7 6"
          marker-end="url(#arrow-${kind})"
          opacity="0.88"
        />

        <!-- Contact ring flash -->
        <circle class="impact-pulse" cx="${spec.impactX}" cy="${spec.impactY}" r="9" fill="none" stroke="#ffe938" stroke-width="2.5" />

        <!-- Animated phone paddle -->
        <g class="phone-paddle ${spec.animClass}">
          <rect x="-12" y="-21" width="24" height="42" rx="5" fill="#10344b" stroke="${accentColor}" stroke-width="2.5" />
          <rect x="-8" y="-14" width="16" height="26" rx="2" fill="rgba(255,255,255,0.16)" />
          <circle cx="0" cy="16" r="2" fill="${accentColor}" />
        </g>

        <!-- Moving yellow ball cue on Two-Bounce rule -->
        ${
          kind === 'two_bounce'
            ? `<circle class="two-bounce-ball" r="6" fill="#ffe938" stroke="#081e2c" stroke-width="1.5" />`
            : ''
        }
      </svg>
      <div class="motion-tag" style="color:${accentColor}">${spec.tag}</div>
    </div>
  `;
}
