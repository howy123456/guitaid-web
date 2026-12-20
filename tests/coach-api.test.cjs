'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createServer}=require('../server.cjs');
const origin='https://howy123456.github.io';
async function withServer(options,run){
 const server=createServer({...options,fetchImpl:async(url,opts)=>{
   if(url==='https://fivttgxrvetdzwhxiakp.supabase.co/auth/v1/user'){
     assert.ok(opts.headers.apikey);
     const token=opts.headers.Authorization;
     if(token==='Bearer wrong'||token==='Bearer test-code')return {ok:false,status:401};
     return {ok:true,json:async()=>({id:'student',user_metadata:{guitaid_ai_v1:token==='Bearer mock-session'}})};
   }
   assert(!JSON.stringify(opts).includes('mock-session'));
   return options.fetchImpl(url,opts);
 }});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{await run('http://127.0.0.1:'+server.address().port);}
 finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
const env={GEMINI_API_KEY:'test-secret-not-real',GUITAID_COACH_CODE:'test-code',GUITAID_COACH_DAILY_LIMIT:'2'};
const post=(url,body,code='mock-session',source=origin)=>fetch(url+'/api/coach',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+code,Origin:source},body:JSON.stringify(body)});
test('Not configured: no AI setting and no upstream request',async()=>{
 await withServer({env:{},fetchImpl:()=>assert.fail('No upstream request')},async url=>{
  const config=await (await fetch(url+'/app-config.js')).text();assert.match(config,/coachEnabled: false/);
  assert.deepEqual(await (await fetch(url+'/api/coach/status')).json(),{enabled:false,requiresCode:false,requiresLogin:true});
  assert.equal((await post(url,{message:'你好'})).status,503);
 });
});
test('Protected model endpoint, input checks, prompt and usage cap',async()=>{
 let calls=0;
 await withServer({env,fetchImpl:async(url,opts)=>{
  calls++;assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');assert.equal(opts.headers['x-goog-api-key'],env.GEMINI_API_KEY);
  const body=JSON.parse(opts.body);assert.equal(body.generationConfig.maxOutputTokens,1024);
  assert.equal(body.contents[0].role,'user');assert.match(body.system_instruction.parts[0].text,/不能修改資料/);
  assert.equal(JSON.parse(body.contents[0].parts[0].text).message,'如何換和弦？');assert.equal(JSON.parse(body.contents[0].parts[0].text).learningSummary.length,600);
  assert(!opts.body.includes(env.GUITAID_COACH_CODE));assert(!opts.body.includes(env.GEMINI_API_KEY));
  return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'先慢慢練，四拍換一次。'}]}}]})};
 }},async url=>{
  const config=await (await fetch(url+'/app-config.js')).text();assert.match(config,/coachEnabled: true/);assert(!config.includes(env.GEMINI_API_KEY));assert(!config.includes(env.GUITAID_COACH_CODE));
  assert.equal((await post(url,{message:'你好'},'wrong')).status,401);
  assert.equal((await post(url,{message:'你好'},'test-code')).status,401);
  assert.equal((await post(url,{message:'你好'},'revoked')).status,403);
  assert.equal(calls,0);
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
 await withServer({env,fetchImpl:async()=>{throw Error(env.GEMINI_API_KEY);}},async url=>{
  const res=await post(url,{message:'如何練習？'});assert.equal(res.status,502);assert(!(await res.text()).includes(env.GEMINI_API_KEY));
 });
});
test('Minute and concurrent limits still gate authenticated requests',async()=>{
 let release,ready,calls=0,time=120000;
 const blocked=new Promise(resolve=>{release=resolve;});
 const both=new Promise(resolve=>{ready=resolve;});
 await withServer({env:{...env,GUITAID_COACH_DAILY_LIMIT:'20'},now:()=>time,fetchImpl:async()=>{
   if(++calls===2)ready();
   await blocked;
   return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'好'}]}}]})};
 }},async url=>{
   const ask=()=>post(url,{message:'練習'});
   const pending=[ask(),ask()];
   await both;
   try{assert.equal((await ask()).status,429);}finally{release();}
   await Promise.all(pending);
   for(let i=2;i<8;i++)assert.equal((await ask()).status,200);
   assert.equal((await ask()).status,429);
   time+=60000;
   assert.equal((await ask()).status,200);
   assert.equal(calls,9);
 });
});

test('Provider errors distinguish quota and configuration without leaking details',async()=>{
 for(const [status,reason] of [[429,'quota'],[403,'permission'],[404,'model'],[400,'request'],[503,'busy']]){
  await withServer({env,fetchImpl:async()=>({ok:false,status,json:async()=>({error:{message:env.GEMINI_API_KEY}})})},async url=>{
   const res=await post(url,{message:'練習'});
   assert.equal(res.status,status===429?429:502);
   const body=await res.json();
   assert.equal(body.reason,reason);
   assert(!JSON.stringify(body).includes(env.GEMINI_API_KEY));
  });
 }
});
