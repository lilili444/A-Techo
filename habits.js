/* ============================================================
   一本手账 · 打卡（在 app.js 之前加载，共用它里面的 state / Store / act 等，只在用到时才去取）
   ------------------------------------------------------------
   habits 一个习惯：{ id, name, color, per: 'day' | 'week' | 'month', times 每周 / 每月几次, off 停用, createdAt, updatedAt }
              顺序存在 meta 里 id 是 'habits' 的一条：{ id: 'habits', order: [习惯 id] }
   checks 一次打卡：{ id: '习惯id:YYYY-MM-DD', habit, date }。有这一条就是打了，取消就删掉，所以一天最多一次
   ============================================================ */

/* ---------- 荧光笔 ----------
   一笔：边缘微微起伏、两头略斜，再叠一层深浅不匀的笔触。seed 一样，画出来就一样（刷新不会变形）。
   at 不给时用绝对定位；给了就是放在别的 svg 里的坐标 */
function pen(l, t, w, h, color, seed, vert, inside) {
  let x = seed * 9301 + 49297;
  const r = () => { x = (x * 9301 + 49297) % 233280; return x / 233280; };
  const L = vert ? h : w, B = vert ? w : h, n = Math.max(2, Math.round(L / 26)), a = [], b = [], j = Math.min(2.2, B * .07), sl = Math.min(4, B * .16);
  for (let i = 0; i <= n; i++) { a.push([L * i / n, r() * j]); b.push([L * i / n, B - r() * j]); }
  a[0][0] += sl; b[n][0] -= sl; a[n][0] += r() * 1.5; b[0][0] -= r() * 1.5;
  const p = ([u, v]) => (vert ? [v, u] : [u, v]).map(z => z.toFixed(1)).join(' ');
  const curve = q => q.slice(1).map((e, i) => `Q${p([(q[i][0] + e[0]) / 2, (q[i][1] + e[1]) / 2 + (r() - .5) * j * .6])} ${p(e)}`).join('');
  const d = `M${p(a[0])}${curve(a)}L${p(b[n])}${curve([...b].reverse())}Z`, y = B * (.52 + r() * .1);
  const band = [[sl * .6, y], [L - 1, y - r() * 2], [L - sl, B - 1.5], [0, B - 1.2]].map(p).join('L');
  return `<svg class="pen" ${inside ? `x="${l}" y="${t}"` : `style="left:${l}px;top:${t}px"`} width="${w}" height="${h}" aria-hidden="true"><path d="${d}" fill="${color}" fill-opacity=".44"/><path d="M${band}Z" fill="${color}" fill-opacity=".1"/></svg>`;
}

/* ---------- 习惯的小工具 ---------- */
const habitById = id => state.habits.find(h => h.id === id);
const habitList = all => {
  const at = h => { const i = state.habitOrder.indexOf(h.id); return i < 0 ? 1e6 : i; };
  return state.habits.filter(h => all || !h.off).sort((a, b) => at(a) - at(b) || a.createdAt.localeCompare(b.createdAt));
};
const isChecked = (h, d) => state.checks.has(`${h.id}:${dateKey(d)}`);
const daysOf = ([a, b]) => { const out = []; for (let d = a; d < b; d = addDays(d, 1)) out.push(d); return out; };
const checksIn = (h, span) => daysOf(span).filter(d => isChecked(h, d)).length;
const freqName = h => h.per === 'day' ? '每天' : `${h.per === 'week' ? '每周' : '每月'} ${h.times} 次`;
// 这一段里要显示的习惯：没停用的，加上停用了但这一段打过卡的
const habitsIn = span => habitList(true).filter(h => !h.off || checksIn(h, span));
// 连着打卡的日子合成一笔：[[开始, 结束]]，数字是 days 里的位置
function runsOf(h, days) {
  const out = [];
  days.forEach((d, i) => { if (isChecked(h, d)) { const l = out[out.length - 1]; if (l && l[1] === i - 1) l[1] = i; else out.push([i, i]); } });
  return out;
}
// 打卡 / 取消：先在页面上改，再排队存，连着点很快也不会漏。没存上就改回来
let checkQueue = Promise.resolve(), checkVer = 0;
function toggleCheck(h, key) {
  const id = `${h.id}:${key}`, on = !state.checks.has(id);
  const set = v => { checkVer++; if (v) state.checks.add(id); else state.checks.delete(id); };
  set(on); render();
  checkQueue = checkQueue.then(() => on ? Store.put('checks', { id, habit: h.id, date: key }) : Store.del('checks', id))
    .catch(e => { if (state.checks.has(id) === on) set(!on); toast(errText(e)); render(); });
}

