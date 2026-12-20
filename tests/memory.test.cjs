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
 for(let i=0;i<245;i++)assert(M.appendMessage(s,i%2?'assistant':'user',String(i),i));
 assert.equal(M.messages(s).length,240);assert.equal(M.messages(s)[0].text,'5');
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

test('song drafts are separate from completed activities and reject invalid content',()=>{
 const s=storage(); assert(M.saveDraft(s,{title:'我的歌'}));
 assert.equal(M.draft(s).title,'我的歌');assert.equal(M.stats(M.history(s)).activities,0);
 assert(!M.saveDraft(s,{title:'',scoreConfirmed:{}}));
 assert.equal(M.draft(s).title,'我的歌');
 const v={title:'我的歌',song:{chords:'G Em C D',tonic:7,mode:'major',low:60,high:67},selected:{tonic:5,mode:'major',shift:-2,low:58,high:65},profile:{confirmed:true,source:'manual',low:50,high:65}};
 assert(M.validVersion(v));assert(!M.validVersion({...v,profile:{...v.profile,source:'sample'}}));
 assert(M.append(s,{kind:'trial',title:v.title,tonic:5,mode:'major',feeling:'high',version:v},10));
 assert.equal(M.history(s)[0].version.title,v.title);
 assert.equal(M.stats(M.history(s)).activities,1);assert(M.clearDraft(s));assert.equal(M.draft(s),null);
});

test('seven local calendar days count completed activities only, including zero days',()=>{
 const s=storage(), now=new Date(2026,11,20,23,59).getTime();
 const date=d=>new Date(2026,11,d,9).getTime();
 M.append(s,{kind:'pitch',target:60,error:20},date(14));
 M.append(s,{kind:'range',low:50,high:65},date(20));
 M.append(s,{kind:'pitch',target:60,error:10},date(20));
 M.append(s,{kind:'goal',text:'Learn F'},date(19));
 M.append(s,{kind:'reflection',text:'More practice'},date(19));
 M.append(s,{kind:'pitch',target:60,error:20},date(13));
 assert.deepEqual(M.week(M.history(s),now).map(d=>d.count),[1,0,0,0,0,0,2]);
 assert.equal(new Date(M.week([],now)[6].date).getDate(),20);
});

test('song library groups actual trials and saved versions without counting drafts as trials',()=>{
 const s=storage();
 const v={title:'我的歌',song:{chords:'G Em C D',tonic:7,mode:'major',low:60,high:67},selected:{tonic:5,mode:'major',shift:-2,low:58,high:65},profile:{confirmed:true,source:'manual',low:50,high:65}};
 assert(M.append(s,{kind:'trial',title:v.title,tonic:5,mode:'major',feeling:'high',version:v},10));
 assert(M.append(s,{kind:'trial',title:v.title,tonic:4,mode:'major',feeling:'comfortable',version:v},20));
 assert(M.append(s,{kind:'song',...v},25));
 assert(M.append(s,{kind:'trial',title:'另一首',tonic:0,mode:'major',feeling:'low'},30));
 assert(!M.append(s,{kind:'trial',title:'示範歌',tonic:0,mode:'major',feeling:'comfortable',source:'sample'},40));
 const library=M.songLibrary(M.history(s),{title:'新草稿'});
 assert.equal(library[0].title,'新草稿');assert.equal(library[0].trials.length,0);assert.equal(library.length,3);
 const group=library.find(g=>g.title===v.title);assert.equal(group.trials.length,2);assert.equal(group.comfortable,1);assert.equal(group.previous.feeling,'high');assert.equal(group.latest.feeling,'comfortable');assert(group.saved);assert(group.version);
});
test('chord goal only remains active until a later matching clear self-report',()=>{
 const s=storage();
 M.append(s,{kind:'chord',chord:'F',outcome:'clear'},10);
 M.append(s,{kind:'goal',text:'練會 F 和弦'},20);
 assert.equal(M.activeChordGoal(M.history(s)).chord,'F');
 M.append(s,{kind:'chord',chord:'Bm',outcome:'clear'},30);
 assert.equal(M.activeChordGoal(M.history(s)).chord,'F');
 M.append(s,{kind:'chord',chord:'F',outcome:'clear'},40);
 assert.equal(M.activeChordGoal(M.history(s)),null);
 M.append(s,{kind:'chord',chord:'F',outcome:'difficulty'},50);
 assert.equal(M.activeChordGoal(M.history(s)).chord,'F');
});

test('explicit voice skip persists a preliminary score-based version without inventing a profile',()=>{
 const s=storage();
 const v={title:'試唱',song:{chords:'G Em C D',tonic:7,mode:'major',low:60,high:67},selected:{tonic:6,mode:'major',shift:-1,low:59,high:66,preliminary:true},profile:null,scoreText:'G Em C D',scoreConfirmed:{shapeTonic:7,tonic:7,mode:'major',capo:0},scoreRangeKnown:false};
 assert(M.validVersion(v));assert(!M.validVersion({...v,scoreRangeKnown:true}));assert(!M.validVersion({...v,selected:{...v.selected,preliminary:false}}));assert(!M.validVersion({...v,scoreConfirmed:null}));assert(M.append(s,{kind:'song',...v},30));assert.equal(M.history(s)[0].profile,null);
});


test('session summaries upsert without double-counting, reject demo and zero-activity sessions',()=>{
 const s=storage(),start=new Date(2026,11,21,9).getTime();
 const session={id:'test-session',startedAt:start,activeSeconds:10,activities:1,trials:1,adjustments:0,status:'active',title:'Test'};
 assert(!M.upsertSession(s,{...session,activities:0},start+10000));
 assert(!M.upsertSession(s,{...session,source:'sample'},start+10000));
 assert(M.upsertSession(s,session,start+10000));
 assert(M.upsertSession(s,{...session,activeSeconds:47,activities:2,trials:2,adjustments:1,status:'finished'},start+47000));
 const rows=M.history(s);assert.equal(rows.length,1);
 assert.deepEqual(M.sessionStats(rows,start+48000).today,{sessions:1,seconds:47,adjustments:1,trials:2});
 assert.equal(M.stats(rows).activities,0);
});
