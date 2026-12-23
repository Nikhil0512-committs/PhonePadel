import { GAME_CONFIG } from '../shared/config.js';
import type { ShotType, Vec3 } from '../shared/types.js';
import type { Frame } from '../shared/doubles.js';
import { checkServeLanding, isInBounds, isInPlayerHalf } from '../shared/rules.js';
import { team } from '../shared/doubles.js';

const {halfWidth,halfLength,kitchenDepth}=GAME_CONFIG.court;
const columns=5, rows=6, limit=150;
type Filter='all'|'serve'|'return';
interface Dot {x:number; depth:number; legal:boolean; seat:number; serve:boolean}
const totals=()=>({
  hits:0, perfect:0, legal:0, faults:0, deep:0, left:0, right:0, fastest:0,
  zones:new Uint32Array(columns*rows), mix:new Map<ShotType,number>()
});
type Totals=ReturnType<typeof totals>;
export type Group={label:string; seats:number[]};
function add(t:Totals,shot:ShotType,perfect:boolean,speed:number) {
  t.hits++;
  if(perfect && shot!=='serve') t.perfect++;
  t.fastest=Math.max(t.fastest,speed);
  t.mix.set(shot,(t.mix.get(shot)??0)+1);
}
function mark(t:Totals,d:Dot) {
  if(!d.legal){t.faults++;return;}
  t.legal++;
  if(d.depth>halfLength*2/3)t.deep++;
  if(d.x < -halfWidth/3)t.left++;
  if(d.x > halfWidth/3)t.right++;
  const col=Math.min(columns-1,Math.max(0,Math.floor((1+d.x/halfWidth)*columns/2)));
  const row=Math.min(rows-1,Math.max(0,Math.floor((1-d.depth/halfLength)*rows)));
  const index=row*columns+col;
  t.zones[index]=t.zones[index]!+1;
}

// Seat indices 0/1 face the far end and 2/3 the near end, including singles.
// The only per-bounce history is a fixed ring. Histograms cover the entire game.
export class MatchAnalysis {
  private seats=Array.from({length:4},()=>({serve:totals(),return:totals()}));
  private dots:Dot[]=[];
  private cursor=0;
  private pending?:{seat:number;shot:ShotType;right:boolean};
  partial=false;

