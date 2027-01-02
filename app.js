/* ============================================================
   一本手账 · 程序逻辑：计时 + 统计 + 各页共用的部分（目标和 MY 100 在 goals.js，打卡在 habits.js）
   ------------------------------------------------------------
   Store：唯一和 Supabase 打交道的地方（plan_records 表，见 supabase/schema.sql）。
   sessions 一条计时：{ id, kind: 'timer' 普通 | 'scroll' 玩手机 | 'skip' 住心（想做但没做；归在 cat 那个类别下面，只算次数）,
              cat 类别 id（玩手机的固定是 'phone'，v0.1 的旧记录没有这个字段）, task 备注,
              mode: 'up' 正计时 | 'down' 倒计时, target 倒计时的分钟数,
              start, end（null = 正在计时；skip 的 start 和 end 一样）, createdAt, updatedAt }
   meta 里 id 是 'cats' 的一条放全部类别：{ id: 'cats', list: [{ id, name, emoji, color, parent, off }] }
              parent 是大类的 id（大类没有）；小类跟大类的颜色；off = 归档（以前的记录还在；大类归档了，它的小类也跟着收起来）
   倒计时到点就算结束（end = start + target），网页当时没开着，下次打开时补上。
   时间存 UTC，显示时换成这台设备的当地时间。计时只看开始和结束的时间点，网页关掉也不影响。
   和一卷磁带在同一个域名下：localStorage 如果要用，名字一律以 techo: 开头，免得撞名。
   ============================================================ */
const APP_VERSION = '0.10.0';   // 和 index.html 里的 ?v= 保持一致

const Store = window.__PLAN_TEST_STORE__ || (() => {
  const cfg = window.JOURNAL_CONFIG || {};
  const sb = window.supabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey) : null;
  const check = ({ data, error }) => { if (error) throw error; return data; };
  let userId = null;
  return {
    ready: !!sb,
    async session() { const s = check(await sb.auth.getSession()).session; userId = s && s.user.id; return !!s; },
    async login(email, password) { userId = check(await sb.auth.signInWithPassword({ email, password })).user.id; },
    async all(store) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const rows = check(await sb.from('plan_records').select('data').eq('store', store).order('id').range(from, from + 999));
        out.push(...rows.map(r => r.data));
        if (rows.length < 1000) return out;
      }
    },
    async put(store, obj) { check(await sb.from('plan_records').upsert({ user_id: userId, store, id: obj.id, data: obj, updated_at: new Date().toISOString() }, { onConflict: 'user_id,store,id' })); },
    async putAll(store, list) {   // 一次存很多条
      for (let i = 0; i < list.length; i += 500) check(await sb.from('plan_records').upsert(list.slice(i, i + 500).map(obj => ({ user_id: userId, store, id: obj.id, data: obj, updated_at: new Date().toISOString() })), { onConflict: 'user_id,store,id' }));
    },
    async del(store, id) { check(await sb.from('plan_records').delete().eq('store', store).eq('id', id)); },
    async delAll(store, ids) {
      for (let i = 0; i < ids.length; i += 100) check(await sb.from('plan_records').delete().eq('store', store).in('id', ids.slice(i, i + 100)));
    },
    async newToken() { return check(await sb.rpc('plan_new_token')); },
  };
})();

