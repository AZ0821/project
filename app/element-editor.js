/* ═══════════════════════════════════════════════════════
   元素编辑器（M2）
   左：选择器列表（可编辑/排序/启用）
   中：页面预览 + 高亮 + 点选
   右：属性编辑
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let st = null; // editor state

  function ensureDom() {
    if (document.getElementById("el-edit-root")) return;
    const el = document.createElement("div");
    el.id = "el-edit-root";
    el.style.display = "none";
    el.innerHTML = `
      <div class="ee-backdrop">
        <div class="ee-modal">
          <div class="ee-head">
            <strong>元素编辑器</strong>
            <span class="muted" id="ee-kind"></span>
            <div class="ee-head-actions">
              <button class="btn sm" id="ee-repick">◎ 重新拾取</button>
              <button class="btn sm ghost" id="ee-test">测试匹配</button>
              <button class="btn sm" id="ee-cancel">取消</button>
              <button class="btn sm primary" id="ee-apply">应用</button>
            </div>
          </div>
          <div class="ee-body">
            <aside class="ee-left">
              <div class="ee-sec">
        <div id="selfHealPanel" style="margin-bottom:12px;padding:10px 12px;background:#f0f7ff;border:1px solid #b3d7ff;border-radius:8px;font-size:12px">
          <div style="font-weight:600;color:#0969da;margin-bottom:8px">📊 自愈记录</div>
          <div id="selfHealStats" style="color:#57606a">暂无记录</div>
        </div>
        选择器策略优先级（★=主选，↑↓ 调序）</div>
              <div class="ee-sels" id="ee-sels"></div>
              <button class="btn sm ghost" id="ee-add-sel" style="width:100%;margin-top:8px">+ 添加策略</button>
            </aside>
            <section class="ee-center">
              <div class="ee-sec">页面预览 <span class="muted" id="ee-page-label"></span></div>
              <div class="ee-preview" id="ee-preview"></div>
              <div class="ee-meta" id="ee-meta"></div>
            </section>
            <aside class="ee-right">
              <div class="ee-sec">元素结构（可视化 / 可编辑）</div>
              <pre class="ee-html" id="ee-html"></pre>
              <div class="ee-sec">属性表</div>
              <div class="ee-attrs" id="ee-attrs"></div>
              <button class="btn sm ghost" id="ee-add-attr" style="width:100%;margin-top:6px">+ 添加属性</button>
              <div class="ee-sec">匹配规则</div>
              <div class="ee-form" id="ee-form"></div>
              <div class="ee-sec">最终选择器</div>
              <div class="ee-final" id="ee-final"></div>
            </aside>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(el);
    bind();
  }

  function bind() {
    const $ = (s) => document.querySelector(s);
    $("#ee-cancel").onclick = close;
    $("#ee-apply").onclick = apply;
    $("#ee-test").onclick = testMatch;
    $("#ee-repick").onclick = () => {
      if (st && st.onRepick) st.onRepick();
      close();
    };
    $("#ee-add-sel").onclick = () => {
      st.draft.selectors.push({ enabled: true, strategy: "css", value: "", label: "自定义" });
      renderAll();
    };
  }

  function open(opts) {
    ensureDom();
    const src = opts.element || {};
    st = {
      onDone: opts.onDone,
      onRepick: opts.onRepick,
      commandId: opts.commandId || "",
      kind: opts.kind || "generic",
      pageHtml: opts.pageHtml || defaultPreviewHtml(src),
      draft: normalize(src),
    };
    document.getElementById("el-edit-root").style.display = "block";
    renderAll();
  }

  function close() {
    const r = document.getElementById("el-edit-root");
    if (r) r.style.display = "none";
    st = null;
  }

  function normalize(src) {
    const el = src && src.__type === "element" ? src : { ...src, __type: "element" };
    const sels = [];
    // 优先保留已有 strategies（自动拾取打分结果）
    if (Array.isArray(el.strategies) && el.strategies.length) {
      for (const s of el.strategies) {
        if (s && s.value) {
          sels.push({
            enabled: s.enabled !== false,
            strategy: s.kind || s.strategy || "css",
            value: s.value,
            label: s.label || s.kind || s.strategy || "css",
            score: s.score,
            id: s.id,
          });
        }
      }
    }
    if (!sels.length) {
      if (el.id) sels.push({ enabled: true, strategy: "id", value: el.id, label: "ID" });
      if (el.css) sels.push({ enabled: true, strategy: "css", value: el.css, label: "CSS" });
      if (el.xpath) sels.push({ enabled: true, strategy: "xpath", value: el.xpath, label: "XPath" });
      if (el.text) sels.push({ enabled: true, strategy: "text", value: el.text, label: "文本" });
      if (el.value && !sels.some((x) => x.value === el.value)) {
        sels.push({ enabled: true, strategy: el.strategy || "css", value: el.value, label: "主选择器" });
      }
    }
    if (Array.isArray(el.selectors) && el.selectors.length) {
      for (const s of el.selectors) {
        if (s && s.value && !sels.some((x) => x.strategy === (s.strategy || s.kind) && x.value === s.value)) {
          sels.push({
            enabled: s.enabled !== false,
            strategy: s.strategy || s.kind || "css",
            value: s.value,
            label: s.label || "自定义",
          });
        }
      }
    }
    if (!sels.length) sels.push({ enabled: true, strategy: "css", value: "", label: "CSS" });
    // 主选高亮：primary 对应项排在 activeIndex 0
    if (el.primary && el.strategies) {
      const pi = sels.findIndex((x) => x.id === el.primary);
      if (pi > 0) {
        const [p0] = sels.splice(pi, 1);
        sels.unshift(p0);
      }
    }
    return {
      name: el.name || "",
      tag: el.tag || "",
      id: el.id || "",
      nameAttr: (el.attrs && el.attrs.name) || "",
      className: (el.attrs && el.attrs.class) || "",
      text: el.text || "",
      nth: el.nth || 1,
      timeout: el.timeout || 5,
      bbox: el.bbox || null,
      attrs: el.attrs || {},
      strategies: el.strategies || null,
      primary: el.primary || "",
      kind: el.kind || "",
      selectors: sels,
      activeIndex: 0,
    };
  }

  function buildElement() {
    const d = st.draft;
    const en = d.selectors.filter((x) => x.enabled && x.value);
    const main = en[d.activeIndex] || en[0] || d.selectors[0] || {};
    const EM = global.ElementModel;
    let strategies = d.strategies || null;
    let primary = d.primary || "";
    // 编辑器改动后重建 strategies，保证执行端 fallbacks 可用
    if (EM) {
      try {
        const ref = EM.createEmptyElementRef("web");
        ref.name = d.name || d.text || d.tag || "元素";
        ref.tag = d.tag || "";
        ref.attrs = { ...d.attrs, id: d.id, class: d.className, name: d.nameAttr };
        ref.text = d.text || "";
        ref.bbox = d.bbox || null;
        ref.strategies = d.selectors
          .filter((x) => x.value)
          .map((x) => EM.createSelector(x.strategy || "css", x.value, x.score != null ? x.score : 70, x.enabled !== false));
        // 保留原 id，便于 primary 对齐
        if (d.strategies && d.strategies.length) {
          ref.strategies.forEach((s, i) => {
            const old = d.strategies[i];
            if (old && old.id && old.kind === s.kind && old.value === s.value) s.id = old.id;
          });
        }
        const hit = ref.strategies.find((s) => s.value === main.value && s.kind === (main.strategy || "css"));
        ref.primary = hit ? hit.id : (ref.strategies[0] && ref.strategies[0].id) || "";
        strategies = ref.strategies;
        primary = ref.primary;
      } catch (_) {}
    }
    return {
      __type: "element",
      name: d.name || d.text || d.tag || "元素",
      strategy: main.strategy || "css",
      value: main.value || "",
      id: d.id,
      css: ((d.selectors.find(x => /^[a-z]/i.test(String(x.value||"")) && String(x.value||"").includes(".")) || {}).value || "").replace(/(\.[\w-]+)\s+([\w-]+)/g, '$1.$2'),
      xpath: en.find((x) => x.strategy === "xpath")?.value || "",
      text: d.text,
      tag: d.tag,
      nth: d.nth,
      timeout: d.timeout,
      bbox: d.bbox,
      attrs: { ...d.attrs, id: d.id, class: d.className, name: d.nameAttr },
      selectors: d.selectors,
      strategies,
      primary,
      kind: d.kind || "",
    };
  }

  function defaultPreviewHtml(src) {
    const tag = (src && src.tag) || "div";
    const id = (src && (src.id || (src.attrs && src.attrs.id))) || "";
    const cls = (src && (src.attrs && src.attrs.class)) || "";
    const text = (src && src.text) || "";
    return `
      <div class="demo-page">
        <div class="demo-bar">页面预览（示意）</div>
        <div class="demo-body">
          <${tag} class="ee-target ${esc(cls)}" ${id ? `id="${esc(id)}"` : ""}>${esc(text || tag)}</${tag}>
        </div>
      </div>`;
  }

  function renderAll() {
    renderSels();
    renderPreview();
    renderHtmlInspector();
    renderAttrs();
    renderForm();
    renderFinal();
    const k = document.getElementById("ee-kind");
    if (k) k.textContent = st.kind ? `类型：${st.kind}` : "";
    const pl = document.getElementById("ee-page-label");
    if (pl) pl.textContent = st.commandId ? st.commandId : "";
    const add = document.getElementById("ee-add-attr");
    if (add) {
      add.onclick = () => {
        st.draft.attrs = st.draft.attrs || {};
        st.draft.attrs["data-new"] = "";
        renderAll();
      };
    }
    loadSelfHealPanel();
  }
    // ★ 自愈记录可视化
    function loadSelfHealPanel() {
      try {
        const fs = require('fs');
        const path = require('path');
        const os = require('os');
        const shPath = path.join(os.homedir(), 'Documents', 'CYAgent自愈记录.json');
        const data = JSON.parse(fs.readFileSync(shPath, 'utf8'));
        const panel = document.getElementById('selfHealStats');
        if (!panel) return;
        let html = '';
        for (const [browserKey, entries] of Object.entries(data)) {
          html += '<div style="margin-bottom:6px"><strong>' + browserKey + '</strong></div>';
          for (const [key, entry] of Object.entries(entries)) {
            const total = (entry.successCount || 0) + (entry.failCount || 0);
            const rate = total > 0 ? Math.round((entry.successCount || 0) / total * 100) : 0;
            const color = rate >= 80 ? '#1a7f37' : rate >= 50 ? '#7d4e00' : '#cf222e';
            const icon = entry.deprecated ? '\u{1F6AB}' : rate >= 80 ? '\u2705' : rate >= 50 ? '\u26A0\uFE0F' : '\u274C';
            html += '<div style="display:flex;align-items:center;gap:6px;padding:3px 0;border-bottom:1px solid #eee">' +
              '<span>' + icon + '</span>' +
              '<span style="flex:1;font-family:monospace;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + key.substring(0, 30) + '</span>' +
              '<span style="color:' + color + ';font-weight:600">' + rate + '%</span>' +
              '<span style="color:#57606a;font-size:11px">' + (entry.successCount || 0) + '/' + total + '</span>' +
              (entry.deprecated ? '<span style="color:#cf222e;font-size:10px">已禁用</span>' : '') +
              '</div>';
          }
        }
        panel.innerHTML = html || '<span style="color:#57606a">暂无记录</span>';
      } catch(e) {
        const panel = document.getElementById('selfHealStats');
        if (panel) panel.innerHTML = '<span style="color:#57606a">暂无记录</span>';
      }
    }


  /** DevTools 风格 HTML 结构展示 */
  function renderHtmlInspector() {
    const d = st.draft;
    // 同步核心字段到 attrs，保证结构里能看到
    d.attrs = d.attrs || {};
    if (d.id) d.attrs.id = d.id;
    if (d.className) d.attrs.class = d.className;
    if (d.nameAttr) d.attrs.name = d.nameAttr;
    const tag = (d.tag || "div").toLowerCase();
    const attrs = [];
    const push = (k, v) => {
      if (v != null && String(v) !== "") attrs.push([k, String(v)]);
    };
    push("id", d.id);
    push("class", d.className);
    push("name", d.nameAttr);
    for (const [k, v] of Object.entries(d.attrs || {})) {
      if (k === "id" || k === "class" || k === "name") continue;
      push(k, v);
    }

    const t = (s) => `<span class="ee-t">${esc(s)}</span>`;
    const a = (s) => `<span class="ee-a">${esc(s)}</span>`;
    const v = (s) => `<span class="ee-v">${esc(s)}</span>`;

    let html = "";
    if (attrs.length) {
      html += `${t("<")}${a(tag)}\n`;
      html += attrs
        .map(([k, val]) => `  ${a(k)}=${v('"' + val + '"')}`)
        .join("\n");
      html += `\n${t(">")}\n`;
    } else {
      html += `${t("<")}${a(tag)}${t(">")}\n`;
    }
    if (d.text) html += `  ${esc(d.text)}\n`;
    html += `${t("</")}${a(tag)}${t(">")}`;

    // 主策略 / 回退摘要
    const sels = (d.selectors || []).filter((x) => x.enabled && x.value);
    if (sels.length) {
      html += `\n\n<span class="ee-cmt">// 策略优先级</span>\n`;
      html += sels
        .map((s, i) => `// ${i === 0 ? "★主选" : " 回退"} ${s.strategy}: ${s.value}`)
        .join("\n");
    }

    const host = document.getElementById("ee-html");
    if (host) host.innerHTML = html;
  }

  /** 属性表：可编辑 key/value */
  function renderAttrs() {
    const host = document.getElementById("ee-attrs");
    if (!host) return;
    const d = st.draft;
    d.attrs = d.attrs || {};
    // 保证核心属性在表里
    if (d.id != null) d.attrs.id = d.id;
    if (d.className != null) d.attrs.class = d.className;
    if (d.nameAttr != null) d.attrs.name = d.nameAttr;
    const keys = Object.keys(d.attrs);
    host.innerHTML =
      keys
        .map(
          (k, i) => `
      <div class="ee-attr-row">
        <input data-ak="${i}" value="${esc(k)}" class="ee-ak" />
        <input data-av="${i}" value="${esc(d.attrs[k])}" class="ee-av" />
        <button class="ee-del" data-ad="${i}">✕</button>
      </div>`
        )
        .join("") || `<div class="muted" style="font-size:11px">暂无属性</div>`;

    host.querySelectorAll("[data-ak]").forEach((el) => {
      el.onchange = () => {
        const keysNow = Object.keys(d.attrs);
        const old = keysNow[Number(el.dataset.ak)];
        const val = d.attrs[old];
        delete d.attrs[old];
        d.attrs[el.value.trim() || "attr"] = val;
        syncCoreFromAttrs();
        renderAll();
      };
    });
    host.querySelectorAll("[data-av]").forEach((el) => {
      el.oninput = () => {
        const keysNow = Object.keys(d.attrs);
        d.attrs[keysNow[Number(el.dataset.av)]] = el.value;
        syncCoreFromAttrs();
        renderHtmlInspector();
        renderFinal();
      };
    });
    host.querySelectorAll("[data-ad]").forEach((el) => {
      el.onclick = () => {
        const keysNow = Object.keys(d.attrs);
        delete d.attrs[keysNow[Number(el.dataset.ad)]];
        syncCoreFromAttrs();
        renderAll();
      };
    });
  }

  function syncCoreFromAttrs() {
    const d = st.draft;
    d.id = d.attrs.id || "";
    d.className = d.attrs.class || "";
    d.nameAttr = d.attrs.name || "";
    d.tag = (d.attrs.__tag || d.tag || "div").toLowerCase();
  }

  function renderSels() {
    const host = document.getElementById("ee-sels");
    host.innerHTML = st.draft.selectors
      .map(
        (s, i) => `
      <div class="ee-sel ${i === st.draft.activeIndex ? "active" : ""} ${i === 0 ? "ee-primary" : ""}" data-i="${i}">
        <div class="ee-sel-top">
          <input type="checkbox" data-en="${i}" ${s.enabled ? "checked" : ""} title="启用" />
          <select data-strat="${i}">
            ${["id", "css", "xpath", "text", "name", "attr"]
              .map((x) => `<option ${s.strategy === x ? "selected" : ""}>${x}</option>`)
              .join("")}
          </select>
          <button class="ee-pri" data-pri="${i}" title="设为主策略">${i === 0 ? "★" : "☆"}</button>
          <button class="ee-up" data-up="${i}" title="上移">↑</button>
          <button class="ee-up" data-down="${i}" title="下移">↓</button>
          <button class="ee-del" data-del="${i}">✕</button>
        </div>
        <input data-val="${i}" value="${esc(s.value)}" placeholder="${esc(s.label || "选择器")}" />
        <div class="ee-sel-score">评分 ${s.score != null ? s.score : "-"}</div>
      </div>`
      )
      .join("");
    host.querySelectorAll("[data-en]").forEach((el) => {
      el.onchange = () => {
        st.draft.selectors[Number(el.dataset.en)].enabled = el.checked;
        renderFinal();
        renderHtmlInspector();
      };
    });
    host.querySelectorAll("[data-strat]").forEach((el) => {
      el.onchange = () => {
        st.draft.selectors[Number(el.dataset.strat)].strategy = el.value;
        renderFinal();
      };
    });
    host.querySelectorAll("[data-val]").forEach((el) => {
      el.oninput = () => {
        st.draft.selectors[Number(el.dataset.val)].value = el.value;
        renderFinal();
        renderHtmlInspector();
      };
    });
    host.querySelectorAll("[data-del]").forEach((el) => {
      el.onclick = () => {
        st.draft.selectors.splice(Number(el.dataset.del), 1);
        if (!st.draft.selectors.length) {
          st.draft.selectors.push({ enabled: true, strategy: "css", value: "", score: 50, label: "CSS" });
        }
        if (st.draft.activeIndex >= st.draft.selectors.length) st.draft.activeIndex = 0;
        renderAll();
      };
    });
    // 设为主策略（置顶）
    host.querySelectorAll("[data-pri]").forEach((el) => {
      el.onclick = () => {
        const i = Number(el.dataset.pri);
        const item = st.draft.selectors.splice(i, 1)[0];
        st.draft.selectors.unshift(item);
        item.enabled = true;
        st.draft.activeIndex = 0;
        renderAll();
      };
    });
    // 优先级：上移 / 下移
    host.querySelectorAll("[data-up]").forEach((el) => {
      el.onclick = () => {
        const i = Number(el.dataset.up);
        if (i <= 0) return;
        const arr = st.draft.selectors;
        [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
        if (st.draft.activeIndex === i) st.draft.activeIndex = i - 1;
        else if (st.draft.activeIndex === i - 1) st.draft.activeIndex = i;
        renderAll();
      };
    });
    host.querySelectorAll("[data-down]").forEach((el) => {
      el.onclick = () => {
        const i = Number(el.dataset.down);
        const arr = st.draft.selectors;
        if (i >= arr.length - 1) return;
        [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
        if (st.draft.activeIndex === i) st.draft.activeIndex = i + 1;
        else if (st.draft.activeIndex === i + 1) st.draft.activeIndex = i;
        renderAll();
      };
    });
    host.querySelectorAll(".ee-sel").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest("input,select,button")) return;
        st.draft.activeIndex = Number(row.dataset.i);
        renderSels();
        renderFinal();
        renderHtmlInspector();
      });
    });
  }

  function renderPreview() {
    const host = document.getElementById("ee-preview");
    host.innerHTML = st.pageHtml;
    const target = host.querySelector(".ee-target");
    if (target) {
      target.classList.add("ee-hl");
      target.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        host.querySelectorAll(".ee-hl").forEach((x) => x.classList.remove("ee-hl"));
        target.classList.add("ee-hl");
      });
    }
    const meta = document.getElementById("ee-meta");
    const d = st.draft;
    meta.innerHTML = `
      <span class="chip">&lt;${esc(d.tag || "el")}&gt;</span>
      ${d.id ? `<span class="chip">id=${esc(d.id)}</span>` : ""}
      ${d.className ? `<span class="chip">class=${esc(d.className)}</span>` : ""}
      ${d.bbox ? `<span class="chip">bbox ${d.bbox.x},${d.bbox.y},${d.bbox.w}×${d.bbox.h}</span>` : ""}
    `;
  }

  function renderForm() {
    const d = st.draft;
    const host = document.getElementById("ee-form");
    host.innerHTML = `
      <label>显示名称</label>
      <input id="ee-name" value="${esc(d.name)}" />
      <label>文本</label>
      <input id="ee-text" value="${esc(d.text)}" />
      <label>标签</label>
      <input id="ee-tag" value="${esc(d.tag)}" />
      <label>匹配方式</label>
      <select id="ee-match">
        <option value="first">第一个匹配</option>
        <option value="nth">指定序号</option>
      </select>
      <label>序号 nth</label>
      <input id="ee-nth" type="number" min="1" value="${d.nth || 1}" />
      <label>超时(秒)</label>
      <input id="ee-timeout" type="number" min="0" value="${d.timeout || 5}" />
    `;
    const bind = (id, key, num) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.oninput = () => {
        d[key] = num ? Number(el.value) : el.value;
        if (key === "tag") renderHtmlInspector();
        renderFinal();
      };
    };
    bind("ee-name", "name");
    bind("ee-text", "text");
    bind("ee-tag", "tag");
    bind("ee-nth", "nth", true);
    bind("ee-timeout", "timeout", true);
  }

  function renderFinal() {
    const el = buildElement();
    try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'testMatch: css=' + (el.css || el.value || 'EMPTY') + ' strategy=' + el.strategy + ' nth=' + el.nth + '\r\n'); } catch(_e) {}
    const enabled = st.draft.selectors.filter((x) => x.enabled && x.value);
    const main = enabled[st.draft.activeIndex] || enabled[0] || {};
    const host = document.getElementById("ee-final");
    host.innerHTML = `
      <div class="ee-final-main"><b>${esc(main.strategy || "-")}</b>: ${esc(main.value || "(空)")}</div>
      <div class="ee-final-meta">启用策略 ${enabled.length} · nth=${st.draft.nth} · ${esc(st.draft.name || "")}</div>
    `;
  }

  async function testMatch() {
    const el = buildElement();
    const meta = document.getElementById("ee-meta");
    // 清除旧结果
    meta.querySelectorAll('.chip').forEach(c => c.remove());
    
    // 调用 flowcraft.validateElement 真实匹配（跨帧）
    let n = 0;
    let err = '';
    try {
      if (window.flowcraft && flowcraft.validateElement) {
        const r = await flowcraft.validateElement({
          selector: el,
          browserKey: String((st && st.browserKey) || ''),
        });
        if (r && r.ok) {
          n = r.matched | 0;
        } else {
          err = (r && r.error) || '校验失败';
        }
      } else {
        // 兜底：本地匹配（仅限预览）
        const host = document.getElementById("ee-preview");
        try {
          if (el.css) n = host.querySelectorAll(el.css).length;
          else if (el.id) n = host.querySelectorAll("#" + el.id).length;
        } catch(_) { n = 0; }
      }
    } catch(e) {
      err = e.message || '异常';
    }
    
    const cls = n > 0 ? 'ok' : 'warn';
    const label = err ? '错误: ' + err : '匹配 ' + n + ' 个';
    meta.innerHTML += `<span class="chip ${cls}">${label}</span>`;
  }

  function apply() {
    const el = buildElement();
    const cb = st.onDone;
    close();
    if (cb) cb(el);
  }

  global.ElementEditor = {
    open,
    close,
    buildElement,
  };
})(window);
