const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('../server.cjs');
test('Shareable web serves browser features without exposing source or implying YouTube is ready',async()=>{
  const server=createServer(); await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  try {
    const health=await (await fetch(base+'/health')).json();assert.equal(health.ok,true);assert.equal(health.analysisConfigured,false);
    const page=await (await fetch(base+'/')).text();assert(page.includes('分享給朋友'));assert(page.includes('aboutDialog'));assert(!page.includes('line-bridge'));
    const config=await (await fetch(base+'/app-config.js')).text();assert(config.includes('youtubeEnabled: false'));
    assert.equal((await fetch(base+'/.env')).status,404);
    assert.equal((await fetch(base+'/server.cjs')).status,404);
    assert.equal((await fetch(base+'/analyze',{method:'POST'})).status,503);
    const pdf=await fetch(base+'/vendor/pdf/pdf.mjs');assert.equal(pdf.status,200);assert(pdf.headers.get('content-type').startsWith('application/javascript'));await pdf.text();
    const wasm=await fetch(base+'/vendor/ocr/core/tesseract-core-simd-lstm.wasm');assert.equal(wasm.status,200);assert.equal(wasm.headers.get('content-type'),'application/wasm');await wasm.arrayBuffer();
  } finally {await new Promise(r=>server.close(r));}
});
