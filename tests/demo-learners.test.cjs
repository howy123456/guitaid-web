const {test}=require('node:test'), assert=require('node:assert/strict');
const D=require('../public/demo-learners.js');
test('five distinct synthetic learners with event-based summaries and isolated storage',()=>{
 assert.equal(D.profiles.length,5);assert.equal(new Set(D.profiles.map(p=>p.id)).size,5);
 for(const p of D.profiles){const s=D.summary(p);assert.equal(s.days,new Set(p.events.map(e=>e.day)).size);assert.equal(s.pitch.length,p.events.filter(e=>e.type==='跟唱').length);assert.match(D.reply(p,'上次練了什麼？'),/示範/);assert(D.reply(p,'下次練什麼？').length>10);}
 assert.equal(D.summary(D.profiles[3]).delta,62);
 assert.equal(D.summary(D.profiles[4]).delta,-6);
 assert.equal(D.summary(D.profiles[0]).delta,null);
 assert.match(D.reply(D.profiles[4],'我有進步嗎？'),/增加 6/);
});
