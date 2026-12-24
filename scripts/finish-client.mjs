import { createHash } from 'node:crypto';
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
const markup=readFileSync('scripts/warmup.html','utf8');
const script=readFileSync('scripts/warmup.js','utf8').replace(/\r\n/g,'\n');
const hash=createHash('sha256').update(script).digest('base64');
const warm=markup+'<script>'+script+'</script>';
for(const path of ['dist/index.html','dist/controller/index.html']){
  writeFileSync(path,readFileSync(path,'utf8').replace('<div id="app"></div>',match=>match+warm));
}
writeFileSync('dist/warmup.sha256',hash);
const fallback='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PhonePadel</title><body>'+warm+'</body></html>';
writeFileSync('dist/sw.js','const files='+JSON.stringify([...paths,...remote].sort())+';\n'+
  'const warmPage='+JSON.stringify(fallback)+', warmHash='+JSON.stringify(hash)+';\n'+
  readFileSync('scripts/service-worker.js','utf8'));
