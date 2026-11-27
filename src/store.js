/*
 * 存储层。两个后端，接口相同：
 *   - sqlite：桌面应用里用，经 tauri-plugin-sql 写入 ~/Library/Application Support/com.yytodo.mac/todo.db
 *   - local ：直接用浏览器打开 index.html 预览时用，写 localStorage
 *
 * 表结构：
 *   tasks          每条待办一行，带创建 / 首次开始 / 完成 / 归档 / 删除时间（UTC ISO 字符串），
 *                  以及计时：worked_ms 已累计的毫秒数，running_since 正在计时的这一段从何时开始
 *   task_sessions  每一段计时一行（开始、结束），暂停再继续就是新的一段
 *   task_events    操作流水，每次创建、开始、暂停、继续、完成、取消完成、改名、移动、删除、归档各记一行
 *   settings     窗口位置、是否保持展开等
 */
(function () {
  'use strict';

  var T = window.__TAURI__;
  var COLS = ['id', 'parent_id', 'title', 'sort_order', 'created_at',
              'started_at', 'completed_at', 'archived_at', 'deleted_at',
              'worked_ms', 'running_since', 'countdown_ms'];

  var SCHEMA = [
    'CREATE TABLE IF NOT EXISTS tasks (' +
      'id TEXT PRIMARY KEY, ' +
      'parent_id TEXT, ' +
      'title TEXT NOT NULL, ' +
      'sort_order REAL NOT NULL, ' +
      'created_at TEXT NOT NULL, ' +
      'started_at TEXT, ' +
      'completed_at TEXT, ' +
      'archived_at TEXT, ' +
      'deleted_at TEXT, ' +
      'worked_ms REAL NOT NULL DEFAULT 0, ' +
      'running_since TEXT, ' +
      'countdown_ms REAL)',
    'CREATE TABLE IF NOT EXISTS task_events (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, ' +
      'task_id TEXT NOT NULL, ' +
      'type TEXT NOT NULL, ' +
      'at TEXT NOT NULL, ' +
      'detail TEXT)',
    'CREATE INDEX IF NOT EXISTS idx_events_task ON task_events (task_id)',
    'CREATE TABLE IF NOT EXISTS task_sessions (' +
      'id INTEGER PRIMARY KEY AUTOINCREMENT, ' +
      'task_id TEXT NOT NULL, ' +
      'started_at TEXT NOT NULL, ' +
      'ended_at TEXT)',
    'CREATE INDEX IF NOT EXISTS idx_sessions_task ON task_sessions (task_id)',
    'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)'
  ];

  /* ---------- SQLite（Tauri） ---------- */

  function openDb(path) {
    // 官方全局 API：window.__TAURI__.sql 就是 Database 类
    var D = T.sql && (typeof T.sql.load === 'function' ? T.sql : T.sql.default);
    if (D && typeof D.load === 'function') return D.load(path);
    // 兜底：直接调插件命令
    var invoke = T.core.invoke;
    return invoke('plugin:sql|load', { db: path }).then(function (p) {
      return {
        execute: function (query, values) {
          return invoke('plugin:sql|execute', { db: p, query: query, values: values || [] });
        },
        select: function (query, values) {
          return invoke('plugin:sql|select', { db: p, query: query, values: values || [] });
        }
      };
    });
  }

  function sqliteBackend() {
    var db;
    var placeholders = COLS.map(function (_, i) { return '$' + (i + 1); }).join(', ');

    /* 第一版的数据库没有计时字段：补上，并把旧的“开始→完成”换算成一段计时 */
    async function migrate() {
      var have = (await db.select('PRAGMA table_info(tasks)', [])).map(function (r) { return r.name; });
      if (have.indexOf('worked_ms') < 0) {
        await db.execute('ALTER TABLE tasks ADD COLUMN worked_ms REAL NOT NULL DEFAULT 0', []);
        await db.execute('UPDATE tasks SET worked_ms = max(0, round((julianday(completed_at) - julianday(started_at)) * 86400000)) ' +
          'WHERE started_at IS NOT NULL AND completed_at IS NOT NULL', []);
        await db.execute('INSERT INTO task_sessions (task_id, started_at, ended_at) ' +
          'SELECT id, started_at, completed_at FROM tasks WHERE started_at IS NOT NULL AND completed_at IS NOT NULL', []);
      }
      if (have.indexOf('running_since') < 0) {
        await db.execute('ALTER TABLE tasks ADD COLUMN running_since TEXT', []);
        await db.execute('UPDATE tasks SET running_since = started_at ' +
          'WHERE started_at IS NOT NULL AND completed_at IS NULL AND deleted_at IS NULL', []);
        await db.execute('INSERT INTO task_sessions (task_id, started_at) ' +
          'SELECT id, running_since FROM tasks WHERE running_since IS NOT NULL', []);
      }
      // Mac 版：目标时长（毫秒），计时按它倒计时；NULL 表示不限时
      if (have.indexOf('countdown_ms') < 0) {
        await db.execute('ALTER TABLE tasks ADD COLUMN countdown_ms REAL', []);
      }
    }
    return {
      kind: 'sqlite',
      init: async function () {
        db = await openDb('sqlite:todo.db');
        for (var i = 0; i < SCHEMA.length; i++) await db.execute(SCHEMA[i], []);
        await migrate();
      },
      loadTasks: function () {
        return db.select('SELECT ' + COLS.join(', ') +
          ' FROM tasks WHERE deleted_at IS NULL ORDER BY sort_order', []);
      },
      insertTask: function (t) {
        return db.execute('INSERT INTO tasks (' + COLS.join(', ') + ') VALUES (' + placeholders + ')',
          COLS.map(function (c) { return t[c] == null ? null : t[c]; }));
      },
      updateTask: function (id, fields) {
        var keys = Object.keys(fields).filter(function (k) { return k !== 'id' && COLS.indexOf(k) >= 0; });
        if (!keys.length) return Promise.resolve();
        var set = keys.map(function (k, i) { return k + ' = $' + (i + 1); }).join(', ');
        var vals = keys.map(function (k) { return fields[k] == null ? null : fields[k]; });
        vals.push(id);
        return db.execute('UPDATE tasks SET ' + set + ' WHERE id = $' + vals.length, vals);
      },
      addEvent: function (taskId, type, at, detail) {
        return db.execute('INSERT INTO task_events (task_id, type, at, detail) VALUES ($1, $2, $3, $4)',
          [taskId, type, at, detail == null ? null : String(detail)]);
      },
      openSession: function (taskId, at) {
        return db.execute('INSERT INTO task_sessions (task_id, started_at) VALUES ($1, $2)', [taskId, at]);
      },
      closeSession: function (taskId, at) {
        return db.execute('UPDATE task_sessions SET ended_at = $1 WHERE task_id = $2 AND ended_at IS NULL', [at, taskId]);
      },
      countSessions: async function () {
        var rows = await db.select('SELECT task_id, COUNT(*) AS n FROM task_sessions GROUP BY task_id', []);
        var out = {};
        rows.forEach(function (r) { out[r.task_id] = Number(r.n); });
        return out;
      },
      loadSessions: function () {
        return db.select('SELECT task_id, started_at, ended_at FROM task_sessions', []);
      },
      getSetting: async function (key) {
        var rows = await db.select('SELECT value FROM settings WHERE key = $1', [key]);
        return rows.length ? rows[0].value : null;
      },
      setSetting: function (key, value) {
        return db.execute('INSERT INTO settings (key, value) VALUES ($1, $2) ' +
          'ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, String(value)]);
      }
    };
  }

  /* ---------- localStorage（浏览器预览） ---------- */

  function localBackend() {
    var KEY = 'island-todo-preview';
    var data = { tasks: [], events: [], sessions: [], settings: {} };
    function flush() {
      try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* 存不了就只留在内存里 */ }
    }
    function seed() {
      var now = Date.now();
      function iso(minAgo) { return new Date(now - minAgo * 60000).toISOString(); }
      function mk(id, parent, title, order, createdAgo, doneAgo, startedAgo) {
        var t = { id: id, parent_id: parent, title: title, sort_order: order,
                  created_at: iso(createdAgo),
                  started_at: startedAgo == null ? null : iso(startedAgo),
                  completed_at: doneAgo == null ? null : iso(doneAgo),
                  archived_at: null, deleted_at: null, worked_ms: 0, running_since: null };
        if (t.started_at) {
          if (t.completed_at) t.worked_ms = (startedAgo - doneAgo) * 60000;
          else t.running_since = t.started_at;
          data.sessions.push({ task_id: id, started_at: t.started_at, ended_at: t.completed_at });
        }
        return t;
      }
      data.tasks = [
        mk('demo1', null, '点左边的圆圈，完成一条待办', 1, 200, null, null),
        mk('demo2', null, '双击文字可以改内容', 2, 190, 40, 120),
        mk('demo3', null, '带子项的待办', 3, 180, null, null),
        mk('demo4', 'demo3', '行右侧的 ▶ 开始计时，⏸ 暂停', 1, 170, null, 15),
        mk('demo5', 'demo3', '按住序号上下拖动可以排序', 2, 160, null, null),
        mk('demo6', null, '点“历史”看每条是什么时候记下、什么时候完成的', 4, 150, null, null)
      ];
      data.settings.heartbeat = new Date(now).toISOString();
    }
    return {
      kind: 'local',
      init: async function () {
        var raw = null;
        try { raw = localStorage.getItem(KEY); } catch (e) { /* ignore */ }
        if (raw) {
          try { data = JSON.parse(raw); } catch (e) { raw = null; }
        }
        if (!raw) { data = { tasks: [], events: [], sessions: [], settings: {} }; seed(); flush(); }
        if (!data.sessions) {   // 第一版预览留下的数据
          data.sessions = [];
          data.tasks.forEach(function (t) {
            if (t.worked_ms == null) t.worked_ms = 0;
            if (t.running_since === undefined) t.running_since = null;
            if (t.countdown_ms === undefined) t.countdown_ms = null;
            if (!t.started_at) return;
            if (t.completed_at) t.worked_ms = Math.max(0, new Date(t.completed_at) - new Date(t.started_at));
            else if (!t.deleted_at) t.running_since = t.started_at;
            data.sessions.push({ task_id: t.id, started_at: t.started_at, ended_at: t.completed_at || null });
          });
          flush();
        }
      },
      loadTasks: async function () {
        return data.tasks.filter(function (t) { return !t.deleted_at; })
          .map(function (t) { return Object.assign({}, t); })
          .sort(function (a, b) { return a.sort_order - b.sort_order; });
      },
      insertTask: async function (t) { data.tasks.push(Object.assign({}, t)); flush(); },
      updateTask: async function (id, fields) {
        var t = data.tasks.find(function (x) { return x.id === id; });
        if (t) { Object.assign(t, fields); flush(); }
      },
      addEvent: async function (taskId, type, at, detail) {
        data.events.push({ task_id: taskId, type: type, at: at, detail: detail == null ? null : String(detail) });
        flush();
      },
      openSession: async function (taskId, at) {
        data.sessions.push({ task_id: taskId, started_at: at, ended_at: null }); flush();
      },
      closeSession: async function (taskId, at) {
        data.sessions.forEach(function (x) { if (x.task_id === taskId && !x.ended_at) x.ended_at = at; });
        flush();
      },
      countSessions: async function () {
        var out = {};
        data.sessions.forEach(function (x) { out[x.task_id] = (out[x.task_id] || 0) + 1; });
        return out;
      },
      loadSessions: async function () {
        return data.sessions.map(function (x) { return Object.assign({}, x); });
      },
      getSetting: async function (key) {
        return Object.prototype.hasOwnProperty.call(data.settings, key) ? data.settings[key] : null;
      },
      setSetting: async function (key, value) { data.settings[key] = String(value); flush(); }
    };
  }

  window.IslandStore = T ? sqliteBackend() : localBackend();
})();
