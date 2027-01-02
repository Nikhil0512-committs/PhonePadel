import { CatmullRomCurve3, Vector3, type PerspectiveCamera } from 'three';

const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(x:number)=>x*x*(3-2*x);
const curve=(keys:number[][])=>new CatmullRomCurve3(keys.map(p=>new Vector3(...p)));

// Each chapter gets an entrance and an exit pose. Keep the camera on the
// open side of the bleachers, crossing the net above the players' heads.
export function createTour(stage:HTMLElement,canvas:HTMLCanvasElement,wake:()=>void){
  const frame=stage.querySelector<HTMLElement>('.journey')!;
  const bar=stage.querySelector<HTMLElement>('.chapters')!;
  const links=Array.from(bar.querySelectorAll('a'));
  const sections=links.map(a=>document.querySelector<HTMLElement>(a.hash)!);
  const mobile=matchMedia('(max-width:980px)');
  const motion=matchMedia('(prefers-reduced-motion:reduce)');
  const route=curve([
    [9,11,20],[-6,7,15],[-10,6,10], // setup, just behind the server
    [-8,8,16],[3.4,10,20],              // fly along the net
    [7,6,11],[9,7,12],         // opposite player
    [9,11,17],[10,13,20],
    [8,10,16],[-6,9,17],
    [-6,9,21],[-5,8,21],                  // hold both baselines for match point
  ]);
  const gaze=curve([
    [0,1,-.65],[0,1.3,0],[.6,1.25,0],
    [1.9,1.43,0],[0,1,-.6],
    [2,1.25,-.7],[1,1,-.65],
    [0,1,-.5],[0,1,-.6],[0,1,0],[0,1,0],[0,1,0],[0,1,0],
  ]);
  const pos=new Vector3(),target=new Vector3();
  let stops:number[]=[],left=0,top=0,w=1,h=1,vh=1,vw=1;
  const fig=stage.closest('figure')!;
  let painted=-1;
  let scroll=window.scrollY,dirty=true,chapter=-1;
  function measure(){
    const rect=stage.getBoundingClientRect();
    left=rect.left;top=rect.top+window.scrollY;w=rect.width;h=rect.height;
    vh=window.innerHeight;vw=window.innerWidth;
    const end=Math.max(1,document.documentElement.scrollHeight-vh);
    // Give short displays enough scrolling room to reach the carousel first.
    stops=[Math.max(0,top+h+108-vh)];
    for(const section of sections){
      const box=section.getBoundingClientRect();
      const y=box.top+window.scrollY;
      const enter=Math.max(stops[stops.length-1]!+1,y-vh*(mobile.matches?.31:.08));
      stops.push(enter,Math.max(enter+1,y+box.height-vh*.88));
    }
    stops[12]=end;
    // A short chapter used to consume a full camera move in one pixel.
    for(let k=11;k>0;k--){
      const minimum=Math.min(vh*.18,end/24);
      stops[k]=Math.min(stops[k]!,stops[k+1]!-minimum);
    }
    frame.style.width=w+'px';frame.style.height=h+'px';
    dirty=false;painted=-1;
  }
  function invalidate(){dirty=true;wake();}
  new ResizeObserver(invalidate).observe(document.querySelector('main')!);
  window.addEventListener('resize',invalidate);
  window.addEventListener('scroll',wake,{passive:true});
  motion.addEventListener('change',invalidate);
  frame.append(canvas);

  const state={position:0};
  function update(dt:number,camera:PerspectiveCamera,look:Vector3){
    if(dirty)measure();
    if(motion.matches){
      state.position=0;
      frame.style.transform='';frame.classList.remove('away');bar.hidden=true;
      fig.style.removeProperty('--controls');fig.classList.remove('passed');
      canvas.tabIndex=0;chapter=-1;
      camera.lookAt(look);return false;
    }
    const y=Math.max(0,window.scrollY);
    scroll+= (y-scroll)*(dt?1-Math.exp(-dt*14):1);
    if(Math.abs(scroll-y)<.3)scroll=y;
    let i=0;
    while(i<11&&scroll>stops[i+1]!)i++;
    const t=clamp((scroll-stops[i]!)/Math.max(1,stops[i+1]!-stops[i]!));
    const lead=Math.min(scroll,stops[0]!);
    const progress=(i+smooth(t))/12;
    state.position=progress*12;
    const enter=smooth(clamp(progress*12));
    const small=mobile.matches;
    const sweep=small||i%2?0:Math.sin(t*Math.PI)**4;
    if(painted!==scroll){
      painted=scroll;
      fig.style.setProperty('--controls',String(1-smooth(clamp((scroll-lead)/(h*.42)))));
      fig.classList.toggle('passed',scroll-lead>=h*.42);
      // Sweep through the full window between chapters, returning to the
      // reading column at each stop without intercepting wheel or touch input.
      bar.style.setProperty("--tour",String(progress));
      const scale=1+sweep*.105+enter*((small?Math.min(.3*vh/h,vw/w):Math.min(.535*vw/w,.82*vh/h))-1);
      const x=left+(vw*(small?.5:.747)-w*scale/2-left)*enter-sweep*vw*.03;
      const sy=(top-lead)*(1-enter)+(vh*(small?.16:.46)-h*scale/2)*enter;
      frame.style.transform='translate3d('+x+'px,'+sy+'px,0) scale('+scale+')';
      const active=enter<.87?-1:Math.min(5,Math.floor((i+t-.5)/2));
      if(active!==chapter){
        chapter=active;bar.hidden=active<0;
        links.forEach((link,k)=>{if(k===active)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');});
      }
      frame.classList.toggle('away',enter>.83);
      frame.classList.toggle('map-view',state.position>6.6&&state.position<8.45);

      canvas.tabIndex=enter>.83?-1:0;
    }
    route.getPoint(progress,pos);gaze.getPoint(progress,target);
    camera.position.lerp(pos,enter);
    camera.lookAt(look.lerp(target,enter));
    // Bank into the fly-through, level out before each reading stop.
    if(sweep)camera.rotateZ(.032*sweep*Math.cos(i*Math.PI/2));
    return scroll!==y;
  }
  return {update,state,pause:bar.querySelector('button')!};
}
