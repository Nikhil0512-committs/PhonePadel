import {readFileSync,writeFileSync,mkdirSync,readdirSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import meshopt from 'meshoptimizer';

const {MeshoptEncoder:encoder, MeshoptDecoder:decoder}=meshopt;
await Promise.all([encoder.ready,decoder.ready]);
const ext='EXT_meshopt_compression';
const digest=data=>createHash('sha256').update(data).digest('hex');
const uint=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;};
const padding=(size,value=0)=>Buffer.alloc((4-size%4)%4,value);

// Pack the exported single-buffer GLBs without reordering vertices, quantizing
// attributes, changing indices, or rebuilding animation and rig metadata.
function pack(input) {
  const length=input.readUInt32LE(12);
  const doc=JSON.parse(input.subarray(20,20+length));
  const bin=input.subarray(28+length);
  assert.equal(doc.buffers.length,1);
  assert(!doc.buffers[0].uri && !doc.extensionsUsed?.includes(ext));
  const streams=[], offsets=new Map();
  let size=0;
  const accessors=new Map(doc.accessors.map(a=>[a.bufferView,a]));
  assert.equal(accessors.size,doc.accessors.length);
  for(const [i,v] of doc.bufferViews.entries()){
    const a=accessors.get(i);
    const start=v.byteOffset??0;
    const data=bin.subarray(start,start+v.byteLength);
    assert(a && !a.byteOffset && (!v.byteStride || v.byteStride*a.count===data.length) && !v.buffer);
    const stride=data.length/a.count;
    const mode=v.target===34963?'INDICES':'ATTRIBUTES';
    const encoded=encoder.encodeGltfBuffer(data,a.count,stride,mode);
    const check=Buffer.alloc(data.length);
    decoder.decodeGltfBuffer(check,a.count,stride,encoded,mode);
    assert(check.equals(data),'Meshopt changed geometry in view '+i);
    // Shared geometry in the stadiums often repeats byte for byte.
    const hash=digest(encoded);
    if(!offsets.has(hash)){
      offsets.set(hash,size);
      const pad=padding(encoded.length);
      streams.push(encoded,pad);
      size+=encoded.length+pad.length;
    }
    v.buffer=1;
    v.extensions={...v.extensions,[ext]:{buffer:0,byteOffset:offsets.get(hash),byteLength:encoded.length,
      byteStride:stride,count:a.count,mode}};
  }
  doc.buffers=[{byteLength:size},{byteLength:doc.buffers[0].byteLength,extensions:{[ext]:{fallback:true}}}];
  doc.extensionsUsed=[...doc.extensionsUsed??[],ext];
  doc.extensionsRequired=[...doc.extensionsRequired??[],ext];
  const json=Buffer.from(JSON.stringify(doc));
  const pad=padding(json.length,32);
  const len=json.length+pad.length;
  return Buffer.concat([input.subarray(0,8),uint(28+len+size),uint(len),Buffer.from('JSON'),json,pad,
    uint(size),uint(0x004e4942),...streams]);
}

const manifest={};
for(const folder of ['.game-build/media','static-site/media']){
  rmSync(folder,{recursive:true,force:true});
  mkdirSync(folder,{recursive:true});
}
for(const dir of ['models','maps']){
  for(const file of readdirSync('public/'+dir).filter(f=>f.endsWith('.glb')).sort()){
    const url='/'+dir+'/'+file;
    const original=readFileSync('public'+url);
    const packed=pack(original);
    const hash=digest(packed);
    const path='/media/'+file.slice(0,-4)+'.'+hash.slice(0,16)+'.glb';
    const gzip=gzipSync(packed,{level:9});
    writeFileSync('.game-build'+path,packed);
    // A portable, compressed artifact for hosts without configurable headers.
    writeFileSync('static-site'+path+'.bin',gzip);
    manifest[url]={path,hash};
    console.log(file,original.length,'->',packed.length,'->',gzip.length,'bytes gzipped');
  }
}
writeFileSync('.game-build/models.json',JSON.stringify(manifest));
const images={};
for(const dir of ['courts','portraits']){
  for(const file of readdirSync('public/'+dir).filter(f=>/\.(jpg|webp)$/.test(f)).sort()){
    const url='/'+dir+'/'+file, data=readFileSync('public'+url);
    const path='/media/'+file.replace('.', '.'+digest(data).slice(0,16)+'.');
    writeFileSync('.game-build'+path,data);
    writeFileSync('static-site'+path,data);
    images[url]=path;
  }
}
writeFileSync('.game-build/images.json',JSON.stringify(images));
writeFileSync('static-site/.nojekyll','');
