/* ═══════════════════════════════════════════════════════
   DB1 · 数据库连接引擎（MySQL / SQLServer / Oracle / PostgreSQL / SQLite）
   - 句柄表：dbConns → { kind, client, cfg }
   - 显性传参：connect 的 var 建句柄，后续命令 conn 查句柄
   - 驱动全 JS（Oracle thin 模式，免 Instant Client）
   ═══════════════════════════════════════════════════════ */
const path = require("path");
const fs = require("fs");

const dbConns = new Map(); // name → { kind, client, cfg }

const DB_TYPES = ["mysql", "sqlserver", "oracle", "postgresql", "sqlite"];
const TYPE_LABEL = {
  mysql: "MySQL",
  sqlserver: "SQL Server",
  oracle: "Oracle",
  postgresql: "PostgreSQL",
  sqlite: "SQLite",
};

function normType(t) {
  const s = String(t || "mysql").toLowerCase().trim();
  const map = {
    mysql: "mysql", "mysql2": "mysql",
    sqlserver: "sqlserver", mssql: "sqlserver", "sql server": "sqlserver", "ms sql": "sqlserver",
    oracle: "oracle",
    postgresql: "postgresql", postgres: "postgresql", pg: "postgresql",
    sqlite: "sqlite", sqlite3: "sqlite",
  };
  return map[s] || "";
}

/** 智能 SQL 拆分：按 ; 切，跳过字符串/注释内的分号；也接受 JSON 数组 */
function splitSql(sqls) {
  if (sqls == null) return [];
  if (Array.isArray(sqls)) return sqls.map((s) => String(s).trim()).filter(Boolean);
  const t = String(sqls).trim();
  if (!t) return [];
  if (t.startsWith("[")) {
    try {
      const arr = JSON.parse(t);
      if (Array.isArray(arr)) return arr.map((s) => String(s).trim()).filter(Boolean);
    } catch (_) {}
  }
  const out = [];
  let cur = "";
  let inS = false, inD = false, inLine = false, inBlock = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    const nx = t[i + 1];
    if (inLine) {
      if (ch === "\n") inLine = false;
      cur += ch;
      continue;
    }
    if (inBlock) {
      if (ch === "*" && nx === "/") { inBlock = false; cur += "*/"; i++; continue; }
      cur += ch;
      continue;
    }
    if (!inS && !inD) {
      if (ch === "-" && nx === "-") { inLine = true; cur += "--"; i++; continue; }
      if (ch === "#" ) { inLine = true; cur += ch; continue; }
      if (ch === "/" && nx === "*") { inBlock = true; cur += "/*"; i++; continue; }
      if (ch === ";") {
        const stmt = cur.trim();
        if (stmt) out.push(stmt);
        cur = "";
        continue;
      }
    }
    if (ch === "'" && !inD) {
      // '' 转义
      if (inS && nx === "'") { cur += "''"; i++; continue; }
      inS = !inS;
      cur += ch;
      continue;
    }
    if (ch === '"' && !inS) {
      if (inD && nx === '"') { cur += '""'; i++; continue; }
      inD = !inD;
      cur += ch;
      continue;
    }
    cur += ch;
  }
  const tail = cur.trim();
  if (tail) out.push(tail);
  return out;
}

/** 各驱动的事务控制语句 */
function txBegin(kind) {
  return kind === "sqlserver" ? "BEGIN TRAN" : "BEGIN";
}
function txCommit(kind) {
  return kind === "sqlserver" ? "COMMIT TRAN" : "COMMIT";
}
function txRollback(kind) {
  return kind === "sqlserver" ? "ROLLBACK TRAN" : "ROLLBACK";
}
function typeDefaults(t) {
  switch (normType(t)) {
    case "mysql": return { port: 3306, host: "localhost", charset: "utf8mb4" };
    case "sqlserver": return { port: 1433, host: ".", instanceName: "", auth: "sql" };
    case "oracle": return { port: 1521, host: "localhost", mode: "service", service: "orcl", role: "NORMAL" };
    case "postgresql": return { port: 5432, host: "localhost", schema: "public", ssl: false };
    case "sqlite": return { file: "", readOnly: false };
    default: return {};
  }
}

function requiredFields(t) {
  switch (normType(t)) {
    case "mysql": return ["host", "user"];
    case "sqlserver": return ["host", "user"];
    case "oracle": return ["host", "user", "password"];
    case "postgresql": return ["host", "user"];
    case "sqlite": return ["file"];
    default: return ["host", "user"];
  }
}

/** 构建驱动连接配置（含默认值补齐） */
function buildCfg(cfg) {
  const c = cfg || {};
  const dbType = normType(c.dbType);
  if (!dbType) return { ok: false, error: "不支持的数据库类型: " + c.dbType };
  const d = typeDefaults(dbType);
  const out = {
    dbType,
    host: String(c.host != null && c.host !== "" ? c.host : d.host || "localhost"),
    port: Number(c.port) || d.port || 0,
    user: String(c.user || ""),
    password: String(c.password != null ? c.password : ""),
    database: String(c.database || c.db || ""),
    // sqlserver
    instanceName: String(c.instanceName || ""),
    auth: String(c.auth || "sql"), // sql | windows
    // oracle
    mode: String(c.mode || "service"), // service | sid
    service: String(c.service || c.sid || "orcl"),
    role: String(c.role || "NORMAL"),
    // postgresql
    schema: String(c.schema || "public"),
    ssl: c.ssl === true || c.ssl === "true",
    // sqlite
    file: String(c.file || c.path || ""),
    readOnly: c.readOnly === true || c.readOnly === "true",
    // 通用
    charset: String(c.charset || d.charset || "utf8mb4"),
    // DB5 · 超时/重试
    timeout: Number(c.timeout) > 0 ? Number(c.timeout) : 30000,
    retry: c.retry != null && c.retry !== "" ? Math.max(0, Number(c.retry) || 0) : 1,
  };
  for (const k of requiredFields(dbType)) {
    if (!String(out[k] || "").trim()) {
      return { ok: false, error: `缺少必填项：${k}（${TYPE_LABEL[dbType]}）` };
    }
  }
  if (dbType === "sqlite" && out.file) {
    // 父目录存在性
    try {
      const dir = path.dirname(path.resolve(out.file));
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    } catch (_) {}
  }
  return { ok: true, cfg: out };
}

/** Oracle 连接串：host:port/service 或 host:port:sid */
function oracleConnectString(c) {
  return c.mode === "sid"
    ? `${c.host}:${c.port}:${c.service}`
    : `${c.host}:${c.port}/${c.service}`;
}

/** 按类型创建连接（返回 { client, kind } 或 throw） */
async function createClient(cfg) {
  const t = cfg.dbType;
  if (t === "mysql") {
    const mysql = require("mysql2/promise");
    // 连接池：并发安全 + 断线自愈
    const client = mysql.createPool({
      host: cfg.host, port: cfg.port, user: cfg.user,
      password: cfg.password, database: cfg.database || undefined,
      charset: cfg.charset, connectTimeout: 15000,
      connectionLimit: 5, waitForConnections: true,
    });
    return { client, kind: "mysql", pooled: true };
  }
  if (t === "sqlserver") {
    const sql = require("mssql");
    const conf = {
      server: cfg.host,
      user: cfg.auth === "windows" ? undefined : cfg.user,
      password: cfg.auth === "windows" ? undefined : cfg.password,
      database: cfg.database || undefined,
      port: cfg.port || 1433,
      connectionTimeout: 15000,
      requestTimeout: cfg.timeout || 60000,
      pool: { max: 5 },
      options: {
        encrypt: false,
        trustServerCertificate: true,
        instanceName: cfg.instanceName || undefined,
        integratedSecurity: cfg.auth === "windows",
      },
    };
    const pool = await sql.connect(conf);
    return { client: pool, kind: "sqlserver", pooled: true };
  }
  if (t === "oracle") {
    const oracledb = require("oracledb");
    try { oracledb.initOracleClient(); } catch (_) { /* thin 模式（未装 Instant Client） */ }
    oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
    const client = await oracledb.getConnection({
      user: cfg.user,
      password: cfg.password,
      connectString: oracleConnectString(cfg),
    });
    return { client, kind: "oracle" };
  }
  if (t === "postgresql") {
    const { Pool } = require("pg");
    const client = new Pool({
      host: cfg.host, port: cfg.port, user: cfg.user,
      password: cfg.password, database: cfg.database || undefined,
      ssl: cfg.ssl ? { rejectUnauthorized: false } : false,
      connectionTimeoutMillis: 15000,
      max: 5,
    });
    return { client, kind: "postgresql", pooled: true };
  }
  if (t === "sqlite") {
    // 纯 WASM 免编译（better-sqlite3 原生二进制在 Electron 下 ABI 崩溃）
    const { Database } = require("node-sqlite3-wasm");
    const client = new Database(cfg.file, { readOnly: !!cfg.readOnly });
    return { client, kind: "sqlite" };
  }
  throw new Error("不支持的数据库类型: " + t);
}

/** 关闭驱动连接（按类型） */
async function closeClient(ent) {
  if (!ent || !ent.client) return;
  try {
    // 事务中的独占连接先释放（回滚防悬挂）
    if (ent.txClient) {
      try {
        if (ent.kind === "mysql" || ent.kind === "postgresql") await ent.txClient.query("ROLLBACK");
      } catch (_) {}
      try {
        if (ent.kind === "mysql") ent.txClient.release();
        else if (ent.kind === "postgresql") ent.txClient.release();
        else if (ent.kind === "sqlserver") await ent.txClient.rollback();
      } catch (_) {}
      ent.txClient = null;
      ent.txActive = false;
    }
    if (ent.kind === "mysql") await ent.client.end();
    else if (ent.kind === "sqlserver") await ent.client.close();
    else if (ent.kind === "oracle") await ent.client.close();
    else if (ent.kind === "postgresql") await ent.client.end();
    else if (ent.kind === "sqlite") ent.client.close();
  } catch (_) {}
}

