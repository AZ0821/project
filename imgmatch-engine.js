/* ═══════════════════════════════════════════════════════
   图像匹配引擎（imgmatch）——屏幕找图 / 命中高亮
   - 灰度 NCC（归一化互相关）：抗亮度变化
   - 金字塔：1/4 粗搜 top-N → 原分辨率 ±4px 精修（全屏 <500ms）
   - 输出物理像素坐标（与 DeskEngine 鼠标同坐标系）
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");
let cv = null;
try {
  cv = require("@napi-rs/canvas");
} catch (e) {}

async function grayOf(imgPath) {
  if (!cv) return { ok: false, error: "缺少 @napi-rs/canvas（图像匹配依赖）" };
  if (!imgPath || !fs.existsSync(imgPath)) return { ok: false, error: "图片不存在：" + imgPath };
  try {
    const img = await cv.loadImage(imgPath);
    const w = img.width, h = img.height;
    const canvas = cv.createCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, w, h).data;
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0;
    }
    return { ok: true, w, h, data: g };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
}

/** 缩放后再灰度（缩放自适应用） */
async function grayOfScaled(imgPath, scale) {
  if (!cv) return { ok: false, error: "缺少 @napi-rs/canvas（图像匹配依赖）" };
  if (!imgPath || !fs.existsSync(imgPath)) return { ok: false, error: "图片不存在：" + imgPath };
  try {
    const img = await cv.loadImage(imgPath);
    const w = Math.max(4, Math.round(img.width * scale)), h = Math.max(4, Math.round(img.height * scale));
    const canvas = cv.createCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0;
    }
    return { ok: true, w, h, data: g };
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
}

/** 2 倍降采样（4 邻均值） */
function down2(g, w, h) {
  const nw = w >> 1, nh = h >> 1;
  const out = new Uint8Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const i = (y * 2 * w + x * 2);
      out[y * nw + x] = (g[i] + g[i + 1] + g[i + 2 * w] + g[i + 2 * w + 1]) >> 2;
    }
  }
  return { data: out, w: nw, h: nh };
}

/** NCC（归一化互相关）：-1..1，1=完全一致；tol>0 时启用容差掩码（|s-t|>tol 的像素对不计） */
function nccAt(s, sw, t, tw, th, x, y, tol) {
  let sumS = 0, sumT = 0, n = 0;
  const useMask = tol > 0;
  for (let j = 0; j < th; j++) {
    const so = (y + j) * sw + x;
    const to = j * tw;
    for (let i = 0; i < tw; i++) {
      const sv = s[so + i], tv = t[to + i];
      if (useMask && Math.abs(sv - tv) > tol) continue;
      sumS += sv; sumT += tv; n++;
    }
  }
  if (n < 4) return 0;
  const mS = sumS / n, mT = sumT / n;
  let num = 0, dS = 0, dT = 0;
  for (let j = 0; j < th; j++) {
    const so = (y + j) * sw + x;
    const to = j * tw;
    for (let i = 0; i < tw; i++) {
      const sv = s[so + i], tv = t[to + i];
      if (useMask && Math.abs(sv - tv) > tol) continue;
      const a = sv - mS;
      const b = tv - mT;
      num += a * b;
      dS += a * a;
      dT += b * b;
    }
  }
  const den = Math.sqrt(dS * dT);
  return den > 1e-6 ? num / den : 0;
}

/**
 * 屏幕找图：在 src 图中找 tpl
 * opts: { threshold=0.85, region:{x,y,w,h}, tolerance(0-255 灰度容差), scaleMin, scaleMax }
 * 返回 { ok, found, x, y, width, height, cx, cy, confidence(0-1), detail }
 */
