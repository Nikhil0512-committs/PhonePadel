import {createArenaKit,makeCrowd} from '../src/screen/arenaKit';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadGlbArena, GLB_ARENA_URLS } from '../src/screen/glbArenas';

afterEach(() => vi.unstubAllGlobals());

it.each(['baseline', 'skyline', 'coastline'] as const)('updates the live board and batches the crowd on %s', async theme => {
  const bytes = readFileSync('public' + GLB_ARENA_URLS[theme]);
  const loader = new GLTFLoader();
  const model = await loader.parseAsync(Uint8Array.from(bytes).buffer, '');
  vi.spyOn(loader, 'loadAsync').mockResolvedValue(model);
  const fillText = vi.fn();
  vi.stubGlobal('document', { createElement: () => ({
    width: 0, height: 0,
    getContext() { return this.height === 288 ? { fillRect: vi.fn(), fillText } : null; },
  }) });
  const arena = await loadGlbArena(theme, loader);
  arena.setScoreboard?.('Jake', 10, 'Maya', 8);
  arena.setScoreboard?.('Jake', 10, 'Maya', 8);
  arena.setScoreboard?.('Jake', 11, 'Maya', 8);
  expect(fillText.mock.calls.map(call => call[0])).toEqual([
    'JAKE', '10', 'MAYA', '8', 'JAKE', '11', 'MAYA', '8',
  ]);
  expect(arena.spectators).toBeGreaterThan(0);
  model.scene.traverse(person => {
    if (person.userData.asset_role !== 'spectator') return;
    expect(person.children[0]?.children).toHaveLength(1);
    expect(person.children[0]?.children[0]?.castShadow).toBe(false);
  });
});
 
import { batchAvatarParts } from '../src/screen/avatarGeometry';
import * as THREE from 'three';

it.each(['jake','maya','ryan','marcus'])('batches %s without losing detail or joints', async id=>{
  const bytes=readFileSync('public/models/'+id+'.glb');
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'');
  const count=()=>{
    let meshes=0, indices=0;
    scene.traverse(m=>{if(m instanceof THREE.Mesh){meshes++;indices+=m.geometry.index?.count ?? m.geometry.getAttribute("position").count;}});
    return {meshes,indices};
  };
  const before=count();
  const original=new THREE.Box3().setFromObject(scene,true);
  batchAvatarParts(scene);
  const after=count();
  expect(after.indices).toEqual(before.indices);
  expect(after.meshes).toBeLessThan(16);
  for(const joint of ['armR','armL','legR','legL','head','paddle']) expect(scene.getObjectByName(joint)).toBeDefined();
  const bounds=new THREE.Box3().setFromObject(scene,true);
  expect(original.min.distanceTo(bounds.min)+original.max.distanceTo(bounds.max)).toBeLessThan(1e-4);
});

import { buildDestination } from '../src/screen/destinationArenas';

it.each(['sakura','fjord','orbit','tokyo','royal','volcano'] as const)('refreshes the scoreboard on %s only when the score changes', theme=>{
  const fillText = vi.fn();
  vi.stubGlobal('document', { createElement: () => ({
    width: 0, height: 0,
    getContext() { return this.height === 312 ? { fillRect: vi.fn(), fillText } : null; },
  }) });
  const arena=buildDestination(theme);
  arena.setScoreboard?.('Jake',3,'Maya',1);
  arena.setScoreboard?.('Jake',3,'Maya',1);
  arena.setScoreboard?.('Jake',4,'Maya',1);
  expect(fillText.mock.calls.map(c=>c[0]).filter(s=>s.includes('–'))).toEqual(['3   –   1','4   –   1']);
  expect(arena.spectators).toBeGreaterThan(0);
});

it.each(['nia','axel','zane','aria','rex'])('loads the articulated %s rig with a paddle and portrait',async id=>{
  const bytes=readFileSync('public/models/'+id+'.glb');
  const {scene}=await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer,'');
  expect(scene.getObjectByName(id)?.userData.asset_role).toBe('player');
  for(const joint of ['PaddleSocket','Spine','Elbow_R','Knee_L'])
    expect(scene.getObjectByName(id+'_'+joint)).toBeTruthy();
  expect(readFileSync('public/portraits/'+id+'.webp').length).toBeGreaterThan(1000);
});

it('returns the crowd to its idle pose and leaves seated bodies unchanged between cheers',()=>{
  const group=new THREE.Group();
  const {crowd}=makeCrowd(createArenaKit(),group,
    [{p:new THREE.Vector3(),ry:0,fan:1,ph:0}],()=>.5);
  const torso=group.children[0] as THREE.InstancedMesh;
  const matrix=()=>Array.from(torso.instanceMatrix.array);
  const idle=matrix();
  crowd(1,1);
  expect(matrix()).not.toEqual(idle);
  crowd(2,0);
  expect(matrix()).toEqual(idle);
  const version=torso.instanceMatrix.version;
  crowd(3,0);
  expect(torso.instanceMatrix.version).toBe(version);
});