/* ---------- 打卡页 ---------- */
const pageWidth = el => el.clientWidth || 350;
function dayButton(h, d, text) {
  const key = dateKey(d), on = isChecked(h, d), late = d > state.today;
  return `<button type="button" data-check-day="${key}" data-habit-id="${esc(h.id)}" aria-pressed="${on}" ${late ? 'disabled' : ''} class="${on ? 'on ' : ''}${sameDay(d, state.today) ? 'today' : ''}" aria-label="${esc(h.name)} ${md(d)}">${text}</button>`;
}
function renderHabits() {
  const box = $('#page-habits'), cur = periodOf('month', state.hat), h = state.habit && habitById(state.habit);
  if (!state.habits.length) { box.innerHTML = '<div class="btns"><button type="button" class="btn main" data-edit-habit="" aria-label="新习惯"><span class="plus">+</span></button></div>'; return; }
  const head = `<div class="bar-head"><h2>${periodName('month', cur)}</h2>
      <div class="arrows"><button type="button" data-hstep="-1" aria-label="上个月">←</button><button type="button" data-hstep="1" aria-label="下个月" ${cur[1] > state.today ? 'disabled' : ''}>→</button></div></div>`;
  box.innerHTML = h ? habitMonth(h, cur, head, pageWidth(box)) : head + habitTable(cur, pageWidth(box));
}
// 竖表：一天一行，习惯并排
function habitTable(cur, width) {
  const list = habitsIn(cur), days = daysOf(cur), ROW = 30, LEFT = 46, pw = 28;
  const cw = Math.min(92, Math.max(48, (width - LEFT) / Math.max(1, list.length))), cols = `grid-template-columns:${LEFT}px repeat(${list.length},${cw}px)`;
  const wide = LEFT + cw * list.length > width + 1;
  const pens = list.map((h, i) => runsOf(h, days).map(([a, b]) => pen(LEFT + i * cw + (cw - pw) / 2, a * ROW + 2, pw, (b - a + 1) * ROW - 4, h.color, a * 3 + i, true)).join('')).join('');
  return `<div class="h-table${wide ? ' wide' : ''}"><div class="h-names" style="${cols}"><span></span>${list.map(h => `<button type="button" data-habit="${esc(h.id)}">${esc(h.name)}<small>${checksIn(h, cur)}</small></button>`).join('')}</div>
    <div class="h-days" style="${cols}">${pens}${days.map(d => {
      const w = d.getDay(), line = w === 1 && d.getDate() > 1 ? ' line' : '';
      return `<span class="d${line}${sameDay(d, state.today) ? ' today' : ''}">${d.getDate()}${w % 6 ? '' : `<i>${WEEK[w]}</i>`}</span>${list.map(h => `<span class="c${line}">${dayButton(h, d, '')}</span>`).join('')}`;
    }).join('')}</div></div>`;
}
// 月历：一个习惯一整页。每周几次的，那一周做够了右边打勾
function habitMonth(h, cur, head, width) {
  const cw = (width - 26) / 7, ROW = 54, days = daysOf(cur), rows = [];
  for (let m = weekStart(cur[0]); m < cur[1]; m = addDays(m, 7)) rows.push(m);
  return `<div class="h-pick"><button type="button" class="back" data-habit="" aria-label="返回">←</button>${habitsIn(cur).concat(h.off && !checksIn(h, cur) ? h : []).map(x => `<button type="button" data-habit="${esc(x.id)}" aria-pressed="${x === h}"><span>${esc(x.name)}</span></button>`).join('')}</div>
    ${head}<div class="h-cal"><div class="h-wk">${[1, 2, 3, 4, 5, 6, 0].map(w => `<span>${WEEK[w]}</span>`).join('')}</div>
    ${rows.map(m => {
      const wk = [m, addDays(m, 7)], all = daysOf(wk), off = all.findIndex(d => d >= cur[0]), mine = all.filter(d => d >= cur[0] && d < cur[1]);
      return `<div class="h-row">${runsOf(h, mine).map(([a, b]) => pen((off + a) * cw + 4, 13, (b - a + 1) * cw - 8, 28, h.color, mine[a].getDate() * 7)).join('')}
        ${all.map(d => mine.includes(d) ? dayButton(h, d, d.getDate()) : '<span></span>').join('')}<span class="ok">${h.per === 'week' && checksIn(h, wk) >= h.times ? '✓' : ''}</span></div>`;
    }).join('')}</div>
    <div class="h-foot"><span class="soft">${freqName(h)}</span><button type="button" class="link" data-edit-habit="${esc(h.id)}">编辑</button><span class="n"><b>${checksIn(h, cur)}</b> 次</span></div>`;
}
// 打开打卡页时，今天要看得到
function showToday() {
  const el = $('#page-habits .d.today');
  if (el && el.getBoundingClientRect().bottom > innerHeight - 30) el.scrollIntoView({ block: 'center' });
}

