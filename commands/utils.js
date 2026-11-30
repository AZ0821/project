"use strict";
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

function _cmpReportPath(rp, fa, fb) {
  if (rp) return rp;
  try {
    const path = require("path");
    const dir = path.dirname(fa || fb || ".");
    const nameA = path.basename(fa || "a", path.extname(fa || "a"));
    const nameB = path.basename(fb || "b", path.extname(fb || "b"));
    return path.join(dir, nameA + "_vs_" + nameB + ".html");
  } catch (_) { return ""; }
}

function runPsCount(ps) {
  return new Promise((resolve) => {
    const p = spawn("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true });
    let out = "";
    const done = () => {
      const ids = String(out).split(/\r?\n/).map((s) => s.trim()).filter((s) => /^\d+$/.test(s));
      resolve(ids.length);
    };
    p.stdout.on("data", (d) => (out += d));
    p.on("close", done);
    p.on("error", () => resolve(0));
    setTimeout(done, 25000);
  });
}

/**
 * OS 级键盘模拟（PowerShell SendKeys）——浏览器 chrome 按钮兜底
 * 浏览器级 CDP 的 Input 域不可用时，用 SendKeys 发快捷键到浏览器窗口
 * 支持：Ctrl+L(地址栏) / Ctrl+T(新标签) / F5(刷新) / Alt+Left(后退) / Esc(取消) 等
 */

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: 800 }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("timeout"));
    });
  });
}

/**
 * 解析「当前标签」：切换标签页后拾取/命令跟随到当前激活 tab
 * 规则：preferTabId（显式 switchTab/bind 锁定）仍可见 → 保留；否则取当前可见 tab（用户手动切了）
 * 可见 = 该窗口的当前标签（visibilityState=visible）
 */


function buildTenderReport(result, filePath, engine) {
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const reqs = result.requirements || [];
  const byCat = result.byCategory || {};
  const catSumm = result.catSummaries || {};
  const fileName = String(filePath || "").split(/[\\/]/).pop() || "未知文件";
  const catOrder = ["资格审查要求","废标/无效条款","评分办法/评标办法","非标/特殊要求","技术要求","商务要求","报价要求","投标文件编制要求","保证金/担保","合同/法律条款","开标/定标"];
  const catLabels = { "资格审查要求":"一、资格审查要求", "废标/无效条款":"二、废标/无效条款", "评分办法/评标办法":"三、评分办法", "非标/特殊要求":"四、非标/特殊要求", "技术要求":"五、技术要求", "商务要求":"六、商务要求", "报价要求":"七、报价要求", "投标文件编制要求":"八、投标文件编制要求", "保证金/担保":"九、保证金/担保", "合同/法律条款":"十、合同/法律条款", "开标/定标":"十一、开标/定标" };
  const catColors = { "资格审查要求":"#1a7f37", "废标/无效条款":"#cf222e", "评分办法/评标办法":"#8250df", "非标/特殊要求":"#9a6700", "技术要求":"#0969da", "商务要求":"#bf8700", "报价要求":"#d97706", "投标文件编制要求":"#6e7781", "保证金/担保":"#0a3069", "合同/法律条款":"#57606a", "开标/定标":"#6639ba" };
  const sections = catOrder.map((cat) => {
    const items = reqs.filter((r) => r.category === cat);
    if (!items.length) return "";
    const summary = catSumm[cat] || items.slice(0, 8).map((r, i) => "①②③④⑤⑥⑦⑧⑨⑩"[i] + (r.text.length > 30 ? r.text.slice(0, 30) + "…" : r.text)).join("；");
    return '<h2 style="font-size:17px;margin:28px 0 12px;padding-bottom:8px;border-bottom:2px solid ' + catColors[cat] + '">' + esc(catLabels[cat] || cat) + '（' + items.length + ' 条）</h2>' +
      '<p style="background:#f0f7ff;border-left:4px solid ' + catColors[cat] + ';padding:12px 16px;border-radius:4px;font-size:13px;line-height:1.8;margin-bottom:12px"><b>📋 总体要求：</b>' + esc(summary) + '</p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px">' +
      '<tr style="background:' + catColors[cat] + ';color:#fff"><th style="padding:10px 12px;text-align:left;border:1px solid #d0d7de;width:70px">页码</th><th style="padding:10px 12px;text-align:left;border:1px solid #d0d7de;width:28%">分析整理的要求</th><th style="padding:10px 12px;text-align:left;border:1px solid #d0d7de">招标文件原文</th><th style="padding:10px 12px;text-align:left;border:1px solid #d0d7de;width:110px">备注</th></tr>' +
      items.map((r) => '<tr><td style="padding:8px 12px;border:1px solid #d0d7de;color:#57606a">' + esc(r.page || "—") + '</td><td style="padding:8px 12px;border:1px solid #d0d7de;font-weight:600;line-height:1.7">' + esc(r.text) + '</td><td style="padding:8px 12px;border:1px solid #d0d7de;line-height:1.7;color:#444">' + esc(r.original || r.text) + '</td><td style="padding:8px 12px;border:1px solid #d0d7de;color:' + catColors[cat] + ';font-weight:600">' + esc(r.extra || "—") + '</td></tr>').join("") +
      '</table>';
  }).join("");
  const catTable = catOrder.filter((c) => byCat[c]).map((c) => '<td style="padding:10px 14px;border:1px solid #d0d7de;text-align:center;font-weight:600;color:' + catColors[c] + '">' + esc(c) + ' ' + byCat[c] + ' 条</td>').join("");
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>招标文件要求提取报告</title><style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:"Microsoft YaHei",sans-serif;background:#f6f8fa;color:#24292f;padding:28px 32px;line-height:1.8}h1{font-size:22px;margin-bottom:16px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #d0d7de;padding:8px 12px}hr{border:none;border-top:1px solid #d0d7de;margin:20px 0}.footer{text-align:center;color:#57606a;font-size:12px;margin-top:32px}</style></head><body>' +
    '<h1>招标文件要求提取报告</h1>' +
    '<table style="margin-bottom:16px"><tr><td style="background:#f6f8fa;font-weight:600;width:100px">文件</td><td>' + esc(fileName) + '</td></tr><tr><td style="background:#f6f8fa;font-weight:600">识别引擎</td><td>文本提取</td></tr><tr><td style="background:#f6f8fa;font-weight:600">提取方式</td><td>' + esc(engine || "大模型语义提取") + '</td></tr><tr><td style="background:#f6f8fa;font-weight:600">要求总数</td><td>' + (result.count || 0) + ' 条</td></tr></table>' +
    '<table style="margin-bottom:20px"><tr>' + catTable + '</tr></table><hr>' +
    sections +
    '<div class="footer">CYAgent 招标文件要求提取 · ' + new Date().toLocaleString("zh-CN") + '</div></body></html>';
}

module.exports = { _cmpReportPath, runPsCount, fetchJson , buildTenderReport };