/* ---------- 小工具 ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const weekStart = d => addDays(d, -((d.getDay() + 6) % 7));   // 周一开始
const sameDay = (a, b) => dayStart(a).getTime() === dayStart(b).getTime();
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const md = d => `${d.getMonth() + 1}月${d.getDate()}日`;
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const keyDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const localInput = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hm(d)}`;
function span(ms) {
  const m = Math.round(ms / 60000);
  if (ms > 0 && m < 1) return '不到 1 分钟';
  return m < 60 ? `${m} 分钟` : `${Math.floor(m / 60)} 小时 ${m % 60} 分`;
}
function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600);
  return (h ? h + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
}
const readPref = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem('techo:' + k)) }; } catch (e) { return d; } };
const writePref = (k, v) => { try { localStorage.setItem('techo:' + k, JSON.stringify(v)); } catch (e) { /* 存不了就算了 */ } };
let toastTimer;
function toast(text) {
  const t = $('#toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}
function errText(e) {
  if (e && /^(PGRST205|PGRST202|42P01)$/.test(e.code)) return '数据库还没设置好：请在 Supabase 的 SQL Editor 里运行 supabase/schema.sql。';
  if (/fetch|network|load failed/i.test(e && e.message)) return '网络不通，保存失败。';
  return '出错了：' + ((e && e.message) || '不知道原因');
}

// 窗口右上角的叉号。写在内容最后面，免得一打开就选中它
const closeX = (to = 'data-close', name = '关闭') => `<button type="button" class="x" ${to} aria-label="${name}"></button>`;

/* ---------- 数据 ---------- */
const COLORS = ['#6fa564', '#c05f45', '#e58bb5', '#3f8fbf', '#e8962a', '#8f74cf', '#a8921f', '#9a9a9a'];
const DEFAULT_CATS = [
  { id: 'work', name: '学习', emoji: '📖', color: COLORS[1] },
  { id: 'make', name: '创作', emoji: '🎨', color: COLORS[4] },
  { id: 'body', name: '身体', emoji: '🌿', color: COLORS[0] },
  { id: 'sleep', name: '睡眠', emoji: '🛏️', parent: 'body' },
  { id: 'sport', name: '运动', emoji: '🏃', parent: 'body' },
  { id: 'fun', name: '娱乐', emoji: '🎢', color: COLORS[2] },
  { id: 'phone', name: '玩手机', emoji: '📱', parent: 'fun' },   // 快捷指令记的都归这里，不能归档、不能删除
  { id: 'show', name: '看剧', emoji: '📺', parent: 'fun' },
  { id: 'life', name: '琐事', emoji: '🧺', color: COLORS[3] },
];
const today0 = () => dayStart(new Date());
const state = {
  sessions: [], goals: [], cats: DEFAULT_CATS, page: 'timer', day: today0(), today: today0(), busy: false,
  period: 'week', at: today0(), focus: null,   // 统计：看哪一段、环形图选中的大类
  habits: [], habitOrder: [], checks: new Set(), hat: today0(), habit: null, view: 'time',   // 打卡：看哪个月、打开了哪个习惯的月历；view 是统计看计时还是打卡
  wishes: [], wish: false, wyear: today0().getFullYear(),   // MY 100：是不是打开着、哪一年
  level: 'week', gat: today0(), open: new Set(),   // 目标：看哪一级、哪一段、展开了哪些
  pick: { ...readPref('pick', { cat: 'work', mins: 25 }), mode: 'up' },   // 每次打开都是正计时
};
const LOST = { id: '', name: '无类别', emoji: '', color: COLORS[7] };
const catById = id => state.cats.find(c => c.id === id) || LOST;
const topOf = c => c.parent ? catById(c.parent) : c;
const colorOf = c => topOf(c).color || LOST.color;
const isOff = c => !!(c.off || topOf(c).off);   // 自己归档了，或者大类归档了
const catOf = s => catById(s.cat || 'phone');
const catName = c => `${c.emoji ? esc(c.emoji) + ' ' : ''}${esc(c.name)}`;
const kids = (id, all) => state.cats.filter(c => c.parent === id && (all || !c.off));
const tops = all => state.cats.filter(c => !c.parent && (all || !c.off));

const startOf = s => Date.parse(s.start);
const limitOf = s => s.mode === 'down' && s.target ? startOf(s) + s.target * 60000 : Infinity;
const endOf = s => s.end ? Date.parse(s.end) : Math.min(Date.now(), limitOf(s));
const running = () => state.sessions.find(s => !s.end && Date.now() < limitOf(s));
// a 到 b 之间的计时段；超出去的部分切掉（跨过半夜的会切成两天）
const parts = (a, b) => state.sessions.filter(s => s.kind !== 'skip')
  .map(s => ({ s, from: Math.max(a, startOf(s)), to: Math.min(b, endOf(s)) })).filter(p => p.to > p.from);
const skipsOf = (a, b) => state.sessions.filter(s => s.kind === 'skip' && startOf(s) >= a && startOf(s) < b);
const skipsIn = (a, b, cat) => skipsOf(a, b).filter(s => !cat || catOf(s).id === cat || catOf(s).parent === cat).length;   // cat：只算这一类（大类连小类一起）

// 倒计时到点了但还没写上结束时间的：补上
async function closeExpired() {
  for (const s of state.sessions.filter(x => !x.end && Date.now() >= limitOf(x))) {
    const done = { ...s, end: new Date(limitOf(s)).toISOString(), updatedAt: new Date().toISOString() };
    await Store.put('sessions', done);
    Object.assign(s, done);
  }
}
async function reload() {
  await checkQueue;   // 等正在存的打卡存完，免得读到旧的
  const ver = checkVer;
  const [sessions, meta, goals, habits, checks, wishes] = await Promise.all(['sessions', 'meta', 'goals', 'habits', 'checks', 'wishes'].map(s => Store.all(s)));
  Object.assign(state, { habits, wishes, habitOrder: (meta.find(m => m.id === 'habits') || { order: [] }).order });
  if (ver === checkVer) state.checks = new Set(checks.map(c => c.id));   // 读的这会儿又点了打卡，就以页面上的为准
  state.goals = goals;
  state.sessions = sessions;
  const saved = meta.find(m => m.id === 'cats');
  state.cats = saved ? saved.list : DEFAULT_CATS;
  await closeExpired().catch(() => {});   // 没补上也不影响显示，下次再补
}
// 做一件要写数据库的事：做完重新读一遍，出错就提示。返回有没有成功
async function act(job) {
  if (state.busy) return false;
  state.busy = true;
  document.querySelectorAll('.btn').forEach(b => { b.disabled = true; });
  let ok = false;
  try { await job(); ok = true; await reload(); }
  catch (e) { toast(ok ? '已保存，刷新失败' : errText(e)); }
  state.busy = false;
  document.querySelectorAll('.btn').forEach(b => { b.disabled = false; });
  if (ok) render();
  return ok;
}

/* ---------- 显示 ---------- */
function render() {
  const now = today0();
  if (!sameDay(now, state.today)) {   // 过了半夜
    if (sameDay(state.day, state.today)) state.day = now;
    if (sameDay(state.at, state.today)) state.at = now;
    if (sameDay(state.gat, state.today)) state.gat = now;
    if (sameDay(state.hat, state.today)) state.hat = now;
    state.today = now;
  }
  document.querySelectorAll('[data-page]').forEach(b => b.setAttribute('aria-current', b.dataset.page === state.page));
  $('#to-habits').hidden = state.page !== 'habits';
  $('#page-habits').hidden = state.page !== 'habits';
  $('#page-timer').hidden = state.page !== 'timer';
  $('#page-stats').hidden = state.page !== 'stats';
  $('#page-goals').hidden = state.page !== 'goals';
  if (state.page === 'timer') { renderNow(); renderDay(); } else if (state.page === 'goals') renderGoals(); else if (state.page === 'habits') renderHabits(); else renderStats();
}
const seg = (name, list, cur) => `<div class="seg">${list.map(([v, t]) => `<button type="button" data-${name}="${v}" aria-pressed="${v === cur}">${t}</button>`).join('')}</div>`;
const chip = (c, on) => `<button type="button" class="chip" data-cat="${esc(c.id)}" aria-pressed="${on}" style="--c:${colorOf(c)}">${catName(c)}</button>`;

const SKIP = '<button type="button" class="btn" data-do="skip">住心</button>';
const PENCIL = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 16.5l.9-3.8L13.6 3.5a1.4 1.4 0 0 1 2 0l.9.9a1.4 1.4 0 0 1 0 2L7.3 15.6zM12 5.1l2.9 2.9"/></svg>';
function renderNow(force) {
  const box = $('#now'), run = running();
  const key = run ? JSON.stringify([run, catOf(run)]) : JSON.stringify([state.pick, state.cats]);
  if (!force && box.dataset.key === key) return tick();   // 没变就不重画，免得打断正在打的字
  const typed = $('#task') ? $('#task').value : '', slid = box.querySelector('.tops') ? box.querySelector('.tops').scrollLeft : 0;
  box.dataset.key = key;
  if (run) {
    const c = catOf(run), from = new Date(run.start);
    box.innerHTML = `<div class="running" style="--c:${colorOf(c)}">
      <p class="what">${catName(c)}</p>
      <p class="clock" id="clock" role="timer"></p>
      <p class="soft">${sameDay(from, state.today) ? '' : md(from) + ' '}${hm(from)} 开始${run.mode === 'down' ? ` · 倒计时 ${run.target} 分钟` : ''}</p>
      ${run.task ? `<p class="task">${esc(run.task)}</p>` : ''}
      <div class="btns"><button type="button" class="btn main" data-do="stop">停止</button>${SKIP}</div></div>`;
    return tick();
  }
  const p = state.pick;
  if (catById(p.cat) === LOST || isOff(catById(p.cat))) p.cat = (tops()[0] || catById('phone')).id;
  // 大类只是分类：有小类的，换成上次在这一类里用的小类（没用过就第一个）；没有小类的，自己就是一个选项
  const top = topOf(catById(p.cat)), sub = kids(top.id);
  if (sub.length && p.cat === top.id) p.cat = (sub.find(x => x.id === (p.last || {})[top.id]) || sub[0]).id;
  p.last = { ...p.last, [top.id]: p.cat };
  box.dataset.key = JSON.stringify([p, state.cats]);
  const c = catById(p.cat);
  box.innerHTML = `
    <div class="tops">${tops().map(x => `<button type="button" data-cat="${esc(x.id)}" aria-pressed="${x === top}">${esc(x.name)}</button>`).join('')}</div>
    <div class="chips">${(sub.length ? sub : [top]).map(x => chip(x, x === c)).join('')}<button type="button" class="pencil" data-cats aria-label="编辑类别">${PENCIL}</button></div>
    <div class="note"><input id="task" maxlength="200" autocomplete="off" aria-label="备注" placeholder="备注" value="${esc(typed)}"><button type="button" data-mode="${p.mode === 'down' ? 'up' : 'down'}" aria-expanded="${p.mode === 'down'}">${p.mode === 'down' ? '倒计时' : '正计时'}</button></div>
    ${p.mode === 'down' ? `<div class="mins">${[5, 15, 25, 45, 60].map(m => `<button type="button" data-mins="${m}" aria-pressed="${m === p.mins}">${m}</button>`).join('')}<label><input id="mins" type="number" inputmode="numeric" min="1" max="720" value="${p.mins}" aria-label="倒计时分钟数">分钟</label></div>` : ''}
    <div class="btns"><button type="button" class="btn main" data-do="start">开始</button>${SKIP}</div>`;
  const row = box.querySelector('.tops'), on = row.querySelector('[aria-pressed="true"]');   // 大类多了左右滑，选中的那个要看得见
  row.scrollLeft = Math.min(Math.max(slid, on.offsetLeft + on.offsetWidth + 10 - row.clientWidth), on.offsetLeft - 10);
}
const heldToday = () => skipsIn(state.today.getTime(), addDays(state.today, 1).getTime());
let finishing = false;
async function tick() {
  const open = state.sessions.find(s => !s.end), el = $('#clock');
  if (!open || !el) return;
  if (Date.now() < limitOf(open)) { el.textContent = clock(open.mode === 'down' ? limitOf(open) - Date.now() + 999 : Date.now() - startOf(open)); return; }
  if (finishing || state.busy) return;   // 倒计时到点
  finishing = true;
  ring(); toast(`${catOf(open).name} ${open.target} 分钟，时间到`);
  el.textContent = '00:00';
  await closeExpired().catch(e => toast(errText(e)));
  finishing = false;
  render();
}
// 到点响三声。浏览器只允许点过页面以后出声，所以点“开始”时先准备好
let audio;
function readySound() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (e) { /* 没有声音也能用 */ } }
function ring() {
  if (!audio) return;
  [0, .45, .9].forEach(t => {
    const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + t;
    o.frequency.value = 880; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(.25, at); g.gain.exponentialRampToValueAtTime(.001, at + .4);
    o.start(at); o.stop(at + .42);
  });
}

function renderDay() {
  const d = state.day, a = d.getTime(), b = addDays(d, 1).getTime(), len = b - a, ps = parts(a, b), isToday = sameDay(d, state.today);
  const list = state.sessions.filter(s => startOf(s) < b && (startOf(s) >= a || endOf(s) > a)).sort((x, y) => y.start.localeCompare(x.start));
  $('#day').innerHTML = `
    <div class="bar-head"><h2>${isToday ? '今天' : `${md(d)} 周${WEEK[d.getDay()]}`}</h2>
      <div class="arrows"><button type="button" data-day="-1" aria-label="前一天">←</button><button type="button" data-day="1" aria-label="后一天" ${isToday ? 'disabled' : ''}>→</button></div></div>
    <p class="total">${span(ps.reduce((n, p) => n + p.to - p.from, 0))}</p>
    <div class="strip" aria-hidden="true">${ps.map(p => `<i title="${esc(catOf(p.s).name)} ${hm(new Date(p.from))}–${hm(new Date(p.to))}" style="left:${(p.from - a) / len * 100}%;width:${(p.to - p.from) / len * 100}%;background:${colorOf(catOf(p.s))}"></i>`).join('')}</div>
    <div class="hours" aria-hidden="true">${[0, 6, 12, 18, 24].map(h => `<span style="left:${h / 24 * 100}%">${h}</span>`).join('')}</div>
    <ul class="list">${list.map(s => {
      const from = new Date(s.start), c = catOf(s), skip = s.kind === 'skip';
      return `<li><button type="button" data-edit="${esc(s.id)}" style="--c:${colorOf(c)}"><span class="t">${hm(from)}${skip ? '' : `<br>${s.end ? hm(new Date(s.end)) : '现在'}`}</span>
        <span class="what">${catName(c)}${s.task ? `<small>${esc(s.task)}</small>` : ''}</span>${skip ? '<span class="stamp">住心</span>' : `<span class="len">${span(endOf(s) - from)}</span>`}</button></li>`;
    }).join('')}</ul>
    <button type="button" class="link" data-add>补记</button>`;
}

/* ---------- 统计 ---------- */
const PERIODS = [['day', '日'], ['week', '周'], ['month', '月'], ['year', '年']];
function periodOf(kind, d, step = 0) {   // 含有 d 的那一段，step 是往前 / 往后几段
  const y = d.getFullYear(), m = d.getMonth();
  if (kind === 'day') { const a = addDays(d, step); return [a, addDays(a, 1)]; }
  if (kind === 'week') { const a = addDays(weekStart(d), step * 7); return [a, addDays(a, 7)]; }
  if (kind === 'month') return [new Date(y, m + step, 1), new Date(y, m + step + 1, 1)];
  return [new Date(y + step, 0, 1), new Date(y + step + 1, 0, 1)];
}
// 用来对比的上一段。这一段还没过完时，只比到同样的进度（周五下午就比到上周五下午）
function beforeOf(kind, [a, b]) {
  const [pa, pb] = periodOf(kind, a, -1), now = Date.now();
  return [pa, now < b.getTime() ? new Date(Math.min(pb.getTime(), pa.getTime() + now - a.getTime())) : pb];
}
function periodName(kind, [a, b]) {
  if (kind === 'day') return `${md(a)} 周${WEEK[a.getDay()]}`;
  if (kind === 'week') return `${md(a)} – ${md(addDays(b, -1))}`;
  return kind === 'month' ? `${a.getFullYear()}年${a.getMonth() + 1}月` : `${a.getFullYear()}年`;
}
function sumCats([a, b]) {   // 每个类别多少毫秒；大类的包括它下面的小类
  const own = new Map(), top = new Map();
  let all = 0;
  for (const p of parts(a.getTime(), b.getTime())) {
    const c = catOf(p.s), t = topOf(c).id, ms = p.to - p.from;
    all += ms;
    own.set(c.id, (own.get(c.id) || 0) + ms);
    top.set(t, (top.get(t) || 0) + ms);
  }
  return { own, top, all };
}
const pct = (n, all) => (all ? n / all * 100 : 0).toFixed(1) + '%';
function change(old, now) {
  if (!old) return now ? '<span class="up">新</span>' : '';
  const v = (now - old) / old * 100;
  if (Math.abs(v) < .05) return '<span class="soft">0.0%</span>';
  return `<span class="${v < 0 ? 'down' : 'up'}">${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}%</span>`;
}
// 圆角的环形图：每一块往里缩一圈，再用同色的圆角描边补回来
function donut(items, all) {
  const R = 100, r = 60, gap = 1.6, at = (rad, a) => `${(rad * Math.sin(a)).toFixed(2)} ${(-rad * Math.cos(a)).toFixed(2)}`;
  let from = 0;
  return `<svg viewBox="-102 -102 204 204" class="donut" role="img" aria-label="各类别占比">${items.map(({ c, ms }) => {
    const a = from, size = ms / all * Math.PI * 2, b = from += size;
    const dim = state.focus !== null && state.focus !== c.id ? ' class="dim"' : '', tag = `data-focus="${esc(c.id)}"${dim}`, tip = `<title>${esc(c.name)} ${span(ms)}，${pct(ms, all)}</title>`;
    if (items.length === 1) return `<circle r="80" fill="none" stroke="${colorOf(c)}" stroke-width="40" ${tag}>${tip}</circle>`;
    const round = Math.max(.4, Math.min(8, (size * r - gap) / 2 - .3)), out = R - round, inn = r + round;
    const po = Math.min((round + gap / 2) / out, size / 2 - .001), pi = Math.min((round + gap / 2) / inn, size / 2 - .001);
    return `<path d="M${at(out, a + po)}A${out} ${out} 0 ${size - 2 * po > Math.PI ? 1 : 0} 1 ${at(out, b - po)}L${at(inn, b - pi)}A${inn} ${inn} 0 ${size - 2 * pi > Math.PI ? 1 : 0} 0 ${at(inn, a + pi)}Z" fill="${colorOf(c)}" stroke="${colorOf(c)}" stroke-width="${round * 2}" stroke-linejoin="round" ${tag}>${tip}</path>`;
  }).join('')}</svg>`;
}
const pie = (n, all, color) => `<i class="pie" style="--c:${color};--p:${all ? n / all * 100 : 0}%"></i>`;
function renderStats() {
  const kinds = `<div class="kinds">${[['time', '计时'], ['habit', '打卡']].map(([v, t]) => `<button type="button" data-view="${v}" aria-pressed="${v === state.view}">${t}</button>`).join('')}</div>`;
  if (state.view === 'habit') {   // 一天看不出习惯，所以没有“日”
    const kind = state.period === 'day' ? 'week' : state.period, at = periodOf(kind, state.at);
    $('#page-stats').innerHTML = `${kinds}${seg('period', PERIODS.slice(1), kind)}
      <div class="bar-head"><h2>${periodName(kind, at)}</h2>
        <div class="arrows"><button type="button" data-step="-1" aria-label="往前">←</button><button type="button" data-step="1" aria-label="往后" ${at[1] > new Date() ? 'disabled' : ''}>→</button></div></div>
      ${habitStats(kind, at, pageWidth($('#page-stats')))}`;
    return;
  }
  const k = state.period, cur = periodOf(k, state.at), now = sumCats(cur), old = sumCats(beforeOf(k, cur)), held = new Map();
  skipsOf(cur[0].getTime(), cur[1].getTime()).forEach(s => { const id = catOf(s).id; held.set(id, (held.get(id) || 0) + 1); });
  const stamp = id => held.has(id) ? `<span class="stamp">住心 ${held.get(id)} 次</span>` : '';
  const byTime = (m, m2) => (x, y) => (m.get(y.id) || 0) - (m.get(x.id) || 0) || (m2.get(y.id) || 0) - (m2.get(x.id) || 0);
  const rows = [...tops(true), LOST].filter(c => now.top.get(c.id) || old.top.get(c.id) || [...held.keys()].some(id => topOf(catById(id)) === c)).sort(byTime(now.top, old.top));
  const items = rows.filter(c => now.top.get(c.id)).map(c => ({ c, ms: now.top.get(c.id) }));
  if (!items.some(x => x.c.id === state.focus)) state.focus = null;
  const f = items.find(x => x.c.id === state.focus);
  const from = (a, b) => `<span class="soft">${span(a)} → ${span(b)}</span>${change(a, b)}`;
  $('#page-stats').innerHTML = `
    ${kinds}${seg('period', PERIODS, k)}
    <div class="bar-head"><h2>${periodName(k, cur)}</h2>
      <div class="arrows"><button type="button" data-step="-1" aria-label="往前">←</button><button type="button" data-step="1" aria-label="往后" ${cur[1] > new Date() ? 'disabled' : ''}>→</button></div></div>
    <div class="ring">${items.length ? donut(items, now.all) : '<svg viewBox="-102 -102 204 204" class="donut" aria-hidden="true"><circle r="80" fill="none" stroke="var(--track)" stroke-width="40"/></svg>'}
      <p>${f ? `<small>${catName(f.c)}</small>` : ''}${span(f ? f.ms : now.all)}</p></div>
    <div class="rows">${rows.map(c => {
      const n = now.top.get(c.id) || 0, color = colorOf(c), sub = c.id ? kids(c.id, true).filter(x => now.own.get(x.id) || old.own.get(x.id) || held.has(x.id)).sort(byTime(now.own, old.own)) : [];
      return `<section class="row"><button type="button" class="big" data-focus="${esc(c.id)}"><span>${catName(c)}${stamp(c.id)}</span><span class="soft">${pct(n, now.all)}</span></button>
        <p class="cmp">${from(old.top.get(c.id) || 0, n)}</p>
        <div class="track"><i style="width:${now.all ? n / now.all * 100 : 0}%;background:${color}"></i></div>
        ${sub.map(x => { const m = now.own.get(x.id) || 0; return `<div class="small"><p>${catName(x)} ${pie(m, n, color)}<span class="soft">${pct(m, n)}</span>${stamp(x.id)}</p><p class="cmp">${from(old.own.get(x.id) || 0, m)}</p></div>`; }).join('')}</section>`;
    }).join('')}</div>`;
}

/* ---------- 开始 / 停止 / 住心 ---------- */
const make = (cat, task, start, end) => { const t = new Date().toISOString(); return { id: uid(), kind: cat === 'phone' ? 'scroll' : 'timer', cat, task, start, end, createdAt: t, updatedAt: t }; };
async function doTimer(what) {
  if (what === 'start') readySound();
  const t = new Date().toISOString();
  if (what === 'stop') {
    let done;
    const ok = await act(async () => {
      await reload();   // 可能已经在快捷指令里停过了，不要盖掉那边的时间
      const run = running();
      if (run) { done = { ...run, end: t, updatedAt: t }; await Store.put('sessions', done); }
    });
    if (ok && done) toast(`${catOf(done).name} ${span(endOf(done) - startOf(done))}`);
    return;
  }
  if (what === 'skip') {
    const cat = running() ? 'phone' : state.pick.cat;   // 记在选中的小类上；正在计时的时候没有选中的，记在玩手机
    const s = { ...make(cat, '', t, t), kind: 'skip' };
    if (await act(() => Store.put('sessions', s))) toast(`${catById(cat).name} 住心 +1，今天第 ${heldToday()} 次`);
    return;
  }
  const p = state.pick, task = $('#task').value.trim();
  if (p.mode === 'down' && !(p.mins >= 1 && p.mins <= 720)) return toast('倒计时请填 1 到 720 分钟');
  const s = make(p.cat, task, t, null);
  s.mode = p.mode;
  if (p.mode === 'down') s.target = p.mins;
  const ok = await act(async () => {
    await closeExpired();
    try { await Store.put('sessions', s); }
    catch (e) { if (e.code !== '23505') throw e; }   // 别的设备刚点了开始：直接显示那一个
  });
  if (ok) { p.mode = 'up'; writePref('pick', p); }   // 倒计时用完一次就回到正计时
}

/* ---------- 修改 / 补记 / 删除 ---------- */
function catOptions(cur, skip) {   // skip：不列出来的那一个
  const opt = (c, pre) => c.id === skip || (isOff(c) && c.id !== cur) ? '' : `<option value="${esc(c.id)}" ${c.id === cur ? 'selected' : ''}>${pre}${catName(c)}</option>`;
  return (catById(cur) === LOST ? '<option value="">无</option>' : '') + tops(true).map(t => opt(t, '') + kids(t.id, true).map(c => opt(c, '\u3000')).join('')).join('');
}
function openEdit(id) {
  const old = state.sessions.find(s => s.id === id), live = !!old && !old.end;
  if (id && !old) return;
  const from = old ? new Date(old.start) : new Date(state.day.getTime() + (Date.now() - state.today.getTime()) - 1800000), cat = old ? catOf(old).id : state.pick.cat;
  const to = old ? (old.end ? new Date(old.end) : null) : new Date(from.getTime() + 1800000);
  const skip = !!old && old.kind === 'skip', box = $('#edit');
  box.innerHTML = `<h2>${skip ? '住心' : old ? '修改' : '补记'}</h2><form class="form" novalidate>
    <label>类别<select name="cat">${catOptions(cat)}</select></label>
    <label>备注<input name="task" maxlength="200" autocomplete="off" value="${esc(old ? old.task : '')}"></label>
    <label>${skip ? '时间' : '开始'}<input name="from" type="datetime-local" value="${localInput(from)}"></label>
    ${skip ? '' : `<label>结束<input name="to" type="datetime-local" value="${to ? localInput(to) : ''}"></label>`}
    <p class="err" role="alert"></p>
    <div class="btns"><button type="submit" class="btn main">保存</button>${old ? '<button type="button" class="btn danger" data-del>删除</button>' : ''}</div></form>${closeX()}`;
  const f = box.querySelector('form'), err = t => { f.querySelector('.err').textContent = t; };
  // 没动过的时间保留原来的秒数
  const read = (name, d) => { const v = f.elements[name].value; return !v ? null : d && v === localInput(d) ? d : new Date(v); };
  f.onsubmit = async ev => {
    ev.preventDefault();
    const a = read('from', from), b = skip ? a : read('to', to);
    if (!a) return err('请填开始时间。');
    if (!b && !live) return err('请填结束时间。');
    if (a > new Date() || (b && b > new Date())) return err('时间不能在以后。');
    if (b && !skip && b <= a) return err('结束要比开始晚。');
    const id2 = f.elements.cat.value;
    const obj = { ...(old || make(id2)), kind: skip ? 'skip' : id2 === 'phone' ? 'scroll' : 'timer', cat: id2, task: f.elements.task.value.trim(), start: a.toISOString(), end: b ? b.toISOString() : null, updatedAt: new Date().toISOString() };
    if (await act(() => Store.put('sessions', obj))) box.close(); else err('保存失败，内容还在，请重试。');
  };
  const del = f.querySelector('[data-del]');
  if (del) del.onclick = async () => {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = '确认删除'; return; }
    if (await act(() => Store.del('sessions', id))) { box.close(); toast('已删除'); }
  };
  box.showModal();
}

