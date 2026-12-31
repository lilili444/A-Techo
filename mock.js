/* 本地预览用的假数据：打开 网址/?mock 时加载，不连 Supabase，刷新就恢复原样。加 &running 是正在计时的样子 */
(function () {
  const db = { sessions: new Map(), meta: new Map() }, now = new Date();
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
  window.__PLAN_TEST_STORE__ = {
    ready: true, session: async () => true, login: async () => {},
    all: async s => structuredClone([...db[s].values()]),
    put: async (s, o) => { if (window.__FAIL__) throw new Error('Failed to fetch'); db[s].set(o.id, structuredClone(o)); },
    del: async (s, id) => { db[s].delete(id); },
    newToken: async () => '示例口令-不能用',
  };
})();
