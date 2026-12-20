/* Synthetic demonstration fixtures only. Never import into PracticeMemory. */
(function(root){
'use strict';
const profiles=[
 {id:'D01',label:'轉調新手',goal:'能自己看懂轉調後的和弦',range:'A3 – D5',song:'原創練習曲 A',target:'A3',events:[
  {day:-6,type:'試唱',key:'C 大調',feeling:'高音吃力'},
  {day:-4,type:'試唱',key:'B 大調',feeling:'還是偏高'},
  {day:-1,type:'試唱',key:'A 大調',feeling:'唱得舒服'},
  {day:0,type:'收藏',key:'A 大調',feeling:'保留舒服版本'}]},
 {id:'D02',label:'高音吃力',goal:'找到副歌能自然唱出的 Key',range:'D3 – E4',song:'原創練習曲 B',target:'A3',events:[
  {day:-6,type:'跟唱',error:78},{day:-5,type:'試唱',key:'G 大調',feeling:'高音吃力'},
  {day:-3,type:'跟唱',error:49},{day:-3,type:'試唱',key:'F 大調',feeling:'仍略高'},
  {day:-1,type:'跟唱',error:27},{day:0,type:'試唱',key:'E 大調',feeling:'唱得舒服'}]},
 {id:'D03',label:'和弦卡關',goal:'F 和弦連續三次清楚發聲',range:'G3 – C5',song:'原創練習曲 C',target:'C4',events:[
  {day:-6,type:'和弦',feeling:'F 換和弦卡關'},{day:-4,type:'試唱',key:'C 大調',feeling:'唱得舒服'},
  {day:-2,type:'和弦',feeling:'小 F 已能清楚發聲一次'},{day:0,type:'和弦',feeling:'F 清楚發聲三次（自評）'}]},
 {id:'D04',label:'音準練習',goal:'同一個參考音能唱得更穩定',range:'B3 – G4',song:'原創練習曲 A',target:'E4',events:[
  {day:-6,type:'跟唱',error:96},{day:-5,type:'跟唱',error:73},{day:-3,type:'跟唱',error:82},{day:-2,type:'跟唱',error:51},{day:0,type:'跟唱',error:34}]},
 {id:'D05',label:'持續練習',goal:'每次只完成一個小目標',range:'F3 – D4',song:'原創練習曲 B',target:'G3',events:[
  {day:-6,type:'試唱',key:'D 大調',feeling:'低音唱不清楚'},{day:-4,type:'試唱',key:'E 大調',feeling:'唱得舒服'},
  {day:-2,type:'跟唱',error:46},{day:-1,type:'跟唱',error:52},{day:0,type:'試唱',key:'E 大調',feeling:'唱得舒服'}]}
];
function summary(p){
 const pitch=p.events.filter(e=>e.type==='跟唱'), trials=p.events.filter(e=>e.type==='試唱'), last=trials.at(-1), chord=p.events.filter(e=>e.type==='和弦').at(-1);
 return {days:new Set(p.events.map(e=>e.day)).size,count:p.events.length,pitch,trials,last,chord,delta:pitch.length>1?pitch[0].error-pitch.at(-1).error:null};
}
function reply(p,q){
 const s=summary(p);
 if(q==='上次練了什麼？'){
   const last=p.events.at(-1);
   return '我記得你的目標是「'+p.goal+'」。最近一次示範紀錄：'+last.type+' · '+(last.key?last.key+' · ':'')+(last.feeling||p.target+' 偏差 '+last.error+' 音分')+'。';
 }
 if(q==='我有進步嗎？'){
   if(s.pitch.length>1)return '同一個參考音 '+p.target+'，模擬偏差從 '+s.pitch[0].error+' 到 '+s.pitch.at(-1).error+' 音分'+(s.delta>0?'，減少 '+s.delta:s.delta<0?'，增加 '+(-s.delta):'，沒有變化')+'。這不是實測成效。';
   if(s.trials.length>1)return '示範試唱自評從「'+s.trials[0].feeling+'」到「'+s.last.feeling+'」，最近版本為 '+s.last.key+'。舒適度自評不等於客觀音準。';
   return '最近示範和弦紀錄：'+(s.chord?.feeling||'尚無資料')+'。先確認每條弦有清楚發聲。';
 }
 if(s.chord)return '下一次先以慢速練 F 和弦與前後和弦的連接，再記下自己的感受。';
 if(s.last)return '下次先用「'+p.song+'」的 '+s.last.key+'，試唱相同的一句。若感覺吃力，再調整半音比較。';
 return '下次先聽 '+p.target+'，輕鬆跟唱，再比較同一個參考音的偏差。';
}
const api={profiles,summary,reply};root.DemoLearners=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
if(!root.document)return;
const $=id=>document.getElementById(id), dialog=$('demoLearnersDialog'), picker=$('demoLearnerSelect');
let current=profiles[0];
function make(tag,txt,cls){const el=document.createElement(tag);if(txt!==undefined)el.textContent=txt;if(cls)el.className=cls;return el;}
function render(){
 const p=current,s=summary(p);$('demoLearnerTitle').textContent=p.id+' · '+p.label;
 $('demoLearnerGoal').textContent=p.goal;$('demoLearnerRange').textContent=p.range+'（模擬）';
 const metrics=$('demoLearnerMetrics');metrics.replaceChildren();for(const [k,v] of [['練習天數',s.days+' 天'],['跟唱紀錄',s.pitch.length+' 次'],['試唱紀錄',s.trials.length+' 次']]){const el=make('div');el.append(make('small',k),make('strong',v));metrics.append(el);}
 $('demoLearnerSong').textContent=p.song+(s.last?' · '+s.last.key+' · '+s.last.feeling:' · 尚無試唱');
 const chart=$('demoPitchChart');chart.replaceChildren();
 if(!s.pitch.length)chart.append(make('p','此情境沒有模擬音準資料；不推估分數。','tiny'));
 else{
  chart.append(make('p','同一參考音：'+p.target+' · '+(s.delta===null?'只有一次資料':s.delta>=0?'偏差減少 '+s.delta+' 音分':'偏差增加 '+(-s.delta)+' 音分')));
  const scale=Math.max(100,...s.pitch.map(e=>e.error));
  for(const [i,e] of s.pitch.entries()){const item=make('div',undefined,'pitch-history-row'),track=make('div',undefined,'pitch-history-track'),bar=make('span');bar.style.width=(e.error/scale*100)+'%';track.append(bar);item.append(make('small','第 '+(i+1)+' 次'),track,make('strong',e.error+' 音分'));chart.append(item);}
 }
 const list=$('demoLearnerHistory');list.replaceChildren();
 for(const e of [...p.events].reverse()){const item=make('article',undefined,'demo-record');item.append(make('small',(e.day===0?'今天':(-e.day)+' 天前')+' · 模擬 '+e.type),make('strong',[e.key,e.feeling,e.error!==undefined?p.target+' 偏差 '+e.error+' 音分':null].filter(Boolean).join(' · ')));list.append(item);}
 $('demoLearnerChat').textContent='嗨！現在正在查看 '+p.id+' 的虛擬學習記憶。你可以問我上次練習、進步或下一步。';
}
for(const p of profiles){const option=make('option',p.id+' · '+p.label);option.value=p.id;picker.append(option);}
picker.onchange=()=>{current=profiles.find(p=>p.id===picker.value)||profiles[0];render();};
function open(){document.querySelectorAll('.tools-menu').forEach(el=>el.open=false);if($('journalDialog').open)$('journalDialog').close();render();if(!dialog.open)dialog.showModal();}
$('demoLearnersOpen').onclick=open;$('demoLearnersMenu').onclick=open;$('demoLearnersJournal').onclick=open;
$('demoLearnersClose').onclick=()=>dialog.close();
document.querySelectorAll('[data-demo-question]').forEach(btn=>btn.onclick=()=>{$('demoLearnerChat').textContent=reply(current,btn.dataset.demoQuestion);});
})(typeof globalThis!=='undefined'?globalThis:this);