/* ---------- 编辑类别 ---------- */
const saveCats = list => act(() => Store.put('meta', { id: 'cats', list, updatedAt: new Date().toISOString() }));
const FOLDER = '<svg class="folder" viewBox="0 0 18 14" aria-hidden="true"><path d="M1 12.2V2.3Q1 1 2.3 1H6.4L8.3 3.2H15.7Q17 3.2 17 4.5V12.2Q17 13 15.7 13H2.3Q1 13 1 12.2Z"/></svg>';
// 平时的列表，最下面是“归档”；inBox = 打开“归档”。归档的大类连着它的小类，单独归档的小类自己一行
function openCats(inBox) {
  const box = $('#cats'), old = state.cats.filter(c => c.off && !(c.parent && topOf(c).off));
  const row = (c, dot) => `<div class="cat-line"><button type="button" class="cat-row" data-editcat="${esc(c.id)}">${dot ? `<i class="dot" style="background:${colorOf(c)}"></i>` : ''}<span>${catName(c)}</span></button>${inBox ? '' : `<button type="button" class="grip" aria-label="拖动排序：${esc(c.name)}"></button>`}</div>`;
  const item = (t, sub) => `<div class="cat-item" data-id="${esc(t.id)}">${row(t, true)}<div class="cat-kids">${sub.map(c => `<div class="cat-item kid" data-id="${esc(c.id)}">${row(c)}</div>`).join('')}</div></div>`;
  box.innerHTML = inBox ? `<div class="cat-head"><button type="button" class="back" data-cats aria-label="返回">←</button><h2>归档</h2></div>
    <div class="cat-list">${old.map(t => item(t, kids(t.id, true))).join('')}</div>${closeX()}`
    : `<h2>类别</h2><div class="cat-list" id="cat-list">${tops().map(t => item(t, kids(t.id))).join('')}</div>
    <div class="cat-line"><button type="button" class="cat-row" data-cats="off">${FOLDER}<span>归档</span><span class="soft">${old.length || ''}</span></button></div>
    <div class="btns gap"><button type="button" class="btn add" data-editcat="" aria-label="新类别">+</button></div>${closeX()}`;
  if (!box.open) box.showModal();
}
const saveOrder = list => list.id === 'habit-list' ? saveHabitOrder() : saveCatOrder();
// 拖完以后，按页面上的样子存顺序和所属大类。归档的不在这个列表里，原样接在后面
async function saveCatOrder() {
  const list = [], add = (el, parent) => { const c = catById(el.dataset.id); list.push(c.parent === parent ? c : { ...c, parent }); };
  const offKids = id => kids(id, true).filter(c => c.off), rest = tops(true).filter(t => t.off).flatMap(t => [t, ...kids(t.id, true)]);
  document.querySelectorAll('#cat-list > .cat-item').forEach(t => { add(t); t.querySelectorAll('.cat-item').forEach(k => add(k, t.dataset.id)); list.push(...offKids(t.dataset.id)); });
  list.push(...rest);
  const was = [...tops().flatMap(t => [t, ...kids(t.id), ...offKids(t.id)]), ...rest];
  if (list.length === state.cats.length && JSON.stringify(list) !== JSON.stringify(was)) { if (!await saveCats(list)) openCats(); }
}
/* 按住把手上下拖。拖的那一条自己不动位置（只是浮起来跟着手指），动的是占位的空格 gap；松手才放进去，
   因为 iPhone 上正在按着的元素一旦被挪动，后面的触摸就收不到了。大类连着小类一起走，小类可以拖到别的大类里。 */