async function findMatch(srcPath, tplPath, opts) {
  const o = opts || {};
  const all = await findAllMatch(srcPath, tplPath, Object.assign({}, o, { max: 1 }));
  if (!all.ok) return all;
  const best = all.matches[0] || null;
  const threshold = o.threshold != null ? Number(o.threshold) : 0.85;
  if (!best) return { ok: true, found: false, x: 0, y: 0, width: (all.tplW || 0), height: (all.tplH || 0), cx: 0, cy: 0, confidence: 0, detail: "无候选" };
  return {
    ok: true,
    found: best.confidence >= threshold,
    x: best.x, y: best.y, width: best.w, height: best.h,
    cx: best.cx, cy: best.cy, confidence: best.confidence,
    detail: `(${best.x},${best.y}) 相似度 ${Math.round(best.confidence * 10000) / 100}%`,
  };
}

/**
 * 找全部匹配（NMS 去重）——P2
 * opts: { threshold, region, tolerance, scaleMin, scaleMax, max=20 }
 * 返回 { ok, matches:[{x,y,w,h,cx,cy,confidence}], tplW, tplH }
 */
async function findAllMatch(srcPath, tplPath, opts) {
  const o = opts || {};
  const threshold = o.threshold != null ? Number(o.threshold) : 0.85;
  const tol = Math.max(0, Number(o.tolerance) || 0);
  const maxN = Math.max(1, Math.min(200, Number(o.max) || 20));
  const s = await grayOf(srcPath);
  if (!s.ok) return s;
  const t0 = await grayOf(tplPath);
  if (!t0.ok) return t0;

  // 缩放自适应：scaleMin/scaleMax（默认 1）；步进 0.15 至少 3 档
  const scMin = Math.max(0.2, Number(o.scaleMin) || 1);
  const scMax = Math.min(5, Number(o.scaleMax) || scMin);
  const scales = [];
  if (scMax > scMin + 0.01) {
    for (let sc = scMin; sc <= scMax + 0.001; sc += Math.max(0.1, (scMax - scMin) / 6)) scales.push(Math.round(sc * 100) / 100);
  } else scales.push(scMin);

  const hits = [];
  for (const scale of scales) {
    // 缩放模板（重载原图 drawImage 缩放再灰度）
    let t = t0;
    if (Math.abs(scale - 1) > 0.01) {
      const ts = await grayOfScaled(tplPath, scale);
      if (!ts.ok) continue;
      t = ts;
    }
    if (t.w > s.w || t.h > s.h) continue;

    // 扫描区
    let sx = 0, sy = 0, ex = s.w - t.w, ey = s.h - t.h;
    if (o.region) {
      const r = o.region;
      sx = Math.max(0, Number(r.x) || 0);
      sy = Math.max(0, Number(r.y) || 0);
      ex = Math.min(s.w - t.w, sx + (Number(r.w) || s.w) - t.w);
      ey = Math.min(s.h - t.h, sy + (Number(r.h) || s.h) - t.h);
      if (ex < sx || ey < sy) continue;
    }

    // ── 粗搜：双方 1/4 尺度，步进 2——不设 score floor（网格错位候选精修可纠回，设 floor 会误杀）──
    const s2 = down2(s.data, s.w, s.h);
    const s4 = down2(s2.data, s2.w, s2.h);
    const t2 = down2(t.data, t.w, t.h);
    const t4 = down2(t2.data, t2.w, t2.h);
    const cands = [];
    const cStep = 2;
    const cx0 = Math.floor(sx / 4), cy0 = Math.floor(sy / 4);
    const cx1 = Math.min(s4.w - t4.w, Math.floor(ex / 4));
    const cy1 = Math.min(s4.h - t4.h, Math.floor(ey / 4));
    for (let y = cy0; y <= cy1; y += cStep) {
      for (let x = cx0; x <= cx1; x += cStep) {
        const sc = nccAt(s4.data, s4.w, t4.data, t4.w, t4.h, x, y, tol);
        cands.push({ sc, x: x * 4, y: y * 4 });
      }
    }
    cands.sort((a, b) => b.sc - a.sc);
    const top = cands.slice(0, Math.max(5, maxN * 3));

    // ── 精修：原分辨率 ±4px ──
    for (const c of top) {
      let best = { sc: -1, x: 0, y: 0 };
      const bx = Math.max(sx, c.x - 4), by = Math.max(sy, c.y - 4);
      const bex = Math.min(ex, c.x + 4), bey = Math.min(ey, c.y + 4);
      for (let y = by; y <= bey; y++) {
        for (let x = bx; x <= bex; x++) {
          const sc = nccAt(s.data, s.w, t.data, t.w, t.h, x, y, tol);
          if (sc > best.sc) best = { sc, x, y };
        }
      }
      const confidence = Math.round(Math.max(0, best.sc) * 10000) / 10000;
      if (confidence >= threshold) {
        hits.push({
          x: best.x, y: best.y, w: t.w, h: t.h,
          cx: best.x + Math.floor(t.w / 2), cy: best.y + Math.floor(t.h / 2),
          confidence,
        });
      }
    }
  }

  // NMS：按相似度降序，重叠（中心距 < 模板半宽/半高）剔除
  hits.sort((a, b) => b.confidence - a.confidence);
  const kept = [];
  for (const h of hits) {
    const dup = kept.some((k) =>
      Math.abs(k.cx - h.cx) < Math.max(8, k.w / 2) && Math.abs(k.cy - h.cy) < Math.max(8, k.h / 2));
    if (!dup) kept.push(h);
    if (kept.length >= maxN) break;
  }
  return { ok: true, matches: kept, tplW: t0.w, tplH: t0.h };
}

