/* ═══════════════════════════════════════════════════════
   DB9 · SQL 历史记录与收藏
   - 历史：最近 N 条执行过的 SQL（环形缓冲），落 userData/sql-history.json
   - 收藏：命名保存常用 SQL，可增删列
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");

const MAX_HISTORY = 200;
let storeFile = null;
let cache = { history: [], favs: [] };

function init(userDataDir) {
  try {
    storeFile = path.join(userDataDir || require("os").tmpdir(), "sql-history.json");
  } catch (_) {
    storeFile = path.join(require("os").tmpdir(), "sql-history.json");
  }
  try {
    if (fs.existsSync(storeFile)) {
      const data = JSON.parse(fs.readFileSync(storeFile, "utf8"));
      cache.history = Array.isArray(data.history) ? data.history : [];
      cache.favs = Array.isArray(data.favs) ? data.favs : [];
    }
  } catch (_) {
    cache = { history: [], favs: [] };
  }
}

function persist() {
  try {
    if (!storeFile) return;
    fs.mkdirSync(path.dirname(storeFile), { recursive: true });
    fs.writeFileSync(storeFile, JSON.stringify(cache, null, 1), "utf8");
  } catch (_) {}
}

function normSql(sql) {
  return String(sql == null ? "" : sql).trim();
}

const SqlStore = {
  init,

  /** 记录一条 SQL 执行（成功/失败） */
  record(sql, info) {
    const q = normSql(sql);
    if (!q) return { ok: false, error: "SQL 为空" };
    const entry = {
      sql: q,
      conn: String((info && info.conn) || ""),
      kind: String((info && info.kind) || ""),
      action: String((info && info.action) || "query"),
      ok: info && info.ok === false ? false : true,
      at: Date.now(),
    };
    // 与最后一条完全相同（1 分钟内）→ 去重不累加
    const last = cache.history[0];
    if (last && last.sql === q && last.conn === entry.conn && Date.now() - last.at < 60000) {
      last.at = Date.now();
      last.ok = entry.ok;
      persist();
      return { ok: true, dedup: true };
    }
    cache.history.unshift(entry);
    if (cache.history.length > MAX_HISTORY) cache.history.length = MAX_HISTORY;
    persist();
    return { ok: true, entry };
  },

  /** 历史列表 */
  listHistory(limit) {
    const n = Math.max(1, Math.min(Number(limit) || 50, MAX_HISTORY));
    return { ok: true, items: cache.history.slice(0, n), count: Math.min(cache.history.length, n), total: cache.history.length };
  },

  clearHistory() {
    const n = cache.history.length;
    cache.history = [];
    persist();
    return { ok: true, cleared: n };
  },

  /** 添加收藏 */
  addFav(name, sql) {
    const q = normSql(sql);
    const n = String(name || "").trim();
    if (!q) return { ok: false, error: "SQL 为空" };
    const label = n || q.slice(0, 30);
    const exist = cache.favs.findIndex((f) => f.name === label);
    const item = { name: label, sql: q, at: Date.now() };
    if (exist >= 0) cache.favs[exist] = item;
    else cache.favs.unshift(item);
    persist();
    return { ok: true, item, updated: exist >= 0 };
  },

  listFavs() {
    return { ok: true, items: cache.favs.slice(), count: cache.favs.length };
  },

  delFav(name) {
    const n = String(name || "").trim();
    const i = cache.favs.findIndex((f) => f.name === n);
    if (i < 0) return { ok: false, error: `收藏「${n}」不存在` };
    const item = cache.favs.splice(i, 1)[0];
    persist();
    return { ok: true, item };
  },
};

module.exports = { SqlStore };
