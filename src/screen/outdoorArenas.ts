import * as THREE from 'three';
import { GAME_CONFIG } from '../shared/config.js';
import {
  buildArenaCourt,
  createArenaKit,
  glowSprite,
  makeCrowd,
  makeStand,
  palmLeafGeo,
  plankTex,
  rndGen,
  skyDome,
  type ArenaHandle,
  type SeatInfo,
} from './arenaKit.js';

/**
 * SEASIDE SUNSET ("SUNSET OPEN • BEACH FINALS")
 * Adapted to exact GAME_CONFIG physics dimensions (6.10 × 13.41 m, floor top = y = 0.000).
 */
export function buildBeachArena(): ArenaHandle {
  const k = createArenaKit();
  const { std, basic, add, box, cyl, tex, sign } = k;
  const rnd = rndGen(11);
  const root = new THREE.Group();
  const roof = new THREE.Group();
  root.add(roof);

  const W = GAME_CONFIG.court.width;
  const L = GAME_CONFIG.court.length;
  const cx = W / 2 + 3.85; // slightly wider so tutorial camera sits cleanly inside side stands
  const deckW = (cx + 5) * 2;
  const deckL = L + 14;
  const upd: Array<(t: number) => void> = [];

  // Sky dome, setting sun & warm clouds
  root.add(
    skyDome(k, [
      [0, '#1f2058'],
      [0.16, '#4d3584'],
      [0.31, '#c4538a'],
      [0.42, '#ff875a'],
      [0.49, '#ffcf7d'],
      [0.5, '#ffe3a0'],
      [0.5001, '#ffb36b'],
      [1, '#b5614a'],
    ]),
  );
  const sunDir = new THREE.Vector3(-0.28, 0.075, -1).normalize();
  const sun = new THREE.Mesh(new THREE.CircleGeometry(20, 40), basic('#fff6cf', { fog: false }));
  sun.position.copy(sunDir).multiplyScalar(380);
  sun.lookAt(0, 0, 0);
  root.add(sun);
  const sg = glowSprite(k, '255,170,90', 330);
  sg.position.copy(sunDir).multiplyScalar(375);
  root.add(sg);
  const sg2 = glowSprite(k, '255,225,160', 120);
  sg2.position.copy(sunDir).multiplyScalar(376);
  root.add(sg2);

  for (let i = 0; i < 14; i++) {
    const c = new THREE.Group();
    const sz = 30 + rnd() * 50;
    for (let j = 0; j < 4; j++) {
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(1, 12, 8),
        basic(rnd() < 0.5 ? '#ff9a82' : '#e07a9c', { transparent: true, opacity: 0.8, fog: false }),
      );
      p.scale.set(sz * (0.5 + rnd() * 0.5), sz * 0.14, sz * 0.3);
      p.position.set((j - 1.5) * sz * 0.5, rnd() * 4, rnd() * 8);
      c.add(p);
    }
    c.position.set(-320 + rnd() * 640, 45 + rnd() * 70, -190 - rnd() * 150);
    root.add(c);
  }

  // Animated ocean, sun reflection streak, sand & shore foam
  const seaG = new THREE.PlaneGeometry(900, 434, 48, 36);
  seaG.rotateX(-Math.PI / 2);
  const sea = new THREE.Mesh(seaG, std('#1b6d93', { roughness: 0.22, metalness: 0.15 }));
  sea.position.set(0, -0.42, -255);
  root.add(sea);
  const sp = seaG.attributes.position as THREE.BufferAttribute;
  upd.push((t) => {
    for (let i = 0; i < sp.count; i++) {
      const x = sp.getX(i);
      const z = sp.getZ(i);
      sp.setY(i, Math.sin(x * 0.05 + t * 0.8 + z * 0.07) * 0.16 + Math.sin(z * 0.11 - t * 1.1 + x * 0.03) * 0.1);
    }
    sp.needsUpdate = true;
    seaG.computeVertexNormals();
  });

  const streakMat = new THREE.MeshBasicMaterial({
    map: tex(32, 128, (g, w, h) => {
      const r = g.createLinearGradient(0, 0, 0, h);
      r.addColorStop(0, 'rgba(255,200,120,0)');
      r.addColorStop(0.5, 'rgba(255,190,110,.9)');
      r.addColorStop(1, 'rgba(255,140,80,.1)');
      g.fillStyle = r;
      g.fillRect(0, 0, w, h);
      const e = g.createLinearGradient(0, 0, w, 0);
      e.addColorStop(0, 'rgba(0,0,0,1)');
      e.addColorStop(0.5, 'rgba(0,0,0,0)');
      e.addColorStop(1, 'rgba(0,0,0,1)');
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = e;
      g.fillRect(0, 0, w, h);
    }),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const streak = new THREE.Mesh(new THREE.PlaneGeometry(46, 330), streakMat);
  streak.rotation.x = -Math.PI / 2;
  streak.rotation.z = -Math.atan(0.28);
  streak.position.set(-0.28 * 170, -0.3, -185);
  root.add(streak);
  upd.push((t) => {
    streakMat.opacity = 0.8 + Math.sin(t * 2) * 0.12;
  });

  const sandTex = tex(
    256,
    256,
    (g, w, h) => {
      g.fillStyle = '#e9c88f';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2200; i++) {
        g.fillStyle = `rgba(${rnd() < 0.5 ? '255,240,200' : '150,110,60'},${rnd() * 0.25})`;
        g.fillRect(rnd() * w, rnd() * h, 2, 2);
      }
    },
    [90, 40],
  );
  const sand = new THREE.Mesh(new THREE.PlaneGeometry(500, 160), std('#ffffff', { map: sandTex, roughness: 1 }));
  sand.rotation.x = -Math.PI / 2;
  sand.position.set(0, -0.3, 42);
  sand.receiveShadow = true;
  root.add(sand);

  const wet = new THREE.Mesh(new THREE.PlaneGeometry(500, 9), std('#b98d5c', { roughness: 0.5 }));
  wet.rotation.x = -Math.PI / 2;
  wet.position.set(0, -0.295, -33.5);
  wet.receiveShadow = true;
  root.add(wet);

  const foamMat = basic('#ffffff', { transparent: true, opacity: 0.6, depthWrite: false });
  const foam = new THREE.Mesh(new THREE.PlaneGeometry(500, 2.6), foamMat);
  foam.rotation.x = -Math.PI / 2;
  foam.position.set(0, -0.27, -37.5);
  root.add(foam);
  upd.push((t) => {
    foam.position.z = -37.5 + Math.sin(t * 0.7) * 1.6;
    foamMat.opacity = 0.4 + Math.sin(t * 0.7 + 1) * 0.2;
  });

  // Distant islands & bobbing sailboats
  for (const [x, z, sx, sy] of [
    [-190, -340, 100, 30],
    [150, -370, 130, 24],
    [-20, -395, 160, 14],
  ] as const) {
    const h = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), std('#4b3f78', { roughness: 1 }));
    h.scale.set(sx, sy, 40);
    h.position.set(x, -6, z);
    root.add(h);
  }
  for (const [bx, bz, s] of [
    [-48, -118, 0.9],
    [74, -205, 1.3],
  ] as const) {
    const b = new THREE.Group();
    b.position.set(bx, -0.2, bz);
    b.scale.setScalar(s);
    root.add(b);
    box(b, 7, 1, 2, '#f3efe6', 0, 0.2, 0);
    cyl(b, 0.06, 0.08, 11, '#d8d2c4', 0, 5.6, 0, 8);
    const sh = new THREE.Shape();
    sh.moveTo(0, 0);
    sh.lineTo(0, 10);
    sh.lineTo(4.4, 0.6);
    const sl = new THREE.Mesh(new THREE.ShapeGeometry(sh), std('#fff1de', { side: THREE.DoubleSide, roughness: 1 }));
    sl.position.set(0.1, 1.4, 0);
    b.add(sl);
    upd.push((t) => {
      b.position.y = -0.2 + Math.sin(t * 0.9 + bx) * 0.12;
      b.rotation.z = Math.sin(t * 0.8 + bx) * 0.035;
    });
  }

  // Bespoke golden sunset lighting
  root.add(new THREE.HemisphereLight('#ffd9b8', '#9a7a6a', 1.05));
  const sunL = new THREE.DirectionalLight('#ffb472', 2.4);
  sunL.position.set(-13, 16, -36);
  sunL.castShadow = true;
  sunL.shadow.mapSize.set(2048, 2048);
  Object.assign(sunL.shadow.camera, { left: -20, right: 20, top: 22, bottom: -22, near: 1, far: 110 });
  sunL.shadow.bias = -0.0006;
  root.add(sunL);
  const rim = new THREE.DirectionalLight('#a8b8ff', 0.5);
  rim.position.set(12, 10, 30);
  root.add(rim);

  // Wooden deck (top = -0.020) & physics-exact court (top = 0.000)
  const deckM = std('#ffffff', { map: plankTex(k, '#a97a4e', [deckW / 4, deckL / 4]), roughness: 0.85 });
  box(root, deckW, 0.3, deckL, deckM, 0, -0.17, 0, false);
  const courtHandle = buildArenaCourt(k, root, {
    surface: '#c4633b',
    padelSurface: '#1f6fd1',
    border: '#8e4b2e',
    kitchen: '#e6a06f',
  });

  // Deck railing (with clean entrance gap at near side so camera is unobstructed) & string lights
  const wood = std('#8a5f3a');
  for (const s of [-1, 1]) {
    box(root, 0.1, 0.1, deckL, wood, s * (deckW / 2 - 0.1), 0.5, 0);
    box(root, 0.1, 0.1, deckL, wood, s * (deckW / 2 - 0.1), 0.95, 0);
    for (let z = -deckL / 2 + 0.2; z <= deckL / 2; z += 3) {
      box(root, 0.12, 1.05, 0.12, wood, s * (deckW / 2 - 0.1), 0.5, z);
    }
  }
  const gapW = 4.4;
  for (const sx of [-1, 1]) {
    const rw = (deckW - gapW) / 2;
    box(root, rw, 0.1, 0.1, wood, sx * (gapW / 2 + rw / 2), 0.95, deckL / 2 - 0.1);
    box(root, rw, 0.1, 0.1, wood, sx * (gapW / 2 + rw / 2), 0.5, deckL / 2 - 0.1);
  }
  box(root, deckW, 0.1, 0.1, wood, 0, 0.95, -deckL / 2 + 0.1);
  box(root, deckW, 0.1, 0.1, wood, 0, 0.5, -deckL / 2 + 0.1);

  const a = deckW / 2 - 0.3;
  const b = deckL / 2 - 0.3;
  const pts: Array<[number, number]> = [
    [-a, -b],
    [a, -b],
    [a, 0],
    [a, b],
    [-a, b],
    [-a, 0],
  ];
  const bulbs: Array<[number, number, number]> = [];
  pts.forEach(([x, z], i) => {
    cyl(root, 0.06, 0.07, 3.4, wood, x, 1.7, z, 8);
    const [x2, z2] = pts[(i + 1) % pts.length]!;
    const len = Math.hypot(x2 - x, z2 - z);
    const n = Math.round(len / 0.65);
    for (let j = 1; j < n; j++) {
      const u = j / n;
      bulbs.push([x + (x2 - x) * u, 3.4 - 0.5 * 4 * u * (1 - u), z + (z2 - z) * u]);
    }
  });
  const bm = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), basic('#ffe3a6'), bulbs.length);
  const mm = new THREE.Matrix4();
  bulbs.forEach((p, i) => {
    mm.setPosition(p[0], p[1], p[2]);
    bm.setMatrixAt(i, mm);
  });
  bm.instanceMatrix.needsUpdate = true;
  root.add(bm);

  // Bleachers & crowd
  const seats: SeatInfo[] = [];
  for (const s of [-1, 1]) {
    makeStand(k, root, seats, rnd, {
      cx: s * cx,
      cz: 0,
      ry: s * (Math.PI / 2),
      width: L + 3,
      rows: 5,
      step: ['#9b6e45', '#a97a4e'],
      seat: '#c9793f',
      back: false,
      front: '#5d3f27',
      banner: 'SUNSET OPEN  •  BEACH FINALS',
      bannerBg: '#ff8a4c',
      bannerFg: '#2a1840',
      glow: '#ffdf9a',
    });
  }

  // Swaying palm trees
  const leaf = palmLeafGeo();
  const leafM = [
    std('#2f8f3a', { side: THREE.DoubleSide, roughness: 0.8 }),
    std('#3da34a', { side: THREE.DoubleSide, roughness: 0.8 }),
  ];
  const palm = (x: number, z: number, s: number, lean: number) => {
    const g = new THREE.Group();
    g.position.set(x, -0.3, z);
    g.scale.setScalar(s);
    g.rotation.y = rnd() * 6.28;
    root.add(g);
    const P = (i: number) => new THREE.Vector3(lean * (i / 8) ** 2 * 2.2, (i / 8) * 6.2, 0);
    for (let i = 0; i < 8; i++) {
      const A = P(i);
      const B = P(i + 1);
      const d = B.clone().sub(A);
      const m = add(
        g,
        new THREE.CylinderGeometry(0.2 * (1 - ((i + 1) / 8) * 0.4), 0.2 * (1 - (i / 8) * 0.4), d.length(), 8),
        i % 2 ? '#7a5a3a' : '#6b4e31',
      );
      m.position.copy(A).addScaledVector(d, 0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    }
    const T = P(8);
    const top = new THREE.Group();
    top.position.copy(T);
    g.add(top);
    for (let i = 0; i < 10; i++) {
      const f = new THREE.Group();
      f.rotation.set(0, (i / 10) * 6.283 + rnd() * 0.3, (rnd() - 0.5) * 0.35);
      const m = new THREE.Mesh(leaf, leafM[i % 2]);
      m.castShadow = true;
      f.add(m);
      f.scale.setScalar(0.85 + rnd() * 0.35);
      top.add(f);
    }
    for (let i = 0; i < 3; i++) {
      add(top, new THREE.SphereGeometry(0.16, 10, 8), '#5a3d22', (i - 1) * 0.2, -0.15, (i % 2) * 0.15, false);
    }
    upd.push((t) => {
      top.rotation.z = Math.sin(t * 0.9 + x) * 0.015;
      top.rotation.x = Math.cos(t * 0.7 + z) * 0.015;
    });
  };
  for (const [x, z, s, l] of [
    [-17, -16, 1.2, 1],
    [17, -17, 1.1, -1],
    [-19, 8, 1, 1],
    [20, 10, 1.15, -1],
    [-30, -22, 1.3, 1],
    [32, -14, 1.2, -1],
    [-16, 24, 1.05, 1],
    [17, 26, 1.1, -1],
    [26, -28, 1.3, 1],
    [-26, 22, 1.15, -1],
    [-40, 0, 1.2, 1],
    [42, 6, 1.25, -1],
  ] as const) {
    palm(x, z, s, l);
  }

  // Striped umbrellas & beach loungers
  const stripe = tex(256, 8, (g) => {
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? '#ffffff' : '#e8486b';
      g.fillRect(i * 32, 0, 32, 8);
    }
  });
  const umbG = new THREE.CylinderGeometry(0.02, 1.5, 0.55, 16);
  const umbrella = (x: number, z: number, ry: number) => {
    const g = new THREE.Group();
    g.position.set(x, -0.3, z);
    g.rotation.y = ry;
    root.add(g);
    cyl(g, 0.03, 0.03, 2.5, '#e8e2d6', 0, 1.25, 0, 8);
    const c = new THREE.Mesh(umbG, std('#ffffff', { map: stripe, side: THREE.DoubleSide }));
    c.position.y = 2.55;
    c.castShadow = true;
    g.add(c);
    for (const sx of [-1, 1]) {
      const l = new THREE.Group();
      l.position.set(sx * 0.8, 0, 1.4);
      g.add(l);
      box(l, 0.7, 0.08, 1.9, '#fdfaf2', 0, 0.28, 0);
      const bk = box(l, 0.7, 0.08, 0.8, '#fdfaf2', 0, 0.75, -0.75);
      bk.rotation.x = -0.9;
      for (const lx of [-0.3, 0.3]) {
        for (const lz of [-0.8, 0.8]) {
          box(l, 0.05, 0.28, 0.05, '#8a8174', lx, 0.14, lz, false);
        }
      }
    }
  };
  for (const [x, z, r] of [
    [-21, 14, 0.3],
    [-25, 20, -0.4],
    [22, -7, 0.2],
    [26, -2, -0.3],
    [-12, -28, 0.1],
    [13, -26, -0.2],
    [0, 32, 0],
  ] as const) {
    umbrella(x, z, r);
  }

  // Sunset Beach Bar
  {
    const bx = -(deckW / 2 + 10);
    const bz = -8;
    const g = new THREE.Group();
    g.position.set(bx, 0, bz);
    root.add(g);
    box(g, 9, 0.4, 6.4, deckM, 0, -0.1, 0, false);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        cyl(g, 0.12, 0.12, 3, '#6a4a2c', sx * 4, 1.5, sz * 2.7, 8);
      }
    }
    const th = new THREE.Mesh(new THREE.ConeGeometry(7, 2.4, 4), std('#c9a35a', { roughness: 1 }));
    th.rotation.y = Math.PI / 4;
    th.position.y = 4.2;
    th.castShadow = true;
    g.add(th);
    box(g, 9.6, 0.2, 0.2, '#6a4a2c', 0, 3.05, 2.8);
    box(g, 9.6, 0.2, 0.2, '#6a4a2c', 0, 3.05, -2.8);
    box(g, 6, 1.1, 1.1, '#7c5532', 0, 0.55, -1.4);
    box(g, 6.3, 0.1, 1.4, '#c79c66', 0, 1.12, -1.4);
    const bp = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 0.7),
      sign('SUNSET BAR', '#2a1840', '#ff9ad5', 'bold 70px sans-serif'),
    );
    bp.position.set(0, 2.55, 2.9);
    g.add(bp);
    ['#e8486b', '#2f9e5b', '#f2b21b', '#2878d0', '#e8486b', '#19b5a5'].forEach((c, i) =>
      cyl(g, 0.05, 0.07, 0.32, c, -2 + i * 0.8, 1.33, -1.5, 8, false),
    );
    for (let i = 0; i < 5; i++) {
      const sx = -2 + i * 1;
      const sy = 0.75;
      cyl(g, 0.04, 0.04, sy, '#333', sx, sy / 2, -0.4, 6);
      cyl(g, 0.2, 0.2, 0.08, '#e8486b', sx, sy, -0.4, 12);
      if (i !== 2) {
        seats.push({ p: new THREE.Vector3(bx + sx, sy, bz - 0.4), ry: -Math.PI / 2, ph: rnd() * 6.28, fan: rnd() });
      }
    }
    const pl = new THREE.PointLight('#ff9a60', 22, 16, 2);
    pl.position.set(bx, 2.6, bz);
    root.add(pl);
  }

  // Beach volleyball court on the sand
  {
    const vx = cx + 20;
    const vz = 14;
    const g = new THREE.Group();
    g.position.set(vx, -0.29, vz);
    root.add(g);
    const m = basic('#ffffff');
    box(g, 9, 0.01, 0.08, m, 0, 0.01, -4.5, false);
    box(g, 9, 0.01, 0.08, m, 0, 0.01, 4.5, false);
    box(g, 0.08, 0.01, 9, m, -4.5, 0.01, 0, false);
    box(g, 0.08, 0.01, 9, m, 4.5, 0.01, 0, false);
    box(g, 9, 0.01, 0.08, m, 0, 0.01, 0, false);
    for (const s of [-1, 1]) cyl(g, 0.05, 0.05, 2.5, '#c9ced6', s * 4.8, 1.25, 0, 8);
    const nt = tex(
      64,
      64,
      (gc) => {
        gc.strokeStyle = '#eee';
        gc.lineWidth = 5;
        gc.strokeRect(0, 0, 64, 64);
      },
      [34, 4],
    );
    box(g, 9.6, 0.9, 0.01, basic('#fff', { map: nt, transparent: true, side: THREE.DoubleSide }), 0, 2.1, 0, false);
    const bt = tex(128, 64, (gc) => {
      ['#e8486b', '#ffffff', '#2878d0', '#ffffff', '#f2b21b', '#ffffff'].forEach((c, i) => {
        gc.fillStyle = c;
        gc.fillRect(i * 21.4, 0, 22, 64);
      });
    });
    const bb = add(root, new THREE.SphereGeometry(0.34, 20, 14), std('#fff', { map: bt, roughness: 0.5 }), vx - 3, 0.05, vz + 2);
    bb.rotation.set(0.4, 0.5, 0.2);
  }

  const crowdObj = makeCrowd(k, root, seats, rnd);

  return {
    group: root,
    roof,
    spectators: crowdObj.N,
    label: 'Seaside sunset',
    sky: { bg: '#ffc784', fog: ['#f6b576', 90, 470] },
    setRuleset: courtHandle.setRuleset,
    updateCrowd: crowdObj.crowd,
    update: (t) => upd.forEach((f) => f(t)),
  };
}

