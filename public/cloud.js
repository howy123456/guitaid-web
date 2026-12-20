// Expose a synchronous view for PracticeMemory. Only authenticated rows persist.
function learningCloud(client, userId, report) {
  const table = () => client.from('student_learning');
  const own = query => query.eq('user_id', userId);
  const columns = 'user_id,learning_data,updated_at';
  const keys = {intro:'guitaid.intro', student:'guitaid.student', history: PracticeMemory.HISTORY, chat: PracticeMemory.CHAT,
    draft: PracticeMemory.DRAFT, profile: 'guitaid.coach.v1'};
  const names = new Map(Object.entries(keys).map(([name,key])=>[key,name]));
  let data = {}, version, exists = false, pending, timer, stopped = false;
  let changes = 0, saved = 0, conflict = false;

  async function load() {
    const {data: row, error} = await own(table().select(columns)).maybeSingle();
    if (error || (row && row.user_id !== userId)) throw Error('load');
    exists = !!row;
    version = row?.updated_at;
    data = row?.learning_data ?? {};
    if (typeof data !== 'object' || Array.isArray(data)) throw Error('format');
  }

  function change(key, value) {
    const name = names.get(key);
    if (!name || stopped) throw Error('inactive');
    if (value === null) delete data[name];
    else data[name] = JSON.parse(value);
    changes++;
    report('saving');
    clearTimeout(timer);
    timer = setTimeout(flush, 150);
  }

  async function write() {
    while (!stopped && saved !== changes) {
      const target = changes;
      const row = {...(data.student ? {nickname:data.student.name} : {}), learning_data: structuredClone(data),
        updated_at: new Date(Math.max(Date.now(), (Date.parse(version)||0)+1)).toISOString()};
      // Compare with the version read at login to reject stale device writes.
      let query;
      if (exists) {
        query = own(table().update(row));
        query = version == null ? query.is('updated_at',null) : query.eq('updated_at',version);
      } else query = table().insert({...row, user_id:userId});
      const result = await query.select('user_id,updated_at');
      if (result.error && result.error.code !== '23505') throw result.error;
      if (result.error || result.data?.[0]?.user_id !== userId) {
        conflict = true;
        report('conflict');
        return false;
      }
      exists = true;
      version = result.data[0].updated_at;
      saved = target;
    }
    report('saved');
    return saved === changes;
  }

  function flush() {
    clearTimeout(timer);
    if (conflict || stopped) return Promise.resolve(false);
    if (!pending) pending = write().catch(()=>{
      report('error');
      timer = setTimeout(flush, 8000);
      return false;
    }).finally(()=>{pending = null;});
    return pending;
  }

  async function migrate(email) {
    if (exists) return;
    const legacy = [];
    try {
      for (const key of names.keys()) {
        if (key === keys.student || key === keys.intro) continue;
        const raw = localStorage.getItem(key);
        if (raw && JSON.parse(raw) !== null) legacy.push([key,raw]);
      }
    } catch { return; }
    if (!legacy.length || !confirm('僅限個人裝置。確認舊練習與對話都屬於你，並移至 '+email+'？共用裝置請取消。')) return;
    for (const pair of legacy) change(...pair);
    if (!await flush()) throw Error('migration');
    for (const [key,raw] of legacy) if (localStorage.getItem(key) === raw) localStorage.removeItem(key);
  }

  return {load, migrate, flush, dirty:()=>saved !== changes,
    stop(){stopped = true; clearTimeout(timer); data = {};},
    store:{
      getItem:key=>JSON.stringify(data[names.get(key)]) ?? null,
      setItem:change, removeItem:key=>change(key,null)
    }};
}