let dragCat = null;
document.addEventListener('pointerdown', ev => {
  const grip = ev.target.closest('.grip');
  if (!grip || dragCat || state.busy || ev.button) return;
  ev.preventDefault();
  const el = grip.closest('.cat-item'), r = el.getBoundingClientRect(), gap = document.createElement('div');
  gap.className = 'cat-gap'; gap.style.height = r.height + 'px';
  el.before(gap);
  Object.assign(el.style, { width: r.width + 'px', left: r.left + 'px', top: r.top + 'px' });
  el.classList.add('dragging');
  dragCat = { el, gap, id: ev.pointerId, dy: ev.clientY - r.top, y: ev.clientY, half: grip.closest('.cat-line').offsetHeight / 2 };
  const roll = () => {   // 拖到窗口边上时自动滚动
    if (!dragCat) return;
    const box = dragCat.el.closest('dialog'), b = box.getBoundingClientRect(), v = dragCat.y < b.top + 50 ? -7 : dragCat.y > b.bottom - 50 ? 7 : 0, was = box.scrollTop;
    if (v) { box.scrollTop += v; if (box.scrollTop !== was) placeCat(); }
    requestAnimationFrame(roll);
  };
  requestAnimationFrame(roll);
});
function placeCat() {
  const { el, gap, y, dy, half } = dragCat, at = y - dy + half, kid = el.classList.contains('kid');
  el.style.top = y - dy + 'px';
  const root = el.closest('.cat-list');
  let zone = root;
  if (kid) {
    const all = [...zone.children];
    zone = (all.filter(t => t.getBoundingClientRect().top <= at).pop() || all[0]).querySelector('.cat-kids');
  }
  const sibs = [...zone.children].filter(x => x !== el && x !== gap);
  const next = sibs.find(x => { const b = x.getBoundingClientRect(); return at < b.top + b.height / 2; }) || null;
  let after = gap.nextElementSibling;
  if (after === el) after = el.nextElementSibling;
  if (gap.parentNode === zone && after === next) return;   // 位置没变
  const others = [...root.querySelectorAll('.cat-item')].filter(x => x !== el && !el.contains(x)), was = others.map(x => x.offsetTop);
  zone.insertBefore(gap, next);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  others.forEach((x, i) => {   // 让位的那几条滑过去
    const d = was[i] - x.offsetTop;
    if (!d || (x.classList.contains('kid') && others.includes(x.parentNode.parentNode) && was[others.indexOf(x.parentNode.parentNode)] - x.parentNode.parentNode.offsetTop === d)) return;
    x.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
  });
}
document.addEventListener('pointermove', ev => { if (dragCat && ev.pointerId === dragCat.id) { dragCat.y = ev.clientY; placeCat(); } });
const dropCat = ev => {
  if (!dragCat || ev.pointerId !== dragCat.id) return;
  const { el, gap } = dragCat, root = el.closest('.cat-list');
  dragCat = null;
  if (ev.type === 'pointerup') gap.replaceWith(el); else gap.remove();
  el.classList.remove('dragging'); el.removeAttribute('style');
  if (ev.type === 'pointerup') saveOrder(root);
};
document.addEventListener('pointerup', dropCat);
document.addEventListener('pointercancel', dropCat);
document.addEventListener('keydown', ev => {   // 键盘：选中把手后按上下键
  const grip = ev.target.closest && ev.target.closest('.grip'), up = ev.key === 'ArrowUp';
  if (!grip || (!up && ev.key !== 'ArrowDown')) return;
  ev.preventDefault();
  const el = grip.closest('.cat-item'), to = up ? el.previousElementSibling : el.nextElementSibling;
  if (!to || state.busy) return;
  if (up) to.before(el); else to.after(el);
  grip.focus(); saveOrder(el.closest('.cat-list'));
});
function openCat(id) {
  const old = id ? catById(id) : null, inBox = !!old && isOff(old), box = $('#cats'), c = old || { name: '', emoji: '', color: COLORS[tops(true).length % COLORS.length] };
  const hasKids = !!old && kids(id, true).length > 0;
  let color = c.color || colorOf(c);
  const canOff = old && !(id === 'phone' || kids(id, true).some(x => x.id === 'phone') || (c.parent && topOf(c).off));
  const moveBtn = old ? '<button type="button" class="btn" data-move>迁移数据</button>' : '';
  box.innerHTML = `<h2>${old ? '类别' : '新类别'}</h2><form class="form" novalidate>
    <div class="pair"><label>图标<input name="emoji" maxlength="8" autocomplete="off" value="${esc(c.emoji)}"></label><label>名字<input name="name" maxlength="20" autocomplete="off" value="${esc(c.name)}"></label></div>
    ${hasKids ? '' : `<label>大类<select name="parent"><option value="">无</option>${tops(true).filter(t => t !== old && (!t.off || t.id === c.parent)).map(t => `<option value="${esc(t.id)}" ${c.parent === t.id ? 'selected' : ''}>${catName(t)}</option>`).join('')}</select></label>`}
    <div class="swatches" role="group" aria-label="颜色">${COLORS.map((x, i) => `<button type="button" data-color="${x}" aria-label="颜色 ${i + 1}" aria-pressed="${x === color}" style="background:${x}"></button>`).join('')}</div>
    <p class="err" role="alert"></p>
    ${canOff ? `<div class="btns">${moveBtn}<button type="button" class="btn" data-off>${old.off ? '恢复' : '归档'}</button></div>` : ''}
    <div class="btns"><button type="submit" class="btn main">保存</button>${canOff ? '' : moveBtn}${old && id !== 'phone' ? '<button type="button" class="btn danger" data-del>删除</button>' : ''}</div></form>${closeX(`data-cats="${inBox ? 'off' : ''}"`, '取消')}`;
  const f = box.querySelector('form'), sw = f.querySelector('.swatches'), sync = () => { sw.hidden = !!(f.elements.parent && f.elements.parent.value); };
  sync();
  f.onchange = sync;
  sw.onclick = ev => { const b = ev.target.closest('button'); if (!b) return; color = b.dataset.color; sw.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); };
  const save = async list => { if (await saveCats(list)) openCats(inBox && state.cats.some(x => x.off)); else f.querySelector('.err').textContent = '保存失败，内容还在，请重试。'; };
  f.onsubmit = ev => {
    ev.preventDefault();
    const name = f.elements.name.value.trim(), parent = f.elements.parent ? f.elements.parent.value : '';
    if (!name) { f.querySelector('.err').textContent = '请填名字。'; return; }
    const obj = { ...(old || { id: uid() }), name, emoji: f.elements.emoji.value.trim(), color, parent: parent || undefined };
    save(old ? state.cats.map(x => x.id === id ? obj : x) : [...state.cats, obj]);
  };
  const off = f.querySelector('[data-off]'), move = f.querySelector('[data-move]'), del = f.querySelector('[data-del]');
  if (off) off.onclick = () => save(state.cats.map(x => x.id === id ? { ...x, off: !old.off } : x));
  if (move) move.onclick = () => openMove(id);
  if (del) del.onclick = () => openDelCat(id);
}
// 迁移数据：把直接记在这个类别上的计时和住心改到另一个类别。它的小类不动
const moveTo = (list, to) => { const t = new Date().toISOString(); return list.map(s => ({ ...s, cat: to, kind: s.kind === 'skip' ? 'skip' : to === 'phone' ? 'scroll' : 'timer', updatedAt: t })); };
const moveOptions = id => `<option value="">请选择</option>${catOptions('none', id).replace('<option value="">无</option>', '')}`;
const ownSessions = id => state.sessions.filter(s => catOf(s).id === id);
function openMove(id) {
  const box = $('#cats'), n = ownSessions(id).length;
  box.innerHTML = `<h2>迁移数据</h2><form class="form" novalidate>
    <p>${catName(catById(id))}<span class="soft move-n">${n} 条</span></p>
    <label>迁移到<select name="to">${moveOptions(id)}</select></label>
    <p class="err" role="alert"></p>
    <div class="btns"><button type="submit" class="btn main">迁移</button></div></form>${closeX(`data-editcat="${esc(id)}"`, '取消')}`;
  const f = box.querySelector('form'), go = f.querySelector('[type=submit]'), err = t => { f.querySelector('.err').textContent = t; };
  let sure = false;
  f.onchange = () => { sure = false; go.textContent = '迁移'; err(''); };
  f.onsubmit = async ev => {
    ev.preventDefault();
    const to = f.elements.to.value;
    if (state.busy) return;
    if (!n) return err('没有可以迁移的数据。');
    if (!to) return err('请选类别。');
    if (!sure) { sure = true; go.textContent = '确认迁移'; return; }
    let count = 0;
    const ok = await act(async () => {
      await reload();   // 先读最新的，不要盖掉别的设备刚改的
      const list = moveTo(ownSessions(id), to);
      await Store.putAll('sessions', list);
      count = list.length;
    });
    if (!ok) return err('迁移失败，请重试。');
    box.close(); toast(`已迁移 ${count} 条到${catById(to).name}`);
  };
}

