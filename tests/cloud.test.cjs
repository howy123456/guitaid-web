const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const M = require('../public/memory-core.js');

function device(rows, id, local = new Map(), approve = false) {
  const states = [];
  const context = {PracticeMemory:M, structuredClone, setTimeout, clearTimeout,
    confirm:()=>approve, localStorage:{getItem:k=>local.get(k),removeItem:k=>local.delete(k)}};
  const cloud = vm.runInNewContext(fs.readFileSync('public/cloud.js','utf8')+'\nlearningCloud',context);
  const client = {from(table){
    assert.equal(table,'student_learning');
    const filters = {};
    let row;
    return {
      update(value){row=value;return this;},
      insert(value){assert.equal(value.user_id,id);row=value;return this;},
      eq(k,v){filters[k]=v;return this;},
      maybeSingle(){assert.equal(filters.user_id,id);return {data:structuredClone(rows.get(id))};},
      select(){
        if (!row) return this;
        if (!row.user_id) {
          assert.equal(filters.user_id,id);
          if (filters.updated_at !== rows.get(id).updated_at) return {data:[]};
        } else if (rows.has(id)) return {error:{code:'23505'}};
        const record = {...row,user_id:id};
        rows.set(id,record);
        return {data:[record]};
      }
    };
  }};
  return {...cloud(client,id,s=>states.push(s)), states};
}

test('restore across devices, isolate accounts, reject stale writes',async()=>{
  const rows = new Map(), a=device(rows,'a'), b=device(rows,'b');
  await a.load();
  M.appendMessage(a.store,'user','換和弦');
  assert.ok(await a.flush());
  const second=device(rows,'a');
  await second.load();
  await b.load();
  assert.equal(M.messages(second.store)[0].text,'換和弦');
  assert.equal(M.messages(b.store).length,0);
  second.store.removeItem(M.CHAT);
  assert.ok(await second.flush());
  M.appendMessage(a.store,'user','old');
  assert.equal(await a.flush(),false);
  assert.equal(a.states.at(-1),'conflict');
  assert.equal(rows.get('a').learning_data.chat,undefined);
});

test('legacy data moves only with consent and successful save',async()=>{
  const local = new Map([[M.CHAT,'[{"role":"user","time":1,"text":"舊紀錄"}]']]);
  const rows = new Map();
  for (const approve of [false,true]) {
    const d = device(rows,'a',local,approve);
    await d.load();
    await d.migrate('a@example.org');
    assert.equal(local.has(M.CHAT),!approve);
    assert.equal(rows.has('a'),approve);
  }
  assert.equal(rows.get('a').learning_data.chat[0].text,'舊紀錄');
});

test('first visit follows the account across devices without adding practice history',async()=>{
 const rows=new Map(),a=device(rows,'new');
 await a.load();
 a.store.setItem('guitaid.intro','true');
 assert.ok(await a.flush());
 const next=device(rows,'new'),other=device(rows,'other');
 await next.load();await other.load();
 assert.equal(next.store.getItem('guitaid.intro'),'true');
 assert.equal(other.store.getItem('guitaid.intro'),null);
 assert.equal(M.history(next.store).length,0);
});
