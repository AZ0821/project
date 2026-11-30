/* ═══════════════════════════════════════════════════════
   邮件引擎（MAIL1+MAIL2）
   - mail.send          SMTP 发信（nodemailer）
   - mail.sendOutlook   Outlook COM 发信
   - mail.readList/read IMAP 收信（imapflow + mailparser）
   - downloadAttachments/move/delete/markRead IMAP 管理
   ═══════════════════════════════════════════════════════ */
"use strict";

const nodemailer = require("nodemailer");
const { ImapFlow } = require("imapflow");
const { simpleParser } = require("mailparser");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFile } = require("child_process");

/* ── IMAP 连接池（account → ImapFlow）── */
const imapSessions = new Map();

function buildSmtp(cfg) {
  const secure = cfg.secure === true || cfg.secure === "true";
  const port = Number(cfg.port) || (secure ? 465 : 587);
  return {
    host: String(cfg.host || "").trim(),
    port,
    secure,
    auth: cfg.user ? { user: String(cfg.user), pass: String(cfg.password || "") } : undefined,
    tls: cfg.ignoreTLS ? { rejectUnauthorized: false } : undefined,
  };
}

function buildImap(cfg) {
  const secure = cfg.secure !== false && cfg.secure !== "false"; // IMAP 默认 SSL
  const port = Number(cfg.port) || (secure ? 993 : 143);
  return {
    host: String(cfg.host || "").trim(),
    port,
    secure,
    auth: { user: String(cfg.user || ""), pass: String(cfg.password || "") },
    logger: false,
  };
}