/* ── 命中高亮（透明置顶窗画呼吸边框）── */
let hlWin = null;
function highlight(x, y, w, h, ms, electron) {
  const { BrowserWindow, screen } = electron;
  return new Promise((resolve) => {
    try {
      if (hlWin && !hlWin.isDestroyed()) {
        try { hlWin.close(); } catch (_) {}
        hlWin = null;
      }
      // 物理像素 → DIP（高 DPI 缩放）
      const sf = (screen.getPrimaryDisplay() && screen.getPrimaryDisplay().scaleFactor) || 1;
      const rx = Math.round(x / sf) - 3, ry = Math.round(y / sf) - 3;
      const rw = Math.round(w / sf) + 6, rh = Math.round(h / sf) + 6;
      hlWin = new BrowserWindow({
        x: rx, y: ry, width: rw, height: rh,
        frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true,
        resizable: false, movable: false, focusable: false, hasShadow: false,
        webPreferences: { sandbox: true },
      });
      hlWin.setAlwaysOnTop(true, "screen-saver");
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>
        html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden}
        .hl{width:100%;height:100%;border:3px solid #22d3ee;border-radius:6px;
          box-shadow:0 0 0 9999px rgba(34,211,238,0), 0 0 18px 6px rgba(34,211,238,0.85);
          animation:pl 0.45s ease-in-out infinite alternate}
        @keyframes pl{from{opacity:0.55;transform:scale(1)}to{opacity:1;transform:scale(1.012)}}
      </style></head><body><div class="hl"></div></body></html>`;
      hlWin.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html)).catch(() => {});
      hlWin.once("ready-to-show", () => { try { hlWin && !hlWin.isDestroyed() && hlWin.showInactive(); } catch (_) {} });
      hlWin.on("closed", () => { hlWin = null; });
      setTimeout(() => {
        try {
          if (hlWin && !hlWin.isDestroyed()) hlWin.close();
        } catch (_) {}
        hlWin = null;
        resolve({ ok: true });
      }, Math.max(200, Number(ms) || 600));
    } catch (e) {
      resolve({ ok: false, error: e && e.message });
    }
  });
}

function closeHighlight() {
  try {
    if (hlWin && !hlWin.isDestroyed()) hlWin.close();
  } catch (_) {}
  hlWin = null;
}

module.exports = { findMatch, findAllMatch, grayOf, grayOfScaled, highlight, closeHighlight };
