import * as THREE from 'three';

// Tileable multi-scale value noise. Generated once per page, mipmapped by the GPU.
let grain:THREE.DataTexture|undefined;
export function courtGrain() {
  if(grain) return grain;
  const n=256, pixels=new Uint8Array(n*n*4);
  let seed=71269;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  const noise=new Float32Array(n*n);
  for(const [size,weight] of [[8,6],[32,5],[256,20]] as const){
    const field=Float32Array.from({length:size*size},random);
    const at=(x:number,y:number)=>field[(x%size)+(y%size)*size]!;
    for(let y=0;y<n;y++) for(let x=0;x<n;x++){
      const u=x*size/n,v=y*size/n,i=Math.floor(u),j=Math.floor(v);
      const a=u-i,b=v-j;
      const lo=at(i,j)*(1-a)+at(i+1,j)*a;
      const hi=at(i,j+1)*(1-a)+at(i+1,j+1)*a;
      noise[y*n+x]=noise[y*n+x]!+weight*(lo*(1-b)+hi*b);
    }
  }
  for(let i=0;i<noise.length;i++){
    // Bake fine grit and faint parallel coating marks into the mip chain.
    const row=Math.floor(i/n);
    const brush=1.8*Math.sin(row*Math.PI/8)+1.2*Math.sin(row*Math.PI/32);
    const grit=random()>.965?18:0;
    pixels.fill(Math.min(255,Math.round(255-noise[i]!+brush-grit)),4*i,4*i+3);
    pixels[4*i+3]=255;
  }
  grain=new THREE.DataTexture(pixels,n,n);
  grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  grain.repeat.set(3,6);
  grain.magFilter=THREE.LinearFilter;
  grain.minFilter=THREE.LinearMipmapLinearFilter;
  grain.anisotropy=4;
  grain.generateMipmaps=true;
  grain.needsUpdate=true;
  return grain;
}

export function shadowFalloff() {
  const n=64, pixels=new Uint8Array(n*n*4).fill(255);
  for(let i=0;i<n*n;i++) {
    const r=Math.hypot(i%n-31.5,Math.floor(i/n)-31.5)/32;
    const k=Math.max(0,Math.min(1,(1-r)*1.8));
    pixels[4*i+3]=Math.round(255*k*k*(3-2*k));
  }
  const map=new THREE.DataTexture(pixels,n,n);
  map.magFilter=map.minFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return map;
}

export const graphicsOptions=['Auto','Low','Performance','Balanced','2K','Ultra'] as const;
export type Quality=typeof graphicsOptions[number];
export function quality(value:string|null):Quality {
  return graphicsOptions.find(q=>q===value)??'Auto';
}
export function graphicsPicker(value:Quality) {
  return `<label class="graphics-picker">Graphics<select data-graphics>${graphicsOptions.map(q=>
    `<option${q===value?' selected':''}>${q}</option>`).join('')}</select></label>`;
}

const pixelBudget:Record<Quality,number>={
  Low:921_600, Performance:1_550_000, Balanced:2_250_000, Auto:2_073_600,
  '2K':2560*1440, Ultra:4_200_000,
};

// Preserve aspect ratio. Supersample smaller displays only in the two highest modes.
export function renderRatio(mode:Quality,width:number,height:number,dpr:number) {
  const limit=mode==='2K'||mode==='Ultra'?2:Math.min(2,dpr);
  return Math.min(limit,Math.sqrt(pixelBudget[mode]/Math.max(1,width*height)));
}
