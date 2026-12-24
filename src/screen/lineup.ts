import { imageUrl } from '../media.js';
import { introDurationMs } from '../shared/gameIntro.js';
import type { CharacterId } from '../shared/types.js';

let timeout:number | undefined;
export function hideLineup() {
  window.clearTimeout(timeout);
  document.querySelector('.lineup-intro')?.remove();
}

export function showLineup(left:CharacterId[],right:CharacterId[],ms:number,glass=false) {
  hideLineup();
  if(ms<=0) return 0;
  const end=performance.now()+ms;
  const banner=document.createElement('section');
  banner.className='lineup-intro';
  banner.setAttribute('role','status');
  banner.style.setProperty('--elapsed',(ms-introDurationMs)+'ms');
  banner.style.setProperty('--duration',introDurationMs+'ms');
  const face=(id:CharacterId)=>{
    const img=new Image();
    img.crossOrigin='anonymous'; img.src=imageUrl(`/portraits/${id}.webp`);
    img.alt=id;
    return img;
  };
  const teams=document.createElement('header');
  teams.append(...left.map(face),'VS',...right.map(face));
  const slide=(label:string,text:string)=>{
    const card=document.createElement('div');
    const title=document.createElement('small');
    title.textContent=label;
    card.append(title,text);
    return card;
  };
  banner.append(teams,slide('01 / 02   ·   Serve','Serve diagonally past the kitchen.'),
    glass ? slide('02 / 02   ·   Glass','Bounce in court before hitting glass.')
          : slide('02 / 02   ·   Two-bounce rule','Let the serve and return bounce.'));
  document.body.append(banner);
  timeout=window.setTimeout(hideLineup,ms);
  return end;
}
