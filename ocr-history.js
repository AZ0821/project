/* OCR 历史存储：Documents/CYAgent识别记录/ocr-history.json（双程序共享） */
"use strict";

const path = require("path");
const fs = require("fs");
const { app } = require("electron");

function histDir() {
  try {
    return path.join(app.getPath("documents") || app.getPath("userData"), "CYAgent识别记录");
  } catch (_) {
    return path.join(app.getPath("userData"), "ocr");
  }
}
function histFile() {
  return path.join(histDir(), "ocr-history.json");
}

const OcrHistory = {
  async add(entry) {
    try {
      const dir = histDir();
      await fs.promises.mkdir(dir, { recursive: true });
      let items = [];
      try {
        const raw = await fs.promises.readFile(histFile(), "utf8");
        items = (JSON.parse(raw).items || []).filter(Boolean);
      } catch (_) {}
      const rec = {
        id: "ocr_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        time: new Date().toISOString(),
        image: String((entry && entry.image) || ""),
        text: String((entry && entry.text) || ""),
        lang: String((entry && entry.lang) || ""),
        source: String((entry && entry.source) || "ocr.image"),
      };
      items.unshift(rec);
      if (items.length > 200) items = items.slice(0, 200);
      await fs.promises.writeFile(histFile(), JSON.stringify({ items }, null, 2), "utf8");
      return { ok: true, id: rec.id };
    } catch (e) {
      return { ok: false, error: e && e.message };
    }
  },
  async list() {
    try {
      const raw = await fs.promises.readFile(histFile(), "utf8");
      return { ok: true, items: JSON.parse(raw).items || [], dir: histDir() };
    } catch (_) {
      return { ok: true, items: [], dir: histDir() };
    }
  },
  async del(id) {
    try {
      const raw = await fs.promises.readFile(histFile(), "utf8");
      const items = (JSON.parse(raw).items || []).filter((x) => x.id !== id);
      await fs.promises.writeFile(histFile(), JSON.stringify({ items }, null, 2), "utf8");
      return { ok: true, count: items.length };
    } catch (e) {
      return { ok: false, error: e && e.message };
    }
  },
  async clear() {
    try {
      await fs.promises.mkdir(histDir(), { recursive: true });
      await fs.promises.writeFile(histFile(), JSON.stringify({ items: [] }, null, 2), "utf8");
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e && e.message };
    }
  },
};

module.exports = { OcrHistory };
