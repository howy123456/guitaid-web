const {test}=require('node:test');
const assert=require('node:assert/strict');
const M=require('../public/memory-core.js');
function storage(){const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};}
test('reads legacy journal and never mixes targets or simulated results',()=>{
 const s=storage();
 const song={kind:'song',time:10,title:'Legacy',song:{chords:'C Am F G',mode:'major'},selected:{tonic:0},profile:{confirmed:true,low:50,high:65}};
 s.setItem(M.HISTORY,JSON.stringify([song,{kind:'pitch',time:9,target:60,error:90}]));
 assert(M.append(s,{kind:'pitch',target:60,error:30},20));
 assert(M.append(s,{kind:'pitch',target:62,error:5},21));
 assert(!M.append(s,{kind:'pitch',target:60,error:0,source:'sample'},22));
 assert(M.append(s,{kind:'range',low:50,high:65,source:'manual'},23));
 const rows=M.history(s), c=M.comparison(rows,60);
 assert.equal(c.count,2);assert.equal(c.delta,60);
 assert.equal(M.comparison(rows,62).delta,null);
 assert.deepEqual(M.history(s).find(r=>r.kind==='song'),song);
 assert.equal(M.stats(rows).activities,4);assert.equal(M.stats(rows).songs,1);
 assert(M.append(s,{kind:'pitch',target:60,error:45},20));
 assert.equal(M.comparison(M.history(s),60).delta,-15);
});
test('retains explicit goals, reflections and bounded dialogue across new reads',()=>{
 const s=storage();
 assert(M.append(s,{kind:'goal',text:'Learn F'},100));
 assert(M.append(s,{kind:'reflection',text:'F not clear'},101));
 for(let i=0;i<65;i++)assert(M.appendMessage(s,i%2?'assistant':'user',String(i),i));
 assert.equal(M.messages(s).length,60);assert.equal(M.messages(s)[0].text,'5');
 assert.equal(M.history(s)[0].text,'F not clear');
 s.removeItem(M.HISTORY);s.removeItem(M.CHAT);
 assert.deepEqual(M.history(s),[]);assert.deepEqual(M.messages(s),[]);
});
test('handles unavailable storage without replacing corrupt old records',()=>{
 const s=storage();s.setItem(M.HISTORY,'broken');
 assert.deepEqual(M.history(s),[]);
 assert(!M.append(s,{kind:'pitch',target:60,error:20},5));assert.equal(s.getItem(M.HISTORY),'broken');
 assert(!M.append(null,{kind:'pitch',target:60,error:20}));assert(!M.appendMessage(null,'user','hello'));
 assert.deepEqual(M.history(null),[]);assert.deepEqual(M.messages(null),[]);
});
