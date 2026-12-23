export const introDurationMs = 3000;
export function remainingIntro(end:number,now=performance.now()) {
  return Math.max(0, Math.min(introDurationMs, end-now));
}
