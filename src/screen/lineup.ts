// Cosmetic only. Never hold the serve clock or intercept a player's input.
import type { CharacterId } from '../shared/types.js';

export function showLineup(left:CharacterId[],right:CharacterId[]) {
  if(matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelector<HTMLButtonElement>('.lineup-intro')?.click();
  const banner=document.createElement('button');
  banner.className='lineup-intro';
  banner.title='Skip introduction';
  const face=(id:CharacterId)=>{
    const img=new Image();
    img.src=`/portraits/${id}.webp`;
    img.alt=id;
    return img;
  };
  const vs=document.createElement('b');
  vs.textContent='VS';
  const skip=document.createElement('small');
  skip.textContent='Skip';
  banner.append(...left.map(face),vs,...right.map(face),skip);
  document.body.append(banner);
  const events=new AbortController();
  const hide=()=>{events.abort();banner.remove();};
  for(const key of ['keydown','pointerdown']) window.addEventListener(key,hide,{signal:events.signal});
  banner.onclick=hide;
  window.setTimeout(hide,950);
}
