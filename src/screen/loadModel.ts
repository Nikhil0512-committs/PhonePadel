import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mediaRoot } from '../media.js';

declare const __MODEL_FILES__: Record<string,{path:string; hash:string}>;
const models = typeof __MODEL_FILES__ === 'undefined' ? {} : __MODEL_FILES__;

async function fetchPacked(path:string, hash:string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(mediaRoot + path + '.bin', {
      credentials:'omit', referrerPolicy:'no-referrer', signal:controller.signal, redirect:'error',
    });
    if (!response.ok || !response.body) throw Error('Missing model');
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    const bytes = await new Response(stream).arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(digest, n => n.toString(16).padStart(2,'0')).join('') !== hash)
      throw Error('Invalid model digest');
    return bytes;
  } finally {
    clearTimeout(timeout);
  }
}

export async function loadModel(loader: GLTFLoader, source:string) {
  const model = models[source];
  if (!model || !MeshoptDecoder.supported) return loader.loadAsync(source);
  try {
    await MeshoptDecoder.ready;
    loader.setMeshoptDecoder(MeshoptDecoder);
    if (typeof DecompressionStream !== 'undefined' && globalThis.crypto?.subtle) {
      const data = await fetchPacked(model.path, model.hash).catch(() => null);
      if (data) return await loader.parseAsync(data, '');
    }
    return await loader.loadAsync(model.path);
  } catch {
    // Retain the uncompressed source for clients without working WASM.
    return loader.loadAsync(source);
  }
}