/**
 * ROOFTOP AT NIGHT ("SKYLINE OPEN • NIGHT SERIES")
 * Adapted to exact GAME_CONFIG physics dimensions (6.10 × 13.41 m, floor top = y = 0.000).
 */
export function buildRooftopArena(): ArenaHandle {
  const k = createArenaKit();
  const { std, basic, add, box, cyl, tex } = k;
  const rnd = rndGen(23);
  const root = new THREE.Group();
  const roof = new THREE.Group();
  root.add(roof);

  const L = GAME_CONFIG.court.length;
  const cx = GAME_CONFIG.court.width / 2 + 3.85;
  const hx = cx + 16;
  const hz = L / 2 + 14;
  const upd: Array<(t: number) => void> = [];

  // Night sky dome, stars & moon
  root.add(
    skyDome(k, [
      [0, '#02030c'],
      [0.22, '#080b25'],
      [0.38, '#1d1850'],
      [0.46, '#6a2a6e'],
      [0.5, '#e0627a'],
      [0.5001, '#2a1a3d'],
      [1, '#0b0d1c'],
    ]),
  );
  {
    const n = 700;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283;
      const e = 0.06 + rnd() * 1.35;
      const r = 410;
      pos.set([r * Math.cos(e) * Math.cos(a), r * Math.sin(e), r * Math.cos(e) * Math.sin(a)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    root.add(
      new THREE.Points(
        g,
        new THREE.PointsMaterial({ size: 1.8, sizeAttenuation: false, color: '#ffffff', fog: false, transparent: true, opacity: 0.85 }),
      ),
    );
    const moon = new THREE.Mesh(new THREE.SphereGeometry(15, 24, 16), basic('#f6f2e4', { fog: false }));
    moon.position.set(-95, 105, -300);
    root.add(moon);
    const mg = glowSprite(k, '150,175,255', 170);
    mg.position.copy(moon.position);
    root.add(mg);
  }

  // City skyline towers
  const variants = [0, 1, 2, 3].map(() =>
    tex(128, 128, (g, w, h) => {
      g.fillStyle = '#0d1322';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
          const lit = rnd() < 0.4;
          const colors = ['#ffd98a', '#ffe9b8', '#9fd0ff', '#fff4d6'];
          g.fillStyle = lit ? colors[Math.floor(rnd() * colors.length)]! : '#161e33';
          g.fillRect(i * 32 + 7, j * 32 + 8, 18, 16);
        }
      }
    }),
  );
  const topM = std('#10131d', { roughness: 1 });
  const tower = (x: number, z: number, s: number, top: number) => {
    const H = top + 150;
    const t = variants[Math.floor(rnd() * 4)]!.clone();
    t.needsUpdate = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(Math.max(1, Math.round(s / 12.8)), Math.max(1, Math.round(H / 12.8)));
    t.offset.set(rnd(), rnd());
    const side = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: t,
      emissive: '#ffffff',
      emissiveMap: t,
      emissiveIntensity: 0.85,
      roughness: 0.9,
    });
    const m = new THREE.Mesh(new THREE.BoxGeometry(s, H, s), [side, side, topM, topM, side, side]);
    m.position.set(x, top - H / 2, z);
    root.add(m);
  };
  for (let i = 0; i < 110; i++) {
    const a = rnd() * 6.283;
    const r = 62 + Math.pow(rnd(), 1.2) * 230;
    const s = 8 + rnd() * (r > 110 ? 20 : 12);
    const top = r < 100 ? -22 + rnd() * 38 : 6 + rnd() * 95;
    tower(Math.cos(a) * r, Math.sin(a) * r, s, top);
  }
  tower(62, -120, 16, 96);
  {
    const ax = 62;
    const az = -120;
    cyl(root, 0.2, 0.35, 26, '#2a2f3d', ax, 96 + 13, az, 8, false);
    const r = glowSprite(k, '255,60,60', 14);
    r.position.set(ax, 96 + 27, az);
    root.add(r);
    upd.push((t) => {
      r.visible = Math.sin(t * 2.2) > 0;
    });
  }

  // Rotating neon Ferris wheel
  {
    const w = new THREE.Group();
    w.position.set(-78, 22, -150);
    root.add(w);
    const rim = new THREE.Group();
    w.add(rim);
    const torusGeo = new THREE.TorusGeometry(26, 0.5, 8, 48);
    const rimMat = basic('#2fd0ff', { fog: false });
    for (const zz of [-1.6, 1.6]) {
      const m = new THREE.Mesh(torusGeo, rimMat);
      m.position.z = zz;
      rim.add(m);
    }
    const spokeGeo = new THREE.BoxGeometry(0.25, 26, 0.25);
    const spokeMat = basic('#b8eaff');
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 6.283;
      const sp = new THREE.Mesh(spokeGeo, spokeMat);
      sp.position.set(Math.sin(a) * 13, -Math.cos(a) * 13, 0);
      sp.rotation.z = -a + Math.PI;
      rim.add(sp);
    }
    const gon: THREE.Group[] = [];
    const gonColors = ['#ff3fb4', '#ffd23f', '#3fffc8', '#ff7a3f'];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 6.283;
      const g = new THREE.Group();
      g.position.set(Math.cos(a) * 26, Math.sin(a) * 26, 0);
      rim.add(g);
      box(g, 2.4, 2, 2.6, basic(gonColors[i % 4]!), 0, -1.4, 0, false);
      gon.push(g);
    }
    w.add(glowSprite(k, '180,235,255', 30));
    upd.push((t) => {
      rim.rotation.z = t * 0.09;
      gon.forEach((g) => (g.rotation.z = -rim.rotation.z));
    });
  }

  // Roof slab, wood deck, glass parapet & physics-exact court (top = 0.000)
  const conc = std('#ffffff', {
    map: tex(
      128,
      128,
      (g, w, h) => {
        g.fillStyle = '#3a3e48';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#272a32';
        g.lineWidth = 3;
        g.strokeRect(0, 0, w, h);
      },
      [(hx * 2) / 3, (hz * 2) / 3],
    ),
    roughness: 0.9,
  });
  box(root, hx * 2, 0.6, hz * 2, conc, 0, -0.32, 0, false);
  box(
    root,
    (cx + 6) * 2,
    0.04,
    L + 10,
    std('#ffffff', { map: plankTex(k, '#5b4030', [(cx + 6) / 2, (L + 10) / 4]), roughness: 0.55 }),
    0,
    -0.04,
    0,
    false,
  );
  const courtHandle = buildArenaCourt(k, root, {
    surface: '#6a2bd8',
    padelSurface: '#1f6fd1',
    border: '#2a1260',
    kitchen: '#3d1b99',
  });

  const glass = std('#9fd6ff', { transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.2, depthWrite: false });
  const steel = std('#aab2c4', { metalness: 0.7, roughness: 0.35 });
  for (const s of [-1, 1]) {
    box(root, hx * 2, 0.5, 0.3, '#4a4f5c', 0, 0.25, s * hz, false);
    box(root, 0.3, 0.5, hz * 2, '#4a4f5c', s * hx, 0.25, 0, false);
    box(root, hx * 2, 1.1, 0.04, glass, 0, 1.05, s * hz, false);
    box(root, 0.04, 1.1, hz * 2, glass, s * hx, 1.05, 0, false);
    box(root, hx * 2, 0.06, 0.08, steel, 0, 1.62, s * hz, false);
    box(root, 0.08, 0.06, hz * 2, steel, s * hx, 1.62, 0, false);
    for (let x = -hx; x <= hx; x += 4) box(root, 0.06, 1.1, 0.06, steel, x, 1.05, s * hz, false);
    for (let z = -hz; z <= hz; z += 4) box(root, 0.06, 1.1, 0.06, steel, s * hx, 1.05, z, false);
  }

  // Stands with neon cyan edge
  const seats: SeatInfo[] = [];
  for (const s of [-1, 1]) {
    makeStand(k, root, seats, rnd, {
      cx: s * cx,
      cz: 0,
      ry: s * (Math.PI / 2),
      width: L + 3,
      rows: 4,
      step: ['#2a2f3d', '#323849'],
      seat: '#7a2fd0',
      front: '#0e1018',
      banner: 'SKYLINE OPEN  •  NIGHT SERIES',
      bannerBg: '#ff3fb4',
      bannerFg: '#12072a',
      glow: '#18e0ff',
    });
  }

  // Floodlights & arena lighting
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * (cx + 5.5);
      const pz = sz * (L / 2 + 2.5);
      const h = 11;
      cyl(root, 0.12, 0.2, h, steel, px, h / 2, pz, 8, false);
      box(root, 2.4, 0.16, 0.16, steel, px - sx * 1.1, h, pz, false);
      box(root, 2.2, 0.34, 0.5, basic('#fffbe9'), px - sx * 2.2, h - 0.1, pz, false);
      const spot = new THREE.SpotLight('#fff1d8', 560, 70, 0.62, 0.55, 2);
      spot.position.set(px - sx * 2.2, h - 0.3, pz);
      spot.target.position.set(0, 0, 0);
      root.add(spot, spot.target);
      const gl = glowSprite(k, '255,246,225', 5);
      gl.position.set(px - sx * 2.2, h - 0.2, pz);
      root.add(gl);
    }
  }
  root.add(new THREE.HemisphereLight('#6a7cff', '#1a1020', 0.55));
  const key = new THREE.DirectionalLight('#fff0d8', 1.2);
  key.position.set(3, 18, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -16, right: 16, top: 20, bottom: -20, near: 1, far: 50 });
  key.shadow.bias = -0.0005;
  root.add(key);

  // DJ Stage & LED Wall
  {
    const zd = -(L / 2 + 6.4);
    const g = new THREE.Group();
    g.position.z = zd;
    root.add(g);
    box(g, 15, 0.5, 4.5, '#171a26', 0, 0.25, 0, false);
    const led = new THREE.Mesh(
      new THREE.PlaneGeometry(15, 5.4),
      basic('#fff', {
        map: tex(1024, 370, (c, w, h) => {
          const bg = c.createLinearGradient(0, 0, w, h);
          bg.addColorStop(0, '#12072a');
          bg.addColorStop(1, '#07142e');
          c.fillStyle = bg;
          c.fillRect(0, 0, w, h);
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.shadowColor = '#ff3fb4';
          c.shadowBlur = 36;
          c.fillStyle = '#ffd0ee';
          c.font = 'bold 150px sans-serif';
          c.fillText('SKYLINE', w / 2, 130);
          c.shadowColor = '#18e0ff';
          c.fillStyle = '#d6f8ff';
          c.font = 'bold 66px sans-serif';
          c.fillText('OPEN  •  NIGHT SERIES', w / 2, 262);
          c.shadowBlur = 0;
          c.strokeStyle = '#18e0ff';
          c.lineWidth = 4;
          c.strokeRect(14, 14, w - 28, h - 28);
          c.strokeStyle = '#ff3fb4';
          c.strokeRect(26, 26, w - 52, h - 52);
        }),
      }),
    );
    led.position.set(0, 3.2, -2.2);
    g.add(led);
    box(g, 3.2, 1, 1, '#0f1220', 0, 1, 0.4, false);
    box(g, 3, 0.05, 0.8, basic('#ff3fb4'), 0, 1.52, 0.4, false);
    for (const sx of [-1, 1]) {
      for (const dx of [5.8, 7]) {
        box(g, 1.1, 2.4, 1.1, '#0b0d14', sx * dx, 1.7, 0.2, false);
        for (const wy of [1.1, 2.1]) {
          add(g, new THREE.CircleGeometry(0.36, 20), basic('#333a4a'), sx * dx, wy, 0.76, false);
        }
      }
    }
    const dj = new THREE.Group();
    dj.position.set(0, 0.5, -0.6);
    g.add(dj);
    add(dj, new THREE.CapsuleGeometry(0.24, 0.7, 4, 10), '#f4f4f0', 0, 1.15, 0, false);
    add(dj, new THREE.SphereGeometry(0.2, 16, 12), '#8d5738', 0, 1.95, 0, false);
    const hp = add(dj, new THREE.TorusGeometry(0.2, 0.035, 8, 20), '#ff3fb4', 0, 1.98, 0, false);
    hp.rotation.x = Math.PI / 2;
    const armL = add(dj, new THREE.CapsuleGeometry(0.07, 0.55, 4, 8), '#f4f4f0', -0.35, 1.6, 0.15, false);
    const armR = add(dj, new THREE.CapsuleGeometry(0.07, 0.55, 4, 8), '#f4f4f0', 0.35, 1.6, 0.15, false);
    upd.push((t) => {
      armL.rotation.z = 0.9 + Math.sin(t * 4) * 0.4;
      armR.rotation.z = -0.9 - Math.sin(t * 4 + 1) * 0.4;
      dj.position.y = 0.5 + Math.abs(Math.sin(t * 4)) * 0.04;
    });
    const pl = new THREE.PointLight('#ff3fb4', 70, 26, 2);
    pl.position.set(0, 4, zd + 3);
    root.add(pl);
    upd.push((t) => {
      pl.intensity = 60 + Math.sin(t * 3) * 14;
    });
  }

  // Glowing rooftop pool & loungers
  {
    const px = -(cx + 12);
    const g = new THREE.Group();
    g.position.set(px, 0, 0);
    root.add(g);
    const rimM = std('#c7ccd6', { roughness: 0.6 });
    box(g, 8.6, 0.3, 0.8, rimM, 0, 0.15, -7.6, false);
    box(g, 8.6, 0.3, 0.8, rimM, 0, 0.15, 7.6, false);
    box(g, 0.8, 0.3, 14.4, rimM, -3.9, 0.15, 0, false);
    box(g, 0.8, 0.3, 14.4, rimM, 3.9, 0.15, 0, false);
    const waterMat = std('#0a9fe8', {
      emissive: '#0aa5ff',
      emissiveIntensity: 0.85,
      roughness: 0.1,
      metalness: 0.1,
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(7, 14.4), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.12;
    g.add(water);
    upd.push((t) => {
      waterMat.emissiveIntensity = 0.75 + Math.sin(t * 1.7) * 0.1;
    });
    const pl = new THREE.PointLight('#18c8ff', 40, 20, 2);
    pl.position.set(0, 1.2, 0);
    g.add(pl);
    for (let i = 0; i < 4; i++) {
      const l = new THREE.Group();
      l.position.set(5.6, 0, -5.5 + i * 3.4);
      g.add(l);
      box(l, 0.8, 0.08, 1.9, '#e9edf2', 0, 0.28, 0, false);
      const bk = box(l, 0.8, 0.08, 0.8, '#e9edf2', 0, 0.75, -0.8, false);
      bk.rotation.x = -0.9;
      for (const lx of [-0.3, 0.3]) {
        for (const lz of [-0.8, 0.8]) {
          box(l, 0.05, 0.28, 0.05, '#777', lx, 0.14, lz, false);
        }
      }
    }
  }

  // Rooftop planters, trees & string lights
  for (const [x, z] of [
    [-hx + 1.2, -hz + 1.2],
    [hx - 1.2, -hz + 1.2],
    [-hx + 1.2, hz - 1.2],
    [hx - 1.2, hz - 1.2],
    [hx - 1.2, 0],
    [-hx + 1.2, hz * 0.5],
    [0, hz - 1.2],
    [hx * 0.5, -hz + 1.2],
  ] as const) {
    box(root, 2, 0.6, 2, '#2b2f3a', x, 0.3, z, false);
    for (let i = 0; i < 4; i++) {
      const bushColors = ['#1f6b43', '#2a8a52', '#195c3a'];
      add(
        root,
        new THREE.SphereGeometry(0.45 + rnd() * 0.25, 10, 8),
        std(bushColors[i % 3]!, { roughness: 1 }),
        x + (rnd() - 0.5) * 1.2,
        0.95 + rnd() * 0.3,
        z + (rnd() - 0.5) * 1.2,
        false,
      );
    }
  }
  for (const [x, z] of [
    [hx - 3, -hz + 3],
    [-hx + 3, -hz + 3],
    [hx - 3, hz - 3],
    [-hx + 3, hz - 3],
  ] as const) {
    cyl(root, 0.1, 0.15, 2.6, '#4a3322', x, 1.3, z, 8, false);
    for (let i = 0; i < 3; i++) {
      add(root, new THREE.SphereGeometry(1.1 - i * 0.2, 12, 10), std('#226b45', { roughness: 1 }), x + (i - 1) * 0.4, 3 + i * 0.6, z + (i % 2) * 0.4, false);
    }
  }
  {
    const n = 70;
    const bm = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), basic('#ffd9a0'), n);
    const mm = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283;
      mm.setPosition(-(cx + 12) + Math.cos(a) * 6.5, 3 + Math.sin(a * 6) * 0.25, Math.sin(a) * 10.5);
      bm.setMatrixAt(i, mm);
    }
    bm.instanceMatrix.needsUpdate = true;
    root.add(bm);
  }
  const magenta = new THREE.PointLight('#ff3fb4', 50, 24, 2);
  magenta.position.set(cx + 8, 3, 0);
  root.add(magenta);

  const crowdObj = makeCrowd(k, root, seats, rnd);

  return {
    group: root,
    roof,
    spectators: crowdObj.N,
    label: 'Rooftop night',
    sky: { bg: '#2a1a3d', fog: ['#3a2050', 130, 520] },
    setRuleset: courtHandle.setRuleset,
    updateCrowd: crowdObj.crowd,
    update: (t) => upd.forEach((f) => f(t)),
  };
}
