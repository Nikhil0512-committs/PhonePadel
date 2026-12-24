import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const worker = readFileSync('dist/sw.js','utf8');
for (const dir of ['assets','media']) {
  for (const file of readdirSync('dist/'+dir)) {
    if (/\.(br|gz)$/.test(file)) continue;
    const path = '/'+dir+'/'+file;
    assert(worker.includes('"'+path+'"'),path);
    const data = readFileSync('dist'+path);
    if (/\.(js|css|glb)$/.test(file)) {
      assert(brotliDecompressSync(readFileSync('dist'+path+'.br')).equals(data),path);
      assert(gunzipSync(readFileSync('dist'+path+'.gz')).equals(data),path);
    }
    if (dir !== 'media') continue;
    const model = file.endsWith('.glb');
    const remote = path + (model ? '.bin' : '');
    const hosted = readFileSync('static-site'+remote);
    assert((model ? gunzipSync(hosted) : hosted).equals(data),path);
    if (model) {
      const gltf = await loader.parseAsync(Uint8Array.from(data).buffer,'');
      assert(gltf.scene.getObjectByProperty('isMesh',true),path);
    }
    if (process.argv.includes('--published')) {
      const response = await fetch('https://nikhil0512-committs.github.io/PhonePadel'+remote);
      assert.equal(response.status,200,remote);
      assert.equal(response.headers.get('access-control-allow-origin'),'*',remote);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert((model ? gunzipSync(bytes) : bytes).equals(data),remote);
    }
  }
}
console.log('Verified compressed bundles, images and playable models.');
