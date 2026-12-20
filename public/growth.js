'use strict';

function growthStats(rows, now=Date.now()) {
  const M=PracticeMemory, key=M.dayKey, today=key(now);
  const week=M.week(rows,now);
  const sessions=rows.filter(r=>r.kind==='session');
  for(const day of week) day.seconds=sessions.filter(r=>key(r.time)===key(day.date))
    .reduce((sum,r)=>sum+r.activeSeconds,0);
  const days=new Set(rows.filter(r=>r.kind==='checkin').map(r=>key(r.time)));
  const date=new Date(now);
  if(!days.has(today))date.setDate(date.getDate()-1);
  let streak=0;
  while(days.has(key(date))){streak++;date.setDate(date.getDate()-1);}
  const pitch=rows.find(r=>r.kind==='pitch');
  const series=pitch?M.pitchSeries(rows,pitch.target).slice(-8):[];
  const ranges=rows.filter(r=>r.kind==='range').slice(0,6).reverse();
  const current=rows.filter(r=>key(r.time)===today);
  const tasks=[
    ['練唱一個音', 'pitch', current.some(r=>r.kind==='pitch')],
    ['確認音域或試唱歌曲','voice',current.some(r=>['range','trial'].includes(r.kind))],
    ['練習 F 或 Bm 並記下感受','chords',current.some(r=>r.kind==='chord')]
  ];
  const stats=M.stats(rows);
  const badges=[
    ['第一步','完成 1 次練習',stats.activities>=1],
    ['穩定練唱','跟唱 5 次',stats.pitch>=5],
    ['找到調性','試唱感到舒服',stats.comfortable>0],
    ['持之以恆','累積打卡 7 天',days.size>=7]
  ];
  const seconds=M.sessionStats(rows,now).all.seconds;
  return {week,streak,checked:days.has(today),eligible:week[6].count>0,
    series,ranges,tasks,badges,seconds,stats,days:days.size};
}

