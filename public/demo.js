'use strict';
(function(){
  const M=PracticeMemory;
  const examples=[
    ['🎸','阿哲','剛開始','唱穩副歌第一個音','夏日車站',50,65,[6,8,0,9,10,7,0],[82,71,66,58,49],
      '唱到副歌就急著追拍，拆開來練比較穩。','第一個音經常唱偏，怎麼辦？','先聽完 A3 再輕哼，唱穩後才加上刷弦。'],
    ['🎤','小晴','會基本和弦','找到適合自己的調','晚風來信',55,72,[10,14,12,9,15,13,16],[78,62,51,42,34,26,16],
      '降兩個半音後，最後一句不用硬撐了。','要怎麼確認這個調適合我？','用相同速度試唱兩次，記下高音和低音是否都舒服。'],
    ['🎧','宇翔','會基本和弦','從 C 順暢換到 F','慢慢走',47,64,[8,0,12,0,9,0,11],[63,57,60,41],
      '換成小 F，手指終於能一起落下。','換 F 時右手會停。','先每四拍只刷第一拍，剩下三拍慢慢換和弦。'],
    ['🎹','安安','能自彈自唱','唱完一整段主歌','海邊日記',57,74,[15,20,18,12,17,21,14],[43,38,33,28,20,22,14],
      '先念歌詞再彈，節奏比昨天穩。','怎麼練左右手配合？','先把速度放慢，只在每小節第一拍換和弦。'],
    ['🎵','小禾','剛開始','每週練習三天','晨光',52,67,[5,0,0,6,0,0,0],[87,73],
      '每天從一小句開始，比一次唱完整首容易。','只有五分鐘能練嗎？','先哼一分鐘，再慢唱三分鐘，最後記下最順的一句。']
  ];
  function create([avatar,name,level,goal,title,low,high,minutes,errors,reflection,question,answer],index){
    const rows=[];
    let turn=0;
    minutes.forEach((n,i)=>{
      if(!n)return;
      const date=new Date();
      date.setDate(date.getDate()+i-6);
      const time=date.getTime();
      const row=(kind,fields={})=>rows.push({kind,time,...fields});
      row('session',{id:'lesson-'+i,title,activeSeconds:n*60,startedAt:time-n*60000,activities:3,trials:1,adjustments:turn?1:0,status:'finished'});
      row('pitch',{target:57,error:errors[turn]});
      if(!turn||turn===errors.length-1)row('range',{low,high:turn?high:high-2});
      row('trial',{title,tonic:turn>1?5:7,mode:'major',feeling:turn>1?'comfortable':'high'});
      if(index===2)row('chord',{chord:'F',outcome:turn>=3?'clear':'difficulty'});
      if(turn===errors.length-1)row('reflection',{text:reflection});
      row('checkin');
      turn++;
    });
    const values=new Map([
      ['guitaid.student',JSON.stringify({avatar,name,level,goal,minutes:index===3?'20':'10'})],
      [M.HISTORY,JSON.stringify(rows.reverse())]
    ]);
    const store={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
    const last=rows[0].time;
    M.appendMessage(store,'user',question,last-3000);
    M.appendMessage(store,'assistant',answer,last);
    return {id:'D0'+(index+1),store,title,low,high};
  }
  const students=examples.map(create);
  let current=students[0];
  const profile=s=>JSON.parse(s.store.getItem('guitaid.student'));
  const store={getItem:k=>current.store.getItem(k),setItem:(k,v)=>current.store.setItem(k,v)};
  const select=id=>{current=students.find(s=>s.id===id);};
  function render(){
    const cards=document.getElementById('cards');
    cards.replaceChildren();
    let active=0,total=0;
    function append(parent,tag,text,style=''){
      const el=document.createElement(tag);
      el.className=style;el.textContent=text;parent.append(el);return el;
    }
    for(const s of students){
      const p=profile(s),stats=growthStats(M.history(s.store));
      if(stats.eligible)active++;
      total+=stats.seconds;
      const card=append(cards,'button','');
      const head=append(card,'div','','cardHead');
      append(head,'strong',p.avatar+' '+p.name);
      append(head,'small',stats.eligible?'今日已練習':'今日尚未練習',stats.eligible?'':'rest');
      append(card,'p',p.goal);
      append(card,'small',p.level+' · '+Math.floor(stats.seconds/60)+' 分鐘 · 打卡 '+stats.days+' 天','meta');
      append(card,'b',s.id+'　進入個人中心 →');
      card.onclick=()=>{select(s.id);document.getElementById('dailyOpen').click();};
    }
    document.getElementById('total').textContent=students.length+' 位學生　·　今天 '+active+' 人練習　·　累計 '+Math.floor(total/60)+' 分鐘';
  }
  function practice(step){
    const time=Date.now(),rows=M.history(store);
    const entry={
      pitch:{kind:'pitch',target:57,error:Math.max(8,rows.find(r=>r.kind==='pitch').error-9)},
      voice:{kind:'range',low:current.low,high:current.high},
      chords:{kind:'chord',chord:'F',outcome:'clear'}
    }[step];
    M.append(store,entry,time);
    M.upsertSession(store,{kind:'session',id:'practice-'+time,title:current.title,startedAt:time-180000,activeSeconds:180,activities:1,trials:0,adjustments:0,status:'finished'},time);
    render();
  }
  // In-memory data only. No account, network client or persistent store.
  const client={async rpc(name){
    if(name==='guitaid_is_teacher')return {data:true};
    if(name!=='guitaid_class')return {error:true};
    return {data:students.map(s=>{
      const p=profile(s);
      return {student_id:s.id,nickname:p.name,level_name:p.level,goal:p.goal,
        records:M.history(s.store).filter(r=>['pitch','range','session','trial','chord'].includes(r.kind))};
    })};
  }};
  window.growthCoach={snapshot:()=>M.history(store)};
  openGrowthCenter(client,{store,async flush(){render();return true;}},{practice,select});
  document.getElementById('resetDemo').onclick=()=>location.reload();
  render();
})();