/** 取事务感知的驱动调用（事务中用独占连接；否则用池/默认连接） */
function pickClient(ent) {
  return ent.txClient || ent.client;
}

/** 在正确连接上跑一条原始 SQL（返回各驱动归一结果） */
async function runSql(ent, sql, opts) {
  const kind = ent.kind;
  const o = opts || {};
  if (kind === "mysql") {
    const c = pickClient(ent);
    const [rows, fields] = await c.query(sql);
    if (Array.isArray(rows)) {
      return { list: rows, columns: (fields || []).map((f) => f.name), affectedRows: rows.length, insertId: null };
    }
    return {
      list: [], columns: [],
      affectedRows: Number((rows && rows.affectedRows) || 0),
      insertId: rows && rows.insertId ? rows.insertId : null,
    };
  }
  if (kind === "postgresql") {
    const c = pickClient(ent);
    const r = await c.query(sql);
    return {
      list: r.rows || [],
      columns: (r.fields || []).map((f) => f.name),
      affectedRows: Number(r.rowCount || 0),
      insertId: (r.rows && r.rows[0] && (r.rows[0].id != null ? r.rows[0].id : null)) || null,
    };
  }
  if (kind === "sqlserver") {
    const sqlsrv = require("mssql");
    const req = ent.txClient ? new sqlsrv.Request(ent.txClient) : ent.client.request();
    const r = await req.query(sql);
    const list = r.recordset || [];
    const rows = Array.isArray(r.rowsAffected) ? r.rowsAffected.reduce((s, n) => s + n, 0) : Number(r.rowsAffected || 0);
    return {
      list,
      columns: list.length ? Object.keys(list[0]) : [],
      affectedRows: rows,
      insertId: null,
    };
  }
  if (kind === "oracle") {
    const r = await ent.client.execute(sql, [], { autoCommit: o.autoCommit != null ? o.autoCommit : !ent.txActive });
    return {
      list: r.rows || [],
      columns: (r.metaColumns || []).map((m) => m.name),
      affectedRows: Number(r.rowsAffected || 0),
      insertId: (r.rows && r.rows[0] && (r.rows[0].id != null ? r.rows[0].id : r.rows[0].ID)) || null,
    };
  }
  if (kind === "sqlite") {
    const isRead = /^\s*(select|pragma|with|show|explain)\b/i.test(sql);
    if (isRead) {
      const stmt = ent.client.prepare(sql);
      const list = stmt.all();
      return {
        list: list.map((r) => ({ ...r })),
        columns: (stmt.columnNames || []).slice(),
        affectedRows: list.length,
        insertId: null,
      };
    }
    const r = ent.client.prepare(sql).run();
    return {
      list: [],
      columns: [],
      affectedRows: Number((r && (r.changes != null ? r.changes : r.Changes)) || 0),
      insertId: r && r.lastInsertRowid != null ? r.lastInsertRowid : null,
    };
  }
  throw new Error("不支持的连接类型: " + kind);
}

/** 瞬时错误（断线/超时）→ 可重连重试 */
function isTransient(msg) {
  return /Connection lost|ECONNRESET|ECONNREFUSED|PROTOCOL|ETIMEDOUT|Timeout|closed|terminating|no longer|Connection is closed|pool is draining/i.test(String(msg || ""));
}

/** 带超时/重试执行；连接类错误时重建客户端再试一次 */
async function withRetry(ent, fn) {
  const cfg = (ent && ent.cfg) || {};
  const retries = Math.max(0, Number(cfg.retry) || 0);
  const timeoutMs = Math.max(1000, Number(cfg.timeout) || 30000);
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const p = fn();
      const r = await Promise.race([
        p,
        new Promise((_, rej) => setTimeout(() => rej(new Error(`执行超时（${timeoutMs}ms）`)), timeoutMs)),
      ]);
      return { ok: true, value: r };
    } catch (e) {
      lastErr = e;
      const canRetry = attempt < retries && isTransient((e && e.message) || e);
      if (!canRetry) break;
      // 重建客户端（连接池整体重建）
      try {
        await closeClient(ent);
        const fresh = await createClient(ent.cfg);
        ent.client = fresh.client;
        ent.kind = fresh.kind;
        ent.pooled = fresh.pooled;
      } catch (e2) {
        return { ok: false, error: `重连失败: ${(e2 && e2.message) || e2}` };
      }
    }
  }
  return { ok: false, error: String((lastErr && lastErr.message) || lastErr) };
}

