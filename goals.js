/* ============================================================
   一本手账 · 目标、MY 100（在 app.js 之前加载，共用它里面的 state / Store / act 等，只在用到时才去取；荧光笔 pen() 在 habits.js）
   ------------------------------------------------------------
   goals 一条目标：{ id, title, level: 'year' | 'month' | 'week' | 'day', at 那一段的第一天 'YYYY-MM-DD',
              type: 'check' 打勾 | 'count' 数量 | 'time' 计时时长 | 'sub' 小目标完成几个 | 'held' 住心次数（选了类别就只算那一类） | 'habit' 打卡次数,
              target, unit, value（手动记的数量，不含小目标加上来的）, max: true = 时长不超过, cat 类别 id, habit 习惯 id,
              every: 'week' | 'month' | null = 打卡按周 / 月算，那一周 / 月做够了才加 1，最多加 1,
              parent 大目标 id, add 完成后给大目标加几, done 手动打勾的时间 | null, createdAt, updatedAt }
              进度都是现算的（progress()），不存
   wishes MY 100 里的一件：{ id, year, title, done 'YYYY-MM-DD' | null, goal 变成的目标 id, createdAt, updatedAt }
              变成目标以后，完成没有以目标为准
   ============================================================ */

/* ---------- 目标 ---------- */
const LOWER = { year: 'month', month: 'week', week: 'day' };
const RANK = { year: 3, month: 2, week: 1, day: 0 };
const TYPES = [['check', '完成'], ['count', '数量'], ['time', '时长'], ['sub', '小目标'], ['held', '住心'], ['habit', '打卡']];
const goalById = id => state.goals.find(g => g.id === id);
const goalSpan = g => periodOf(g.level, keyDate(g.at));
const subGoals = g => state.goals.filter(x => x.parent === g.id).sort((a, b) => RANK[b.level] - RANK[a.level] || a.at.localeCompare(b.at) || a.createdAt.localeCompare(b.createdAt));
const goalColor = g => g.type === 'habit' && habitById(g.habit) ? habitById(g.habit).color : g.cat ? colorOf(catById(g.cat)) : LOST.color;
const EVERY = { week: '周', month: '个月' };
// 这一段里的每一周 / 每一月。跨年、跨月的那一周只算一次：看星期四在哪边，也就是哪边占的天数多
function everyIn(every, [a, b]) {
  const out = [];
  for (let p = periodOf(every, a); p[0] < b; p = periodOf(every, p[0], 1)) { const mid = every === 'week' ? addDays(p[0], 3) : p[0]; if (mid >= a && mid < b) out.push(p); }
  return out;
}
// 做够：和习惯自己的频率一样时，看习惯要求几次；不一样时，至少 1 次
const keptIn = (h, every, sp) => everyIn(every, sp).filter(p => checksIn(h, p) >= (h.per === every ? h.times : 1)).length;
const num = n => String(Math.round(n * 10) / 10);
const sameUnit = (g, up) => g.type === 'count' && (g.unit || '') === (up.unit || '');
// 小目标给上级（数量）加多少：单位一样就把数量直接加上去，不一样就等它完成时加 add（默认 1）
const giveUp = (g, up) => sameUnit(g, up) ? progress(g).now : isDone(g) ? (g.add ?? 1) : 0;
function progress(g) {
  const [a, b] = goalSpan(g), sub = subGoals(g);
  if (g.type === 'count') return { now: (g.value || 0) + sub.reduce((n, x) => n + giveUp(x, g), 0), all: g.target, unit: g.unit || '' };
  if (g.type === 'time') {   // 选大类时，它下面的小类也算
    const ms = parts(a.getTime(), b.getTime()).filter(p => { const c = catOf(p.s); return c.id === g.cat || c.parent === g.cat; }).reduce((n, p) => n + p.to - p.from, 0);
    return { now: ms / 3600000, all: g.target, unit: '小时' };
  }
  if (g.type === 'held') return { now: skipsIn(a.getTime(), b.getTime(), g.cat), all: g.target, unit: '次' };
  if (g.type === 'habit') { const h = habitById(g.habit); return { now: !h ? 0 : g.every ? keptIn(h, g.every, [a, b]) : checksIn(h, [a, b]), all: g.target, unit: EVERY[g.every] || '次' }; }
  if (g.type === 'sub') return { now: sub.filter(isDone).length, all: sub.length, unit: '个' };
  return { now: g.done ? 1 : 0, all: 1, unit: '' };
}
function reached(g) {   // 不看手动打勾，进度自己到了没有
  if (g.type === 'check') return false;
  const p = progress(g);
  if (g.max) return goalSpan(g)[1] <= new Date() && p.now <= p.all;   // “不超过”要等这一段过完才算数
  return p.all > 0 && p.now >= p.all - 1e-9;
}
const isDone = g => !!g.done || reached(g);
const NOW_NAME = { year: '今年', month: '本月', week: '本周', day: '今天' };
function shortSpan(g) {
  const [a, b] = goalSpan(g), f = d => `${d.getMonth() + 1}/${d.getDate()}`;
  return g.level === 'year' ? `${a.getFullYear()}年` : g.level === 'month' ? `${a.getMonth() + 1}月` : g.level === 'week' ? `${f(a)}–${f(addDays(b, -1))}` : f(a);
}
function goalHTML(g, nested) {
  const p = progress(g), done = isDone(g), sub = subGoals(g), up = goalById(g.parent), open = state.open.has(g.id), over = g.max && p.now > p.all;
  const rate = p.all ? p.now / p.all * 100 : 0, late = goalSpan(g)[1] <= new Date() && !done && !g.max;
  const upP = up && progress(up);
  const facts = g.type === 'check' ? '' : `<span class="nums">${rate.toFixed(1)}%<b>${num(p.now)} / ${num(p.all)} ${esc(p.unit)}</b></span>`;
  return `<li class="goal${done ? ' done' : ''}" style="--c:${over ? 'var(--danger)' : goalColor(g)}">
    <div class="g-row"><button type="button" class="tick" data-check="${esc(g.id)}" aria-pressed="${done}" aria-label="${done ? '已完成' : '完成'}：${esc(g.title)}" ${!g.done && reached(g) ? 'disabled' : ''}></button>
      <button type="button" class="g-bar${g.type === 'check' ? ' flat' : ''}" data-goal="${esc(g.id)}">${g.type === 'check' ? '' : `<i style="width:${Math.min(100, rate)}%"></i>`}<span>${g.max ? '≤ ' : ''}${esc(g.title)}</span></button>
      ${g.type === 'count' && !done ? `<button type="button" class="g-plus" data-plus="${esc(g.id)}" aria-label="加数量：${esc(g.title)}">+</button>` : ''}</div>
    <div class="g-meta">${facts}${nested ? `<span>${shortSpan(g)}</span>` : ''}
      ${up && up.type === 'count' && !sameUnit(g, up) ? `<span>完成 +${num(g.add ?? 1)} ${esc(up.unit)}</span>` : ''}
      ${up && !nested ? `<button type="button" data-goup="${esc(up.id)}">↑ ${esc(up.title)}${up.type === 'check' ? '' : `（${num(upP.now)}/${num(upP.all)}）`}</button>` : ''}
      ${LOWER[g.level] ? sub.length ? `<button type="button" data-fold="${esc(g.id)}" aria-expanded="${open}">小目标 ${sub.filter(isDone).length}/${sub.length} ${open ? '▴' : '▾'}</button>` : '' : ''}
      ${LOWER[g.level] && !done ? `<button type="button" data-split="${esc(g.id)}">拆分</button>` : ''}
      ${g.type === 'time' && !g.max && !done ? `<button type="button" data-gotime="${esc(g.id)}">计时</button>` : ''}
      ${late ? `<button type="button" data-tonow="${esc(g.id)}">移到${NOW_NAME[g.level]}</button>` : ''}</div>
    ${open && sub.length ? `<ul class="goals kids">${sub.map(x => goalHTML(x, true)).join('')}</ul>` : ''}</li>`;
}
function renderGoals() {
  if (state.wish) return renderWishes();
  const k = state.level, cur = periodOf(k, state.gat), key = dateKey(cur[0]);
  const list = state.goals.filter(g => g.level === k && g.at === key).sort((a, b) => isDone(a) - isDone(b) || a.createdAt.localeCompare(b.createdAt));
  const back = cur[0] <= state.today && state.today < cur[1] ? '' : `<button type="button" class="link" data-gnow>回到${NOW_NAME[k]}</button>`;
  $('#page-goals').innerHTML = `
    ${seg('level', PERIODS, k)}
    <div class="bar-head"><h2>${periodName(k, cur)}</h2>${back}
      <div class="arrows"><button type="button" data-gstep="-1" aria-label="往前">←</button><button type="button" data-gstep="1" aria-label="往后">→</button></div></div>
    ${list.length ? `<ul class="goals">${list.map(g => goalHTML(g)).join('')}</ul>` : ''}
    <div class="btns"><button type="button" class="btn add" data-newgoal aria-label="新目标">+</button></div>
    ${wishEntry()}`;
}
const putGoal = g => Store.put('goals', { ...g, updatedAt: new Date().toISOString() });
const newGoal = o => ({ id: uid(), title: '', type: 'check', level: state.level, at: dateKey(periodOf(state.level, state.gat)[0]), done: null, createdAt: new Date().toISOString(), ...o });
function splitGoal(id) {   // 拆小：往下一级，时间放在现在；现在不在大目标那一段里，就放在它的第一天
  const up = goalById(id), level = LOWER[up.level], [a, b] = goalSpan(up), day = state.today >= a && state.today < b ? state.today : a;
  openGoal(newGoal({ level, at: dateKey(periodOf(level, day)[0]), parent: up.id, cat: up.cat }), true);
}
function openGoal(g, isNew) {
  const box = $('#goal'), hasSub = subGoals(g).length > 0;
  box.innerHTML = `<h2>${isNew ? '新目标' : '目标'}</h2><form class="form" novalidate>
    <label>名字<input name="title" maxlength="80" autocomplete="off" value="${esc(g.title)}"></label>
    <div class="pair even"><label>级别<select name="level">${[['year', '年'], ['month', '月'], ['week', '周'], ['day', '日']].map(([v, t]) => `<option value="${v}" ${v === g.level ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label><span class="when"></span><input name="at" type="date" value="${g.at}"></label></div>
    <label>进度<select name="type">${TYPES.map(([v, t]) => `<option value="${v}" ${v === g.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <div class="pair even" data-for="habit"><label>习惯<select name="habit">${habitList(true).filter(h => !h.off || h.id === g.habit).map(h => `<option value="${esc(h.id)}" ${h.id === g.habit ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}</select></label>
      <label>频率<select name="every"></select></label></div>
    <div class="pair even" data-for="count time held habit"><label><span class="goal-n"></span><input name="target" type="number" inputmode="decimal" min="0" step="any" value="${g.target ?? ''}"></label>
      <label data-for="count">单位<input name="unit" maxlength="8" autocomplete="off" value="${esc(g.unit)}"></label></div>
    <label data-for="count">${hasSub ? '已完成（小目标除外）' : '已完成'}<input name="value" type="number" inputmode="decimal" min="0" step="any" value="${g.value || 0}"></label>
    <label class="tickbox" data-for="time"><input name="max" type="checkbox" ${g.max ? 'checked' : ''}>上限</label>
    <label data-for="check count time sub held">类别<select name="cat"><option value="">无</option>${catOptions(g.cat || 'none').replace('<option value="">无</option>', '')}</select></label>
    <label>上级目标<select name="parent"></select></label>
    <label data-for="add"><span class="add-n"></span><input name="add" type="number" inputmode="decimal" min="0" step="any" value="${g.add ?? 1}"></label>
    <p class="err" role="alert"></p>
    <div class="btns"><button type="submit" class="btn main">保存</button>${isNew ? '' : '<button type="button" class="btn danger" data-del>删除</button>'}</div></form>${closeX()}`;
  const f = box.querySelector('form'), el = f.elements, err = t => { f.querySelector('.err').textContent = t; };
  let parent = g.parent || '', every = g.every || '', filled = '';   // filled：自动填的目标数，她改过就不再动
  const sync = () => {
    const level = el.level.value, type = el.type.value, day = el.at.value ? keyDate(el.at.value) : state.today, [a, b] = periodOf(level, day);
    f.querySelector('.when').textContent = periodName(level, [a, b]);
    // 频率只能选比目标级别小的
    const can = [['', '不限'], ['week', '每周'], ['month', '每月']].filter(([v]) => !v || RANK[v] < RANK[level]);
    if (!can.some(([v]) => v === every)) every = '';
    el.every.innerHTML = can.map(([v, t]) => `<option value="${v}" ${v === every ? 'selected' : ''}>${t}</option>`).join('');
    if (el.target.value === filled) el.target.value = filled = type === 'habit' && every ? String(everyIn(every, [a, b]).length) : '';
    f.querySelector('.goal-n').textContent = type === 'time' ? '目标（小时）' : type === 'held' ? '目标（次）' : type === 'habit' ? `目标（${EVERY[every] || '次'}）` : '目标';
    // 大目标只能选更高一级、时间有重合的，所以不会绕成一圈
    const ups = state.goals.filter(x => x.id !== g.id && RANK[x.level] > RANK[level] && (x.id === parent || (goalSpan(x)[0] < b && goalSpan(x)[1] > a)));
    el.parent.innerHTML = '<option value="">无</option>' + ups.map(x => `<option value="${esc(x.id)}" ${x.id === parent ? 'selected' : ''}>${shortSpan(x)} ${esc(x.title)}</option>`).join('');
    const up = goalById(el.parent.value), add = up && up.type === 'count' && !sameUnit({ type, unit: el.unit.value.trim() }, up);
    if (add) f.querySelector('.add-n').textContent = `完成后上级增加${up.unit ? `（${up.unit}）` : ''}`;
    f.querySelectorAll('[data-for]').forEach(x => { const w = x.dataset.for.split(' '); x.hidden = !(w.includes(type) || (add && w.includes('add'))); });
  };
  f.onchange = ev => { if (ev.target === el.parent) parent = el.parent.value; if (ev.target === el.every) every = el.every.value; sync(); };
  f.oninput = ev => { if (ev.target === el.unit) sync(); };
  sync();
  f.onsubmit = async ev => {
    ev.preventDefault();
    const type = el.type.value, level = el.level.value, target = +el.target.value, title = el.title.value.trim();
    if (!title) return err('请填名字。');
    if (!el.at.value) return err('请选日期。');
    if (['count', 'time', 'held', 'habit'].includes(type) && !(target > 0)) return err('目标要大于 0。');
    if (type === 'time' && !el.cat.value) return err('请选类别。');
    if (type === 'habit' && !el.habit.value) return err('请先在打卡页新建习惯。');
    if (hasSub && subGoals(g).some(x => RANK[x.level] >= RANK[level])) return err('级别要高于它的小目标。');
    const obj = { ...g, title, type, level, at: dateKey(periodOf(level, keyDate(el.at.value))[0]), cat: el.cat.value || null, parent: el.parent.value || null,
      target: type === 'check' || type === 'sub' ? null : target, unit: type === 'count' ? el.unit.value.trim() : '', value: type === 'count' ? Math.max(0, +el.value.value || 0) : 0,
      max: type === 'time' && el.max.checked, habit: type === 'habit' ? el.habit.value : null, every: type === 'habit' && every || null, add: Math.max(0, el.add.value === '' ? 1 : +el.add.value) };
    if (await act(() => putGoal(obj))) { if (obj.parent) state.open.add(obj.parent); box.close(); render(); } else err('保存失败，内容还在，请重试。');
  };
  const del = f.querySelector('[data-del]');
  if (del) del.onclick = async () => {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = '确认删除'; if (hasSub) err('小目标会保留。'); return; }
    if (await act(() => Store.del('goals', g.id))) { box.close(); toast('已删除'); }
  };
  box.showModal();
}
// 改完进度后，把上级跟着涨了多少说出来
async function goalAct(g, next) {
  const ups = [], before = {};
  for (let u = goalById(g.parent); u; u = goalById(u.parent)) if (u.type === 'count' || u.type === 'sub') { ups.push(u.id); before[u.id] = progress(u).now; }
  if (!await act(() => putGoal(next))) return false;
  const said = ups.map(goalById).filter(u => u && progress(u).now > before[u.id]).map(u => `${u.title} +${num(progress(u).now - before[u.id])} ${progress(u).unit}`);
  if (said.length) toast(said.join('，'));
  return true;
}
function openPlus(g) {
  const box = $('#goal'), p = progress(g);
  box.innerHTML = `<h2>${esc(g.title)}</h2><form class="form" novalidate>
    <label>数量${g.unit ? `（${esc(g.unit)}）` : ''}<input name="n" type="number" inputmode="decimal" min="0" step="any" value="1"></label>
    <p class="soft">${num(p.now)} / ${num(p.all)} ${esc(p.unit)}</p><p class="err" role="alert"></p>
    <div class="btns"><button type="submit" class="btn main">确定</button></div></form>${closeX()}`;
  const f = box.querySelector('form');
  f.onsubmit = async ev => {
    ev.preventDefault();
    const n = +f.elements.n.value;
    if (!(n > 0)) { f.querySelector('.err').textContent = '数量要大于 0。'; return; }
    if (await goalAct(g, { ...g, value: (g.value || 0) + n })) box.close(); else f.querySelector('.err').textContent = '保存失败，请重试。';
  };
  box.showModal(); f.elements.n.select();
}
async function goalClick(d) {
  if (wishClick(d)) return;
  if (d.level) { state.level = d.level; return renderGoals(); }
  if (d.gstep) { state.gat = periodOf(state.level, state.gat, +d.gstep)[0]; return renderGoals(); }
  if ('gnow' in d) { state.gat = state.today; return renderGoals(); }
  if ('newgoal' in d) return openGoal(newGoal(), true);
  if (d.split) return splitGoal(d.split);
  if (d.fold) { if (!state.open.delete(d.fold)) state.open.add(d.fold); return renderGoals(); }
  if (d.goup) { const g = goalById(d.goup); state.level = g.level; state.gat = keyDate(g.at); state.open.add(g.id); return renderGoals(); }
  const g = goalById(d.goal || d.check || d.plus || d.gotime || d.tonow);
  if (!g) return;
  if (d.goal) openGoal(g);
  else if (d.check) goalAct(g, { ...g, done: g.done ? null : new Date().toISOString() });
  else if (d.plus) openPlus(g);
  else if (d.tonow) act(() => putGoal({ ...g, at: dateKey(periodOf(g.level, state.today)[0]) }));
  else if (d.gotime) { state.pick.cat = g.cat; state.page = 'timer'; render(); savePick(); if ($('#task')) $('#task').value = g.title; scrollTo(0, 0); }
}

/* ---------- MY 100：每年想做的 100 件事 ---------- */
const PEN_WISH = '#6fa564';
const wishesOf = y => state.wishes.filter(w => w.year === y).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
const wishGoal = w => w.goal ? goalById(w.goal) : undefined;
const wishDone = w => { const g = wishGoal(w); return g ? isDone(g) : !!w.done; };
const wishDate = w => { const g = wishGoal(w), k = g ? g.done && dateKey(new Date(g.done)) : w.done; return k ? `${+k.slice(5, 7)}/${+k.slice(8)}` : ''; };
function wishEntry() {   // 目标页最下面的入口
  const list = wishesOf(state.gat.getFullYear());
  return `<button type="button" class="wish-in" data-wishes><span>MY 100</span><span class="soft">${list.filter(wishDone).length} / 100</span><span aria-hidden="true">→</span></button>`;
}
function renderWishes() {
  const box = $('#page-goals'), y = state.wyear, list = wishesOf(y);
  if (!$('#wish-list')) {   // 外壳只画一次：输入框一直是同一个，连着写不会收起键盘
    box.innerHTML = `<div id="wish-top"></div><div><ol class="wishes" id="wish-list"></ol>
      <label class="wish-new"><b></b><input id="wish-new" maxlength="80" autocomplete="off" enterkeyhint="next" aria-label="新的一件"></label></div>`;
    $('#wish-new').addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); addWish(); } });
    $('#wish-new').addEventListener('change', addWish);
  }
  const dots = [...Array(100)].map((_, i) => {
    const w = list[i], x = i % 20 * 9.5, t = Math.floor(i / 20) * 10;
    return w && wishDone(w) ? pen(x + .5, t + 1, 8.5, 8, PEN_WISH, i + 2, false, true) : `<circle cx="${x + 4.75}" cy="${t + 5}" r="${w ? 1.8 : 1.1}" class="${w ? 'w' : ''}"/>`;
  }).join('');
  $('#wish-top').innerHTML = `<div class="bar-head"><button type="button" class="back" data-wback aria-label="返回">←</button><h2>MY 100</h2>
      <div class="arrows year"><button type="button" data-wstep="-1" aria-label="上一年">←</button><span>${y}</span><button type="button" data-wstep="1" aria-label="下一年">→</button></div></div>
    <div class="wish-sum"><p><b>${list.filter(wishDone).length}</b> / 100</p><svg width="190" height="50" aria-hidden="true">${dots}</svg></div>`;
  $('#wish-list').innerHTML = list.map((w, i) => {
    const on = wishDone(w), g = wishGoal(w);
    return `<li class="${on ? 'done' : ''}"><b>${i + 1}</b><button type="button" class="w-text" data-wish="${esc(w.id)}"><span>${esc(w.title)}</span></button><time>${on ? wishDate(w) : ''}</time><button type="button" class="tick" data-wtick="${esc(w.id)}" aria-pressed="${on}" aria-label="${on ? '已完成' : '完成'}：${esc(w.title)}" ${g && !g.done && reached(g) ? 'disabled' : ''}></button></li>`;
  }).join('');
  const row = $('.wish-new');
  row.hidden = list.length >= 100; row.firstElementChild.textContent = list.length + 1;
  // 完成的涂上荧光笔：量出文字实际占的位置，换行的每一行各涂一笔
  document.querySelectorAll('#wish-list .done .w-text').forEach((b, i) => {
    const at = b.getBoundingClientRect(), seed = +b.previousElementSibling.textContent;
    b.insertAdjacentHTML('afterbegin', [...b.firstElementChild.getClientRects()].map((r, n) => pen(r.left - at.left - 5, r.top - at.top + (r.height - 23) / 2, r.width + 11, 23, PEN_WISH, seed + n)).join(''));
  });
}
// 回车就记下，输入框马上清空可以接着写；一件一件排队存，没存上的放回输入框
let wishQueue = Promise.resolve();
function addWish() {
  const el = $('#wish-new'), title = el.value.trim(), now = new Date().toISOString(), year = state.wyear;
  if (!title) return;
  el.value = '';
  wishQueue = wishQueue.then(async () => {
    while (state.busy) await new Promise(r => setTimeout(r, 60));
    if (!await act(() => Store.put('wishes', { id: uid(), year, title, done: null, createdAt: now, updatedAt: now }))) el.value = el.value ? title + ' ' + el.value : title;
  });
}
const putWish = w => Store.put('wishes', { ...w, updatedAt: new Date().toISOString() });
function openWish(id) {
  const w = state.wishes.find(x => x.id === id), box = $('#goal'), g = wishGoal(w);
  box.innerHTML = `<h2>MY 100</h2><form class="form" novalidate>
    <label>名字<input name="title" maxlength="80" autocomplete="off" value="${esc(w.title)}"></label>
    ${g ? '' : `<label>完成日期<input name="done" type="date" value="${w.done || ''}"></label>`}
    <p class="err" role="alert"></p>
    <div class="btns"><button type="submit" class="btn main">保存</button><button type="button" class="btn" data-goal-of>${g ? '查看目标' : '设为目标'}</button><button type="button" class="btn danger" data-del>删除</button></div></form>${closeX()}`;
  const f = box.querySelector('form'), err = t => { f.querySelector('.err').textContent = t; };
  const read = () => ({ ...w, title: f.elements.title.value.trim(), done: g ? w.done : f.elements.done.value || null });
  f.onsubmit = async ev => {
    ev.preventDefault();
    if (!read().title) return err('请填名字。');
    if (await act(() => putWish(read()))) box.close(); else err('保存失败，内容还在，请重试。');
  };
  f.querySelector('[data-goal-of]').onclick = async () => {
    const show = x => { box.close(); state.wish = false; state.level = x.level; state.gat = keyDate(x.at); render(); scrollTo(0, 0); };
    if (g) return show(g);
    const v = read();
    if (!v.title) return err('请填名字。');
    const goal = newGoal({ title: v.title, level: 'year', at: `${w.year}-01-01`, done: v.done ? keyDate(v.done).toISOString() : null });
    if (await act(async () => { await putGoal(goal); await putWish({ ...v, goal: goal.id }); })) show(goal); else err('保存失败，请重试。');
  };
  const del = f.querySelector('[data-del]');
  del.onclick = async () => {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = g ? '确认删除（保留目标）' : '确认删除'; return; }
    if (await act(() => Store.del('wishes', id))) { box.close(); toast('已删除'); }
  };
  box.showModal();
}

function wishClick(d) {   // 处理了就返回 true
  if ('wishes' in d) { state.wish = true; state.wyear = state.gat.getFullYear(); render(); scrollTo(0, 0); }
  else if ('wback' in d) { state.wish = false; render(); }
  else if (d.wstep) { state.wyear += +d.wstep; render(); }
  else if (d.wish) openWish(d.wish);
  else if (d.wtick) {
    const w = state.wishes.find(x => x.id === d.wtick), g = wishGoal(w);
    act(() => g ? putGoal({ ...g, done: g.done ? null : new Date().toISOString() }) : putWish({ ...w, done: w.done ? null : dateKey(state.today) }));
  } else return false;
  return true;
}
