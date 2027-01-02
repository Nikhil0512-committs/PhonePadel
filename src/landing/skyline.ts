// Draw the city once. Camera movement only composites the two depth layers.
export function paintSkyline(host:HTMLElement){
  let seed=42;
  const rnd=()=>((seed=seed*16807%2147483647)/2147483647);
  function layer(){
    const canvas=document.createElement('canvas');
    canvas.width=1800;canvas.height=1080;
    host.append(canvas);
    return canvas.getContext('2d')!;
  }
  let c=layer();
  function rect(color:string,x:number,y:number,w:number,h:number){
    c.fillStyle=color;c.fillRect(x,y,w,h);
  }
  function glow(x:number,y:number,r:number,color:string){
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color);g.addColorStop(1,'transparent');
    c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);
  }
  const sky=c.createLinearGradient(0,0,0,1080);
  for(const [stop,col] of [[0,'#090e29'],[.18,'#342c86'],[.32,'#ad4cb7'],[.446,'#ff896c'],[.53,'#ffaa67'],[.78,'#473aa4'],[1,'#090f24']] as const)sky.addColorStop(stop,col);
  c.fillStyle=sky;c.fillRect(0,0,1800,1080);
  for(let i=0;i<220;i++)rect('#fff7ec88',rnd()*1800,rnd()*330,rnd()*2,2);
  glow(1010,414,520,'#ff6233');
  glow(1010,408,310,'#ffcf70');
  const sun=c.createLinearGradient(0,239,0,546);
  sun.addColorStop(0,'#fffce1');sun.addColorStop(.65,'#ffe58c');sun.addColorStop(1,'#ff8360');
  c.fillStyle=sun;c.beginPath();c.arc(1010,390,151,0,Math.PI*2);c.fill();
  for(let i=0;i<120;i++){
    const x=rnd()*1800,y=240+rnd()*284,w=38+rnd()*260;
    c.fillStyle=i%3?'#ffd9a42b':'#f676922b';
    c.beginPath();c.moveTo(x,y);c.lineTo(x+w,y-rnd()*9);c.lineTo(x+w*.33,y-rnd()*13);c.fill();
  }
  for(let i=0;i<3;i++){
    const x=660+i*380,y=213-i*47;
    const streak=c.createLinearGradient(x,y,x+196,y-63);
    streak.addColorStop(0,'#ffe8cb');streak.addColorStop(1,'transparent');
    c.fillStyle=streak;c.beginPath();c.moveTo(x,y);c.lineTo(x+196,y-61);c.lineTo(x+196,y-66);c.fill();
  }
  function buildings(horizon:number,depth:number){
    for(let x=0;x<1800;){
      const w=(12+rnd()*29)*depth,h=(22+rnd()*123)*depth;
      const y=horizon-h;
      const col=depth<1?'#923e82aa':depth<1.5?'#4c287b':'#19194b';
      rect(col,x,y,w,h+1);rect(col,x+w*.2,y-11,w*.52,12);
      rect('#ff907765',x+(x<1010?w-3:0),y,3,h);
      if(rnd()<.46){rect(col,x+w*.4,y-43,2,43);rect('#ff6671',x+w*.4,y-45,3,3)}
      if(depth>1){
        const lit=rnd()>.38?'#ffb593':'#55d8ff';
        for(let j=6;j<w-6;j+=7)for(let k=6;k<h;k+=10)
          if(rnd()>.64)rect(lit+'86',x+j,y+k,4,3);
        if(rnd()<.32)rect('#ff4eab',x,y+4,w,3);
      }
      x+=w-1;
    }
  }
  buildings(552,.75);buildings(663,1.38);
  c=layer();
  buildings(746,1.87);
  rect('#101338',0,745,1800,335);
  c.globalAlpha=.15;
  for(let i=0;i<1800;i++){
    const x=rnd()*1800,y=rnd()*310;
    rect(i%2?'#fa429b':'#779aff',x,746+y,2+rnd()*48,1+rnd()*2);
    c.globalAlpha=.24*rnd()*(1-y/310);
  }
  c.globalAlpha=1;
}
