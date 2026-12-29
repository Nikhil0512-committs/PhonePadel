import { loadModel } from './loadModel.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { courtGrain } from './finish.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GAME_CONFIG } from '../shared/config.js';
import type { CourtRuleset, CourtTheme } from '../shared/types.js';
import {
  buildPadelGlassCage,
  createArenaKit,
  skyDome,
  type ArenaHandle,
} from './arenaKit.js';

export type GlbArenaId = Extract<CourtTheme, 'coastline' | 'skyline' | 'baseline'>;

export const GLB_ARENA_URLS: Record<GlbArenaId, string> = {
  coastline: '/maps/coastline_club.glb',
  skyline: '/maps/skyline_social.glb',
  baseline: '/maps/baseline_arena.glb',
};

const SKY_STOPS: Record<GlbArenaId, [number, string][]> = {
  coastline: [
    [0, '#2c79a8'],
    [0.35, '#72c2df'],
    [0.5, '#d6eef5'],
    [0.501, '#4d99b1'],
    [1, '#266278'],
  ],
  skyline: [
    [0, '#0a0f22'],
    [0.26, '#1f2b52'],
    [0.45, '#5a4d82'],
    [0.5, '#e89d79'],
    [0.501, '#1b2236'],
    [1, '#0e1320'],
  ],
  baseline: [
    [0, '#0a0e16'],
    [0.5, '#182230'],
    [1, '#0b0f17'],
  ],
};

export function isGlbArenaTheme(theme: CourtTheme): theme is GlbArenaId {
  return theme === 'coastline' || theme === 'skyline' || theme === 'baseline';
}

// Each spectator is exported as a group of solid-colour parts. Keep the animated
// parent and bake the colours into one draw per person, outside the shadow pass.
function batchSpectator(person: THREE.Object3D, material: THREE.MeshStandardMaterial): void {
  const group = person.children[0];
  if (!group || group.children.length < 2) return;
  const parts: THREE.BufferGeometry[] = [];
  for (const mesh of group.children) {
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial)
        || mesh.material.map || mesh.material.transparent || mesh.children.length) return;
    mesh.updateMatrix();
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrix);
    const colors = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) mesh.material.color.toArray(colors, i);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(geo);
  }
  const merged = mergeGeometries(parts);
  if (!merged) return;
  group.clear();
  group.add(new THREE.Mesh(merged, material));
}

function installScoreboard(model: THREE.Group): ArenaHandle['setScoreboard'] {
  const face = model.getObjectByProperty('name', 'Environment_Scoreboard_face')
    ?? model.getObjectByProperty('name', 'Environment_Scoreboard_face001');
  if (!(face instanceof THREE.Mesh)) return;
  face.geometry.computeBoundingBox();
  const box: THREE.Box3 = face.geometry.boundingBox;
  const size = box.getSize(new THREE.Vector3());
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 288;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(size.x, size.y),
    new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
  box.getCenter(panel.position);
  // The fixed digits are separate geometry extending 9.5 mm beyond the face.
  panel.position.z = box.max.z + 0.016;
  face.add(panel);
  let last = '';
  return (p1, score1, p2, score2) => {
    const key = [p1, score1, p2, score2].join('|');
    if (last === key) return;
    last = key;
    ctx.fillStyle = '#061621';
    ctx.fillRect(0, 0, 1024, 288);
    ctx.textAlign = 'center';
    for (const [name, score, x, color] of [
      [p1, score1, 256, '#55efbd'], [p2, score2, 768, '#ffb360'],
    ] as const) {
      ctx.fillStyle = color;
      ctx.font = 'bold 62px sans-serif';
      ctx.fillText(name.toUpperCase(), x, 68, 464);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 206px sans-serif';
      ctx.fillText(String(score), x, 254, 460);
    }
    texture.needsUpdate = true;
  };
}

/**
 * Lazy-loads the new Blender-authored GLB arenas (Coastline Club, Skyline Social, Baseline Arena),
 * adds matched lighting/sky/fog, wires spectator cheer animation, and overlays the physics-matched
 * Padel Glass Cage toggle cleanly.
 */
