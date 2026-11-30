/* 修复向导/抓取面板样式：无效主题变量 → 真实变量，并提升可读性 */
const fs = require("fs");
const p = "D:/1234/prototype/styles.css";
let s = fs.readFileSync(p, "utf8");
const before = s;

// 1) 无效变量 → 真实主题变量
//    --panel (不存在，fallback #fff 在暗色主题下=白底浅字)
//    --muted  (不存在)
//    --panel-2 (不存在)
s = s.split("var(--panel, #fff)").join("var(--bg-panel, #1c2128)");
s = s.split("var(--panel, #1c2128)").join("var(--bg-panel, #1c2128)");
s = s.split("var(--panel-2, rgba(0, 0, 0, 0.06))").join("var(--bg-soft, #161b22)");
s = s.split("var(--panel-2, rgba(0, 0, 0, 0.08))").join("var(--bg-soft, #161b22)");
s = s.split("var(--panel-2, rgba(0, 0, 0, 0.1))").join("var(--bg-soft, #161b22)");
s = s.split("var(--muted)").join("var(--text-muted, #8b949e)");

// 2) 提升向导文字可读性：字号/字重/对比度
const boosts = [
  // 正文最小 13px
  [`.sw-hint {
  padding: 6px 20px 10px;
  font-size: 12px;
  color: var(--text-muted, #8b949e);
}`, `.sw-hint {
  padding: 8px 20px 12px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--text-muted, #a9b4c0);
}`],
  [`.sw-sub {
  margin-left: 10px;
  font-weight: 400;
  font-size: 13px;
  color: var(--text-muted, #8b949e);
}`, `.sw-sub {
  margin-left: 10px;
  font-weight: 500;
  font-size: 13px;
  color: var(--text-muted, #a9b4c0);
}`],
  [`.sw-muted {
  color: var(--text-muted, #8b949e);
  font-size: 12px;
}`, `.sw-muted {
  color: var(--text-muted, #a9b4c0);
  font-size: 13px;
  line-height: 1.5;
}`],
  [`.sw-label {
  font-size: 13px;
  color: var(--text-muted, #8b949e);
  min-width: 84px;
}`, `.sw-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text, #e6edf3);
  min-width: 84px;
}`],
  [`.sw-mode span {
  font-size: 11px;
  color: var(--text-muted, #8b949e);
}`, `.sw-mode span {
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-muted, #a9b4c0);
}`],
  [`.sw-url {
  margin-top: 4px;
  font-size: 11px;
  color: var(--text-muted, #8b949e);
  word-break: break-all;
}`, `.sw-url {
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-muted, #a9b4c0);
  word-break: break-all;
}`],
  // 表格与字段
  [`.sw-ftable,
.sw-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  margin: 8px 0;
}`, `.sw-ftable,
.sw-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  margin: 8px 0;
}`],
  [`.sf-el-desc {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}`, `.sf-el-desc {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  color: var(--text, #e6edf3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}`],
  [`.sf-attr,
.sf-regex {
  width: 100%;
  font-size: 12px;
}`, `.sf-attr,
.sf-regex {
  width: 100%;
  font-size: 13px;
}`],
  [`.sf-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}`, `.sf-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}`],
  // 面板正文
  [`.sw-body {
  padding: 8px 20px;
}`, `.sw-body {
  padding: 10px 20px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--text, #e6edf3);
}`],
  [`.sw-page {
  flex: 1;
  padding: 12px 14px;
  border: 1px dashed var(--border, #ccc);
  border-radius: 8px;
  font-size: 13px;
}`, `.sw-page {
  flex: 1;
  padding: 12px 14px;
  border: 1px dashed var(--border, #30363d);
  border-radius: 8px;
  font-size: 13px;
  color: var(--text, #e6edf3);
  line-height: 1.5;
}`],
  [`.sw-el {
  flex: 1;
  padding: 8px 12px;
  border: 1px solid var(--border, #ccc);
  border-radius: 6px;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}`, `.sw-el {
  flex: 1;
  padding: 8px 12px;
  border: 1px solid var(--border, #30363d);
  border-radius: 6px;
  font-size: 13px;
  color: var(--text, #e6edf3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}`],
  [`.sw-title {
  font-weight: 700;
  font-size: 16px;
}`, `.sw-title {
  font-weight: 700;
  font-size: 17px;
  color: var(--text, #e6edf3);
}`],
  [`.sw-ftable th,
.sw-ftable td,
.sw-table th,
.sw-table td {
  border: 1px solid var(--border, #ddd);
  padding: 5px 8px;
  text-align: left;
}`, `.sw-ftable th,
.sw-ftable td,
.sw-table th,
.sw-table td {
  border: 1px solid var(--border, #30363d);
  padding: 6px 9px;
  text-align: left;
  color: var(--text, #e6edf3);
}`],
];

for (const [a, b] of boosts) {
  if (s.includes(a)) s = s.split(a).join(b);
  else console.log("MISS:", a.slice(0, 48).replace(/\n/g, " "));
}

// 3) 输入控件统一底色/字色（防止暗主题下白底白字或黑字）
s += `
/* ── 向导/抓取输入控件可读性 ── */
.sw-panel input,
.sw-panel select,
.sw-panel textarea,
.sf-row input,
.sf-row select {
  background: var(--bg, #0f1419);
  color: var(--text, #e6edf3);
  border: 1px solid var(--border, #30363d);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 13px;
}
.sw-panel input:focus,
.sw-panel select:focus,
.sf-row input:focus,
.sf-row select:focus {
  outline: none;
  border-color: var(--accent, #2f81f7);
  box-shadow: 0 0 0 2px var(--accent-soft, rgba(47,129,247,.18));
}
.sw-panel input::placeholder,
.sf-row input::placeholder {
  color: var(--text-dim, #6e7681);
  opacity: 1;
}
.sw-mode {
  background: var(--bg-soft, #161b22);
}
.sw-mode.on {
  background: var(--accent-soft, rgba(47,129,247,.15));
}
.sw-ftable th,
.sw-table th {
  background: var(--bg-hover, #262c36);
  color: var(--text, #e6edf3);
  font-weight: 600;
}
`;

fs.writeFileSync(p, s, "utf8");
console.log("REPLACED", before !== s ? "yes" : "no");
console.log("invalid--panel left", (s.match(/var\(--panel[^-]/g) || []).length);
console.log("invalid--muted left", (s.match(/var\(--muted\)/g) || []).length);
console.log("invalid--panel-2 left", (s.match(/var\(--panel-2/g) || []).length);
console.log("OK_FIX_STYLE");