/* ---------- 统计里的打卡（只看，不能点） ---------- */
function habitStats(k, cur, width) {
  const list = habitsIn(cur), days = daysOf(cur);
  const strip = (h, ds, n, height, size, label) => { const cw = width / n; return `<div class="s-strip" style="height:${height}px;grid-template-columns:repeat(${n},1fr);font-size:${size}px">${runsOf(h, ds).map(([a, b]) => pen(a * cw + 1, (height - height * .6) / 2, (b - a + 1) * cw - 2, height * .6, h.color, ds[a].getDate() * 5)).join('')}${ds.map(d => `<span class="${isChecked(h, d) ? 'on' : ''}">${label(d)}</span>`).join('')}</div>`; };
  const year = h => {
    const cw = (width - 24) / 31;
    return `<svg class="s-year" width="${width}" height="186" aria-hidden="true">${[...Array(12)].map((_, m) => {
      const ds = daysOf([new Date(cur[0].getFullYear(), m, 1), new Date(cur[0].getFullYear(), m + 1, 1)]), y = m * 15.5;
      return `<text x="0" y="${y + 11}">${m + 1}</text>${ds.map((d, i) => isChecked(h, d) ? '' : `<circle cx="${24 + (i + .5) * cw}" cy="${y + 7}" r="1.1"/>`).join('')}${runsOf(h, ds).map(([a, b]) => pen(24 + a * cw + .5, y + 2, (b - a + 1) * cw - 1, 10, h.color, a * 3 + m, false, true)).join('')}`;
    }).join('')}</svg>`;
  };
  return `<div class="s-habits">${list.map(h => `<section><div class="t"><span>${esc(h.name)}</span><span class="soft"><b>${checksIn(h, cur)}</b> 次</span></div>
    ${k === 'week' ? strip(h, days, 7, 40, 15, d => WEEK[d.getDay()]) : k === 'month' ? strip(h, days.slice(0, 16), 16, 34, 12, d => d.getDate()) + strip(h, days.slice(16), 16, 34, 12, d => d.getDate()) : year(h)}</section>`).join('')}</div>`;
}