/** 解析收件人列表（逗号/分号分隔） */
function splitAddrs(s) {
  return String(s || "")
    .split(/[,;，；]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** 解析附件参数：一行一个路径，或逗号分隔 */
function splitPaths(s) {
  return String(s || "")
    .split(/[\r\n,]+/)
    .map((x) => x.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

async function getImap(cfg) {
  const key = `${cfg.host}|${cfg.port}|${cfg.user}`;
  let c = imapSessions.get(key);
  if (c) {
    try {
      if (c.connection && !c.connection.closed) return c;
    } catch (_) {}
    imapSessions.delete(key);
  }
  const client = new ImapFlow(buildImap(cfg));
  await client.connect();
  imapSessions.set(key, client);
  return client;
}

/* ── cscript 调用（Outlook COM）── */
function runVbs(script, timeoutMs) {
  return new Promise((resolve) => {
    const tmp = path.join(os.tmpdir(), "fc-mail-" + Date.now() + ".vbs");
    // UTF-16LE + BOM，避免 GBK 乱码（E4 配方）
    fs.writeFileSync(tmp, "\ufeff" + script, "utf16le");
    execFile(
      "cscript.exe",
      ["//nologo", "//U", tmp],
      { timeout: timeoutMs || 30000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        try {
          fs.unlinkSync(tmp);
        } catch (_) {}
        resolve({
          ok: !err,
          out: String(stdout || "").trim(),
          err: String(stderr || "").trim(),
          error: err ? String(err.message) : "",
        });
      }
    );
  });
}

const MailEngine = {
  /* ═══════════ MAIL1 · 发信 ═══════════ */

  /** SMTP 发信 */
  async send(cfg, opts) {
    try {
      const host = String(cfg.host || "").trim();
      if (!host) return { ok: false, error: "SMTP 服务器为空" };
      const to = splitAddrs(opts.to);
      if (!to.length) return { ok: false, error: "收件人为空" };
      const t = nodemailer.createTransport(buildSmtp(cfg));
      const attachments = [];
      for (const p of splitPaths(opts.attachments)) {
        if (!fs.existsSync(p)) return { ok: false, error: "附件不存在: " + p };
        attachments.push({ filename: path.basename(p), path: p });
      }
      const info = await t.sendMail({
        from: String(opts.from || cfg.user || "").trim(),
        to: to.join(", "),
        cc: splitAddrs(opts.cc).join(", ") || undefined,
        bcc: splitAddrs(opts.bcc).join(", ") || undefined,
        subject: String(opts.subject || ""),
        text: opts.html ? undefined : String(opts.body || ""),
        html: opts.html ? String(opts.body || "") : undefined,
        attachments: attachments.length ? attachments : undefined,
      });
      return { ok: true, messageId: info.messageId, accepted: info.accepted, rejected: info.rejected };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** Outlook COM 发信 */
  async sendOutlook(opts) {
    const to = splitAddrs(opts.to);
    if (!to.length) return { ok: false, error: "收件人为空" };
    const q = (s) => String(s == null ? "" : s).replace(/"/g, '""');
    const attachLines = splitPaths(opts.attachments)
      .map((p) => {
        if (!fs.existsSync(p)) return `MISSING:${p}`;
        return `mail.Attachments.Add "${q(p)}"`;
      })
      .join("\n      ");
    if (attachLines.includes("MISSING:")) {
      return { ok: false, error: attachLines.split("\n").find((x) => x.startsWith("MISSING:")) };
    }
    const html = !!opts.html;
    const bodyLine = html
      ? `mail.HTMLBody = "${q(opts.body || "")}"`
      : `mail.Body = "${q(opts.body || "")}"`;
    const r = await runVbs(`
      Dim app, mail
      On Error Resume Next
      Set app = CreateObject("Outlook.Application")
      If Err.Number <> 0 Then WScript.Echo "FAIL:NO_OUTLOOK " & Err.Description: WScript.Quit
      Set mail = app.CreateItem(0)
      mail.To = "${q(to.join(";"))}"
      mail.CC = "${q(splitAddrs(opts.cc).join(";"))}"
      mail.Subject = "${q(opts.subject || "")}"
      ${bodyLine}
      ${attachLines}
      mail.Send
      If Err.Number <> 0 Then WScript.Echo "FAIL:" & Err.Number & " " & Err.Description Else WScript.Echo "OK"
    `, 30000);
    if (!r.ok || r.out !== "OK") return { ok: false, error: (r && r.out) || r.error || "Outlook 发信失败" };
    return { ok: true, detail: "Outlook 已发送" };
  },

  /* ═══════════ MAIL2 · 收信/管理（IMAP）═══════════ */

  /** 邮件列表（信封） */
  async readList(cfg, opts) {
    try {
      const c = await getImap(cfg);
      const folder = String(opts.folder || "INBOX");
      const limit = Math.max(1, Math.min(200, Number(opts.limit) || 20));
      const lock = await c.getMailboxLock(folder);
      const out = [];
      try {
        const seq = c.search({ all: true }, { uid: true });
        const uids = (await seq).slice(-limit).reverse();
        if (uids.length) {
          for await (const msg of c.fetch(uids, { uid: true, envelope: true, flags: true }, { uid: true })) {
            const env = msg.envelope || {};
            out.push({
              uid: msg.uid,
              subject: env.subject || "",
              from: (env.from || []).map((x) => x.name || x.address).join(", "),
              to: (env.to || []).map((x) => x.name || x.address).join(", "),
              date: env.date ? new Date(env.date).toISOString() : "",
              seen: (msg.flags || []).some((f) => String(f).toLowerCase() === "\\seen"),
            });
          }
        }
      } finally {
        lock.release();
      }
      return { ok: true, items: out, folder };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 读取一封（正文+附件名） */
  async read(cfg, opts) {
    try {
      const folder = String(opts.folder || "INBOX");
      const uid = Number(opts.uid);
      if (!uid) return { ok: false, error: "缺少邮件 UID" };
      const c = await getImap(cfg);
      const lock = await c.getMailboxLock(folder);
      let result;
      try {
        let raw = null;
        for await (const msg of c.fetch([uid], { uid: true, source: true }, { uid: true })) raw = msg.source;
        if (!raw) return { ok: false, error: "邮件不存在: uid=" + uid };
        const parsed = await simpleParser(raw);
        const hasHtml = !!(parsed.html && typeof parsed.html === "string");
        result = {
          ok: true,
          uid,
          folder,
          subject: parsed.subject || "",
          from: parsed.from ? parsed.from.text : "",
          to: parsed.to ? parsed.to.text : "",
          date: parsed.date ? new Date(parsed.date).toISOString() : "",
          body: hasHtml ? parsed.html : (parsed.text || ""),
          html: hasHtml,
          attachments: (parsed.attachments || []).map((a) => ({
            filename: a.filename || "attachment",
            size: a.size || 0,
            contentType: a.contentType || "",
          })),
        };
      } finally {
        lock.release();
      }
      return result;
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 下载附件 */
  async downloadAttachments(cfg, opts) {
    try {
      const folder = String(opts.folder || "INBOX");
      const uid = Number(opts.uid);
      if (!uid) return { ok: false, error: "缺少邮件 UID" };
      const dir = String(opts.dir || "").trim();
      if (!dir) return { ok: false, error: "保存目录为空" };
      const c = await getImap(cfg);
      fs.mkdirSync(dir, { recursive: true });
      const lock = await c.getMailboxLock(folder);
      const saved = [];
      try {
        let raw = null;
        for await (const msg of c.fetch([uid], { uid: true, source: true }, { uid: true })) raw = msg.source;
        if (!raw) return { ok: false, error: "邮件不存在: uid=" + uid };
        const parsed = await simpleParser(raw);
        for (const a of parsed.attachments || []) {
          const name = a.filename || "attachment_" + saved.length;
          const p = path.join(dir, name.replace(/[\\/:*?"<>|]/g, "_"));
          fs.writeFileSync(p, a.content);
          saved.push({ filename: name, path: p, size: a.size || 0 });
        }
      } finally {
        lock.release();
      }
      return { ok: true, count: saved.length, files: saved };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 标记已读/未读 */
  async markRead(cfg, opts) {
    try {
      const folder = String(opts.folder || "INBOX");
      const uid = Number(opts.uid);
      if (!uid) return { ok: false, error: "缺少邮件 UID" };
      const read = opts.read !== false && opts.read !== "false";
      const c = await getImap(cfg);
      await c.messageFlagsAdd([uid], ["\\Seen"], { uid: true });
      if (!read) await c.messageFlagsRemove([uid], ["\\Seen"], { uid: true });
      return { ok: true, uid, read };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 移动邮件 */
  async move(cfg, opts) {
    try {
      const folder = String(opts.folder || "INBOX");
      const uid = Number(opts.uid);
      const dest = String(opts.dest || "").trim();
      if (!uid) return { ok: false, error: "缺少邮件 UID" };
      if (!dest) return { ok: false, error: "目标文件夹为空" };
      const c = await getImap(cfg);
      await c.messageMove([uid], dest, { uid: true });
      return { ok: true, uid, from: folder, to: dest };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 删除邮件（移入废纸篓或直接删除） */
  async del(cfg, opts) {
    try {
      const folder = String(opts.folder || "INBOX");
      const uid = Number(opts.uid);
      if (!uid) return { ok: false, error: "缺少邮件 UID" };
      const c = await getImap(cfg);
      if (opts.moveToTrash !== false && opts.moveToTrash !== "false") {
        try {
          await c.messageMove([uid], "Deleted", { uid: true });
          return { ok: true, uid, mode: "trash" };
        } catch (_) {
          // 无 Deleted 文件夹则直接删
        }
      }
      await c.messageDelete([uid], { uid: true });
      return { ok: true, uid, mode: "delete" };
    } catch (e) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  },

  /** 断开全部 IMAP */
  async closeAll() {
    const n = imapSessions.size;
    for (const [, c] of imapSessions) {
      try {
        await c.logout();
      } catch (_) {}
    }
    imapSessions.clear();
    return { ok: true, closed: n };
  },

  listSessions() {
    return [...imapSessions.keys()];
  },
};

module.exports = { MailEngine };
