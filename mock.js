/* 本地预览用的假数据：打开 网址/?mock 时加载，不连 Supabase，刷新就恢复原样。加 &running 是正在计时的样子 */
(function () {
  const db = { sessions: new Map(), meta: new Map(), goals: new Map(), habits: new Map(), checks: new Map(), wishes: new Map() }, now = new Date();
  const add = (days, h, m, mins, cat, task = '') => {
    const a = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, h, m), id = 'mock-' + db.sessions.size;
    if (a.getTime() + mins * 60000 < now) db.sessions.set(id, { id, kind: !mins ? 'skip' : cat === 'phone' ? 'scroll' : 'timer', cat, task, start: a.toISOString(), end: new Date(a.getTime() + mins * 60000).toISOString() });
  };
  for (let d = 0; d < 16; d++) {   // 每天差不多的作息，长短有变化
    const k = (d * d + 3 * d) % 11 % 5;
    add(d, 0, 20, 440 + k * 12, 'sleep'); add(d, 9, 5, 0, 'phone', '回邮件'); add(d, 9, 30, 95 - k * 9, 'work', '论文第二章');
    add(d, 11, 40, 22 + k * 8, 'phone', '改作品集'); add(d, 13, 0, 55 + k * 11, 'make', '草图'); add(d, 15, 10, 20 + k * 4, 'life', '洗衣服');
    if (k % 2) add(d, 17, 0, 40, 'sport'); add(d, 20, 0, 50 + k * 6, 'show');
  }
  delete db.sessions.get('mock-3').cat;   // v0.1 的旧记录没有类别
  if (/[?&]running\b/.test(location.search)) db.sessions.set('run', { id: 'run', kind: 'timer', cat: 'work', mode: 'down', target: 25, task: '论文第二章', start: new Date(now - 754000).toISOString(), end: null });
  // 目标：年 → 月 → 周 → 日
  const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const y = now.getFullYear(), at = { year: key(new Date(y, 0, 1)), month: key(new Date(y, now.getMonth(), 1)), week: key(new Date(y, now.getMonth(), now.getDate() - (now.getDay() + 6) % 7)), day: key(now) };
  const goal = (id, level, title, type, o = {}) => db.goals.set(id, { id, level, title, type, at: at[level], done: null, createdAt: `2027-01-01T00:00:${String(db.goals.size).padStart(2, '0')}Z`, ...o });
  goal('y1', 'year', '📚 读 24 本书', 'count', { target: 24, unit: '本', value: 2, cat: 'work' });
  goal('y2', 'year', '🎨 做完作品集', 'sub', { cat: 'make' });
  goal('y3', 'year', '学习 500 小时', 'time', { target: 500, cat: 'work' });
  goal('m1', 'month', '读 2 本书', 'count', { target: 2, unit: '本', cat: 'work', parent: 'y1' });
  goal('m2', 'month', '重做首页', 'check', { cat: 'make', parent: 'y2', done: '2027-01-05T00:00:00Z' });
  goal('m3', 'month', '拍完三个项目', 'count', { target: 3, unit: '个', value: 1, cat: 'make', parent: 'y2' });
  goal('w1', 'week', '读完《反脆弱》', 'count', { target: 4, unit: '章', value: 2, cat: 'work', parent: 'm1', add: 1 });
  goal('w2', 'week', '学习 10 小时', 'time', { target: 10, cat: 'work', parent: 'y3' });
  goal('w3', 'week', '住心 10 次', 'held', { target: 10, cat: 'phone' });
  goal('w4', 'week', '玩手机', 'time', { target: 2, max: true, cat: 'phone' });
  goal('w5', 'week', '给导师发邮件', 'check', {});
  goal('w6', 'week', '修完第一组照片', 'check', { cat: 'make', parent: 'm3', done: '2027-01-06T00:00:00Z' });
  goal('d1', 'day', '读第三章', 'count', { target: 1, unit: '章', cat: 'work', parent: 'w1' });
  goal('d2', 'day', '洗衣服', 'check', { cat: 'life' });
  // 打卡：去年到今天
  const habit = (id, name, color, per, times, hit) => {
    db.habits.set(id, { id, name, color, per, times, createdAt: `2026-01-01T00:00:0${db.habits.size}Z` });
    for (let d = new Date(y - 1, 0, 1), i = 0; d <= now; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), i++) if (hit(d.getDay(), i)) db.checks.set(`${id}:${key(d)}`, { id: `${id}:${key(d)}`, habit: id, date: key(d) });
  };
  habit('climb', '攀岩', '#6fa564', 'week', 1, (w, i) => w === (i % 3 ? 6 : 0) && i % 17);
  habit('read', '阅读', '#c05f45', 'day', 1, (w, i) => i * i % 11 % 4 !== 3);
  habit('sleep', '早睡', '#8f74cf', 'day', 1, (w, i) => i % 13 > 5 && i % 5);
  habit('draw', '画画', '#e8962a', 'week', 2, (w, i) => w === 3 || w === 0 && i % 4);
  goal('y4', 'year', '攀岩', 'habit', { target: 50, habit: 'climb', every: 'week' });
  [['去海边看一次日出'], ['攀岩 V4', `${y}-01-07`], ['读 24 本书'], ['拍一次生日写真', `${y}-01-05`], ['学会游泳'], ['给腊肠狗画一本小书，要有封面、扉页和一点点故事', `${y}-01-02`], ['去露营']].forEach(([title, done], i) => db.wishes.set('q' + i, { id: 'q' + i, year: y, title, done: done || null, createdAt: `2027-01-01T00:00:0${i}Z` }));
  window.__PLAN_TEST_STORE__ = {
    ready: true, session: async () => true, login: async () => {},
    all: async s => structuredClone([...db[s].values()]),
    put: async (s, o) => { if (window.__FAIL__) throw new Error('Failed to fetch'); db[s].set(o.id, structuredClone(o)); },
    putAll: async (s, list) => { if (window.__FAIL__) throw new Error('Failed to fetch'); list.forEach(o => db[s].set(o.id, structuredClone(o))); },
    del: async (s, id) => { if (window.__FAIL__) throw new Error('Failed to fetch'); db[s].delete(id); },
    delAll: async (s, ids) => { if (window.__FAIL__) throw new Error('Failed to fetch'); ids.forEach(id => db[s].delete(id)); },
    newToken: async () => '示例口令-不能用',
  };
})();
