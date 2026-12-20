const test=require('node:test'),assert=require('node:assert/strict');
const M=require('../public/memory-core.js');
const stats=require('node:vm').runInNewContext(require('node:fs').readFileSync('public/growth.js','utf8')+'\ngrowthStats',{PracticeMemory:M});
const now=new Date(2026,0,1,12).getTime(),day=86400000;
test('daily progress excludes demo, goals and chat, compares like notes only',()=>{
 const rows=[{kind:'pitch',target:64,error:20,time:now,source:'sample'},{kind:'goal',text:'practice',time:now}];
 assert.equal(stats(M.history({getItem:()=>JSON.stringify(rows)}),now).eligible,false);
 const s=stats([{kind:'pitch',target:60,error:25,time:now},{kind:'pitch',target:61,error:99,time:now-1},{kind:'pitch',target:60,error:56,time:now-day}],now);
 assert.equal(s.series.length,2);
 assert.equal(s.series[0].error,56);
 assert.ok(s.tasks[0][2]&&s.eligible&&s.badges[0][2]);
});
test('unique check-ins span calendar years and reset after a missed day',()=>{
 const rows=[0,0,1,2,4,5,6,7].map(n=>({kind:'checkin',time:now-day*n}));
 const s=stats(rows,now);
 assert.equal(s.streak,3);
 assert.equal(s.days,7);
 assert.ok(s.checked&&s.badges[3][2]);
 assert.equal(s.eligible,false);
 assert.equal(stats(rows,now+day*2).streak,0);
});
test('session time is counted once and does not include old sessions in today',()=>{
 const rows=[0,1].map(n=>({kind:'session',id:String(n),startedAt:now-day*n-90000,time:now-day*n,activeSeconds:90,activities:1,adjustments:0,trials:0,status:'finished'}));
 const s=stats(rows,now);
 assert.equal(s.week[6].seconds,90);
 assert.equal(s.seconds,180);
});

test('demo accounts support repeatable class updates without storage or network',async()=>{
 const vm=require('node:vm'),fs=require('node:fs');
 const element=()=>({append(){},replaceChildren(){}});
 let api,cloud,demo;
 const context={PracticeMemory:M,growthStats:stats,window:{},
   document:{getElementById:element,createElement:element},
   openGrowthCenter(client,c,d){api=client;cloud=c;demo=d;}};
 vm.runInNewContext(fs.readFileSync('public/demo.js','utf8'),context);
 const roster=async()=> (await api.rpc('guitaid_class')).data;
 const active=async()=> (await roster()).filter(r=>stats(r.records).eligible).length;
 assert.equal((await roster()).length,5);
 assert.equal(await active(),3);
 demo.select('D01');
 demo.practice('pitch');
 assert.equal(await active(),4);
 assert.equal(stats(M.history(cloud.store)).week[6].seconds,180);
 demo.select('D02');
 assert.equal(stats(M.history(cloud.store)).week[6].seconds,960);
 assert.ok((await roster()).every(s=>s.records.every(r=>r.kind!=='reflection')));
});
