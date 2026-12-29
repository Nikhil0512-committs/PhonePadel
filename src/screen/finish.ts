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
    pixels.fill(255-Math.round(noise[i]!),4*i,4*i+3);
    pixels[4*i+3]=255;
  }
  grain=new THREE.DataTexture(pixels,n,n);
  grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  grain.repeat.set(3,6);
  grain.magFilter=THREE.LinearFilter;
  grain.minFilter=THREE.LinearMipmapLinearFilter;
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

const options=['Auto','Low','Performance','Balanced','Ultra'] as const;
export type Quality=typeof options[number];
export function quality(value:string|null):Quality {
  return options.find(q=>q===value)??'Auto';
}
export function graphicsPicker(value:Quality) {
  return `<label class="graphics-picker">Graphics<select data-graphics>${options.map(q=>
    `<option${q===value?' selected':''}>${q}</option>`).join('')}</select></label>`;
}
