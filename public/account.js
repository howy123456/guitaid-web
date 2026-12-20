(async function () {
  'use strict';
  const el = id => document.getElementById(id);
  const form = el('authForm'), email = el('emailAddress'), password = el('accountPassword');
  const message = el('authMessage'), warning = el('syncWarning');
  const redirectTo = location.origin + location.pathname;
  window.addEventListener('hashchange',()=>{
    if (new URLSearchParams(location.hash.slice(1)).has('access_token')) location.reload();
  });
  const params = new URLSearchParams(location.hash.slice(1));
  let recovery = params.get('type') === 'recovery';
  let mode, owner, cloud, auth, leaving = false;
  el('retryAuth').onclick = () => location.reload();

  function show(next, text = '') {
    mode = next;
    form.hidden = false;
    email.hidden = email.disabled = next === 'update';
    password.hidden = password.disabled = next === 'reset';
    password.value = '';
    password.autocomplete = next === 'login' ? 'current-password' : 'new-password';
    el('submitAuth').textContent = el('authHeading').textContent =
      {login:'登入', signup:'註冊', reset:'寄送密碼重設信', update:'設定新密碼'}[next];
    el('switchAuth').hidden = next === 'update';
    el('switchAuth').textContent = next === 'login' ? '建立帳號' : '返回登入';
    el('forgot').hidden = next !== 'login';
    message.textContent = text;
  }

  function lock() {
    leaving = true;
    cloud?.stop();
    document.body.classList.add('locked');
    document.querySelectorAll('dialog[open]').forEach(d=>d.close());
    location.replace(redirectTo);
  }

  async function logout() {
    window.dispatchEvent(new Event('beforeLogout'));
    if (cloud?.dirty() && !await cloud.flush() && !confirm('仍有未同步的變更，登出會失去這些變更。確定登出？')) return;
    const {error} = await auth.signOut({scope:'local'});
    if (error) alert('登出失敗，請檢查連線後重試。');
    else lock();
  }

  function report(state) {
    const conflict = state === 'conflict';
    el('logout').textContent = (state === 'saved' ? '已同步' : state === 'saving' ? '同步中' : '未同步')+' · 登出';
    warning.hidden = state === 'saved' || state === 'saving';
    warning.textContent = conflict ? '另一裝置已更新，這次變更未儲存。點此重新載入' : '雲端儲存失敗，點此重試';
    warning.onclick = () => conflict ? location.reload() : cloud.flush();
  }

  function script(src) {
    return new Promise((resolve,reject)=>{
      const tag = document.createElement('script');
      tag.onload = resolve;
      tag.onerror = reject;
      tag.src = src;
      document.body.append(tag);
    });
  }

  try {
    const client = window.supabase.createClient('https://fivttgxrvetdzwhxiakp.supabase.co',
      'sb_publishable_xS5mU8LKRqllqAEEZIaviQ_a7-LUVmY',
      {auth:{storageKey:'guitaid-supabase-auth-v1',flowType:'implicit'}});
    auth = client.auth;
    el('switchAuth').onclick = ()=>show(mode === 'login' ? 'signup' : 'login');
    el('forgot').onclick = ()=>show('reset');
    el('logout').onclick = el('exitAuth').onclick = logout;
    auth.onAuthStateChange((event,session)=>{
      if (event === 'PASSWORD_RECOVERY') recovery = true;
      if (!leaving && owner && session?.user.id !== owner) lock();
    });
    form.onsubmit = async event=>{
      event.preventDefault();
      const credentials = {email:email.value.trim(), password:password.value};
      const action = mode;
      for (const b of form.querySelectorAll('button')) b.disabled = true;
      message.textContent = '處理中…';
      try {
        const {data,error} = await ({
          signup:()=>auth.signUp({...credentials,options:{emailRedirectTo:redirectTo}}),
          login:()=>auth.signInWithPassword(credentials),
          reset:()=>auth.resetPasswordForEmail(credentials.email,{redirectTo}),
          update:()=>auth.updateUser({password:credentials.password})
        })[action]();
        if (error) throw error;
        if (action === 'reset' || (action === 'signup' && !data.session))
          show('login','請查收電子郵件，依信中連結完成操作。');
        else location.replace(redirectTo);
      } catch (error) {
        message.textContent = error.status === 429 ? '操作過於頻繁，請稍後再試。' :
          action === 'login' ? '登入失敗，請確認信箱、密碼及驗證信。' :
          '操作失敗，請檢查網路、信箱或密碼長度後再試。';
      } finally {
        for (const b of form.querySelectorAll('button')) b.disabled = false;
      }
    };

    const {data:{session},error} = await auth.getSession();
    if (params.has('error') || params.has('access_token')) history.replaceState(null,'',redirectTo);
    if (error || !session || params.has('error')) {
      show('login',params.has('error') || recovery ? '連結無效或已過期，請重新申請。' : '');
      return;
    }
    owner = session.user.id;
    el('exitAuth').hidden = false;
    const {data:{user},error:invalid} = await auth.getUser();
    if (invalid || user?.id !== owner) throw Error('session');
    if (recovery) return show('update','請輸入新密碼。');
    message.textContent = '正在載入你的練習紀錄…';
    cloud = learningCloud(client, owner, report);
    await cloud.load();
    await cloud.migrate(user.email);
    if (leaving) return;
    window.learningStore = cloud.store;
    window.teacherAccount={
      consent:user.user_metadata?.guitaid_ai_v1,
      async token(){
        const {data,error}=await auth.getSession();
        if(error||leaving||data.session?.user.id!==owner)throw Error('401');
        return data.session.access_token;
      },
      async save(value){
        await this.token();
        const {data,error}=await auth.updateUser({data:{guitaid_ai_v1:value}});
        if(error||leaving||data.user?.id!==owner||data.user.user_metadata?.guitaid_ai_v1!==value)
          throw Error('consent');
        this.consent=value;
      }
    };
    await script('coach.js?v=account10');
    await script('share.js');
    await script('demo-learners.js?v=1');
    if (leaving) return;
    window.addEventListener('online',cloud.flush);
    window.addEventListener('pagehide',cloud.flush);
    document.addEventListener('visibilitychange',()=>{if(document.hidden) cloud.flush();});
    window.addEventListener('beforeunload',e=>{
      if (!leaving && cloud.dirty()) {e.preventDefault();e.returnValue = true;}
    });
    window.addEventListener('pageshow',e=>{if(e.persisted) location.reload();});
    el('account').hidden = true;
    script('growth.js?v=8').then(()=>{
      if(leaving)return;
      const center=window.openGrowthCenter(client,cloud,null,{email:user.email});
      const intro=()=>{if(!leaving)center.firstVisit();};
      if(el('teacherDialog').open)el('teacherDialog').addEventListener('close',intro,{once:true});
      else intro();
    }).catch(()=>{
      el('dailyOpen').onclick=el('growthOpen').onclick=()=>alert('個人中心未載入，請重新整理。');
    });
    document.body.classList.remove('locked');
    if(window.GuitAIdConfig?.coachEnabled && window.teacherAccount.consent==null)
      el('teacherModeOpen').click();
  } catch {
    message.textContent = '無法載入帳號或練習資料，請檢查網路後重試。';
    el('retryAuth').hidden = false;
  }
})();
