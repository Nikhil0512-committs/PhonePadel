import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

cpSync('.game-build/media','dist/media',{recursive:true});
const paths=[];
for (const dir of ['assets','media']) {
  for (const file of readdirSync('dist/'+dir)) {
    const path='/'+dir+'/'+file;
    paths.push(path);
    if (!/\.(js|css|glb)$/.test(file)) continue;
    const data=readFileSync('dist'+path);
    writeFileSync('dist'+path+'.gz',gzipSync(data,{level:9}));
    writeFileSync('dist'+path+'.br',brotliCompressSync(data,{
      params:{[constants.BROTLI_PARAM_QUALITY]:5}
    }));
  }
}
const remote = readdirSync('static-site/media').map(name =>
  'https://nikhil0512-committs.github.io/PhonePadel/media/'+name);
writeFileSync('dist/sw.js','const files='+JSON.stringify([...paths,...remote].sort())+';\n'+
  readFileSync('scripts/service-worker.js','utf8'));