// 删除类别。有记录时先选：迁移到别的类别（用它的目标也跟过去），或者一起删掉。它的小类变成大类，颜色不变
function openDelCat(id) {
  const box = $('#cats'), old = catById(id), inBox = isOff(old), n = ownSessions(id).length;
  box.innerHTML = `<h2>删除类别</h2><form class="form" novalidate>
    <p>${catName(old)}<span class="soft move-n">${n} 条</span></p>
    ${n ? `<label>数据<select name="to">${moveOptions(id).replace('</option>', '</option><option value="del">一起删除</option><optgroup label="迁移到">')}</optgroup></select></label>` : ''}
    <p class="err" role="alert"></p>
    <div class="btns"><button type="submit" class="btn danger">删除</button></div></form>${closeX(`data-editcat="${esc(id)}"`, '取消')}`;
  const f = box.querySelector('form'), go = f.querySelector('[type=submit]'), err = t => { f.querySelector('.err').textContent = t; };
  let sure = false;
  f.onchange = () => { sure = false; go.textContent = '删除'; err(''); };
  f.onsubmit = async ev => {
    ev.preventDefault();
    if (state.busy) return;
    const to = n ? f.elements.to.value : '';
    if (n && !to) return err('请选数据怎么处理。');
    if (!sure) { sure = true; go.textContent = '确认删除'; return; }
    let more = false;
    const ok = await act(async () => {   // 类别最后才删：中间断了，再点一次就能接着做完
      await reload();
      const list = ownSessions(id);
      if (list.length && !to) { more = true; return; }   // 别的设备刚记了新的，要重新选
      if (to === 'del') await Store.delAll('sessions', list.map(s => s.id));
      else if (to) {
        await Store.putAll('sessions', moveTo(list, to));
        const t = new Date().toISOString();
        await Store.putAll('goals', state.goals.filter(g => g.cat === id).map(g => ({ ...g, cat: to, updatedAt: t })));
      }
      const c = catById(id), cats = state.cats.filter(x => x.id !== id).map(x => x.parent === id ? { ...x, parent: undefined, color: colorOf(c), off: x.off || c.off } : x);
      await Store.put('meta', { id: 'cats', list: cats, updatedAt: new Date().toISOString() });
    });
    if (!ok) return err('删除失败，请重试。');
    if (more) return openDelCat(id);
    openCats(inBox && state.cats.some(x => x.off));
  };
}

