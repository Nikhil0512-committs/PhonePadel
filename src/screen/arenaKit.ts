import { courtGrain } from './finish.js';
import * as THREE from 'three';
import { GAME_CONFIG } from '../shared/config.js';
import type { CourtRuleset } from '../shared/types.js';

export interface SeatInfo {
  p: THREE.Vector3;
  ry: number;
  ph: number;
  fan: number;
}

export interface ArenaHandle {
  group: THREE.Group;
  roof: THREE.Group;
  spectators: number;
  label: string;
  sky: { bg: string; fog: [string, number, number] };
  hasBuiltInNet?: boolean;
  camP2?: { pos: { x: number; y: number; z: number }; look: { x: number; y: number; z: number } };
  setRuleset(ruleset: CourtRuleset, isWallMode: boolean): void;
  updateCrowd(timeSec: number, cheerAmount: number): void;
  update(timeSec: number): void;
  setScoreboard?(
    p1Name: string,
    p1Score: number,
    p2Name: string,
    p2Score: number,
    subtitle?: string,
  ): void;
}

export function rndGen(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function createArenaKit() {
  const std = (c: string, o: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o });

  const basic = (c: string, o: THREE.MeshBasicMaterialParameters = {}) =>
    new THREE.MeshBasicMaterial({ color: c, ...o });

  const add = (
    p: THREE.Object3D,
    geo: THREE.BufferGeometry,
    m: string | THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    cast = true,
  ) => {
    const e = new THREE.Mesh(geo, typeof m === 'string' ? std(m) : m);
    e.position.set(x, y, z);
    e.castShadow = cast;
    e.receiveShadow = true;
    p.add(e);
    return e;
  };

  const box = (
    p: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    m: string | THREE.Material,
    x: number,
    y: number,
    z: number,
    cast = true,
  ) => add(p, new THREE.BoxGeometry(w, h, d), m, x, y, z, cast);

  const cyl = (
    p: THREE.Object3D,
    rTop: number,
    rBot: number,
    h: number,
    m: string | THREE.Material,
    x: number,
    y: number,
    z: number,
    seg = 14,
    cast = true,
  ) => add(p, new THREE.CylinderGeometry(rTop, rBot, h, seg), m, x, y, z, cast);

  const tex = (
    w: number,
    h: number,
    draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
    rep?: [number, number],
  ) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (ctx) draw(ctx, w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    if (rep) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rep[0], rep[1]);
    }
    return t;
  };

  const sign = (str: string, bg: string, fg: string, font = 'bold 64px sans-serif') =>
    basic('#ffffff', {
      map: tex(1024, 128, (g, W, H) => {
        g.fillStyle = bg;
        g.fillRect(0, 0, W, H);
        g.fillStyle = fg;
        g.font = font;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(str, W / 2, H / 2 + 4);
      }),
    });

  return { std, basic, add, box, cyl, tex, sign };
}

export type ArenaKit = ReturnType<typeof createArenaKit>;