/* ---------- 编辑习惯 ---------- */
function openHabits() {
  const box = $('#habits');
  box.innerHTML = `<h2>习惯</h2><div class="cat-list" id="habit-list">${habitList(true).map(h => `<div class="cat-item" data-id="${esc(h.id)}"><div class="cat-line"><button type="button" class="cat-row${h.off ? ' off' : ''}" data-edit-habit="${esc(h.id)}"><i class="dot" style="background:${esc(h.color)}"></i><span>${esc(h.name)}</span><span class="soft">${h.off ? '停用' : freqName(h)}</span></button><button type="button" class="grip" aria-label="拖动排序：${esc(h.name)}"></button></div></div>`).join('')}</div>
    <div class="btns gap"><button type="button" class="btn" data-edit-habit="" aria-label="新习惯"><span class="plus">+</span></button><button type="button" class="btn" data-close>关闭</button></div>`;
  if (!box.open) box.showModal();
}
async function saveHabitOrder() {
  const order = [...document.querySelectorAll('#habit-list > .cat-item')].map(x => x.dataset.id);
  if (order.join() !== habitList(true).map(h => h.id).join() && !await act(() => Store.put('meta', { id: 'habits', order, updatedAt: new Date().toISOString() }))) openHabits();
}
function openHabit(id) {
  const old = id ? habitById(id) : null, box = $('#habits'), fromList = box.open;
  const h = old || { id: uid(), name: '', per: 'week', times: 1, color: COLORS[state.habits.length % COLORS.length], createdAt: new Date().toISOString() };
  const used = old && [...state.checks].some(c => c.startsWith(id + ':'));
  let color = h.color;
  box.innerHTML = `<h2>${old ? '习惯' : '新习惯'}</h2><form class="form" novalidate>
    <label>名字<input name="name" maxlength="12" autocomplete="off" value="${esc(h.name)}"></label>
    <div class="pair even"><label>频率<select name="per">${[['day', '每天'], ['week', '每周'], ['month', '每月']].map(([v, t]) => `<option value="${v}" ${v === h.per ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="times">次数<input name="times" type="number" inputmode="numeric" min="1" max="31" value="${h.times || 1}"></label></div>
    <div class="swatches" role="group" aria-label="颜色">${COLORS.map((x, i) => `<button type="button" data-color="${x}" aria-label="颜色 ${i + 1}" aria-pressed="${x === color}" style="background:${x}"></button>`).join('')}</div>
    <p class="err" role="alert"></p>
    <div class="btns"><button type="submit" class="btn main">保存</button><button type="button" class="btn" ${fromList ? 'data-habits' : 'data-close'}>取消</button></div>
    ${!old ? '' : used || old.off ? `<button type="button" class="btn" data-off>${old.off ? '启用' : '停用'}</button>` : '<button type="button" class="btn danger" data-del>删除</button>'}</form>`;
  const f = box.querySelector('form'), el = f.elements, err = t => { f.querySelector('.err').textContent = t; };
  const sync = () => { f.querySelector('.times').hidden = el.per.value === 'day'; };
  f.onchange = sync; sync();
  f.querySelector('.swatches').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; color = b.dataset.color; f.querySelectorAll('.swatches button').forEach(x => x.setAttribute('aria-pressed', x === b)); };
  const save = async (job, text) => { if (await act(job)) { if (fromList) openHabits(); else box.close(); } else err(text || '保存失败，内容还在，请重试。'); };
  f.onsubmit = ev => {
    ev.preventDefault();
    const name = el.name.value.trim(), per = el.per.value, times = per === 'day' ? 1 : Math.round(+el.times.value), max = per === 'week' ? 7 : 31;
    if (!name) return err('请填名字。');
    if (!(times >= 1 && times <= max)) return err(`次数填 1 到 ${max}。`);
    save(() => Store.put('habits', { ...h, name, per, times, color, updatedAt: new Date().toISOString() }));
  };
  const off = f.querySelector('[data-off]'), del = f.querySelector('[data-del]');
  if (off) off.onclick = () => save(() => Store.put('habits', { ...old, off: !old.off, updatedAt: new Date().toISOString() }));
  if (del) del.onclick = () => {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = '确认删除'; return; }
    if (state.habit === id) state.habit = null;
    save(() => Store.del('habits', id), '删除失败，请重试。');
  };
  if (!box.open) box.showModal();
}

/* ---------- 点击（app.js 的总点击里先问这里，处理了就返回 true） ---------- */
function habitClick(d) {
  if (d.checkDay) toggleCheck(habitById(d.habitId), d.checkDay);
  else if ('editHabit' in d) openHabit(d.editHabit);
  else if ('habits' in d) openHabits();
  else if ('habit' in d) { state.habit = d.habit || null; render(); scrollTo(0, 0); }
  else if (d.hstep) { state.hat = periodOf('month', state.hat, +d.hstep)[0]; render(); }
  else if (d.view) { state.view = d.view; state.focus = null; render(); }
  else return false;
  return true;
}
