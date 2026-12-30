// A tap is a neutral stroke. Gestures use CSS pixels so pixel density doesn't
// affect power. The court decides which shots are possible at contact.
export function touchStroke(offset=0, rise=0, duration=0) {
  const aimX = Math.max(-1,Math.min(1,Math.sign(offset)*Math.max(0,Math.abs(offset)-.13)/.87));
  const travel = Math.abs(rise);
  const speed = travel / Math.max(60,duration);
  const power = travel < 10 ? .64 : Math.min(.94,.24 + speed*.62);
  const lift = travel < 10 ? .12 : Math.sign(rise)*Math.min(.83, .12 + travel*.005);
  return {power,lift,aimX,faceAngle:aimX,side:aimX<0?'backhand' as const:'forehand' as const};
}

export function bindStrokePad(pad:HTMLButtonElement, hit:(stroke:ReturnType<typeof touchStroke>)=>void) {
  let start:PointerEvent|undefined;
  pad.onpointerdown = e => {
    if (!e.isPrimary || e.button!==0 || start) return;
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    start=e;
  };
  pad.onpointercancel = pad.onlostpointercapture = e => {
    if (start?.pointerId===e.pointerId) start=undefined;
  };
  pad.onpointerup = e => {
    if (!start || start.pointerId!==e.pointerId) return;
    const down=start;
    start=undefined;
    const bounds=pad.getBoundingClientRect();
    hit(touchStroke(((e.clientX-bounds.left)/bounds.width-.5)*2.4,
      down.clientY-e.clientY,e.timeStamp-down.timeStamp));
  };
  pad.onclick = e => { if (e.detail===0) hit(touchStroke()); };
}
