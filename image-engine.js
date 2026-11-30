/* ═══════════════════════════════════════════════════════
   图像引擎（S2：裁剪 / 相似度 / 模板匹配 / OCR）
   - @napi-rs/canvas 像素操作
   - OCR：Windows WinRT Windows.Media.Ocr（PowerShell AsTask 桥）
   ═══════════════════════════════════════════════════════ */
"use strict";

const path = require("path");
const fs = require("fs");
const os = require("os");
const { execFile } = require("child_process");
const { createCanvas, loadImage, GlobalFonts } = require("@napi-rs/canvas");

function runPs(script, timeoutMs) {
  return new Promise((resolve) => {
    const tmp = path.join(os.tmpdir(), "fc-img-" + Date.now() + ".ps1");
    fs.writeFileSync(tmp, "\ufeff" + script, "utf8");
    execFile(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; & '${tmp}'`],
      { timeout: timeoutMs || 60000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        try {
          fs.unlinkSync(tmp);
        } catch (_) {}
        resolve({ ok: !err, out: String(stdout || "").trim(), err: String(stderr || "").trim(), error: err ? String(err.message) : "" });
      }
    );
  });
}

function q(s) {
  return "'" + String(s == null ? "" : s).replace(/'/g, "''") + "'";
}

function assertFile(p, label) {
  const f = String(p || "").trim();
  if (!f) return { ok: false, error: (label || "文件") + "路径为空" };
  if (!fs.existsSync(f)) return { ok: false, error: (label || "文件") + "不存在: " + f };
  return { ok: true, path: f };
}

const ImageEngine = {
  /** 裁剪图片 */
  async crop(src, out, rect) {
    try {
      const c = assertFile(src, "图片");
      if (!c.ok) return c;
      const o = String(out || "").trim();
      if (!o) return { ok: false, error: "输出路径为空" };
      const r = rect || {};
      const x = Math.max(0, Number(r.x) || 0);
      const y = Math.max(0, Number(r.y) || 0);
      const w = Number(r.w) || 0;
      const h = Number(r.h) || 0;
      if (w <= 0 || h <= 0) return { ok: false, error: "裁剪宽高无效" };
      const img = await loadImage(c.path);
      const canvas = createCanvas(w, h);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
      fs.mkdirSync(path.dirname(o), { recursive: true });
      fs.writeFileSync(o, canvas.toBuffer("image/png"));
      return { ok: true, path: o, x, y, w, h };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 图片相似度（0-100%，逐像素平均差） */
  async compare(a, b) {
    try {
      const ca = assertFile(a, "图A");
      if (!ca.ok) return ca;
      const cb = assertFile(b, "图B");
      if (!cb.ok) return cb;
      const [ia, ib] = [await loadImage(ca.path), await loadImage(cb.path)];
      const w = Math.min(ia.width, ib.width);
      const h = Math.min(ia.height, ib.height);
      if (w <= 0 || h <= 0) return { ok: false, error: "图片尺寸无效" };
      const mk = (img) => {
        const cv = createCanvas(w, h);
        const cx = cv.getContext("2d");
        cx.drawImage(img, 0, 0, w, h);
        return cx.getImageData(0, 0, w, h).data;
      };
      const da = mk(ia);
      const db = mk(ib);
      let diff = 0;
      for (let i = 0; i < da.length; i += 4) {
        diff += Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
      }
      const max = (da.length / 4) * 3 * 255;
      const pct = max ? Math.round((1 - diff / max) * 10000) / 100 : 0;
      return { ok: true, similarity: pct, width: w, height: h };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 模板匹配：在大图中找小图位置（粗粒度步进扫描） */
  async findTemplate(src, tpl, opts) {
    try {
      const c = assertFile(src, "大图");
      if (!c.ok) return c;
      const t = assertFile(tpl, "模板");
      if (!t.ok) return t;
      const o = opts || {};
      const threshold = o.threshold != null ? Number(o.threshold) / 100 : 0.85;
      const [big, small] = [await loadImage(c.path), await loadImage(t.path)];
      const bw = big.width, bh = big.height;
      const tw = small.width, th = small.height;
      if (tw > bw || th > bh) return { ok: false, error: "模板比大图还大" };
      const mk = (img, w, h) => {
        const cv = createCanvas(w, h);
        const cx = cv.getContext("2d");
        cx.drawImage(img, 0, 0, w, h);
        return cx.getImageData(0, 0, w, h).data;
      };
      const db = mk(big, bw, bh);
      const dt = mk(small, tw, th);
      // 步进：大图每 2px（速度/精度折中）
      const step = 2;
      let best = { score: -1, x: 0, y: 0 };
      for (let y = 0; y + th <= bh; y += step) {
        for (let x = 0; x + tw <= bw; x += step) {
          let diff = 0;
          for (let yy = 0; yy < th; yy += 2) {
            const ro = ((y + yy) * bw + x) * 4;
            const to = yy * tw * 4;
            for (let xx = 0; xx < tw; xx += 2) {
              const i = ro + xx * 4;
              const j = to + xx * 4;
              diff += Math.abs(db[i] - dt[j]) + Math.abs(db[i + 1] - dt[j + 1]) + Math.abs(db[i + 2] - dt[j + 2]);
            }
          }
          const samples = Math.ceil(tw / 2) * Math.ceil(th / 2) * 3 * 255;
          const score = samples ? 1 - diff / samples : 0;
          if (score > best.score) best = { score, x, y };
        }
      }
      const pct = Math.round(best.score * 10000) / 100;
      return {
        ok: true,
        found: best.score >= threshold,
        x: best.x,
        y: best.y,
        score: pct,
        width: tw,
        height: th,
        detail: `(${best.x},${best.y}) 相似度 ${pct}%`,
      };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** OCR 识别（Windows WinRT） */
  async ocr(imgPath, lang) {
    try {
      const c = assertFile(imgPath, "图片");
      if (!c.ok) return c;
      const ps = `
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null
[Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime] | Out-Null

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.GetAwaiter().GetResult()
}

$imgPath = ${q(c.path)}
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($imgPath)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$eng = $null
${lang ? `
try {
  $lng = New-Object Windows.Globalization.Language(${q(lang)})
  $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lng)
} catch {}
` : ""}
if ($eng -eq $null) { $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if ($eng -eq $null) { Write-Output "FAIL:NO_ENGINE"; exit }
$res = Await ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
Write-Output ("TEXT=" + $res.Text)
`;
      const r = await runPs(ps, 60000);
      if (!r.ok || r.out === "FAIL:NO_ENGINE") return { ok: false, error: r.out === "FAIL:NO_ENGINE" ? "系统 OCR 引擎不可用" : r.out || r.err || r.error };
      const m = /^TEXT=([\s\S]*)$/.exec(r.out);
      const text = m ? m[1] : r.out;
      return { ok: true, text, detail: `${text.length} 字` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },
  /* ── V · 视觉增强（变换/滤镜/合成）── */

  /** 缩放（等比：只给宽或高） */
  async resize(src, out, width, height, keepRatio) {
    try {
      const c = assertFile(src, "图片");
      if (!c.ok) return c;
      const o = String(out || "").trim();
      if (!o) return { ok: false, error: "输出路径为空" };
      const img = await loadImage(c.path);
      let w = Number(width) || 0;
      let h = Number(height) || 0;
      const keep = keepRatio !== false && keepRatio !== "false";
      if (!w && !h) return { ok: false, error: "宽高至少给一个" };
      if (keep) {
        const ratio = img.width / img.height;
        if (w && !h) h = Math.round(w / ratio);
        if (h && !w) w = Math.round(h * ratio);
      } else {
        if (!w) w = img.width;
        if (!h) h = img.height;
      }
      const canvas = createCanvas(w, h);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      fs.mkdirSync(path.dirname(o), { recursive: true });
      fs.writeFileSync(o, canvas.toBuffer("image/png"));
      return { ok: true, path: o, width: w, height: h, detail: `缩放到 ${w}×${h}` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 旋转（任意角度） */
  async rotate(src, out, degrees) {
    try {
      const c = assertFile(src, "图片");
      if (!c.ok) return c;
      const o = String(out || "").trim();
      if (!o) return { ok: false, error: "输出路径为空" };
      const deg = Number(degrees) || 0;
      const img = await loadImage(c.path);
      const rad = (deg * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));
      const w = Math.round(img.width * cos + img.height * sin);
      const h = Math.round(img.width * sin + img.height * cos);
      const canvas = createCanvas(w, h);
      const ctx = canvas.getContext("2d");
      ctx.translate(w / 2, h / 2);
      ctx.rotate(rad);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      fs.mkdirSync(path.dirname(o), { recursive: true });
      fs.writeFileSync(o, canvas.toBuffer("image/png"));
      return { ok: true, path: o, width: w, height: h, detail: `旋转 ${deg}°` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 翻转（h=水平 v=垂直 both） */
  async flip(src, out, direction) {
    try {
      const c = assertFile(src, "图片");
      if (!c.ok) return c;
      const o = String(out || "").trim();
      if (!o) return { ok: false, error: "输出路径为空" };
      const dir = String(direction || "h").toLowerCase();
      const img = await loadImage(c.path);
      const canvas = createCanvas(img.width, img.height);
      const ctx = canvas.getContext("2d");
      ctx.translate(img.width / 2, img.height / 2);
      ctx.scale(dir === "h" || dir === "both" ? -1 : 1, dir === "v" || dir === "both" ? -1 : 1);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      fs.mkdirSync(path.dirname(o), { recursive: true });
      fs.writeFileSync(o, canvas.toBuffer("image/png"));
      return { ok: true, path: o, detail: `翻转(${dir})` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 灰度化 */
  async grayscale(src, out) {
    return this._filterPixels(src, out, "灰度", (px) => {
      const g = Math.round(px[0] * 0.299 + px[1] * 0.587 + px[2] * 0.114);
      return [g, g, g];
    });
  },

  /** 二值化（threshold 0-255） */
  async threshold(src, out, level) {
    const lv = Number(level);
    const t = Number.isFinite(lv) ? Math.max(0, Math.min(255, lv)) : 128;
    return this._filterPixels(src, out, `二值化@${t}`, (px) => {
      const g = px[0] * 0.299 + px[1] * 0.587 + px[2] * 0.114;
      const v = g >= t ? 255 : 0;
      return [v, v, v];
    });
  },

  /** 亮度/对比度（brightness -100..100，contrast -100..100） */
  async brightness(src, out, brightness, contrast) {
    const b = Number(brightness) || 0;
    const ct = Number(contrast) || 0;
    const cf = (100 + ct) / 100;
    return this._filterPixels(src, out, `亮度${b}/对比${ct}`, (px) => {
      return px.slice(0, 3).map((v) => {
        let x = (v - 128) * cf + 128 + b;
        return Math.max(0, Math.min(255, Math.round(x)));
      });
    });
  },

  /** 像素级滤镜公共实现 */
  async _filterPixels(src, out, label, fn) {
    try {
      const c = assertFile(src, "图片");
      if (!c.ok) return c;
      const o = String(out || "").trim();
      if (!o) return { ok: false, error: "输出路径为空" };
      const img = await loadImage(c.path);
      const canvas = createCanvas(img.width, img.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const id = ctx.getImageData(0, 0, img.width, img.height);
      const d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        const rgb = fn([d[i], d[i + 1], d[i + 2], d[i + 3]]);
        d[i] = rgb[0];
        d[i + 1] = rgb[1];
        d[i + 2] = rgb[2];
      }
      ctx.putImageData(id, 0, 0);
      fs.mkdirSync(path.dirname(o), { recursive: true });
      fs.writeFileSync(o, canvas.toBuffer("image/png"));
      return { ok: true, path: o, width: img.width, height: img.height, detail: label };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 图片叠加文字（水印） */
  async addText(src, out, text, opts) {
    try {
      const c = assertFile(src, "图片");
      if (!c.ok) return c;
      const o = String(out || "").trim();
      if (!o) return { ok: false, error: "输出路径为空" };
      const t = String(text == null ? "" : text);
      if (!t) return { ok: false, error: "文字为空" };
      const op = opts || {};
      const img = await loadImage(c.path);
      const canvas = createCanvas(img.width, img.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const size = Number(op.size) || 28;
      const color = String(op.color || "#ff0000");
      const x = op.x != null ? Number(op.x) : 20;
      const y = op.y != null ? Number(op.y) : Math.max(40, Math.round(img.height / 2));
      const opacity = op.opacity != null ? Number(op.opacity) : 1;
      try {
        GlobalFonts.registerFromPath("C:/Windows/Fonts/msyh.ttc", "msyh");
        ctx.font = `${size}px msyh`;
      } catch (_) {
        ctx.font = `${size}px sans-serif`;
      }
      ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
      ctx.fillStyle = color;
      ctx.fillText(t, x, y);
      ctx.globalAlpha = 1;
      fs.mkdirSync(path.dirname(o), { recursive: true });
      fs.writeFileSync(o, canvas.toBuffer("image/png"));
      return { ok: true, path: o, detail: `已叠加「${t.slice(0, 12)}」` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 图片拼接（h=横向 v=纵向） */
  async merge(paths, out, direction, gap) {
    try {
      const list = Array.isArray(paths)
        ? paths
        : String(paths || "").split(/[\r\n,;，；]+/).map((x) => x.trim().filter ? x.trim() : x.trim()).filter(Boolean);
      if (list.length < 2) return { ok: false, error: "至少需要 2 张图片" };
      const o = String(out || "").trim();
      if (!o) return { ok: false, error: "输出路径为空" };
      const imgs = [];
      for (const p of list) {
        const c = assertFile(p, "图片");
        if (!c.ok) return c;
        imgs.push(await loadImage(c.path));
      }
      const dir = String(direction || "h").toLowerCase();
      const g = Number(gap) || 0;
      let w = 0, h = 0;
      if (dir === "v") {
        w = Math.max(...imgs.map((i) => i.width));
        h = imgs.reduce((s, i) => s + i.height, 0) + g * (imgs.length - 1);
      } else {
        h = Math.max(...imgs.map((i) => i.height));
        w = imgs.reduce((s, i) => s + i.width, 0) + g * (imgs.length - 1);
      }
      const canvas = createCanvas(w, h);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      let pos = 0;
      for (const img of imgs) {
        if (dir === "v") {
          ctx.drawImage(img, 0, pos);
          pos += img.height + g;
        } else {
          ctx.drawImage(img, pos, 0);
          pos += img.width + g;
        }
      }
      fs.mkdirSync(path.dirname(o), { recursive: true });
      fs.writeFileSync(o, canvas.toBuffer("image/png"));
      return { ok: true, path: o, width: w, height: h, count: imgs.length, detail: `拼接 ${imgs.length} 张（${dir === "v" ? "纵向" : "横向"}）` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 裁边（去四周空白/同色边） */
  async trim(src, out, tolerance) {
    try {
      const c = assertFile(src, "图片");
      if (!c.ok) return c;
      const o = String(out || "").trim();
      if (!o) return { ok: false, error: "输出路径为空" };
      const tol = Number(tolerance) || 10;
      const img = await loadImage(c.path);
      const canvas = createCanvas(img.width, img.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, img.width, img.height).data;
      // 边角颜色为背景色
      const bg = [d[0], d[1], d[2]];
      const isBg = (x, y) => {
        const i = (y * img.width + x) * 4;
        return Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) <= tol * 3;
      };
      let top = 0, bottom = img.height - 1, left = 0, right = img.width - 1;
      while (top < bottom) {
        let all = true;
        for (let x = left; x <= right; x++) if (!isBg(x, top)) { all = false; break; }
        if (!all) break;
        top++;
      }
      while (bottom > top) {
        let all = true;
        for (let x = left; x <= right; x++) if (!isBg(x, bottom)) { all = false; break; }
        if (!all) break;
        bottom--;
      }
      while (left < right) {
        let all = true;
        for (let y = top; y <= bottom; y++) if (!isBg(left, y)) { all = false; break; }
        if (!all) break;
        left++;
      }
      while (right > left) {
        let all = true;
        for (let y = top; y <= bottom; y++) if (!isBg(right, y)) { all = false; break; }
        if (!all) break;
        right--;
      }
      const w = right - left + 1;
      const h = bottom - top + 1;
      const outCanvas = createCanvas(w, h);
      const octx = outCanvas.getContext("2d");
      octx.drawImage(img, left, top, w, h, 0, 0, w, h);
      fs.mkdirSync(path.dirname(o), { recursive: true });
      fs.writeFileSync(o, outCanvas.toBuffer("image/png"));
      return { ok: true, path: o, x: left, y: top, width: w, height: h, detail: `裁边至 ${w}×${h}` };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 读取像素颜色 */
  async pixelColor(src, x, y) {
    try {
      const c = assertFile(src, "图片");
      if (!c.ok) return c;
      const px = Number(x) || 0;
      const py = Number(y) || 0;
      const img = await loadImage(c.path);
      if (px < 0 || py < 0 || px >= img.width || py >= img.height) {
        return { ok: false, error: `坐标超出范围（图 ${img.width}×${img.height}）` };
      }
      const canvas = createCanvas(img.width, img.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(px, py, 1, 1).data;
      const hex = "#" + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("");
      return {
        ok: true,
        x: px,
        y: py,
        r: d[0],
        g: d[1],
        b: d[2],
        hex,
        detail: `(${px},${py}) = ${hex}`,
      };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },
};

module.exports = { ImageEngine };
