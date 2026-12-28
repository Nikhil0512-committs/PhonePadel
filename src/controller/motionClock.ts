// Browser event time preserves the spacing between samples when the main
// thread delivers several together. Some browsers use epoch timestamps.
export function motionTime(stamp:number,now:number,origin:number):number|null {
  const t=stamp>1e12 ? stamp-origin : stamp;
  if(!Number.isFinite(t) || t<=0 || t>now+1) return now;
  return now-t>180 ? null : Math.min(t,now);
}