export function plankTex(k: ArenaKit, base: string, rep: [number, number]): THREE.CanvasTexture {
  const rnd = rndGen(42);
  return k.tex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 32) {
        g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + rnd() * 0.08})`;
        g.fillRect(0, y, w, 32);
        g.fillStyle = 'rgba(0,0,0,.45)';
        g.fillRect(0, y, w, 2);
        const o = rnd() * w;
        g.fillRect(o, y, 2, 32);
      }
    },
    rep,
  );
}

// Distant scenery is baked once, with no extra draw calls or animated lights.
function ocean(g:CanvasRenderingContext2D,w:number,y:number) {
  const random=rndGen(42);
  const water=g.createLinearGradient(0,y,0,y+150);
  water.addColorStop(0,'#297597');
  water.addColorStop(.45,'#21aebc');
  water.addColorStop(1,'#89e1cd');
  g.fillStyle=water;g.fillRect(0,y,w,y);
  for(let i=0;i<1800;i++) {
    const depth=random()**2;
    g.fillStyle='rgba(224,255,252,'+(.09+.45*random())+')';
    g.fillRect(random()*w,y+depth*150,1+random()*(3+depth*16),.4+depth);
  }
  for(const [cx,peak] of [[132,32],[245,19],[683,49],[760,28],[905,16]] as const){
    g.fillStyle=peak>30?'#6798ac':'#498495';
    for(let x=-110;x<110;x++){
      const height=peak*(1+Math.cos(x*Math.PI/110))*.5*(.9+.1*Math.cos(x*.17)+.06*Math.sin(x*.42));
      g.fillRect(cx+x,y-height,1,height+1);
    }
  }
  for(const cx of [85,375,812]){
    for(let i=0;i<40;i++){
      const x=random()*142;
      g.fillStyle='#ffffff39';g.beginPath();
      g.ellipse(cx+x,y-65-random()*22,12+random()*21,2+random()*9,0,0,Math.PI*2);g.fill();
    }
  }
}

function stadiumLights(g:CanvasRenderingContext2D,w:number,y:number) {
  for(let x=0;x<w;x+=128){
    const glow=g.createRadialGradient(x+64,y-80,0,x+64,y-80,95);
    glow.addColorStop(0,'#87caffaa');glow.addColorStop(1,'#374d8800');
    g.fillStyle=glow;g.fillRect(x-32,y-180,192,200);
    g.fillStyle='#6e89ab';g.fillRect(x,y-62,128,1);
    g.fillRect(x,y-112,128,2);g.fillRect(x,y-150,3,150);
    g.fillStyle='#d7faff';
    for(let i=0;i<8;i++)for(let j=0;j<3;j++)g.fillRect(x+34+i*8,y-92+j*7,6,4);
    g.fillStyle='#ffac4f';g.fillRect(x+6,y-48,116,3);
  }
}

export function skyDome(k: ArenaKit, stops: [number, string][],setting?:'coastline'|'skyline'|'baseline'): THREE.Mesh {
  const t = k.tex(setting?1024:8,setting?1536:512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    stops.forEach(([p, c]) => gr.addColorStop(p, c));
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    if(!setting)return;
    if(setting==='baseline')return stadiumLights(g,w,h/2+44);
    if(setting==='coastline')return ocean(g,w,h/2);
    // Bake the distant windows into the existing sky texture once per arena.
    const rng=rndGen(545);
    // Warm horizon behind the glass towers.
    const glow=g.createRadialGradient(640,708,10,640,708,195);
    glow.addColorStop(0,'#fff6be');glow.addColorStop(.24,'#ff906bcb');glow.addColorStop(1,'#f66da000');
    g.fillStyle=glow;g.fillRect(0,0,w,h);
    g.fillStyle='#fff4ce';g.beginPath();g.arc(640,703,19,0,Math.PI*2);g.fill();
    for(let i=0;i<360;i++){
      g.fillStyle='rgba(252,236,255,'+(.18+rng()*.5)+')';
      g.fillRect(rng()*w,rng()*h*.446,1.2,1.2);
    }
    for(const [layer,paint] of ['#865676','#493964','#252442'].entries()){
      for(let x=0;x<w;){
        const width=Math.ceil(9+layer*6+rng()*23);
        const y=Math.round(h*.5+layer*33-12-rng()*60);
        g.fillStyle=paint;
        g.fillRect(x,y,width,h-y);
        g.fillStyle='#ffb59355';g.fillRect(x<640?x+width-2:x,y,2,h-y);
        g.fillStyle=paint;
        g.fillRect(x+width*.25,y-4,width*.45,5);
        if(rng()>.74)g.fillRect(x+width*.48,y-14,1,16);
        for(let i=x+3;i<x+width-3;i+=4)for(let j=y+5;j<y+165;j+=6){
          if(rng()<.62)continue;
          g.fillStyle=rng()<.45?'#f7ba80':'#91a9d1';
          g.globalAlpha=.25+rng()*.48;
          g.fillRect(i,j,2,2.5);
        }
        g.globalAlpha=1;
        x+=width+Math.ceil(rng()*4);
      }
    }
  });
  if(setting){t.wrapS=THREE.RepeatWrapping;t.repeat.x=3;}
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(430, 32, 24),
    new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  m.renderOrder = -2;
  return m;
}

export function glowSprite(k: ArenaKit, rgb: string, size: number): THREE.Sprite {
  const t = k.tex(128, 128, (g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    r.addColorStop(0, `rgba(${rgb},1)`);
    r.addColorStop(0.2, `rgba(${rgb},.85)`);
    r.addColorStop(0.5, `rgba(${rgb},.22)`);
    r.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = r;
    g.fillRect(0, 0, w, h);
  });
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: t,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      fog: false,
    }),
  );
  s.scale.set(size, size, 1);
  return s;
}

export function palmLeafGeo(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 2, 8);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i);
    const v = p.getY(i) + 0.5;
    const d = v * 3.4;
    const w = Math.sin(Math.PI * Math.min(1, v * 0.9 + 0.1)) * 0.55;
    p.setXYZ(i, d, d * 0.5 - d * d * 0.21 - Math.abs(u) * w * 0.6, u * 2 * w);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Builds court surface, kitchen, crisp lines, and toggleable Padel glass cage
 * strictly aligned to GAME_CONFIG.court (top surface = y = 0.000) and GAME_CONFIG.padelWalls.
 * Note: omits the net because CourtScene renders the shared parabolic physics-matched net.
 */
export function buildPadelGlassCage(k: ArenaKit): THREE.Group {
  const { box, basic, std, tex } = k;
  const pw = GAME_CONFIG.padelWalls;
  const padelCage = new THREE.Group();
  const glassFarMat = std('#bfe6ff', {
    transparent: true,
    opacity: 0.14,
    roughness: 0.06,
    metalness: 0.25,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const glassNearMat = std('#bfe6ff', {
    transparent: true,
    opacity: 0.035,
    roughness: 0.06,
    metalness: 0.15,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const frameMat = std('#0d1017', { metalness: 0.6, roughness: 0.4 });
  const meshBaseTex = tex(64, 64, (g) => {
    g.strokeStyle = '#9aa6b8';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(64, 64);
    g.moveTo(64, 0);
    g.lineTo(0, 64);
    g.stroke();
  });
  meshBaseTex.wrapS = meshBaseTex.wrapT = THREE.RepeatWrapping;

  const addFence = (w: number, h: number, x: number, y: number, z: number, ry: number) => {
    const t = meshBaseTex.clone();
    t.repeat.set(w * 6.5, h * 6.5);
    t.needsUpdate = true;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        map: t,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    m.position.set(x, y, z);
    m.rotation.y = ry;
    padelCage.add(m);
  };

  const backW = pw.sideWallX * 2;
  const panelCount = 4;
  const panelW = backW / panelCount;
  const glassH = 2.6;
  const fenceTopH = pw.backWallHeight - glassH;

  for (const s of [-1, 1]) {
    const zWall = s * pw.backWallZ;
    if (s === -1) {
      for (let i = 0; i < panelCount; i++) {
        const cx = -pw.sideWallX + panelW * (i + 0.5);
        box(padelCage, panelW - 0.04, glassH, 0.03, glassFarMat, cx, glassH / 2, zWall, false);
      }
      addFence(backW, fenceTopH + 0.35, 0, glassH + (fenceTopH + 0.35) / 2, zWall, 0);
      for (let i = 0; i <= panelCount; i++) {
        const px = -pw.sideWallX + panelW * i;
        box(padelCage, 0.075, pw.backWallHeight + 0.35, 0.075, frameMat, px, (pw.backWallHeight + 0.35) / 2, zWall, true);
      }
      box(padelCage, backW + 0.08, 0.06, 0.08, frameMat, 0, pw.backWallHeight + 0.35, zWall, true);
      box(padelCage, backW + 0.08, 0.05, 0.08, frameMat, 0, glassH, zWall, false);
    } else {
      box(padelCage, backW, glassH * 0.9, 0.025, glassNearMat, 0, glassH * 0.45, zWall, false);
      box(
        padelCage,
        backW + 0.08,
        0.045,
        0.07,
        basic('#6ee7ff', { transparent: true, opacity: 0.42 }),
        0,
        0.022,
        zWall,
        false,
      );
    }

    for (const e of [-1, 1]) {
      const xWall = s * pw.sideWallX;
      box(padelCage, 0.03, glassH, 2.0, glassFarMat, xWall, glassH / 2, e * (pw.backWallZ - 1.02), false);
      box(padelCage, 0.03, 1.85, 2.0, glassFarMat, xWall, 0.925, e * (pw.backWallZ - 3.06), false);
      addFence(2.0, pw.sideWallHeight - glassH + 0.5, xWall, glassH + (pw.sideWallHeight - glassH + 0.5) / 2, e * (pw.backWallZ - 1.02), Math.PI / 2);
      addFence(2.0, 1.15, xWall, 1.85 + 0.575, e * (pw.backWallZ - 3.06), Math.PI / 2);
      const midFenceLen = Math.max(2.0, pw.backWallZ - 4.95);
      addFence(midFenceLen, pw.sideWallHeight, xWall, pw.sideWallHeight / 2, e * (0.9 + midFenceLen / 2), Math.PI / 2);
      for (const zPost of [pw.backWallZ, pw.backWallZ - 2.04, pw.backWallZ - 4.08, 0.9]) {
        const h = zPost > pw.backWallZ - 2.5 ? pw.backWallHeight + 0.35 : pw.sideWallHeight;
        box(padelCage, 0.075, h, 0.075, frameMat, xWall, h / 2, e * zPost, true);
      }
      box(padelCage, 0.08, 0.06, midFenceLen, frameMat, xWall, pw.sideWallHeight, e * (0.9 + midFenceLen / 2), true);
    }
  }
  padelCage.visible = false;
  return padelCage;
}

export function buildArenaCourt(
  k: ArenaKit,
  root: THREE.Group,
  o: { surface: string; padelSurface?: string; border: string; kitchen: string },
): { setRuleset: (ruleset: CourtRuleset, isWallMode: boolean) => void } {
  const { box, basic, std } = k;
  const W = GAME_CONFIG.court.width;
  const L = GAME_CONFIG.court.length;
  const kitchen = GAME_CONFIG.court.kitchenDepth;

  // Strictly ordered floor heights: apron top -0.004, playing surface top 0.000, kitchen top 0.004, lines top 0.008
  box(root, W + 4, 0.02, L + 4, o.border, 0, -0.014, 0, false);
  const surfaceMat = std(o.surface,{map:courtGrain()});
  box(root, W, 0.02, L, surfaceMat, 0, -0.01, 0, false);

  const lineMat = basic('#f4f7fb');
  const line = (w: number, d: number, x: number, z: number) =>
    box(root, w, 0.006, d, lineMat, x, 0.005, z, false);

  for (const s of [-1, 1]) {
    const t = GAME_CONFIG.court.lineWidth;
    line(W, t, 0, s * (L / 2 - t / 2));
    line(t, L, s * (W / 2 - t / 2), 0);
    line(W, t, 0, s * (kitchen - t / 2));
    line(t, L / 2 - kitchen, 0, s * (kitchen + (L / 2 - kitchen) / 2));
  }

  const kitchenGroup = new THREE.Group();
  const kitchenMat = std(o.kitchen, { roughness: 0.78, map:courtGrain() });
  for (const s of [-1, 1]) {
    box(kitchenGroup, W - 0.08, 0.004, kitchen, kitchenMat, 0, 0.002, s * (kitchen / 2), false);
  }
  root.add(kitchenGroup);

  const padelCage = buildPadelGlassCage(k);
  root.add(padelCage);

  const setRuleset = (ruleset: CourtRuleset, isWallMode: boolean) => {
    const showPadel = !isWallMode && ruleset === 'padel_walls';
    padelCage.visible = showPadel;
    kitchenGroup.visible = !showPadel;
    if (o.padelSurface) {
      surfaceMat.color.set(showPadel ? o.padelSurface : o.surface);
    }
  };

  return { setRuleset };
}

export function makeStand(
  k: ArenaKit,
  root: THREE.Group,
  seats: SeatInfo[],
  rnd: () => number,
  o: {
    cx: number;
    y?: number;
    cz: number;
    ry: number;
    width: number;
    rows: number;
    step: [string, string];
    seat: string;
    back?: boolean;
    front: string;
    banner: string;
    bannerBg: string;
    bannerFg: string;
    glow?: string;
  },
): void {
  const { box } = k;
  const g = new THREE.Group();
  g.position.set(o.cx, o.y || 0, o.cz);
  g.rotation.y = o.ry;
  root.add(g);
  g.updateMatrix();
  const backs: THREE.Vector3[] = [];
  for (let r = 0; r < o.rows; r++) {
    const h = 0.55 + r * 0.45;
    const z = r * 0.85;
    box(g, o.width, h, 0.85, r % 2 ? o.step[0] : o.step[1], 0, h / 2, z, false);
    for (let x = -o.width / 2 + 0.45; x <= o.width / 2 - 0.45; x += 0.66) {
      if (Math.abs(x) < 0.6) continue;
      if (o.back !== false) backs.push(new THREE.Vector3(x, h + 0.2, z + 0.27));
      if (rnd() < 0.88) {
        seats.push({
          p: new THREE.Vector3(x, h, z + 0.05).applyMatrix4(g.matrix),
          ry: o.ry,
          ph: rnd() * Math.PI * 2,
          fan: rnd(),
        });
      }
    }
  }
  // One draw per stand, keeping stand-level frustum culling.
  if (backs.length) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(.46,.4,.07), k.std(o.seat), backs.length);
    const transform = new THREE.Matrix4();
    backs.forEach((pos,i)=>mesh.setMatrixAt(i,transform.makeTranslation(pos)));
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  box(g, o.width, 0.9, 0.1, o.front, 0, 0.45, -0.55, false);
  const b = new THREE.Mesh(
    new THREE.PlaneGeometry(Math.min(o.width, 9), 0.65),
    k.sign(o.banner, o.bannerBg, o.bannerFg, 'bold 62px sans-serif'),
  );
  b.position.set(0, 0.47, -0.61);
  b.rotation.y = Math.PI;
  g.add(b);
  if (o.glow) box(g, o.width, 0.05, 0.05, k.basic(o.glow), 0, 0.93, -0.58, false);
}

export function makeCrowd(
  k: ArenaKit,
  root: THREE.Group,
  seats: SeatInfo[],
  rnd: () => number,
): { crowd: (t: number, cheer: number) => void; N: number } {
  const N = seats.length;
  const { std } = k;
  const inst = (geo: THREE.BufferGeometry, pick: (i: number) => string) => {
    const m = new THREE.InstancedMesh(geo, std('#ffffff'), N);
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) m.setColorAt(i, c.set(pick(i)));
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.frustumCulled = false;
    root.add(m);
    return m;
  };
  const pickFrom = <T,>(a: T[]) => () => a[Math.floor(rnd() * a.length)]!;
  const skin = seats.map(pickFrom(['#f1c7a5', '#d99c78', '#b97a54', '#8d5738', '#6b4029']));
  const shirt = seats.map(
    pickFrom(['#e8486b', '#2878d0', '#f2b21b', '#2f9e5b', '#f4f4f0', '#7a5cd6', '#f08a24', '#3a4256', '#19b5a5']),
  );
  const torso = inst(new THREE.CapsuleGeometry(0.17, 0.28, 2, 6), (i) => shirt[i]!);
  const head = inst(new THREE.SphereGeometry(0.13, 7, 5), (i) => skin[i]!);
  const hair = inst(
    new THREE.SphereGeometry(0.14, 7, 4, 0, Math.PI * 2, 0, 1.45),
    pickFrom(['#15100e', '#3d2a1e', '#6b4428', '#c08a45', '#8c8c8c', '#a5472b']),
  );
  const legs = inst(new THREE.BoxGeometry(0.28, 0.13, 0.4), pickFrom(['#23304f', '#1f1f27', '#4a5a78', '#77705f', '#e9edf2']));
  const armG = new THREE.CapsuleGeometry(0.05, 0.34, 1, 5);
  armG.translate(0, -0.2, 0);
  const armL = inst(armG, (i) => shirt[i]!);
  const armR = inst(armG, (i) => shirt[i]!);

  const o = new THREE.Object3D();
  o.rotation.order = 'YXZ';
  const place = (m: THREE.InstancedMesh, i: number, s: SeatInfo, x: number, y: number, z: number, rx = 0, rz = 0) => {
    const c = Math.cos(s.ry);
    const n = Math.sin(s.ry);
    o.position.set(s.p.x + x * c + z * n, s.p.y + y, s.p.z - x * n + z * c);
    o.rotation.set(rx, s.ry, rz);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  };

  const body=[torso,legs];
  const moving=[head,hair,armL,armR];
  let resetBody=true;
  let lastUpdate = -Infinity;
  const crowd = (t: number, cheer: number) => {
    // Idle head motion is tiny. Avoid rebuilding six instance buffers every frame.
    if (t - lastUpdate < (cheer > 0 ? 1 / 30 : 1 / 15)) return;
    lastUpdate = t;
    for (let i = 0; i < N; i++) {
      const s = seats[i]!;
      const up = cheer * (s.fan > 0.25 ? 1 : 0);
      const hop = up * Math.abs(Math.sin(t * 7 + s.ph)) * 0.12 + up * 0.18;
      const idle = Math.sin(t * 1.3 + s.ph) * 0.012;
      // Only cheering changes seated bodies. Reset once when cheering ends.
      if (resetBody || cheer>0) {
        place(torso, i, s, 0, 0.38 + hop, 0);
        place(legs, i, s, 0, 0.1 + hop * 0.6, -0.18);
      }
      place(head, i, s, idle, 0.8 + hop, 0);
      place(hair, i, s, idle, 0.825 + hop, 0.012, 0.35);
      const clap = s.fan > 0.7 ? Math.max(0, Math.sin(t * 5 + s.ph)) * 0.25 : 0;
      if (!resetBody && !cheer && s.fan<=.7) continue;
      place(armL, i, s, -0.21, 0.55 + hop, 0, 0.5 + up * 2.3 + clap, -0.12 - up * 0.2);
      place(armR, i, s, 0.21, 0.55 + hop, 0, 0.5 + up * 2.3 + clap, 0.12 + up * 0.2);
    }
    if (resetBody || cheer>0) for(const m of body) m.instanceMatrix.needsUpdate=true;
    resetBody=cheer>0;
    for (const m of moving) m.instanceMatrix.needsUpdate=true;
  };
  crowd(0, 0);
  return { crowd, N };
}