/* ---------- 快捷指令的设置说明 ---------- */
function openSetup(token) {
  const cfg = window.JOURNAL_CONFIG || {}, box = $('#setup');
  const copy = (name, text) => `<div class="copy"><div><small>${name}</small><code>${esc(text)}</code></div><button type="button" data-copy="${esc(text)}">复制</button></div>`;
  box.innerHTML = `<h2>在 iPhone 桌面上放一个按钮</h2>
    <p>用苹果自带的“快捷指令”，设置一次就好。建议在 iPhone 上打开这一页，边复制边做。</p>
    ${copy('网址', cfg.supabaseUrl + '/rest/v1/rpc/plan_timer')}
    ${copy('头部 apikey 的值', cfg.supabaseKey)}
    ${token ? copy('口令 p_token 的值（只显示这一次）', token) : '<div class="copy"><div><small>口令 p_token 的值</small>还没有，或者忘了，就生成一个。以前的口令会失效。</div><button type="button" class="btn" data-token>生成口令</button></div>'}
    <ol class="steps">
      <li>新建快捷指令，名字叫“玩手机”。加操作<b>获取 URL 内容</b>，填上面的网址，展开后：
        <ul><li>方法选 <b>POST</b></li><li>头部加一行：<code>apikey</code>，值是上面那串</li><li>请求体选 <b>JSON</b>，加两个“文本”：<code>p_token</code> = 口令，<code>p_action</code> = <code>status</code></li></ul></li>
      <li>加<b>获取词典值</b>：键填 <code>state</code>。</li>
      <li>加<b>如果</b>：条件是“词典值”<b>是</b> <code>running</code>。</li>
      <li>在“如果”里面：把第 1 步的操作复制一份拖进来，<code>p_action</code> 改成 <code>stop</code>。</li>
      <li>在“否则”里面：
        <ul><li>加<b>要求输入</b>，文字：你现在本来要做什么？</li><li>加<b>从菜单中选取</b>，两项：住心 / 开始</li>
        <li>两项下面各放一份第 1 步的操作，再多加一个“文本” <code>p_task</code> = “要求输入”的结果。<code>p_action</code> 分别是 <code>skip</code> 和 <code>start</code></li></ul></li>
      <li>在“结束如果”后面：加<b>获取词典值</b>，从“如果结果”里取 <code>message</code>；再加<b>显示通知</b>，内容是这个词典值。</li>
      <li>回到桌面，长按空白处，添加“快捷指令”小组件，选“玩手机”。</li>
    </ol>
    <p class="soft">口令只能用来开始、停止计时，读不到日记。手机丢了，就在这里重新生成一个，旧的马上失效。</p>
    <div class="btns" style="margin-top:16px"><button type="button" class="btn" data-close>关闭</button></div>`;
  if (!box.open) box.showModal();
}

