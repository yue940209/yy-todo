/* YY Todo 界面逻辑。数据先改内存、再按顺序写入存储层（store.js）。 */
(async function () {
  'use strict';

  var store = window.IslandStore;
  var T = window.__TAURI__;
  var isTauri = !!T;

  var PANEL_W = 340;
  var CAP_H = 36;
  var CAP_MIN = 72;
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MOTION_MS = reduced ? 0 : 420;
  var WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function $(id) { return document.getElementById(id); }
  var island = $('island'), capsule = $('capsule'), panel = $('panel');
  var list = $('list'), history = $('history');
  var addForm = $('addForm'), addInput = $('addInput'), addHint = $('addHint');
  var toastEl = $('toast'), toastText = $('toastText'), toastAction = $('toastAction');
  var btnHistory = $('btnHistory'), btnCopy = $('btnCopy'), btnPin = $('btnPin'), btnQuit = $('btnQuit');
  var btnObsidian = $('btnObsidian');
  var capToday = $('capToday');

  var tasks = [];          // 所有未删除的待办（含已归档，历史视图要用）
  var expanded = false;
  var pinned = false;
  var view = 'list';       // 'list' | 'history'
  var addParent = null;    // 不为空时，输入框添加的是这条待办的子项
  var hovering = false;
  var dragging = false;
  var sessions = [];      // 所有计时分段，用来算今天 / 本周专注时长
  var cursorId = null;    // 键盘操作当前选中的行
  var cdFired = {};      // 每条待办：这一轮倒计时是否已经提醒过到点了
  var cdMenuRow = null;   // 正在显示"目标时长"菜单的行

  document.documentElement.classList.toggle('preview', !isTauri);
  document.documentElement.style.setProperty('--list-max',
    Math.max(200, Math.min(560, Math.round((window.screen.availHeight || 800) * 0.6))) + 'px');

  /* ================= 工具 ================= */

  function nowISO() { return new Date().toISOString(); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function byId(id) { for (var i = 0; i < tasks.length; i++) if (tasks[i].id === id) return tasks[i]; return null; }
  function byOrder(a, b) { return a.sort_order - b.sort_order; }
  function isLive(t) { return !t.archived_at && !t.deleted_at; }
  function tops() { return tasks.filter(function (t) { return isLive(t) && !t.parent_id; }).sort(byOrder); }
  function kids(id) { return tasks.filter(function (t) { return isLive(t) && t.parent_id === id; }).sort(byOrder); }
  function short(s, n) { n = n || 12; return s.length > n ? s.slice(0, n) + '…' : s; }

  function fmtStamp(iso) {
    var d = new Date(iso);
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function dayKey(iso) {
    var d = new Date(iso);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function startOfToday() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function dayLabel(key) {
    var p = key.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    var diff = Math.round((startOfToday() - d) / 86400000);
    var base = (p[0] !== new Date().getFullYear() ? p[0] + '年' : '') + p[1] + '月' + p[2] + '日 ' + WEEK[d.getDay()];
    return diff === 0 ? '今天，' + base : diff === 1 ? '昨天，' + base : base;
  }
  function fmtDur(ms) {
    var m = Math.floor(Math.max(0, ms) / 60000);
    if (m < 1) return '不到 1 分钟';
    if (m < 60) return m + ' 分钟';
    var h = Math.floor(m / 60); m = m % 60;
    if (h < 24) return h + ' 小时' + (m ? ' ' + m + ' 分钟' : '');
    var d = Math.floor(h / 24); h = h % 24;
    return d + ' 天' + (h ? ' ' + h + ' 小时' : '');
  }
  function fmtClock(iso) { var d = new Date(iso); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  /* 计时器显示：12:05、1:02:33 */
  function fmtTimer(ms) {
    var sec = Math.floor(Math.max(0, ms) / 1000);
    var h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, x = sec % 60;
    return (h ? h + ':' + pad(m) : m) + ':' + pad(x);
  }
  /* 已累计的时长，加上正在跑的这一段 */
  function elapsed(t) {
    return (t.worked_ms || 0) + (t.running_since ? Math.max(0, Date.now() - new Date(t.running_since)) : 0);
  }
  /* 目标时长：设了就按它倒计时。剩余 = 目标 - 这一段已经跑了多久（每段重新算） */
  function targetLeft(t) {
    if (!t.countdown_ms) return null;
    var run = t.running_since ? Math.max(0, Date.now() - new Date(t.running_since)) : 0;
    return t.countdown_ms - run;
  }
  /* 行内 / 胶囊上的计时文字：有目标显示剩余，超了显示 +超出；没目标显示已用 */
  function timerText(t) {
    var left = targetLeft(t);
    if (left == null) return fmtTimer(elapsed(t));
    return left >= 0 ? fmtTimer(left) : '+' + fmtTimer(-left);
  }
  function isOvertime(t) { var l = targetLeft(t); return l != null && l < 0; }
  /* 1h05m / 25m / <1m */
  function fmtShort(ms) {
    var m = Math.floor(Math.max(0, ms) / 60000);
    if (m < 1) return '<1m';
    var h = Math.floor(m / 60); m = m % 60;
    return h ? h + 'h' + (m ? pad(m) + 'm' : '') : m + 'm';
  }
  /* 某一天（本地）的专注时长：所有分段和这一天的交集。
     多条同时计时的时候，重叠的部分只算一次：看的是真正过了多久，不是把每条的时长相加 */
  function dayWork(dayStart) {
    var s = dayStart.getTime(), e = s + 86400000, now = Date.now(), iv = [];
    sessions.forEach(function (x) {
      if (!x.started_at) return;
      var a = Math.max(s, new Date(x.started_at).getTime());
      var b = Math.min(e, x.ended_at ? new Date(x.ended_at).getTime() : now);
      if (b > a) iv.push([a, b]);
    });
    iv.sort(function (p, q) { return p[0] - q[0]; });
    var sum = 0, cur = null;
    iv.forEach(function (p) {
      if (!cur || p[0] > cur[1]) { if (cur) sum += cur[1] - cur[0]; cur = [p[0], p[1]]; }
      else if (p[1] > cur[1]) cur[1] = p[1];
    });
    return sum + (cur ? cur[1] - cur[0] : 0);
  }
  function chime() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      var ac = new AC();
      [660, 880].forEach(function (f, i) {
        var o = ac.createOscillator(), g = ac.createGain();
        o.connect(g); g.connect(ac.destination);
        o.frequency.value = f;
        var t0 = ac.currentTime + i * 0.18;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.7);
        o.start(t0); o.stop(t0 + 0.75);
      });
    } catch (e) { /* 没声音也不影响 */ }
  }
  /* 添加框里 "写周报 30m" / "写周报 1.5h" → 目标时长，文字里去掉这段 */
  function parseTarget(v) {
    var m = /^(.*?)\s*(\d+(?:\.\d+)?)\s*(m|分|分钟|h|小时|hr?)\s*$/i.exec(v);
    if (!m) return { title: v, ms: null };
    var n = parseFloat(m[2]);
    var ms = /^h/i.test(m[3]) ? n * 3600000 : n * 60000;
    if (!(ms >= 60000)) return { title: v, ms: null };
    return { title: m[1].trim(), ms: Math.round(ms) };
  }
  /* 历史里的用时：所有计时段加起来；从没计过时的返回 null */
  function durationOf(t) { return t.started_at ? (t.worked_ms || 0) : null; }
  /* 开始和完成在同一天时只写时分，跨天才带日期 */
  function spanText(t) {
    var end = fmtClock(t.completed_at) + ' 完成';
    if (!t.started_at) return end;
    var start = dayKey(t.started_at) === dayKey(t.completed_at) ? fmtClock(t.started_at) : fmtStamp(t.started_at);
    return start + ' 开始 → ' + end;
  }

  /* ================= 写入队列 ================= */

  var queue = Promise.resolve();
  function save(fn) {
    queue = queue.then(fn).catch(function (err) {
      console.error(err);
      toast('没保存成功：' + (err && err.message ? err.message : err));
    });
    return queue;
  }
  function patch(t, fields, evType, detail, at) {
    Object.assign(t, fields);
    at = at || nowISO();
    save(function () { return store.updateTask(t.id, fields); });
    if (evType) save(function () { return store.addEvent(t.id, evType, at, detail); });
  }

  /* ================= 数据操作 ================= */

  function reopenIfDone(parent) {
    if (parent && parent.completed_at) patch(parent, { completed_at: null }, 'reopened', 'child-open');
  }

  function addTask(title, parentId, targetMs) {
    var sibs = parentId ? kids(parentId) : tops();
    var t = {
      id: uid(), parent_id: parentId || null, title: title,
      sort_order: (sibs.length ? sibs[sibs.length - 1].sort_order : 0) + 1,
      created_at: nowISO(), started_at: null, completed_at: null, archived_at: null, deleted_at: null,
      worked_ms: 0, running_since: null, countdown_ms: targetMs || null
    };
    tasks.push(t);
    save(function () { return store.insertTask(t); });
    save(function () { return store.addEvent(t.id, 'created', t.created_at, title); });
    if (parentId) reopenIfDone(byId(parentId));
    return t;
  }

  function toggleDone(t) {
    if (!t.completed_at) {
      var at = nowISO();
      pauseTimer(t, 'completed', at);
      patch(t, { completed_at: at }, 'completed', null, at);
      if (!t.parent_id) {
        kids(t.id).forEach(function (k) {
          if (k.completed_at) return;
          pauseTimer(k, 'completed', at);
          patch(k, { completed_at: at }, 'completed', 'with-parent', at);
        });
      }
      return true;
    }
    patch(t, { completed_at: null }, 'reopened');
    if (t.parent_id) reopenIfDone(byId(t.parent_id));
    return false;
  }

  /* ---------- 计时器 ----------
     开始：开一段新的计时。可以多条同时计（比如 AI 在帮你跑另一件事），互不影响
     暂停：把这一段的时长加进 worked_ms，并在 task_sessions 里记下结束时间 */
  var sessionCounts = {};

  function startTimer(t) {
    if (t.completed_at || t.running_since) return;
    var at = nowISO(), first = !t.started_at;
    var f = { running_since: at };
    if (first) f.started_at = at;
    patch(t, f, first ? 'started' : 'resumed', null, at);
    save(function () { return store.openSession(t.id, at); });
    sessions.push({ task_id: t.id, started_at: at, ended_at: null });
    sessionCounts[t.id] = (sessionCounts[t.id] || 0) + 1;
    cdFired[t.id] = false;
    beat(true);
    ensureTicker();
  }

  function pauseTimer(t, why, at) {
    if (!t.running_since) return;
    at = at || nowISO();
    var add = Math.max(0, new Date(at) - new Date(t.running_since));
    patch(t, { worked_ms: (t.worked_ms || 0) + add, running_since: null }, 'paused', why || null, at);
    save(function () { return store.closeSession(t.id, at); });
    sessions.forEach(function (x) { if (x.task_id === t.id && !x.ended_at) x.ended_at = at; });
  }

  function toggleTimer(t) {
    if (t.running_since) pauseTimer(t); else startTimer(t);
  }

  function rename(t, title) {
    if (!title || title === t.title) return;
    var old = t.title;
    patch(t, { title: title }, 'renamed', old);
  }

  function removeTask(t) {
    var at = nowISO();
    var gone = [t].concat(t.parent_id ? [] : kids(t.id));
    gone.forEach(function (x) { pauseTimer(x, 'deleted', at); patch(x, { deleted_at: at }, 'deleted', null, at); });
    if (addParent === t.id) addParent = null;
    toast('已删除「' + short(t.title) + '」', '撤销', function () {
      gone.forEach(function (x) { patch(x, { deleted_at: null }, 'restored'); });
      render();
    });
  }

  function indent(t) {
    if (t.parent_id || kids(t.id).length) return;
    var ts = orderedTops(), i = ts.indexOf(t);   // 缩进到屏幕上挨着它的上一条
    if (i < 1) return;
    var parent = ts[i - 1], ks = kids(parent.id);
    patch(t, { parent_id: parent.id, sort_order: (ks.length ? ks[ks.length - 1].sort_order : 0) + 1 }, 'moved', 'indent');
    if (!t.completed_at) reopenIfDone(parent);
  }

  function outdent(t) {
    if (!t.parent_id) return;
    var parent = byId(t.parent_id), ts = orderedTops(), i = ts.indexOf(parent);
    var next = ts[i + 1];
    var order = next ? (parent.sort_order + next.sort_order) / 2 : parent.sort_order + 1;
    patch(t, { parent_id: null, sort_order: order }, 'moved', 'outdent');
  }

  /* 昨天及更早完成的事项归档：从清单里收走，历史里仍然能看到 */
  function archiveOld() {
    var cut = startOfToday(), at = nowISO(), changed = false;
    tops().forEach(function (t) {
      if (!t.completed_at || new Date(t.completed_at) >= cut) return;
      var ks = kids(t.id);
      if (ks.some(function (k) { return !k.completed_at; })) return;
      [t].concat(ks).forEach(function (x) { patch(x, { archived_at: at }, 'archived'); });
      changed = true;
    });
    return changed;
  }

  /* ================= 走秒、心跳、休眠检测 =================
     计时中每秒刷新一次显示。每 30 秒把当前时间写进 settings.heartbeat：
     电脑休眠、关机或程序崩溃后，计时只算到最后一次心跳，不会把空档也算进去。 */

  var GAP = 5 * 60 * 1000;
  var ticker = null, lastTick = Date.now(), lastBeat = 0;

  /* 正在计时的待办，越早开始的越靠前 */
  function runningAll() {
    return tasks.filter(function (t) { return t.running_since && !t.deleted_at; })
      .sort(function (a, b) { return a.running_since < b.running_since ? -1 : a.running_since > b.running_since ? 1 : 0; });
  }
  function running() { return runningAll()[0] || null; }
  function beat(force) {
    var now = Date.now();
    if (!force && now - lastBeat < 30000) return;
    lastBeat = now;
    var iso = new Date(now).toISOString();
    save(function () { return store.setSetting('heartbeat', iso); });
  }
  function ensureTicker() {
    if (ticker) return;
    lastTick = Date.now();
    ticker = setInterval(tick, 1000);
  }
  var lastCapW = 0;
  function tick() {
    var now = Date.now();
    if (now - lastTick > GAP) {
      var at = new Date(lastTick).toISOString();
      tasks.forEach(function (t) { if (t.running_since) pauseTimer(t, 'sleep', at); });
      render();
      toast('电脑休眠了一段时间，计时已停在 ' + fmtClock(at));
    }
    lastTick = now;
    var runs = runningAll();
    if (!runs.length) { clearInterval(ticker); ticker = null; return; }
    beat(false);
    var hit = [];
    runs.forEach(function (t) {
      var cell = list.querySelector('.timer[data-id="' + CSS.escape(t.id) + '"]');
      if (cell) { cell.textContent = timerText(t); cell.classList.toggle('overtime', isOvertime(t)); }
      // 有目标时长的任务倒计时到点：响一下并提示；计时继续跑，变成 "+超出" 显示
      var left = targetLeft(t);
      if (left != null && left <= 0 && !cdFired[t.id]) { cdFired[t.id] = true; hit.push(t); }
    });
    if (hit.length) {
      chime();
      var first = hit[0], mins = Math.round(first.countdown_ms / 60000);
      toast((hit.length > 1 ? hit.length + ' 项计时到点，最早的是「' + short(first.title) + '」' : '「' + short(first.title) + '」') +
        '目标 ' + mins + ' 分钟到了', '全部停止', function () { hit.forEach(pauseTimer); render(); });
    }
    renderCapTimes(runs);
    if (!expanded && capsule.offsetWidth !== lastCapW) { lastCapW = capsule.offsetWidth; layout(); }
  }

  /* 胶囊（收起状态）上的计时：
     没在计时 → 不显示；只有一条 → 标题 + 时间（和原来一样）；
     多条同时计时 → 每条显示「短标题 时间」，最多两条，多的并成「+N」 */
  function renderCapTimes(runs) {
    runs = runs || runningAll();
    var ct = $('capTime'), multi = $('capMulti');
    var one = runs.length === 1 ? runs[0] : null;
    ct.hidden = !one;
    if (one) {
      ct.textContent = timerText(one);
      ct.classList.toggle('overtime', isOvertime(one));
    }
    multi.hidden = runs.length < 2;
    if (runs.length < 2) return;
    multi.textContent = '';
    runs.slice(0, 2).forEach(function (t) {
      var s = el('span', 'cap-item' + (isOvertime(t) ? ' overtime' : ''));
      s.appendChild(el('span', 'n', short(t.title, 4)));
      s.appendChild(document.createTextNode(timerText(t)));
      multi.appendChild(s);
    });
    if (runs.length > 2) multi.appendChild(el('span', 'cap-item cap-more', '+' + (runs.length - 2)));
    multi.title = runs.map(function (t) {
      return t.title + '　' + timerText(t) + (t.countdown_ms ? '（目标 ' + fmtShort(t.countdown_ms) + '）' : '');
    }).join('\n');
  }

  /* ================= 渲染 ================= */

  var ICON = {
    play: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2.6v8.8L11.4 7z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M4 3h2.2v8H4zM7.8 3H10v8H7.8z" fill="currentColor"/></svg>',
    plus: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 3v8M3 7h8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    clock: '<svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7.5" r="4.6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M7 5.2v2.5l1.6 1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M5.5 1.5h3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    del: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
  };

  function actBtn(act, icon, label, on) {
    var b = el('button', 'act' + (on ? ' on' : ''));
    b.type = 'button';
    b.dataset.act = act;
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = icon;
    return b;
  }

  function rowEl(t, label, isChild) {
    var doing = !!t.running_since;
    var paused = !doing && !t.completed_at && (t.worked_ms || 0) > 0;
    var row = el('div', 'row' + (isChild ? ' child' : '') + (t.completed_at ? ' done' : '') +
      (doing ? ' doing' : '') + (paused ? ' paused' : ''));
    row.dataset.id = t.id;

    var check = el('button', 'check');
    check.type = 'button';
    check.dataset.act = 'toggle';
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-checked', t.completed_at ? 'true' : 'false');
    check.setAttribute('aria-label', (t.completed_at ? '取消完成：' : '完成：') + t.title);

    var num = el('span', 'num', label);
    num.title = '按住上下拖动排序';

    var title = el('span', 'title', t.title);
    title.title = fmtStamp(t.created_at) + ' 记下' +
      (t.started_at ? '\n' + fmtStamp(t.started_at) + ' 开始计时' : '') +
      (t.completed_at ? '\n' + fmtStamp(t.completed_at) + ' 完成' : '') +
      '\n双击修改';

    var timer = null;
    if (doing || (t.worked_ms || 0) > 0 || t.countdown_ms) {
      timer = el('span', 'timer', doing ? timerText(t) : fmtTimer(elapsed(t)));
      timer.dataset.id = t.id;
      timer.classList.toggle('overtime', doing && isOvertime(t));
      timer.title = doing ? (t.countdown_ms ? '目标 ' + fmtShort(t.countdown_ms) + '，显示剩余时间' : '计时中')
        : t.countdown_ms ? (fmtTimer(elapsed(t)) + '，目标 ' + fmtShort(t.countdown_ms) + (t.completed_at ? '' : '，按 ▶ 开始倒计时'))
        : t.completed_at ? '共计时' : '已暂停';
    }

    var acts = el('span', 'acts');
    if (!t.completed_at) {
      acts.appendChild(actBtn('start', doing ? ICON.pause : ICON.play,
        doing ? '暂停计时' : paused ? '继续计时' : '开始计时', doing));
      acts.appendChild(actBtn('cd', ICON.clock, t.countdown_ms ? '目标 ' + fmtShort(t.countdown_ms) + '，点此修改' : '设目标时长，开始后倒计时'));
    }
    if (!isChild) acts.appendChild(actBtn('sub', ICON.plus, '添加子项'));
    acts.appendChild(actBtn('del', ICON.del, '删除'));

    row.appendChild(check);
    row.appendChild(num);
    row.appendChild(title);
    if (timer) row.appendChild(timer);
    row.appendChild(acts);
    return row;
  }

  /* 这一组（父项 + 子项）里最早的一段计时从何时开始；没在计时返回 null */
  function groupRunSince(t, ks) {
    var best = t.running_since || null;
    ks.forEach(function (k) { if (k.running_since && (!best || k.running_since < best)) best = k.running_since; });
    return best;
  }
  /* 清单的显示顺序：正在计时的排前面（越早开始越靠前），其余按手动排序。
     只是显示顺序，序号仍然按手动排序的位次来 */
  function orderedTops() {
    var hot = [], rest = [];
    tops().forEach(function (t) {
      var s = groupRunSince(t, kids(t.id));
      if (s) hot.push({ t: t, s: s }); else rest.push(t);
    });
    hot.sort(function (a, b) { return a.s < b.s ? -1 : 1; });
    return hot.map(function (x) { return x.t; }).concat(rest);
  }

  function renderList() {
    var top = list.scrollTop;
    list.textContent = '';
    closeCdMenu();
    list.classList.toggle('has-doing', !!running());
    var ts = tops();
    if (!ts.length) {
      list.appendChild(el('p', 'empty', '还没有待办。在下面输入第一条，按回车保存。'));
    }
    orderedTops().forEach(function (t) {
      var group = el('div', 'group');
      group.appendChild(rowEl(t, (ts.indexOf(t) + 1) + '.', false));
      kids(t.id).forEach(function (k, j) {
        group.appendChild(rowEl(k, String.fromCharCode(97 + (j % 26)) + '.', true));
      });
      list.appendChild(group);
    });
    list.scrollTop = top;
  }

  function finished() {
    return tasks.filter(function (t) { return t.completed_at && !t.deleted_at; })
      .sort(function (a, b) { return a.completed_at < b.completed_at ? 1 : -1; });
  }
  function fullTitle(t) {
    var p = t.parent_id ? byId(t.parent_id) : null;
    return (p ? p.title + ' / ' : '') + t.title;
  }

  function renderHistory() {
    history.textContent = '';
    // 本周摘要：完成几件、专注多久，按天的小柱状图
    var week = el('div', 'week');
    var days = [], max = 0, total = 0, i, d;
    for (i = 6; i >= 0; i--) {
      d = startOfToday(); d.setDate(d.getDate() - i);
      var w = dayWork(d);
      days.push({ d: d, w: w });
      if (w > max) max = w;
      total += w;
    }
    var head = el('div', 'week-head');
    head.appendChild(el('span', 'week-title', '本周'));
    head.appendChild(el('span', '', '完成 ' + weekItems().length + ' 件'));
    head.appendChild(el('span', '', '专注 ' + fmtShort(total)));
    week.appendChild(head);
    var bars = el('div', 'wbars');
    var todayKey = dayKey(new Date().toISOString());
    days.forEach(function (x) {
      var wrap = el('span', 'wbar-wrap' + (dayKey(x.d.toISOString()) === todayKey ? ' today' : ''));
      var bar = el('i', 'wbar');
      bar.style.height = (max && x.w ? Math.max(8, Math.round(x.w / max * 100)) : 0) + '%';
      wrap.title = dayLabel(dayKey(x.d.toISOString())).replace(/，.*/, '') + ' 专注 ' + fmtShort(x.w);
      wrap.appendChild(bar);
      wrap.appendChild(el('em', '', WEEK[x.d.getDay()].slice(1)));
      bars.appendChild(wrap);
    });
    week.appendChild(bars);
    history.appendChild(week);

    var items = finished();
    if (!items.length) {
      history.appendChild(el('p', 'empty', '还没有完成的事项。完成一条后，这里会按天记下它的时间。'));
      return;
    }
    var lastKey = null;
    items.slice(0, 300).forEach(function (t) {
      var key = dayKey(t.completed_at);
      if (key !== lastKey) { history.appendChild(el('div', 'day', dayLabel(key))); lastKey = key; }
      var item = el('div', 'h-item');
      var title = el('div', 'h-title');
      var p = t.parent_id ? byId(t.parent_id) : null;
      if (p) title.appendChild(el('span', 'h-parent', p.title + ' / '));
      title.appendChild(document.createTextNode(t.title));
      var meta = el('div', 'h-meta');
      meta.appendChild(el('span', '', spanText(t)));
      var ms = durationOf(t), n = sessionCounts[t.id] || 0;
      meta.appendChild(el('span', '', ms == null ? '未计时' : fmtDur(ms) + (n > 1 ? '，分 ' + n + ' 段' : '')));
      item.title = fmtStamp(t.created_at) + ' 记下';
      item.appendChild(title);
      item.appendChild(meta);
      history.appendChild(item);
    });
  }

  function leaves() {
    var out = [];
    tops().forEach(function (t) {
      var ks = kids(t.id);
      if (ks.length) out = out.concat(ks); else out.push(t);
    });
    return out;
  }

  function renderSummary() {
    var ls = leaves();
    var done = ls.filter(function (t) { return t.completed_at; }).length;
    var total = ls.length;
    var open = ls.filter(function (t) { return !t.completed_at; });
    var runs = runningAll(), run = runs.length ? runs[0] : null;
    var cur = run || open[0];

    $('capCount').textContent = done + '/' + total;
    var c = $('capCurrent');
    c.classList.toggle('doing', !!run);
    c.hidden = runs.length > 1;       // 多条同时计时：标题让位给「短标题 时间」
    c.textContent = cur ? short(cur.title, run ? 12 : 16) : total ? '全部完成' : '没有待办';
    renderCapTimes(runs);
    var today = dayWork(startOfToday());
    capToday.hidden = today < 60000;
    capToday.textContent = '今 ' + fmtShort(today);
    capToday.title = '今天已专注 ' + fmtDur(today);

    $('barTitle').textContent = view === 'history' ? '已完成的事项' : done + '/' + total + ' 已完成';
    var offset = 43.98 * (1 - (total ? done / total : 0));
    Array.prototype.forEach.call(document.querySelectorAll('.ring-fg'), function (r) {
      r.style.strokeDashoffset = offset;
    });
  }

  function renderAdd() {
    var parent = addParent ? byId(addParent) : null;
    if (!parent || !isLive(parent)) { parent = null; addParent = null; }
    addForm.classList.toggle('sub', !!parent);
    addInput.placeholder = parent ? '添加子项到「' + short(parent.title) + '」' : '添加待办，按回车保存';
    addHint.textContent = parent ? 'Shift+Tab 回到顶层' : (tops().length ? 'Tab 改为子项' : '');
  }

  function render() {
    var hist = view === 'history';
    list.hidden = hist;
    history.hidden = !hist;
    addForm.hidden = hist;
    btnCopy.hidden = !hist;
    $('obsidianRow').hidden = !hist || !isTauri;
    if (hist && isTauri) refreshObsidianPath();
    btnHistory.textContent = hist ? '返回清单' : '历史';
    renderSummary();
    if (hist) renderHistory(); else { renderList(); renderAdd(); }
    layout();
  }

  /* ================= 窗口与变形 ================= */

  var win = null, DPI = null;
  if (isTauri) {
    try {
      win = T.window.getCurrentWindow ? T.window.getCurrentWindow() : T.window.getCurrent();
      DPI = T.dpi || T.window;
    } catch (e) { console.error(e); }
  }
  var winSize = { w: 0, h: 0 };
  var layoutToken = 0;
  var shrinkTimer = null;

  async function setWin(w, h) {
    if (!win) return;
    w = Math.ceil(w); h = Math.ceil(h);
    if (winSize.w === w && winSize.h === h) return;
    winSize = { w: w, h: h };
    try { await win.setSize(new DPI.LogicalSize(w, h)); } catch (e) { console.error(e); }
  }

  /* 展开：先把窗口放大，再让岛体做动画。收起：动画结束后才把窗口缩回去。
     这样动画始终是 CSS 在跑，不用逐帧改系统窗口大小。 */
  async function layout() {
    var token = ++layoutToken;
    var w = expanded ? PANEL_W : Math.max(CAP_MIN, capsule.offsetWidth);
    var h = expanded ? panel.offsetHeight : CAP_H;
    await setWin(Math.max(winSize.w, w), Math.max(winSize.h, h));
    if (token !== layoutToken) return;
    island.style.width = w + 'px';
    island.style.height = h + 'px';
    clearTimeout(shrinkTimer);
    shrinkTimer = setTimeout(function () {
      if (token === layoutToken) setWin(w, h);
    }, MOTION_MS + 60);
  }

  function setExpanded(v) {
    if (expanded === v) return;
    expanded = v;
    island.classList.toggle('expanded', v);
    island.classList.toggle('collapsed', !v);
    capsule.setAttribute('aria-expanded', v ? 'true' : 'false');
    if (v) {
      panel.removeAttribute('inert');
      archiveOld();
      render();
    } else {
      if (panel.contains(document.activeElement)) document.activeElement.blur();
      panel.setAttribute('inert', '');
      hideToast();
      layout();
    }
  }

  var hoverTimer = null, leaveTimer = null;
  function typing() {
    var a = document.activeElement;
    return document.hasFocus() && a && a.tagName === 'INPUT' && panel.contains(a);
  }
  function scheduleCollapse(ms) {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(function () {
      if (expanded && !pinned && !hovering && !dragging && !typing()) setExpanded(false);
    }, ms);
  }

  island.addEventListener('mouseenter', function () {
    hovering = true;
    clearTimeout(leaveTimer);
    if (!expanded) hoverTimer = setTimeout(function () { setExpanded(true); }, 120);
  });
  island.addEventListener('mouseleave', function () {
    hovering = false;
    clearTimeout(hoverTimer);
    scheduleCollapse(500);
  });
  capsule.addEventListener('click', function () { clearTimeout(hoverTimer); setExpanded(true); });
  window.addEventListener('blur', function () { scheduleCollapse(300); });
  panel.addEventListener('focusout', function () {
    setTimeout(function () { if (!hovering) scheduleCollapse(800); }, 0);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !expanded) return;
    if (view === 'history') { view = 'list'; render(); }
    else if (!pinned) setExpanded(false);
  });

  /* ================= 清单交互 ================= */

  function rowOf(id) { return list.querySelector('.row[data-id="' + CSS.escape(id) + '"]'); }

  /* 目标时长小菜单：挂在那一行右侧，选一个就按它倒计时；"不限时"= 回到普通计时 */
  function closeCdMenu() {
    if (cdMenuRow) { var m = cdMenuRow.querySelector('.cd-menu'); if (m) m.remove(); cdMenuRow = null; }
  }
  function toggleCdMenu(t, anchor) {
    var row = anchor.closest('.row');
    if (cdMenuRow === row) { closeCdMenu(); return; }
    closeCdMenu();
    cdMenuRow = row;
    var menu = el('div', 'cd-menu');
    var cur = Math.round((t.countdown_ms || 0) / 60000);
    [15, 30, 45, 60].forEach(function (m) {
      var b = el('button', 'cd-opt' + (cur === m ? ' on' : ''), m + ' 分钟');
      b.type = 'button'; b.dataset.cd = m;
      menu.appendChild(b);
    });
    var off = el('button', 'cd-opt' + (cur ? '' : ' on'), '不限时');
    off.type = 'button'; off.dataset.cd = 0;
    menu.appendChild(off);
    row.appendChild(menu);
  }
  function setTarget(t, minutes) {
    closeCdMenu();
    patch(t, { countdown_ms: minutes ? minutes * 60000 : null }, 'target', minutes ? String(minutes) : 'off');
    render();
  }

  list.addEventListener('click', function (e) {
    var opt = e.target.closest('.cd-opt');
    if (opt) { var ot = byId(opt.closest('.row').dataset.id); if (ot) setTarget(ot, Number(opt.dataset.cd)); return; }
    var b = e.target.closest('[data-act]');
    if (!b) { closeCdMenu(); return; }
    var t = byId(b.closest('.row').dataset.id);
    if (!t) return;
    var act = b.dataset.act;
    if (act === 'toggle') {
      var nowDone = toggleDone(t);
      render();
      var r = rowOf(t.id);
      if (r) {
        if (nowDone) {
          r.classList.add('just-done');
          if (!t.parent_id) kids(t.id).forEach(function (k) { var kr = rowOf(k.id); if (kr) kr.classList.add('just-done'); });
        }
        r.querySelector('.check').focus({ preventScroll: true });
      }
    } else if (act === 'start') {
      toggleTimer(t); render();
    } else if (act === 'cd') {
      toggleCdMenu(t, b);
    } else if (act === 'sub') {
      addParent = t.id; render(); addInput.focus();
    } else if (act === 'del') {
      removeTask(t); render();
    }
  });

  list.addEventListener('dblclick', function (e) {
    var ti = e.target.closest('.title');
    if (ti) beginEdit(ti.closest('.row').dataset.id);
  });
  list.addEventListener('keydown', function (e) {
    if (e.key === 'F2' && e.target.classList.contains('check')) {
      e.preventDefault();
      beginEdit(e.target.closest('.row').dataset.id);
    }
  });

  function beginEdit(id) {
    var t = byId(id), row = rowOf(id);
    if (!t || !row) return;
    var input = el('input', 'edit');
    input.type = 'text';
    input.maxLength = 500;
    input.value = t.title;
    input.setAttribute('aria-label', '修改待办');
    row.querySelector('.title').replaceWith(input);
    input.focus();
    input.select();
    var closed = false;
    function close(commit, then) {
      if (closed) return;
      closed = true;
      if (commit) rename(t, input.value.trim());
      if (then) then();
      render();
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); close(true); }
      else if (e.key === 'Escape') { e.stopPropagation(); close(false); }
      else if (e.key === 'Tab') {
        e.preventDefault();
        var back = e.shiftKey;
        close(true, function () { if (back) outdent(t); else indent(t); });
      }
    });
    input.addEventListener('blur', function () { close(true); });
  }

  /* 按住序号拖动排序：顶层之间互换（子项跟着走），子项只在同一个父项里换 */
  list.addEventListener('pointerdown', function (e) {
    var num = e.target.closest('.num');
    if (!num || e.button !== 0) return;
    var row = num.closest('.row');
    var t = byId(row.dataset.id);
    if (!t) return;
    var isChild = !!t.parent_id;
    var unit = isChild ? row : row.closest('.group');
    var units = Array.prototype.slice.call(isChild
      ? unit.parentElement.querySelectorAll(':scope > .row.child')
      : list.querySelectorAll(':scope > .group'));
    var y0 = e.clientY, target = null, line = null, active = false;

    try { num.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }

    function move(ev) {
      if (!active) {
        if (Math.abs(ev.clientY - y0) < 5) return;
        active = true; dragging = true;
        unit.classList.add('dragging');
        list.classList.add('sorting');
        line = el('div', 'drop-line');
        list.appendChild(line);
      }
      var idx = units.length;
      for (var i = 0; i < units.length; i++) {
        var r = units[i].getBoundingClientRect();
        if (ev.clientY < r.top + r.height / 2) { idx = i; break; }
      }
      target = idx;
      var edge = idx < units.length
        ? units[idx].getBoundingClientRect().top
        : units[units.length - 1].getBoundingClientRect().bottom;
      line.style.top = (edge - list.getBoundingClientRect().top + list.scrollTop) + 'px';
      line.style.left = isChild ? '34px' : '12px';
    }
    function up() {
      num.removeEventListener('pointermove', move);
      num.removeEventListener('pointerup', up);
      num.removeEventListener('pointercancel', up);
      if (!active) return;
      dragging = false;
      // 落点前后是哪两行（顶层取每组的第一行），新的位次排在它们之间。
      // 清单的显示顺序可能和手动顺序不同，所以按屏幕上挨着的两条来定，不按位次号
      function side(k) {
        if (k < 0 || k >= units.length) return null;
        return byId(units[k].querySelector('.row').dataset.id);
      }
      var my = units.indexOf(unit);
      var prev = side(target - 1), next = side(target);
      if (target !== my && target !== my + 1 && prev !== t && next !== t &&
          !(prev === side(my - 1) && next === side(my + 1))) {
        var order = prev && next ? (prev.sort_order + next.sort_order) / 2
          : prev ? prev.sort_order + 1
          : next ? next.sort_order - 1 : t.sort_order;
        patch(t, { sort_order: order });
      }
      list.classList.remove('sorting');
      render();
      if (!hovering) scheduleCollapse(500);
    }
    num.addEventListener('pointermove', move);
    num.addEventListener('pointerup', up);
    num.addEventListener('pointercancel', up);
  });

  /* ================= 添加 ================= */

  addForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = addInput.value.trim();
    if (!v) return;
    var parsed = parseTarget(v);
    if (!parsed.title) return;
    var t = addTask(parsed.title, addParent, parsed.ms);
    addInput.value = '';
    render();
    var r = rowOf(t.id);
    if (r) r.scrollIntoView({ block: 'nearest' });
  });

  addInput.addEventListener('keydown', function (e) {
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) addParent = null;
      else if (!addParent) { var ts = tops(); if (ts.length) addParent = ts[ts.length - 1].id; }
      renderAdd();
    } else if (e.key === 'Backspace' && !addInput.value && addParent) {
      addParent = null; renderAdd();
    } else if (e.key === 'Escape' && addInput.value) {
      e.stopPropagation();
      addInput.value = '';
    }
  });

  addInput.addEventListener('input', function () {
    var p = parseTarget(addInput.value.trim());
    addHint.textContent = p.ms ? '目标 ' + fmtShort(p.ms) + '，开始后倒计时'
      : (addParent ? 'Shift+Tab 回到顶层' : (tops().length ? 'Tab 改为子项' : ''));
  });

  /* 右键：在鼠标位置弹出菜单（程序坞图标开关、退出）；系统自带的文字菜单一律挡掉，粘贴用 ⌘V */
  document.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    if (isTauri && T.core && typeof T.core.invoke === 'function') T.core.invoke('popup_menu');
  });

  /* ================= 标题栏按钮 ================= */

  btnHistory.addEventListener('click', function () {
    view = view === 'history' ? 'list' : 'history';
    hideToast();
    render();
  });

  btnPin.addEventListener('click', function () {
    pinned = !pinned;
    btnPin.setAttribute('aria-pressed', pinned ? 'true' : 'false');
    btnPin.title = pinned ? '取消保持展开' : '保持展开';
    save(function () { return store.setSetting('pinned', pinned ? '1' : '0'); });
  });

  /* 近 7 天完成的事项（复制和存 Obsidian 共用） */
  function weekItems() {
    var since = startOfToday(); since.setDate(since.getDate() - 6);
    return finished().filter(function (t) { return new Date(t.completed_at) >= since; });
  }
  function weekLines(items) {
    var lines = [], lastKey = null;
    items.forEach(function (t) {
      var key = dayKey(t.completed_at);
      if (key !== lastKey) {
        if (lastKey) lines.push('');
        var p = key.split('-').map(Number);
        lines.push('## ' + key + ' ' + WEEK[new Date(p[0], p[1] - 1, p[2]).getDay()]);
        var dw = dayWork(new Date(p[0], p[1] - 1, p[2]));
        if (dw) lines.push('> 专注 ' + fmtDur(dw));
        lastKey = key;
      }
      var ms = durationOf(t), n = sessionCounts[t.id] || 0;
      lines.push('- ' + fullTitle(t) + '（' + spanText(t) +
        (ms == null ? '' : '，用时 ' + fmtDur(ms) + (n > 1 ? '，分 ' + n + ' 段' : '')) + '）');
    });
    return lines;
  }

  /* 把这几天的记录并进库里那一篇文档：一篇文档、每天一个 "## 日期" 小节，新日期在前；
     同一天再次保存就覆盖那一天的，其他日期原样保留。 */
  function mergeObsidianDoc(old, lines) {
    var HEAD = '# YY Todo 完成记录\n\n' +
      '> 由 YY Todo 自动写入。同一天再次保存会覆盖当天的记录，其他日期保留。\n\n';
    var sections = {};
    function eat(text) {
      var cur = null, buf = [];
      String(text || '').split('\n').forEach(function (ln) {
        var m = /^## (\d{4}-\d{2}-\d{2})/.exec(ln);
        if (m) {
          if (cur) sections[cur] = buf.join('\n');
          cur = m[1]; buf = [ln];
        } else if (cur) buf.push(ln);
      });
      if (cur) sections[cur] = buf.join('\n');
    }
    eat(old);
    eat(lines.join('\n'));
    var keys = Object.keys(sections).sort().reverse();
    return HEAD + keys.map(function (k) { return sections[k].replace(/\n+$/, ''); }).join('\n\n') + '\n';
  }

  async function saveToObsidian() {
    var items = weekItems();
    if (!items.length) { toast('近 7 天没有完成的事项'); return; }
    try {
      var old = await T.core.invoke('obsidian_read');
      var path = await T.core.invoke('obsidian_write', { content: mergeObsidianDoc(old, weekLines(items)) });
      var name = String(path).split('/').pop();
      toast('已存到 Obsidian：' + name + '（' + items.length + ' 条）');
    } catch (err) {
      toast('没存成功：' + (err && err.message ? err.message : err));
    }
  }
  btnObsidian.addEventListener('click', saveToObsidian);

  /* Obsidian 换个地方存：手动改过以后才出现「恢复默认」 */
  function paintObsidianPath(info) {
    $('btnObsidianReset').hidden = !info.custom;
  }
  async function refreshObsidianPath() {
    if (!isTauri) return;
    try { paintObsidianPath(await T.core.invoke('obsidian_where')); }
    catch (err) { console.error(err); }
  }
  $('btnObsidianWhere').addEventListener('click', async function () {
    try {
      // 取消的话返回 null，什么都不变
      if (await T.core.invoke('obsidian_pick')) await refreshObsidianPath();
    } catch (err) { toast('没能打开保存对话框：' + (err && err.message ? err.message : err)); }
  });
  $('btnObsidianReset').addEventListener('click', async function () {
    try {
      paintObsidianPath(await T.core.invoke('obsidian_reset'));
      toast('已恢复默认：自动存到当前打开的 Obsidian 库');
    } catch (err) { console.error(err); }
  });

  btnCopy.addEventListener('click', async function () {
    var items = weekItems();
    if (!items.length) { toast('近 7 天没有完成的事项'); return; }
    var text = weekLines(items).join('\n') + '\n';
    var ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
      var ta = el('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch (e2) { /* ignore */ }
      ta.remove();
    }
    toast(ok ? '已复制 ' + items.length + ' 条，Markdown 格式' : '复制失败，系统没有允许访问剪贴板');
  });

  if (win) {
    btnQuit.hidden = false;
    btnQuit.addEventListener('click', async function () {
      if (running()) beat(true);         // 记下关闭时刻，下次启动时计时就停在这里
      await queue;                       // 等最后一次写入落盘
      try { await win.close(); } catch (e) { try { await win.destroy(); } catch (e2) { console.error(e2); } }
    });
  }

  /* ================= 提示条 ================= */

  var toastTimer = null;
  function hideToast() {
    clearTimeout(toastTimer);
    if (toastEl.hidden) return;
    toastEl.hidden = true;
    layout();
  }
  function toast(text, actionLabel, onAction) {
    toastText.textContent = text;
    toastAction.hidden = !actionLabel;
    toastAction.textContent = actionLabel || '';
    toastAction.onclick = actionLabel ? function () { hideToast(); onAction(); } : null;
    toastEl.hidden = false;
    layout();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, actionLabel ? 6000 : 3000);
  }

  /* ================= 启动 ================= */

  island.classList.add('no-anim');
  try {
    await store.init();
    tasks = await store.loadTasks();
    tasks.forEach(function (t) { t.worked_ms = Number(t.worked_ms) || 0; });
    pinned = (await store.getSetting('pinned')) === '1';
    sessionCounts = await store.countSessions();
    sessions = await store.loadSessions();
    var hb = await store.getSetting('heartbeat');
  } catch (err) {
    console.error(err);
    $('capCurrent').textContent = '数据库打不开';
    capsule.title = String(err && err.message ? err.message : err);
    layout();
    return;
  }
  btnPin.setAttribute('aria-pressed', pinned ? 'true' : 'false');
  if (pinned) btnPin.title = '取消保持展开';

  if (win) {
    // 恢复上次拖到的位置（只在这个位置还落在某块屏幕里时）
    try {
      var saved = await store.getSetting('pos');
      if (saved) {
        var xy = saved.split(',').map(Number);
        var ok = true;
        try {
          var mons = await T.window.availableMonitors();
          ok = mons.some(function (m) {
            return xy[0] >= m.position.x - 20 && xy[0] < m.position.x + m.size.width - 60 &&
                   xy[1] >= m.position.y - 20 && xy[1] < m.position.y + m.size.height - 30;
          });
        } catch (e) { /* 查不到屏幕信息就照原样恢复 */ }
        if (ok && isFinite(xy[0]) && isFinite(xy[1])) await win.setPosition(new DPI.PhysicalPosition(xy[0], xy[1]));
      }
    } catch (e) { console.error(e); }
    var posTimer = null;
    try {
      win.onMoved(function (ev) {
        var p = ev.payload;
        clearTimeout(posTimer);
        posTimer = setTimeout(function () {
          save(function () { return store.setSetting('pos', p.x + ',' + p.y); });
        }, 400);
      });
    } catch (e) { console.error(e); }
  }

  /* 上次关闭（或崩溃、关机）时还有计时在跑：
     最后一次心跳在 5 分钟内就接着计，否则停在最后一次心跳；没有心跳记录就停在这一段开始的时刻 */
  var stale = running();
  if (stale) {
    var hbTime = hb ? new Date(hb).getTime() : NaN;
    if (!(Date.now() - hbTime <= GAP)) {
      var stopAt = isFinite(hbTime) && hbTime > new Date(stale.running_since).getTime() ? hb : stale.running_since;
      tasks.forEach(function (t) { if (t.running_since) pauseTimer(t, 'app-closed', stopAt); });
      var stales = runningAll();
      setTimeout(function () {
        toast((stales.length > 1 ? stales.length + ' 项计时（最早是「' + short(stale.title) + '」）' : '「' + short(stale.title) + '」的计时') +
          '已停在 ' + fmtStamp(stopAt) + '，程序那之后没在运行');
      }, 600);
    } else {
      ensureTicker();
    }
  }

  archiveOld();
  if (pinned) {
    expanded = true;
    island.classList.add('expanded');
    island.classList.remove('collapsed');
    capsule.setAttribute('aria-expanded', 'true');
    panel.removeAttribute('inert');
  }
  render();
  requestAnimationFrame(function () {
    requestAnimationFrame(function () { island.classList.remove('no-anim'); });
  });

  // 过了零点，把前一天完成的收进历史
  setInterval(function () { if (archiveOld()) render(); }, 10 * 60 * 1000);

  /* ===== Mac 版增量：托盘图标 / Option+空格 快捷键呼出 =====
     壳层（src-tauri/src/lib.rs）发来两种事件：
       island://open   —— YY Todo 之前没有焦点：展开面板，光标落到输入框，直接就能记一条
       island://toggle —— YY Todo 已经是焦点（比如正在面板里）：切换展开 / 收起 */
  if (isTauri && T.event && typeof T.event.listen === 'function') {
    T.event.listen('island://open', function () {
      setExpanded(true);
      if (view === 'list' && !addInput.hidden) addInput.focus({ preventScroll: true });
    });
    T.event.listen('island://toggle', function () {
      setExpanded(!expanded);
    });
    // 托盘菜单“把近 7 天完成记录存到 Obsidian”：展开到历史页，存完提示，几秒后自动收起
    T.event.listen('island://save-obsidian', function () {
      setExpanded(true);
      view = 'history'; render();
      saveToObsidian();
      setTimeout(function () { if (expanded && !pinned && !hovering && !dragging) setExpanded(false); }, 4000);
    });
  }
})();
