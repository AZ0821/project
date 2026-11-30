/* ═══ db.* 命令模块（数据域）═══ */
"use strict";

function _varsGet(vars, key) {
  if (vars instanceof Map) return vars.get(key);
  return vars ? _varsGet(vars, key) : undefined;
}
function _varsSet(vars, key, value) {
  if (vars instanceof Map) vars.set(key, value);
  else if (vars) _varsSet(vars, key, value);
}
function _varsHas(vars, key) {
  if (vars instanceof Map) return vars.has(key);
  return vars && _varsHas(vars, key);
}
const { _excelCall } = require("./office-utils.js");
const ExcelEngine = require("../excel-engine.js").ExcelEngine || require("../excel-engine.js");
const fs = require("fs");
const path = require("path");
const DbEngine = require("../db-engine.js").DbEngine || require("../db-engine.js");

module.exports = {
  "db.connect": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("var", "db1") || "db1");
      const cfg = {
        dbType: V("dbType", "mysql"),
        host: V("host", ""), port: V("port", ""),
        user: V("user", ""), password: V("password", ""),
        database: V("database", ""),
        instanceName: V("instanceName", ""), auth: V("auth", "sql"),
        mode: V("mode", "service"), service: V("service", "orcl"), role: V("role", "NORMAL"),
        schema: V("schema", "public"), ssl: V("ssl", false),
        file: V("file", ""), readOnly: V("readOnly", false),
        charset: V("charset", ""),
      };
      const r = await DbEngine.connect(name, cfg);
      return r.ok
        ? {
          ok: true,
          detail: `已创建连接 ${r.name}（${r.type} · ${r.detail}）`,
          vars: { [r.name]: r.name, [r.name + "_type"]: r.type },
        }
        : { ok: false, error: r.error };
  },

  "db.close": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const r = await DbEngine.close(name);
      return r.ok ? { ok: true, detail: `已关闭连接 ${r.name}` } : { ok: false, error: r.error };
    },

  "db.query": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const sql = String(VSql("sql", "") || "");
      const varName = String(V("var", "rows") || "rows");
      const r = await DbEngine.query(name, sql);
      SqlStore.record(sql, { conn: name, action: "query", ok: r.ok, kind: "sql" });
      return r.ok
        ? {
          ok: true,
          detail: `${varName} = ${r.count} 行${r.columns.length ? "（" + r.columns.join(",") + "）" : ""}`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count, [varName + "_columns"]: r.columns },
          count: r.count,
        }
        : { ok: false, error: r.error };
  },

  "db.exec": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const sql = String(VSql("sql", "") || "");
      const varName = String(V("var", "result") || "result");
      const r = await DbEngine.exec(name, sql);
      SqlStore.record(sql, { conn: name, action: "exec", ok: r.ok, kind: "sql" });
      return r.ok
        ? {
          ok: true,
          detail: `${varName}_rows = ${r.rows}${r.insertId != null ? `，${varName}_id = ${r.insertId}` : ""}`,
          vars: { [varName + "_rows"]: r.rows, [varName + "_id"]: r.insertId },
          rows: r.rows, insertId: r.insertId,
        }
        : { ok: false, error: r.error };
    },

  "db.queryAll": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      let sqls = ins.sqls != null ? VSql("sqls", "") : VSql("queries", "");
      // 数组变量直传
      if (typeof sqls === "string" && vars && _varsHas(vars, String(ins.sqls))) {
        sqls = _varsGet(vars, String(ins.sqls));
      }
      const varName = String(V("var", "sets") || "sets");
      const r = await DbEngine.queryAll(name, sqls);
      SqlStore.record(typeof sqls === "string" ? sqls : JSON.stringify(sqls), { conn: name, action: "queryAll", ok: r.ok, kind: "sql" });
      return r.ok
        ? {
          ok: true,
          detail: `${varName} = ${r.count} 组结果（共 ${r.totalRows} 行）`,
          vars: { [varName]: r.results, [varName + "_count"]: r.count, [varName + "_totalRows"]: r.totalRows },
          count: r.count,
        }
        : { ok: false, error: r.error, results: r.results, failedAt: r.failedAt };
  },

  "db.batch": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      let sqls = ins.sqls != null ? VSql("sqls", "") : "";
      if (typeof ins.sqls === "string" && vars && _varsHas(vars, ins.sqls)) {
        sqls = _varsGet(vars, ins.sqls);
      }
      const varName = String(V("var", "batch") || "batch");
      const opts = {
        transaction: V("transaction", true),
        stopOnError: V("stopOnError", true),
      };
      const r = await DbEngine.batch(name, sqls, opts);
      SqlStore.record(typeof sqls === "string" ? sqls : JSON.stringify(sqls), { conn: name, action: "batch", ok: r.ok, kind: "sql" });
      const varsOut = {
        [varName]: r.items,
        [varName + "_count"]: r.count,
        [varName + "_ok"]: r.okCount,
        [varName + "_fail"]: r.failCount,
      };
      return r.ok
        ? {
          ok: true,
          detail: `${varName}：成功 ${r.okCount} 条${opts.transaction !== false ? "（事务）" : ""}`,
          vars: varsOut,
          count: r.count,
        }
        : { ok: false, error: r.error || `批量执行失败`, vars: varsOut };
    },

  "db.listTables": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const varName = String(V("var", "tables") || "tables");
      const r = await DbEngine.listTables(name);
      return r.ok
        ? {
          ok: true,
          detail: `${varName} = ${r.count} 张表`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count },
          count: r.count,
        }
        : { ok: false, error: r.error };
  },

  "db.listColumns": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const varName = String(V("var", "columns") || "columns");
      const r = await DbEngine.listColumns(name, table);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} · ${r.count} 个字段`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count, [varName + "_table"]: r.table },
          count: r.count,
        }
        : { ok: false, error: r.error };
  },

  "db.listIndexes": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const varName = String(V("var", "indexes") || "indexes");
      const r = await DbEngine.listIndexes(name, table);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} · ${r.count} 个索引项`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count },
          count: r.count,
        }
        : { ok: false, error: r.error };
    },

  "db.begin": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const r = await DbEngine.begin(name);
      return r.ok ? { ok: true, detail: `已开启事务（${r.name}）` } : { ok: false, error: r.error };
  },

  "db.commit": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const r = await DbEngine.commit(name);
      return r.ok ? { ok: true, detail: `事务已提交（${r.name}）` } : { ok: false, error: r.error };
  },

  "db.rollback": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const r = await DbEngine.rollback(name);
      return r.ok ? { ok: true, detail: `事务已回滚（${r.name}）` } : { ok: false, error: r.error };
    },

  "db.exportCsv": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const sql = String(VSql("sql", "") || "");
      const rowsVar = String(V("rowsVar", "") || "");
      const p = String(V("path", "") || "");
      const varName = String(V("var", "") || "");
      const opts = {
        delimiter: V("delimiter", ","),
        header: V("header", true),
        rows: rowsVar && vars && Array.isArray(_varsGet(vars, rowsVar)) ? _varsGet(vars, rowsVar) : null,
      };
      const r = await DbEngine.exportCsv(name, sql, p, opts);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `已导出 ${r.count} 行 → ${r.path}`,
        vars: varName ? { [varName]: r.count } : {},
        path: r.path, count: r.count,
      };
  },

  "db.exportJson": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const sql = String(VSql("sql", "") || "");
      const rowsVar = String(V("rowsVar", "") || "");
      const p = String(V("path", "") || "");
      const varName = String(V("var", "") || "");
      const opts = {
        pretty: V("pretty", true),
        rows: rowsVar && vars && Array.isArray(_varsGet(vars, rowsVar)) ? _varsGet(vars, rowsVar) : null,
      };
      const r = await DbEngine.exportJson(name, sql, p, opts);
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        detail: `已导出 ${r.count} 行 → ${r.path}`,
        vars: varName ? { [varName]: r.count } : {},
        path: r.path, count: r.count,
      };
    },

  "db.sqlHistory": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "sqlHistory") || "sqlHistory");
      const limit = Math.max(1, Number(V("limit", 50)) || 50);
      const r = SqlStore.listHistory(limit);
      return {
        ok: true,
        detail: `${varName} = ${r.count} 条历史（共 ${r.total}）`,
        vars: { [varName]: r.items, [varName + "_count"]: r.count },
        count: r.count,
      };
  },

  "db.sqlHistoryClear": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = SqlStore.clearHistory();
      return { ok: true, detail: `已清空历史 ${r.cleared} 条` };
  },

  "db.sqlFavAdd": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("name", "") || "");
      const sql = String(V("sql", "") || "");
      const r = SqlStore.addFav(name, sql);
      return r.ok
        ? { ok: true, detail: `已收藏「${r.item.name}」${r.updated ? "（更新）" : ""}`, item: r.item }
        : { ok: false, error: r.error };
  },

  "db.sqlFavList": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "sqlFavs") || "sqlFavs");
      const r = SqlStore.listFavs();
      return {
        ok: true,
        detail: `${varName} = ${r.count} 条收藏`,
        vars: { [varName]: r.items, [varName + "_count"]: r.count },
        count: r.count,
      };
  },

  "db.sqlFavDel": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("name", "") || "");
      const r = SqlStore.delFav(name);
      return r.ok ? { ok: true, detail: `已删除收藏「${r.item.name}」` } : { ok: false, error: r.error };
    },

  "db.pageQuery": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const varName = String(V("var", "pageRows") || "pageRows");
      const opts = {
        table: V("table", ""),
        page: V("page", 1),
        pageSize: V("pageSize", 20),
        sortBy: V("sortBy", ""),
        sortDir: V("sortDir", "asc"),
        conditions: VSql("conditions", ""),
        where: VSql("where", ""),
      };
      const r = await DbEngine.pageQuery(name, opts);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 第 ${r.page}/${r.pages} 页 · ${r.count} 行（共 ${r.total}）`,
          vars: {
            [varName]: r.rows,
            [varName + "_count"]: r.count,
            [varName + "_total"]: r.total,
            [varName + "_page"]: r.page,
            [varName + "_pages"]: r.pages,
          },
          count: r.count, total: r.total, page: r.page, pages: r.pages,
        }
        : { ok: false, error: r.error };
    },

  "db.insertRow": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const values = ins.values != null ? V("values", ins.values) : "";
      const columns = String(V("columns", "") || "");
      const varName = String(V("var", "ins") || "ins");
      const r = await DbEngine.insertRow(name, table, values, {
        columns: columns ? columns.split(/[,，]/).map((s) => s.trim()).filter(Boolean) : [],
      });
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 新增 1 行${r.insertId != null ? `（id=${r.insertId}）` : ""}`,
          vars: { [varName + "_id"]: r.insertId, [varName + "_rows"]: r.rows },
          insertId: r.insertId,
        }
        : { ok: false, error: r.error };
  },

  "db.updateRow": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const values = ins.values != null ? V("values", ins.values) : "";
      const where = String(VSql("where", "") || "");
      const varName = String(V("var", "upd") || "upd");
      const r = await DbEngine.updateRow(name, table, values, where);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 修改 ${r.rows} 行`,
          vars: { [varName + "_rows"]: r.rows },
          rows: r.rows,
        }
        : { ok: false, error: r.error };
  },

  "db.deleteRow": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const where = String(VSql("where", "") || "");
      const varName = String(V("var", "del") || "del");
      const r = await DbEngine.deleteRow(name, table, where);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 删除 ${r.rows} 行`,
          vars: { [varName + "_rows"]: r.rows },
          rows: r.rows,
        }
        : { ok: false, error: r.error };
    },

  "db.pivot": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const varName = String(V("var", "pivot") || "pivot");
      const r = await DbEngine.pivot(name, {
        table: V("table", ""),
        groupBy: V("groupBy", ""),
        aggs: V("aggs", ""),
        conditions: VSql("conditions", ""),
        where: VSql("where", ""),
      });
      return r.ok
        ? {
          ok: true,
          detail: `${varName} = ${r.count} 组（${r.groupBy.join("+")} × ${r.aggs.length} 聚合）`,
          vars: { [varName]: r.rows, [varName + "_count"]: r.count, [varName + "_columns"]: r.columns },
          count: r.count,
        }
        : { ok: false, error: r.error };
  },

  "db.chart": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      // DB → Excel 图表链路：取数(透视/查询) → 写表 → COM 插图 → 保存
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const sql = String(VSql("sql", "") || "");
      const groupBy = String(V("groupBy", "") || "");
      const aggs = String(V("aggs", "") || "");
      const where = String(VSql("where", "") || "");
      const chartType = String(V("chartType", "bar") || "bar");
      const title = String(V("title", "") || "");
      const sheet = String(V("sheet", "汇总") || "汇总");
      const wbVar = String(V("wbVar", "chartWb") || "chartWb");
      const outPath = String(V("path", "") || "");
      const varName = String(V("var", "chart") || "chart");

      // 1) 取数
      let rows = [];
      if (groupBy && aggs) {
        const p = await DbEngine.pivot(name, { table, groupBy, aggs, where });
        if (!p.ok) return { ok: false, error: `取数失败: ${p.error}` };
        rows = p.rows;
      } else if (sql) {
        const q = await DbEngine.query(name, sql);
        if (!q.ok) return { ok: false, error: `取数失败: ${q.error}` };
        rows = q.rows;
      } else {
        return { ok: false, error: "请提供 groupBy+aggs 或 sql" };
      }
      if (!rows.length) return { ok: false, error: "无数据可绘图" };

      // 2) 写入文件引擎工作簿
      const cols = Object.keys(rows[0]);
      const grid = [cols, ...rows.map((r) => cols.map((c) => (r[c] == null ? "" : r[c])))];
      await ExcelEngine.open("", wbVar);
      const wr = await _excelCall("writeRange", wbVar, sheet, "A1", grid);
      const range = wr.ok ? `A1:${wr.endAddr}` : `A1:Z${grid.length}`;

      // 3) COM 插图
      const lv = await ExcelAppEngine.launch(wbVar + "_app", "auto");
      if (!lv.ok) return { ok: false, error: `启动 Excel/WPS 失败: ${lv.error}` };
      const appName = wbVar + "_app";
      let saved = outPath;
      try {
        if (outPath) {
          const sv0 = await _excelCall("save", wbVar, outPath);
          if (!sv0.ok) return sv0;
          const op = await ExcelAppEngine.openApp(appName, outPath);
          if (!op.ok) return { ok: false, error: `应用内打开失败: ${op.error}` };
        } else {
          // 无路径：先存临时文件再开
          saved = path.join(require("os").tmpdir(), `db-chart-${Date.now()}.xlsx`);
          const sv0 = await _excelCall("save", wbVar, saved);
          if (!sv0.ok) return sv0;
          const op = await ExcelAppEngine.openApp(appName, saved);
          if (!op.ok) return { ok: false, error: `应用内打开失败: ${op.error}` };
        }
        const ch = await ExcelAppEngine.chart(appName, sheet, range, chartType, title, "F2");
        if (!ch.ok) return { ok: false, error: `插入图表失败: ${ch.error}` };
        const sv1 = await ExcelAppEngine.saveApp(appName, saved);
        if (!sv1.ok) return { ok: false, error: `保存失败: ${sv1.error}` };
      } finally {
        await ExcelAppEngine.closeApp(appName, false);
      }
      return {
        ok: true,
        detail: `图表已生成：${title || chartType} · ${rows.length} 行 → ${saved}`,
        vars: {
          [varName + "_path"]: saved,
          [varName + "_rows"]: rows.length,
          [wbVar]: wbVar,
        },
        path: saved,
      };
    },

  "db.importCsv": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const source = String(V("source", "") || V("path", "") || "");
      const varName = String(V("var", "import") || "import");
      const opts = {
        hasHeader: V("hasHeader", true),
        truncate: V("truncate", false),
        delimiter: V("delimiter", ","),
        batchSize: V("batchSize", 100),
      };
      const r = await DbEngine.importCsv(name, table, source, opts);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 导入 ${r.inserted} 行（${r.columns.length} 列）`,
          vars: { [varName + "_rows"]: r.inserted, [varName + "_columns"]: r.columns },
          inserted: r.inserted,
        }
        : { ok: false, error: r.error, inserted: r.inserted };
  },

  "db.importJson": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const source = String(V("source", "") || V("path", "") || "");
      const varName = String(V("var", "import") || "import");
      const opts = {
        truncate: V("truncate", false),
        batchSize: V("batchSize", 100),
      };
      const r = await DbEngine.importJson(name, table, source, opts);
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} 导入 ${r.inserted} 行（${r.columns.length} 列）`,
          vars: { [varName + "_rows"]: r.inserted, [varName + "_columns"]: r.columns },
          inserted: r.inserted,
        }
        : { ok: false, error: r.error, inserted: r.inserted };
  },

  "db.exportTable": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const table = String(V("table", "") || "");
      const p = String(V("path", "") || "");
      const varName = String(V("var", "export") || "export");
      const fmt = String(V("format", "") || "");
      const r = await DbEngine.exportTable(name, table, p, { format: fmt });
      if (!r.ok) return { ok: false, error: r.error };
      if (r.needXlsx) {
        // xlsx：走文件引擎（表头 + 行）
        const cols = r.columns && r.columns.length ? r.columns : (r.rows.length ? Object.keys(r.rows[0]) : []);
        const grid = [cols, ...r.rows.map((row) => cols.map((c) => (row[c] == null ? "" : row[c])))];
        await ExcelEngine.open("", "expwb");
        await ExcelEngine.writeRange("expwb", "Sheet1", "A1", grid);
        const sv = await ExcelEngine.save("expwb", r.path);
        await ExcelEngine.close("expwb");
        if (!sv.ok) return sv;
        return {
          ok: true,
          detail: `${r.table} 导出 ${r.count} 行 → ${r.path}`,
          vars: { [varName + "_rows"]: r.count },
          path: r.path,
        };
      }
      return {
        ok: true,
        detail: `${table || "表"} 导出 ${r.count} 行 → ${r.path}`,
        vars: { [varName + "_rows"]: r.count },
        path: r.path,
      };
    },

  "db.runScript": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      let source = ins.source != null ? V("source", ins.source) : V("sql", "");
      if (typeof ins.source === "string" && vars && _varsHas(vars, ins.source)) {
        source = _varsGet(vars, ins.source);
      }
      const varName = String(V("var", "script") || "script");
      const sourceTypeRaw = String(V("sourceType", "") || "").trim();
      // 中英归一：自动判定/file/text
      const sourceType = sourceTypeRaw === "文件路径" ? "file" : sourceTypeRaw === "SQL文本" ? "text" : sourceTypeRaw || "";
      const opts = {
        stopOnError: V("stopOnError", true),
        transaction: V("transaction", false),
        sourceType,
      };
      const r = await DbEngine.runScript(name, source, opts);
      const varsOut = {
        [varName]: r.items,
        [varName + "_count"]: r.count,
        [varName + "_ok"]: r.okCount,
        [varName + "_fail"]: r.failCount,
      };
      return r.ok
        ? {
          ok: true,
          detail: `脚本执行 ${r.okCount}/${r.count} 条成功${opts.transaction ? "（事务）" : ""}`,
          vars: varsOut,
          count: r.count,
        }
        : { ok: false, error: r.error || "脚本执行失败", vars: varsOut };
  },

  "db.queryMany": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      // 注意：sql 不走 V() 展开——${key} 是按参数集替换的占位符，提前展开会被吃掉
      const sql = String(ins.sql != null ? ins.sql : "");
      let params = ins.paramsList != null ? ins.paramsList : ins.params;
      if (typeof params === "string" && vars && _varsHas(vars, String(ins.paramsList))) {
        params = _varsGet(vars, String(ins.paramsList));
      }
      const varName = String(V("var", "results") || "results");
      const opts = { stopOnError: V("stopOnError", true) };
      const r = await DbEngine.queryMany(name, sql, params, opts);
      const varsOut = {
        [varName]: r.results,
        [varName + "_count"]: r.count,
        [varName + "_ok"]: r.okCount,
        [varName + "_rows"]: r.totalRows,
      };
      return r.ok
        ? {
          ok: true,
          detail: `${varName}：${r.okCount}/${r.count} 组成功 · 共 ${r.totalRows} 行`,
          vars: varsOut,
          count: r.count,
        }
        : { ok: false, error: r.error || "批量查询失败", vars: varsOut };
    },

  "db.createTable": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const r = await DbEngine.createTable(name, V("table", ""), V("columns", ""), {
        ifNotExists: V("ifNotExists", false),
      });
      return r.ok
        ? { ok: true, detail: `已建表 ${r.table}（${r.columns.join(", ")}）`, sql: r.sql }
        : { ok: false, error: r.error };
  },

  "db.dropTable": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const r = await DbEngine.dropTable(name, V("table", ""));
      return r.ok ? { ok: true, detail: `已删除表 ${r.table}` } : { ok: false, error: r.error };
  },

  "db.addColumn": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const r = await DbEngine.addColumn(name, V("table", ""), V("columns", ""));
      return r.ok ? { ok: true, detail: `${r.table} 已加列 ${r.column}` } : { ok: false, error: r.error };
  },

  "db.truncateTable": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const r = await DbEngine.truncateTable(name, V("table", ""));
      return r.ok ? { ok: true, detail: `已清空表 ${r.table}（${r.rows} 行）` } : { ok: false, error: r.error };
    },

  "db.upsert": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const values = ins.values != null ? V("values", ins.values) : "";
      const r = await DbEngine.upsert(name, V("table", ""), values, V("keyCol", ""));
      return r.ok
        ? {
          ok: true,
          detail: `${r.table} ${r.action === "insert" ? "新增" : "更新"} 1 行（${r.keyColName || "key"}=${r.key}）`,
          vars: { upsert_action: r.action, upsert_id: r.insertId != null ? r.insertId : null },
          action: r.action,
        }
        : { ok: false, error: r.error };
  },

  "db.copyTable": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const r = await DbEngine.copyTable(name, V("srcTable", "") || V("src", ""), V("dstTable", "") || V("dst", ""), {
        withData: V("withData", true),
      });
      return r.ok
        ? { ok: true, detail: `${r.src} → ${r.dst}（${r.withData ? r.rows + " 行" : "仅结构"}）` }
        : { ok: false, error: r.error };
    },

  "db.assert": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const varName = String(V("var", "assert") || "assert");
      const r = await DbEngine.assertRow(name, {
        sql: ins.sql != null ? String(ins.sql) : "",
        table: V("table", ""),
        conditions: VSql("conditions", ""),
        where: VSql("where", ""),
        column: V("column", ""),
        mode: V("mode", "count"),
        expected: V("expected", ins.expected != null ? ins.expected : ""),
        operator: V("operator", "=="),
      });
      if (!r.ok) return { ok: false, error: r.error };
      return {
        ok: true,
        passed: r.passed,
        detail: r.passed
          ? `✓ 断言通过（${r.actual} ${r.operator} ${r.expected}）`
          : `✗ 断言失败（${r.actual} ${r.operator} ${r.expected}）`,
        vars: { [varName]: r.passed, [varName + "_actual"]: r.actual, [varName + "_expected"]: r.expected },
        // 断言失败时 ok 仍 true（步骤可读 vars），passed 标记结果
      };
    },

  "db.explain": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const name = String(V("conn", "") || "");
      const varName = String(V("var", "plan") || "plan");
      const r = await DbEngine.explain(name, String(ins.sql != null ? ins.sql : ""));
      return r.ok
        ? {
          ok: true,
          detail: `${varName} = ${r.count != null ? r.count : 0} 行计划${r.note ? "（" + r.note + "）" : ""}`,
          vars: { [varName]: r.plan, [varName + "_count"]: r.count != null ? r.count : 0 },
        }
        : { ok: false, error: r.error };
  },

  "db.status": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await DbEngine.status();
      return {
        ok: true,
        detail: `连接 ${r.count} 个`,
        vars: { dbConns: r.conns, dbConns_count: r.count },
        count: r.count,
      };
  },

  "db.test": async function (ins, ctx) {
    const { V, vars, fs, path, app, resolveVars, resolveMessage, sleep } = ctx;
    
      // 测试连接（不建句柄）——供 UI「🔌 测试连接」调用
      const cfg = {
        dbType: V("dbType", "mysql"),
        host: V("host", ""), port: V("port", ""),
        user: V("user", ""), password: V("password", ""),
        database: V("database", ""),
        instanceName: V("instanceName", ""), auth: V("auth", "sql"),
        mode: V("mode", "service"), service: V("service", "orcl"),
        schema: V("schema", "public"), ssl: V("ssl", false),
        file: V("file", ""), readOnly: V("readOnly", false),
      };
      const r = await DbEngine.test(cfg);
      return r.ok
        ? { ok: true, detail: `连接成功（${r.type}${r.version ? " · " + r.version : ""}）`, version: r.version }
        : { ok: false, error: r.error };
  },

};