/* ---------- 点击 ---------- */
document.addEventListener('click', async ev => {
  const b = ev.target.closest('button, [data-focus]');
  if (!b) return;
  const d = b.dataset;
  if (habitClick(d)) return;
  if (d.do) doTimer(d.do);
  else if (d.edit) openEdit(d.edit);
  else if ('add' in d) openEdit(null);
  else if (d.page) { if (d.page === state.page) { state.wish = false; state.habit = null; } state.page = d.page; render(); scrollTo(0, 0); if (d.page === 'habits') showToday(); }
  else if (d.cat) { const p = state.pick, c = catById(d.cat); p.cat = c.id; savePick(); }
  else if (d.mode) { state.pick.mode = d.mode; savePick(); }
  else if (d.mins) { state.pick.mins = +d.mins; savePick(); }
  else if (d.day) { state.day = addDays(state.day, +d.day); renderDay(); }
  else if (d.period) { state.period = d.period; state.focus = null; renderStats(); }
  else if (d.step) { const a = periodOf(state.period, state.at, +d.step)[0]; state.at = a > state.today ? state.today : a; state.focus = null; renderStats(); }
  else if ('focus' in d) { state.focus = state.focus === d.focus ? null : d.focus; renderStats(); }
  else if ('cats' in d) openCats(d.cats === 'off');
  else if ('editcat' in d) openCat(d.editcat);
  else if (b.closest('#page-goals')) goalClick(d);
  else if (b.id === 'open-setup') openSetup();
  else if ('close' in d) b.closest('dialog').close();
  else if ('token' in d) { b.disabled = true; try { openSetup(await Store.newToken()); } catch (e) { b.disabled = false; toast(errText(e)); } }
  else if (d.copy) { try { await navigator.clipboard.writeText(d.copy); toast('已复制'); } catch (e) { toast('复制失败，请长按文字复制'); } }
});
const savePick = () => { writePref('pick', state.pick); renderNow(); };
document.addEventListener('input', ev => { if (ev.target.id === 'mins') { state.pick.mins = Math.round(+ev.target.value); writePref('pick', state.pick); $('#now').dataset.key = JSON.stringify([state.pick, state.cats]); document.querySelectorAll('[data-mins]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.mins === state.pick.mins)); } });
document.addEventListener('keydown', ev => { if ((ev.target.id === 'task' || ev.target.id === 'mins') && ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); ev.target.blur(); } });   // 回车只收起键盘

// 荧光笔的位置是按宽度和字体算的，这两样变了要重画
const redraw = () => { if (!$('#book').hidden && (state.page === 'habits' || state.wish || state.page === 'stats')) render(); };
let lastWidth = innerWidth;
addEventListener('resize', () => { if (innerWidth !== lastWidth) { lastWidth = innerWidth; redraw(); } });
if (document.fonts) document.fonts.addEventListener('loadingdone', redraw);

/* ---------- 启动 ---------- */
function notice(text) { $('#notice').hidden = !text; $('#notice').firstElementChild.textContent = text || ''; }
async function enter() {
  $('#login').hidden = true; notice('正在打开……');
  try { await reload(); } catch (e) { notice(errText(e).replace('，保存失败', '，请刷新页面')); return; }
  notice(''); $('#book').hidden = false; $('#version').textContent = 'v' + APP_VERSION;
  render();
}
$('#login-form').addEventListener('submit', async ev => {
  ev.preventDefault();
  $('#login-btn').disabled = true; $('#login-err').textContent = '';
  try { await Store.login($('#email').value.trim(), $('#password').value); $('#password').value = ''; enter(); }
  catch (e) { $('#login-err').textContent = /invalid|missing/i.test(e.message) ? '邮箱或密码不对。' : '登录失败：' + e.message; }
  $('#login-btn').disabled = false;
});
// 刚在快捷指令里点过，回到网页时要看到最新的
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || $('#book').hidden || state.busy) return;
  try { await reload(); render(); } catch (e) { /* 网络不通就先显示旧的 */ }
});
setInterval(tick, 1000);
setInterval(() => { if (!$('#book').hidden && !document.hidden) render(); }, 60000);
(async () => {
  if (!Store.ready) return notice('没能加载 Supabase。请检查网络后刷新页面。');
  try { if (await Store.session()) return enter(); } catch (e) { return notice('没能连上，请检查网络后刷新页面。'); }
  notice(''); $('#login').hidden = false;
})();