const DbEngine = {
  DB_TYPES,
  TYPE_LABEL,
  typeDefaults,
  buildCfg,

  
  /** 断开所有连接（流程结束/调试停止时自动调用） */
  disconnectAll() {
    const names = [...dbConns.keys()];
    for (const name of names) {
      this.disconnect(name);
    }
    return names.length;
  },

  /** 断开指定连接 */
  disconnect(name) {
    const ent = dbConns.get(String(name || ""));
    if (!ent) return false;
    try {
      if (ent.pool && typeof ent.pool.end === "function") ent.pool.end(() => {});
      else if (ent.pool && typeof ent.pool.close === "function") ent.pool.close(() => {});
      else if (ent.conn && typeof ent.conn.end === "function") ent.conn.end(() => {});
      else if (ent.conn && typeof ent.conn.close === "function") ent.conn.close(() => {});
    } catch (e) {}
    dbConns.delete(String(name));
    return true;
  },

  /** 创建连接（显性命名）——创建后立即验证密码（P0：mysql.createPool 惰性不验密码） */
  async connect(name, cfg) {
    const n = String(name || "").trim();
    if (!n) return { ok: false, error: "请显式指定连接变量名（var）" };
    const b = buildCfg(cfg);
    if (!b.ok) return b;
    // 1.12.209: 同名连接自动覆盖（断开旧连接后重建）
      if (dbConns.has(String(name))) {
        this.disconnect(name);
      };
    try {
      const { client, kind, pooled } = await createClient(b.cfg);
      // 验证连接（MySQL/PG 池惰性——必须实际查询才验密码）
      try {
        await runSql({ client, kind }, kind === "oracle" ? "SELECT 1 FROM DUAL" : "SELECT 1");
      } catch (ve) {
        await closeClient({ client, kind, pooled });
        return { ok: false, error: `连接失败(${TYPE_LABEL[b.cfg.dbType] || b.cfg.dbType})：${(ve && ve.message) || ve}` };
      }
      dbConns.set(n, { kind, client, cfg: b.cfg });
      return {
        ok: true, name: n, kind,
        type: TYPE_LABEL[kind] || kind,
        detail: `${TYPE_LABEL[kind]} · ${kind === "sqlite" ? b.cfg.file : b.cfg.host + ":" + b.cfg.port}`,
      };
    } catch (e) {
      return { ok: false, error: `连接失败(${TYPE_LABEL[b.cfg.dbType] || b.cfg.dbType}): ${e && e.message}` };
    }
  },

  /** 测试连接（不入句柄表） */
  async test(cfg) {
    const b = buildCfg(cfg);
    if (!b.ok) return b;
    try {
      const { client, kind } = await createClient(b.cfg);
      let version = "";
      try {
        if (kind === "mysql") {
          const [rows] = await client.query("SELECT VERSION() AS v");
          version = rows && rows[0] && rows[0].v;
        } else if (kind === "postgresql") {
          const r = await client.query("SELECT version() AS v");
          version = r.rows && r.rows[0] && r.rows[0].v;
        } else if (kind === "sqlserver") {
          const r = await client.request().query("SELECT @@VERSION AS v");
          version = r.recordset && r.recordset[0] && r.recordset[0].v;
        } else if (kind === "oracle") {
          const r = await client.execute("SELECT banner AS v FROM v$version WHERE ROWNUM=1");
          version = r.rows && r.rows[0] && (r.rows[0].v || r.rows[0].V);
        } else if (kind === "sqlite") {
          const row = client.prepare("SELECT sqlite_version() AS v").get();
          version = "SQLite " + (row && (row.v != null ? row.v : row.V));
        }
      } catch (_) {}
      await closeClient({ client, kind });
      return {
        ok: true, kind,
        type: TYPE_LABEL[kind] || kind,
        version: String(version || "").slice(0, 120),
      };
    } catch (e) {
      return { ok: false, error: `连接失败(${TYPE_LABEL[b.cfg.dbType] || b.cfg.dbType}): ${e && e.message}` };
    }
  },

  /** 关闭连接 */
  async close(name) {
    const n = String(name || "").trim();
    const ent = n ? dbConns.get(n) : null;
    if (!ent) {
      return { ok: false, error: n ? `连接「${n}」不存在` : "请显式指定连接变量" };
    }
    await closeClient(ent);
    dbConns.delete(n);
    return { ok: true, name: n };
  },

  /** 关闭全部连接 */
  async closeAll() {
    const n = dbConns.size;
    for (const ent of dbConns.values()) await closeClient(ent);
    dbConns.clear();
    return { ok: true, closed: n };
  },

  /** 连接列表（UI 下拉） */
  list() {
    return [...dbConns.entries()].map(([k, v]) => ({
      name: k,
      kind: v.kind,
      type: TYPE_LABEL[v.kind] || v.kind,
      target: v.kind === "sqlite" ? v.cfg.file : `${v.cfg.host}:${v.cfg.port}`,
    }));
  },

  /** 显性解析连接句柄（conn 支持 ${name} 引用形式） */
  resolveConn(name) {
    const keys = [...dbConns.keys()];
    // ${name} 归一化为 name（connect 输出变量值 == 句柄名；UI 面板无 vars 上下文）
    let n = String(name || "").trim();
    const ref = n.match(/^\$\{([^}]+)\}$/);
    if (ref) n = ref[1].trim();
    if (!n) {
      return {
        ok: false,
        error: keys.length
          ? `请显式指定连接变量（当前：${keys.join(", ")}）`
          : "未创建数据库连接：请先执行「🔌 创建数据库连接」",
      };
    }
    const ent = dbConns.get(n);
    if (!ent) {
      return {
        ok: false,
        error: keys.length
          ? `连接「${n}」不存在：请检查「创建数据库连接」的变量名是否为 ${n}（当前：${keys.join(", ")}）`
          : `连接「${n}」不存在：请先执行「🔌 创建数据库连接」并将变量名设为 ${n}`,
      };
    }
    return { ok: true, name: n, ent };
  },

  /* ═══════════════ DB2 · 单条查询 / 单条语句 ═══════════════ */

  /** 执行单条 SQL 查询（SELECT）→ 行数组 [{列名:值}] */
  async query(name, sql) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const q = String(sql || "").trim();
    if (!q) return { ok: false, error: "SQL 为空" };
    const ent = chk.ent;
    const r = await withRetry(ent, () => runSql(ent, q));
    if (!r.ok) return { ok: false, error: `查询失败: ${r.error}` };
    return {
      ok: true,
      rows: r.value.list,
      count: r.value.list.length,
      columns: r.value.columns,
    };
  },

  /** 执行单条 SQL 语句（INSERT/UPDATE/DDL）→ 影响行数 + 自增ID */
  async exec(name, sql) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const q = String(sql || "").trim();
    if (!q) return { ok: false, error: "SQL 为空" };
    const ent = chk.ent;
    const r = await withRetry(ent, () => runSql(ent, q));
    if (!r.ok) return { ok: false, error: `执行失败: ${r.error}` };
    return {
      ok: true,
      rows: Number(r.value.affectedRows || 0),
      insertId: r.value.insertId != null && r.value.insertId !== 0 ? r.value.insertId : null,
    };
  },

  /* ═══════════════ DB3 · 全部查询 / 批量语句 ═══════════════ */

  /** 执行全部 SQL 查询（多条 SELECT）→ [{sql, rows, columns, count}] */
  async queryAll(name, sqls) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const list = splitSql(sqls);
    if (!list.length) return { ok: false, error: "SQL 为空" };
    const results = [];
    for (const sql of list) {
      const r = await this.query(name, sql);
      if (!r.ok) {
        return { ok: false, error: `第 ${results.length + 1} 条查询失败: ${r.error}`, results, failedAt: results.length + 1 };
      }
      results.push({ sql, rows: r.rows, columns: r.columns, count: r.count });
    }
    return { ok: true, results, count: results.length, totalRows: results.reduce((s, x) => s + x.count, 0) };
  },

  /** 批量执行 SQL 语句（可事务）→ [{sql, rows, ok, error}] */
  async batch(name, sqls, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const o = opts || {};
    const useTx = o.transaction !== false && o.transaction !== "false";
    const stopOnError = o.stopOnError !== false && o.stopOnError !== "false";
    const list = splitSql(sqls);
    if (!list.length) return { ok: false, error: "SQL 为空" };
    const ent = chk.ent;

    // P0-3 修复：事务统一走引擎 begin/commit/rollback（txClient 独占连接），
    // 不再自发 BEGIN/COMMIT 裸 SQL（那会绕过 pickClient 路由，多语句可能落到池的不同连接）
    let useTxFinal = useTx;
    if (useTx) {
      const b = await this.begin(name);
      if (!b.ok) {
        // BEGIN 失败（如 DDL 隐式事务）降级为单语句模式
        useTxFinal = false;
      }
    }

    const items = [];
    let failed = false;
    for (let i = 0; i < list.length; i++) {
      const sql = list[i];
      if (failed) {
        items.push({ sql, rows: 0, ok: false, error: "已回滚（前序语句失败）" });
        continue;
      }
      try {
        const r = await this.exec(name, sql);
        if (r.ok) {
          items.push({ sql, rows: r.rows, ok: true, error: null });
        } else {
          throw new Error(r.error);
        }
      } catch (e) {
        const msg = String((e && e.message) || e).slice(0, 200);
        items.push({ sql, rows: 0, ok: false, error: msg });
        if (stopOnError) {
          failed = true;
          if (useTxFinal) {
            try { await this.rollback(name); } catch (_) {}
          }
        }
      }
    }
    if (!failed && useTxFinal) {
      try { await this.commit(name); } catch (_) {}
    }
    const okCount = items.filter((x) => x.ok).length;
    return {
      ok: !failed,
      items,
      okCount,
      failCount: items.length - okCount,
      count: items.length,
      error: failed ? `批量执行失败（第 ${items.findIndex((x) => !x.ok) + 1} 条）：${(items.find((x) => !x.ok) || {}).error || ""}` : undefined,
    };
  },

  /* ═══════════════ DB6 · 库表结构 / 元数据 ═══════════════ */

  /** 列出数据表 */
  async listTables(name) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const ent = chk.ent;
    const run = async () => {
      if (ent.kind === "mysql") {
        const [rows] = await ent.client.query(
          "SELECT TABLE_NAME AS name, TABLE_COMMENT AS comment, ENGINE AS engine, TABLE_ROWS AS rowCount FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME"
        );
        return { rows: rows.map((r) => ({ ...r })), count: rows.length };
      }
      if (ent.kind === "postgresql") {
        const r = await ent.client.query(
          "SELECT tablename AS name, '' AS comment FROM pg_tables WHERE schemaname = current_schema() ORDER BY tablename"
        );
        return { rows: r.rows || [], count: (r.rows || []).length };
      }
      if (ent.kind === "sqlserver") {
        const r = await ent.client.request().query(
          "SELECT TABLE_NAME AS name, '' AS comment FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE='BASE TABLE' ORDER BY TABLE_NAME"
        );
        const list = r.recordset || [];
        return { rows: list, count: list.length };
      }
      if (ent.kind === "oracle") {
        const r = await ent.client.execute(
          "SELECT table_name AS name, comments AS comment FROM user_tables t LEFT JOIN user_tab_comments c ON t.table_name = c.table_name ORDER BY table_name"
        );
        return { rows: r.rows || [], count: (r.rows || []).length };
      }
      if (ent.kind === "sqlite") {
        const list = ent.client.prepare(
          "SELECT name, '' AS comment FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        ).all();
        return { rows: list.map((r) => ({ ...r })), count: list.length };
      }
      throw new Error("不支持的连接类型: " + ent.kind);
    };
    const r = await withRetry(ent, run);
    if (!r.ok) return { ok: false, error: `查询失败: ${r.error}` };
    return { ok: true, ...r.value };
  },

  /** 列出表字段结构 */
  async listColumns(name, table) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const ent = chk.ent;
    const run = async () => {
      if (ent.kind === "mysql") {
        const [rows] = await ent.client.query(
          "SHOW FULL COLUMNS FROM `" + tbl.replace(/`/g, "``") + "`"
        );
        return {
          rows: rows.map((r) => ({
            name: r.Field, type: r.Type, nullable: r.Null === "YES",
            key: r.Key || "", default: r.Default == null ? "" : r.Default,
            comment: r.Comment || "", extra: r.Extra || "",
          })),
          count: rows.length,
        };
      }
      if (ent.kind === "postgresql") {
        const r = await ent.client.query(
          `SELECT column_name AS name, data_type AS type, (is_nullable='YES') AS nullable, '' AS key, COALESCE(column_default,'') AS "default", '' AS comment FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`,
          [tbl]
        );
        return { rows: r.rows || [], count: (r.rows || []).length };
      }
      if (ent.kind === "sqlserver") {
        const req = ent.client.request();
        req.input("tbl", tbl);
        const r = await req.query(
          `SELECT COLUMN_NAME AS name, DATA_TYPE AS type, (IS_NULLABLE='YES') AS nullable, '' AS key, COALESCE(COLUMN_DEFAULT,'') AS [default], '' AS comment FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME=@tbl ORDER BY ORDINAL_POSITION`
        );
        const list = r.recordset || [];
        return { rows: list, count: list.length };
      }
      if (ent.kind === "oracle") {
        const r = await ent.client.execute(
          `SELECT column_name AS name, data_type AS type, (nullable='Y') AS nullable, '' AS key, COALESCE(data_default,'') AS "default", COALESCE(comments,'') AS comment FROM user_tab_columns c LEFT JOIN user_col_comments m ON c.table_name=m.table_name AND c.column_name=m.column_name WHERE c.table_name = :t ORDER BY column_id`,
          [tbl.toUpperCase()]
        );
        return { rows: r.rows || [], count: (r.rows || []).length };
      }
      if (ent.kind === "sqlite") {
        const list = ent.client.prepare(`PRAGMA table_info("${tbl.replace(/"/g, '""')}")`).all();
        return {
          rows: list.map((r) => ({
            name: r.name, type: r.type, nullable: !r.notnull,
            key: r.pk ? "PRI" : "", default: r.dflt_value == null ? "" : r.dflt_value,
            comment: "",
          })),
          count: list.length,
        };
      }
      throw new Error("不支持的连接类型: " + ent.kind);
    };
    const r = await withRetry(ent, run);
    if (!r.ok) return { ok: false, error: `查询失败: ${r.error}` };
    return { ok: true, ...r.value, table: tbl };
  },

  /* ═══════════════ DB7 · 显式事务 ═══════════════ */

  /** 开启事务（池化连接独占） */
  async begin(name) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const ent = chk.ent;
    if (ent.txActive) return { ok: false, error: `连接「${chk.name}」事务已开启（先 commit/rollback）` };
    try {
      if (ent.kind === "mysql") {
        const c = await ent.client.getConnection();
        await c.query("BEGIN");
        ent.txClient = c;
      } else if (ent.kind === "postgresql") {
        const c = await ent.client.connect();
        await c.query("BEGIN");
        ent.txClient = c;
      } else if (ent.kind === "sqlserver") {
        const sqlsrv = require("mssql");
        const t = new sqlsrv.Transaction(ent.client);
        await t.begin();
        ent.txClient = t;
      } else if (ent.kind === "oracle") {
        // 单连接：语句级 autoCommit 关闭即可
        await ent.client.rollback();
      } else if (ent.kind === "sqlite") {
        await runSql(ent, "BEGIN");
      }
      ent.txActive = true;
      return { ok: true, name: chk.name };
    } catch (e) {
      return { ok: false, error: `开启事务失败: ${e && e.message}` };
    }
  },

  /** 提交事务 */
  async commit(name) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const ent = chk.ent;
    if (!ent.txActive) return { ok: false, error: `连接「${chk.name}」没有进行中的事务` };
    try {
      if (ent.kind === "mysql") {
        await ent.txClient.query("COMMIT");
        ent.txClient.release();
        ent.txClient = null;
      } else if (ent.kind === "postgresql") {
        await ent.txClient.query("COMMIT");
        ent.txClient.release();
        ent.txClient = null;
      } else if (ent.kind === "sqlserver") {
        await ent.txClient.commit();
        ent.txClient = null;
      } else if (ent.kind === "oracle") {
        await ent.client.commit();
      } else if (ent.kind === "sqlite") {
        await runSql(ent, "COMMIT");
      }
      ent.txActive = false;
      return { ok: true, name: chk.name, action: "commit" };
    } catch (e) {
      ent.txActive = false;
      ent.txClient = null;
      return { ok: false, error: `提交失败: ${e && e.message}` };
    }
  },

  /** 回滚事务 */
  async rollback(name) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const ent = chk.ent;
    if (!ent.txActive) return { ok: false, error: `连接「${chk.name}」没有进行中的事务` };
    try {
      if (ent.kind === "mysql") {
        await ent.txClient.query("ROLLBACK");
        ent.txClient.release();
        ent.txClient = null;
      } else if (ent.kind === "postgresql") {
        await ent.txClient.query("ROLLBACK");
        ent.txClient.release();
        ent.txClient = null;
      } else if (ent.kind === "sqlserver") {
        await ent.txClient.rollback();
        ent.txClient = null;
      } else if (ent.kind === "oracle") {
        await ent.client.rollback();
      } else if (ent.kind === "sqlite") {
        await runSql(ent, "ROLLBACK");
      }
      ent.txActive = false;
      return { ok: true, name: chk.name, action: "rollback" };
    } catch (e) {
      ent.txActive = false;
      ent.txClient = null;
      return { ok: false, error: `回滚失败: ${e && e.message}` };
    }
  },

  /* ═══════════════ DB8 · 查询结果导出 CSV / JSON ═══════════════ */

  /* ═══════════════ DB11 · 分页查询（表内容浏览）═══════════════ */

  /** 按驱动引用标识符 */
  _quoteIdent(kind, name) {
    const n = String(name || "");
    if (kind === "mysql") return "`" + n.replace(/`/g, "``") + "`";
    if (kind === "sqlserver") return "[" + n.replace(/\]/g, "]]") + "]";
    return '"' + n.replace(/"/g, '""') + '"';
  },

  /** 结构化条件 → WHERE 子句（P1 注入防护：列名 _quoteIdent + 值 _sqlLit）
   *  conds: [{col, op, value}] 或 "列名=值 && 列名2~关键字" 或 JSON 字符串
   *  op: == != > >= < <= ~ !~ empty notempty（中英兼容）
   */
  buildWhereFromConditions(conds, kind) {
    if (!conds) return "";
    let list = conds;
    if (typeof conds === "string") {
      const t = conds.trim();
      if (t.startsWith("[")) {
        try { list = JSON.parse(t); } catch (_) { return ""; }
      } else {
        list = t.split(/&&/).map((s) => {
          const m = s.trim().match(/^(.+?)\s*(>=|<=|<>|!=|==|=|~|!~|>|<)\s*(.*)$/);
          if (!m) return null;
          return { col: m[1].trim(), op: m[2] === "=" ? "==" : m[2] === "<>" ? "!=" : m[2], value: m[3].trim() };
        }).filter(Boolean);
      }
    }
    if (!Array.isArray(list)) return "";
    const qi = (n) => this._quoteIdent(kind, n);
    const parts = [];
    for (const c of list) {
      const col = String(c.col != null ? c.col : c.column != null ? c.column : c.key != null ? c.key : "").trim();
      if (!col) continue;
      const op = String(c.op || c.operator || "==");
      const val = c.value != null ? c.value : c.v != null ? c.v : "";
      const colSql = qi(col);
      // 中英运算符归一
      const opMap = {
        "等于": "==", "不等于": "!=", "大于": ">", "大于等于": ">=", "小于": "<", "小于等于": "<=",
        "包含": "~", "不包含": "!~", "为空": "empty", "非空": "notempty",
      };
      const o = opMap[op] || op;
      if (o === "empty") { parts.push(`(${colSql} IS NULL OR ${colSql} = '')`); continue; }
      if (o === "notempty") { parts.push(`(${colSql} IS NOT NULL AND ${colSql} != '')`); continue; }
      const lit = this._sqlLit(val);
      if (o === "==" || o === "=") parts.push(`${colSql} = ${lit}`);
      else if (o === "!=" || o === "<>") parts.push(`${colSql} != ${lit}`);
      else if (o === ">" ) parts.push(`${colSql} > ${lit}`);
      else if (o === ">=") parts.push(`${colSql} >= ${lit}`);
      else if (o === "<" ) parts.push(`${colSql} < ${lit}`);
      else if (o === "<=") parts.push(`${colSql} <= ${lit}`);
      else if (o === "~") parts.push(`${colSql} LIKE ${this._sqlLit("%" + String(val) + "%")}`);
      else if (o === "!~") parts.push(`${colSql} NOT LIKE ${this._sqlLit("%" + String(val) + "%")}`);
      else parts.push(`${colSql} = ${lit}`);
    }
    return parts.join(" AND ");
  },

  /** 分页查询表内容（排序 + 过滤 + 总数） */
  async pageQuery(name, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const o = opts || {};
    const table = String(o.table || "").trim();
    if (!table) return { ok: false, error: "请显式指定表名" };
    const page = Math.max(1, Number(o.page) || 1);
    const pageSize = Math.min(1000, Math.max(1, Number(o.pageSize) || 20));
    const sortBy = String(o.sortBy || "").trim();
    const sortDir = String(o.sortDir || "asc").toLowerCase() === "desc" ? "DESC" : "ASC";
    const ent = chk.ent;
    const kind = ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    // WHERE 构建：优先结构化 conditions（安全），回退原样 where（兼容）
    const condSql = this.buildWhereFromConditions(o.conditions, kind);
    const whereRaw = String(o.where || "").trim();
    const where = condSql || whereRaw;
    // 表名允许带 schema 的点号
    const tblSql = table.split(".").map((p) => qi(p)).join(".");
    const whereSql = where ? ` WHERE ${where}` : "";
    const orderSql = sortBy ? ` ORDER BY ${qi(sortBy)} ${sortDir}` : "";
    const offset = (page - 1) * pageSize;

    let total = 0;
    let rows = [];
    const cntSql = `SELECT COUNT(*) AS n FROM ${tblSql}${whereSql}`;
    const cq = await this.query(name, cntSql);
    if (!cq.ok) return { ok: false, error: cq.error };
    total = Number((cq.rows[0] && (cq.rows[0].n != null ? cq.rows[0].n : cq.rows[0].N)) || 0);

    // 分页语法差异：mysql/pg/sqlite 支持 LIMIT/OFFSET；mssql 用 OFFSET/FETCH；oracle 用 ROWNUM/OFFSET
    let dataSql = "";
    if (kind === "sqlserver") {
      dataSql = `SELECT * FROM ${tblSql}${whereSql}${sortBy ? orderSql : " ORDER BY (SELECT NULL)"} OFFSET ${offset} ROWS FETCH NEXT ${pageSize} ROWS ONLY`;
    } else if (kind === "oracle") {
      dataSql = `SELECT * FROM ${tblSql}${whereSql}${orderSql} OFFSET ${offset} ROWS FETCH NEXT ${pageSize} ROWS ONLY`;
    } else {
      dataSql = `SELECT * FROM ${tblSql}${whereSql}${orderSql} LIMIT ${pageSize} OFFSET ${offset}`;
    }
    const dq = await this.query(name, dataSql);
    if (!dq.ok) return { ok: false, error: dq.error };
    rows = dq.rows;

    return {
      ok: true,
      rows,
      count: rows.length,
      columns: dq.columns,
      total,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil(total / pageSize)),
      table,
    };
  },

  /* ═══════════════ DB12 · 数据编辑（增/改/删行）═══════════════ */

  /* ═══════════════ DB13 · 数据透视 ═══════════════ */

  /* ═══════════════ DB14 · 数据导入 / 导出 ═══════════════ */

  /* ═══════════════ DB15 · SQL 脚本执行 / 批量查询 ═══════════════ */

  /* ═══════════════ DB16 · 表结构管理（DDL）═══════════════ */

  /** 解析列定义："name VARCHAR(32),price DECIMAL(10,2)" 或 JSON [{name,type,...}] */
  _parseCols(spec) {
    if (Array.isArray(spec)) {
      return spec.map((c) => ({
        name: String(c.name || c.column || "").trim(),
        type: String(c.type || c.datatype || "VARCHAR(64)").trim(),
        nullable: c.nullable === false || c.nullable === "false" ? false : true,
        key: String(c.key || "").toLowerCase() === "primary" || c.primary === true,
        default: c.default != null && c.default !== "" ? c.default : null,
      })).filter((c) => c.name);
    }
    const t = String(spec || "").trim();
    if (!t) return [];
    if (t.startsWith("[")) {
      try { return this._parseCols(JSON.parse(t)); } catch (_) { return []; }
    }
    // "name VARCHAR(32),price DECIMAL(10,2)" —— 括号内逗号不切分
    const parts = [];
    let cur = "", depth = 0;
    for (const ch of t) {
      if (ch === "(") depth++;
      if (ch === ")") depth = Math.max(0, depth - 1);
      if ((ch === "," || ch === "，") && depth === 0) { parts.push(cur); cur = ""; }
      else cur += ch;
    }
    if (cur.trim()) parts.push(cur);
    return parts.map((s) => {
      const m = s.trim().match(/^(\S+)\s+(.+)$/);
      if (!m) return null;
      return { name: m[1], type: m[2].trim(), nullable: true, key: false, default: null };
    }).filter(Boolean);
  },

  _colDefSql(kind, c) {
    const qi = (n) => this._quoteIdent(kind, n);
    let d = `${qi(c.name)} ${c.type}`;
    if (c.key) {
      if (kind === "mysql") d += " PRIMARY KEY";
      // 其他库主键在建表后统一补
    }
    if (!c.nullable) d += " NOT NULL";
    if (c.default != null) d += ` DEFAULT ${this._sqlLit(c.default)}`;
    return d;
  },

  /** 建表 */
  async createTable(name, table, columns, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const cols = this._parseCols(columns);
    if (!cols.length) return { ok: false, error: "请指定列定义（如 name VARCHAR(32),price DECIMAL(10,2)）" };
    const kind = chk.ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    const tblSql = tbl.split(".").map(qi).join(".");
    const ifNot = (opts && (opts.ifNotExists === true || opts.ifNotExists === "true")) ? "IF NOT EXISTS " : "";
    const defs = cols.map((c) => this._colDefSql(kind, c));
    // 非 mysql 的主键单独声明
    const pk = cols.filter((c) => c.key).map((c) => qi(c.name));
    if (pk.length && kind !== "mysql") defs.push(`PRIMARY KEY (${pk.join(", ")})`);
    const sql = `CREATE TABLE ${ifNot}${tblSql} (${defs.join(", ")})`;
    const r = await this.exec(name, sql);
    if (!r.ok) return r;
    return { ok: true, table: tbl, columns: cols.map((c) => c.name), sql };
  },

  /** 删表 */
  async dropTable(name, table) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const qi = (n) => this._quoteIdent(chk.ent.kind, n);
    const sql = `DROP TABLE ${tbl.split(".").map(qi).join(".")}`;
    const r = await this.exec(name, sql);
    return r.ok ? { ok: true, table: tbl } : r;
  },

  /** 加列 */
  async addColumn(name, table, columns) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const cols = this._parseCols(columns);
    if (!cols.length) return { ok: false, error: "请指定列定义" };
    const kind = chk.ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    const tblSql = tbl.split(".").map(qi).join(".");
    const r = await this.exec(name, `ALTER TABLE ${tblSql} ADD COLUMN ${this._colDefSql(kind, cols[0])}`);
    return r.ok ? { ok: true, table: tbl, column: cols[0].name } : r;
  },

  /** 清空表 */
  async truncateTable(name, table) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const qi = (n) => this._quoteIdent(chk.ent.kind, n);
    const r = await this.exec(name, `DELETE FROM ${tbl.split(".").map(qi).join(".")}`);
    return r.ok ? { ok: true, table: tbl, rows: r.rows } : r;
  },

  /* ═══════════════ DB17 · 数据整合 ═══════════════ */

  /** 有则更 / 无则插（按 key 列）——原子 upsert（P0-2 修复：按库种走原生语法，不再先查后写） */
  async upsert(name, table, values, keyCol) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const obj = this._parseValues(values, []);
    if (!obj || !Object.keys(obj).length) return { ok: false, error: "请提供行数据（JSON 对象）" };
    const key = String(keyCol || Object.keys(obj)[0] || "").trim();
    if (!key || obj[key] == null) return { ok: false, error: "请指定键列且数据须含该键值" };
    const kind = chk.ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    const tblSql = tbl.split(".").map(qi).join(".");
    const names = Object.keys(obj);
    const colsSql = names.map(qi).join(", ");
    const valsSql = names.map((k) => this._sqlLit(obj[k])).join(", ");
    const setSql = names.filter((k) => k !== key).map((k) => `${qi(k)}=EXCLUDED.${qi(k)}`).join(", ");
    const setSqlMy = names.filter((k) => k !== key).map((k) => `${qi(k)}=VALUES(${qi(k)})`).join(", ");
    const setSqlMerge = names.filter((k) => k !== key).map((k) => `tgt.${qi(k)}=src.${qi(k)}`).join(", ");
    const keyQ = qi(key);
    let sql;
    if (kind === "mysql") {
      if (!setSqlMy) return { ok: false, error: "仅一个键列无其他列可更新（请提供非键列数据）" };
      sql = `INSERT INTO ${tblSql} (${colsSql}) VALUES (${valsSql}) ON DUPLICATE KEY UPDATE ${setSqlMy}`;
    } else if (kind === "postgresql" || kind === "sqlite") {
      if (!setSql) return { ok: false, error: "仅一个键列无其他列可更新（请提供非键列数据）" };
      sql = `INSERT INTO ${tblSql} (${colsSql}) VALUES (${valsSql}) ON CONFLICT (${keyQ}) DO UPDATE SET ${setSql}`;
    } else if (kind === "oracle") {
      if (!setSqlMerge) return { ok: false, error: "仅一个键列无其他列可更新（请提供非键列数据）" };
      sql = `MERGE INTO ${tblSql} tgt USING (SELECT ${valsSql.split(",").map((v, i) => `${v} AS ${qi(names[i])}`).join(", ")} FROM DUAL) src ON (tgt.${keyQ}=src.${keyQ}) WHEN MATCHED THEN UPDATE SET ${setSqlMerge} WHEN NOT MATCHED THEN INSERT (${colsSql}) VALUES (${valsSql})`;
    } else if (kind === "sqlserver") {
      if (!setSqlMerge) return { ok: false, error: "仅一个键列无其他列可更新（请提供非键列数据）" };
      sql = `MERGE ${tblSql} AS tgt USING (SELECT ${valsSql.split(",").map((v, i) => `${v} AS ${qi(names[i])}`).join(", ")}) AS src ON (tgt.${keyQ}=src.${keyQ}) WHEN MATCHED THEN UPDATE SET ${setSqlMerge} WHEN NOT MATCHED THEN INSERT (${colsSql}) VALUES (${valsSql});`;
    } else {
      return { ok: false, error: "不支持的连接类型: " + kind };
    }
    // 判断操作类型：先查键是否存在
    const existsQ = await this.query(name, `SELECT COUNT(*) AS n FROM ${tblSql} WHERE ${keyQ}=${this._sqlLit(obj[key])}`);
    const existed = existsQ.ok && existsQ.rows.length && Number(existsQ.rows[0].n) > 0;

    const r = await this.exec(name, sql);
    return r.ok ? { ok: true, table: tbl, action: existed ? "update" : "insert", rows: r.rows, key: obj[key], sql } : r;
  },

  /** 复制表（结构+数据 / 仅结构） */
  async copyTable(name, srcTable, dstTable, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const src = String(srcTable || "").trim();
    const dst = String(dstTable || "").trim();
    if (!src || !dst) return { ok: false, error: "请指定源表与目标表" };
    const o = opts || {};
    const kind = chk.ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    const srcSql = src.split(".").map(qi).join(".");
    const dstSql = dst.split(".").map(qi).join(".");
    const withData = o.withData !== false && o.withData !== "false";
    let sql;
    if (kind === "oracle") {
      sql = withData
        ? `CREATE TABLE ${dstSql} AS SELECT * FROM ${srcSql}`
        : `CREATE TABLE ${dstSql} AS SELECT * FROM ${srcSql} WHERE 1=0`;
    } else {
      sql = withData
        ? `CREATE TABLE ${dstSql} AS SELECT * FROM ${srcSql}`
        : `CREATE TABLE ${dstSql} LIKE ${srcSql}`;
    }
    const r = await this.exec(name, sql);
    if (!r.ok) return r;
    let count = 0;
    if (withData) {
      const c = await this.query(name, `SELECT COUNT(*) AS n FROM ${dstSql}`);
      if (c.ok && c.rows[0]) count = Number(c.rows[0].n || c.rows[0].N || 0);
    }
    return { ok: true, src, dst, withData, rows: count };
  },

  /* ═══════════════ DB18 · 数据校验断言 ═══════════════ */

  /** 断言：查询结果与期望比较（RPA 校验步骤） */
  async assertRow(name, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const o = opts || {};
    let sql = String(o.sql || "").trim();
    if (!sql) {
      const tbl = String(o.table || "").trim();
      if (!tbl) return { ok: false, error: "请提供 sql 或 table" };
      const kind = chk.ent.kind;
      // WHERE 构建：优先结构化 conditions（安全），回退原样 where（兼容）
      const condSql = this.buildWhereFromConditions(o.conditions, kind);
      const whereRaw = String(o.where || "").trim();
      const where = condSql || whereRaw;
      const qi = (n) => this._quoteIdent(kind, n);
      const mode = String(o.mode || "count").toLowerCase();
      const col = String(o.column || "").trim();
      const tblSql = tbl.split(".").map(qi).join(".");
      const whereSql = where ? " WHERE " + where : "";
      // 单行限制：按库种使用正确语法
      const limitOne = kind === "oracle"
        ? ` AND ROWNUM <= 1`
        : kind === "mssql"
          ? ``
          : ` LIMIT 1`;
      const fetchFirst = kind === "oracle" ? "" : kind === "mssql" ? " SELECT TOP 1" : "";
      sql = mode === "count"
        ? `SELECT COUNT(*) AS n FROM ${tblSql}${whereSql}`
        : kind === "mssql"
          ? `SELECT TOP 1 ${col ? qi(col) : "*"} FROM ${tblSql}${whereSql}`
          : kind === "oracle"
            ? `SELECT ${col ? qi(col) : "*"} FROM ${tblSql}${whereSql}${whereSql ? "" : " WHERE 1=1"} AND ROWNUM <= 1`
            : `SELECT ${col ? qi(col) : "*"} FROM ${tblSql}${whereSql} LIMIT 1`;
    }
    const q = await this.query(name, sql);
    if (!q.ok) return { ok: false, error: `断言查询失败: ${q.error}`, passed: false };
    const mode = String(o.mode || "count").toLowerCase();
    let actual;
    if (mode === "count") {
      actual = q.rows.length ? Number(q.rows[0][Object.keys(q.rows[0])[0]]) : 0;
    } else if (mode === "value") {
      const row = q.rows[0];
      const col = String(o.column || "").trim();
      actual = row ? (col ? row[col] : row[Object.keys(row)[0]]) : null;
    } else if (mode === "rows") {
      actual = q.count;
    }
    const expected = o.expected != null ? o.expected : o.expect;
    const op = String(o.operator || o.op || "==");
    const mapOp = {
      "==": "==", "=": "==", eq: "==",
      "!=": "!=", "<>": "!=", ne: "!=",
      ">": ">", gt: ">",
      ">=": ">=", gte: ">=",
      "<": "<", lt: "<",
      "<=": "<=", lte: "<=",
      contains: "contains", "~": "contains",
      empty: "empty", notempty: "notempty",
    };
    const oper = mapOp[op] || op;
    const A = actual, B = expected;
    const nA = Number(A), nB = Number(B);
    const isNum = (x) => x !== "" && x != null && !Number.isNaN(Number(x));
    let passed = false;
    switch (oper) {
      case "==": passed = String(A) === String(B) || (isNum(A) && isNum(B) && nA === nB); break;
      case "!=": passed = !(String(A) === String(B) || (isNum(A) && isNum(B) && nA === nB)); break;
      case ">": passed = isNum(A) && isNum(B) ? nA > nB : String(A) > String(B); break;
      case ">=": passed = isNum(A) && isNum(B) ? nA >= nB : String(A) >= String(B); break;
      case "<": passed = isNum(A) && isNum(B) ? nA < nB : String(A) < String(B); break;
      case "<=": passed = isNum(A) && isNum(B) ? nA <= nB : String(A) <= String(B); break;
      case "contains": passed = String(A).indexOf(String(B)) >= 0; break;
      case "empty": passed = A == null || String(A) === ""; break;
      case "notempty": passed = !(A == null || String(A) === ""); break;
      default: passed = String(A) === String(B);
    }
    return {
      ok: true,
      passed,
      actual,
      expected: B,
      operator: oper,
      sql,
      error: passed ? undefined : `断言失败：${JSON.stringify(actual)} ${oper} ${JSON.stringify(B)}`,
    };
  },

  /* ═══════════════ DB19 · 执行计划 / 状态 ═══════════════ */

  /** EXPLAIN 执行计划 */
  async explain(name, sql) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const q = String(sql || "").trim();
    if (!q) return { ok: false, error: "SQL 为空" };
    const kind = chk.ent.kind;
    const prefix = kind === "oracle" ? "EXPLAIN PLAN FOR " : kind === "sqlserver" ? "SET SHOWPLAN_ALL ON;\n" : "EXPLAIN ";
    if (kind === "sqlserver") {
      // mssql：用 SET STATISTICS/SHOWPLAN 复杂，这里走 estimated plan via WHERE 1=0 采样
      const r = await this.query(name, `SELECT * FROM (${q}) AS x WHERE 1=0`);
      return r.ok
        ? { ok: true, plan: [], columns: r.columns, sql: q, note: "MSSQL 简化模式（列结构预览）" }
        : r;
    }
    const r = await this.query(name, prefix + q);
    if (!r.ok) return r;
    return { ok: true, plan: r.rows, count: r.count, columns: r.columns, sql: q };
  },

  /** 连接状态总览 */
  async status() {
    const list = this.list();
    return {
      ok: true,
      conns: list.map((c) => ({
        ...c,
        inTx: !!(dbConns.get(c.name) && dbConns.get(c.name).txActive),
        pooled: !!(dbConns.get(c.name) && dbConns.get(c.name).pooled),
      })),
      count: list.length,
    };
  },

  /** 判定是否查询类语句（需取结果集） */
  _isQuerySql(sql) {
    return /^\s*(select|pragma|with|show|explain|desc|describe)\b/i.test(String(sql || ""));
  },

  /** 执行 SQL 脚本（文件/文本，混合 DDL/DML/SELECT，逐条结果）
   *  source: 文件路径 或 SQL 文本（自动判定：存在文件路径 → 读文件；否则当 SQL 文本）
   *  opts.sourceType: "file" | "text"（可选，显式指定避免歧义）
   */
  async runScript(name, source, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const o = opts || {};
    let text = "";
    const src = String(source || "");
    const sourceType = String(o.sourceType || "").trim();
    if (sourceType === "file" || (sourceType !== "text" && src && fs.existsSync(src) && fs.statSync(src).isFile())) {
      if (!fs.existsSync(src)) return { ok: false, error: "脚本文件不存在: " + src };
      const buf = fs.readFileSync(src);
      if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) text = buf.slice(3).toString("utf8");
      else {
        try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); }
        catch (_) { text = new TextDecoder("gbk").decode(buf); }
      }
    } else {
      text = src;
    }
    if (!text.trim()) return { ok: false, error: "脚本为空" };
    const stmts = splitSql(text);
    if (!stmts.length) return { ok: false, error: "脚本无有效语句" };
    const stopOnError = o.stopOnError !== false && o.stopOnError !== "false";
    const useTx = o.transaction === true || o.transaction === "true";
    const items = [];
    let failed = false;
    if (useTx) {
      const b = await this.begin(name);
      if (!b.ok) return { ok: false, error: b.error };
    }
    for (let i = 0; i < stmts.length; i++) {
      const sql = stmts[i];
      if (failed) {
        items.push({ i: i + 1, sql, ok: false, kind: "-", error: "已中止（前序语句失败）" });
        continue;
      }
      const isQ = this._isQuerySql(sql);
      const r = isQ ? await this.query(name, sql) : await this.exec(name, sql);
      if (r.ok) {
        items.push({
          i: i + 1, sql, ok: true,
          kind: isQ ? "query" : "exec",
          rows: isQ ? r.count : r.rows,
          sample: isQ ? (r.rows || []).slice(0, 3) : undefined,
          insertId: isQ ? undefined : (r.insertId != null ? r.insertId : undefined),
        });
      } else {
        items.push({ i: i + 1, sql, ok: false, kind: isQ ? "query" : "exec", rows: 0, error: r.error });
        if (stopOnError) {
          failed = true;
          if (useTx) await this.rollback(name);
        }
      }
    }
    if (useTx && !failed) await this.commit(name);
    const okCount = items.filter((x) => x.ok).length;
    return {
      ok: !failed,
      items,
      count: items.length,
      okCount,
      failCount: items.length - okCount,
      error: failed ? `脚本执行失败（第 ${(items.find((x) => !x.ok) || {}).i} 条）：${(items.find((x) => !x.ok) || {}).error || ""}` : undefined,
    };
  },

  /** 批量查询：同一 SQL × 多组参数 → 多组结果（${key} 占位） */
  async queryMany(name, sql, paramsList, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const q = String(sql || "").trim();
    if (!q) return { ok: false, error: "SQL 为空" };
    let list = paramsList;
    if (typeof list === "string") {
      const t = list.trim();
      if (t.startsWith("[")) {
        try { list = JSON.parse(t); } catch (_) { list = null; }
      } else {
        return { ok: false, error: "参数集须为 JSON 数组" };
      }
    }
    if (!Array.isArray(list) || !list.length) return { ok: false, error: "参数集为空（JSON 数组）" };
    const o = opts || {};
    const stopOnError = o.stopOnError !== false && o.stopOnError !== "false";
    const results = [];
    let failed = false;
    for (let i = 0; i < list.length; i++) {
      const params = list[i] && typeof list[i] === "object" ? list[i] : { v: list[i] };
      const sqlI = q.replace(/\$\{([^}]+)\}/g, (_, k) => {
        const v = params[String(k).trim()];
        return v == null ? "NULL" : this._sqlLit(v);
      });
      if (failed) {
        results.push({ i: i + 1, params, sql: sqlI, ok: false, rows: [], count: 0, error: "已中止（前序查询失败）" });
        continue;
      }
      const r = await this.query(name, sqlI);
      if (r.ok) {
        results.push({ i: i + 1, params, sql: sqlI, ok: true, rows: r.rows, count: r.count, columns: r.columns });
      } else {
        results.push({ i: i + 1, params, sql: sqlI, ok: false, rows: [], count: 0, error: r.error });
        if (stopOnError) failed = true;
      }
    }
    const okCount = results.filter((x) => x.ok).length;
    return {
      ok: !failed,
      results,
      count: results.length,
      okCount,
      failCount: results.length - okCount,
      totalRows: results.reduce((s, x) => s + (x.count || 0), 0),
      error: failed ? `批量查询失败（第 ${(results.find((x) => !x.ok) || {}).i} 组）：${(results.find((x) => !x.ok) || {}).error || ""}` : undefined,
    };
  },

  /** CSV 文本 → 行数组（复用 E6 解析规则：字段首引号/逗号/全角逗号） */
  _parseCsv(text, delim) {
    const t = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const D = delim ? String(delim).slice(0, 1) : ",";
    const rows = [];
    let row = [], cur = "", inQ = false, atStart = true;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (inQ) {
        if (ch === '"') {
          if (t[i + 1] === '"') { cur += '"'; i++; }
          else inQ = false;
        } else cur += ch;
      } else if (ch === '"' && atStart) inQ = true;
      else if (ch === D || (!D.match(/\s/) && ch === "，" && D === ",")) { row.push(cur); cur = ""; atStart = true; }
      else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; atStart = true; }
      else {
        cur += ch;
        if (ch !== " " && ch !== "\t") atStart = false;
      }
    }
    if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
    return rows.filter((r) => r.length && !(r.length === 1 && String(r[0]).trim() === ""));
  },

  /** CSV 文件/文本 → 表（表头映射列，批量插入） */
  async importCsv(name, table, source, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const o = opts || {};
    let text = "";
    const src = String(source || "");
    if (src && fs.existsSync(src) && fs.statSync(src).isFile()) {
      const buf = fs.readFileSync(src);
      if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) text = buf.slice(3).toString("utf8");
      else {
        try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); }
        catch (_) { text = new TextDecoder("gbk").decode(buf); }
      }
    } else {
      text = src;
    }
    if (!text.trim()) return { ok: false, error: "CSV 为空" };
    const rows = this._parseCsv(text, o.delimiter);
    if (!rows.length) return { ok: false, error: "CSV 无有效行" };
    const hasHeader = o.hasHeader !== false && o.hasHeader !== "false";
    let cols = Array.isArray(o.columns) && o.columns.length
      ? o.columns.map((c) => String(c).trim())
      : (hasHeader ? rows[0].map((c) => String(c).trim()) : rows[0].map((_, i) => "col" + (i + 1)));
    const dataRows = hasHeader ? rows.slice(1) : rows;
    if (!dataRows.length) return { ok: false, error: "CSV 无数据行" };
    // 可选清空表
    if (o.truncate === true || o.truncate === "true") {
      const tr = await this.exec(name, `DELETE FROM ${tbl.split(".").map((p) => this._quoteIdent(chk.ent.kind, p)).join(".")}`);
      if (!tr.ok) return { ok: false, error: "清空表失败: " + tr.error };
    }
    const kind = chk.ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    const tblSql = tbl.split(".").map(qi).join(".");
    const batchSize = Math.max(1, Math.min(500, Number(o.batchSize) || 100));
    let inserted = 0;
    for (let i = 0; i < dataRows.length; i += batchSize) {
      const chunk = dataRows.slice(i, i + batchSize);
      const valuesSql = chunk.map((r) => {
        const cells = cols.map((_, j) => this._sqlLit(r[j]));
        return `(${cells.join(", ")})`;
      }).join(", ");
      const sql = `INSERT INTO ${tblSql} (${cols.map(qi).join(", ")}) VALUES ${valuesSql}`;
      const ins = await this.exec(name, sql);
      if (!ins.ok) return { ok: false, error: `第 ${i + 1} 行起插入失败: ${ins.error}`, inserted };
      inserted += ins.rows || chunk.length;
    }
    return { ok: true, table: tbl, inserted, columns: cols };
  },

  /** JSON 数组文件/文本 → 表 */
  async importJson(name, table, source, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const o = opts || {};
    let text = "";
    const src = String(source || "");
    if (src && fs.existsSync(src) && fs.statSync(src).isFile()) {
      text = fs.readFileSync(src, "utf8").replace(/^\uFEFF/, "");
    } else {
      text = src;
    }
    let arr = null;
    try {
      arr = JSON.parse(text);
    } catch (e) {
      return { ok: false, error: "JSON 解析失败: " + (e && e.message) };
    }
    if (!Array.isArray(arr) || !arr.length) return { ok: false, error: "JSON 须为非空数组" };
    const objs = arr.filter((x) => x && typeof x === "object" && !Array.isArray(x));
    if (!objs.length) return { ok: false, error: "JSON 数组无有效对象行" };
    const cols = Array.isArray(o.columns) && o.columns.length
      ? o.columns.map((c) => String(c).trim())
      : Object.keys(objs[0]);
    if (o.truncate === true || o.truncate === "true") {
      const tr = await this.exec(name, `DELETE FROM ${tbl.split(".").map((p) => this._quoteIdent(chk.ent.kind, p)).join(".")}`);
      if (!tr.ok) return { ok: false, error: "清空表失败: " + tr.error };
    }
    const kind = chk.ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    const tblSql = tbl.split(".").map(qi).join(".");
    const batchSize = Math.max(1, Math.min(500, Number(o.batchSize) || 100));
    let inserted = 0;
    for (let i = 0; i < objs.length; i += batchSize) {
      const chunk = objs.slice(i, i + batchSize);
      const valuesSql = chunk.map((r) => {
        const cells = cols.map((c) => this._sqlLit(r[c]));
        return `(${cells.join(", ")})`;
      }).join(", ");
      const sql = `INSERT INTO ${tblSql} (${cols.map(qi).join(", ")}) VALUES ${valuesSql}`;
      const ins = await this.exec(name, sql);
      if (!ins.ok) return { ok: false, error: `第 ${i + 1} 行起插入失败: ${ins.error}`, inserted };
      inserted += ins.rows || chunk.length;
    }
    return { ok: true, table: tbl, inserted, columns: cols };
  },

  /** 整表导出（csv/json；xlsx 由 main 层走 ExcelEngine） */
  async exportTable(name, table, filePath, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const p = String(filePath || "").trim();
    if (!p) return { ok: false, error: "请指定导出路径" };
    const o = opts || {};
    const kind = chk.ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    const tblSql = tbl.split(".").map(qi).join(".");
    const sql = `SELECT * FROM ${tblSql}`;
    const q = await this.query(name, sql);
    if (!q.ok) return q;
    const ext = (String(o.format || "").toLowerCase() || path.extname(p).toLowerCase().replace(".", ""));
    if (ext === "json") {
      return this.exportJson(name, "", p, { ...o, rows: q.rows });
    }
    if (ext === "xlsx") {
      return { ok: true, needXlsx: true, rows: q.rows, columns: q.columns, path: p, table: tbl, count: q.rows.length };
    }
    return this.exportCsv(name, "", p, { ...o, rows: q.rows, columns: q.columns });
  },

  /** 解析聚合串："sum:金额,avg:数量,count:*" → [{fn,col}] */
  _parseAggs(aggs) {
    if (Array.isArray(aggs)) {
      return aggs.map((a) => ({
        fn: String(a.fn || a.func || "sum").toLowerCase(),
        col: String(a.col || a.column || a.name || "*"),
      })).filter((a) => ["sum", "avg", "count", "min", "max"].includes(a.fn));
    }
    const t = String(aggs || "").trim();
    if (!t) return [];
    if (t.startsWith("[")) {
      try { return this._parseAggs(JSON.parse(t)); } catch (_) { return []; }
    }
    return t.split(/[,，]/).map((s) => {
      const m = s.trim().match(/^(sum|avg|average|count|min|max)\s*[::]\s*(.+)$/i);
      if (!m) return null;
      return { fn: m[1].toLowerCase(), col: m[2].trim() };
    }).filter(Boolean).map((a) => ({ fn: a.fn === "average" ? "avg" : a.fn, col: a.col }));
  },

  /** 数据透视：GROUP BY 汇总（多分组列 + 多聚合） */
  async pivot(name, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const o = opts || {};
    const table = String(o.table || "").trim();
    if (!table) return { ok: false, error: "请显式指定表名" };
    // 分组列
    let gcols = o.groupBy;
    if (typeof gcols === "string") gcols = gcols.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    if (!Array.isArray(gcols) || !gcols.length) return { ok: false, error: "请指定分组列（groupBy）" };
    const aggs = this._parseAggs(o.aggs);
    if (!aggs.length) return { ok: false, error: "请指定聚合（如 sum:金额,avg:数量）" };
    const kind = chk.ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    // WHERE 构建：优先结构化 conditions（安全），回退原样 where（兼容）
    const condSql = this.buildWhereFromConditions(o.conditions, kind);
    const whereRaw = String(o.where || "").trim();
    const where = condSql || whereRaw;
    const tblSql = table.split(".").map(qi).join(".");
    const whereSql = where ? ` WHERE ${where}` : "";
    const parts = [];
    gcols.forEach((g) => parts.push(qi(g)));
    aggs.forEach((a) => {
      const fn = a.fn.toUpperCase();
      const arg = a.col === "*" || a.col.toLowerCase() === "count" ? "*" : qi(a.col);
      const alias = a.col === "*" ? "count" : `${a.col}_${a.fn}`;
      parts.push(`${fn}(${arg}) AS ${qi(alias)}`);
    });
    const sql = `SELECT ${parts.join(", ")} FROM ${tblSql}${whereSql} GROUP BY ${gcols.map(qi).join(", ")}`;
    const r = await this.query(name, sql);
    if (!r.ok) return r;
    return {
      ok: true,
      rows: r.rows,
      count: r.rows.length,
      columns: r.columns,
      groupBy: gcols,
      aggs,
      sql,
    };
  },

  /** 值 → SQL 字面量 */
  _sqlLit(v) {
    if (v == null || v === "") return "NULL";
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
    if (typeof v === "boolean") return v ? "1" : "0";
    const s = String(v);
    // 数字字符串保持数字
    if (/^-?\d+(\.\d+)?$/.test(s.trim())) return s.trim();
    return "'" + s.replace(/'/g, "''") + "'";
  },

  /** 解析 values：JSON 对象 / JSON 数组 / CSV（配 columns） */
  _parseValues(values, columns) {
    let obj = values;
    if (typeof values === "string") {
      const t = values.trim();
      if (t.startsWith("{") || t.startsWith("[")) {
        try { obj = JSON.parse(t); } catch (_) { obj = null; }
      } else if (Array.isArray(columns) && columns.length) {
        // "a,b,c" CSV 配 columns
        const parts = t.split(/[,，]/).map((s) => s.trim());
        obj = {};
        columns.forEach((c, i) => (obj[c] = parts[i] != null ? parts[i] : ""));
      } else {
        obj = null;
      }
    }
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : null;
  },

  /** 新增一行 */
  async insertRow(name, table, values, opts) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const o = opts || {};
    const cols = Array.isArray(o.columns) ? o.columns : (typeof o.columns === "string" && o.columns ? o.columns.split(/[,，]/).map((s) => s.trim()).filter(Boolean) : []);
    const obj = this._parseValues(values, cols);
    if (!obj || !Object.keys(obj).length) return { ok: false, error: "请提供行数据（JSON 对象）" };
    const kind = chk.ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    const tblSql = tbl.split(".").map(qi).join(".");
    const names = Object.keys(obj);
    const sql = `INSERT INTO ${tblSql} (${names.map(qi).join(", ")}) VALUES (${names.map((k) => this._sqlLit(obj[k])).join(", ")})`;
    const r = await this.exec(name, sql);
    if (!r.ok) return r;
    return { ok: true, table: tbl, insertId: r.insertId, rows: r.rows, values: obj };
  },

  /** 修改行（WHERE 必填，防误全表） */
  async updateRow(name, table, values, where) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const w = String(where || "").trim();
    if (!w) return { ok: false, error: "请显式指定 WHERE 条件（防误改全表）" };
    const cols = [];
    const obj = this._parseValues(values, cols);
    if (!obj || !Object.keys(obj).length) return { ok: false, error: "请提供修改数据（JSON 对象）" };
    const kind = chk.ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    const tblSql = tbl.split(".").map(qi).join(".");
    const sets = Object.keys(obj).map((k) => `${qi(k)}=${this._sqlLit(obj[k])}`).join(", ");
    const sql = `UPDATE ${tblSql} SET ${sets} WHERE ${w}`;
    const r = await this.exec(name, sql);
    if (!r.ok) return r;
    return { ok: true, table: tbl, rows: r.rows, values: obj };
  },

  /** 删除行（WHERE 必填，防误删全表） */
  async deleteRow(name, table, where) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const w = String(where || "").trim();
    if (!w) return { ok: false, error: "请显式指定 WHERE 条件（防误删全表）" };
    const kind = chk.ent.kind;
    const qi = (n) => this._quoteIdent(kind, n);
    const tblSql = tbl.split(".").map(qi).join(".");
    const sql = `DELETE FROM ${tblSql} WHERE ${w}`;
    const r = await this.exec(name, sql);
    if (!r.ok) return r;
    return { ok: true, table: tbl, rows: r.rows };
  },

  /** 行数组 → CSV 文本（UTF-8 BOM + CRLF + RFC4180 引号） */
  _rowsToCsv(rows, opts) {
    const o = opts || {};
    const delim = o.delimiter ? String(o.delimiter).slice(0, 1) : ",";
    const withHeader = o.header !== false && o.header !== "false";
    const list = Array.isArray(rows) ? rows : [];
    const cols = o.columns && o.columns.length
      ? o.columns
      : list.length ? Object.keys(list[0]) : [];
    const esc = (v) => {
      const s = v == null ? "" : (typeof v === "object" ? JSON.stringify(v) : String(v));
      return new RegExp(`[",\r\n${delim === "\t" ? "\t" : delim.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}]`).test(s)
        ? '"' + s.replace(/"/g, '""') + '"'
        : s;
    };
    const lines = [];
    if (withHeader && cols.length) lines.push(cols.map(esc).join(delim));
    for (const r of list) lines.push(cols.map((c) => esc(r[c])).join(delim));
    return "\uFEFF" + lines.join("\r\n");
  },

  /** 导出查询结果为 CSV 文件 */
  async exportCsv(name, sql, filePath, opts) {
    const o = opts || {};
    let rows = null, columns = null;
    if (o.rows != null) {
      rows = Array.isArray(o.rows) ? o.rows : [];
    } else {
      const q = String(sql || "").trim();
      if (!q) return { ok: false, error: "请提供 SQL 或行数据" };
      const r = await this.query(name, q);
      if (!r.ok) return r;
      rows = r.rows;
      columns = r.columns;
    }
    const p = String(filePath || "").trim();
    if (!p) return { ok: false, error: "请指定导出路径" };
    try {
      const dir = path.dirname(path.resolve(p));
      if (dir && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const text = this._rowsToCsv(rows, { ...o, columns });
      fs.writeFileSync(p, text, "utf8");
      return { ok: true, path: p, count: rows.length, format: "csv" };
    } catch (e) {
      return { ok: false, error: `导出失败: ${e && e.message}` };
    }
  },

  /** 导出查询结果为 JSON 文件 */
  async exportJson(name, sql, filePath, opts) {
    const o = opts || {};
    let rows = null;
    if (o.rows != null) {
      rows = Array.isArray(o.rows) ? o.rows : [];
    } else {
      const q = String(sql || "").trim();
      if (!q) return { ok: false, error: "请提供 SQL 或行数据" };
      const r = await this.query(name, q);
      if (!r.ok) return r;
      rows = r.rows;
    }
    const p = String(filePath || "").trim();
    if (!p) return { ok: false, error: "请指定导出路径" };
    try {
      const dir = path.dirname(path.resolve(p));
      if (dir && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const pretty = o.pretty !== false && o.pretty !== "false";
      fs.writeFileSync(p, JSON.stringify(rows, null, pretty ? 2 : 0), "utf8");
      return { ok: true, path: p, count: rows.length, format: "json" };
    } catch (e) {
      return { ok: false, error: `导出失败: ${e && e.message}` };
    }
  },

  /** 列出表索引 */
  async listIndexes(name, table) {
    const chk = this.resolveConn(name);
    if (!chk.ok) return chk;
    const tbl = String(table || "").trim();
    if (!tbl) return { ok: false, error: "请显式指定表名" };
    const ent = chk.ent;
    const run = async () => {
      if (ent.kind === "mysql") {
        const [rows] = await ent.client.query(
          "SHOW INDEX FROM `" + tbl.replace(/`/g, "``") + "`"
        );
        return {
          rows: rows.map((r) => ({
            name: r.Key_name, column: r.Column_name,
            unique: Number(r.Non_unique) === 0,
            primary: r.Key_name === "PRIMARY",
          })),
          count: rows.length,
        };
      }
      if (ent.kind === "postgresql") {
        const r = await ent.client.query(
          `SELECT indexname AS name, indexdef AS column, (indexdef LIKE '%UNIQUE%') AS unique, (indexdef LIKE '%pkey%') AS primary FROM pg_indexes WHERE tablename = $1`,
          [tbl]
        );
        return { rows: r.rows || [], count: (r.rows || []).length };
      }
      if (ent.kind === "sqlite") {
        const list = ent.client.prepare(`PRAGMA index_list("${tbl.replace(/"/g, '""')}")`).all();
        return {
          rows: list.map((r) => ({
            name: r.name, column: "",
            unique: !!r.unique, primary: r.origin === "pk",
          })),
          count: list.length,
        };
      }
      if (ent.kind === "sqlserver") {
        const r = await ent.client.request().query(
          `SELECT i.name AS name, c.name AS column, (i.is_unique=1) AS [unique], (i.is_primary_key=1) AS [primary] FROM sys.indexes i JOIN sys.index_columns ic ON i.object_id=ic.object_id AND i.index_id=ic.index_id JOIN sys.columns c ON ic.object_id=c.object_id AND ic.column_id=c.column_id WHERE i.object_id = OBJECT_ID('${tbl.replace(/'/g, "''")}')`
        );
        const list = r.recordset || [];
        return { rows: list, count: list.length };
      }
      if (ent.kind === "oracle") {
        const r = await ent.client.execute(
          `SELECT index_name AS name, column_name AS column, (uniqueness='UNIQUE') AS "unique", '' AS primary FROM user_ind_columns c JOIN user_indexes i ON c.index_name=i.index_name WHERE c.table_name = :t`,
          [tbl.toUpperCase()]
        );
        return { rows: r.rows || [], count: (r.rows || []).length };
      }
      throw new Error("不支持的连接类型: " + ent.kind);
    };
    const r = await withRetry(ent, run);
    if (!r.ok) return { ok: false, error: `查询失败: ${r.error}` };
    return { ok: true, ...r.value, table: tbl };
  },
};

module.exports = { DbEngine };