export async function loadGlbArena(id: GlbArenaId, loader: GLTFLoader): Promise<ArenaHandle> {
  const gltf = await loadModel(loader, GLB_ARENA_URLS[id]);
  const root = new THREE.Group();
  const roof = new THREE.Group();
  root.add(roof);

  const k = createArenaKit();
  root.add(skyDome(k, SKY_STOPS[id],id==='skyline'));

  const cfg = GAME_CONFIG.themes[id];
  root.add(new THREE.HemisphereLight(cfg.hemiSky, cfg.hemiGround, cfg.hemiIntensity));
  const sun = new THREE.DirectionalLight(cfg.sunColor, cfg.sunIntensity);
  sun.position.set(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -12,
    right: 12,
    top: 12,
    bottom: -12,
    near: 1,
    far: 60,
  });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  root.add(sun);

  const fill = new THREE.DirectionalLight(cfg.fillColor, cfg.fillIntensity);
  fill.position.set(-7, 5, -13);
  root.add(fill);

  // Align the GLB playing surface (~0.015 m in Blender export) cleanly to y = 0.000 m.
  const model = gltf.scene;
  model.position.y = -0.015;
  const crowd: Array<{ obj: THREE.Object3D; baseY: number; phase: number }> = [];
  model.updateMatrixWorld(true);
  model.traverse((obj) => {
    if(obj instanceof THREE.Mesh && /^Environment_(court|kitchen)_/.test(obj.name) &&
       obj.material instanceof THREE.MeshStandardMaterial && !obj.material.map) {
      // Project from court coordinates, also for exports without UVs.
      const positions=obj.geometry.getAttribute('position');
      const uv=new Float32Array(positions.count*2);
      const point=new THREE.Vector3();
      for(let i=0;i<positions.count;i++){
        point.fromBufferAttribute(positions,i).applyMatrix4(obj.matrixWorld);
        uv[2*i]=point.x/6;
        uv[2*i+1]=point.z/12;
      }
      obj.geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
      obj.material=obj.material.clone();
      obj.material.map=courtGrain();
    }
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
    if (obj.userData?.asset_role === 'spectator') {
      crowd.push({ obj, baseY: obj.position.y, phase: crowd.length * 1.93 });
    }
  });
  const crowdMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.8, side: THREE.DoubleSide,
  });
  for (const { obj } of crowd) batchSpectator(obj, crowdMaterial);
  const setScoreboard = installScoreboard(model);
  root.add(model);

  const mixer = new THREE.AnimationMixer(model);
  for (const clip of gltf.animations) {
    mixer.clipAction(clip).play();
  }

  const padelCage = buildPadelGlassCage(k);
  root.add(padelCage);

  let lastTimeSec = 0;
  let cheering=false;

  return {
    group: root,
    setScoreboard,
    roof,
    spectators: crowd.length,
    label: cfg.label,
    sky: { bg: cfg.sky, fog: [cfg.fog, cfg.fogNear, cfg.fogFar] },
    hasBuiltInNet: true,
    // Keep Guest P2 camera cleanly in front of the arena scoreboard (at z = -9.1) on all 3 GLB arenas!
    camP2: {
      pos: { x: 0, y: 4.95, z: -8.3 },
      look: { x: 0, y: 0.72, z: 1.4 },
    },
    setRuleset(ruleset: CourtRuleset, isWallMode: boolean) {
      padelCage.visible = !isWallMode && ruleset === 'padel_walls';
    },
    updateCrowd(timeSec: number, cheerAmount: number) {
      if(!cheering && cheerAmount===0) return;
      cheering=cheerAmount>0;
      const env = Math.min(1, cheerAmount);
      for (const c of crowd) {
        const amp = c.obj.userData?.pose === 'sit' ? 0.028 : 0.13;
        c.obj.position.y = c.baseY + env * amp * Math.abs(Math.sin(timeSec * 8 + c.phase));
      }
    },
    update(timeSec: number) {
      const dt = lastTimeSec > 0 ? Math.min(0.05, Math.max(0, timeSec - lastTimeSec)) : 0;
      lastTimeSec = timeSec;
      if (dt > 0) mixer.update(dt);
    },
  };
}