function openGrowthCenter(client,cloud,demo=null,account=null){
  const M=PracticeMemory, coach=window.growthCoach, store=cloud.store;
  const byId=id=>document.getElementById(id);
  const modal=document.createElement('dialog');
  modal.id='growth';
  modal.setAttribute('aria-labelledby','growthTitle');
  modal.innerHTML='<header><h2 id="growthTitle"></h2><button aria-label="關閉">×</button></header><div class="growthBody"></div>';
  document.body.append(modal);
  modal.querySelector('button').onclick=()=>modal.close();
  const body=modal.lastElementChild;
  function add(parent,tag,text,style){
    const node=document.createElement(tag);
    if(style)node.className=style;
    node.textContent=text;
    parent.append(node);
    return node;
  }
  function button(parent,label,fn,style){
    const b=add(parent,'button',label,style);
    b.type='button';
    b.onclick=fn;
    return b;
  }
  function show(title){
    document.querySelectorAll('.tools-menu').forEach(d=>d.open=false);
    byId('growthTitle').textContent=(demo?'模擬 · ':'')+title;
    body.replaceChildren();
    if(!modal.open)modal.showModal();
    modal.scrollTop=0;
  }
  const note=CoachCore.note;
  const duration=n=>Math.floor(n/60)+' 分 '+n%60+' 秒';
  const dayLabel=t=>new Date(t).toLocaleDateString('zh-TW',{month:'numeric',day:'numeric'});
  function chart(parent,title,values){
    add(parent,'h4',title);
    if(!values.length)return add(parent,'small','完成練習後即可查看趨勢。');
    const graph=add(parent,'div','','bars');
    const max=Math.max(1,...values.map(v=>v[1]));
    for(const [label,value,display] of values){
      const column=add(graph,'div','');
      add(column,'small',display);
      add(column,'i','').style.height=(value/max*70)+'px';
      add(column,'small',label);
    }
  }
  function charts(parent,s){
    add(parent,'h3','練習足跡');
    add(parent,'p','累計 '+duration(s.seconds)+' · 練習 '+s.stats.days+' 天');
    chart(parent,'最近七天 · 練習秒數',s.week.map(d=>[dayLabel(d.date),d.seconds,d.seconds]));
    chart(parent,'同音跟唱'+(s.series.length?' '+note(s.series[0].target):'')+' · 偏差音分越低越準',
      s.series.map(r=>[dayLabel(r.time),r.error,Math.round(r.error)]));
    chart(parent,'舒服音域 · 跨度（半音）',s.ranges.map(r=>[dayLabel(r.time),r.high-r.low,r.high-r.low]));
    for(const r of s.ranges)add(parent,'small',dayLabel(r.time)+'　'+note(r.low)+' – '+note(r.high)+'　');
  }
  const avatars=['🎸','🎧','🎤','🎹','🎵'];
  const readProfile=()=>JSON.parse(store.getItem('guitaid.student')||'{}');
  function introduction(first=false){
    show('歡迎來到 GuitAId');
    const intro=add(body,'section','','intro');
    add(intro,'p','從你喜歡的一首歌開始，試出適合自己的調。');
    const steps=add(intro,'ol','');
    for(const [name,copy] of [
      ['認識自己的聲音','輕唱約 12 秒，確認舒服音域。也可以先略過。'],
      ['加入喜歡的歌曲','告訴助教歌名，再貼上和弦譜或上傳圖片、PDF。'],
      ['找到舒服的調性','聽一遍、彈一段、唱一句，再依感受調高或調低。']
    ]){
      const item=add(steps,'li','');
      add(item,'strong',name);add(item,'small',copy);
    }
    button(intro,'開始練習',()=>{modal.close();coach.start('voice');},'primary');
    button(intro,'我想自己探索',()=>modal.close());
    if(first){
      store.setItem('guitaid.intro','true');
      cloud.flush();
    }
  }
  function firstVisit(){
    if(demo||modal.open||store.getItem('guitaid.intro')||store.getItem('guitaid.student')||
       M.history(store).length||M.messages(store).length||M.draft(store)||coach.range())return;
    introduction(true);
  }
  function personal(){
    const profile=readProfile();
    show('個人中心');
    const info=add(body,'section','','profile-head');
    add(info,'span',profile.avatar||avatars[0]);
    const bio=add(info,'div','');
    add(bio,'strong',profile.name||'我的彈唱檔案');
    const range=demo?coach.snapshot().find(r=>r.kind==='range'):coach.range();
    add(bio,'small',range?'舒服音域　'+note(range.low)+' – '+note(range.high):'尚未確認舒服音域');
    if(!demo)button(info,range?'重新測量':'測量音域',()=>{modal.close();coach.start('voice');});
    const form=add(body,'form','','profile-fields');
    const fields={};
    for(const [key,label,options] of [['avatar','頭像',avatars],['name','暱稱'],['level','程度',['剛開始','會基本和弦','能自彈自唱','進階']],['goal','學習目標'],['minutes','每日分鐘',['5','10','15','20','30']]]){
      const field=add(add(form,'label',label),options?'select':'input','');
      if(options)for(const v of options)add(field,'option',v);
      else field.maxLength=key==='name'?24:90;
      field.value=profile[key]||(key==='minutes'?'10':options?.[0]||'');
      field.required=key==='name';
      fields[key]=field;
    }
    const save=add(form,'button','儲存個人資料','primary');
    const status=add(form,'small','');status.setAttribute('role','status');
    form.onsubmit=async e=>{
      e.preventDefault();
      const value=Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f.value.trim()]));
      if(!value.name){status.textContent='請輸入暱稱';return;}
      store.setItem('guitaid.student',JSON.stringify(value));
      save.disabled=true;
      status.textContent='同步中…';
      const ok=await cloud.flush();
      save.disabled=false;
      if(ok){
        status.textContent='已儲存個人資料';
        bio.firstChild.textContent=value.name;
        info.firstChild.textContent=value.avatar;
      }
      else status.textContent='尚未同步，請檢查連線或版本衝突。';
    };
    if(demo){button(body,'回每日任務',student);return;}
    const tools=add(body,'section','','profile-tools');
    add(tools,'h3','帳號與設定');
    add(tools,'p',account?.email||'');
    const openControl=id=>{modal.close();byId(id).click();};
    if(!byId('teacherModeOpen').hidden)button(tools,'AI 老師設定',()=>openControl('teacherModeOpen'));
    button(tools,'重看新手引導',()=>introduction());
    button(tools,'登出',()=>openControl('logout'));
  }
  function student(){
    const rows=coach.snapshot(),s=growthStats(rows);
    const profile=readProfile();
    show((profile.name?profile.name+' · ':'')+'每日任務');
    if(demo)button(body,'個人中心',personal);
    const goal=profile.goal||rows.find(r=>r.kind==='goal')?.text||'建立練習習慣';
    const minutes=Number(profile.minutes)||10;
    const panel=add(body,'section','','today');
    add(panel,'small','連續 '+s.streak+' 天　·　累積打卡 '+s.days+' 天');
    add(panel,'h3',goal);
    add(panel,'p','今天已練 '+duration(s.week[6].seconds)+' ／ 目標 '+minutes+' 分鐘');
    const progress=add(panel,'progress','');
    progress.max=minutes*60;progress.value=s.week[6].seconds;
    add(panel,'h4',demo?'點選任務，模擬完成 3 分鐘練習':'每日任務 · 任選一項即可打卡');
    for(const [label,step,done] of s.tasks){
      button(panel,(done?'✓  ':'○  ')+label+'　›',()=>{if(demo){demo.practice(step);student();return;}modal.close();coach.start(step);},'task');
    }
    const check=button(panel,s.checked?'✓ 今天已打卡':'完成練習，打卡',async()=>{
      const fresh=growthStats(M.history(store));
      if(!fresh.eligible||fresh.checked)return student();
      check.disabled=true;
      if(M.append(store,{kind:'checkin'}) && await cloud.flush()){
        if(check.isConnected&&modal.open)student();
      }else check.textContent='尚未同步，請稍後重試';
    },'primary');
    check.disabled=!s.eligible||s.checked;
    const latest=s.series.at(-1),task=s.tasks.find(t=>!t[2])||s.tasks[0];
    const focus=!s.ranges.length?'先測量舒服音域':latest?.error>35?'放慢速度，跟唱 '+note(latest.target):task[0];
    const fallback='今天用 '+minutes+' 分鐘練習「'+goal+'」。先用 1 分鐘輕聲暖身，再花 '+(minutes-2)+' 分鐘'+focus+'，最後 1 分鐘記下最順和最卡的地方。';
    add(body,'h3','今天怎麼練？');
    add(body,'p',fallback);
    if(demo){
      add(body,'h4','最近的練習反思');
      add(body,'p',rows.find(r=>r.kind==='reflection')?.text||'還沒有反思');
      add(body,'h4','助教對話範例');
      for(const m of M.messages(store))add(body,'p',(m.role==='user'?'我':'助教')+'：'+m.text);
      button(body,'切換到教師後台',classroom,'primary');
    }else{
    button(body,'請 AI 老師安排個人課表',async()=>{
      modal.close();
      const msg=await coach.plan('程度 '+(profile.level||'未設定')+'，今天預計 '+minutes+' 分鐘，已練 '+duration(s.week[6].seconds)+'，個人目標 '+goal.slice(0,90),fallback);
      if(msg)alert(msg);
    },'primary');
    add(body,'small','　未啟用 Gemini 時，由本機助教提供建議。');
    }
    charts(body,s);
    add(body,'h3','成就徽章');
    const badges=add(body,'div','','badges');
    for(const [name,rule,done] of s.badges){
      const card=add(badges,'div',(done?'★ ':'☆ ')+name,done?'earned':'');
      add(card,'small',rule);
    }
  }
  byId('dailyOpen').hidden=false;
  byId('dailyOpen').onclick=()=>student();
  byId('growthOpen').onclick=personal;

  async function classroom(){
    show('教師管理後台');
    const state=add(body,'p','正在讀取指派名單…');
    const {data,error}=await client.rpc('guitaid_class');
    if(!state.isConnected)return;
    if(error){state.textContent='無法載入名單。';button(body,'重試',classroom);return;}
    if(!demo){
      const link=add(body,'a','開啟展示班級（模擬資料） ↗');
      link.href='demo.html';link.target='_blank';link.rel='noopener';
    }
    const list=data.map(r=>{
      const rows=M.history({getItem:()=>JSON.stringify(r.records.filter(x=>x.kind!=='trial'))});
      const s=growthStats(rows);
      for(const t of r.records.filter(x=>x.kind==='trial')){
        const day=s.week.find(d=>M.dayKey(d.date)===M.dayKey(t.time));
        if(day)day.count++;
      }
      s.eligible=s.week[6].count>0;
      s.stats.days=new Set(r.records.filter(x=>x.kind!=='session').map(x=>M.dayKey(x.time))).size;
      return {...r,rows,s};
    });
    state.textContent='學生 '+list.length+' 人　·　今日練習 '+list.filter(r=>r.s.eligible).length+' 人';
    button(body,'重新整理',classroom);
    const filter=add(body,'input','');
    filter.placeholder='搜尋暱稱或學習目標';
    filter.type='search';
    const roster=add(body,'div','');
    filter.oninput=()=>{
      roster.replaceChildren();
      for(const r of list){
        const name=r.nickname||'學生 '+r.student_id.slice(0,8);
        if(!(name+' '+(r.goal||'')).toLowerCase().includes(filter.value.toLowerCase()))continue;
        const item=add(roster,'details','');
        add(item,'summary',name+' · '+(r.level_name||'未設定程度')+' · '+(r.s.eligible?'今日已練習':'今日尚無練習'));
        add(item,'p','目標：'+(r.goal||'未設定'));
        if(demo)button(item,'切換到學生視角',()=>{demo.select(r.student_id);student();});
        charts(item,r.s);
        add(item,'h4','最近試唱');
        const trials=r.records.filter(x=>x.kind==='trial'&&['high','low','comfortable'].includes(x.feeling)).slice(0,5);
        if(!trials.length)add(item,'small','尚無試唱紀錄');
        for(const t of trials)add(item,'p',dayLabel(t.time)+' '+(t.title||'未命名')+' · '+({high:'偏高',low:'偏低',comfortable:'舒服'})[t.feeling]);
      }
      if(!roster.children.length)add(roster,'p',list.length?'沒有符合的學生。':'目前尚未指派學生。學生註冊後，請由管理者在 Supabase 的 guitaid_roster 建立師生配對。');
    };
    filter.oninput();
  }
  byId('classOpen').onclick=classroom;
  client.rpc('guitaid_is_teacher').then(({data})=>{
    byId('classOpen').hidden=data!==true;
  });
  return {firstVisit};
}