  hit(seat:number,shot:ShotType,perfect:boolean,speed=0,right=true) {
    this.pending={seat,shot,right};
    add(this.seats[seat]![shot==='serve'?'serve':'return'],shot,perfect,speed);
  }
  endRally(){this.pending=undefined;}
  land(pos:Vec3,legal?:boolean) {
    const hit=this.pending;
    if(!hit)return;
    this.pending=undefined;
    const {seat,shot,right}=hit;
    const sign=seat<2?1:-1;
    const serve=shot==='serve';
    const ok=legal ?? (serve ? checkServeLanding(team(seat),right?'right':'left',pos).ok :
      isInBounds(pos.x,pos.z) && isInPlayerHalf(pos.z,seat<2?2:1));
    const dot={seat,serve,legal:ok,x:sign*pos.x,depth:-sign*pos.z};
    mark(this.seats[seat]![serve?'serve':'return'],dot);
    this.dots[this.cursor]=dot;
    this.cursor=(this.cursor+1)%limit;
  }
  doubles(old:Frame|undefined,f:Frame) {
    if(!old && (f.hit || f.rules.p1 || f.rules.p2)) this.partial=true;
    const fresh=f.hit && f.hit.id!==old?.hit?.id;
    if(old && ((f.hit?.id??0)-(old.hit?.id??0)>1 || (f.bounce?.id??0)-(old.bounce?.id??0)>1))
      this.partial=true;
    // A return can be included in the very same frame as the previous landing.
    if(old && f.bounce && f.bounce.id!==old.bounce?.id)this.land(f.bounce.pos);
    if(f.hit && fresh && !f.rules.awaitingServe)
      this.hit(f.hit.seat,f.hit.shot,!!f.hit.sweet,0,f.right);
    if(f.rules.awaitingServe || f.rules.winner)this.endRally();
  }
  summary(seats:number[],filter:Filter='all') {
    const out=totals();
    for(const i of seats){
      for(const key of ['serve','return'] as const) {
        if(filter!=='all' && filter!==key)continue;
        const t=this.seats[i]![key];
        for(const field of ['hits','perfect','legal','faults','left','right','deep'] as const)out[field]+=t[field];
        out.fastest=Math.max(out.fastest,t.fastest);
        t.zones.forEach((n,z)=>out.zones[z]=out.zones[z]!+n);
        t.mix.forEach((n,shot)=>out.mix.set(shot,(out.mix.get(shot)??0)+n));
      }
    }
    const points=this.dots.filter(p=>seats.includes(p.seat) && (filter==='all'||p.serve===(filter==='serve')));
    return {...out,points};
  }
}
type Stats=ReturnType<MatchAnalysis['summary']>;
const pct=(n:number,total:number)=>total?Math.round(n/total*100)+'%':'—';
const text=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function observation(s:Stats) {
  const count=s.legal+s.faults;
  if(!count)return 'No first bounces recorded.';
  if(count<4)return 'Too few landings to identify a pattern.';
  if(s.faults/count>=.3)return `${s.faults} of ${count} landings were faults. Aim a little farther inside the lines.`;
  const wide=Math.max(s.left,s.right);
  if(wide/s.legal>=.6)return `${pct(wide,s.legal)} of legal landings went to the ${s.left>s.right?'left':'right'} third. Try switching sides.`;
  if(s.deep/s.legal>=.65)return `${pct(s.deep,s.legal)} landed deep. Mix in a softer, shorter ball.`;
  if(s.deep/s.legal<=.2)return 'Most landings were short or midcourt. Try pushing the next return deeper.';
  return `${s.left} left · ${s.legal-s.left-s.right} middle · ${s.right} right. ${s.deep} reached the back third.`;
}
function court(s:Stats,peak:number) {
  const y=(depth:number)=>212-200*depth/halfLength;
  const line=y(kitchenDepth);
  const cells=Array.from(s.zones,(n,i)=>n?`<rect x="${12+i%columns*36}" y="${12+Math.floor(i/columns)*200/rows}" width="36" height="33.34" fill="#28e4ad" opacity="${.12+.68*Math.sqrt(n/peak)}"><title>${n} in this zone</title></rect>`:'').join('');
  const dots=s.points.map(d=>{
    const x=Math.max(5,Math.min(199,102+90*d.x/halfWidth)),top=Math.max(5,Math.min(219,y(d.depth)));
    return d.legal ? `<circle cx="${x}" cy="${top}" r="2.7" fill="#ffeb97" stroke="#17413a" stroke-width=".7"/>` :
      `<path d="M-3 -3L3 3M-3 3L3 -3" transform="translate(${x},${top})" stroke="#ff8169" stroke-width="2.3"/>`;
  }).join('');
  return `<svg viewBox="0 0 204 235" role="img" aria-label="${s.legal} legal landings and ${s.faults} landing faults">
    <rect x="12" y="12" width="180" height="200" rx="2" fill="#13425b"/>
    <rect x="12" y="${line}" width="180" height="${212-line}" fill="#1b5964"/>${cells}
    <path d="M12 212V12H192V212ZM102 12V${line}M12 ${line}H192" stroke="#d7f2f4" stroke-width="1.3" fill="none"/>
    <path d="M8 212H196" stroke="#fff" stroke-width="3"/>${dots}
    <text x="102" y="232" text-anchor="middle" fill="#b8d3e1" font-size="9" letter-spacing="2">NET</text>
  </svg>`;
}
export function showAnalysis(report:MatchAnalysis,groups:Group[]) {
  document.querySelector<HTMLDialogElement>('dialog.analysis')?.close();
  const dialog=document.createElement('dialog');
  dialog.className='analysis';
  dialog.setAttribute('aria-label','Match analysis');
  dialog.innerHTML=`<header><h2>Match analysis</h2><button type="button" aria-label="Close analysis">Close</button></header>
    <nav>${groups.length>2?'<select aria-label="Player or team">'+groups.map(g=>'<option>'+text(g.label)+'</option>').join('')+'</select>':''}
    <button data-filter="all">All shots</button><button data-filter="return">Returns</button><button data-filter="serve">Serves</button></nav>
    <main></main>`;
  const select=dialog.querySelector('select');
  let filter:Filter='all';
  const paint=()=>{
    const shown=select?[groups[select.selectedIndex]!]:groups;
    const stats=shown.map(g=>report.summary(g.seats,filter));
    const peak=Math.max(1,...stats.flatMap(s=>Array.from(s.zones)));
    dialog.querySelectorAll<HTMLElement>('[data-filter]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.filter===filter)));
    dialog.querySelector('main')!.innerHTML=`<p>From each hitter’s view · Brighter green means more landings.</p>
      <div class="analysis-maps">${stats.map((s,i)=>{
        const returns=s.hits-(s.mix.get('serve')??0);
        const total=s.legal+s.faults;
        const list=Array.from(s.mix).sort((a,b)=>b[1]-a[1]).map(([shot,n])=>text(shot)+' '+n).join(' · ');
        return `<article><h3>${text(shown[i]!.label)}</h3>${court(s,peak)}
        <dl><dt>Legal landings</dt><dd>${s.legal}/${total} · ${pct(s.legal,total)}</dd>
        <dt>Contacts</dt><dd>${s.hits}</dd>
        ${filter!=='serve'?`<dt>Sweet spots</dt><dd>${s.perfect}/${returns} · ${pct(s.perfect,returns)}</dd>`:''}
        ${s.fastest?`<dt>Fastest</dt><dd>${s.fastest} km/h</dd>`:''}
        <dt>Back third</dt><dd>${pct(s.deep,s.legal)}</dd></dl>
        <div class="analysis-mix">${list||'No contacts'}</div><p>${observation(s)}</p></article>`;
      }).join('')}</div>
      <footer><b>●</b> Legal &nbsp; <strong>×</strong> Landing fault · First bounces only. Volleys intercepted before bouncing and balls stopped by the net have no landing.
      ${stats.some(s=>s.points.length<s.legal+s.faults)?'Dots show the last 150 landings across all players. Shading includes the entire game.':''}
      ${report.partial?'Partial game data on this screen.':''}</footer>`;
  };
  dialog.querySelector('header button')!.addEventListener('click',()=>dialog.close());
  dialog.querySelectorAll<HTMLElement>('[data-filter]').forEach(el=>el.onclick=()=>{filter=el.dataset.filter as Filter;paint();});
  if(select)select.onchange=paint;
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);
  paint();
  dialog.showModal();
}
