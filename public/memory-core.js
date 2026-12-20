(function(root){
'use strict';
// Structured practice evidence. Existing v1 journal rows remain readable.
const HISTORY='guitaid.practice-history.v1', CHAT='guitaid.chat-memory.v1', DRAFT='guitaid.song-draft.v1';
const finite=Number.isFinite;
const midi=n=>Number.isInteger(n)&&n>=0&&n<=127;
function read(storage,key){
  const raw=storage.getItem(key);
  if(raw===null)return [];
  const rows=JSON.parse(raw);
  if(!Array.isArray(rows))throw Error('Invalid stored history');
  return rows;
}
const key=n=>Number.isInteger(n)&&n>=0&&n<12;
const mode=m=>['major','minor'].includes(m);
const range=p=>p?.confirmed===true&&midi(p.low)&&midi(p.high)&&p.high>=p.low&&p.source!=='sample';
const songInfo=p=>p&&typeof p.chords==='string'&&p.chords.length<=20000&&key(p.tonic)&&mode(p.mode)&&midi(p.low)&&midi(p.high)&&p.high>=p.low;
const choice=p=>p&&key(p.tonic)&&mode(p.mode)&&Number.isInteger(p.shift)&&Math.abs(p.shift)<=12&&midi(p.low)&&midi(p.high)&&p.high>=p.low;
const score=p=>p&&key(p.shapeTonic)&&key(p.tonic)&&mode(p.mode)&&Number.isInteger(p.capo)&&p.capo>=0&&p.capo<=12;
function validVersion(v){return !!(v&&typeof v.title==='string'&&v.title.trim()&&v.title.length<=100&&songInfo(v.song)&&choice(v.selected)&&(range(v.profile)||(v.profile===null&&v.scoreConfirmed&&v.scoreRangeKnown!==true&&v.selected.preliminary===true))&&(!v.scoreConfirmed||(score(v.scoreConfirmed)&&typeof v.scoreText==='string'&&v.scoreText.length<=25000)));}
function validDraft(v){return !!(v&&typeof v.title==='string'&&v.title.trim()&&v.title.length<=100&&(!v.scoreConfirmed||(score(v.scoreConfirmed)&&typeof v.scoreText==='string'&&v.scoreText.length<=25000&&songInfo(v.song)))&&(!v.selected||choice(v.selected)));}
function draft(storage){try{const v=JSON.parse(storage.getItem(DRAFT)||'null');return validDraft(v)?v:null;}catch{return null;}}
function saveDraft(storage,value){if(!validDraft(value))return false;try{storage.setItem(DRAFT,JSON.stringify(value));return true;}catch{return false;}}
function clearDraft(storage){try{storage.removeItem(DRAFT);return true;}catch{return false;}}
function valid(row){
  if(!row||!finite(row.time)||row.time<0||row.source==='sample')return false;
  switch(row.kind){
    case 'session':return typeof row.id==='string'&&row.id.length<120&&finite(row.startedAt)&&row.startedAt<=row.time&&Number.isInteger(row.activeSeconds)&&row.activeSeconds>=0&&Number.isInteger(row.activities)&&row.activities>0&&Number.isInteger(row.trials)&&row.trials>=0&&Number.isInteger(row.adjustments)&&row.adjustments>=0&&['active','finished'].includes(row.status);
    case 'pitch':return midi(row.target)&&finite(row.error)&&row.error>=0;
    case 'range':return midi(row.low)&&midi(row.high)&&row.high>=row.low;
    case 'song':return typeof row.title==='string'&&row.song&&typeof row.song.chords==='string'&&row.selected&&Number.isInteger(row.selected.tonic)&&row.selected.tonic>=0&&row.selected.tonic<12&&((row.profile?.confirmed&&midi(row.profile.low)&&midi(row.profile.high)&&row.profile.source!=='sample')||(row.profile===null&&validVersion(row)));
    case 'trial':return typeof row.title==='string'&&['high','low','comfortable'].includes(row.feeling)&&Number.isInteger(row.tonic)&&['major','minor'].includes(row.mode);
    case 'chord':return ['F','Bm'].includes(row.chord)&&['clear','difficulty'].includes(row.outcome);
    case 'lesson':return Number.isInteger(row.questions)&&row.questions>0;
    case 'checkin':return true;
    case 'goal':case 'reflection':return typeof row.text==='string'&&row.text.trim().length>0;
    default:return false;
  }
}
function history(storage){try{return read(storage,HISTORY).filter(valid).sort((a,b)=>b.time-a.time);}catch{return [];}}
function append(storage,row,now=Date.now()){
  const item={...row,time:now};
  if(!valid(item))return false;
  try{storage.setItem(HISTORY,JSON.stringify([item,...read(storage,HISTORY)]));return true;}catch{return false;}
}
function upsertSession(storage,row,now=Date.now()){
  const item={...row,kind:'session',time:now};
  if(!valid(item))return false;
  try{storage.setItem(HISTORY,JSON.stringify([item,...read(storage,HISTORY).filter(r=>r.kind!=='session'||r.id!==item.id)]));return true;}catch{return false;}
}
function sessionStats(rows,now=Date.now()){
  const sessions=rows.filter(r=>r.kind==='session'&&valid(r));
  const summarize=list=>({sessions:list.length,seconds:list.reduce((n,r)=>n+r.activeSeconds,0),adjustments:list.reduce((n,r)=>n+r.adjustments,0),trials:list.reduce((n,r)=>n+r.trials,0)});
  return {all:summarize(sessions),today:summarize(sessions.filter(r=>dayKey(r.time)===dayKey(now)))};
}
function messages(storage){try{return read(storage,CHAT).filter(m=>m&&typeof m.text==='string'&&['user','assistant'].includes(m.role)&&finite(m.time)).slice(-240);}catch{return [];}}
function appendMessage(storage,role,text,now=Date.now()){
  if(!['user','assistant'].includes(role)||typeof text!=='string'||!text.trim())return false;
  try{
    storage.setItem(CHAT,JSON.stringify([...read(storage,CHAT),{role,text:text.slice(0,1200),time:now}].slice(-240)));return true;
  }catch{return false;}
}
function dayKey(time){const d=new Date(time);return [d.getFullYear(),d.getMonth()+1,d.getDate()].join('-');}
function pitchSeries(rows,target){
  return rows.filter(row=>row.kind==='pitch'&&row.target===target&&valid(row)).reverse().sort((a,b)=>a.time-b.time);
}
function comparison(rows,target){
  const list=pitchSeries(rows,target);
  if(!list.length)return null;
  const latest=list.at(-1),previous=list.at(-2)||null;
  return {latest,previous,delta:previous?Math.round(previous.error)-Math.round(latest.error):null,count:list.length,first:list[0]};
}
function activities(rows){return rows.filter(r=>valid(r)&&['pitch','range','trial','chord','lesson'].includes(r.kind));}
function week(rows,now=Date.now()){
  const counts=new Map();for(const r of activities(rows)){const k=dayKey(r.time);counts.set(k,(counts.get(k)||0)+1);}
  const end=new Date(now);end.setHours(12,0,0,0);
  return Array.from({length:7},(_,i)=>{const date=new Date(end);date.setDate(date.getDate()-6+i);return {date:date.getTime(),count:counts.get(dayKey(date))||0};});
}
function stats(rows){
  const good=rows.filter(valid), activeRows=activities(good);
  return {days:new Set(activeRows.map(r=>dayKey(r.time))).size,activities:activeRows.length,
    pitch:good.filter(r=>r.kind==='pitch').length,comfortable:good.filter(r=>r.kind==='trial'&&r.feeling==='comfortable').length,
    songs:new Set(good.filter(r=>r.kind==='song').map(r=>r.title)).size};
}
// Group only recorded song titles. No skill scores are inferred from counts or self-reports.
function songLibrary(rows,currentDraft=null){
  const byTitle=new Map();
  function get(title){
    const key=typeof title==='string'?title.trim():'';
    if(!key)return null;
    if(!byTitle.has(key))byTitle.set(key,{title:key,rows:[],draft:null});
    return byTitle.get(key);
  }
  if(validDraft(currentDraft)){const g=get(currentDraft.title);if(g)g.draft=currentDraft;}
  for(const row of rows.filter(valid).sort((a,b)=>b.time-a.time)){
    if(!['song','trial'].includes(row.kind))continue;
    const group=get(row.title);if(group)group.rows.push(row);
  }
  return [...byTitle.values()].map(g=>{
    const trials=g.rows.filter(r=>r.kind==='trial'), saved=g.rows.find(r=>r.kind==='song')||null;
    const version=g.rows.find(r=>r.kind==='song'||(r.kind==='trial'&&validVersion(r.version)))||null;
    return {...g,trials,saved,version,latest:trials[0]||null,previous:trials[1]||null,comfortable:trials.filter(r=>r.feeling==='comfortable').length};
  }).sort((a,b)=>Number(!!b.draft)-Number(!!a.draft)||(b.rows[0]?.time||0)-(a.rows[0]?.time||0));
}
function activeChordGoal(rows){
  const goal=rows.filter(valid).sort((a,b)=>b.time-a.time).find(r=>r.kind==='goal');
  if(!goal)return null;
  const chord=/\bBm\b/i.test(goal.text)?'Bm':/\bF\b/i.test(goal.text)?'F':null;
  if(!chord)return null;
  const recent=rows.filter(valid).sort((a,b)=>b.time-a.time).find(r=>r.kind==='chord'&&r.chord===chord&&r.time>=goal.time);
  if(recent?.outcome==='clear')return null; // a self-report, not verified mastery
  return {chord,goal};
}
const api={HISTORY,CHAT,DRAFT,draft,saveDraft,clearDraft,validVersion,history,append,upsertSession,sessionStats,messages,appendMessage,dayKey,pitchSeries,comparison,stats,week,songLibrary,activeChordGoal};
root.PracticeMemory=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
