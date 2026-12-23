import * as THREE from 'three';
import { GAME_CONFIG } from '../shared/config.js';
import {
  buildArenaCourt,
  createArenaKit,
  makeCrowd,
  makeStand,
  rndGen,
  type ArenaHandle,
  type SeatInfo,
} from './arenaKit.js';

/**
 * Indoor "SMASH CUP • INDOOR OPEN" arena using shared arenaKit & exact GAME_CONFIG physics dimensions.
 */
export function buildIndoorArena(): ArenaHandle {
  const k = createArenaKit();
  const { std, basic, box } = k;
  const rnd = rndGen(7);
  const root = new THREE.Group();
  const roof = new THREE.Group();
  root.add(roof);

  const W = GAME_CONFIG.court.width;
  const L = GAME_CONFIG.court.length;
  const apronW = W + 3.4;
  const apronL = L + 4.4;

  // Hall floor & enclosing shell
  box(root, 38, 0.1, 48, '#1b2230', 0, -0.07, 0, false);
  const shell = new THREE.Mesh(
    new THREE.BoxGeometry(38, 13.5, 48),
    std('#232c40', { side: THREE.BackSide }),
  );
  shell.position.y = 6.65;
  root.add(shell);

  // Physics-exact court + toggleable Padel glass cage (floor top = y = 0.000)
  const courtHandle = buildArenaCourt(k, root, {
    surface: '#2f8f6b',
    padelSurface: '#1f6fd1',
    border: '#14375f',
    kitchen: '#c9762f',
  });

  // Classic low perimeter boards (hidden in Padel Glass Walls mode)
  const classicBoards = new THREE.Group();
  for (const s of [-1, 1]) {
    box(classicBoards, 0.12, 0.82, apronL + 1.2, '#101726', s * (apronW / 2 + 0.5), 0.41, 0, false);
    box(classicBoards, apronW + 1.2, 0.82, 0.12, '#101726', 0, 0.41, s * (apronL / 2 + 0.5), false);
  }
  root.add(classicBoards);

  // 4-sided tiered stadium stands & cheering crowd
  const seats: SeatInfo[] = [];
  const standOpts = {
    step: ['#2b3550', '#323d5c'] as [string, string],
    seat: '#c2374a',
    front: '#101726',
    banner: 'SMASH CUP  •  INDOOR OPEN',
    bannerBg: '#f2b21b',
    bannerFg: '#141a26',
  };
  makeStand(k, root, seats, rnd, { cx: 9.4, cz: 0, ry: Math.PI / 2, width: 26, rows: 6, ...standOpts });
  makeStand(k, root, seats, rnd, { cx: -9.4, cz: 0, ry: -Math.PI / 2, width: 26, rows: 6, ...standOpts });
  makeStand(k, root, seats, rnd, { cx: 0, cz: 14.8, ry: 0, width: 15, rows: 6, ...standOpts });
  makeStand(k, root, seats, rnd, { cx: 0, cz: -14.8, ry: Math.PI, width: 15, rows: 6, ...standOpts });

  // Roof trusses & overhead arena LED bars
  for (let z = -18; z <= 18; z += 6) {
    box(roof, 36, 0.18, 0.18, '#5b6478', 0, 11.4, z, false);
    box(roof, 36, 0.12, 0.12, '#5b6478', 0, 10.6, z, false);
    for (let x = -15; x <= 15; x += 2.5) {
      box(roof, 0.08, 0.8, 0.08, '#5b6478', x, 11, z, false);
    }
  }
  const ledMat = basic('#fffbe9');
  for (const x of [-6, 6]) {
    for (let z = -12; z <= 12; z += 6) {
      box(roof, 1.4, 0.2, 0.7, '#11151f', x, 10.4, z, false);
      box(roof, 1.2, 0.03, 0.55, ledMat, x, 10.28, z, false);
    }
  }

  // Dual dynamic live Jumbotron scoreboards
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 1024;
  boardCanvas.height = 384;
  const boardCtx = boardCanvas.getContext('2d');
  const boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  boardTex.anisotropy = 8;
  const boardMat = basic('#ffffff', { map: boardTex });
  for (const s of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 3.3), boardMat);
    b.position.set(0, 6.4, s * 23.6);
    b.rotation.y = s > 0 ? Math.PI : 0;
    root.add(b);
  }

  let lastBoardKey = '';
  const setScoreboard = (
    p1Name: string,
    p1Score: number,
    p2Name: string,
    p2Score: number,
    subtitle = 'SMASH CUP • INDOOR OPEN',
  ) => {
    const key = `${p1Name}|${p1Score}|${p2Name}|${p2Score}|${subtitle}`;
    if (key === lastBoardKey || !boardCtx) return;
    lastBoardKey = key;
    const g = boardCtx;
    g.fillStyle = '#07090f';
    g.fillRect(0, 0, 1024, 384);
    g.strokeStyle = '#f2b21b';
    g.lineWidth = 8;
    g.strokeRect(10, 10, 1004, 364);
    g.textAlign = 'center';
    g.fillStyle = '#f2b21b';
    g.font = 'bold 54px sans-serif';
    g.fillText(subtitle, 512, 82);

    g.textAlign = 'left';
    g.fillStyle = '#ffffff';
    g.font = 'bold 68px sans-serif';
    g.fillText(p1Name.toUpperCase(), 110, 206);
    g.fillText(p2Name.toUpperCase(), 110, 306);

    g.textAlign = 'right';
    g.fillStyle = '#38e29d';
    g.fillText(String(p1Score), 914, 206);
    g.fillStyle = '#ff9e4a';
    g.fillText(String(p2Score), 914, 306);
    boardTex.needsUpdate = true;
  };
  setScoreboard('JAKE', 0, 'MARCUS', 0);

  // Indoor arena lighting (owned by this arena's group so lights swap cleanly!)
  root.add(new THREE.HemisphereLight('#dfe8ff', '#2a2f3d', 1.15));
  const sun = new THREE.DirectionalLight('#fff3df', 1.7);
  sun.position.set(4, 14, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 16, bottom: -16, near: 1, far: 50 });
  sun.shadow.bias = -0.0005;
  root.add(sun);
  const fill = new THREE.DirectionalLight('#9fc0ff', 0.6);
  fill.position.set(-8, 8, -10);
  root.add(fill);

  const crowdObj = makeCrowd(k, root, seats, rnd);

  const setRuleset = (ruleset: 'classic' | 'padel_walls', isWallMode: boolean) => {
    courtHandle.setRuleset(ruleset, isWallMode);
    classicBoards.visible = isWallMode || ruleset !== 'padel_walls';
  };

  return {
    group: root,
    roof,
    spectators: crowdObj.N,
    label: 'Indoor open',
    sky: { bg: '#141a26', fog: ['#141a26', 52, 135] },
    setRuleset,
    updateCrowd: crowdObj.crowd,
    update: () => {},
    setScoreboard,
  };
}
