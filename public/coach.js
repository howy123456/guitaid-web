(function(){
'use strict';
const M=window.PracticeMemory,C=window.CoachCore,A=window.GuitAudio,$=s=>document.querySelector(s),esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let page='chat',sample=false,profile=null,observed=null,trials=[],band='mid',song={name:'練習曲 A（自編）',tonic:0,mode:'major',low:60,high:67,chords:'C Am F G'},recommendations=[],selected=null,quizIndex=0,quizDone=false,quizHints=0,lastGuitar=null,lessonOverride=null,triedRecommend=false;
let scoreText='',scoreParsed=null,scoreCandidates=[],scoreChoice=null,scoreConfirmed=null,scoreRangeKnown=false,scoreOutput='',scoreOutputEdited=false,scoreFormat='concert';
let youtubeBusy=false,youtubeJob=0,youtubeAbort=null;
const YOUTUBE_API=window.GuitAIdConfig?.apiBase||'';
const YOUTUBE_ENABLED=window.GuitAIdConfig?.youtubeEnabled!==false;
let songLink='',youtubeSong=null,songAnalysis=null,importedSong=null,songCapture=null,songCapturePending=false,songCaptureId=0,fileAnalysisId=0,fileBusy=false,practiceWins=0;
let scanPages=[],scanDraft='',scanStatusText='',scanBusy=false,scanJobId=0,scanWorker=null,scanPdfTask=null,ocrLibraryPromise=null;
let capture=null,requestId=0,pending=false,micStream=null,ctx=null,source=null,analyser=null,interval=null,reference=null,referencePlaying=false;
let captureDialogue=false, dialogueSaveFailed=false, guideTitle="", awaiting=null, skipVoice=false, initialTrialShift=0;
// Count foreground tool time only, with an idle cap. No sample or unperformed activity is recorded.
let session=null,sessionMark=null,reflectionSession=null;
const toolPages=new Set(['voice','pitch','recommend','learn','chords']);
function durationText(seconds){return seconds>=60?Math.floor(seconds/60)+' 分 '+seconds%60+' 秒':seconds+' 秒';}
function sessionTick(){
 if(session&&sessionMark!==null&&!sample){session.ms+=Math.max(0,Math.min(120000,performance.now()-sessionMark));}
 sessionMark=null;
}
function sessionStart(){
 if(sample||document.hidden||!toolPages.has(page))return;
 if(!session)session={id:Date.now()+'-'+Math.random().toString(36).slice(2),startedAt:Date.now(),title:guideTitle||'',ms:0,activities:0,trials:0,adjustments:0};
 sessionMark=performance.now();
}
function sessionSave(status='active'){
 if(!session?.activities||sample)return false;
 const {ms,...rest}=session;
 return M.upsertSession(memoryStorage(),{...rest,activeSeconds:Math.floor(ms/1000),status});
}
function sessionTouch(){sessionTick();sessionSave();sessionStart();}
function sessionEvidence(row){
 if(sample||!['range','pitch','trial','chord','lesson'].includes(row.kind))return;
 if(!session)session={id:Date.now()+'-'+Math.random().toString(36).slice(2),startedAt:Date.now(),title:guideTitle||'',ms:0,activities:0,trials:0,adjustments:0};
 sessionTick();session.activities++;if(row.kind==='trial')session.trials++;if(row.title||guideTitle)session.title=row.title||guideTitle;
 sessionSave();sessionStart();
}
function closeSession(){
 sessionTick();const old=session;const saved=sessionSave('finished');session=null;return saved?old:null;
}
function finishSession(){
 if(sample){chat('這是示範，沒有寫入你的練習歷程。',false,[['換成我的聲音',()=>$('#exitDemo').onclick()]]);return;}
 const done=closeSession();if(page!=='chat')goto('chat');
 reflectionSession=done?.id||null;awaiting='reflection';
 guideReply((done?'今天這段練習我記下來了：網站內約 '+durationText(Math.floor(done.ms/1000))+'、試唱 '+done.trials+' 次、調 Key '+done.adjustments+' 次。':'今天還沒有完成可計入的測量或練習，我不會替你新增練習次數。')+'\n今天練得怎麼樣？哪裡比較順、還有哪裡卡住？',[[ "先休息，下次再練",()=>{resetChatIntent();reflectionSession=null;guideReply('好，休息一下。下次回來再接著練。');} ]]);
 $('#chatInput').setAttribute('placeholder','例如：副歌比上次舒服，但 F 還不順');
}
function nextHint(t){
 if(/太高|唱不上|吃力/.test(t))return '下次先把同一句降半音試唱，不要勉強高音。';
 if(/太低|唱不下/.test(t))return '下次試高半音，再比較同一句的舒服度。';
 if(/Bm|F\s*和弦|換和弦|按不響/i.test(t))return '下次先放慢換和弦的速度，分開彈響每根弦。';
 if(/舒服|順利|進步|成功|比較順/.test(t))return '很棒，先保留這個版本；下次用同一句比較，慢慢增加熟練度。';
 return '下次挑一小句，慢慢聽、彈、唱就好，不用急著完成整首。';
}
document.addEventListener('pointerdown',()=>{if(sessionMark!==null)sessionTouch();});
document.addEventListener('keydown',()=>{if(sessionMark!==null)sessionTouch();});
// Account-linked language-model teacher. The client never holds the Gemini API key.
const TEACHER_AVAILABLE=window.GuitAIdConfig?.coachEnabled===true;
const TEACHER_API=window.GuitAIdConfig?.coachApiBase||'';
let teacherEnabled=window.teacherAccount?.consent===true,teacherBusy=false,teacherRequestId=0;
function teacherModeStatus(){
 const el=$('#teacherModeStatus');if(el)el.textContent=teacherEnabled?(teacherBusy?'AI 老師思考中…':'AI 老師已啟用 · 可在設定關閉'):'本機情境助教';
}
window.growthCoach = {
  range:()=>personalRange(),
  snapshot(){ sessionTick(); sessionSave(); sessionStart(); return journal(); },
  start(step){ goto(step); },
  async plan(summary, fallback){
    if(sample) return '請先退出示範，再使用個人化教學。';
    if(teacherBusy) return 'AI 老師正在回答，請稍後再試。';
    goto('chat');
    if(!teacherEnabled){
      guideReply('今日建議（本機助教）\n'+fallback, TEACHER_AVAILABLE ? [['啟用 AI 老師',()=>$('#teacherModeOpen').click()]] : []);
      return;
    }
    const question='請根據我的程度、目標和練習紀錄安排今天的彈唱練習，列出時間分配、具體動作和自我檢查方式。';
    M.appendMessage(memoryStorage(),'user',question);chat(question,true);
    await teacherReply(question,fallback,[],summary);
  }
};
function teacherContext(){
 const rows=journal(),r=personalRange(),pitch=rows.find(x=>x.kind==='pitch'),goal=rows.find(x=>x.kind==='goal'),reflection=rows.find(x=>x.kind==='reflection');
 return [r?'使用者確認舒服範圍 '+rangeText(r):'尚無確認音域',pitch?'最近實測 '+C.note(pitch.target)+'，偏差 '+Math.round(pitch.error)+' 音分':'尚無實測跟唱',
 guideTitle?'目前歌曲：'+guideTitle.slice(0,80):'',goal?'近期目標（自述）：'+goal.text.slice(0,100):'',reflection?'近期練習感受（自述）：'+reflection.text.slice(0,100):''].filter(Boolean).join('；').slice(0,500);
}
async function teacherReply(question,fallback,actions=[],summary=""){
 if(!TEACHER_AVAILABLE||!teacherEnabled||sample||question.length>800||teacherBusy||/\n|https?:\/\/|\[[A-G][^\]]*\]|^(?:[A-G][#b]?[A-Za-z0-9+#/()-]*[ |]+){2}|(?:API[ _-]?KEY|密碼|金鑰)/i.test(question)){chat(fallback,false,actions);return;}
 const before=teacherRequestId;teacherBusy=true;teacherModeStatus();
 try{
   const token=await window.teacherAccount.token();
   if(before!==teacherRequestId||!teacherEnabled)return;
   const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),20000);let res;
   try{res=await fetch(TEACHER_API+'/api/coach',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+token},body:JSON.stringify({message:question,context:[summary,teacherContext()].filter(Boolean).join('；').slice(0,600)}),signal:ctrl.signal});}finally{clearTimeout(timer);}
   if(before!==teacherRequestId)return;
   if(!res.ok){
     const {reason}=await res.json().catch(()=>({}));
     const notices={quota:'Gemini 使用額度已達上限，請稍後再試。',key:'Gemini 金鑰無法使用，請聯絡管理者。',permission:'Gemini 服務權限不足，請聯絡管理者。',model:'目前設定的 Gemini 模型無法使用。',request:'Gemini 無法處理這次請求。',busy:'Gemini 目前忙碌，請稍後再試。',timeout:'Gemini 回覆逾時，請稍後再試。',empty:'Gemini 沒有回覆，請換個問法。',region:'Gemini 不支援目前的伺服器地區。'};
     if(before!==teacherRequestId)return;
     if(Object.hasOwn(notices,reason)){guideReply(notices[reason]+'以下由本機助教回答。\n'+fallback,actions);return;}
     throw Error(String(res.status));
   }
   const data=await res.json();if(before!==teacherRequestId)return;
   if(typeof data.reply!=='string'||!data.reply.trim())throw Error('no response');
   guideReply(data.reply.slice(0,900),actions);
 }catch(e){
   if(before!==teacherRequestId)return;
   if(e.message==='403'){
     teacherEnabled=false;
     guideReply('請在 AI 老師設定中確認同意狀態。\n'+fallback,actions);
   }else if(e.message==='429')guideReply('AI 老師暫時達到用量限制，先用本機助教練習。\n'+fallback,actions);
   else if(e.message==='401')guideReply('請重新登入以使用 AI 老師。\n'+fallback,actions);
   else guideReply('AI 老師目前無法連線，我先用本機助教陪你。\n'+fallback,actions);
 }finally{if(before===teacherRequestId){teacherBusy=false;teacherModeStatus();}}
}
function setupTeacherMode(){
 const button=$('#teacherModeOpen');if(!button)return;button.hidden=!TEACHER_AVAILABLE;
 teacherModeStatus();if(!TEACHER_AVAILABLE)return;
 const dialog=$('#teacherDialog'),consent=$('#teacherConsent'),status=$('#teacherDialogStatus');
 const enable=$('#teacherEnable'),disable=$('#teacherDisable');
 button.onclick=()=>{
   document.querySelectorAll('.tools-menu').forEach(d=>d.open=false);
   consent.checked=teacherEnabled;
   $('#teacherConsentLabel').hidden=teacherEnabled;
   enable.hidden=teacherEnabled;
   disable.textContent=teacherEnabled?'撤回同意，改用本機助教':'繼續使用本機助教';
   status.textContent=teacherEnabled?'已自動啟用。撤回後，所有裝置都會停止使用 Gemini。':'選擇會儲存在此帳號，可隨時在「•••」調整。';
   dialog.showModal();
 };
 $('#teacherClose').onclick=()=>dialog.close();
 async function choose(value){
   if(value&&!consent.checked){status.textContent='請先勾選同意，或選擇本機助教。';return;}
   if(enable.disabled||disable.disabled)return;
   enable.disabled=disable.disabled=true;
   status.textContent='正在儲存設定…';
   teacherRequestId++;teacherBusy=false;teacherEnabled=false;teacherModeStatus();
   try{
     await window.teacherAccount.save(value);
     teacherEnabled=value;
     teacherModeStatus();dialog.close();
   }catch{
     status.textContent='設定未儲存。此頁暫用本機助教，請連線後重試以更新帳號設定。';
   }finally{enable.disabled=disable.disabled=false;}
 }
 enable.onclick=()=>choose(true);
 disable.onclick=()=>choose(false);
}
function teacherQuestion(t){
 return /為什麼|怎麼|如何|什麼是|差在哪|有什麼不同|有什麼差|區別|聽不懂|搞不懂|不太懂|可以教我|可以解釋|多久才|要多久|該怎麼|沒天分|沒信心|挫折|難聽|不敢唱|很焦慮|卡住/.test(t)&&/和弦|吉他|彈|唱|音準|音域|節奏|拍子|刷弦|轉調|變調夾|capo|key|練習|練|樂理|音高|maj7/i.test(t);
}
function teacherIntent(raw){
 const t=normalized(raw);if(!teacherQuestion(t))return false;
 // Concrete task suggestions are safe even when the model is disabled.
 let reply,actions=[];
 if(/音準|唱不準|跑調|聽不出|音高/.test(t)){reply='聽不出高低很正常，還不需要唱完整首。先聽一個參考音，再唱約 3 秒；只比較同一個音，找出偏高還是偏低。想先試中音嗎？';actions=[['聽一個音，再跟唱',()=>goto(profile?.confirmed?'pitch':'voice')]];}
 else if(/換.*和弦|和弦.*換|換不過|手指|按不響|橫按|封閉/.test(t)){reply='換和弦時，手還在找位置，不代表你學得慢。先選兩個和弦，不唱歌，只用四拍換一次；如果卡住就再放慢。等每根弦清楚發聲，再加進歌唱。你現在卡哪一個和弦？';actions=[['看 F／Bm 按法',()=>goto('chords')]];}
 else if(/節奏|拍子|刷弦|速度|節拍/.test(t)){reply='先不用急著刷花式節奏。用手敲四拍，吉他每四拍只向下刷一次，再加第二次刷弦。能穩穩跟上拍子比刷得快重要。想先用歌曲中的一個和弦試嗎？';actions=[['聽、彈一個和弦',()=>selected?goto('recommend'):handleChat('我有想唱的歌')]];}
 else if(/key|轉調|變調夾|capo|大小調|調性/i.test(t)){reply='Key 就是歌曲的調性；移調會讓整段旋律和和弦一起升降。Capo 是改變吉他實際音高的工具，不是唯一的轉調方法。先唱舒服，再選容易彈的指法。想用一首歌試看看嗎？';actions=[['教我轉調',()=>goto('learn')],['加入我的歌',()=>handleChat('我有想唱的歌')]];}
 else if(/難聽|不敢唱|沒天分|沒信心|挫折|焦慮|卡住/.test(t)){reply='先別用好不好聽評價自己。初學者同時顧和弦、節奏和聲音，本來就很容易卡住。我們把今天的目標縮成一句：不勉強高音，唱完後感受是否比較舒服。你比較擔心高音，還是換和弦？';actions=[['先認識我的聲音',()=>goto('voice')],['和弦練習',()=>goto('chords')]];}
 else if(/多久|時間|每天|練習計畫|該怎麼練/.test(t)){const plan=nextPracticePlan(journal());reply='不需要用練完整首歌來衡量進步。今天先做一個小練習：'+plan.reason+' 完成就可以休息，下次再用同一個任務比較。';actions=[[plan.label,()=>runNextPlan(plan)]];}
 else if(/Fmaj7/i.test(t)&&/差|區別|不同|替|換|什麼/.test(t)){reply='F 大三和弦由 F、A、C 組成；Fmaj7 多了一個 E 音，聽起來更柔和，但不是完全相同的和弦。先聽兩個版本再決定，不一定每首歌都適合替換。';actions=[['看和弦按法',()=>goto('chords')]];}
 else if(/和弦|樂理/.test(t)){reply='和弦是幾個音同時發聲。新手先認識常見的大、小和弦，聽聽它們的差異，再練一個和弦如何換到另一個。你想聽和弦，還是想學指法？';actions=[['和弦按法',()=>goto('chords')],['轉調小練習',()=>goto('learn')]];}
 else {reply='我們先把困難拆成小步驟。你可以說得更具體一點：是唱不上去、節奏跟不上，還是和弦按不順？我會陪你先處理一件事。';actions=[['開始一首歌',()=>handleChat('我有想唱的歌')]];}
 teacherReply(raw,reply,actions);return true;
}
const CAPTURE_LIMITS={range:12,accuracy:3,guitar:25};
function memoryStorage(){return window.learningStore;}
function focusStage(selector='#practiceHome'){const el=$(selector),scroll=$('#chatScroll');if(!el||!scroll)return;if(typeof el.getBoundingClientRect==='function'&&typeof scroll.getBoundingClientRect==='function'){scroll.scrollTop=Math.max(0,el.getBoundingClientRect().top-scroll.getBoundingClientRect().top+scroll.scrollTop-12);}else if(el.scrollIntoView)el.scrollIntoView({block:'start',behavior:'auto'});}
function chat(text,user=false,actions=[]){if(captureDialogue&&!sample&&!M.appendMessage(memoryStorage(),user?'user':'assistant',text))dialogueSaveFailed=true;const row=document.createElement('div');row.className='chat-msg'+(user?' user':'');const copy=document.createElement('div');copy.className='chat-copy';copy.textContent=text;row.append(copy);if(actions.length){const group=document.createElement('div');group.className='chat-actions';for(const [label,fn]of actions){const b=document.createElement('button');b.textContent=label;b.onclick=fn;group.append(b)}row.append(group)}$('#chat').append(row);const scroll=$('#chatScroll');if(page==='chat'||user)scroll.scrollTop=page==='chat'?scroll.scrollHeight:Math.max(0,(row.offsetTop||0)-12);}
function guideReply(text,actions=[]){const before=captureDialogue;captureDialogue=!sample;try{chat(text,false,actions);}finally{captureDialogue=before;}updateMemoryStatus();}
function keepDraft(){if(sample||!guideTitle)return false;const hasScore=!!scoreConfirmed&&!!scoreParsed&&scoreMatchesSong();const ok=M.saveDraft(memoryStorage(),{title:guideTitle,scoreText:hasScore?scoreText:'',scoreConfirmed:hasScore?{...scoreConfirmed}:null,song:hasScore?{...song,name:guideTitle}:null,scoreRangeKnown:hasScore&&scoreRangeKnown,selected:hasScore&&selected?{...selected}:null,skipVoice,initialTrialShift});if(!ok&&!sample)$('#chatMemoryStatus').textContent='歌曲草稿未能儲存；可繼續操作。';return ok;}
function recentRange(){const r=journal().find(x=>x.kind==='range');return r?{low:r.low,high:r.high,confirmed:true,source:r.source,measuredAt:r.time}:null;}
function personalRange(){return recentRange()||(!sample&&profile?.confirmed&&profile.source!=='sample'?profile:null);}
function rangeText(p){return C.note(p.low)+' ～ '+C.note(p.high);}
function clearSongState(){practiceChordIndex=0;skipVoice=false;initialTrialShift=0;if(scanBusy)cancelScoreScan();clearScanPages();stopPracticeAudio();importedSong=null;songAnalysis=null;youtubeSong=null;songLink='';scoreText='';scoreParsed=null;scoreCandidates=[];scoreChoice=null;scoreConfirmed=null;scoreRangeKnown=false;scoreOutput='';scoreOutputEdited=false;selected=null;recommendations=[];practiceStep='listen';triedRecommend=false;lessonOverride=null;song={name:'練習曲 A（自編）',tonic:0,mode:'major',low:60,high:67,chords:'C Am F G'};}
function beginSongGuide(){const d=M.draft(memoryStorage());if(d&&!journal().some(r=>r.title===d.title&&(r.kind==='song'||(r.kind==='trial'&&M.validVersion(r.version))))&&!confirm('建立新歌曲會取代尚未完成的歌曲草稿，已記錄的練習與收藏不會刪除。繼續嗎？'))return false;if(guideTitle&&!sample)closeSession();if(sample){sample=false;profile=recentRange();observed=null;trials=[];}if(page!=='chat')goto('chat');profile=personalRange();observed=null;clearSongState();guideTitle='';awaiting='title';chat('先告訴我歌曲名稱，我幫你建立這首歌的練習草稿。\n例如：「我想唱小情歌」。',false,[['先不填歌名，直接加入吉他譜',()=>handleChat('先不填歌名')]]);$('#chatInput').setAttribute('placeholder','輸入你想唱的歌名');return true;}
function scorePrompt(){
 const title=guideTitle||'這首歌', range=personalRange();
 chat('接著加入「'+title+'」的吉他譜。'+(range?'我會沿用你的舒服範圍 '+rangeText(range)+'，不用再測。':'可以先用試唱感受來調整，不會假裝已測過你的音域。')+(initialTrialShift?' 你提到音高'+(initialTrialShift<0?'偏高':'偏低')+'，我們先試'+(initialTrialShift<0?'降低':'升高')+'一個半音，再確認舒服度。':'')+'\n照片、PDF 或文字譜都可以。',false,[['我有吉他譜（圖片、PDF 或文字）',()=>goto('score')],['我只有歌曲連結',()=>goto('songs')]]);
}
function skipVoiceStep(){skipVoice=true;keepDraft();if(scoreConfirmed){goto('recommend');return;}goto('chat');scorePrompt();}
function songGuidePrompt(){
 if(personalRange()){profile=personalRange();scorePrompt();return;}
 chat('好，我們來練「'+(guideTitle||'這首歌')+'」！第一次先花約 12 秒認識你的聲音，以後就不用每次重測。只要自然唱一段熟悉的旋律。',false,[['開始認識我的聲音（12 秒）',()=>goto('voice')],['先跳過，加入吉他譜',skipVoiceStep]]);
}
function handleGuidedInput(t){
  if(/^(我有想唱的歌|加入新歌曲|開始新歌曲|新歌曲)$/.test(t)){beginSongGuide();return true;}
  if(!awaiting&&/^(教我轉調|教我怎麼轉調|我想學轉調)$/.test(t)){chat('我們先練一個和弦怎麼換，再自己試一次。',false,[['開始轉調小練習',()=>goto('learn')]]);return true;}
  if(!awaiting&&t==='我想日常練習'){
    chat('今天我們練一小步就好。你想練什麼？',false,[
      ['認識我的聲音',()=>goto('voice')],
      ['跟唱一個參考音',()=>goto(profile?.confirmed?'pitch':'voice')],
      ['練習 F／Bm 和弦',()=>goto('chords')],
      ['學一點轉調',()=>goto('learn')]
    ]);return true;
  }
  if(!awaiting&&/^我想唱.{1,100}$/.test(t)){const title=t.replace(/^我想唱\s*/,'').split(/[，,。；;]|但是|可是/)[0].trim();if(title&&!/^(太高|太低|高一點|低一點|降調|升調|音準|音域)/.test(title)){return beginSongGuide()?handleGuidedInput(t):true;}}
  if(awaiting==='title'){
    if(/^https?:\/\//i.test(t)){awaiting=null;guideTitle='';$('#chatInput').setAttribute('placeholder','跟我說想唱的歌，或遇到什麼困難');return false;}
    if(/^(取消|算了)$/.test(t)){awaiting=null;$('#chatInput').setAttribute('placeholder','跟我說想唱的歌，或遇到什麼困難');chat('沒問題。準備好再開始。',false,[['我有想唱的歌',()=>handleChat('我有想唱的歌')]]);return true;}
    initialTrialShift=/太高|唱不上去|降調|降一點/.test(t)?-1:/太低|升調|升一點/.test(t)?1:0;
    guideTitle=(t==='先不填歌名'?'我的歌曲':t.replace(/^我想(?:唱|練|學)(?:的歌[是為：:]?)?\s*/,'').split(/[，,。；;]|但是|可是/)[0].trim()).slice(0,100)||'我的歌曲';
    awaiting=null;$('#chatInput').setAttribute('placeholder','跟我說想唱的歌，或遇到什麼困難');keepDraft();songGuidePrompt();return true;
  }
  if(awaiting==='reflection'||awaiting==='goal'){
    const kind=awaiting;awaiting=null;$('#chatInput').setAttribute('placeholder','跟我說想唱的歌，或遇到什麼困難');
    if(t==='取消'){chat('已取消，不會新增紀錄。');return true;}
    const value=t.replace(/^(?:目標|記錄|紀錄|反思)[:：]\s*/,'').slice(0,300);
    if(!value.trim()){chat('沒有新增內容。');return true;}
    const ok=remember({kind,text:value,title:guideTitle||null,sessionId:kind==='reflection'?reflectionSession:null});reflectionSession=null;chat(ok?'已記下'+(kind==='goal'?'目標':'練習感受')+'：「'+value+'」。'+(kind==='reflection'?nextHint(value):'我會依這個目標陪你練。')+' 下次回來可以接著練。':'目前無法儲存這筆資料。',false,[['查看我的歷程',showJournal],['接著練習',()=>handleChat('繼續上次練習')]]);return true;
  }
  if(/^(記下感受|記錄|紀錄|反思|卡關|記下目標|目標)$/.test(t)){
    if(sample){chat('示範期間不記入個人歷程。請先離開示範。');return true;}
    awaiting=/目標/.test(t)?'goal':'reflection';
    const question=awaiting==='goal'?'下一次想做到什麼？':'今天練得怎麼樣？直接告訴我哪裡卡住，或哪裡比上次順。';
    chat(question+'（也可以輸入「取消」）');$('#chatInput').setAttribute('placeholder',awaiting==='goal'?'例如：練熟 F 和弦':'例如：副歌太高，想再降一點');return true;
  }
  return false;
}
function restoreDraft(d=M.draft(memoryStorage())){
  if(!d)return false;const savedRange=personalRange();clearSongState();guideTitle=d.title;sample=false;awaiting=null;profile=savedRange;observed=null;trials=[];
  if(d.scoreConfirmed){try{scoreText=d.scoreText;scoreParsed=window.ScoreCore.parse(scoreText);if(!scoreParsed.unique.length)throw Error('Empty score');scoreConfirmed=d.scoreConfirmed;scoreCandidates=window.ScoreCore.candidates(scoreParsed);scoreChoice={tonic:scoreConfirmed.shapeTonic,mode:scoreConfirmed.mode};scoreRangeKnown=!!d.scoreRangeKnown;song={...d.song,name:guideTitle};if(!scoreMatchesSong())throw Error('Score mismatch');if(d.selected&&(d.selected.preliminary||profile?.confirmed&&d.selected.low>=profile.low&&d.selected.high<=profile.high)){selected={...d.selected};recommendations=[selected];}skipVoice=!!d.skipVoice;initialTrialShift=[-1,0,1].includes(d.initialTrialShift)?d.initialTrialShift:0;goto(profile?.confirmed||skipVoice?'recommend':'voice');return true;}catch{clearSongState();guideTitle=d.title;scoreText=d.scoreText||'';goto('score');scoreMessage('舊版譜面有需要重新核對的符號，原譜已保留。',true);return true;}}
  skipVoice=!!d.skipVoice;initialTrialShift=[-1,0,1].includes(d.initialTrialShift)?d.initialTrialShift:0;if(!profile?.confirmed&&!skipVoice){goto('voice');}else goto('score');return true;
}
function latestVersion(rows=journal()){return rows.find(r=>r.kind==='song'||(r.kind==='trial'&&M.validVersion(r.version)));}
function showNextStep(){const r=latestVersion(), d=M.draft(memoryStorage()), hasRange=!!recentRange()||!!profile?.confirmed;if(d&&(!r||d.title!==(r.title||r.version?.title)||d.selected)){restoreDraft(d);return;}if(r){resumePractice(r);return;}if(d){restoreDraft(d);return;}goto(hasRange?'pitch':'voice');}
function nextPracticePlan(rows=journal(), draft=M.draft(memoryStorage())){
  const goal=M.activeChordGoal(rows);
  const chordTask=(chord,reason)=>({title:'練熟 '+chord+' 和弦',reason,label:'開始 '+chord+' 和弦練習',run:()=>{goto('chords');renderChords(chord)}});
  if(goal)return chordTask(goal.chord,'你設定的目標：「'+goal.goal.text+'」。先逐弦確認，再試著接到下一個和弦。');
  const songs=M.songLibrary(rows,draft), current=songs[0];
  if(current?.draft&&!current.version){
    const reason=current.draft.scoreConfirmed?(recentRange()?'原譜已確認，接著試唱一句，回報高低感受。':'原譜已確認，下一步找你唱得舒服的範圍。'):(recentRange()||current.draft.skipVoice?'歌名已記住，下一步加入原譜並核對和弦。':'歌名已記住，先輕鬆唱 12 秒，或略過直接加入原譜。');
    return {title:'繼續「'+current.title+'」',reason,label:'接續歌曲草稿',run:()=>restoreDraft(current.draft)};
  }
  if(current?.latest&&current.latest.feeling!=='comfortable'&&M.validVersion(current.latest.version)){
    const trial=current.latest;
    return {title:'再試唱「'+current.title+'」的一句',reason:'上次 '+keyLabel(trial.tonic,trial.mode)+' 自評'+feelingLabel(trial.feeling)+'。用相同旋律比較一個半音的差異。',label:'接續上次試唱',run:()=>resumePractice(trial)};
  }
  const chord=rows.find(r=>r.kind==='chord');
  if(chord?.outcome==='difficulty')return chordTask(chord.chord,'上次自評換和弦有困難，先不追求速度，練四拍再換。');
  if(current?.version)return {title:'複習「'+current.title+'」',reason:current.latest?.feeling==='comfortable'?'上次試唱自評唱得舒服。先試同一句，確認今天也合適。':'已有可接續的版本。先試唱同一句並記下感受。',label:'接續我的歌曲',run:()=>resumePractice(current.version)};
  const pitch=rows.find(r=>r.kind==='pitch'), range=recentRange()||(profile?.confirmed&&profile.source!=='sample'?profile:null);
  if(pitch&&range){
    const matching=['low','mid','high'].find(b=>pitch.target===(b==='low'?range.low:b==='high'?range.high:Math.round((range.low+range.high)/2)));
    if(matching)return {title:'再跟唱 '+C.note(pitch.target),reason:'上次同音偏差 '+Math.round(pitch.error)+' 音分。重唱同一個音，才能比較變化。',label:'開始同音跟唱',run:()=>{profile=range;band=matching;goto('pitch')}};
  }
  if(range)return {title:'聽一個音，再跟著唱',reason:'已確認舒服範圍 '+C.note(range.low)+'～'+C.note(range.high)+'。先留下一筆可以比較的跟唱紀錄。',label:'開始跟唱參考音',run:()=>{profile=range;goto('pitch')}};
  return {title:'認識你的舒服聲音',reason:'先清唱一小段熟悉的旋律，確認你覺得舒服的範圍。不需要先懂樂理。',label:'先確認舒服聲音',run:()=>goto('voice')};
}
function runNextPlan(plan){
  if($('#journalDialog').open)$('#journalDialog').close();
  resetChatIntent();
  if(sample){sample=false;profile=recentRange();observed=null;trials=[];clearSongState();}
  plan.run();
}
function nextTaskAction(){const p=nextPracticePlan();return [p.label,()=>runNextPlan(p)];}
function practiceCoach(){const text={voice:profile?.confirmed?(scoreConfirmed?'這段聲音已確認。接著回到這首歌，先試一句。':'舒服範圍已確認。接著加入歌曲，或跟唱參考音。'):'先輕鬆唱一段，不需要追求極端高低音。',songs:'先預覽歌曲；如果有吉他譜，可以直接加入。',score:scoreConfirmed?(profile?.confirmed||skipVoice?'原譜已核對。接著試唱同一句，依感覺調整。':'原譜已核對。接著確認舒服的聲音。'):'上傳或貼上吉他譜，我會陪你核對和弦，再找適合的版本。',recommend:selected?'試唱同一句，選擇太高、剛好或太低。':scoreConfirmed?'先完成聲音確認，再試唱原譜。':'先加入歌曲和確認聲音，再找可試的彈唱版本。',pitch:'先聽再跟唱。我會比較你同一個參考音的實測偏差。',learn:'我們一次練一個和弦，完成小測驗後會留下紀錄。',chords:'慢慢按，先讓每個音清楚。完成時記下你的自評。'}[page];
  if($('#practiceCoachText'))$('#practiceCoachText').textContent=text||'';if($('#practiceCoachTitle'))$('#practiceCoachTitle').textContent=guideTitle?'正在陪你練「'+guideTitle+'」':'彈唱助教';
}
function notice(text,error=false){const el=$('#notice');if(el){el.textContent=text;el.classList.toggle('error',error);}}
function noteOptions(value,min=36,max=86){return Array.from({length:max-min+1},(_,i)=>`<option value="${min+i}" ${min+i===value?'selected':''}>${C.note(min+i)}</option>`).join('');}
function keyOptions(value){return C.KEY_NAMES.map((n,i)=>`<option value="${i}" ${i===value?'selected':''}>${n}</option>`).join('');}
function noteSelect(label,id,value){return `<label>${label}<select id="${id}">${noteOptions(value)}</select></label>`;}
function card(title,sub,body){return `<article class="card"><div class="card-head"><h2>${title}</h2><p>${sub}</p></div><div class="card-body">${body}</div></article>`;}
function pitchBox(caption){return `<div class="pitch-box"><div class="caption">${caption}</div><div class="friendly-wave" aria-hidden="true">▂ ▅ ▃ ▆ ▄ ▂ ▅ ▃</div><div class="volume-track"><span id="liveVolume"></span></div><div class="meter-text"><span id="liveStatus">還沒開始收音</span><span id="liveTime">準備好了嗎？</span></div><div class="capture-track" role="progressbar" aria-label="錄音進度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="captureProgress"><span id="captureFill"></span></div><details><summary>想看音名與頻率</summary><div id="liveNote" class="pitch-number">—</div><div id="liveMeta" class="pitch-meta">A4 = 440 Hz</div></details></div>`;}
function captureButtons(label,kind){return `<div class="actions"><button class="button" id="recordStart" data-kind="${kind}">${label}</button><button class="button secondary" id="recordStop" disabled>停止並分析</button></div><div id="notice" class="notice" role="status"></div>`;}
function updateProgress(){const home=page==='chat';
  $('#chatHome').hidden=false;$('#practiceHome').hidden=home;$('#journeyActions').hidden=!home;$('#journeyShell').setAttribute('data-tool',home?'none':page);$('#journeyShell').setAttribute('data-stage','chat');if(!home)$('#quickActions').hidden=true;
  $('#sampleBanner').hidden=!sample;
  if(home){$('#journeyShell').setAttribute('data-stage','chat');return;}
  const stage=['voice','pitch'].includes(page)?'voice':['songs','score'].includes(page)?'song':'play';const current={voice:0,song:1,play:2}[stage];const rows=[['#progressVoice',!!profile?.confirmed||skipVoice,skipVoice&&!profile?.confirmed?'先略過聲音':'認識聲音'],['#progressPitch',!!songAnalysis||!!scoreConfirmed,'加入歌曲'],['#progressPlay',!!selected||!!scoreOutput,'試唱轉調']];rows.forEach(([id,done,label],i)=>{const el=$(id);el.classList.toggle('done',done);el.classList.toggle('current',i===current);el.innerHTML=`<span>${done?'✓':i+1}</span>${label}`;});$('#sampleBanner').hidden=!sample;const shell=$('#journeyShell');if(shell)shell.setAttribute('data-tool',page);const header={voice:['YOUR VOICE, YOUR VERSION','找到你的<br>舒服聲音。','拿起手機，唱一小段。讓喜歡的歌，慢慢變成適合你的版本。'],song:['BRING YOUR FAVORITE SONG','今天，<br>想唱哪一首？','貼歌曲連結，或丟入手邊的吉他譜。不用先知道原曲是什麼調。'],play:['SING IT YOUR WAY','唱得舒服，<br>再一起彈。','先試一小段，再依感覺微調高度。每次只學會一點點，也很好。']}[stage];if($('#journeyHeading')){$('#journeyEyebrow').textContent=header[0];$('#journeyHeading').innerHTML=header[1];$('#journeyCopy').textContent=header[2];}const summary=$('#voiceSummary');if(summary){summary.hidden=!profile?.confirmed||stage==='voice';summary.innerHTML=profile?.confirmed?`<div><strong>${sample?'模擬的聲音資料':'已記下你確認舒服的範圍'}</strong><span>${trials.filter(t=>t.status==='scored').length} / 3 個參考音已練習 · Key 會隨歌曲調整</span></div><button class="text-button" id="reviewVoice">再試唱</button>`:'';if($('#reviewVoice'))$('#reviewVoice').onclick=()=>goto('voice');}}
function goto(next){sessionTick();sessionSave();document.querySelectorAll('.tools-menu').forEach(d=>d.open=false);stopPracticeAudio();if(scanBusy)cancelScoreScan();stopSongCapture(false);fileAnalysisId++;fileBusy=false;if(capture||pending)endCapture(false);stopReference();page=next;sessionStart();$('#voiceNav').classList.toggle('active',page==='voice'||page==='pitch');$('#voiceNav').setAttribute('aria-current',page==='voice'||page==='pitch'?'page':'false');document.querySelectorAll('[data-page]').forEach(b=>{const active=(b.dataset.page==='chat'&&!['voice','pitch'].includes(page))||b.dataset.page===page||(b.dataset.page==='voice'&&page==='pitch')||(b.dataset.page==='songs'&&page==='score');b.classList.toggle('active',active);b.setAttribute('aria-current',active?'page':'false');});render();if(page!=='chat')focusStage(page==='recommend'&&$('.guide-steps')?'.guide-steps':'#practiceHome');window.scrollTo?.({top:0,behavior:'smooth'});}
function render(){updateProgress();if(page==='chat'){updateJournalEntry();const list=$('#chatScroll');list.scrollTop=list.scrollHeight;return;}if(page==='voice')renderVoice();else if(page==='songs')renderSongs();else if(page==='pitch')renderPitch();else if(page==='recommend')renderRecommend();else if(page==='score')renderScore();else if(page==='learn')renderLearn();else renderChords('F');bindRecording();updateProgress();practiceCoach();}
function renderVoice(){const result=observed?`<div class="friendly-result"><span class="tag">已聽到這次的歌聲</span><h3>剛剛這一段，你唱起來舒服嗎？</h3><p>不用知道自己唱的是哪個音。先憑感覺回答，只有你能告訴我哪一段不吃力。</p><div class="actions"><button class="button" id="comfortableYes">這段唱起來舒服</button><button class="button secondary" id="comfortableRetry">有些音吃力，我想重試</button></div></div><details><summary>進階：看看測到的音名，或縮小範圍</summary><p class="help">這次唱到 ${C.note(observed.low)} ～ ${C.note(observed.high)}，不是完整或固定音域。</p><div class="form-grid">${noteSelect('舒服範圍最低音','comfortLow',profile?.low??observed.low)}${noteSelect('舒服範圍最高音','comfortHigh',profile?.high??observed.high)}</div><button class="button secondary" id="confirmRange">確認這段範圍唱起來舒服</button></details>`:'';
$('#content').innerHTML=card('唱一段熟悉的旋律','約 12 秒自動完成。不用飆高音，輕鬆唱出有高低起伏的一句。',`${profile?.confirmed?'<div class="voice-memory-card"><small>'+ (sample?'示範聲音':'上次確認的舒服範圍')+'</small><strong>'+rangeText(profile)+'</strong><p>'+ (sample?'不是你的聲音。':(profile.measuredAt?'確認日期 '+new Date(profile.measuredAt).toLocaleDateString('zh-TW')+' · ':'')+(profile.source==='manual'?'自行填寫':'試唱後確認')+'，可直接加入歌曲。')+'</p></div>':''}${captureButtons(profile?.confirmed?'重新測量（12 秒）':'開始唱（12 秒）','range')}${pitchBox('只唱人聲，先不彈吉他')}${result}${guideTitle&&!profile?.confirmed?'<button class="text-button" id="skipVoiceNow">先跳過，直接用試唱調整</button>':''}${profile?.confirmed&&!observed?`<div class="friendly-result"><span class="tag">${sample?'示範資料':'這一步完成了'}</span><h3>聲音範圍已確認</h3><p>可以直接加入歌曲；跟唱是選擇性的練習，不需要全部完成才能轉調。</p><div class="actions"><button class="button" id="nextSong">加入想唱的歌</button><button class="button secondary" id="nextPitch">選擇性練習：跟唱 3 秒</button></div><button class="text-button" id="nextRecommend">先用自編練習曲看看彈法</button></div>`:''}<details><summary>我已經知道自己的音域，想自行填寫</summary><div class="form-grid">${noteSelect('已知最低音','manualLow',50)}${noteSelect('已知最高音','manualHigh',64)}</div><button class="button secondary" id="manualRange">使用這個範圍（自行填寫）</button></details><p class="tiny">只在這台裝置分析聲音，不上傳、不儲存錄音。停止或離開這個步驟，就會關閉麥克風。</p><details><summary>儲存或清除這次的練習摘要</summary><div class="actions"><button class="text-button" id="saveProfile">將摘要存到雲端</button><button class="text-button" id="clearSaved">清除已儲存摘要</button></div></details>`);
if($('#skipVoiceNow'))$('#skipVoiceNow').onclick=skipVoiceStep;if($('#comfortableYes'))$('#comfortableYes').onclick=()=>confirmRange(observed.low,observed.high,'recorded');if($('#comfortableRetry'))$('#comfortableRetry').onclick=()=>beginCapture('range');if($('#confirmRange'))$('#confirmRange').onclick=()=>confirmRange(Number($('#comfortLow').value),Number($('#comfortHigh').value),'recorded');$('#manualRange').onclick=()=>confirmRange(Number($('#manualLow').value),Number($('#manualHigh').value),'manual');if($('#nextSong')){if(scoreConfirmed){$('#nextSong').textContent='繼續這首歌的試唱';$('#nextSong').className='button';$('#nextPitch').className='button secondary';}else if(importedSong?.origin==='youtube')$('#nextSong').textContent='看這首歌的試唱版本';$('#nextSong').onclick=()=>{if(scoreConfirmed){goto('recommend')}else if(importedSong?.origin==='youtube'){prepareYouTubeTrial();goto('recommend')}else if(guideTitle){goto('chat');scorePrompt();}else{goto('chat');handleChat('我有想唱的歌');}};}if($('#nextPitch'))$('#nextPitch').onclick=()=>goto('pitch');if($('#nextRecommend'))$('#nextRecommend').onclick=()=>{importedSong=null;song={name:'練習曲 A（自編）',tonic:0,mode:'major',low:60,high:67,chords:'C Am F G'};goto('recommend')};$('#saveProfile').onclick=()=>{if(!profile?.confirmed)return notice('先完成舒服範圍的確認，再儲存。',true);if(sample)return notice('示範資料不會儲存成你的聲音結果。',true);try{memoryStorage().setItem('guitaid.coach.v1',JSON.stringify({profile,trials,observed}));notice('已儲存摘要，沒有儲存錄音。');}catch{notice('這個瀏覽器無法儲存，仍可繼續練習。',true)}};$('#clearSaved').onclick=()=>{try{memoryStorage().removeItem('guitaid.coach.v1');notice('已清除摘要。')}catch{notice('無法存取瀏覽器儲存空間。',true)}};}
function confirmRange(low,high,sourceType){if(high-low<2&&low<=high)return notice('目前範圍太窄，無法比較低、中、高音。請再唱一段自然起伏的旋律，或填入已知的舒服範圍。',true);if(low>high)return notice('最低音不能高於最高音。',true);if(observed&&sourceType==='recorded'&&(low<observed.low||high>observed.high))return notice('請在這次測到的音域內確認；要擴大範圍，可以重新清唱。',true);profile={low,high,confirmed:true,source:sample?'sample':sourceType,measuredAt:Date.now()};const saved=!sample&&logPractice({kind:'range',low,high,source:sourceType});observed=null;skipVoice=false;trials=[];selected=null;recommendations=[];keepDraft();render();guideReply((sample?'示範：':saved?'我記住了！下次不用再測。':'已確認本次範圍，但未能儲存。')+' 舒服範圍 '+rangeText(profile)+'。'+(scoreConfirmed?'原譜也已核對，接著試唱同一句。':'下一步加入吉他譜。'),[[scoreConfirmed?'繼續這首歌的試唱':'加入我想唱的歌',()=>{if(scoreConfirmed)goto('recommend');else if(guideTitle){goto('chat');scorePrompt();}else{goto('chat');handleChat('我有想唱的歌');}}],['選擇性跟唱練習（3 秒）',()=>goto('pitch')]]);}
function targetForBand(b){if(!profile)return 60;return b==='low'?profile.low:b==='high'?profile.high:Math.round((profile.low+profile.high)/2);}
function renderPitch(){if(!profile?.confirmed){$('#content').innerHTML=card('先輕鬆唱一段給我聽','完成後，我會挑幾個你唱起來舒服的音，陪你模唱。','<button class="button" id="toVoice">回到第一步，唱一小段</button>');$('#toVoice').onclick=()=>goto('voice');return;}
const target=targetForBand(band),scored=trials.filter(t=>t.status==='scored');$('#content').innerHTML=card('先聽，再跟著唱','先聽 1 秒，再用「啊」唱 2～3 秒。收音會在 3 秒後自動停止。',`<div class="test-bands">${[['low','低一點'],['mid','中間的音'],['high','高一點']].map(([b,label])=>`<button class="test-band ${b===band?'selected':''}" data-band="${b}" aria-pressed="${b===band}"><strong>${label}</strong><small>${trials.find(t=>t.band===b&&t.status==='scored')?'已試過':'還沒試'}</small></button>`).join('')}</div><div class="actions"><button class="button secondary" id="playReference">先聽這個音</button></div>${pitchBox('聽完後，再開始模唱')}${captureButtons('換我唱唱看（3 秒）','accuracy')}<p class="help">建議戴耳機，才不會把播放器的聲音也當成你的歌聲。唱高一點不舒服就先停下。</p>${scored.map(t=>`<div class="accuracy-line"><strong>${{low:'低一點',mid:'中間的音',high:'高一點'}[t.band]}</strong><span>${t.error>900?'可能差了一個八度，再聽聽看':t.error<=35?'這次很接近參考音':t.error<=70?'已經接近，可以再試一次':t.bias>0?'這次偏高，試著放低一些':'這次偏低，試著提高一些'}</span></div>`).join('')}<div class="callout">${scored.length<3?'這不是分數競賽。多試幾個位置，我們就更知道這次哪些音比較容易掌握。':C.trialSummary(trials).replace(/（[^）]*）/g,'')}</div><div class="actions">${scored.some(t=>t.band===band)&&scored.length<3?'<button class="button" id="nextPitchBand">下一個位置，再跟唱一次</button>':''}<button class="button ${scored.length<3?'secondary':''}" id="toSongs">${scored.length>=3?'完成練習，加入想唱的歌':'先跳過，加入想唱的歌'}</button><button class="button secondary" id="toRecommendations">先看練習曲的彈法</button></div><details><summary>進階：查看音名與這次的誤差數值</summary><p class="help">目前參考音 ${C.note(target)}。以下只反映本次練習，不代表固定能力分類。</p>${scored.map(t=>`<p class="tiny">${C.note(t.targetMidi)}：誤差中位數 ${Math.round(t.error)} 音分；±50 音分內 ${Math.round(t.hitRate*100)}%。</p>`).join('')}</details>`);document.querySelectorAll('[data-band]').forEach(b=>b.onclick=()=>{endCapture(false);stopReference();band=b.dataset.band;render()});$('#playReference').onclick=()=>playReference(target);$('#toSongs').onclick=()=>{if(scoreConfirmed)goto('recommend');else if(guideTitle){goto('chat');scorePrompt();}else{goto('chat');handleChat('我有想唱的歌');}};if($('#nextPitchBand'))$('#nextPitchBand').onclick=()=>{stopReference();band=['low','mid','high'].find(b=>!scored.some(t=>t.band===b))||'mid';render();};$('#toRecommendations').onclick=()=>goto('recommend');}
function readSong(){if(!$('#songKey'))return;const low=Number($('#songLow').value),high=Number($('#songHigh').value);if(low>high)throw Error('歌曲最低音不能高於最高音。');const chords=$('#songChords').value;if(chords.trim()||!importedSong)C.parseChords(chords);song={name:importedSong?importedSong.title:scoreConfirmed?'貼上和弦譜':$('#songPreset').value==='custom'?'自訂歌曲':'練習曲 A（自編）',tonic:Number($('#songKey').value),mode:$('#songMode').value,low,high,chords};}
function renderSongNeeded(){$('#content').innerHTML=card('先加入一首想唱的歌','選好歌曲後，才知道要把它唱高或唱低。','<div class="callout">目前'+(profile?.confirmed?'已記下你確認舒服的範圍。':'還沒有你的試唱結果。')+'舒服的 Key 要連同這首歌的旋律一起判斷。</div><div class="actions"><button class="button" id="neededSong">加入歌曲連結</button><button class="button secondary" id="neededScore">我有吉他譜</button></div><button class="text-button" id="neededDemo">用模擬資料看看完整流程</button>');$('#neededSong').onclick=()=>goto('songs');$('#neededScore').onclick=()=>goto('score');$('#neededDemo').onclick=demo;}
function renderRecommend(){if(!sample&&!importedSong&&!scoreConfirmed&&!selected&&song.name==='練習曲 A（自編）')return renderSongNeeded();if(scoreConfirmed&&!scoreRangeKnown)return renderScoreCompanion();if(importedSong?.origin==='youtube'&&!importedSong.rangeConfirmed)return renderYouTubeTrial();const body=`${selected?'<details class="song-settings"><summary>檢查或重新設定歌曲資料</summary>':''}${beginnerRecommendationIntro()}<details id="advancedSong"><summary>進階設定：我知道原調、音域或和弦</summary><label>歌曲資料<select id="songPreset"><option value="practice" ${song.name==='練習曲 A（自編）'?'selected':''}>練習曲 A（自編，大調）</option><option value="custom" ${song.name!=='練習曲 A（自編）'?'selected':''}>自行輸入歌曲資料</option></select></label><div class="form-grid"><label>原曲實際調性<select id="songKey">${keyOptions(song.tonic)}</select></label><label>大小調<select id="songMode"><option value="major" ${song.mode==='major'?'selected':''}>大調</option><option value="minor" ${song.mode==='minor'?'selected':''}>小調</option></select></label>${noteSelect('原曲人聲最低音','songLow',song.low)}${noteSelect('原曲人聲最高音','songHigh',song.high)}<label class="full">原譜和弦<textarea id="songChords" maxlength="500">${esc(song.chords)}</textarea></label></div><p class="help">吉他收音能估計調性，不能可靠推得原曲的人聲音域。請從樂譜填入人聲最低、最高音，或先用自編練習曲。</p>${importedSong?'<button class="button secondary" id="confirmImportedRange">我已核對以上人聲音域</button>':''}</details><details><summary>我有吉他，想先讓你聽一段，估計原調</summary><p>彈不同和弦或旋律約 15–25 秒。只彈單一音或單一和弦無法判定整首歌的調；估計結果需要你確認。</p>${pitchBox('吉他單音（多音刷奏不顯示單音）')}${captureButtons('開始聽吉他彈奏','guitar')}<div id="guitarResults">${guitarHTML()}</div></details><div class="actions"><button class="button" id="calculate">幫我找一個舒服的版本</button></div>${selected?'</details>':''}<div id="recommendResults">${recommendHTML()}</div><div id="recommendNotice" class="notice" role="status"></div>`;$('#content').innerHTML=card('讓這首歌唱起來輕鬆一點','先找可試唱的版本，再告訴你吉他怎麼配合。',body);$('#songPreset').onchange=()=>{if($('#songPreset').value==='practice'){song={name:'練習曲 A（自編）',tonic:0,mode:'major',low:60,high:67,chords:'C Am F G'};selected=null;recommendations=[];render();}};if($('#chooseSong'))$('#chooseSong').onclick=()=>goto('songs');if($('#usePracticeSong'))$('#usePracticeSong').onclick=()=>{importedSong=null;song={name:'練習曲 A（自編）',tonic:0,mode:'major',low:60,high:67,chords:'C Am F G'};selected=null;recommendations=[];render();};if($('#confirmImportedRange'))$('#confirmImportedRange').onclick=()=>{try{readSong();importedSong.rangeConfirmed=true;$('#recommendNotice').textContent='已記下你核對的歌曲人聲範圍，可以計算可試唱的版本。';}catch(e){$('#recommendNotice').textContent=e.message;}};$('#calculate').onclick=()=>{try{if(importedSong&&!importedSong.rangeConfirmed)throw Error('歌曲的原調已有候選，但還不知道原唱在哪些高低位置唱。請在「選一首歌」提供只有原曲人聲清唱的聲音；也能先用自編練習曲體驗。');readSong();if(!profile?.confirmed)throw Error('先回到「先唱一段」完成舒服範圍確認，再來選版本。');triedRecommend=true;recommendations=C.recommend(song,profile,trials);selected=recommendations[0]||null;lessonOverride=null;quizIndex=0;quizDone=false;render();if(selected){const options=C.accompaniment(song,selected),o=options[0];chat((sample?'示範資料：':'依你本次確認的範圍，')+'可以先試 '+keyLabel(selected.tonic,selected.mode)+'，人聲約 '+C.note(selected.low)+' ～ '+C.note(selected.high)+'。\n吉他可用 '+shapeLabel(o.shape)+'、Capo '+o.capo+' 品。先慢慢試唱，再決定是否舒服。',false,[['教我為什麼這樣轉',()=>goto('learn')],['看看簡化和弦',()=>goto('chords')]]);}}catch(e){$('#recommendNotice').textContent=e.message;}};for(const id of ['songKey','songMode','songLow','songHigh','songChords'])$('#'+id).addEventListener('input',()=>{selected=null;recommendations=[];triedRecommend=false;$('#recommendResults').innerHTML='<div class="callout">歌曲資料已變更，請重新按下推薦。</div>';updateProgress();});bindRecommendationActions();bindGuitarActions();bindFriendlyRecommendation();}
function keyLabel(tonic,mode){return (mode==='minor'?C.MINOR_KEY_NAMES:C.KEY_NAMES)[tonic]+(mode==='minor'?' 小調':' 大調');}function shapeLabel(tonic){return C.KEY_NAMES[tonic]+(song.mode==='minor'?'m':'')+' 指法';}
function recommendHTML(){if(!profile?.confirmed)return '<div class="callout">先回第一步，輕鬆唱一小段並確認唱起來舒服，再來選版本。不需要自己填音名。</div>';if(!selected){if(recommendations.length===0&&song.high-song.low>profile.high-profile.low)return '<div class="callout warn">這首歌的音域寬於你目前確認的範圍。單純升降 Key 無法把整段旋律都放進去；可改唱較窄的片段、調整個別旋律，或選另一首音域較窄的歌。</div>';if(triedRecommend)return '<div class="callout warn">在上下 12 半音內找不到完全落在你確認範圍的調。請核對歌曲音域、選另一首歌，或在舒服的前提下重新確認範圍。</div>';return '<div class="callout">已記下你確認舒服的聲音範圍。按下按鈕，看看這段旋律可以怎麼唱。</div>';}
const options=C.accompaniment(song,selected);return `<div class="rec-hero"><div><small>${sample?'模擬資料的示範建議':'可優先試唱的調性'}</small><div class="rec-key">${selected.shift<0?'先試唱低一點':selected.shift>0?'先試唱高一點':'先試原來的高度'}</div><p>這個版本的調性名稱：${keyLabel(selected.tonic,selected.mode)}</p></div><div><p>${selected.shift===0?'維持原調':(selected.shift>0?'升高 ':'降低 ')+Math.abs(selected.shift)+' 個半音'}</p><small>先試唱，再確認舒適度</small></div></div><details><summary>這個建議怎麼來的？</summary><p class="help">只在你確認的舒服範圍內試算，優先讓旋律的高低兩端留一點空間；完成跟唱練習時，也會參考本次較穩的位置。這是可試唱的候選，不是保證適合你的固定 Key。</p></details><div class="capo-options">${options.slice(0,1).map((o,i)=>`<div class="capo-option ${i===0?'primary-option':''}"><div class="capo-top"><strong>${i===0?'建議先試：':''}${shapeLabel(o.shape)}</strong><span>Capo ${o.capo===0?'不夾':o.capo+' 品'}</span></div><div class="chord-row">${o.chords.map(ch=>`<button class="chord-token" data-chord="${esc(ch)}">${esc(ch)}</button>`).join('')}</div>${!o.chords.length?'<p class="help">尚未取得這首歌的原譜和弦；目前只列出可用的指法調與變調夾位置，不是完整原曲伴奏。可用「貼譜學轉調」補上原譜。</p>':''}<p class="tiny">實際發聲為 ${keyLabel(selected.tonic,selected.mode)}；這是手按的指法。${o.difficult?'仍有較難和弦，可點選查看簡化提醒。':'可用常見開放和弦起步。'}</p></div>`).join('')}</div><div class="actions"><button class="button" id="learnRecommendation">跟助教學會轉調</button><button class="button secondary" id="copyResult">複製伴奏小抄</button></div>${recommendations.length>1?`<details><summary>還有哪些 Key 可以試？</summary><div class="key-candidates">${recommendations.slice(1).map((r,i)=>`<button class="button secondary" data-alternative="${i+1}">${keyLabel(r.tonic,r.mode)} · ${C.note(r.low)}–${C.note(r.high)}</button>`).join('')}</div></details>`:''}`;}
function bindRecommendationActions(){if(scoreMatchesSong()&&selected){const entry=document.createElement('button');entry.className='button secondary';entry.id='openScoreEditor';entry.textContent='產生這份譜的可編輯新譜';entry.onclick=()=>{goto('score');if(!scoreOutput)generateScore();else scoreMessage('已保留你編輯的新譜。需要更新時，請按「產生可編輯新譜」。');};$('#recommendResults').append(entry);}if($('#learnRecommendation'))$('#learnRecommendation').onclick=()=>goto('learn');if($('#copyResult'))$('#copyResult').onclick=async()=>{const o=C.accompaniment(song,selected)[0];const text=keyLabel(selected.tonic,selected.mode)+'｜人聲 '+C.note(selected.low)+'～'+C.note(selected.high)+'｜'+shapeLabel(o.shape)+'｜Capo '+o.capo+'｜'+o.chords.join(' ')+(sample?'（模擬示範資料）':'');try{await navigator.clipboard.writeText(text);$('#recommendNotice').textContent='已複製伴奏小抄。'}catch{$('#recommendNotice').textContent=text;}};document.querySelectorAll('[data-alternative]').forEach(b=>b.onclick=()=>{readSong();selected=recommendations[Number(b.dataset.alternative)];quizIndex=0;quizDone=false;render();});document.querySelectorAll('[data-chord]').forEach(b=>b.onclick=()=>{const ch=b.dataset.chord;goto('chords');if(ch==='F'||ch==='Fmaj7')renderChords('F');else if(ch==='Bm'||ch==='Bm7')renderChords('Bm');else chat(ch+' 可以先逐弦檢查是否清楚發聲。和弦救星目前提供 F 與 Bm 的圖示；其他和弦先保持原和弦性質練習。');});}
function renderLearn(){const target=lessonOverride?.target||selected||{tonic:7,mode:'major'},src=lessonOverride?.source||(selected?song:{tonic:0,mode:'major'}),lessons=C.lesson(src,target);if(!lessons){$('#content').innerHTML=card('先把一件事學會','入門教學先練大調的和弦級數。','<p>小調的伴奏換算仍可使用，但這個逐步問答先以 C 大調轉 G 大調練習。</p><button class="button" id="majorLesson">用大調範例練習</button>');$('#majorLesson').onclick=()=>{selected=null;lessonOverride=null;renderLearn();};return;}
const q=lessons[Math.min(quizIndex,lessons.length-1)],sourceScale=C.spellScale(src.tonic),targetScale=C.spellScale(target.tonic),suffix=['','m','m','','','m','dim'],roman=['I','ii','iii','IV','V','vi','vii°'];$('#content').innerHTML=card('一起想一想，下一次就會了','保留和弦在調性中的角色，找出目標調對應的和弦。',`<div class="callout">目前練習：${C.KEY_NAMES[src.tonic]} 大調轉 ${C.KEY_NAMES[target.tonic]} 大調。歌曲實際調性與 Capo 下手按的指法，是兩個不同的步驟。</div><div class="quiz"><div class="quiz-progress">${quizDone?'這組練習已完成':'第 '+(quizIndex+1)+' / '+lessons.length+' 題'}</div>${quizDone?`<h3>這組轉調你完成了！</h3><p>你練習了「先找級數，再換成目標調的和弦」。接著換一個調再試，不看表也能回答，才更接近學會。</p><button class="button" id="newLesson">換一組轉調題</button>`:`<h3>${q.source} 是 ${C.KEY_NAMES[src.tonic]} 大調的第 ${q.degree+1} 級${suffix[q.degree]==='m'?'小':''}和弦。<br>換成 ${C.KEY_NAMES[target.tonic]} 大調後，會變成什麼？</h3><div class="answer-options">${[...q.options].sort().map(x=>`<button data-answer="${x}">${x}</button>`).join('')}</div><div id="quizFeedback" class="notice" role="status"></div><div class="actions"><button class="text-button" id="hint">給我提示</button><button class="text-button" id="reveal">看完整解釋</button></div>`}</div><details id="degreeTable" ${quizIndex<2?'open':''}><summary>需要時再看級數對照表</summary><table class="mini-table"><thead><tr><th>級數</th><th>${C.KEY_NAMES[src.tonic]} 大調</th><th>${C.KEY_NAMES[target.tonic]} 大調</th></tr></thead><tbody>${sourceScale.map((n,i)=>`<tr><td>${roman[i]}</td><td>${n+suffix[i]}</td><td>${targetScale[i]+suffix[i]}</td></tr>`).join('')}</tbody></table></details><details><summary>Capo 怎麼接進來？</summary><p>先決定適合唱的「實際調性」，再選熟悉的指法。Capo 每往上一品，會讓全部空弦音高升一個半音。</p><p>例如：C 指法配 Capo 2，實際發聲是 D 調；C 指法配 Capo 7，實際發聲是 G 調。要降低歌曲音高，須改變實際調性，而非只把 Capo 往上夾。</p></details>`);
if(quizDone){$('#newLesson').onclick=()=>{lessonOverride={target:{tonic:target.tonic===7?2:7,mode:'major'},source:{tonic:0,mode:'major'}};quizIndex=0;quizDone=false;render();};return;}
function next(){if(quizDone)return;quizIndex++;quizHints=0;if(quizIndex>=lessons.length){quizDone=true;logPractice({kind:'lesson',questions:lessons.length,from:src.tonic,to:target.tonic});}renderLearn();}
document.querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>{if(b.dataset.answer===q.answer){$('#quizFeedback').textContent='答對了！保留第 '+(q.degree+1)+' 級的角色，就會得到 '+q.answer+'。';document.querySelectorAll('[data-answer]').forEach(x=>x.disabled=true);const btn=document.createElement('button');btn.className='button';btn.textContent=quizIndex===lessons.length-1?'完成這組練習':'下一題';btn.onclick=next;$('#quizFeedback').append(document.createElement('br'),btn);chat('你答對 '+q.source+' → '+q.answer+' 了。下一題會慢慢減少提示，再試著自己找答案。');}else{$('#quizFeedback').textContent='先別急著記答案。看看目標調音階的第 '+(q.degree+1)+' 個音，再保留原本的和弦性質。';$('#degreeTable').open=true;}});$('#hint').onclick=()=>{quizHints++;$('#degreeTable').open=true;$('#quizFeedback').textContent=quizHints===1?'先從目標調音階數到第 '+(q.degree+1)+' 個音。':('這個音是 '+targetScale[q.degree]+'；'+(suffix[q.degree]==='m'?'原本是小和弦，要保留 m。':'保持原本的大和弦性質。'));};$('#reveal').onclick=()=>{$('#quizFeedback').textContent=q.source+' 在原調是第 '+(q.degree+1)+' 級；目標調第 '+(q.degree+1)+' 個音是 '+targetScale[q.degree]+'，所以對應 '+q.answer+'。';const b=document.createElement('button');b.className='button secondary';b.textContent='理解後換下一題';b.onclick=next;$('#quizFeedback').append(document.createElement('br'),b);};}
function chordDiagram(label,frets){let svg=`<svg viewBox="0 0 130 155" role="img" aria-label="${label} 和弦圖，從第六弦到第一弦 ${frets.join(' ')}"><g stroke="#9cb08e">`;for(let i=0;i<6;i++)svg+=`<path d="M25 ${30}v96" transform="translate(${i*16},0)"/>`;for(let i=0;i<=4;i++)svg+=`<path d="M25 ${30+i*24}h80" stroke-width="${i===0?3:1}"/>`;svg+='</g>';frets.forEach((f,i)=>{svg+=f>0?`<circle cx="${25+i*16}" cy="${30+(f-.5)*24}" r="6" fill="#315b3d"/>`:`<text x="${25+i*16}" y="20" text-anchor="middle" fill="#718566" font-size="13">${f===0?'○':'×'}</text>`});return svg+'<text x="65" y="147" text-anchor="middle" font-size="10" fill="#758e67">6 弦（粗）至 1 弦（細）</text></svg>';}
function renderChords(ch){page='chords';document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page==='chords'||b.dataset.page==='chat'));const f=ch==='F',cards=f?[['小 F',[-1,-1,3,2,1,1],'仍保留 F 大三和弦的組成音'],['Fmaj7',[-1,-1,3,2,1,0],'多了大七音，和聲色彩不同']]:[['Bm',[-1,2,4,4,3,2],'第 2 品橫按的原按法'],['Bm7',[-1,2,0,2,0,2],'少些伸展，但多了小七音']];$('#content').innerHTML=card('先彈得響，再慢慢彈得好','封閉和弦卡關很正常，讓每次練習都有一點成就感。',`<div class="actions"><button class="button ${f?'':'secondary'}" id="chordF">F 和弦</button><button class="button ${!f?'':'secondary'}" id="chordBm">Bm 和弦</button></div><div class="chord-diagrams">${cards.map(([n,f,t])=>`<div class="chord-diagram"><strong>${n}</strong>${chordDiagram(n,f)}<p>${t}</p></div>`).join('')}</div><p class="help">× 不彈此弦　○ 空弦　● 按弦位置</p><div class="callout">${f?'小 F 只刷第 4 至第 1 弦；食指輕壓最細兩弦的第 1 品。Fmaj7 可減少橫按負擔，但不是每首歌都能取代 F。':'Bm 原按法需要第 2 品橫按。Bm7 可減少伸展，但不是完全等價的 Bm 替代；請依歌曲試聽，不要一律替換。'}</div><h3>今天先完成這三步</h3><ol class="learning-path"><li>只壓好位置，逐弦撥，找到哪一根沒有響。</li><li>調整手指接觸位置，再連續撥清楚三次。</li><li>與前後一個和弦慢慢連接，保持穩定四拍。</li></ol><div class="faq-actions"><button id="chordAchievement">我已經有三次彈清楚了！</button><button id="slowChange">換和弦太慢，怎麼辦？</button></div><p class="tiny">簡化按法先幫助你開始；避免勉強壓弦。感到明顯不舒服就先停下休息。</p>`);$('#chordF').onclick=()=>renderChords('F');$('#chordBm').onclick=()=>renderChords('Bm');$('#chordAchievement').onclick=()=>{logPractice({kind:'chord',chord:ch,outcome:'clear'});chat('完成三次清楚發聲，很好！接著把 '+ch+' 接回前一個和弦，每四拍換一次。今天先追求穩定，速度之後再加。');};$('#slowChange').onclick=()=>{logPractice({kind:'chord',chord:ch,outcome:'difficulty'});chat('先只練兩個和弦：以 50 BPM，每四拍換一次，連續換對 8 次後再加快 5 BPM。先讓每根弦清楚發聲，不必急著完整彈完一首歌。');};}
function guitarHTML(){if(!lastGuitar)return '';if(lastGuitar.status==='insufficient')return '<p class="help">'+lastGuitar.reason+'</p>';return `<p class="help">片段調性候選（不是確定答案）：</p><div class="key-candidates">${lastGuitar.candidates.map((c,i)=>`<button class="button secondary" data-guitar-key="${i}">${esc(c.label)}</button>`).join('')}</div><p class="tiny">${lastGuitar.reason}相似度是模板相關程度，不是答對機率。點選你確認的調性，才會帶入歌曲設定。</p>`;}
function bindGuitarActions(){document.querySelectorAll('[data-guitar-key]').forEach(b=>b.onclick=()=>{try{readSong();const c=lastGuitar.candidates[Number(b.dataset.guitarKey)];song.tonic=c.tonic;song.mode=c.mode;song.name='自訂歌曲';selected=null;recommendations=[];render();notice('已更新歌曲調性；人聲最低、最高音與原譜和弦仍需你確認。');}catch(e){notice(e.message,true)}});}
function bindRecording(){if($('#recordStart'))$('#recordStart').onclick=()=>beginCapture($('#recordStart').dataset.kind);if($('#recordStop'))$('#recordStop').onclick=()=>endCapture(true);}
function recordingControls(){document.body?.classList.toggle('is-recording',!!capture||pending);if($('#recordStart')){$('#recordStart').disabled=!!capture||pending||referencePlaying;$('#recordStop').disabled=!capture&&!pending;$('#recordStop').textContent=pending?'取消開啟':'停止並分析';}document.querySelectorAll('[data-band]').forEach(b=>b.disabled=!!capture||pending);if($('#playReference'))$('#playReference').disabled=!!capture||pending;}
function release(){clearInterval(interval);interval=null;if(micStream){micStream.getTracks().forEach(t=>{t.onended=null;t.stop()});micStream=null;}try{source?.disconnect()}catch{}source=null;analyser=null;if(ctx){const closing=ctx;ctx=null;closing.close().catch(()=>{});}if($('#liveVolume'))$('#liveVolume').style.width='0%';}
async function beginCapture(kind){if(capture||pending)return;if(sample&&kind!=='range')return notice('目前是示範資料。請先按上方「開始用我的聲音測試」，建立自己的範圍後再收音。',true);if(referencePlaying)return notice('請等參考音停止後，再開始跟唱。',true);if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)return notice('麥克風需要 HTTPS 網址或 localhost，請在新版 Safari、Chrome 或 Edge 的獨立分頁開啟網站。',true);if(kind==='range'&&sample){sample=false;profile=null;observed=null;trials=[];selected=null;recommendations=[];updateProgress();}const my=++requestId;pending=true;recordingControls();notice('請允許麥克風，之後可隨時停止。');try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Object.assign(Error(),{name:'NotSupportedError'});ctx=new Audio();await ctx.resume();if(my!==requestId)return;const acquired=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1},video:false});if(my!==requestId){acquired.getTracks().forEach(t=>t.stop());return;}micStream=acquired;source=ctx.createMediaStreamSource(acquired);analyser=ctx.createAnalyser();analyser.fftSize=8192;analyser.smoothingTimeConstant=0;analyser.minDecibels=-100;analyser.maxDecibels=-10;source.connect(analyser);const now=performance.now();capture={kind,start:now,last:now,seconds:0,notes:[],frequencies:[],hist:Array(12).fill(0),recent:[],limit:CAPTURE_LIMITS[kind]||25,target:kind==='accuracy'?targetForBand(band):null,band};pending=false;micStream.getTracks().forEach(t=>t.onended=()=>endCapture(true));recordingControls();notice(kind==='accuracy'?'用「啊」穩定唱同一個音，3 秒自動停止。':kind==='range'?'自然唱有高低起伏的旋律，12 秒自動停止。':'正在收音，請繼續彈奏。');$('#liveStatus').textContent='麥克風已開啟';const raw=new Float32Array(8192),db=new Float32Array(4096),rate=ctx.sampleRate;interval=setInterval(()=>{if(!capture||!analyser)return;const now=performance.now(),dt=Math.min(.2,(now-capture.last)/1000);capture.last=now;analyser.getFloatTimeDomainData(raw);analyser.getFloatFrequencyData(db);consume(raw,db,rate,dt);const elapsed=(now-capture.start)/1000;const remaining=Math.max(0,Math.ceil(capture.limit-elapsed));$('#liveTime').textContent='剩 '+remaining+' 秒';const percent=Math.min(100,Math.round(elapsed/capture.limit*100));if($('#captureFill'))$('#captureFill').style.width=percent+'%';if($('#captureProgress'))$('#captureProgress').setAttribute('aria-valuenow',String(percent));if(elapsed>=capture.limit)endCapture(true)},100);}catch(e){if(my!==requestId)return;pending=false;release();recordingControls();const errors={NotAllowedError:'麥克風未獲允許。請到網址列的網站設定開啟麥克風，再重試。',NotFoundError:'找不到可用麥克風，請確認裝置連線。',NotReadableError:'麥克風可能被其他程式占用，請先關閉其他收音程式。',NotSupportedError:'這個瀏覽器不支援收音分析，請換新版 Safari、Chrome 或 Edge。'};notice(errors[e.name]||'無法開始收音，請確認裝置與權限後重試。',true);}}
function consume(raw,db,rate,dt){const cap=capture;if(!cap)return;const level=A.rms(raw),p=A.detectPitch(raw,rate,65,1200);$('#liveVolume').style.width=Math.min(100,Math.sqrt(level)*220)+'%';if(p){cap.recent.push(p.midi);const frames=cap.kind==='range'?2:3;if(cap.recent.length>frames)cap.recent.shift();}else cap.recent=[];const stable=p&&cap.recent.length===(cap.kind==='range'?2:3)&&cap.recent.every(n=>n===p.midi);if($('#liveStatus'))$('#liveStatus').textContent=stable?'已聽到清楚聲音':level<.006?'靠近一點，等你的聲音':'保持自然、穩定';let spectrum=null;if(cap.kind==='guitar'&&level>.006)spectrum=A.spectralChroma(db,rate,raw.length);const mono=cap.kind!=='guitar'||!spectrum||Math.max(...spectrum.chroma)>.55&&p?.quality>.97;if(stable&&mono){$('#liveNote').textContent=C.note(p.midi);$('#liveMeta').textContent=p.frequency.toFixed(1)+' Hz · '+(p.cents>=0?'+':'')+p.cents+' 音分';}else{$('#liveNote').textContent='—';$('#liveMeta').textContent=level<.006?'等待清楚的聲音':cap.kind==='guitar'?'多音刷奏：以音符分布估計':'請穩定唱一個音';}if(cap.kind==='guitar'){if(spectrum?.strength>.1){spectrum.chroma.forEach((v,i)=>cap.hist[i]+=v*dt);cap.seconds+=dt;}else if(stable){cap.hist[p.pc]+=dt;cap.seconds+=dt;}}else if(stable){cap.notes.push(p.midi);cap.frequencies.push(p.frequency);cap.hist[p.pc]+=dt;cap.seconds+=dt;}}
function endCapture(analyze=true){const cap=capture,wasPending=pending;++requestId;pending=false;capture=null;release();recordingControls();if($('#liveStatus'))$('#liveStatus').textContent='麥克風已關閉';if(!cap){if(wasPending)notice('已取消開啟，稍後取得的麥克風也會立即關閉。');return;}if(!analyze)return;if(cap.kind==='range'){const r=A.robustRange(cap.notes);if(!r||cap.seconds<3)return notice('這次清楚歌聲不足 3 秒，先靠近麥克風、關掉背景音樂，再試 12 秒。原有聲音檔案不變。',true);if(r.high-r.low<2)return notice('這次只有很接近的音高。換一段有自然高低起伏的旋律再試，不必用力唱。',true);observed={...r,source:'recorded'};sample=false;render();notice('已完成這次音域觀察。請確認其中唱起來舒服的範圍。');guideReply('聽到你的歌聲了！剛剛這段唱起來舒服嗎？如果有些音很吃力，可以再唱一段輕鬆的，不用追求極端高低音。');}else if(cap.kind==='accuracy'){const scored={...C.scoreTrial(cap.frequencies,cap.target,cap.seconds),band:cap.band,source:sample?'sample':'recorded'};if(scored.status==='insufficient')return notice('這次清楚的跟唱不足 1 秒，不計分。先聽一次，再用「啊」唱滿 2～3 秒。',true);trials=trials.filter(t=>t.band!==cap.band);trials.push(scored);const stored=sample||remember({kind:"pitch",target:cap.target,error:scored.error,hitRate:scored.hitRate,validSeconds:scored.validSeconds,source:"recorded"});render();if(!stored)chat("這台裝置無法保存這次跟唱摘要。");notice(scored.error<=35?'這次很接近剛剛的聲音，保持輕鬆就好。':scored.error>900?'可能唱到不同的高低位置，先再聽一次。':scored.bias>0?'這次偏高了，試著放低一點。':'這次偏低了，試著提高一點。');guideReply((stored&&!sample?'這次跟唱已記錄。':'這次模唱完成了。')+(scored.error>900?'可能唱到不同八度，先確認目標音再試。':scored.error<=35?'這次相當接近參考音，先保持輕鬆穩定。':'可以再慢慢聽、慢慢模唱，不需要用力追音。'));}else{lastGuitar=A.estimateKey(cap.hist,cap.seconds);$('#guitarResults').innerHTML=guitarHTML();bindGuitarActions();notice('已停止收音。調性是候選估計，請先核對再套用。');}}
async function playReference(midi){if(capture||pending)return;stopReference();try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Error();const local=new Audio();reference=local;referencePlaying=true;recordingControls();await local.resume();if(reference!==local)return;const osc=local.createOscillator(),gain=local.createGain();osc.type='sine';osc.frequency.value=C.hz(midi);gain.gain.setValueAtTime(0,local.currentTime);gain.gain.linearRampToValueAtTime(.16,local.currentTime+.03);gain.gain.setValueAtTime(.16,local.currentTime+.7);gain.gain.linearRampToValueAtTime(0,local.currentTime+.85);osc.connect(gain);gain.connect(local.destination);referencePlaying=true;notice('正在播放，先聽這個音。聲音停止後再換你唱，不用看懂音名。');osc.onended=()=>{if(reference===local){referencePlaying=false;reference=null;local.close().catch(()=>{});recordingControls();notice('參考音已停止。現在可以開始跟唱。');}};osc.start();osc.stop(local.currentTime+.9);}catch{referencePlaying=false;stopReference();notice('無法播放參考音，請確認瀏覽器聲音設定。',true);}}
function stopReference(){if(reference){reference.close().catch(()=>{});reference=null;}referencePlaying=false;recordingControls();}
function demo(){closeSession();clearSongState();guideTitle='';awaiting=null;practiceStep='listen';importedSong=null;lessonOverride=null;triedRecommend=false;endCapture(false);stopReference();sample=true;profile={low:50,high:64,confirmed:true,source:'sample'};observed={low:48,high:67,source:'sample'};trials=[['low',50,78,.2],['mid',57,16,.94],['high',64,88,.15]].map(([b,m,e,h])=>({band:b,targetMidi:m,error:e,bias:b==='low'?-e:e,hitRate:h,spread:12,status:'scored',validSeconds:4,source:'sample'}));song={name:'練習曲 A（自編）',tonic:0,mode:'major',low:60,high:67,chords:'C Am F G'};recommendations=C.recommend(song,profile,trials);selected=recommendations[0];quizIndex=0;quizDone=false;chat('先用模擬資料跑一次：舒服範圍 D3 ～ E4，中音參考 A3 這次較穩。接著把練習曲調整到這個範圍，並找吉他可用的指法與 Capo。\n這些是示範數據，不是你的歌聲結果。',false,[['看試唱分數怎麼比較',()=>goto('pitch')],['跟著學會轉調',()=>goto('learn')]]);goto('recommend');}
function handleChat(text){if(!text.trim())return;captureDialogue=!sample;dialogueSaveFailed=false;try{respondToChat(text);}finally{captureDialogue=false;if(dialogueSaveFailed)$('#chatMemoryStatus').textContent='這次對話未能寫入雲端記憶，可繼續使用助教。';else updateMemoryStatus();}}
// Context-aware conversational intents. This is a local rules engine, not an external LLM.
const simplifyMap={'测':'測','声':'聲','调':'調','练':'練','记':'記','录':'錄','谱':'譜','续':'續','还':'還','没':'沒','个':'個','么':'麼','学':'學','准':'準','觉':'覺','难':'難','帮':'幫','听':'聽','吗':'嗎','开':'開','关':'關','时':'時','钟':'鐘','过':'過','经':'經','键':'鍵','换':'換','对':'對','进':'進','步':'步','几':'幾','首':'首','这':'這','从':'從','来':'來','现':'現','为':'為','刚':'剛','吗':'嗎','完':'完','长':'長','高':'高','低':'低','虑':'慮','丢':'丟','给':'給','想':'想'};
function normalized(t){return t.replace(/[测声调练记录谱续还没个么学准觉难帮听吗开关时钟过经键换对进几这从来现为刚长虑丢给]/g,c=>simplifyMap[c]||c);}
function coachIntent(raw){
 const t=normalized(raw);
 if(awaiting==='reflection'||awaiting==='goal')return false;
 if(/^(取消|算了|先不要|先停)/.test(t)&&awaiting){resetChatIntent();chat('沒問題，我們先停在這裡。你可以隨時告訴我下一步想做什麼。');return true;}
 if(/(?:結束練習|完成練習|練完了|練完啦|今天.*(?:到這|先休息|先這樣)|先休息了|想休息了)|^(?:收工|不練了|先休息|練完|結束|完成)[。！!]*$/.test(t)){resetChatIntent();finishSession();return true;}
 if(/(?:練了|練習|今天|累積|總共|調了).*(?:多久|幾分鐘|幾次|幾天|多少次|多少天|時間|時長)|^(?:我的進度|我的進步|今天的紀錄)$/.test(t)){
   sessionTick();sessionSave();sessionStart();const rows=journal(),st=M.stats(rows),st2=M.sessionStats(rows);const today=/今天/.test(t),v=today?st2.today:st2.all;
   const times=v.sessions?'新版已有 '+v.sessions+' 段紀錄，網站內約 '+durationText(v.seconds)+'、試唱 '+v.trials+' 次、實際調 Key '+v.adjustments+' 次。':'新版還沒有可計時的練習；以前的活動沒有時長資料。';
   chat((today?'今天：':'累計練習 '+st.days+' 天。')+times+'\n'+(today?'時長只估算前景工具使用，不是實際彈奏時間。':memoryAdvice()),false,[['查看我的歷程',showJournal]]);return true;
 }
 if(/^(?:我的聲音|我的音高|我的音域|我適合什麼音域)[？?。]*$/.test(t)){resetChatIntent();const range=personalRange(),pitch=journal().find(r=>r.kind==='pitch');chat((range?'你的舒服範圍是 '+rangeText(range)+'。':'我還沒有你的舒服範圍。')+(pitch?'\n最近'+pitchSummary(pitch,M.comparison(journal(),pitch.target)?.previous):'\n尚未留下實測跟唱紀錄。'),false,[['更新我的聲音',()=>handleChat('重新測音域')],['跟唱參考音',()=>goto('pitch')],['查看我的歷程',showJournal]]);return true;}
 if(/(?:重測|重新測|再測|更新|重做|重新認識|今天.*不一樣|聲音.*變了).*(?:聲音|音域|音高|範圍)|(?:聲音|音域|範圍).*(?:重測|重新測|再測|更新|變了|不一樣)|^(?:我想測音域|測音域|重新測音域)$/.test(t)){
   resetChatIntent();observed=null;chat('可以，聲音每天都可能有些不同。我們用約 12 秒重新確認舒服範圍，確認後才會更新雲端記憶。',false,[['開始認識我的聲音',()=>goto('voice')]]);return true;
 }
 if(/(?:測|練|改善|提升|想唱得).*(?:音準|音高|跟唱|唱準)|(?:音準|音高).*(?:測試|練習)|^我想跟唱/.test(t)&&!/紀錄|記錄|上次|進步|比較/.test(t)){
   resetChatIntent();chat('先聽一個參考音，再跟唱約 3 秒。我會記下實測偏差，下次比較同一個音。',false,[['開始跟唱（3 秒）',()=>goto('pitch')]]);return true;
 }
 if(/(?:完全不會|剛開始|新手|第一次|不知道怎麼用|怎麼開始|如何開始|不懂樂理|哈囉|你好|嗨|hello|hi$)/i.test(t)&&!/^我想唱.+/.test(t)){
   resetChatIntent();const r=personalRange();
   chat(r?'沒關係，不用從頭學起。我已記住你的舒服範圍 '+rangeText(r)+'。告訴我想唱的歌，我們先練一句。':'不用擔心，先做一個最小的步驟：先輕鬆清唱約 12 秒你熟悉的旋律，唱舒服就好。我會陪你選 Key。',false,r?[['選一首歌',()=>handleChat('我有想唱的歌')],['接著練上次的歌',showNextStep]]:[['開始認識我的聲音',()=>goto('voice')],['先選歌也可以',()=>handleChat('我有想唱的歌')],['先看看示範',demo]]);return true;
 }
 if(/挫折|好難|太難|沒天分|想放棄|不想練|練.*還是不會|鼓勵我|沒信心|很沮喪|練不好/.test(t)&&!/(?:F|Bm)\s*和弦/i.test(t)){
   resetChatIntent();const last=journal().find(r=>r.kind==='reflection'),title=guideTitle||latestVersion()?.title;
   teacherReply(raw,'先別急著否定自己。彈唱一次要同時顧和弦、節奏和聲音，本來就不容易。'+(last?'上次你提到「'+last.text+'」，我們可以先從這一點處理。':title?'今天只練「'+title+'」的一句就好。':'我們先挑一小句，慢慢來。')+'\n你現在比較卡在唱不上去，還是手指換和弦？',[['唱不上去',()=>handleChat('副歌唱不上去')],['和弦按不順',()=>goto('chords')],['今天先練一小步',()=>runNextPlan(nextPracticePlan(journal()))]]);return true;
 }
 if(/(?:只有|只剩|有空|短短|只有時間).*(?:分鐘|分鍾|分|時間)|^(?:今天|我想).*(?:5|五|10|十)\s*分鐘/.test(t)){
   resetChatIntent();const plan=nextPracticePlan(journal());chat('那我們今天就練一小步，不需要唱完整首。'+plan.reason+'\n完成後跟我說「今天練完了」，我會幫你整理這次練習。',false,[[plan.label,()=>runNextPlan(plan)]]);return true;
 }
 if(/(?:繼續|接著|再練|接續).*(?:昨天|上次|之前)|(?:昨天|上次|之前).*(?:那首|歌曲|繼續|接著練)/.test(t)){
   resetChatIntent();return journalChat('繼續上次練習');
 }
 const chartCandidate=t.length>=5&&(/\n|\[[A-G][^\]]*\]|^(?:[A-G][#b]?(?:m|7|maj7)?[ |]+){2}/.test(raw));
 if(chartCandidate){let parsed;try{parsed=window.ScoreCore.parse(raw);}catch{}if(parsed?.unique.length>=2){
   resetChatIntent();if(!guideTitle){guideTitle='我的歌曲';keepDraft();}
   chat('收到和弦譜！先核對原調；如果沒有旋律音域，會用試唱感受找合適的 Key。',false,[['核對吉他譜',()=>{goto('score');$('#scoreInput').value=raw;$('#analyzeScore').onclick();}]]);return true;
 }}
 if(/^(?:我想|我要|想|可以陪我)(?:唱|練)(?:歌|吉他|一首歌|習|彈唱|高音|得更準|得更好)[嗎嗎。！!？?]*$/.test(t)){if(!awaiting)beginSongGuide();else chat('你想練哪一首歌呢？直接告訴我歌名。');return true;}
 if(!awaiting&&/^(?:我想|我要|想|可以陪我)(?:唱|練)\s*[^，。？！]{1,100}/.test(t)&&!/(?:和弦|音準|轉調|音域|練習)$/.test(t)){
   const title=raw.replace(/^(?:我想|我要|想|可以陪我)(?:唱|練|练)\s*/,'');
   if(title&&beginSongGuide())handleGuidedInput('我想唱'+title);return true;
 }
 if(selected&&/^(?:剛剛好|很舒服|唱起來舒服|這個key很舒服|這個調很舒服|可以唱了)[。！!]*$/i.test(t)){
   chat('太好了！如果剛剛確實試唱過，就把這個舒服的版本記下來。',false,[['確認這次試唱舒服',()=>{practiceStep='sing';goto('recommend');$('#versionFits')?.onclick();}]]);return true;
 }
 return false;
}
function respondToChat(text){let t=text.trim();if(!t)return;chat(t.length>1200?t.slice(0,1100)+'…（訊息已縮短顯示，譜面會使用原始文字）':t,true);if(coachIntent(t))return;if(awaiting==='title'&&teacherIntent(t))return;if(handleGuidedInput(t))return;const original=t;t=normalized(t);if(journalChat(t))return;if(!sample&&/按不響|按不好|換不過來|換太慢|不會按|還是不順/.test(t)){const ch=/Bm/i.test(t)?'Bm':/(?:^|[^A-Za-z])F(?:[^A-Za-z]|$)/i.test(t)?'F':null;if(ch)logPractice({kind:'chord',chord:ch,outcome:'difficulty'});}if(selected&&/太高|唱不上去|唱不上|降(?:低|調|key|一點)|低一點|太低|升(?:高|調|key|一點)|高一點/i.test(t)){if(!song.chords.trim()){chat('先加入可核對的吉他譜，我才能一起更新和弦與變調夾。',false,[['加入吉他譜',()=>goto('score')]]);return;}const down=/太高|唱不上|降|低一點/i.test(t);chat('可以先'+(down?'降低':'升高')+'一個半音，再唱同一句比較舒服度。',false,[[down?'試唱低一點':'試唱高一點',()=>{practiceStep='sing';goto('recommend');const before=selected?.shift;$('#'+(down?'lowerVersion':'higherVersion'))?.onclick();chat(selected&&selected.shift!==before?'已'+(down?'降低':'升高')+'一個半音。再聽和弦、唱同一句比較。':'暫時無法再調，請查看練習頁的範圍提醒。');}]]);return;}if(!selected&&/太高|唱不上去|唱不上|降(?:低|調|key|一點)|低一點|太低|升(?:高|調|key|一點)|高一點/i.test(t)){chat('先選一首想唱的歌，並確認你的舒服範圍，我才能幫你調整成比較舒服的版本。',false,[['認識我的聲音',()=>goto('voice')],['加入歌曲',()=>goto('songs')]]);return;}if(/^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//i.test(t)){chat('收到這首歌的 YouTube 連結！你可以先預覽，再加入吉他譜。',false,[['開啟歌曲',()=>{songLink=t;goto('songs');loadYouTube();}]]);return;}if(teacherIntent(original))return;if(!/Bm/i.test(t)&&(/^F(?:\s|$)|F\s*(?:和弦|簡化)|封閉|按不響/i.test(t))){chat('先從小 F 開始，保留 F 大三和弦的音；Fmaj7 是另一種和聲色彩，不一定能直接取代。',false,[['看 F 和弦按法',()=>goto('chords')]]);}else if(/Bm/i.test(t)){chat('Bm 可以先分開練橫按與其他手指；Bm7 會改變和弦色彩，需要依歌曲試聽。',false,[['看 Bm 和弦按法',()=>{goto('chords');renderChords('Bm');}]]);}else if(/capo|變調夾/i.test(t))chat('Capo 每夾高一品，實際聲音就升一個半音。\n例如 C 指法 + Capo 2 = D 調。先選適合唱的實際調，再決定用哪組指法來彈。',false,[['看伴奏建議',()=>goto('recommend')]]);else if(/貼譜|吉他譜|和弦譜/.test(t)){chat('貼上文字和弦譜或上傳譜圖後，我會找出調性線索，一起核對再轉調。單靠和弦譜不能知道人聲最高及最低音。',false,[['加入吉他譜',()=>goto('score')]]);}else if(/轉調|級數/.test(t)){chat('先找原和弦的級數，再把同一個級數放到目標調。我們一次練一個和弦，答錯時我會給提示。',false,[['開始轉調小練習',()=>goto('learn')]]);}else if(/音準|高音|中音|低音|唱準/.test(t)){chat('先跟著參考音唱，再用實際誤差比較這次的表現。沒有參考旋律時，不能只因為音高改變就判定走音。',false,[['開始音準跟唱',()=>goto('pitch')]]);}else if(/音域|聲音|開始|flow/.test(t)){chat('先輕鬆清唱約 12 秒，確認舒服的範圍。跟唱 3 秒是選擇性練習。沒有麥克風也可以先體驗示範。',false,[['開始認識我的聲音',()=>goto('voice')],['先體驗一次',demo]]);}else if(/key|伴奏|推薦|調性/i.test(t)){chat('歌曲的原調、最低音與最高音，加上你確認的舒服範圍，才能計算可試唱的 Key。先選適合唱的版本，再配吉他指法。',false,[['看適合我的版本',()=>goto('recommend')]]);}else if(/LINE/i.test(t))chat('現在直接在這個網頁練習就可以。你可以用右上角的分享按鈕邀朋友一起試試。');else teacherReply(original,'我可能還沒理解你的意思。你可以直接跟我說「我想唱某首歌」、「副歌唱不上去」或「我今天練了多久」。我會陪你找到下一步。',[['選一首想唱的歌',()=>handleChat('我有想唱的歌')],['我的練習歷程',showJournal]]);}
function readableScoreHTML(text){return text.split('\n').map(line=>{if(/^\s*\{(?:key|capo|title):/i.test(line))return '';const matches=[...line.matchAll(/\[([^\]]*)\]/g)].filter(m=>window.ScoreCore.valid(m[1].trim()));if(matches.length){let html='';if(matches[0].index>0)html+='<span class="lyric-phrase"><b>&nbsp;</b><span>'+esc(line.slice(0,matches[0].index))+'</span></span>';matches.forEach((m,i)=>{const end=matches[i+1]?.index??line.length;html+='<span class="lyric-phrase"><b>'+esc(m[1])+'</b><span>'+esc(line.slice(m.index+m[0].length,end)||'　')+'</span></span>';});return '<div class="lyric-line">'+html+'</div>';}return '<div class="score-line">'+esc(line||'　')+'</div>';}).join('');}
function renderScoreCompanion(){if(!profile?.confirmed&&!skipVoice){$('#content').innerHTML=card('先認識你的聲音','已保留你加入的吉他譜。唱一段後，再一起試合適的版本。','<button class="button" id="companionVoice">先唱一小段（12 秒）</button><button class="button secondary" id="companionSkip">先略過聲音，直接試唱</button>');$('#companionVoice').onclick=()=>goto('voice');$('#companionSkip').onclick=skipVoiceStep;return;}if(!scoreMatchesSong()){song={...song,name:guideTitle||'貼上和弦譜',tonic:scoreConfirmed.tonic,mode:scoreConfirmed.mode,chords:scoreParsed.unique.map(ch=>C.transpose(ch,scoreConfirmed.capo,scoreConfirmed.tonic,scoreConfirmed.mode)).join(' ')};selected=null;}if(!selected){const step=initialTrialShift;practiceStep='listen';selected={tonic:C.mod(song.tonic+step),mode:song.mode,shift:step,low:song.low+step,high:song.high+step,preliminary:true};}const o=C.accompaniment(song,selected)[0],text=window.ScoreCore.rewrite(scoreParsed,o.shape-scoreConfirmed.shapeTonic,o.shape,song.mode,o.capo),label=keyLabel(selected.tonic,song.mode),lines=text.split("\n").filter(line=>!/^\s*\{(?:key|capo|title):/i.test(line)).filter(line=>line.trim()),preview=lines.slice(0,3).join("\n"),rest=lines.slice(3).join("\n"),trialInstrument=`<div class="trial-instrument"><strong>${shapeLabel(o.shape)}</strong><span>${o.capo?'Capo '+o.capo+' 品':'不用變調夾'}</span></div>`,trialSheet=`<section class="reading-sheet trial-sheet"><div class="sheet-heading"><strong>你的轉調練習譜</strong></div>${readableScoreHTML(preview)}${rest?'<details><summary>展開其餘譜面</summary>'+readableScoreHTML(rest)+'</details>':''}</section>`;$('#content').innerHTML=card('跟著做，唱一句','先聽一個和弦，再彈一下、唱一句。',`<div id="recommendResults"></div><div class="actions"><button class="button secondary" id="copyCompanion">複製這個版本</button><button class="button secondary" id="editCompanion">修改原譜</button></div><div id="companionNotice" class="notice" role="status"></div><details><summary>和弦怎麼換？點一個看按法</summary><div class="chord-mapping">${scoreParsed.unique.map((ch,i)=>`<button class="chord-token" data-companion-chord="${i}">${esc(ch)} 改成 ${esc(o.chords[i])}</button>`).join('')}</div><div id="companionDiagram"></div></details><button class="text-button" id="companionLearn">帶我學一個和弦怎麼轉</button><p class="help">只根據和弦轉調，是否舒服由你試唱確認。</p>`);bindFriendlyRecommendation(trialInstrument,trialSheet);$('#copyCompanion').onclick=async()=>{const output='GuitAId 轉調練習譜\n試唱：'+label+'\n'+shapeLabel(o.shape)+' · Capo '+o.capo+' 品\n依已確認原譜轉換，仍需試唱確認\n\n'+text;try{await navigator.clipboard.writeText(output);$('#companionNotice').textContent='已複製這個版本。';}catch{$('#companionNotice').textContent='無法自動複製，請選取譜面文字複製，或回原譜頁下載。';}};$('#editCompanion').onclick=()=>goto('score');$('#companionLearn').onclick=()=>goto('learn');document.querySelectorAll('[data-companion-chord]').forEach(b=>b.onclick=()=>{const ch=o.chords[Number(b.dataset.companionChord)];let frets;try{frets=window.ArrangementCore.fingering(ch)}catch{}$('#companionDiagram').innerHTML=(frets?'<div class="chord-diagram"><strong>'+esc(ch)+'</strong>'+practiceDiagram(ch,frets)+'</div>':'<p class="help">'+esc(ch)+' 暫無可靠按法圖；仍可聽合成和弦音。</p>')+'<button class="button secondary" id="hearCompanionChord">去聽 '+esc(ch)+' 和弦</button>';$('#hearCompanionChord').onclick=()=>{stopReference();practiceChordIndex=Number(b.dataset.companionChord);practiceStep='listen';renderRecommend();bindRecording();focusStage('#guideCurrent');};});}

function scoreMatchesSong(){
 if(!scoreConfirmed||!scoreParsed||scoreParsed.warnings.length||song.tonic!==scoreConfirmed.tonic||song.mode!==scoreConfirmed.mode)return false;
 try{const current=C.parseChords(song.chords).map(ch=>C.transpose(ch,0,scoreConfirmed.tonic,scoreConfirmed.mode)).join(' ');return current===scoreParsed.unique.map(ch=>C.transpose(ch,scoreConfirmed.capo,scoreConfirmed.tonic,scoreConfirmed.mode)).join(' ');}catch{return false;}
}
function scoreMessage(text,error=false){const el=$('#scoreNotice');if(el){el.textContent=text;el.classList.toggle('error',error);}}
function renderScore(){if(scoreConfirmed&&!scoreMatchesSong()){selected=null;recommendations=[];scoreRangeKnown=false;song={...song,name:guideTitle||'貼上和弦譜',tonic:scoreConfirmed.tonic,mode:scoreConfirmed.mode,chords:scoreParsed.unique.map(ch=>C.transpose(ch,scoreConfirmed.capo,scoreConfirmed.tonic,scoreConfirmed.mode)).join(' ')};}const S=window.ScoreCore;const unique=scoreParsed?.unique||[];const defaultRoot=scoreChoice?.tonic??scoreCandidates[0]?.tonic??0;const defaultMode=scoreChoice?.mode??scoreCandidates[0]?.mode??'major';const inferred=scoreParsed?`${scoreBeginnerKeyHTML()}<details id="scoreKeyAdvanced"><summary>我想知道怎麼判斷，或調整原調與 Capo</summary><h3>先觀察調性線索</h3><p class="help">辨識到 ${scoreParsed.tokens.length} 個和弦標記、${unique.length} 種寫法。${scoreParsed.declared?'譜面標示：'+esc(scoreParsed.declared)+'；仍需核對它指的是指法還是實際調性。':''}</p><div class="chord-row">${unique.map(ch=>`<span class="chord-token">${esc(ch)}</span>`).join('')}</div>${scoreParsed.warnings.length?'<div class="callout warn">'+scoreParsed.warnings.map(esc).join('<br>')+'<br>請先修正這些位置，再產生新譜。</div>':''}<div class="key-candidates">${scoreCandidates.length?scoreCandidates.map((k,i)=>`<button class="button secondary" data-score-key="${i}">${esc(k.label)}</button>`).join(''):'<p class="help">和弦種類太少，無法提出有意義的調性候選。你仍可從樂譜或試聽確認後自行指定。</p>'}</div>${scoreCandidates[0]?`<p class="help">首選線索：${esc(scoreCandidates[0].matches.join('、'))} 可放進 ${esc(scoreCandidates[0].label)} 的常見和弦集合。借用和弦、轉調與關係大小調都可能造成歧義，這不是確定答案。</p>`:''}<div class="form-grid"><label>你想先採用的譜面調性<select id="scoreKey">${keyOptions(defaultRoot)}</select></label><label>大小調<select id="scoreMode"><option value="major" ${defaultMode==='major'?'selected':''}>大調</option><option value="minor" ${defaultMode==='minor'?'selected':''}>小調</option></select></label><label>原譜 Capo（手按和弦另外加高幾品）<select id="scoreCapo">${Array.from({length:13},(_,i)=>`<option value="${i}" ${i===(scoreConfirmed?.capo??scoreParsed.capo)?'selected':''}>${i===0?'不夾／譜上是實際和弦':i+' 品，譜上是指法和弦'}</option>`).join('')}</select></label><label>想一想：這一段最後停在哪個和弦？<select id="scoreEnding"><option value="">請選擇</option>${unique.map(ch=>`<option value="${esc(ch)}">${esc(ch)}</option>`).join('')}<option value="unknown">我還不確定</option></select></label></div><div id="scoreReason" class="callout">結尾停留的和弦是線索之一，請配合整段歌曲與樂譜確認；它不一定就是主和弦。</div><button class="button" id="confirmScoreKey">確認／暫採這個調，繼續練習</button></details>`:'';
const confirmed=scoreConfirmed?`<div class="score-ready"><h3>譜已準備好</h3><p>已採用：譜面 ${keyLabel(scoreConfirmed.shapeTonic,scoreConfirmed.mode)}，Capo ${scoreConfirmed.capo}，實際發聲 ${keyLabel(scoreConfirmed.tonic,scoreConfirmed.mode)}。</p><button class="button" id="scoreToPlay">${initialTrialShift?(initialTrialShift<0?'先降一點，開始試唱':'先升一點，開始試唱'):'開始試唱'}</button></div><details><summary>我有原唱人聲音域，想做更精準的推薦</summary><h3>再對照人聲與你的舒服範圍</h3><p class="help">和弦譜沒有旋律高低資料。只有在你已知這段人聲最低、最高音時，才會提供個人化 Key 建議。</p><div class="form-grid">${noteSelect('這段人聲最低音（須自行核對）','scoreLow',song.low)}${noteSelect('這段人聲最高音（須自行核對）','scoreHigh',song.high)}</div><label class="score-check"><input type="checkbox" id="scoreRangeConfirmed" ${scoreRangeKnown?'checked':''}>我已核對以上是這段旋律的實際人聲音域</label><div class="actions"><button class="button" id="recommendScore">用我的舒服音域推薦轉調</button><button class="button secondary" id="scoreVoice">先確認我的舒服音域</button></div></details><details id="manualTranspose" ${scoreOutput?'open':''}><summary>手動轉調、編輯或下載新譜</summary><h3>選擇想試的高度</h3><div class="actions"><button class="button secondary" id="scoreLower">想唱低一點</button><button class="button secondary" id="scoreOriginal">先維持原本高度</button><button class="button secondary" id="scoreHigher">想唱高一點</button></div><p class="help">這是試唱方向，不是已驗證適合你的 Key。選好後可以生成新的和弦文字譜，再慢慢試唱。</p><details><summary>進階：選擇目標調與指法／Capo</summary><div class="form-grid"><label>目標實際調性<select id="scoreTarget">${keyOptions(selected?.tonic??scoreConfirmed.tonic)}</select></label><label>新譜顯示方式<select id="scoreFormat"><option value="concert" ${scoreFormat==='concert'?'selected':''}>實際和弦（不使用 Capo）</option>${scoreShapeOptions()}</select></label></div><p class="help">${selected&&scoreRangeKnown?'已帶入依音域計算的候選 Key，你仍可自行修改並試唱。':'目前可自行選 Key 練習轉調，尚不代表已評估它適合你唱。'}</p></details><button class="button" id="generateScore">幫我產生可以修改的新譜</button><div id="scoreGenerated"></div></details>`:'';
const parsed=!!scoreParsed,confirmedKey=!!scoreConfirmed;
const entry=`<div class="score-entry">${scanUploadHTML()}<details id="manualScoreInput" ${!parsed&&!scanPages.length?'open':''}><summary>貼上文字和弦譜</summary><label>原始文字和弦譜<textarea id="scoreInput" rows="5" maxlength="30000" placeholder="G    Em    C    D\n[G]歌詞也能用括號標示[Em]和弦">${esc(scoreText)}</textarea></label><div class="actions score-entry-actions"><button class="button" id="analyzeScore">分析和弦，下一步</button><button class="text-button" id="exampleScore">使用自編範例</button></div><p class="tiny">支援獨立和弦行或 [G] 歌詞 [Em] 格式。</p></details></div>`;
$('#content').innerHTML=card(confirmedKey?'開始試唱':parsed?'確認原調':'加入吉他譜',confirmedKey?'唱同一句，找到更舒服的 Key。':parsed?'先採用一個調，再用試唱確認。':'選擇檔案或貼上文字譜。',`<div id="scoreNotice" class="notice" role="status"></div><div id="scoreAnalysis">${confirmedKey?confirmed+'<details><summary>修改原調或變調夾</summary>'+inferred+'</details>':inferred}</div>${parsed?'<details id="editSourceScore"><summary>重新查看或修改原譜</summary>'+entry+'</details>':entry}`);
$('#scoreInput').oninput=()=>{scoreText=$('#scoreInput').value;scoreParsed=null;scoreCandidates=[];scoreChoice=null;scoreConfirmed=null;scoreRangeKnown=false;scoreOutput='';scoreOutputEdited=false;selected=null;recommendations=[];$('#scoreAnalysis').innerHTML='';scoreMessage('原譜已變更，請按「分析和弦，下一步」。');updateProgress();};$('#exampleScore').onclick=()=>{scoreText='{title: 自編練習段}\n{key: G}\n{capo: 0}\n[主歌]\nG    Em    C    D\n[G]慢慢找到[Em]自己的聲音\n[C]一起向前[D]再回到[G]家';scoreParsed=null;scoreConfirmed=null;scoreOutput='';scoreOutputEdited=false;scoreRangeKnown=false;scoreChoice=null;selected=null;recommendations=[];renderScore();focusStage('#manualScoreInput');};$('#analyzeScore').onclick=()=>{try{scoreText=$('#scoreInput').value;scoreParsed=S.parse(scoreText);scoreCandidates=S.candidates(scoreParsed);scoreChoice=scoreCandidates[0]||{tonic:0,mode:'major'};scoreConfirmed=null;scoreOutput='';scoreOutputEdited=false;renderScore();focusStage('#scoreAnalysis');guideReply('找到 '+scoreParsed.unique.length+' 種和弦。請確認暫採的原調。');}catch(e){scoreMessage(e.message,true);focusStage('#scoreNotice')}};
bindScanUI();if(!scoreParsed)return;if($('#repairScore'))$('#repairScore').onclick=()=>{if($('#editSourceScore'))$('#editSourceScore').open=true;$('#manualScoreInput').open=true;focusStage('#manualScoreInput');};if($('#openScoreKey'))$('#openScoreKey').onclick=()=>{$('#scoreKeyAdvanced').open=true;focusStage('#scoreKeyAdvanced');};
document.querySelectorAll('[data-score-key]').forEach(b=>b.onclick=()=>{scoreChoice=scoreCandidates[Number(b.dataset.scoreKey)];$('#scoreKey').value=String(scoreChoice.tonic);$('#scoreMode').value=scoreChoice.mode;invalidateScoreConfirmation();explainEnding();});for(const id of ['scoreKey','scoreMode','scoreCapo'])$('#'+id).onchange=()=>{scoreChoice={tonic:Number($('#scoreKey').value),mode:$('#scoreMode').value};invalidateScoreConfirmation();explainEnding();};$('#scoreEnding').onchange=explainEnding;
$('#confirmScoreKey').onclick=()=>{try{if(scoreParsed.warnings.length)throw Error('請先修正未辨識的和弦行，避免產生一份只有部分和弦轉調的新譜。');const shapeTonic=Number($('#scoreKey').value),mode=$('#scoreMode').value,capo=Number($('#scoreCapo').value);practiceStep='listen';importedSong=null;scoreConfirmed={shapeTonic,mode,capo,tonic:C.mod(shapeTonic+capo)};scoreChoice={tonic:shapeTonic,mode};scoreRangeKnown=false;selected=null;recommendations=[];triedRecommend=false;lessonOverride=null;scoreOutput='';scoreOutputEdited=false;song={...song,name:guideTitle||'貼上和弦譜',tonic:scoreConfirmed.tonic,mode,chords:scoreParsed.unique.map(ch=>C.transpose(ch,capo,scoreConfirmed.tonic,mode)).join(' ')};guideTitle=guideTitle||song.name;keepDraft();render();guideReply('已核對「'+guideTitle+'」的譜面：暫採 '+keyLabel(shapeTonic,mode)+'，Capo '+capo+' 品。'+(profile?.confirmed||skipVoice?'接下來先唱一句，看看是否舒服。':'接下來先確認你的舒服聲音。'));focusStage('#scoreAnalysis');}catch(e){scoreMessage(e.message,true);focusStage('#scoreNotice')}};
if($('#acceptAutoScore'))$('#acceptAutoScore').onclick=()=>{$('#scoreEnding').value='unknown';$('#confirmScoreKey').onclick();};
if(!scoreConfirmed)return;
if($('#scoreToPlay'))$('#scoreToPlay').onclick=()=>{practiceChordIndex=0;if(!scoreRangeKnown)selected=null;practiceStep='listen';goto('recommend')};
for(const id of ['scoreLow','scoreHigh'])$('#'+id).onchange=()=>{scoreRangeKnown=false;$('#scoreRangeConfirmed').checked=false;selected=null;recommendations=[];scoreOutput='';scoreOutputEdited=false;$('#scoreGenerated').innerHTML='';scoreMessage('人聲音域已修改，請重新核對、勾選並推薦轉調。');updateProgress();};$('#scoreVoice').onclick=()=>goto('voice');$('#recommendScore').onclick=()=>{try{if(!$('#scoreRangeConfirmed').checked)throw Error('請先核對人聲最低、最高音並勾選確認；和弦譜本身無法提供這個資料。');if(!profile?.confirmed)throw Error('先回到「先唱一段」完成舒服範圍確認，再來選版本。');const low=Number($('#scoreLow').value),high=Number($('#scoreHigh').value);if(low>high)throw Error('人聲最低音不能高於最高音。');song={...song,low,high};scoreRangeKnown=true;keepDraft();recommendations=C.recommend(song,profile,trials);selected=recommendations[0]||null;triedRecommend=true;scoreOutput='';scoreOutputEdited=false;if(!selected)throw Error(high-low>profile.high-profile.low?'歌曲音域比你確認的範圍更寬，單純轉調仍無法完整容納。':'在上下 12 半音找不到可完整放入舒服範圍的調，請核對音域。');renderScore();scoreMessage('推薦先試 '+keyLabel(selected.tonic,selected.mode)+'，旋律約 '+C.note(selected.low)+' ～ '+C.note(selected.high)+'。也可以到「推薦伴奏」比較指法與 Capo。');chat('依目前已確認的音域，先試 '+keyLabel(selected.tonic,selected.mode)+'。在生成整份新譜前，我們也可以先練一個和弦怎麼換。',false,[['一起學轉調',()=>goto('learn')],['比較指法與 Capo',()=>goto('recommend')]]);updateProgress();}catch(e){scoreMessage(e.message,true);focusStage('#scoreNotice');updateProgress();}};
$('#scoreTarget').onchange=()=>{selected=null;scoreOutput='';scoreOutputEdited=false;$('#scoreGenerated').innerHTML='';$('#scoreFormat').innerHTML='<option value="concert">實際和弦（不使用 Capo）</option>'+scoreShapeOptions(Number($('#scoreTarget').value));scoreFormat='concert';scoreMessage('這是你自行選擇的目標調，請先試唱確認；若要個人化推薦，請重新按上方音域推薦。');updateProgress();};$('#scoreFormat').onchange=()=>{scoreFormat=$('#scoreFormat').value;};for(const [id,delta]of [['scoreLower',-2],['scoreOriginal',0],['scoreHigher',2]])$('#'+id).onclick=()=>{$('#scoreTarget').value=String(C.mod(scoreConfirmed.tonic+delta));$('#scoreTarget').onchange();scoreMessage(delta===0?'先維持原本高度，可以選一種較熟悉的指法來彈。':delta<0?'先試比原曲低一點的版本，再聽聽唱起來是否舒服。':'先試比原曲高一點的版本；覺得吃力就不要勉強。');};$('#generateScore').onclick=()=>{if(scoreOutputEdited&&!window.confirm('重新生成會取代你手動修改的新譜。確定重新生成嗎？'))return;generateScore();if($('#scoreEditor'))focusStage('#scoreGenerated');};if(scoreOutput)renderScoreEditor();}
function invalidateScoreConfirmation(){if(scoreConfirmed){scoreConfirmed=null;scoreOutput='';scoreOutputEdited=false;selected=null;recommendations=[];scoreMessage('原調或 Capo 已變更，請重新按「確認／暫採這個調」。',true);for(const id of ['generateScore','recommendScore','scoreToPlay'])if($('#'+id))$('#'+id).disabled=true;}}
function explainEnding(){const ending=$('#scoreEnding').value;const tonic=Number($('#scoreKey').value),mode=$('#scoreMode').value;const root=ending.match(/^([A-G](?:#|b)?)/);$('#scoreReason').textContent=ending==='unknown'?'沒關係，可以先暫採候選調性，試彈後再修正。結尾只是其中一個線索。':root&&C.PC[root[1]]===tonic?'你選的結尾和弦根音與 '+keyLabel(tonic,mode)+' 主音相同，支持這個候選；仍請用整段歌曲核對。':'結尾和弦不一定是主和弦。請比較整段和弦、旋律的停留感與譜面標示，再選擇暫採的調性。';}
function scoreShapeOptions(target=selected?.tonic??scoreConfirmed?.tonic??0){if(!scoreConfirmed)return '';return C.accompaniment(song,{tonic:target,mode:scoreConfirmed.mode}).map(o=>`<option value="shape:${o.shape}" ${scoreFormat==='shape:'+o.shape?'selected':''}>${shapeLabel(o.shape)} · Capo ${o.capo} 品</option>`).join('');}
function generateScore(){if(!scoreConfirmed||!scoreParsed)return scoreMessage('請先確認原調與原譜 Capo。',true);const target=$('#scoreTarget')?Number($('#scoreTarget').value):selected?.tonic??scoreConfirmed.tonic;const fmt=$('#scoreFormat')?$('#scoreFormat').value:scoreFormat;scoreFormat=fmt;const chordTonic=fmt.startsWith('shape:')?Number(fmt.split(':')[1]):target,capo=fmt==='concert'?0:C.mod(target-chordTonic),delta=chordTonic-scoreConfirmed.shapeTonic;const rewritten=window.ScoreCore.rewrite(scoreParsed,delta,chordTonic,scoreConfirmed.mode,capo);const profileText=selected&&scoreRangeKnown?'依本次音域資料建議，仍需試唱確認':'自行選調練習，尚未確認適合個人音域';scoreOutput='GuitAId 轉調練習譜\n實際發聲：'+keyLabel(target,scoreConfirmed.mode)+'\n譜面和弦：'+keyLabel(chordTonic,scoreConfirmed.mode)+'｜Capo '+capo+' 品\n原譜：'+keyLabel(scoreConfirmed.shapeTonic,scoreConfirmed.mode)+' 指法｜Capo '+scoreConfirmed.capo+' 品\n'+profileText+'\n\n'+rewritten;scoreOutputEdited=false;renderScoreEditor();scoreMessage('新譜已生成，原譜仍保留在上方。你可以修改文字，再複製或下載；轉調不會自動改寫旋律。');}
function renderScoreEditor(){const area=$('#scoreGenerated');if(!area)return;area.innerHTML='<h3 style="margin-top:20px">你的可編輯新譜</h3><label>轉調後文字<textarea id="scoreEditor" rows="14">'+esc(scoreOutput)+'</textarea></label><p class="help">原歌詞、段落與括號位置會保留；和弦長度改變可能影響純文字對齊，可在這裡微調。手動編輯不會再次自動轉調。</p><div class="actions"><button class="button secondary" id="copyScore">複製新譜</button><button class="button" id="downloadScore">下載文字譜 .txt</button><button class="button secondary" id="scoreLesson">練習轉調原理</button></div>';$('#scoreEditor').oninput=()=>{scoreOutput=$('#scoreEditor').value;scoreOutputEdited=true;};$('#copyScore').onclick=async()=>{scoreOutput=$('#scoreEditor').value;try{await navigator.clipboard.writeText(scoreOutput);scoreMessage('已複製目前編輯的新譜。');}catch{scoreMessage('這個瀏覽器未允許複製，請直接選取新譜文字複製。',true)}};$('#downloadScore').onclick=()=>{scoreOutput=$('#scoreEditor').value;const url=URL.createObjectURL(new Blob(['\uFEFF'+scoreOutput],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='GuitAId_轉調練習譜.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);scoreMessage('已下載目前編輯的新譜，原譜仍保留。');};$('#scoreLesson').onclick=()=>{if(!selected){const tonic=Number($('#scoreTarget').value),shift=C.mod(tonic-song.tonic);lessonOverride={source:{tonic:song.tonic,mode:song.mode},target:{tonic,mode:song.mode}};}goto('learn');};}

let chartEdits={},chartEditIndex=null,practiceAudio=null;
function activeChart(){if(importedSong?.origin!=='youtube'||song.name!==importedSong.title)return null;const original=songAnalysis?.result?.chart;if(!window.ArrangementCore?.validChart(original))return null;return {...original,cells:original.cells.map((c,i)=>chartEdits[i]?{...c,chord:chartEdits[i],uncertain:chartEdits[i]==='?'}:c)};}
function chartView(){const chart=activeChart();return chart?window.ArrangementCore.view(chart,song.tonic,selected.tonic,song.mode):null;}
function practiceChartHTML(){const chart=activeChart();if(!chart)return '<div class="callout">這次分析尚未取得和弦時間表。回到歌曲重新分析，就會同時抓取練習和弦；也可以直接丟入原譜。</div>';const R=window.ArrangementCore,v=chartView(),unique=[...new Set(v.cells.map(c=>c.chord).filter(c=>c!=='?'))];return `<section class="practice-sheet"><span class="tag">從這首歌音訊自動聽寫 · 練習版</span><h3>你的彈唱練習譜</h3><p><strong>${v.capo?'變調夾夾第 '+v.capo+' 格':'不用夾變調夾'}</strong>，照下面的和弦按。先每格向下刷一下，換和弦時放慢。</p><p class="help">自動簡化成大／小和弦，可能與原曲不同；目前 ${v.cells.filter(c=>c.chord==='?').length} 格待確認。「?」先停刷，不要硬猜。每四格排成一列方便閱讀，並非已判定拍號。</p><div class="actions"><button class="button" id="playPractice">聽慢速練習伴奏</button><button class="button secondary" id="stopPractice" disabled>停止</button><button class="button secondary" id="copyPracticeScore">複製譜</button><button class="button secondary" id="downloadPracticeScore">下載譜</button></div><div id="practiceStatus" class="notice" role="status">這是依和弦合成的練習聲音，不是原曲錄音；每拍約 1 秒。</div><div class="practice-grid" aria-label="自動聽寫和弦練習譜">${v.cells.map((c,i)=>`<button class="practice-cell ${c.uncertain?'uncertain':''}" data-practice-cell="${i}" aria-label="${R.time(c.start)}，${esc(c.chord)}，點擊修改或從這裡練"><small>${R.time(c.start)}</small><strong>${esc(c.chord)}</strong></button>`).join('')}</div><div id="practiceEdit"></div><details><summary>不會按？看看這份譜的按法</summary><p class="help">圖上的 0 是變調夾位置；品數從變調夾重新算起。× 不彈，○ 空弦。F 使用小 F，Bm 使用四弦按法，保留原和弦音。</p><div class="chord-diagrams practice-fingerings">${unique.map(ch=>`<div class="chord-diagram"><strong>${esc(ch)}</strong>${practiceDiagram(ch,R.fingering(ch))}</div>`).join('')}</div></details><details><summary>聽起來不一樣時怎麼辦？</summary><p>點一下和弦格可以修改，或從那一格開始聽。這版還沒有辨識七和弦、轉位、歌詞、六線譜或精確段落。若想更貼近原曲，可以上傳原譜圖片／PDF，再一起修正。</p><p class="help">估計速度：${chart.tempo?chart.tempo+' 拍／分鐘':'拍點不明，暫用一秒一格'}。? 的位置未確認。升降 Key 會同步重算整份譜與變調夾，不會改變 YouTube 原音。</p></details></section>`;}
function practiceDiagram(label,frets){if(!frets)return '';const pressed=frets.filter(f=>f>0),start=Math.max(...pressed)>4?Math.min(...pressed):1;let svg=`<svg viewBox="0 0 150 165" role="img" aria-label="${esc(label)} 按法，從第 ${start} 品開始"><g stroke="#9cb08e">`;for(let i=0;i<6;i++)svg+=`<path d="M35 30v96" transform="translate(${i*16},0)"/>`;for(let i=0;i<=4;i++)svg+=`<path d="M35 ${30+i*24}h80" stroke-width="${i===0&&start===1?3:1}"/>`;svg+='</g>';if(start>1)svg+=`<text x="5" y="46" font-size="13">${start}品</text>`;frets.forEach((f,i)=>svg+=f>0?`<circle cx="${35+i*16}" cy="${30+(f-start+.5)*24}" r="6" fill="#315b3d"/>`:`<text x="${35+i*16}" y="20" text-anchor="middle" font-size="13">${f===0?'○':'×'}</text>`);return svg+'<text x="75" y="153" text-anchor="middle" font-size="11">6 弦（粗）至 1 弦（細）</text></svg>';}
function stopPracticeAudio(){const p=practiceAudio;practiceAudio=null;if(p){clearInterval(p.timer);p.context.close().catch(()=>{});}if($('#stopPractice'))$('#stopPractice').disabled=true;if($('#playPractice'))$('#playPractice').disabled=false;document.querySelectorAll('[data-practice-cell]').forEach(b=>b.classList.toggle('playing',false));}
async function playPracticeAudio(start=0){stopPracticeAudio();const chart=activeChart(),v=chartView();if(!chart||!v)return;let context;try{const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Error('這個瀏覽器無法播放練習伴奏。');context=new Audio();const pending={context,timer:null,index:start,next:0};practiceAudio=pending;await context.resume();if(practiceAudio!==pending){context.close().catch(()=>{});return;}const gain=context.createGain();gain.gain.value=.12;gain.connect(context.destination);const p=practiceAudio;p.next=context.currentTime+.15;$('#playPractice').disabled=true;$('#stopPractice').disabled=false;const unit=chart.tempo?chart.tempo/60:1;function tick(){if(practiceAudio!==p)return;while(p.index<v.cells.length&&p.next<context.currentTime+.2){const i=p.index++,cell=v.cells[i],when=p.next,duration=Math.max(.25,Math.min(3,(cell.end-cell.start)*unit)),frets=window.ArrangementCore.fingering(cell.chord);if(frets)frets.forEach((f,string)=>{if(f<0)return;const osc=context.createOscillator(),envelope=context.createGain(),at=when+string*.018;osc.type='triangle';osc.frequency.value=C.hz([40,45,50,55,59,64][string]+f+v.capo);envelope.gain.setValueAtTime(.001,at);envelope.gain.linearRampToValueAtTime(.45,at+.008);envelope.gain.exponentialRampToValueAtTime(.001,at+duration*.9);osc.connect(envelope);envelope.connect(gain);osc.start(at);osc.stop(at+duration);});p.next+=duration;p.active={index:i,at:when};}if(p.active&&context.currentTime>=p.active.at){const i=p.active.index;document.querySelectorAll('[data-practice-cell]').forEach(b=>b.classList.toggle('playing',Number(b.dataset.practiceCell)===i));$('#practiceStatus').textContent='慢速練習：'+window.ArrangementCore.time(v.cells[i].start)+' · '+(v.cells[i].chord==='?'?'這格先停刷':v.cells[i].chord)+'（合成伴奏）';}if(p.index>=v.cells.length&&context.currentTime>p.next){stopPracticeAudio();if($('#practiceStatus'))$('#practiceStatus').textContent='這次練完了。唱起來太高或太低，可以直接按上方按鈕調整。';}}p.timer=setInterval(tick,80);tick();}catch(e){if(context)context.close().catch(()=>{});stopPracticeAudio();if($('#practiceStatus'))$('#practiceStatus').textContent=e.message||'無法播放伴奏。';}}
function practiceScoreText(){const R=window.ArrangementCore;return R.text(song.name,activeChart(),chartView(),keyLabel(selected.tonic,song.mode));}
function bindPracticeChart(){if(!$('#playPractice'))return;$('#playPractice').onclick=()=>playPracticeAudio();$('#stopPractice').onclick=()=>stopPracticeAudio();$('#copyPracticeScore').onclick=async()=>{try{await navigator.clipboard.writeText(practiceScoreText());$('#practiceStatus').textContent='已複製目前調性的練習譜。';}catch{$('#practiceStatus').textContent='無法自動複製，請改用下載譜。';}};$('#downloadPracticeScore').onclick=()=>{const url=URL.createObjectURL(new Blob(['\uFEFF'+practiceScoreText()],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='GuitAId_自動聽寫練習譜.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};document.querySelectorAll('[data-practice-cell]').forEach(b=>b.onclick=()=>{stopPracticeAudio();chartEditIndex=Number(b.dataset.practiceCell);const v=chartView(),current=v.cells[chartEditIndex];$('#practiceEdit').innerHTML=`<div class="callout"><strong>${window.ArrangementCore.time(current.start)} 這格想怎麼彈？</strong><label>和弦<select id="practiceChordEdit"><option value="?">? 先停刷／待確認</option>${C.KEY_NAMES.flatMap(n=>[n,n+'m']).map(ch=>`<option value="${ch}" ${window.ArrangementCore.normalized(current.chord)===ch?'selected':''}>${ch}</option>`).join('')}</select></label><div class="actions"><button class="button secondary" id="savePracticeChord">記下修改</button><button class="button secondary" id="practiceFromHere">從這一格聽</button></div></div>`;$('#savePracticeChord').onclick=()=>{const value=$('#practiceChordEdit').value;chartEdits[chartEditIndex]=value==='?'?'?':C.transpose(value,-v.delta,song.tonic,song.mode);renderYouTubeTrial();};$('#practiceFromHere').onclick=()=>playPracticeAudio(chartEditIndex);});}

async function checkAnalysisService(){const el=$('#analysisServiceStatus');if(!el)return;if(!YOUTUBE_ENABLED){el.textContent='歌曲連結可預覽；自動聽歌抓調尚未啟用。請加入原譜，繼續讀譜與轉調。';$('#checkAnalysisService').hidden=true;return;}const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),6000);try{const res=await fetch(YOUTUBE_API+'/health',{signal:ctrl.signal,credentials:'omit',cache:'no-store'});const status=await res.json();if(!res.ok||!status.ok||status.analysisConfigured===false)throw Error('offline');if($('#analysisServiceStatus')===el)el.textContent='歌曲分析服務已連線 · 估計結果仍需核對';}catch{if($('#analysisServiceStatus')===el)el.textContent='歌曲分析暫時離線。仍可使用圖片／PDF 讀譜與轉調。';}finally{clearTimeout(timer);}}
function songNotice(text,error=false){const el=$('#songNotice');if(el){el.textContent=text;el.classList.toggle('error',error);}}
function beginnerRecommendationIntro(){return `<div class="friendly-result"><span class="tag">${importedSong?'你的歌曲':'先用一小段練習曲體驗'}</span><h3>${importedSong?esc(importedSong.title):'不用填原調，也不用知道 C4 是什麼。'}</h3><p>${importedSong?(importedSong.rangeConfirmed?'已取得這段旋律的範圍，可以對照你確認舒服的歌聲，找一個可試唱的版本。':'歌曲調性有候選了，接著先試唱，再用太高／剛好／太低調整。'):'你可以先貼上 YouTube 歌曲，或用已知資料的自編練習曲看看流程。歌曲的原調與旋律資料由助教協助處理。'}</p><div class="actions"><button class="button secondary" id="chooseSong">${importedSong?'回到歌曲分析':'貼上我想唱的 YouTube 歌曲'}</button><button class="text-button" id="usePracticeSong">先用自編練習曲體驗</button></div></div>`;}
function renderSongs(){$('#content').innerHTML=card('加入你想唱的歌','先加入吉他譜，讓我陪你核對和弦、換成舒服的版本。',`<label>想唱哪首歌？貼上 YouTube 連結<input id="youtubeInput" type="url" placeholder="貼上 YouTube 分享連結" value="${esc(songLink)}"></label><div class="actions"><button class="button" id="loadYouTube" ${youtubeBusy?'disabled':''}>${youtubeBusy?'正在聽這首歌…':YOUTUBE_ENABLED?'分析歌曲，看看怎麼唱':'查看歌曲，接著加入吉他譜'}</button>${youtubeBusy?'<button class="text-button" id="cancelYouTube">取消</button>':''}</div><div id="analysisServiceStatus" class="help" role="status">正在確認分析連線…</div><button class="text-button" id="checkAnalysisService">重新檢查連線</button><div id="songNotice" class="notice" role="status">${youtubeBusy?'正在取得歌曲聲音並分析整首音樂，通常需要 30–90 秒。':''}</div><div id="youtubePreview">${youtubeSong?`<h3 id="youtubeTitle">${esc(youtubeSong.title||'你選的歌曲')}</h3><iframe class="youtube-player" src="${youtubeSong.embed}" title="你選的歌曲" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`:''}</div><div id="songAnalysisResults">${songAnalysisHTML()}</div><div class="actions"><button class="button secondary" id="songToVoice">${profile?.confirmed?'重新試唱':'先唱一段，讓我認識你的聲音'}</button><button class="text-button" id="songToScore">我有吉他譜，直接丟圖片或 PDF</button></div><details><summary>這個體驗版如何分析？</summary><p class="help">整首歌曲的伴奏與旋律一起估計調性，不需要清唱版。自動估計仍可能混淆大小調或中途轉調。音樂中的突出音高只能提供試唱起點，不能當成已分離的人聲音域；最後用你的試唱感覺調整。</p><p class="tiny">目前分享版尚未啟用 YouTube 聲音分析；連結可用來預覽歌曲。請加入原譜，繼續辨識和弦與轉調。只支援 10 分鐘內可公開取得的影片；受限制影片可能讀取失敗。你的試唱錄音留在自己的裝置。</p></details>`);$('#youtubeInput').oninput=()=>songLink=$('#youtubeInput').value;$('#loadYouTube').onclick=loadYouTube;$('#checkAnalysisService').onclick=checkAnalysisService;checkAnalysisService();if($('#cancelYouTube'))$('#cancelYouTube').onclick=()=>{youtubeJob++;youtubeAbort?.abort();youtubeBusy=false;renderSongs();songNotice('已取消。')};$('#songToVoice').onclick=()=>goto('voice');$('#songToScore').onclick=()=>goto('score');bindSongAnalysis();}
async function loadYouTube(){if(youtubeBusy)return;practiceStep='listen';stopPracticeAudio();chartEdits={};chartEditIndex=null;let link;try{link=window.SongCore.youtube($('#youtubeInput').value);}catch(e){songNotice(e.message,true);return;}if(!YOUTUBE_ENABLED){songLink=link.url;youtubeSong={...link,title:'你選的 YouTube 歌曲'};songAnalysis=null;renderSongs();songNotice('已加入歌曲連結。接著丟入這首歌的吉他譜，我們一起確認和弦再轉調。');return;}const job=++youtubeJob;songLink=link.url;youtubeSong={...link,title:'你選的 YouTube 歌曲'};songAnalysis=null;importedSong=null;selected=null;recommendations=[];youtubeBusy=true;youtubeAbort=new AbortController();const timer=setTimeout(()=>youtubeAbort?.abort(),115000);renderSongs();try{const response=await fetch(YOUTUBE_API+'/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:link.id}),signal:youtubeAbort.signal,credentials:'omit'});let data;try{data=await response.json()}catch{throw Error('歌曲分析服務暫時無法使用。請先用吉他譜圖片／PDF 繼續練習。')}if(job!==youtubeJob)return;if(!response.ok)throw Error(data.error||'目前無法分析這首歌。');if(!data.result?.key?.candidates?.length)throw Error('這首歌沒有足夠的調性線索。');youtubeSong.title=String(data.title||'YouTube 歌曲').slice(0,200);songAnalysis={result:data.result,origin:'youtube',title:youtubeSong.title};youtubeBusy=false;if(page==='songs')renderSongs();}catch(e){if(job!==youtubeJob)return;youtubeBusy=false;if(page==='songs'){renderSongs();songNotice(e.name==='AbortError'?'分析逾時，請稍後再試。':e instanceof TypeError?'歌曲分析暫時無法連線，可能是體驗版服務離線。你的操作沒有錯；可以稍後重試，或先用圖片／PDF 吉他譜練習轉調。':e.message,true);}}finally{clearTimeout(timer);}}
function songAnalysisHTML(){if(!songAnalysis)return '';const r=songAnalysis.result,k=r.key,c=k.candidates[0];if(!c||['unclear','insufficient'].includes(k.status))return '<div class="callout">這首歌的調性線索不明確，暫時無法給出可靠建議。可以換另一首歌試試。</div>';return `<div class="friendly-result"><span class="tag">已分析 ${Math.round(r.analyzedDuration||r.seconds)} 秒歌曲音訊</span><h3>這首歌估計是 ${esc(c.label)}</h3><p>${k.status==='ambiguous'?'有另一個接近的調性候選，先試唱確認。':'接著看看要升高還是降低，讓你唱得輕鬆一點。'}</p><button class="button" id="acceptSongKey">${profile?.confirmed?'看我的試唱版本與吉他彈法':'記下歌曲，先測我的歌聲'}</button><details><summary>查看辨識線索</summary><p class="help">${esc(k.reason)}</p><div class="actions">${k.candidates.map((c,i)=>`<button class="button secondary" data-song-key="${i}">${esc(c.label)}</button>`).join('')}</div></details></div>`;}
function bindSongAnalysis(){if($('#acceptSongKey'))$('#acceptSongKey').onclick=()=>acceptSongKey(0);document.querySelectorAll('[data-song-key]').forEach(b=>b.onclick=()=>acceptSongKey(Number(b.dataset.songKey)));}
function acceptSongKey(index){const r=songAnalysis?.result,c=r?.key.candidates[index];if(!c)return;scoreConfirmed=null;scoreRangeKnown=false;selected=null;recommendations=[];triedRecommend=false;const title=songAnalysis.title||'YouTube 歌曲';const rangeOK=!!r.clean&&!!r.range;importedSong={title,keyConfirmed:true,rangeConfirmed:rangeOK,origin:songAnalysis.origin,estimated:true,register:r.register||null};song={name:title,tonic:c.tonic,mode:c.mode,low:rangeOK?r.range.low:60,high:rangeOK?r.range.high:67,chords:''};if(profile?.confirmed){prepareYouTubeTrial();goto('recommend');}else goto('voice');}
function prepareYouTubeTrial(){if(!profile?.confirmed||!importedSong)return;let shift=0;const reg=importedSong.register;if(reg){const center=(profile.low+profile.high)/2,source=(reg.low+reg.high)/2;shift=Math.max(-6,Math.min(6,Math.round(center-source)));}selected={tonic:C.mod(song.tonic+shift),mode:song.mode,shift,low:song.low+shift,high:song.high+shift,preliminary:true};}
function renderYouTubeTrial(){stopPracticeAudio();if(!profile?.confirmed){$('#content').innerHTML=card('先讓我認識你的歌聲','輕鬆唱一小段就可以。','<button class="button" id="trialVoice">開始試唱</button>');$('#trialVoice').onclick=()=>goto('voice');return;}if(!selected)prepareYouTubeTrial();const cv=chartView(),o=cv||C.accompaniment(song,selected)[0];$('#content').innerHTML=card('先試這個版本','先準備可核對的原譜，再開始彈唱。',`<div id="recommendResults"></div><details><summary>查看歌曲調性候選</summary><div class="rec-hero"><div><small>${esc(song.name)}</small><h3>原曲估計：${keyLabel(song.tonic,song.mode)}</h3><div class="rec-key">${selected.shift===0?'先試原調':(selected.shift<0?'先降低 ':'先升高 ')+Math.abs(selected.shift)+' 個半音'}</div><p>試唱版本：${keyLabel(selected.tonic,selected.mode)}</p></div></div><div class="callout"><strong>吉他先用 ${shapeLabel(o.shape)}，${o.capo===0?'不夾變調夾':'變調夾夾第 '+o.capo+' 格'}。</strong><p>這是可用的指法調與夾法。目前只有指法調與變調夾建議，還沒有這首歌可核對的原譜。請帶入原譜圖片或 PDF，再產生轉調後的譜。</p></div><p class="help">${importedSong.register?'先對照你的舒服範圍與音樂中的突出音高，給你一個試唱起點；伴奏可能影響估計，尚未確認適合你。':'目前只知道歌曲調性，先從原調試唱，再告訴我高低感覺。'}</p></details><div class="callout"><strong>原譜確認後，再產生能照著彈的版本。</strong><p>已撤下不可靠的自動抓譜。你可以直接丟入吉他譜圖片／PDF，先核對辨識文字，再依試唱結果轉調。</p></div><div class="actions"><button class="button secondary" id="trialScore">丟入吉他譜，幫我換和弦</button><button class="text-button" id="trialLearn">教我為什麼這樣轉</button><button class="text-button" id="trialOther">換一首歌</button></div>`);$('#trialScore').onclick=()=>goto('score');$('#trialLearn').onclick=()=>goto('learn');$('#trialOther').onclick=()=>goto('songs');bindFriendlyRecommendation();bindPracticeChart();}
function stopSongCapture(analyze=true){songCaptureId++;songCapturePending=false;const cap=songCapture;songCapture=null;if(cap){clearInterval(cap.timer);cap.stream.getTracks().forEach(t=>{t.onended=null;t.stop()});try{cap.source.disconnect()}catch{}cap.context.close().catch(()=>{});if(analyze){songAnalysis={result:window.SongCore.finish(cap.acc),origin:'tab',title:youtubeSong?.title||'分享的歌曲聲音'};if(page==='songs'){renderSongs();songNotice('已停止分享。以下結果來自剛才實際取得的分頁聲音。');}}}if(page==='songs'&&$('#shareSongTab')){$('#shareSongTab').disabled=!navigator.mediaDevices?.getDisplayMedia;$('#stopSongTab').disabled=true;}return cap;}
async function startSongCapture(){if(songCapture||songCapturePending||fileBusy)return;if(!window.isSecureContext||!navigator.mediaDevices?.getDisplayMedia)return songNotice('這個瀏覽器無法分享分頁音訊，請用電腦 Chrome／Edge，或選擇本機音檔。',true);endCapture(false);stopReference();const clean=$('#songClean').checked,id=++songCaptureId;let acquired=null,context=null;try{songCapturePending=true;$('#shareSongTab').disabled=true;$('#stopSongTab').disabled=false;songNotice('請選播放歌曲的瀏覽器分頁，勾選分享分頁音訊；不要分享整個螢幕。');const promise=navigator.mediaDevices.getDisplayMedia({video:true,audio:{echoCancellation:false,suppressLocalAudioPlayback:false},systemAudio:'exclude',surfaceSwitching:'exclude'});acquired=await promise;if(id!==songCaptureId){acquired.getTracks().forEach(t=>t.stop());return;}const surface=acquired.getVideoTracks()[0]?.getSettings?.().displaySurface;if(surface&&surface!=='browser')throw Error('請重新選擇「瀏覽器分頁」，不要分享整個螢幕或其他視窗。');if(!acquired.getAudioTracks().length)throw Error('沒有取得歌曲聲音。請重新選擇歌曲分頁，並勾選「分享分頁音訊」。');const Audio=window.AudioContext||window.webkitAudioContext;context=new Audio();await context.resume();if(id!==songCaptureId){acquired.getTracks().forEach(t=>t.stop());context.close().catch(()=>{});return;}const source=context.createMediaStreamSource(acquired),an=context.createAnalyser();an.fftSize=8192;an.smoothingTimeConstant=0;source.connect(an);const now=performance.now(),acc=window.SongCore.accumulator(clean);songCapture={stream:acquired,context,source,acc,timer:null,start:now,last:now};songCapturePending=false;acquired.getTracks().forEach(t=>t.onended=()=>stopSongCapture(true));const raw=new Float32Array(8192),db=new Float32Array(4096),rate=context.sampleRate;$('#songListenStatus').hidden=false;$('#songListenStatus').textContent='正在聽歌曲。請保持播放，回到這頁等約 30 秒；你也可以隨時停止。';songCapture.timer=setInterval(()=>{const c=songCapture;if(!c)return;const now=performance.now(),dt=Math.min(.3,(now-c.last)/1000);c.last=now;an.getFloatTimeDomainData(raw);an.getFloatFrequencyData(db);window.SongCore.consume(c.acc,raw,rate,dt,db);const seconds=Math.floor((now-c.start)/1000);if($('#songListenStatus'))$('#songListenStatus').textContent='正在聽歌曲：'+seconds+' / 30 秒。還沒播放聲音時，不會產生有效結果。';if(seconds>=30)stopSongCapture(true);},120);}catch(e){if(acquired)acquired.getTracks().forEach(t=>t.stop());if(context)context.close().catch(()=>{});if(id!==songCaptureId)return;songCapturePending=false;if($('#shareSongTab'))$('#shareSongTab').disabled=false;if($('#stopSongTab'))$('#stopSongTab').disabled=true;songNotice(e.name==='NotAllowedError'?'未分享分頁聲音。你可以稍後重試，或選本機音檔。':e.message||'無法取得分頁聲音，請改用本機音檔。',true);}}
async function analyzeSongFile(){if(fileBusy||songCapture||songCapturePending)return;const file=$('#songFile').files?.[0];if(!file)return songNotice('請先選一個音檔。',true);if(file.size>10*1024*1024)return songNotice('請選 10 MB 以內的音檔，建議先裁出 15–60 秒的片段。',true);const clean=$('#songClean').checked,id=++fileAnalysisId;let context;fileBusy=true;$('#analyzeSongFile').disabled=true;songNotice('正在這台裝置讀取音檔，不會上傳…');try{const Audio=window.OfflineAudioContext||window.webkitOfflineAudioContext;if(!Audio)throw Error('這個瀏覽器不支援離線音檔分析，請換新版 Chrome 或 Safari。');context=new Audio(1,1,22050);const buffer=await context.decodeAudioData(await file.arrayBuffer());if(id!==fileAnalysisId)return;if(buffer.duration>180)throw Error('音檔超過 3 分鐘，請先裁出一段 15–60 秒的片段。');if(buffer.duration<6)throw Error('片段太短，請提供至少 6 秒、建議 15–60 秒的音訊。');const rate=buffer.sampleRate,length=Math.min(buffer.length,Math.floor(rate*60)),hop=Math.floor(rate*.12),channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i)),frame=new Float32Array(4096),acc=window.SongCore.accumulator(clean);for(let at=0;at+frame.length<=length;at+=hop){if(id!==fileAnalysisId)return;for(let j=0;j<frame.length;j++){let v=0;for(const ch of channels)v+=ch[at+j];frame[j]=v/channels.length;}window.SongCore.consume(acc,frame,rate,hop/rate);if(Math.floor(at/hop)%8===0){songNotice('正在分析音檔…'+Math.round(at/length*100)+'%');await new Promise(r=>setTimeout(r,0));}}if(id!==fileAnalysisId)return;songAnalysis={result:window.SongCore.finish(acc),origin:'file',title:file.name};fileBusy=false;renderSongs();songNotice('已分析這個音檔的前 '+Math.round(length/rate)+' 秒；結果不是根據 YouTube 影片名稱猜測。');}catch(e){if(id===fileAnalysisId)songNotice(e.name==='EncodingError'?'無法解碼這個音檔，請試試 WAV 或 MP3 格式。':e.message||'無法分析這個檔案。',true);}finally{if(id===fileAnalysisId){fileBusy=false;if($('#analyzeSongFile'))$('#analyzeSongFile').disabled=false;}}}
let practiceStep='listen',practiceChordIndex=0;
function fitEvidenceHTML(){
  if(!selected||!song.chords.trim())return '';
  const key=keyLabel(selected.tonic,selected.mode), shift=selected.shift;
  const shiftText=shift===0?'先試原調':(shift<0?'降低 ':'升高 ')+Math.abs(shift)+' 個半音';
  const known=!!profile?.confirmed&&!selected.preliminary&&!(scoreConfirmed&&!scoreRangeKnown)&&!(importedSong?.origin==='youtube'&&!importedSong.rangeConfirmed)&&[profile.low,profile.high,song.low,song.high,selected.low,selected.high].every(Number.isInteger);
  const heading='<div class="fit-heading"><div><small>'+ (sample?'示範試唱版本':'本次試唱版本')+'</small><strong>'+esc(key)+'</strong></div><span>'+esc(shiftText)+'</span></div>';
  if(!known)return '<section class="fit-evidence">'+heading+'<p>尚未確認歌曲旋律音域，先依你的試唱感受調整。</p></section>';
  const low=Math.min(profile.low,song.low,selected.low), high=Math.max(profile.high,song.high,selected.high), span=Math.max(1,high-low);
  const rangeBar=(name,min,max,cls)=>'<div class="fit-row"><span>'+name+'</span><strong>'+C.note(min)+'～'+C.note(max)+'</strong><div class="fit-track" aria-hidden="true"><i class="'+cls+'" style="left:'+((min-low)/span*100)+'%;width:'+((max-min)/span*100)+'%"></i></div></div>';
  const inside=selected.low>=profile.low&&selected.high<=profile.high;
  return '<section class="fit-evidence">'+heading+'<div class="fit-ranges">'+rangeBar('你的舒服範圍',profile.low,profile.high,'voice')+rangeBar('原曲旋律',song.low,song.high,'original')+rangeBar('調整後旋律',selected.low,selected.high,'candidate')+'</div><p>'+ (inside?'調整後的旋律範圍落在你確認舒服的範圍內，先唱一句確認。':'此版本超出目前確認的舒服範圍，請先核對範圍或另選歌曲。')+' 音域相符不代表每個音都一定舒服。</p></section>';
}
function guidedPracticeHTML(){
 const known=!!song.chords.trim();
 if(!known)return '<section class="do-now"><span class="tag">還差一份原譜</span><h3>先加入吉他譜，才知道要按哪個和弦。</h3><p>目前只有歌曲調性候選。加入譜的截圖或 PDF、核對和弦後，我再一步一步帶你彈。</p><button class="button" id="guideGetScore">加入吉他譜圖片／PDF</button></section>';
 const o=C.accompaniment(song,selected)[0];practiceChordIndex=Math.min(practiceChordIndex,o.chords.length-1);const ch=o.chords[practiceChordIndex],safeChord=esc(ch);const voicing=window.ArrangementCore.audition(ch,o.capo),frets=voicing?.frets;
 const stepNames=[['listen','聽一下'],['play','彈一下'],['sing','唱一句']],index=stepNames.findIndex(([id])=>id===practiceStep);
 const steps='<div class="practice-steps guide-steps" aria-label="練習步驟">'+stepNames.map(([id,label],i)=>`<span class="${i===index?'current':i<index?'done':''}" ${i===index?'aria-current="step"':''}>${i<index?'✓':i+1} ${label}</span>`).join('')+'</div>';
 const skip='<button class="text-button guide-skip" id="guideSkipSing">我會彈了，直接試唱</button>';
 const chooser=o.chords.length>1?`<label class="guide-chord-select">選擇要練的和弦<select id="guideChordSelect" aria-label="選擇要練的和弦">${o.chords.map((name,i)=>`<option value="${i}" ${i===practiceChordIndex?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`:'';
 const trialKey=esc(keyLabel(selected.tonic,song.mode)),capo=o.capo?'變調夾夾第 '+o.capo+' 品。':'這次不用變調夾。';
 if(practiceStep==='listen')return steps+`<section class="do-now guided-card" id="guideCurrent"><div class="guide-chord-line"><div><small>${practiceChordIndex===0?'第一個和弦':'目前和弦'}</small><strong>${safeChord}</strong></div><span>Key：${trialKey}<br>${esc(capo)}</span></div>${chooser}<h3>先聽聽這個和弦</h3><p>${frets?'按播放鍵，聽一次合成吉他和弦示範。':voicing?'先聽合成和弦音；這個和弦暫無可靠按法圖。':'這個和弦的符號暫不支援合成。可以查看原譜，或直接試唱。'}</p>${voicing?'<button class="button" id="playGuideChord">▶ 播放 '+safeChord+' 和弦</button>':''}<p id="guideSoundNotice" class="help" role="status">和弦提示音，不是原曲旋律。</p><button class="button secondary" id="guideNextPlay">${frets?'下一步，教我怎麼彈':'下一步，查看練習提示'}</button>${skip}</section>`;
 if(practiceStep==='play')return steps+`<section class="do-now guided-card" id="guideCurrent"><h3>按住 ${safeChord}，刷一次</h3>${chooser}<p>Key：${trialKey} · ${esc(capo)}${frets?'照著建議按法彈出這個和弦。':'可以先對照原譜，或直接試唱。'}</p>${frets?'<div class="chord-diagram guide-fingering"><strong>'+safeChord+'</strong>'+practiceDiagram(ch,frets)+'</div><p class="help">○ 不用按，× 不彈。品數從變調夾重新算起。這是依和弦音生成或內建的建議按法，可依手型調整。</p>':'<p class="help">這個和弦暫無內建按法圖，請對照原譜；不熟也可以先只唱。</p>'}<button class="button" id="guideNextSing">彈完了，換我唱一句</button><button class="text-button" id="guideBackListen">再聽一次和弦</button></section>`;
 return steps+`<section class="do-now guided-card guide-sing" id="guideCurrent"><h3>照著譜，唱熟悉的一句</h3><p><strong>${trialKey} · ${esc(shapeLabel(o.shape))} · ${esc(capo)}</strong></p><p>可以先只唱。每次改 Key，都唱同一句來比較。</p><button class="text-button" id="guideBackPlay">再看一次和弦按法</button></section>`;
}


async function playGuideChord(){
 stopReference();try{
  const o=C.accompaniment(song,selected)[0],ch=o.chords[Math.min(practiceChordIndex,o.chords.length-1)],voicing=window.ArrangementCore.audition(ch,o.capo);
  if(!voicing){$('#guideSoundNotice').textContent='這個和弦的符號暫不支援合成，請以原譜為準。';return;}
  const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Error('無法播放');
  const local=new Audio();reference=local;await local.resume();if(reference!==local)return;
  referencePlaying=true;const base=local.currentTime;let last;
  voicing.notes.forEach((midi,i)=>{const osc=local.createOscillator(),g=local.createGain(),start=base+.03*i;osc.type='triangle';osc.frequency.value=C.hz(midi);g.gain.setValueAtTime(0,start);g.gain.linearRampToValueAtTime(.07,start+.02);g.gain.linearRampToValueAtTime(0,start+1.8);osc.connect(g);g.connect(local.destination);osc.start(start);osc.stop(start+1.9);last=osc;});
  if(last)last.onended=()=>{if(reference===local){stopReference();if($('#guideSoundNotice'))$('#guideSoundNotice').textContent=voicing.frets?'聽完了！按下一步，跟著圖刷一次和弦。':'聽完了！先照原譜彈奏，或直接試唱。';}};
  $('#guideSoundNotice').textContent='正在播放 '+ch+' 的'+(voicing.frets?'和弦提示音。':'合成和弦音（非吉他按法示範）。');
 }catch{stopReference();if($('#guideSoundNotice'))$('#guideSoundNotice').textContent='無法播放聲音，請檢查手機音量，或照原譜先彈第一個和弦。';}
}

function bindFriendlyRecommendation(extra="",sheet=""){if(!selected)return;const container=$('#recommendResults');if(!container)return;const controls=document.createElement('div');controls.className='friendly-feedback';controls.innerHTML=fitEvidenceHTML()+extra+guidedPracticeHTML()+(sheet?(practiceStep==='sing'?sheet:'<details class="guide-score-details"><summary>查看這份轉調譜</summary>'+sheet+'</details>'):'')+((practiceStep==='sing'&&song.chords.trim())?'<h3>唱完這一句，感覺怎麼樣？</h3><div class="actions"><button class="button secondary" id="lowerVersion">太高・降半音</button><button class="button" id="versionFits">剛剛好</button><button class="button secondary" id="higherVersion">太低・升半音</button></div><div id="versionFeedback" class="notice" role="status"></div><button class="text-button" id="sharePractice">複製這次的彈唱練習卡</button>'+(scoreConfirmed?'<button class="text-button" id="guideBackListen">再聽一次和弦</button>':''):'');container.prepend(controls);if($('#guideChordSelect'))$('#guideChordSelect').onchange=()=>{stopReference();practiceChordIndex=Number($('#guideChordSelect').value);practiceStep='listen';renderRecommend();bindRecording();focusStage('#guideCurrent');};if($('#playGuideChord'))$('#playGuideChord').onclick=playGuideChord;if($('#guideGetScore'))$('#guideGetScore').onclick=()=>goto('score');for(const [id,next]of [['guideNextPlay','play'],['guideNextSing','sing'],['guideSkipSing','sing'],['guideBackListen','listen'],['guideBackPlay','play']])if($('#'+id))$('#'+id).onclick=()=>{stopReference();practiceStep=next;renderRecommend();bindRecording();focusStage($('.guide-steps')?'.guide-steps':'#recommendResults');};if(practiceStep!=='sing'||!song.chords.trim())return;function adjust(step){recordTrial(step<0?'high':'low');stopReference();stopPracticeAudio();const next={...selected,tonic:C.mod(selected.tonic+step),shift:selected.shift+step,low:selected.low+step,high:selected.high+step};if((!selected.preliminary&&(next.low<profile.low||next.high>profile.high))||Math.abs(next.shift)>12){$('#versionFeedback').textContent='再往這邊調，會超出你剛剛確認的舒服範圍。先試另一首歌，或回到第一步重新探索。';return;}selected=next;if(!sample&&session?.activities){session.adjustments++;sessionSave();}keepDraft();practiceStep='listen';renderRecommend();bindRecording();focusStage($('.guide-steps')?'.guide-steps':'#recommendResults');if($('#guideSoundNotice'))$('#guideSoundNotice').textContent='已'+(step<0?'降低':'升高')+'一點。再聽一次，接著唱剛才同一句比較。';if($('#versionFeedback'))$('#versionFeedback').textContent='已'+(step<0?'降低':'升高')+'一點。下面的和弦與變調夾已更新。再唱同一句比較。';}$('#lowerVersion').onclick=()=>adjust(-1);$('#higherVersion').onclick=()=>adjust(1);$('#versionFits').onclick=()=>{practiceWins++;recordTrial('comfortable');offerSave();$('#versionFits').disabled=true;focusStage('#versionFeedback');};$('#sharePractice').onclick=async()=>{const o=chartView()||C.accompaniment(song,selected)[0],text='我的 GuitAId 彈唱練習卡\n'+(sample?'（模擬資料體驗）\n':'')+'這次可試：'+keyLabel(selected.tonic,selected.mode)+'\n吉他：'+shapeLabel(o.shape)+'，Capo '+o.capo+' 品\n'+(o.chords.length?'指法和弦：'+o.chords.join(' '):'尚未取得這首歌的和弦譜，只列指法調與變調夾。')+'\n先唱舒服，再慢慢學會。';try{await navigator.clipboard.writeText(text);$('#versionFeedback').textContent='練習卡已複製。你可以自行貼給朋友；網站沒有自動發送。';}catch{$('#versionFeedback').textContent=text;}};}

function scanUploadHTML(){return `<section class="scan-entry"><div id="scoreDrop" class="score-drop compact-drop" tabindex="0" role="region" aria-label="選擇截圖、照片或 PDF"><div><strong>照片、截圖或 PDF</strong><p>可選擇檔案，也可直接貼上圖片。</p></div><button class="button secondary" type="button" id="pickScoreFile">選擇檔案</button><input id="scoreFiles" type="file" accept="image/png,image/jpeg,image/webp,image/bmp,image/gif,application/pdf,.pdf,.jpg,.jpeg,.png,.webp" multiple hidden></div><div id="scanStatus" class="notice" role="status">${esc(scanStatusText)}</div><button id="cancelScan" class="text-button" ${scanBusy?'':'hidden'}>取消讀譜</button><div id="scanReview">${scanReviewHTML()}</div><details><summary>支援的檔案格式</summary><p class="tiny">一份 PDF（最多 12 頁）或 6 張圖片，合計 20 MB 以內。優先辨識和弦，數字譜、五線譜與手寫譜不保證可辨識。</p></details></section>`;}

function scanReviewHTML(){if(!scanPages.length)return '';return `<div class="scan-review"><h3>核對辨識到的和弦</h3><p class="help">圖片辨識可能讀錯。確認或修改下方文字，再繼續。</p><details><summary>對照原始譜圖（${scanPages.length} 頁）</summary><div class="scan-pages">${scanPages.map((p,i)=>`<article class="scan-page"><div class="scan-page-head"><strong>第 ${i+1} 頁</strong><span class="tiny">${p.method==='text'?'PDF 文字層':'圖片文字辨識'}</span></div><a href="${p.preview}" target="_blank" rel="noopener" title="開啟第 ${i+1} 頁原圖"><img src="${p.preview}" loading="lazy" alt="上傳的吉他譜第 ${i+1} 頁"></a><p class="scan-meta">${p.extract.text.match(/\{capo:\s*(\d+)\}/i)?'我讀到變調夾（Capo）：第 '+p.extract.text.match(/\{capo:\s*(\d+)\}/i)[1]+' 品，請一起核對。':'這頁沒有讀到明確的變調夾標示。'}</p><div class="chord-row">${p.extract.chords.length?p.extract.chords.map(ch=>`<span class="chord-token">${esc(ch)}</span>`).join(''):'<p class="help">這頁還沒有讀到明確的和弦，可能是音符譜或圖片不清楚。</p>'}</div>${p.extract.warnings.length?'<div class="callout warn">'+p.extract.warnings.map(esc).join('<br>')+'</div>':''}</article>`).join('')}</div></details><label>辨識後的和弦文字<textarea id="scanEdit" rows="7" ${scanBusy?'disabled':''}>${esc(scanDraft)}</textarea></label><p class="tiny">可直接把看錯的和弦改掉。這裡優先整理和弦，沒有重建整張原譜版面；原圖仍在上方。</p><details><summary>查看辨識原始文字</summary><pre class="scan-raw">${esc(scanPages.map((p,i)=>'第 '+(i+1)+' 頁\n'+p.raw).join('\n\n'))}</pre></details><div class="actions"><button class="button" id="useScannedScore" ${scanBusy?'disabled':''}>確認和弦，下一步</button><button class="text-button" id="clearScan">清除這份譜</button></div><p class="tiny">若沒有讀到和弦，就先不判定調性。清除會移除這次選的檔案預覽；網站沒有把圖片上傳到伺服器。</p></div>`;}
function bindScanUI(){const input=$('#scoreFiles'),drop=$('#scoreDrop');if(!input||!drop)return;$('#pickScoreFile').onclick=e=>{e.stopPropagation?.();input.click();};drop.onclick=e=>{if(e.target?.id!=='pickScoreFile'&&e.target?.id!=='scoreFiles')input.click();};drop.onkeydown=e=>{if(e.target?.id==='scoreDrop'&&(e.key==='Enter'||e.key===' ')){e.preventDefault();input.click();}};drop.ondragover=e=>{e.preventDefault();drop.classList.add('dragging')};drop.ondragleave=()=>drop.classList.remove('dragging');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('dragging');processScoreFiles(Array.from(e.dataTransfer.files||[]));};input.onchange=()=>processScoreFiles(Array.from(input.files||[]));$('#cancelScan').onclick=()=>cancelScoreScan();bindScanReview();}
function bindScanReview(){if($('#scanEdit'))$('#scanEdit').oninput=()=>scanDraft=$('#scanEdit').value;if($('#clearScan'))$('#clearScan').onclick=()=>{cancelScoreScan();clearScanPages();renderScore()};if($('#useScannedScore'))$('#useScannedScore').onclick=()=>{if(scanBusy)return;try{const text=$('#scanEdit')?.value??scanDraft;const capos=new Set([...text.matchAll(/\{capo:\s*(\d+)\}/gi)].map(m=>m[1])),keys=new Set([...text.matchAll(/\{key:\s*([^}]+)\}/gi)].map(m=>m[1].trim()));if(capos.size>1||keys.size>1)throw Error('這份檔案有不同的調性或變調夾設定，可能包含不同歌曲或中途轉調。請在修正文字中先保留這次要練的同一段，避免整份套錯。');const parsed=window.ScoreCore.parse(text);if(parsed.warnings.length)throw Error('還有未辨識的和弦，請直接修改上方文字再繼續。');scoreText=text;scoreParsed=parsed;scoreCandidates=window.ScoreCore.candidates(parsed);scoreChoice=scoreCandidates[0]||{tonic:0,mode:'major'};scoreConfirmed=null;scoreRangeKnown=false;scoreOutput='';scoreOutputEdited=false;selected=null;recommendations=[];renderScore();focusStage('#scoreAnalysis');guideReply('已整理和弦。接下來確認原調。');}catch(e){scanMessage(e.message,true);focusStage('#scanStatus')}};}
function scanMessage(text,error=false){scanStatusText=text;const el=$('#scanStatus');if(el){el.textContent=text;el.classList.toggle('error',error);}}
function refreshScanReview(){if(page!=='score')return;const el=$('#scanReview');if(el){el.innerHTML=scanReviewHTML();bindScanReview()}if($('#cancelScan'))$('#cancelScan').hidden=!scanBusy;}
function clearScanPages(){scanPages.forEach(p=>{if(p.preview.startsWith('blob:'))URL.revokeObjectURL(p.preview)});scanPages=[];scanDraft='';scanStatusText='';}
function cancelScoreScan(){scanJobId++;scanBusy=false;if(scanWorker){const w=scanWorker;scanWorker=null;w.terminate().catch(()=>{});}if(scanPdfTask){const p=scanPdfTask;scanPdfTask=null;p.destroy().catch(()=>{});}scanMessage('已取消讀譜。已完成的頁面仍保留，可繼續核對或清除。');refreshScanReview();}
function loadOCRLibrary(){if(window.location?.protocol==='file:')return Promise.reject(Error('圖片讀譜請從已發布的 GuitAId 網址開啟；直接開本機 HTML 時，瀏覽器會限制辨識元件。'));if(window.Tesseract)return Promise.resolve(window.Tesseract);if(!ocrLibraryPromise)ocrLibraryPromise=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=new URL('vendor/ocr/tesseract.min.js',document.baseURI).href;script.onload=()=>resolve(window.Tesseract);script.onerror=()=>{script.remove();ocrLibraryPromise=null;reject(Error('讀譜元件載入失敗，請重新整理後再試。'))};document.head.append(script)});return ocrLibraryPromise;}
async function ensureScanWorker(id){if(scanWorker)return scanWorker;scanMessage('第一次使用會準備讀譜模型，之後會較快；檔案仍只在這台裝置處理。');const T=await loadOCRLibrary();if(id!==scanJobId)throw Error('SCAN_CANCELLED');const worker=await T.createWorker('eng+chi_tra',1,{workerPath:new URL('vendor/ocr/worker.min.js',document.baseURI).href,corePath:new URL('vendor/ocr/core/',document.baseURI).href,langPath:new URL('vendor/ocr/lang/',document.baseURI).href,workerBlobURL:false,gzip:true,logger:m=>{if(id===scanJobId&&page==='score'&&m.status==='recognizing text')scanMessage('正在讀取和弦… '+Math.round((m.progress||0)*100)+'%')}});if(id!==scanJobId){await worker.terminate();throw Error('SCAN_CANCELLED')}scanWorker=worker;await worker.setParameters({tessedit_pageseg_mode:'6',preserve_interword_spaces:'1',user_defined_dpi:'220'});return worker;}
async function recognizeCanvas(canvas,id){const w=await ensureScanWorker(id);await w.setParameters({tessedit_pageseg_mode:'6'});let data=(await w.recognize(canvas,{}, {text:true})).data;if(id!==scanJobId)throw Error('SCAN_CANCELLED');let extracted=window.ScanCore.extract(data.text||'');if(extracted.warnings.length||extracted.chords.length<2||data.confidence<65){const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);const bands=window.ScanCore.textBands(pixels.data,canvas.width,canvas.height),lines=[];await w.setParameters({tessedit_pageseg_mode:'7'});for(const b of bands){if(id!==scanJobId)throw Error('SCAN_CANCELLED');const row=document.createElement('canvas');row.width=canvas.width;row.height=b.height;row.getContext('2d').drawImage(canvas,0,b.y,canvas.width,b.height,0,0,canvas.width,b.height);let text=(await w.recognize(row,{}, {text:true})).data.text||'';const line=window.ScanCore.extract(text);if(line.chords.length&&line.warnings.length){const boxes=window.ScanCore.wordBoxes(row.getContext('2d').getImageData(0,0,row.width,row.height).data,row.width,row.height),words=[];await w.setParameters({tessedit_pageseg_mode:'8'});for(const box of boxes){if(id!==scanJobId)throw Error('SCAN_CANCELLED');const word=document.createElement('canvas');word.width=box.width;word.height=row.height;word.getContext('2d').drawImage(row,box.x,0,box.width,row.height,0,0,box.width,row.height);let value=((await w.recognize(word,{}, {text:true})).data.text||'').trim();if(!window.ScoreCore.valid(value)&&box.width<row.height*.95&&/^([A-G])\1$/i.test(value)){await w.setParameters({tessedit_pageseg_mode:'10'});value=((await w.recognize(word,{}, {text:true})).data.text||'').trim();await w.setParameters({tessedit_pageseg_mode:'8'});}words.push(value);word.width=word.height=1;}const joined=words.join(' ');if(window.ScanCore.extract(joined).chords.length>line.chords.length)text=joined;await w.setParameters({tessedit_pageseg_mode:'7'});}lines.push(text);row.width=row.height=1;}const alternative=lines.join('\n'),alt=window.ScanCore.extract(alternative);if(alt.chords.length>extracted.chords.length||alt.chords.length===extracted.chords.length&&alt.warnings.length<extracted.warnings.length){data={...data,text:alternative};extracted=alt;}await w.setParameters({tessedit_pageseg_mode:'6'});}return {extract:extracted,raw:data.text||'',confidence:data.confidence};}
async function imageCanvas(file){const url=URL.createObjectURL(file);try{const image=new Image();image.src=url;await image.decode();const width=image.naturalWidth,height=image.naturalHeight;if(!width||!height)throw Error('EMPTY_IMAGE');const scale=Math.min(2,2400/Math.max(width,height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));const g=canvas.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(image,0,0,canvas.width,canvas.height);return {canvas,preview:url};}catch{URL.revokeObjectURL(url);throw Error('這張照片無法讀取，請使用 JPG、PNG 或直接貼截圖。');}}
function previewCanvas(canvas){const thumb=document.createElement('canvas'),ratio=Math.min(1,900/canvas.width);thumb.width=Math.round(canvas.width*ratio);thumb.height=Math.round(canvas.height*ratio);thumb.getContext('2d').drawImage(canvas,0,0,thumb.width,thumb.height);const url=thumb.toDataURL('image/jpeg',.8);thumb.width=thumb.height=1;return url;}
async function addPDF(file,id){const pdfjs=await import('./vendor/pdf/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc=new URL('vendor/pdf/pdf.worker.mjs',document.baseURI).href;if(id!==scanJobId)throw Error('SCAN_CANCELLED');const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),cMapUrl:new URL('vendor/pdf/cmaps/',document.baseURI).href,cMapPacked:true,standardFontDataUrl:new URL('vendor/pdf/standard_fonts/',document.baseURI).href,isEvalSupported:false});scanPdfTask=task;const pdf=await task.promise;if(pdf.numPages>12)throw Error('這份 PDF 超過 12 頁，這個 Demo 單次最多讀 12 頁。');for(let i=1;i<=pdf.numPages;i++){if(id!==scanJobId)throw Error('SCAN_CANCELLED');scanMessage('正在讀第 '+i+' / '+pdf.numPages+' 頁，不用另外截圖。');const p=await pdf.getPage(i),plain=window.ScanCore.pdfLines((await p.getTextContent()).items);let extracted=window.ScanCore.extract(plain),raw=plain,method='text';const base=p.getViewport({scale:1}),scale=Math.min(2.5,2400/Math.max(base.width,base.height)),viewport=p.getViewport({scale});const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);await p.render({canvasContext:canvas.getContext('2d'),viewport,background:'rgb(255,255,255)'}).promise;const preview=previewCanvas(canvas);if(extracted.chords.length<2){const ocr=await recognizeCanvas(canvas,id);if(ocr.extract.chords.length>=extracted.chords.length){extracted=ocr.extract;raw=ocr.raw;method='ocr';}}if(id!==scanJobId){canvas.width=canvas.height=1;throw Error('SCAN_CANCELLED');}scanPages.push({preview,extract:extracted,raw,method});scanDraft=scanPages.map(p=>p.extract.text).filter(Boolean).join('\n');canvas.width=canvas.height=1;p.cleanup();refreshScanReview();}await pdf.destroy();if(scanPdfTask===task)scanPdfTask=null;}
async function processScoreFiles(files){try{window.ScanCore.validateFiles(files);}catch(e){scanMessage(e.message,true);focusStage('#scanStatus');return;}if(scanBusy)cancelScoreScan();clearScanPages();scoreText='';scoreParsed=null;scoreCandidates=[];scoreChoice=null;scoreConfirmed=null;scoreRangeKnown=false;scoreOutput='';scoreOutputEdited=false;selected=null;recommendations=[];renderScore();updateProgress();focusStage('#scanStatus');const id=++scanJobId;scanBusy=true;refreshScanReview();scanMessage('正在開啟你提供的譜。檔案不會上傳到伺服器。');try{for(const file of files){if(id!==scanJobId)throw Error('SCAN_CANCELLED');if(file.type==='application/pdf'||/\.pdf$/i.test(file.name)){await addPDF(file,id);}else{const {canvas,preview}=await imageCanvas(file);try{const result=await recognizeCanvas(canvas,id);if(id!==scanJobId){URL.revokeObjectURL(preview);throw Error('SCAN_CANCELLED');}scanPages.push({preview,extract:result.extract,raw:result.raw,method:'ocr'});scanDraft=scanPages.map(p=>p.extract.text).filter(Boolean).join('\n');refreshScanReview();}catch(e){URL.revokeObjectURL(preview);throw e;}finally{canvas.width=canvas.height=1;}}}if(id===scanJobId){const count=scanPages.reduce((n,p)=>n+p.extract.chords.length,0);scanMessage(count?'讀完了，共找到 '+count+' 個和弦標記。請對照原圖核對後再繼續。':'還沒有讀到明確的和弦。這可能是音符譜、照片不清楚或符號尚未支援；目前先不判定調性。',!count);}}catch(e){if(id===scanJobId)scanMessage(e.message==='SCAN_CANCELLED'?'已取消讀譜。':e.name==='PasswordException'?'這份 PDF 有密碼，請先用一般 PDF 檔。':'讀譜未完成：'+e.message+'。已完成的頁面仍保留，可重試。',true);}finally{if(id===scanJobId){scanBusy=false;if(scanWorker){const w=scanWorker;scanWorker=null;await w.terminate().catch(()=>{})}if(scanPdfTask){const task=scanPdfTask;scanPdfTask=null;await task.destroy().catch(()=>{})}refreshScanReview();if(scanPages.length)focusStage('#scanReview');else focusStage('#scanStatus');}}}
function scoreBeginnerKeyHTML(){const top=scoreCandidates[0];if(scoreParsed.warnings.length)return `<div class="callout warn"><strong>先修正原譜，才能安全轉調。</strong><p>${scoreParsed.warnings.map(esc).join('<br>')}</p><button class="button" id="repairScore">修改文字譜</button></div>`;if(!top)return '<div class="callout">目前和弦線索不足，無法推估原調。<button class="button" id="openScoreKey">我知道原調，手動選擇</button></div>';return `<div class="friendly-result score-candidate"><small>暫採原調</small><h3>${esc(top.label)}</h3><p>找到 ${scoreParsed.unique.length} 種和弦：${esc(scoreParsed.unique.slice(0,12).join('、'))}${scoreParsed.unique.length>12?' 等':''}，Capo ${scoreParsed.capo} 品。這是推估的譜面調性，還需核對或試唱。</p><button class="button" id="acceptAutoScore">採用此調，下一步</button></div>`;}

document.addEventListener('paste',e=>{const items=Array.from(e.clipboardData?.items||[]),images=items.filter(i=>i.kind==='file'&&/^image\//.test(i.type)).map(i=>i.getAsFile()).filter(Boolean);const files=images.length?images:Array.from(e.clipboardData?.files||[]).filter(f=>/^image\//.test(f.type)||f.type==='application/pdf');if(files.length){e.preventDefault();goto('score');processScoreFiles(files);}});
window.addEventListener('beforeLogout',()=>{sessionTick();sessionSave();});
window.addEventListener('pagehide',stopPracticeAudio);
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>goto(b.dataset.page));document.querySelectorAll('[data-chat]').forEach(b=>b.onclick=()=>{awaiting=null;handleChat(b.dataset.chat)});$('#chatInput').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#chatForm').onsubmit(e);}};$('#chatForm').onsubmit=e=>{e.preventDefault();const t=$('#chatInput').value;$('#chatInput').value='';if(t.trim()&&page!=='chat')goto('chat');handleChat(t)};$('#startJourney').onclick=()=>{goto('voice');$('#content').scrollIntoView({behavior:'smooth',block:'start'});};$('#heroSong').onclick=()=>goto('songs');$('#heroScore').onclick=()=>goto('score');$('#demoTour').onclick=demo;$('#exitDemo').onclick=()=>{endCapture(false);sample=false;clearSongState();guideTitle='';awaiting=null;profile=null;observed=null;trials=[];selected=null;recommendations=[];goto('voice');chat('已離開模擬資料。接下來的結果會依你的實際收音或自行填寫的範圍計算。');};$('#reset').onclick=()=>{teacherRequestId++;teacherBusy=false;teacherModeStatus();closeSession();guideTitle='';awaiting=null;cancelScoreScan();clearScanPages();endCapture(false);stopReference();sample=false;profile=recentRange();observed=null;trials=[];selected=null;recommendations=[];quizIndex=0;quizDone=false;lastGuitar=null;lessonOverride=null;triedRecommend=false;importedSong=null;youtubeSong=null;songAnalysis=null;songLink='';scoreText='';scoreParsed=null;scoreCandidates=[];scoreChoice=null;scoreConfirmed=null;scoreRangeKnown=false;scoreOutput='';scoreOutputEdited=false;$('#chat').replaceChildren();goto('chat');restoreDialogue();};$('#practiceToChat').onclick=()=>{const tool=page;goto('chat');guideReply('練習工具已收起，準備好就可以繼續。',[['繼續目前練習',()=>goto(tool)]]);};$('#openCoach').onclick=$('#openCoachNav').onclick=openMemoryCoach;$('#brandHome').onclick=e=>{e.preventDefault();openMemoryCoach();};$('#aboutProject').onclick=()=>$('#aboutDialog').showModal();$('#closeAbout').onclick=()=>$('#aboutDialog').close();
window.addEventListener('pagehide',()=>{sessionTick();sessionSave();if(scanBusy)cancelScoreScan();stopSongCapture(false);fileAnalysisId++;endCapture(false);stopReference()});document.addEventListener('visibilitychange',()=>{sessionTick();sessionSave();if(!document.hidden)sessionStart();if(document.hidden&&!songCapture&&!songCapturePending){endCapture(false);stopReference();notice('切換分頁後已停止收音。')}});
function welcome(){chat('嗨！我是 GuitAId。今天想唱哪一首？\n我是你的彈唱練習夥伴。先唱一小段（約 12 秒），我會記住你唱得舒服的範圍（只存測量摘要，不存錄音）；之後就能直接告訴我想唱的歌。\n不用懂樂理，也不用一次唱得完美。',false,[['先認識我的聲音（12 秒）',()=>handleChat('我想測音域')],['我已經有想唱的歌',()=>handleChat('我有想唱的歌')],['先體驗一次（示範，不記錄）',demo]]);}


try{const saved=JSON.parse(memoryStorage().getItem('guitaid.coach.v1')||'null');if(saved?.profile?.confirmed&&Number.isInteger(saved.profile.low)&&Number.isInteger(saved.profile.high)&&saved.profile.low>=36&&saved.profile.high<=86&&saved.profile.low<=saved.profile.high&&saved.profile.source!=='sample'){profile=saved.profile;observed=saved.observed;trials=(saved.trials||[]).filter(t=>t.status==='scored'&&Number.isFinite(t.error)&&['low','mid','high'].includes(t.band));}}catch{}
profile=recentRange()||profile;guideTitle=M.draft(memoryStorage())?.title||'';
// Keep the previously saved arrangements and pitch measurements under the v1 key.
function journal(){return M.history(memoryStorage());}
function remember(row){if(sample||row.source==='sample')return false;const ok=M.append(memoryStorage(),row);if(ok){sessionEvidence(row);updateJournalEntry();}return ok;}
function logPractice(row){if(sample)return false;const ok=remember(row);if(!ok)chat('這次練習摘要未能儲存到瀏覽器。你仍可繼續練習。');return ok;}
function recordTrial(feeling){
  if(sample||!selected||!song.chords.trim())return false;
  let capo=null;try{capo=C.accompaniment(song,selected)[0]?.capo??null;}catch{}
  const title=guideTitle||song.name;const hasScore=!!scoreConfirmed&&!!scoreParsed&&scoreMatchesSong();
  const version={title,song:{...song,name:title},selected:{...selected},profile:profile?.confirmed?{...profile}:null,scoreText:hasScore?scoreText:'',scoreConfirmed:hasScore?{...scoreConfirmed}:null,scoreRangeKnown};
  const ok=logPractice({kind:'trial',title,feeling,tonic:selected.tonic,mode:song.mode,shift:selected.shift,capo,version:M.validVersion(version)?version:null});
  if(ok){keepDraft();guideReply('已記下「'+title+'」的這次試唱：'+feelingLabel(feeling)+'（自評） 。'+(feeling==='comfortable'?'可以收藏此版本，或告訴我下次想改善什麼。':'接著同一句比較，不必急著唱完整首。'),[['記下練習感受',()=>handleChat('記錄')],['查看我的歷程',showJournal]]);}
  practiceCoach();return ok;
}
function updateJournalEntry(){
  const rows=journal(), latest=rows.find(r=>r.kind==='song'), counts=M.stats(rows);
  $('#homeDays').textContent=String(counts.days);
  $('#homePitch').textContent=String(counts.pitch);
  const trial=rows.find(r=>r.kind==='trial'), pitch=rows.find(r=>r.kind==='pitch'), delta=pitch?M.comparison(rows,pitch.target):null;
  $('#journalTrend').textContent=delta?.previous?C.note(pitch.target)+' 同音偏差'+(delta.delta>0?'減少 '+delta.delta+' 音分':delta.delta<0?'增加 '+(-delta.delta)+' 音分':'與上次相近'):trial?'最近試唱：'+trial.title+' · '+feelingLabel(trial.feeling):latest?'收藏：'+latest.title:pitch?'已建立第一筆同音紀錄':'完成跟唱後，就能比較音準變化';
  $('#journalCount').textContent=counts.activities?counts.activities+' 筆活動':'尚未練習';
  updateMemoryStatus();
}
function updateMemoryStatus(){
  const el=$('#chatMemoryStatus');if(!el)return;
  const r=journal(), n=M.messages(memoryStorage()).length, d=M.draft(memoryStorage());$('#journeyShell').setAttribute('data-has-history',r.length||d?'true':'false');if($('#quickActions'))$('#quickActions').hidden=page!=='chat'||(!r.length&&!d);
  const last=latestVersion(r), goal=r.find(row=>row.kind==='goal'), draftTitle=d?.title, title=draftTitle||last?.title;
  const range=personalRange(),hasPractice=!!(title||r.length||range);
  $('#continueActionTitle').textContent=title?'接續上次練習':range?'我的聲音已記住':hasPractice?'今天練什麼':'認識我的聲音';
  const current=M.songLibrary(r,d)[0], activeTrial=current?.latest;
  $('#continueActionDetail').textContent=title?(title+(activeTrial?' · '+feelingLabel(activeTrial.feeling):current?.draft?.scoreConfirmed?' · 已核對原譜':' · 接續歌曲')):range?rangeText(range):goal?('目標：'+goal.text):hasPractice?'依上次練習建議':'約 12 秒，之後不用重測';
  $('#startSongAction').classList.toggle('journey-action-primary',!title);
  $('#continueAction').classList.toggle('journey-action-primary',!!title);
  $('#continueAction').setAttribute('aria-label',title?'接續上次練習：'+title+(activeTrial?'，'+feelingLabel(activeTrial.feeling):''):'今天的練習建議');

  const activeGoal=M.activeChordGoal(r), pitch=r.find(row=>row.kind==='pitch');
  const memory=range?'舒服範圍：'+rangeText(range)+' · 新歌曲不用重測':activeGoal?'記得你的目標：'+activeGoal.goal.text:activeTrial?'上次「'+activeTrial.title+'」試唱'+feelingLabel(activeTrial.feeling)+'（自評）':d?'已保留「'+d.title+'」的歌曲草稿':pitch?'上次跟唱 '+C.note(pitch.target)+'，偏差 '+Math.round(pitch.error)+' 音分':r.length||n?'已載入 '+r.length+' 筆學習紀錄 · '+n+' 則對話':'每次完成練習，我會記住你的學習摘要。';
  el.textContent=sample?'示範模式 · 不記入個人歷程':memory.slice(0,96)+(memory.length>96?'…':'')+(hasPractice?' · 雲端':'');
}
function restoreDialogue(){
  const messages=M.messages(memoryStorage()),rows=journal(),d=M.draft(memoryStorage()),r=latestVersion(rows);
  const range=personalRange();if(!messages.length&&!rows.length&&!d&&!range){welcome();return;}
  messages.slice(-3).forEach(m=>chat(m.text,m.role==='user'));
  const student=JSON.parse(memoryStorage().getItem('guitaid.student')||'{}');
  const nickname=typeof student?.name==='string'?student.name.trim().slice(0,24):'';
  const currentTitle=d?.title||r?.title;
  const trial=rows.find(x=>x.kind==='trial'&&(!currentTitle||x.title===currentTitle)),goal=rows.find(x=>x.kind==='goal'),pitch=rows.find(x=>x.kind==='pitch');
  let summary=d&&(!r||d.title!==r.title)?'上次你正在準備「'+d.title+'」。':trial?'上次你試唱「'+trial.title+'」：'+feelingLabel(trial.feeling)+'（自評）。':r?'上次收藏了「'+r.title+'」的彈唱版本。':pitch?pitchSummary(pitch,M.comparison(rows,pitch.target)?.previous):recentRange()?'上次已確認你的舒服範圍。':'我們之前聊過彈唱。';
  if(range)summary+='\n我還記得你的舒服範圍 '+rangeText(range)+'，這次不用重測。';
  if(goal||student?.goal)summary+='\n你的目標：'+(goal?.text||student.goal);
  const reflection=rows.find(x=>x.kind==='reflection'&&(!currentTitle||!x.title||x.title===currentTitle));if(reflection)summary+='\n上次你說：「'+reflection.text+'」。';
  const counts=M.stats(rows), totals=M.sessionStats(rows).all;if(counts.days)summary+='\n已練習 '+counts.days+' 天'+(totals.sessions?'，新版累計約 '+durationText(totals.seconds):'')+'。';
  const actions=[['繼續上次練習',()=>handleChat('繼續上次練習')],['加入新歌曲',()=>handleChat('加入新歌曲')],['更新我的聲音',()=>handleChat('重新測音域')],['查看我的歷程',showJournal]];
  const activeGoal=M.activeChordGoal(rows);
  if(activeGoal){const plan=nextPracticePlan(rows,d);summary+='\n今天可以先練 '+activeGoal.chord+' 和弦。';actions.unshift([plan.label,()=>runNextPlan(plan)]);}
  let suggestion='今天想接著練，還是換一首歌？';
  if(!activeGoal){
    if(d&&(!r||d.title!==r.title)){
      suggestion=d.scoreConfirmed?'上次已核對原譜，今天要接著試唱一句嗎？':
        range||d.skipVoice?'今天要接著加入這首歌的和弦譜嗎？':'先確認舒服音域，或直接加入和弦譜。';
    }else if(reflection&&(!trial||reflection.time>trial.time)&&currentTitle){
      suggestion=nextHint(reflection.text);
    }else if(trial&&trial.title===currentTitle){
      suggestion=trial.feeling==='high'?'今天試試降低一個半音，再唱同一句，看看高音是否輕鬆些？':
        trial.feeling==='low'?'今天試試升高一個半音，再唱同一句，看看低音是否更清楚？':
        '上次這個調唱得舒服，今天要用同一個版本暖身嗎？';
    }else if(!r&&!d){
      const plan=nextPracticePlan(rows,d);
      suggestion=plan.reason;
      actions.unshift([plan.label,()=>runNextPlan(plan)]);
    }
  }
  chat((nickname?'嗨，'+nickname+'，':'')+'歡迎回來！\n'+summary+'\n'+suggestion,false,actions);
}
function openMemoryCoach(){if(page!=='chat')goto('chat');else updateMemoryStatus();}
function reuseRange(){
  const r=journal().find(x=>x.kind==='range');
  if(!r)return;
  $('#journalDialog').close();sample=false;profile={low:r.low,high:r.high,confirmed:true,source:r.source};observed=null;trials=[];selected=null;recommendations=[];
  goto('pitch');notice('沿用最近一次確認的舒服範圍。如果今天感覺不同，請回到聲音測試重新確認。');
}
function memoryAdvice(){
  const rows=journal(),goal=rows.find(r=>r.kind==='goal'), reflection=rows.find(r=>r.kind==='reflection'), trial=rows.find(r=>r.kind==='trial'), pitch=rows.find(r=>r.kind==='pitch'), chord=rows.find(r=>r.kind==='chord'), saved=rows.find(r=>r.kind==='song'), range=rows.find(r=>r.kind==='range');
  const lines=[];
  if(goal)lines.push('你的練習目標：'+goal.text);
  if(reflection)lines.push('你最近記下的困難／感受：'+reflection.text);
  if(trial){lines.push('最近一次試唱「'+trial.title+'」：'+keyLabel(trial.tonic,trial.mode)+'，'+feelingLabel(trial.feeling)+'（自評）。');}
  if(pitch){const c=M.comparison(rows,pitch.target);lines.push(pitchSummary(pitch,c?.previous));}
  if(range)lines.push('最近確認的舒服範圍：'+C.note(range.low)+'～'+C.note(range.high)+'（'+(range.source==='manual'?'手動填寫':'本次試唱後確認')+'，不是完整音域）。');
  if(chord)lines.push('和弦練習：'+chord.chord+'，'+(chord.outcome==='clear'?'自評已清楚發聲三次':'自評換和弦有困難')+'。');
  if(saved)lines.push('已收藏「'+saved.title+'」的舒服版本，可接著練。');
  if(!lines.length)return '你還沒有實際練習紀錄。先確認舒服範圍，或試一次參考音；我會依完成的練習更新建議。';
  const plan=nextPracticePlan(rows);
  lines.push('建議下一小步：'+plan.title+'。'+plan.reason);
  return lines.join('\n');
}
function feelingLabel(feeling){return {high:'高音唱不上去',low:'低音唱不清楚',comfortable:'唱得舒服'}[feeling]||'未記錄';}
function resumePractice(row) {
  if(row.kind==='trial'){if(!M.validVersion(row.version))return;row=row.version;}
  if(session?.title&&session.title!==row.title)closeSession();
  $('#journalDialog').close();guideTitle=row.title;awaiting=null;
  sample=false; song={...row.song,name:row.title}; profile=personalRange()||(row.profile?.confirmed?{...row.profile}:null);skipVoice=!profile?.confirmed; selected={...row.selected};
  importedSong=null; songAnalysis=null; recommendations=[selected]; trials=[]; observed=null;
  scoreText=row.scoreText||''; try{scoreParsed=scoreText?window.ScoreCore.parse(scoreText):null;}catch{scoreParsed=null;}if(scoreText&&(!scoreParsed||scoreParsed.warnings.length)){scoreConfirmed=null;scoreRangeKnown=false;selected=null;goto('score');scoreMessage('舊版原譜需重新核對和弦，內容已保留。',true);return;}
  scoreConfirmed=row.scoreConfirmed; scoreRangeKnown=row.scoreRangeKnown; scoreCandidates=scoreParsed?window.ScoreCore.candidates(scoreParsed):[]; scoreChoice=scoreConfirmed?{tonic:scoreConfirmed.shapeTonic,mode:scoreConfirmed.mode}:scoreCandidates[0]||null;
  scoreOutput=''; scoreOutputEdited=false; lessonOverride=null; practiceStep='listen'; practiceChordIndex=0;
  goto('recommend');
}
function pitchSummary(row, earlier) {
  const error=Math.round(row.error);
  const first='跟唱 '+C.note(row.target)+' · 偏差 '+error+' 音分';
  if(!earlier)return first+'。這是這個音的第一筆紀錄。';
  const delta=Math.round(earlier.error)-error;
  return first+'。'+(delta===0?'與上次同音的偏差相近。':delta>0?'比上次同音接近 '+delta+' 音分。':'比上次同音多偏離 '+(-delta)+' 音分。');
}
const journalSections={overview:'journalOverview',songs:'journalSongs',records:'journalRecords'};
function selectJournalTab(name='overview'){
  if(!journalSections[name])name='overview';
  $('#journalDialog').scrollTop=0;
  for(const [key,id] of Object.entries(journalSections))$('#'+id).hidden=key!==name;
  document.querySelectorAll('[data-journal-tab]').forEach(b=>{
    const active=b.dataset.journalTab===name;b.setAttribute('aria-selected',String(active));b.setAttribute('tabindex',active?'0':'-1');
  });
}
function showJournal(name='overview'){
  document.querySelectorAll('.tools-menu').forEach(d=>d.open=false);renderJournal();
  if(!$('#journalDialog').open)$('#journalDialog').showModal();
  selectJournalTab(typeof name==='string'?name:'overview');
}
function showSongRecords(title){
  $('#journalFilter').value='song';
  $('#journalSongFilter').value=title;
  renderJournal();selectJournalTab('records');
}
function renderSongLibrary(rows){
  const library=M.songLibrary(rows,M.draft(memoryStorage())), body=$('#songLibrary');
  body.replaceChildren();
  if(!library.length){const empty=document.createElement('p');empty.className='library-empty';empty.textContent='先加入第一首想唱的歌。完成試唱後，這裡會保留你的調性與感受。';body.append(empty);return library;}
  for(const group of library){
    const item=document.createElement('article');item.className='song-card';
    const head=document.createElement('div');head.className='song-card-head';
    const text=document.createElement('div'), title=document.createElement('h3'), meta=document.createElement('p');
    title.textContent=group.title;meta.textContent=group.trials.length?'試唱 '+group.trials.length+' 次 · 舒服 '+group.comfortable+' 次（自評）':group.saved?'有收藏版本，尚無試唱自評':group.draft?.scoreConfirmed?'已核對原譜，尚未試唱':'已加入歌名，等待原譜';
    text.append(title,meta);
    const mark=document.createElement('span');mark.className='song-card-state';mark.textContent=group.saved?'已收藏':group.draft?'目前歌曲':'練過';
    head.append(text,mark);item.append(head);
    const latest=document.createElement('div');latest.className='song-card-latest';
    if(group.latest){latest.textContent='最近試唱｜'+keyLabel(group.latest.tonic,group.latest.mode)+' · '+feelingLabel(group.latest.feeling)+(group.latest.capo==null?'':' · Capo '+group.latest.capo);}
    else if(group.saved)latest.textContent='收藏版本｜'+keyLabel(group.saved.selected.tonic,group.saved.song.mode);
    else latest.textContent=group.draft?.scoreConfirmed?'下一步：確認舒服範圍或試唱':'下一步：加入吉他譜';
    item.append(latest);
    if(group.previous){
      const comparison=document.createElement('p');comparison.className='song-card-comparison';
      comparison.textContent='前一次：'+keyLabel(group.previous.tonic,group.previous.mode)+' · '+feelingLabel(group.previous.feeling)+' → 這一次：'+keyLabel(group.latest.tonic,group.latest.mode)+' · '+feelingLabel(group.latest.feeling)+'（自評）';
      item.append(comparison);
    }
    const actions=document.createElement('div');actions.className='actions song-card-actions';
    if(group.version||group.draft){
      const resume=document.createElement('button');resume.className='button';resume.textContent='接著練';
      resume.onclick=()=>{
        const existing=M.draft(memoryStorage());
        if(existing&&existing.title!==group.title&&!confirm('切換歌曲將取代目前的歌曲草稿，完成的練習及收藏仍會保留。繼續嗎？'))return;
        $('#journalDialog').close();
        if(group.version){resumePractice(group.version);keepDraft();}else restoreDraft(group.draft);
      };
      actions.append(resume);
    }
    if(group.saved&&group.version!==group.saved){
      const saved=document.createElement('button');saved.className='button secondary';saved.textContent='使用收藏版本';
      saved.onclick=()=>{
        const existing=M.draft(memoryStorage());
        if(existing&&existing.title!==group.title&&!confirm('切換歌曲將取代目前的歌曲草稿，完成的練習及收藏仍會保留。繼續嗎？'))return;
        resumePractice(group.saved);keepDraft();
      };
      actions.append(saved);
    }
    if(group.rows.length){
      const records=document.createElement('button');records.className='button secondary';records.textContent='試唱與收藏紀錄';records.onclick=()=>showSongRecords(group.title);actions.append(records);
    }
    item.append(actions);body.append(item);
  }
  return library;
}
function renderJournal(){
  const rows=journal(), body=$('#journalRows'), counts=M.stats(rows);
  $('#journalMetrics').innerHTML=[
    ['練習日',counts.days+' 天'],['練習活動',counts.activities+' 筆'],['實測跟唱',counts.pitch+' 次'],['收藏歌曲',counts.songs+' 首'],['估計工具時間',M.sessionStats(rows).all.sessions?durationText(M.sessionStats(rows).all.seconds):'尚未計時'],['實際轉調',M.sessionStats(rows).all.adjustments+' 次']
  ].map(([label,value])=>'<div><small>'+label+'</small><strong>'+value+'</strong></div>').join('');
  const week=M.week(rows), weekBody=$('#journalWeek');weekBody.replaceChildren();
  const weekday=['日','一','二','三','四','五','六'];
  week.forEach(day=>{
    const item=document.createElement('div'), label=document.createElement('small'), number=document.createElement('strong'), date=document.createElement('span');
    const d=new Date(day.date);item.className='week-day'+(day.count?' has-practice':'');
    item.setAttribute('aria-label',d.toLocaleDateString('zh-TW')+'，'+day.count+' 筆練習活動');
    label.textContent=weekday[d.getDay()];number.textContent=String(day.count);date.textContent=(d.getMonth()+1)+'/'+d.getDate();
    item.append(label,number,date);weekBody.append(item);
  });
  $('#journalWeekSummary').textContent='近 7 天練習 '+week.filter(d=>d.count>0).length+' 天，共 '+week.reduce((sum,d)=>sum+d.count,0)+' 筆實際活動。目標與感受不計入活動數。';
  const range=rows.find(r=>r.kind==='range'), goal=rows.find(r=>r.kind==='goal'), reflection=rows.find(r=>r.kind==='reflection');
  $('#reuseRange').hidden=!range;
  $('#journalRange').textContent=range?C.note(range.low)+' ～ '+C.note(range.high)+'（'+(range.source==='manual'?'手動填寫':'試唱後確認')+'）':'尚未記錄舒服範圍';
  $('#journalGoalSummary').textContent=goal?goal.text:'尚未設定目標';
  $('#journalReflectionSummary').textContent=reflection?reflection.text:'尚未記下困難或感受';
  $('#journalAdvice').textContent=memoryAdvice();
  const plan=nextPracticePlan(rows);$('#nextTaskTitle').textContent=plan.title;$('#nextTaskReason').textContent=plan.reason;
  $('#nextTaskStart').textContent=plan.label;$('#nextTaskStart').onclick=()=>runNextPlan(plan);
  const library=renderSongLibrary(rows), songSelect=$('#journalSongFilter'), oldSong=songSelect.value;
  songSelect.innerHTML='<option value="">全部歌曲</option>'+library.filter(g=>g.rows.length).map(g=>'<option value="'+esc(g.title)+'">'+esc(g.title)+'</option>').join('');
  songSelect.value=library.some(g=>g.title===oldSong&&g.rows.length)?oldSong:'';

  const targets=[...new Set(rows.filter(r=>r.kind==='pitch').map(r=>r.target))];
  const previous=Number($('#pitchHistoryTarget').value);
  $('#pitchHistoryTarget').innerHTML=targets.length?targets.map(t=>'<option value="'+t+'">'+C.note(t)+'</option>').join(''):'<option value="">尚無實測</option>';
  if(targets.includes(previous))$('#pitchHistoryTarget').value=String(previous);
  $('#pitchHistoryTarget').disabled=!targets.length;
  renderPitchHistory();
  body.replaceChildren();
  const filters={song:['song','trial'],pitch:['pitch'],range:['range'],skill:['chord','lesson'],reflection:['goal','reflection'],session:['session']};
  const filter=filters[$('#journalFilter').value];
  const bySong=$('#journalFilter').value==='song';$('#journalSongFilterLabel').hidden=!bySong;
  const chosen=bySong?songSelect.value:'';
  const visible=rows.filter(row=>(!filter||filter.includes(row.kind))&&(!chosen||row.title?.trim()===chosen));
  $('#journalFilterSummary').textContent='顯示 '+visible.length+' 筆紀錄，共 '+rows.length+' 筆。';
  if(!visible.length)body.textContent=rows.length?'目前沒有這類紀錄。可選擇全部紀錄。':'還沒有練習紀錄。完成一次跟唱、試唱或和弦練習即可開始累積。';
  visible.forEach(row=>{const i=rows.indexOf(row);
    const item=document.createElement('article'), date=document.createElement('small'), title=document.createElement('strong');
    date.textContent=new Date(row.time).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
    const labels={checkin:()=> '完成每日打卡',
      session:()=> '練習時段｜'+(row.title||'聲音／技巧練習')+' · '+durationText(row.activeSeconds)+' · 試唱 '+row.trials+' 次 · 調 Key '+row.adjustments+' 次 · '+(row.status==='finished'?'已結束':'尚未結束'),
      song:()=> '收藏版本｜'+row.title+' · '+keyLabel(row.selected.tonic,row.song.mode),
      pitch:()=>pitchSummary(row,rows.slice(i+1).find(r=>r.kind==='pitch'&&r.target===row.target)),
      range:()=> '舒服範圍｜'+C.note(row.low)+' ～ '+C.note(row.high)+' · '+(row.source==='manual'?'手動填寫':'試唱後確認'),
      trial:()=> '試唱自評｜'+row.title+' · '+keyLabel(row.tonic,row.mode)+' · '+feelingLabel(row.feeling)+(row.capo===null||row.capo===undefined?'':' · Capo '+row.capo),
      chord:()=> '和弦自評｜'+row.chord+' · '+(row.outcome==='clear'?'清楚發聲三次':'換和弦卡關'),
      lesson:()=> '轉調教學｜完成 '+row.questions+' 題（含提示或解答，不代表全數答對）',
      goal:()=> '練習目標｜'+(row.title?'「'+row.title+'」 · ':'')+row.text,reflection:()=> '練習感受｜'+(row.title?'「'+row.title+'」 · ':'')+row.text
    };
    title.textContent=labels[row.kind]();item.append(date,title);
    if(row.kind==='song'||(row.kind==='trial'&&M.validVersion(row.version))){const b=document.createElement('button');b.className='button secondary';b.textContent=row.kind==='trial'?'接續這次試唱':'照這個版本練';b.onclick=()=>resumePractice(row);item.append(b);}
    body.append(item);
  });
  const dialogue=$('#journalDialogue');if(dialogue){dialogue.replaceChildren();const all=M.messages(memoryStorage());let day='';for(const m of all){const key=M.dayKey(m.time);if(key!==day){const date=document.createElement('h4');date.textContent=new Date(m.time).toLocaleDateString('zh-TW');dialogue.append(date);day=key;}const line=document.createElement('p');line.textContent=new Date(m.time).toLocaleTimeString('zh-TW',{hour:'2-digit',minute:'2-digit'})+' · '+(m.role==='user'?'我':'助教')+'：'+m.text;dialogue.append(line);}if(!all.length)dialogue.textContent='還沒有保存的對話。';}
}
function renderPitchHistory(){
  const body=$('#pitchHistoryChart'), target=Number($('#pitchHistoryTarget').value), rows=journal(), c=M.comparison(rows,target);
  body.replaceChildren();
  if(!c){body.textContent='還沒有可比較的實測跟唱；完成一次參考音再回來。';return;}
  const label=document.createElement('p');
  const total=Math.round(c.first.error)-Math.round(c.latest.error);
  const trend=c.count>1?' 與最早一次相比：'+(total>0?'偏差減少 '+total+' 音分。':total<0?'偏差增加 '+(-total)+' 音分。':'偏差相近。'):'';
  label.textContent=pitchSummary(c.latest,c.previous)+' 共 '+c.count+' 次同音實測。'+trend;
  body.append(label);
  const data=M.pitchSeries(rows,target).slice(-8), max=Math.max(50,...data.map(x=>x.error));
  data.forEach((r,index)=>{
    const item=document.createElement('div');item.className='pitch-history-row';
    const date=document.createElement('small'), track=document.createElement('div'), bar=document.createElement('span'), value=document.createElement('strong');
    date.textContent=new Date(r.time).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
    track.className='pitch-history-track';bar.style.width=Math.max(0,Math.min(100,r.error/max*100))+'%';track.append(bar);
    value.textContent=Math.round(r.error)+' 音分';item.append(date,track,value);body.append(item);
  });
}
function journalChat(t){
  const entry=t.match(/^(目標|記下目標|記錄目標|記錄|紀錄|反思|卡關)\s*[:：]\s*(.+)$/);
  if(entry){
    const kind=/目標/.test(entry[1])?'goal':'reflection';
    if(sample){chat('目前是示範模式，不會將這則練習感受存成個人紀錄。');return true;}
    const ok=remember({kind,text:entry[2].slice(0,300)});
    chat(ok?'已記下'+(kind==='goal'?'你的目標':'你的練習感受')+'：'+entry[2]+'。下次回來我也能讀取這筆紀錄。':'無法寫入雲端紀錄，請檢查瀏覽器儲存設定。',false,[['看練習紀錄',showJournal]]);return true;
  }
  if(/^(記錄|紀錄|目標|反思|卡關)$/.test(t)){chat('直接輸入「目標：今天練會 F 和弦」或「記錄：副歌太高」，我會把你輸入的內容作為學習歷程保存。');return true;}
  if(/(?:上次|之前).*(?:聊|問|說)|還記得.*(?:聊|問|說)|對話(?:記錄|紀錄)/.test(t)){
    const previous=M.messages(memoryStorage()).filter(m=>m.role==='user'&&m.text!==t).at(-1);
    chat(previous?'你之前傳給我的訊息是：「'+previous.text+'」。\n'+memoryAdvice():'目前沒有較早的對話可讀。'+memoryAdvice(),false,[['查看練習記憶',showJournal]]);return true;
  }
  if(/音準|音高|唱準|跟唱/.test(t)&&/紀錄|記錄|上次|進步|以前|比較/.test(t)){
    const r=journal(),last=r.find(x=>x.kind==='pitch'), c=last?M.comparison(r,last.target):null;
    chat(c?pitchSummary(c.latest,c.previous)+' 只比較同一參考音，不代表整體歌唱實力。':'還沒有實測跟唱紀錄。先聽一個音，再跟著唱一次。',false,[['跟唱練習',()=>goto(profile?.confirmed?'pitch':'voice')],['看進步趨勢',showJournal]]);return true;
  }
  if(/音域|舒服範圍|聲音/.test(t)&&/上次|紀錄|記錄|我的|變化|進步/.test(t)){
    const range=journal().find(r=>r.kind==='range');chat(range?'最近確認的舒服範圍是 '+C.note(range.low)+' ～ '+C.note(range.high)+'（'+(range.source==='manual'?'手動填寫':'試唱後確認')+'）。這不是完整音域，可重新確認。':'目前沒有保存的舒服範圍。',false,(range?[['沿用上次範圍跟唱',reuseRange],['重新認識聲音',()=>goto('voice')],['我的紀錄',showJournal]]:[['重新認識聲音',()=>goto('voice')],['我的紀錄',showJournal]]));return true;
  }
  if(/下次|建議|今天練什麼|進步|我的目標|卡關|學習歷程|學習記憶/.test(t)){
    chat(memoryAdvice(),false,[nextTaskAction(),['我的歷程',showJournal],['設定下次目標',()=>handleChat('目標')]]);return true;
  }
  if(/上次|接著練|繼續練|紀錄|記錄/.test(t)){
    const rows=journal(), last=latestVersion(rows),d=M.draft(memoryStorage());
    const summary=d&&(!last||d.title!==last.title)?'你正在準備「'+d.title+'」，我可以接續歌曲草稿。':last?(last.kind==='trial'?'上次試唱「'+last.title+'」：'+feelingLabel(last.feeling)+'（自評），可以繼續比較。':'你收藏過「'+last.title+'」，可以接著練。'):'目前沒有歌曲版本可接續，可以先確認聲音或跟唱。';
    chat(summary,false,[['接著練習',showNextStep],['我的紀錄',showJournal],['加入新歌曲',()=>handleChat('加入新歌曲')]]);return true;
  }
  return false;
}
function offerSave(){
  const box=$('#versionFeedback');
  if(sample){box.textContent='這是模擬練習。用自己的歌曲試唱後，就可以記住舒服的版本。';return;}
  box.innerHTML='<label>這首歌叫什麼名字？<input id="journalTitle" maxlength="100"></label><div class="actions"><button class="button" id="journalSave">收藏這個舒服版本</button><button class="button secondary" id="finishPractice">完成練習，回到對話</button></div>';
  $('#journalTitle').value=guideTitle||song.name;$('#finishPractice').onclick=finishSession;
  $('#journalSave').onclick=()=>{
    const title=$('#journalTitle').value.trim();
    if(!title){$('#journalTitle').focus();return;}
    const hasScore=scoreMatchesSong();
    const ok=remember({kind:'song',title,song:{...song},selected:{...selected},profile:profile?.confirmed?{...profile}:null,scoreText:hasScore?scoreText:'',scoreConfirmed:hasScore?scoreConfirmed:null,scoreRangeKnown});
    if(ok){song.name=title;guideTitle=title;keepDraft();guideReply('已收藏你覺得舒服的「'+title+'」版本。下次我會陪你繼續練。',[['記下感受',()=>handleChat('記錄')],['看練習歷程',showJournal]]);}
    box.textContent=ok?'已記住「'+title+'」。下次打開首頁就能接著練。':'這台裝置無法儲存，請先複製練習卡。';const finish=document.createElement('button');finish.className='button secondary';finish.textContent='完成練習，回到對話';finish.onclick=finishSession;box.append(finish);
  };
}
function resetChatIntent(){awaiting=null;$('#chatInput').setAttribute('placeholder','跟我說想唱的歌，或遇到什麼困難');}
$('#startSongAction').onclick=()=>{resetChatIntent();handleChat('我有想唱的歌');};
$('#continueAction').onclick=()=>{
  resetChatIntent();const rows=journal();
  if(M.draft(memoryStorage())||latestVersion(rows)){handleChat('繼續上次練習');showNextStep();}
  else if(personalRange())goto('voice');
  else if(rows.length)handleChat('下次練什麼');
  else goto('voice');
};
$('#journalNav').onclick=showJournal;
$('#songsNav').onclick=()=>showJournal('songs');
$('#voiceNav').onclick=()=>{if(sample){sample=false;profile=recentRange();observed=null;trials=[];clearSongState();}else{profile=personalRange();observed=null;}goto('voice');};
$('#learnAction').onclick=()=>{resetChatIntent();handleChat('教我怎麼轉調');};
$('#journalFilter').onchange=renderJournal;
$('#journalSongFilter').onchange=renderJournal;
$('#libraryStartSong').onclick=()=>{$('#journalDialog').close();goto('chat');resetChatIntent();handleChat('我有想唱的歌');};
document.querySelectorAll('[data-journal-tab]').forEach(b=>{
  b.onclick=()=>selectJournalTab(b.dataset.journalTab);
  b.addEventListener('keydown',e=>{
    const names=Object.keys(journalSections), i=names.indexOf(b.dataset.journalTab);
    const j=e.key==='ArrowRight'?(i+1)%names.length:e.key==='ArrowLeft'?(i+names.length-1)%names.length:e.key==='Home'?0:e.key==='End'?names.length-1:-1;
    if(j<0)return;e.preventDefault();selectJournalTab(names[j]);document.querySelector('[data-journal-tab="'+names[j]+'"]').focus?.();
  });
});
$('#journalOpen').onclick=showJournal;
$('#journalClose').onclick=()=>$('#journalDialog').close();
$('#pitchHistoryTarget').onchange=renderPitchHistory;
$('#reuseRange').onclick=reuseRange;
$('#journalReflectionForm').onsubmit=e=>{
  e.preventDefault();const goal=$('#journalGoalInput').value.trim(), reflection=$('#journalReflectionInput').value.trim(), status=$('#journalSaveStatus');
  if(sample){status.textContent='示範模式不會儲存。請先離開示範。';return;}
  if(!goal&&!reflection){status.textContent='請先填寫目標或練習感受。';return;}
  const failures=[];
  if(goal){if(remember({kind:'goal',text:goal}))$('#journalGoalInput').value='';else failures.push('目標');}
  if(reflection){if(remember({kind:'reflection',text:reflection}))$('#journalReflectionInput').value='';else failures.push('感受');}
  renderJournal();status.textContent=failures.length?failures.join('與')+'未能儲存。':'已儲存。下次助教能讀到這些紀錄。';
};
$('#clearJournal').onclick=()=>{
  if(!confirm('確定清除此帳號雲端的所有練習歷程、收藏版本、歌曲草稿與對話記憶？這不會清除另外手動儲存的聲音摘要。'))return;
  try{teacherRequestId++;teacherBusy=false;teacherModeStatus();session=null;sessionMark=null;reflectionSession=null;memoryStorage().removeItem(M.HISTORY);memoryStorage().removeItem(M.CHAT);memoryStorage().removeItem(M.DRAFT);const old=memoryStorage().getItem('guitaid.coach.v1');try{profile=JSON.parse(old||'null')?.profile||null;}catch{profile=null;}observed=null;trials=[];guideTitle='';awaiting=null;skipVoice=false;$('#chat').replaceChildren();welcome();updateJournalEntry();renderJournal();$('#journalSaveStatus').textContent='已清除練習歷程與對話。';}catch{$('#journalSaveStatus').textContent='無法清除雲端資料，請檢查瀏覽器設定。';}
};
updateJournalEntry();

render();restoreDialogue();setupTeacherMode();
})();
