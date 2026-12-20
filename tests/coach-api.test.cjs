'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createServer}=require('../server.cjs');
const origin='https://howy123456.github.io';
async function withServer(options,run){
 const server=createServer(options);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{await run('http://127.0.0.1:'+server.address().port);}
 finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
const env={OPENAI_API_KEY:'test-secret-not-real',GUITAID_COACH_CODE:'test-code',GUITAID_COACH_DAILY_LIMIT:'2'};
const post=(url,body,code='test-code',source=origin)=>fetch(url+'/api/coach',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+code,Origin:source},body:JSON.stringify(body)});
test('Not configured: no AI setting and no upstream request',async()=>{
 await withServer({env:{},fetchImpl:()=>assert.fail('No upstream request')},async url=>{
  const config=await (await fetch(url+'/app-config.js')).text();assert.match(config,/coachEnabled: false/);
  assert.deepEqual(await (await fetch(url+'/api/coach/status')).json(),{enabled:false,requiresCode:true});
  assert.equal((await post(url,{message:'你好'})).status,503);
 });
});
test('Protected model endpoint, input checks, prompt and usage cap',async()=>{
 let calls=0;
 await withServer({env,fetchImpl:async(url,opts)=>{
  calls++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(opts.headers.Authorization,'Bearer '+env.OPENAI_API_KEY);
  const body=JSON.parse(opts.body);assert.equal(body.store,false);assert.equal(body.max_output_tokens,500);
  assert.equal(body.input[0].role,'developer');assert.match(body.input[0].content,/不能修改資料/);
  assert.equal(JSON.parse(body.input[1].content).message,'如何換和弦？');assert.equal(JSON.parse(body.input[1].content).learningSummary.length,600);
  assert(!opts.body.includes(env.GUITAID_COACH_CODE));assert(!opts.body.includes(env.OPENAI_API_KEY));
  return {ok:true,json:async()=>({output:[{role:'assistant',type:'message',content:[{type:'output_text',text:'先慢慢練，四拍換一次。'}]}]})};
 }},async url=>{
  const config=await (await fetch(url+'/app-config.js')).text();assert.match(config,/coachEnabled: true/);assert(!config.includes(env.OPENAI_API_KEY));assert(!config.includes(env.GUITAID_COACH_CODE));
  assert.equal((await post(url,{message:'你好'},'wrong')).status,401);
  assert.equal((await post(url,{message:'你好'},'test-code','https://untrusted.example')).status,403);
  assert.equal((await post(url,{message:''})).status,400);
  assert.equal((await post(url,{message:'x'.repeat(801)})).status,400);
  assert.equal((await post(url,{message:'x'.repeat(9000)})).status,413);
  const payload={message:'如何換和弦？',context:'x'.repeat(700)};
  const ok=await post(url,payload);assert.equal(ok.status,200);assert.equal(ok.headers.get('access-control-allow-origin'),origin);
  assert.deepEqual(await ok.json(),{reply:'先慢慢練，四拍換一次。'});
  assert.equal((await post(url,payload)).status,200);assert.equal((await post(url,payload)).status,429);assert.equal(calls,2);
 });
});
test('Upstream exception is a recoverable error without revealing secrets',async()=>{
 await withServer({env,fetchImpl:async()=>{throw Error(env.OPENAI_API_KEY);}},async url=>{
  const res=await post(url,{message:'如何練習？'});assert.equal(res.status,502);assert(!(await res.text()).includes(env.OPENAI_API_KEY));
 });
});
