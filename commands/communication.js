"use strict";
const fs = require("fs");
const path = require("path");
const MailEngine = require("../mail-engine.js").MailEngine || require("../mail-engine.js");
const ImEngine = require("../im-engine.js").ImEngine || require("../im-engine.js");

module.exports = {
  "wecom.webhook": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "dingtalk.webhook": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const isWecom = commandId === "wecom.webhook";
      const url = String(V("webhook", "") || "");
      const msgType = String(V("msgType", "text") || "text");
      const content = resolveMessage(ins.content, vars);
      const varName = String(V("var", "imResult") || "imResult");
      const retries = Math.max(0, Math.min(5, Number(V("retries", 2)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(async () => {
        return isWecom
          ? await ImEngine.wecomWebhook({ url, msgType, content, at: V("at", ""), timeout: 15000 })
          : await ImEngine.dingTalkWebhook({
              url, msgType, content,
              title: V("title", "通知"),
              atMobiles: V("atMobiles", ""),
              atAll: V("atAll", false),
              timeout: 15000,
            });
      }, retries + 1, retryInterval, { fixedDelay: true });
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: r.detail, vars: { [varName]: "ok" } };
    },

  "wecom.appMsg": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imMsgId") || "imMsgId");
      const retries = Math.max(0, Math.min(5, Number(V("retries", 1)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(() => ImEngine.wecomAppMsg({
        corpid: V("corpid", ""), secret: V("secret", ""), agentid: Number(V("agentid", 0)) || 0,
        touser: V("touser", "@all"), toparty: V("toparty", ""),
        msgType: V("msgType", "text"), content: resolveMessage(ins.content, vars),
        timeout: 15000,
      }), retries + 1, retryInterval, { fixedDelay: true });
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: r.detail, vars: { [varName]: r.msgid || "" } };
  },

  "wecom.appRevoke": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImEngine.wecomAppRevoke({
        corpid: V("corpid", ""), secret: V("secret", ""), msgid: V("msgid", ""), timeout: 15000,
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "wecom.chatCreate": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imChatId") || "imChatId");
      const r = await ImEngine.wecomChatCreate({
        corpid: V("corpid", ""), secret: V("secret", ""),
        name: V("name", "CYAgent群"), userlist: V("userlist", ""), owner: V("owner", ""),
        timeout: 15000,
      });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: r.chatid || "" } } : { ok: false, error: r.error };
  },

  "wecom.chatSend": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const retries = Math.max(0, Math.min(5, Number(V("retries", 1)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(() => ImEngine.wecomChatSend({
        corpid: V("corpid", ""), secret: V("secret", ""), chatid: V("chatid", ""),
        msgType: V("msgType", "text"), content: resolveMessage(ins.content, vars),
        timeout: 15000,
      }), retries + 1, retryInterval, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "wecom.sendImage": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imResult") || "imResult");
      const retries = Math.max(0, Math.min(5, Number(V("retries", 2)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(() => ImEngine.wecomWebhookImage({
        url: V("webhook", ""), image: V("path", ""), timeout: 20000,
      }), retries + 1, retryInterval, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
  },

  "wecom.sendFile": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imResult") || "imResult");
      const retries = Math.max(0, Math.min(5, Number(V("retries", 2)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(() => ImEngine.wecomWebhookFile({
        url: V("webhook", ""), file: V("path", ""), timeout: 30000,
      }), retries + 1, retryInterval, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
  },

  "wecom.chatUpdate": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await ImEngine.wecomChatUpdate({
        corpid: V("corpid", ""), secret: V("secret", ""), chatid: V("chatid", ""),
        name: V("name", ""), addUser: V("addUser", ""), delUser: V("delUser", ""), owner: V("owner", ""),
        timeout: 15000,
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "wecom.news": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imResult") || "imResult");
      const r = await withRetry(() => ImEngine.wecomNews({
        url: V("webhook", ""), title: V("title", "通知"),
        desc: resolveMessage(ins.desc, vars), link: V("link", ""), picurl: V("picurl", ""),
        timeout: 15000,
      }), 3, 1000, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
  },

  "dingtalk.link": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imResult") || "imResult");
      const r = await withRetry(() => ImEngine.dingTalkLink({
        url: V("webhook", ""), title: V("title", "通知"),
        text: resolveMessage(ins.text, vars), messageUrl: V("messageUrl", ""), picUrl: V("picUrl", ""),
        timeout: 15000,
      }), 3, 1000, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
  },

  "dingtalk.actionCard": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imResult") || "imResult");
      const r = await withRetry(() => ImEngine.dingTalkActionCard({
        url: V("webhook", ""), title: V("title", "通知"),
        text: resolveMessage(ins.text, vars),
        singleTitle: V("singleTitle", ""), singleUrl: V("singleUrl", ""),
        btns: V("btns", ""), btnOrientation: V("btnOrientation", "0"),
        timeout: 15000,
      }), 3, 1000, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
  },

  "dingtalk.image": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imResult") || "imResult");
      const r = await withRetry(() => ImEngine.dingTalkImage({
        url: V("webhook", ""), appKey: V("appKey", ""), appSecret: V("appSecret", ""),
        image: V("path", ""), timeout: 30000,
      }), 3, 1000, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
  },

  "dingtalk.file": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imResult") || "imResult");
      const r = await withRetry(() => ImEngine.dingTalkFile({
        url: V("webhook", ""), appKey: V("appKey", ""), appSecret: V("appSecret", ""),
        file: V("path", ""), timeout: 30000,
      }), 3, 1000, { fixedDelay: true });
      return r.ok ? { ok: true, detail: r.detail, vars: { [varName]: "ok" } } : { ok: false, error: r.error };
  },

  "dingtalk.workNotice": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imTaskId") || "imTaskId");
      const retries = Math.max(0, Math.min(5, Number(V("retries", 1)) || 0));
      const retryInterval = Math.max(200, Number(V("retryInterval", 1000)) || 1000);
      const r = await withRetry(() => ImEngine.dingTalkWorkNotice({
        appKey: V("appKey", ""), appSecret: V("appSecret", ""), agentId: Number(V("agentId", 0)) || 0,
        userIds: V("userIds", ""), content: resolveMessage(ins.content, vars),
        timeout: 15000,
      }), retries + 1, retryInterval, { fixedDelay: true });
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, detail: r.detail, vars: { [varName]: r.taskid || "" } };
    },

  "im.history": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imHistory") || "imHistory");
      const limit = Math.max(1, Math.min(200, Number(V("limit", 20)) || 20));
      const items = ImEngine.listHistory(limit);
      const text = items.map((h) => `${h.time || ""} [${h.vendor || ""}/${h.kind || ""}] ${(h.content || h.title || "").slice(0, 60)}`).join("\n");
      return {
        ok: true,
        detail: `最近 ${items.length} 条发送历史`,
        vars: { [varName]: text, [varName + "_count"]: items.length },
      };
  },

  "im.historyClear": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const okClear = ImEngine.clearHistory();
      return okClear ? { ok: true, detail: "消息历史已清空" } : { ok: false, error: "清空失败" };
  },

  "im.callbackStart": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = ImEngine.startCallback(Math.max(1, Number(V("port", 18321)) || 18321), {
        token: String(V("token", "") || ""),
        aesKey: String(V("aesKey", "") || ""),
        secret: String(V("secret", "") || ""),
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "im.callbackWait": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "imEvent") || "imEvent");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      const r = await ImEngine.waitCallback(timeoutMs);
      if (!r.ok) return { ok: false, error: r.error };
      if (r.timedOut || !r.event) {
        return {
          ok: true,
          detail: "等待回调消息超时，按取消处理",
          vars: { [varName]: "" },
          timedOut: true,
          cancelled: true,
        };
      }
      return {
        ok: true,
        detail: `收到回调消息：${String(r.event.content || "").slice(0, 40)}`,
        vars: {
          [varName]: r.event.content || "",
          [varName + "_from"]: r.event.from || "",
          [varName + "_msgtype"]: r.event.msgtype || "",
        },
      };
  },

  "im.callbackStop": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = ImEngine.stopCallback();
      return { ok: true, detail: r.detail };
    },

  "http.request": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const url = String(V("url", "") || "").trim();
      if (!url) return { ok: false, error: "url 为空：请填写网址" };
      const method = String(V("method", "GET") || "GET").toUpperCase();
      const timeoutMsH = Math.max(1000, (Math.max(1, Number(V("timeout", 30)) || 30)) * 1000);
      const headers = {};
      for (const seg of String(V("headers", "") || "").split(/[,，\n]/).map((x) => x.trim()).filter(Boolean)) {
        const ci = seg.indexOf(":");
        if (ci > 0) headers[seg.slice(0, ci).trim()] = seg.slice(ci + 1).trim();
      }
      const body = String(V("body", "") || "");
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMsH);
        const resp = await fetch(url, {
          method,
          headers,
          body: method === "GET" || method === "DELETE" ? undefined : body,
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        const text = await resp.text();
        let json = null;
        try { json = JSON.parse(text); } catch (_) {}
        return {
          ok: true,
          detail: `${method} ${resp.status} · ${text.length} 字符`,
          vars: {
            [String(V("var", "http") || "http")]: text,
            [String(V("var", "http") || "http") + "_status"]: resp.status,
            [String(V("var", "http") || "http") + "_json"]: json,
            [String(V("var", "http") || "http") + "_ok"]: resp.ok,
          },
        };
      } catch (e) {
        return { ok: false, error: "请求失败: " + ((e && e.message) || String(e)) };
      }
  },

  "http.download": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const url = String(V("url", "") || "").trim();
      const p2 = String(V("path", "") || "").trim();
      if (!url) return { ok: false, error: "url 为空：请填写网址" };
      if (!p2) return { ok: false, error: "path 为空：请填写保存路径" };
      const timeoutMsH = Math.max(1000, (Math.max(1, Number(V("timeout", 60)) || 60)) * 1000);
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMsH);
        const resp = await fetch(url, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` };
        const buf = Buffer.from(await resp.arrayBuffer());
        try { fs.mkdirSync(require("path").dirname(p2), { recursive: true }); } catch (_) {}
        fs.writeFileSync(p2, buf);
        return {
          ok: true,
          detail: `已下载 ${buf.length} 字节 → ${p2}`,
          vars: { [String(V("var", "file") || "file")]: p2, [String(V("var", "file") || "file") + "_size"]: buf.length },
        };
      } catch (e) {
        return { ok: false, error: "下载失败: " + ((e && e.message) || String(e)) };
      }
  },

  "http.upload": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const url = String(V("url", "") || "").trim();
      const p2 = String(V("path", "") || "").trim();
      if (!url) return { ok: false, error: "url 为空：请填写网址" };
      if (!p2 || !fs.existsSync(p2)) return { ok: false, error: "文件不存在: " + p2 };
      const field = String(V("field", "file") || "file") || "file";
      const timeoutMsH = Math.max(1000, (Math.max(1, Number(V("timeout", 60)) || 60)) * 1000);
      try {
        const fd = new FormData();
        const fbuf = fs.readFileSync(p2);
        fd.append(field, new Blob([new Uint8Array(fbuf)]), require("path").basename(p2));
        for (const seg of String(V("fields", "") || "").split(/[,，\n]/).map((x) => x.trim()).filter(Boolean)) {
          const ei = seg.indexOf("=");
          if (ei > 0) fd.append(seg.slice(0, ei).trim(), seg.slice(ei + 1).trim());
        }
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMsH);
        const resp = await fetch(url, { method: "POST", body: fd, signal: ctrl.signal });
        clearTimeout(timer);
        const text = await resp.text();
        return {
          ok: true,
          detail: `已上传 ${fbuf.length} 字节 · HTTP ${resp.status}`,
          vars: {
            [String(V("var", "http") || "http")]: text,
            [String(V("var", "http") || "http") + "_status"]: resp.status,
          },
        };
      } catch (e) {
        return { ok: false, error: "上传失败: " + ((e && e.message) || String(e)) };
      }
    },

  "mail.send": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const cfg = { host: V("host", ""), port: V("port", 465), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const r = await MailEngine.send(cfg, {
        from: V("from", ""), to: V("to", ""), cc: V("cc", ""), bcc: V("bcc", ""),
        subject: V("subject", ""), body: V("body", ""), html: V("html", false), attachments: V("attachments", ""),
      });
      return r.ok
        ? { ok: true, detail: `已发送给 ${V("to", "")} · ${V("subject", "")}`, messageId: r.messageId }
        : { ok: false, error: r.error };
  },

  "mail.sendOutlook": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await MailEngine.sendOutlook({
        to: V("to", ""), cc: V("cc", ""), subject: V("subject", ""), body: V("body", ""),
        html: V("html", false), attachments: V("attachments", ""),
      });
      return r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error };
  },

  "mail.readList": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const varName = String(V("var", "mailList") || "mailList");
      const r = await MailEngine.readList(cfg, { folder: V("folder", "INBOX"), limit: V("limit", 20) });
      return r.ok
        ? {
          ok: true,
          detail: `${r.folder} 共 ${r.items.length} 封`,
          vars: { [varName]: r.items, [varName + "_count"]: r.items.length },
        }
        : { ok: false, error: r.error };
  },

  "mail.read": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const varName = String(V("var", "mail") || "mail");
      const r = await MailEngine.read(cfg, { folder: V("folder", "INBOX"), uid: V("uid", 0) });
      return r.ok
        ? {
          ok: true,
          detail: `${r.subject} · 附件 ${r.attachments.length} 个`,
          vars: {
            [varName]: r.body,
            [varName + "_subject"]: r.subject,
            [varName + "_from"]: r.from,
            [varName + "_html"]: r.html,
            [varName + "_attachments"]: r.attachments,
          },
        }
        : { ok: false, error: r.error };
  },

  "mail.downloadAttachments": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const r = await MailEngine.downloadAttachments(cfg, { folder: V("folder", "INBOX"), uid: V("uid", 0), dir: V("dir", "") });
      return r.ok
        ? { ok: true, detail: `下载附件 ${r.count} 个 → ${V("dir", "")}`, count: r.count, files: r.files }
        : { ok: false, error: r.error };
  },

  "mail.markRead": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const r = await MailEngine.markRead(cfg, { folder: V("folder", "INBOX"), uid: V("uid", 0), read: V("read", true) });
      return r.ok ? { ok: true, detail: `uid=${r.uid} ${r.read ? "已读" : "未读"}` } : { ok: false, error: r.error };
  },

  "mail.move": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const r = await MailEngine.move(cfg, { folder: V("folder", "INBOX"), uid: V("uid", 0), dest: V("dest", "") });
      return r.ok ? { ok: true, detail: `uid=${r.uid} ${r.from} → ${r.to}` } : { ok: false, error: r.error };
  },

  "mail.delete": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const cfg = { host: V("host", ""), port: V("port", 993), secure: V("secure", true), user: V("user", ""), password: V("password", "") };
      const r = await MailEngine.del(cfg, { folder: V("folder", "INBOX"), uid: V("uid", 0), moveToTrash: V("moveToTrash", true) });
      return r.ok ? { ok: true, detail: `uid=${r.uid} 已删除（${r.mode}）` } : { ok: false, error: r.error };
  },

  "mail.close": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await MailEngine.closeAll();
      return { ok: true, detail: `已断开 ${r.closed} 个 IMAP 连接` };
    },

};
