/* ═══════════════════════════════════════════════════════
   IM 消息引擎
   P1：企微/钉钉 群机器人 webhook（text/markdown + @）
   P2：企微应用消息（个人）· 群图片 · 钉钉链接/ActionCard 卡片
   P3：消息撤回 · 企微群聊（appchat）· 发送历史 · 回调监听
   ═══════════════════════════════════════════════════════ */
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const http = require("http");

function postJson(url, body, timeoutMs) {
  return new Promise((resolve) => {
    const u = String(url || "");
    if (!/^https?:\/\//i.test(u)) {
      return resolve({ ok: false, error: "Webhook 地址必须以 http(s):// 开头" });
    }
    const payload = JSON.stringify(body);
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = setTimeout(() => {
      try { ctl && ctl.abort(); } catch (e) {}
    }, Math.max(3000, Number(timeoutMs) || 15000));
    fetch(u, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: payload,
      signal: ctl ? ctl.signal : undefined,
    })
      .then(async (res) => {
        clearTimeout(timer);
        let text = "";
        try { text = await res.text(); } catch (e) {}
        let json = null;
        try { json = JSON.parse(text); } catch (e) {}
        resolve({ ok: res.ok, status: res.status, text, json });
      })
      .catch((e) => {
        clearTimeout(timer);
        resolve({ ok: false, error: (e && e.message) || "请求失败" });
      });
  });
}

/* ── 发送历史（本地 JSONL，最多留 500 条）── */
function historyFile() {
  return path.join(os.homedir(), "Documents", "CYAgent消息记录", "im-history.jsonl");
}
function recordHistory(entry) {
  try {
    const f = historyFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const rec = Object.assign({ time: new Date().toISOString() }, entry);
    fs.appendFileSync(f, JSON.stringify(rec) + "\n", "utf8");
    // 截尾
    const lines = fs.readFileSync(f, "utf8").split("\n").filter(Boolean);
    if (lines.length > 500) fs.writeFileSync(f, lines.slice(-500).join("\n") + "\n", "utf8");
  } catch (e) {}
}
function listHistory(n) {
  try {
    const f = historyFile();
    if (!fs.existsSync(f)) return [];
    const lines = fs.readFileSync(f, "utf8").split("\n").filter(Boolean);
    return lines.slice(-Math.max(1, Number(n) || 20)).map((l) => {
      try { return JSON.parse(l); } catch (e) { return null; }
    }).filter(Boolean);
  } catch (e) {
    return [];
  }
}
function clearHistory() {
  try {
    const f = historyFile();
    if (fs.existsSync(f)) fs.writeFileSync(f, "", "utf8");
    return true;
  } catch (e) {
    return false;
  }
}

/** 企业微信群机器人 */
async function wecomWebhook(opts) {
  const o = opts || {};
  const url = String(o.url || "");
  const msgType = o.msgType === "markdown" ? "markdown" : "text";
  const content = String(o.content || "");
  if (!url) return { ok: false, error: "Webhook 地址不能为空" };
  if (!content) return { ok: false, error: "消息内容不能为空" };
  let body;
  if (msgType === "markdown") {
    // 企微 markdown 不支持 @，提醒请改用 text
    body = { msgtype: "markdown", markdown: { content } };
  } else {
    const mentioned = String(o.at || "")
      .split(/[,，;；\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    body = { msgtype: "text", text: { content } };
    if (mentioned.length) body.text.mentioned_list = mentioned;
  }
  const r = await postJson(url, body, o.timeout);
  if (!r.ok && r.error) return { ok: false, error: "发送失败: " + r.error };
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) {
    return { ok: false, error: `企业微信返回错误 ${errcode}: ${r.json.errmsg || "未知"}` };
  }
  if (!r.ok) return { ok: false, error: `HTTP ${r.status}: ${String(r.text || "").slice(0, 200)}` };
  recordHistory({ vendor: "wecom", kind: "webhook", msgType, content: String(content).slice(0, 200), at: o.at || "" });
  return {
    ok: true,
    detail: `企业微信已发送（${msgType}${o.at ? " · @" + o.at : ""}）`,
    response: r.json || r.text,
  };
}

/** 企微群机器人 · 图片（base64 + md5） */
async function wecomWebhookImage(opts) {
  const o = opts || {};
  const url = String(o.url || "");
  const imgPath = String(o.image || "");
  if (!url) return { ok: false, error: "Webhook 地址不能为空" };
  if (!imgPath || !fs.existsSync(imgPath)) return { ok: false, error: `图片不存在：${imgPath}` };
  const raw = fs.readFileSync(imgPath);
  const b64 = raw.toString("base64");
  const md5 = crypto.createHash("md5").update(raw).digest("hex");
  const body = { msgtype: "image", image: { base64: b64, md5 } };
  const r = await postJson(url, body, o.timeout);
  if (!r.ok && r.error) return { ok: false, error: "发送失败: " + r.error };
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `企业微信返回错误 ${errcode}: ${r.json.errmsg || "未知"}` };
  if (!r.ok) return { ok: false, error: `HTTP ${r.status}: ${String(r.text || "").slice(0, 200)}` };
  recordHistory({ vendor: "wecom", kind: "webhook-image", image: imgPath });
  return { ok: true, detail: `企业微信群图片已发送（${path.basename(imgPath)}）`, response: r.json || r.text };
}

/** 钉钉群机器人 */
async function dingTalkWebhook(opts) {
  const o = opts || {};
  const url = String(o.url || "");
  const msgType = o.msgType === "markdown" ? "markdown" : "text";
  const content = String(o.content || "");
  const title = String(o.title || "通知");
  const atAll = o.atAll === true || o.atAll === "true";
  const atMobiles = String(o.atMobiles || "")
    .split(/[,，;；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!url) return { ok: false, error: "Webhook 地址不能为空" };
  if (!content) return { ok: false, error: "消息内容不能为空" };
  const at = { atMobiles: atMobiles, atUserIds: [], isAtAll: atAll };
  let body;
  if (msgType === "markdown") {
    // 钉钉 markdown：title + text；@ 手机号需同时写在正文才生效
    body = {
      msgtype: "markdown",
      markdown: { title, text: content },
      at,
    };
  } else {
    body = {
      msgtype: "text",
      text: { content },
      at,
    };
  }
  const r = await postJson(url, body, o.timeout);
  if (!r.ok && r.error) return { ok: false, error: "发送失败: " + r.error };
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) {
    return { ok: false, error: `钉钉返回错误 ${errcode}: ${r.json.errmsg || "未知"}` };
  }
  if (!r.ok) return { ok: false, error: `HTTP ${r.status}: ${String(r.text || "").slice(0, 200)}` };
  recordHistory({ vendor: "dingtalk", kind: "webhook", msgType, content: String(content).slice(0, 200), at: o.atMobiles || (atAll ? "@all" : "") });
  const atDesc = atAll ? "@所有人" : atMobiles.length ? "@" + atMobiles.join("/") : "";
  return {
    ok: true,
    detail: `钉钉已发送（${msgType}${atDesc ? " · " + atDesc : ""}）`,
    response: r.json || r.text,
  };
}

/** 钉钉群机器人 · 链接卡片 */
async function dingTalkLink(opts) {
  const o = opts || {};
  const url = String(o.url || "");
  if (!url) return { ok: false, error: "Webhook 地址不能为空" };
  const body = {
    msgtype: "link",
    link: {
      title: String(o.title || "通知"),
      text: String(o.text || ""),
      messageUrl: String(o.messageUrl || ""),
      picUrl: String(o.picUrl || ""),
    },
  };
  if (!body.link.messageUrl) return { ok: false, error: "链接地址不能为空" };
  const r = await postJson(url, body, o.timeout);
  if (!r.ok && r.error) return { ok: false, error: "发送失败: " + r.error };
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `钉钉返回错误 ${errcode}: ${r.json.errmsg || "未知"}` };
  if (!r.ok) return { ok: false, error: `HTTP ${r.status}: ${String(r.text || "").slice(0, 200)}` };
  recordHistory({ vendor: "dingtalk", kind: "link", title: o.title, url: o.messageUrl });
  return { ok: true, detail: `钉钉链接卡片已发送（${o.title}）`, response: r.json || r.text };
}

/** 钉钉群机器人 · ActionCard（整体跳转 或 多按钮） */
async function dingTalkActionCard(opts) {
  const o = opts || {};
  const url = String(o.url || "");
  if (!url) return { ok: false, error: "Webhook 地址不能为空" };
  const title = String(o.title || "通知");
  const text = String(o.text || "");
  const btnOrientation = o.btnOrientation === "1" ? "1" : "0";
  // btns: "标题1|https://a,标题2|https://b"；有 singleTitle 则整体跳转
  const singleTitle = String(o.singleTitle || "").trim();
  const ac = { title, text, btnOrientation };
  if (singleTitle) {
    ac.singleTitle = singleTitle;
    ac.singleURL = String(o.singleUrl || "");
  } else {
    const btns = String(o.btns || "")
      .split(/[,，;；]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const i = s.indexOf("|");
        return i > 0
          ? { title: s.slice(0, i).trim(), actionURL: s.slice(i + 1).trim() }
          : { title: s, actionURL: "https://www.dingtalk.com" };
      });
    if (!btns.length) return { ok: false, error: "需填写整体跳转(singleTitle)或按钮列表(btns)" };
    ac.btns = btns;
  }
  const body = { msgtype: "actionCard", actionCard: ac };
  const r = await postJson(url, body, o.timeout);
  if (!r.ok && r.error) return { ok: false, error: "发送失败: " + r.error };
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `钉钉返回错误 ${errcode}: ${r.json.errmsg || "未知"}` };
  if (!r.ok) return { ok: false, error: `HTTP ${r.status}: ${String(r.text || "").slice(0, 200)}` };
  recordHistory({ vendor: "dingtalk", kind: "actionCard", title });
  return { ok: true, detail: `钉钉 ActionCard 已发送（${title}）`, response: r.json || r.text };
}

/* ── 企微应用消息（个人/部门/标签）── */
const tokenCache = { key: "", token: "", exp: 0 };
async function wecomAccessToken(corpid, secret) {
  const ck = corpid + "|" + secret;
  if (tokenCache.token && tokenCache.key === ck && Date.now() < tokenCache.exp) return tokenCache.token;
  if (!corpid || !secret) return null;
  const u = `https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${encodeURIComponent(corpid)}&corpsecret=${encodeURIComponent(secret)}`;
  const r = await postJson(u, {}, 15000).catch(() => null);
  // gettoken 是 GET；postJson 走 POST 也能通（企微接受），兜底 fetch GET
  let json = r && r.json;
  if (!json || !json.access_token) {
    try {
      const res = await fetch(u);
      json = await res.json();
    } catch (e) {
      return null;
    }
  }
  if (!json || !json.access_token) return null;
  tokenCache.token = json.access_token;
  tokenCache.key = ck;
  tokenCache.exp = Date.now() + Math.max(60, Number(json.expires_in || 7200) - 300) * 1000;
  return tokenCache.token;
}

async function wecomAppMsg(opts) {
  const o = opts || {};
  const corpid = String(o.corpid || ""), secret = String(o.secret || ""), agentid = Number(o.agentid) || 0;
  const touser = String(o.touser || "@all").trim() || "@all";
  const msgType = o.msgType === "markdown" ? "markdown" : "text";
  const content = String(o.content || "");
  if (!corpid || !secret) return { ok: false, error: "corpid / secret 不能为空" };
  if (!agentid) return { ok: false, error: "agentid 不能为空" };
  if (!content) return { ok: false, error: "消息内容不能为空" };
  const token = await wecomAccessToken(corpid, secret);
  if (!token) return { ok: false, error: "获取 access_token 失败（检查 corpid/secret）" };
  const body = {
    touser,
    toparty: String(o.toparty || ""),
    totag: String(o.totag || ""),
    agentid,
    msgtype: msgType === "markdown" ? "markdown" : "text",
    [msgType === "markdown" ? "markdown" : "text"]: { content },
    safe: 0,
  };
  const r = await postJson(`https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=${encodeURIComponent(token)}`, body, o.timeout);
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `企业微信返回错误 ${errcode}: ${r.json.errmsg || "未知"}` };
  if (!r.ok) return { ok: false, error: `HTTP ${r.status}: ${String(r.text || "").slice(0, 200)}` };
  recordHistory({ vendor: "wecom", kind: "app", msgType, touser, content: String(content).slice(0, 200) });
  return {
    ok: true,
    msgid: (r.json && r.json.msgid) || "",
    detail: `企微应用消息已发送 → ${touser}（${msgType}）`,
    response: r.json || r.text,
  };
}

/** 企微应用消息撤回（24h 内，需 msgid） */
async function wecomAppRevoke(opts) {
  const o = opts || {};
  const corpid = String(o.corpid || ""), secret = String(o.secret || "");
  const msgid = String(o.msgid || "");
  if (!corpid || !secret) return { ok: false, error: "corpid / secret 不能为空" };
  if (!msgid) return { ok: false, error: "msgid 不能为空" };
  const token = await wecomAccessToken(corpid, secret);
  if (!token) return { ok: false, error: "获取 access_token 失败" };
  const r = await postJson(`https://qyapi.weixin.qq.com/cgi-bin/message/recall?access_token=${encodeURIComponent(token)}`, { msgid }, o.timeout);
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `企微撤回失败 ${errcode}: ${r.json.errmsg || "未知"}` };
  return { ok: true, detail: `已撤回消息 ${msgid}` };
}

/** 企微群聊 appchat：创建群 */
async function wecomChatCreate(opts) {
  const o = opts || {};
  const corpid = String(o.corpid || ""), secret = String(o.secret || "");
  const userlist = String(o.userlist || "").split(/[,，;；\s]+/).map((s) => s.trim()).filter(Boolean);
  if (!corpid || !secret) return { ok: false, error: "corpid / secret 不能为空" };
  if (!userlist.length) return { ok: false, error: "群成员不能为空" };
  const token = await wecomAccessToken(corpid, secret);
  if (!token) return { ok: false, error: "获取 access_token 失败" };
  const body = { name: String(o.name || "CYAgent群"), owner: String(o.owner || userlist[0]), userlist, is_command: false };
  const r = await postJson(`https://qyapi.weixin.qq.com/cgi-bin/appchat/create?access_token=${encodeURIComponent(token)}`, body, o.timeout);
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `创建群失败 ${errcode}: ${r.json.errmsg || "未知"}` };
  return {
    ok: true,
    chatid: (r.json && r.json.chatid) || "",
    detail: `已创建群聊「${body.name}」${r.json && r.json.chatid ? " chatid=" + r.json.chatid : ""}`,
  };
}

/** 企微群聊 appchat：发群消息 */
async function wecomChatSend(opts) {
  const o = opts || {};
  const corpid = String(o.corpid || ""), secret = String(o.secret || "");
  const chatid = String(o.chatid || "");
  const msgType = o.msgType === "markdown" ? "markdown" : "text";
  const content = String(o.content || "");
  if (!corpid || !secret) return { ok: false, error: "corpid / secret 不能为空" };
  if (!chatid) return { ok: false, error: "chatid 不能为空" };
  if (!content) return { ok: false, error: "消息内容不能为空" };
  const token = await wecomAccessToken(corpid, secret);
  if (!token) return { ok: false, error: "获取 access_token 失败" };
  const body = {
    chatid,
    msgtype: msgType === "markdown" ? "markdown" : "text",
    [msgType === "markdown" ? "markdown" : "text"]: { content },
    safe: 0,
  };
  const r = await postJson(`https://qyapi.weixin.qq.com/cgi-bin/appchat/send?access_token=${encodeURIComponent(token)}`, body, o.timeout);
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `群消息失败 ${errcode}: ${r.json.errmsg || "未知"}` };
  recordHistory({ vendor: "wecom", kind: "chat", chatid, content: String(content).slice(0, 200) });
  return { ok: true, detail: `群消息已发送 → ${chatid}` };
}

/** 企微群聊 appchat：改名/加人/踢人 */
async function wecomChatUpdate(opts) {
  const o = opts || {};
  const corpid = String(o.corpid || ""), secret = String(o.secret || "");
  const chatid = String(o.chatid || "");
  if (!corpid || !secret) return { ok: false, error: "corpid / secret 不能为空" };
  if (!chatid) return { ok: false, error: "chatid 不能为空" };
  const body = { chatid };
  const ops = [];
  if (o.name) { body.name = String(o.name); ops.push("改名"); }
  const add = String(o.addUser || "").split(/[,，;；\s]+/).map((s) => s.trim()).filter(Boolean);
  const del = String(o.delUser || "").split(/[,，;；\s]+/).map((s) => s.trim()).filter(Boolean);
  if (add.length) { body.add_user_list = add; ops.push("加人"); }
  if (del.length) { body.del_user_list = del; ops.push("踢人"); }
  if (o.owner) { body.owner = String(o.owner); ops.push("转让群主"); }
  if (!ops.length) return { ok: false, error: "未指定任何变更（name/addUser/delUser/owner）" };
  const token = await wecomAccessToken(corpid, secret);
  if (!token) return { ok: false, error: "获取 access_token 失败" };
  const r = await postJson(`https://qyapi.weixin.qq.com/cgi-bin/appchat/update?access_token=${encodeURIComponent(token)}`, body, o.timeout);
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `更新群失败 ${errcode}: ${r.json.errmsg || "未知"}` };
  return { ok: true, detail: `群 ${chatid} 已${ops.join("/")}` };
}

/* ── 钉钉媒体上传（image/file）── */
async function dingTalkMediaUpload(appKey, appSecret, filePath, mediaType) {
  if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: `文件不存在：${filePath}` };
  const t = await dingTalkAccessToken(appKey, appSecret);
  if (!t) return { ok: false, error: "获取钉钉 access_token 失败（检查 appKey/appSecret）" };
  const type = mediaType === "file" ? "file" : "image";
  const fd = new FormData();
  fd.append("type", type);
  fd.append("media", new Blob([fs.readFileSync(filePath)]), path.basename(filePath) || (type === "file" ? "file.bin" : "image.png"));
  try {
    const res = await fetch(`https://oapi.dingtalk.com/media/upload?access_token=${encodeURIComponent(t)}`, { method: "POST", body: fd });
    const j = await res.json().catch(() => null);
    if (!j || (j.errcode != null && Number(j.errcode) !== 0)) {
      return { ok: false, error: `媒体上传失败 ${j ? j.errcode + ": " + (j.errmsg || "") : "HTTP " + res.status}` };
    }
    return { ok: true, mediaId: j.media_id || "", created: j.created_at, detail: `媒体已上传 media_id=${j.media_id}` };
  } catch (e) {
    return { ok: false, error: (e && e.message) || "媒体上传失败" };
  }
}

/** 企微群机器人 · 文件上传（webhook/upload_media，key 取自 webhook 地址） */
async function wecomWebhookUpload(filePath, webhookUrl) {
  const u = String(webhookUrl || "");
  const m = u.match(/key=([^&]+)/);
  if (!m) return { ok: false, error: "Webhook 地址缺少 key 参数" };
  if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: `文件不存在：${filePath}` };
  const fd = new FormData();
  fd.append("media", new Blob([fs.readFileSync(filePath)]), path.basename(filePath) || "file.bin");
  try {
    const res = await fetch(`https://qyapi.weixin.qq.com/cgi-bin/webhook/upload_media?key=${encodeURIComponent(m[1])}&type=file`, { method: "POST", body: fd });
    const j = await res.json().catch(() => null);
    if (!j || Number(j.errcode) !== 0) {
      return { ok: false, error: `企微媒体上传失败 ${j ? j.errcode + ": " + (j.errmsg || "") : "HTTP " + res.status}` };
    }
    return { ok: true, mediaId: (j.media_id || (j.media && j.media.media_id)) || "", detail: `媒体已上传` };
  } catch (e) {
    return { ok: false, error: (e && e.message) || "媒体上传失败" };
  }
}

/** 企微群机器人 · 文件消息 */
async function wecomWebhookFile(opts) {
  const o = opts || {};
  const url = String(o.url || "");
  const filePath = String(o.file || "");
  if (!url) return { ok: false, error: "Webhook 地址不能为空" };
  const up = await wecomWebhookUpload(filePath, url);
  if (!up.ok) return up;
  const body = { msgtype: "file", file: { media_id: up.mediaId } };
  const r = await postJson(url, body, o.timeout);
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `企业微信返回错误 ${errcode}: ${r.json.errmsg || "未知"}` };
  if (!r.ok && r.error) return { ok: false, error: "发送失败: " + r.error };
  recordHistory({ vendor: "wecom", kind: "webhook-file", file: filePath });
  return { ok: true, detail: `企业微信群文件已发送（${path.basename(filePath)}）`, response: r.json || r.text };
}

/** 钉钉群机器人 · 文件消息 */
async function dingTalkFile(opts) {
  const o = opts || {};
  const url = String(o.url || "");
  const appKey = String(o.appKey || ""), appSecret = String(o.appSecret || "");
  const filePath = String(o.file || "");
  if (!url) return { ok: false, error: "Webhook 地址不能为空" };
  if (!appKey || !appSecret) return { ok: false, error: "appKey / appSecret 不能为空（文件需媒体上传）" };
  const up = await dingTalkMediaUpload(appKey, appSecret, filePath, "file");
  if (!up.ok) return up;
  const body = { msgtype: "file", file: { media_id: up.mediaId } };
  const r = await postJson(url, body, o.timeout);
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `钉钉返回错误 ${errcode}: ${r.json.errmsg || "未知"}` };
  if (!r.ok && r.error) return { ok: false, error: "发送失败: " + r.error };
  recordHistory({ vendor: "dingtalk", kind: "file", file: filePath });
  return { ok: true, detail: `钉钉群文件已发送（${path.basename(filePath)}）`, response: r.json || r.text };
}

const dtTokenCache = { key: "", token: "", exp: 0 };
async function dingTalkAccessToken(appKey, appSecret) {
  const ck = appKey + "|" + appSecret;
  if (dtTokenCache.token && dtTokenCache.key === ck && Date.now() < dtTokenCache.exp) return dtTokenCache.token;
  if (!appKey || !appSecret) return null;
  try {
    const res = await fetch(`https://oapi.dingtalk.com/gettoken?appkey=${encodeURIComponent(appKey)}&appsecret=${encodeURIComponent(appSecret)}`);
    const j = await res.json();
    if (!j || !j.access_token) return null;
    dtTokenCache.token = j.access_token;
    dtTokenCache.key = ck;
    dtTokenCache.exp = Date.now() + Math.max(60, Number(j.expires_in || 7200) - 300) * 1000;
    return dtTokenCache.token;
  } catch (e) {
    return null;
  }
}

/** 钉钉群机器人 · 图片（先上传媒体取 media_id） */
async function dingTalkImage(opts) {
  const o = opts || {};
  const url = String(o.url || "");
  const appKey = String(o.appKey || ""), appSecret = String(o.appSecret || "");
  const imgPath = String(o.image || "");
  if (!url) return { ok: false, error: "Webhook 地址不能为空" };
  if (!appKey || !appSecret) return { ok: false, error: "appKey / appSecret 不能为空（图片需媒体上传）" };
  const up = await dingTalkMediaUpload(appKey, appSecret, imgPath, "image");
  if (!up.ok) return up;
  const body = { msgtype: "image", image: { media_id: up.mediaId } };
  const r = await postJson(url, body, o.timeout);
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `钉钉返回错误 ${errcode}: ${r.json.errmsg || "未知"}` };
  if (!r.ok && r.error) return { ok: false, error: "发送失败: " + r.error };
  recordHistory({ vendor: "dingtalk", kind: "image", image: imgPath });
  return { ok: true, detail: `钉钉群图片已发送（${path.basename(imgPath)}）`, response: r.json || r.text };
}

/** 钉钉工作通知（应用消息发个人，需 appKey/appSecret + agentId） */
async function dingTalkWorkNotice(opts) {
  const o = opts || {};
  const appKey = String(o.appKey || ""), appSecret = String(o.appSecret || "");
  const agentId = Number(o.agentId) || 0;
  const userIds = String(o.userIds || "").split(/[,，;；\s]+/).map((s) => s.trim()).filter(Boolean);
  const content = String(o.content || "");
  if (!appKey || !appSecret) return { ok: false, error: "appKey / appSecret 不能为空" };
  if (!agentId) return { ok: false, error: "agentId 不能为空" };
  if (!userIds.length) return { ok: false, error: "接收人不能为空" };
  if (!content) return { ok: false, error: "消息内容不能为空" };
  const token = await dingTalkAccessToken(appKey, appSecret);
  if (!token) return { ok: false, error: "获取 access_token 失败" };
  const body = {
    agent_id: agentId,
    userid_list: userIds.join(","),
    msg: { msgtype: "text", text: { content } },
  };
  const r = await postJson(`https://oapi.dingtalk.com/topapi/message/corpconversation/asyncsend?access_token=${encodeURIComponent(token)}`, body, o.timeout);
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `工作通知失败 ${errcode}: ${r.json.errmsg || "未知"}` };
  recordHistory({ vendor: "dingtalk", kind: "workNotice", userIds: userIds.join(","), content: String(content).slice(0, 200) });
  return {
    ok: true,
    taskid: (r.json && (r.json.task_id || r.json.taskid)) || "",
    detail: `钉钉工作通知已发送 → ${userIds.join("/")}`,
    response: r.json || r.text,
  };
}

/** 企微群机器人 · 图文（news/articles） */
async function wecomNews(opts) {
  const o = opts || {};
  const url = String(o.url || "");
  const title = String(o.title || "通知");
  const desc = String(o.desc || "");
  const link = String(o.link || "");
  const picurl = String(o.picurl || "");
  if (!url) return { ok: false, error: "Webhook 地址不能为空" };
  if (!link) return { ok: false, error: "图文链接不能为空" };
  const body = {
    msgtype: "news",
    news: { articles: [{ title, description: desc, url: link, picurl }] },
  };
  const r = await postJson(url, body, o.timeout);
  const errcode = r.json ? Number(r.json.errcode) : NaN;
  if (r.json && errcode !== 0) return { ok: false, error: `企业微信返回错误 ${errcode}: ${r.json.errmsg || "未知"}` };
  if (!r.ok && r.error) return { ok: false, error: "发送失败: " + r.error };
  recordHistory({ vendor: "wecom", kind: "news", title, url: link });
  return { ok: true, detail: `企微图文已发送（${title}）`, response: r.json || r.text };
}

/* ── 回调监听（@机器人/应用回调 → 本地队列，供流程等待消费）
   P2（1.12.94）：回调加密验签
   - 企微：URL 握手 echostr 验签+AES 解密；POST <Encrypt> 验签+AES 解密（msg_signature = SHA1(sort 四元组)）
   - 钉钉：sign = Base64(HmacSHA256(timestamp + "\n" + secret)) 验签 + challenge 握手
   - 未配置凭据＝明文直通（旧口径不变） ── */
const cb = { server: null, port: 0, queue: [], waiters: [], cfg: {} };

/** 企微回调签名：SHA1(sort([token, timestamp, nonce, encrypt]).join("")) */
function wecomSignature(token, timestamp, nonce, encrypt) {
  return crypto.createHash("sha1").update([String(token || ""), String(timestamp || ""), String(nonce || ""), String(encrypt || "")].sort().join(""), "utf8").digest("hex");
}
/** 企微 EncodingAESKey(43 字符) → 32 字节 key（补 "=" Base64）；IV＝key 前 16 字节 */
function wecomAesKey(encodingAesKey) {
  return Buffer.from(String(encodingAesKey) + "=", "base64");
}
/** 企微 AES 解密：random16 + len(u32be) + msg + receiveid，PKCS7 去垫 */
function wecomDecrypt(encodingAesKey, cipherB64) {
  const key = wecomAesKey(encodingAesKey);
  if (key.length !== 32) throw new Error("EncodingAESKey 非法（解出应为 32 字节）");
  const d = crypto.createDecipheriv("aes-256-cbc", key, key.subarray(0, 16));
  d.setAutoPadding(false);
  let out = Buffer.concat([d.update(Buffer.from(String(cipherB64), "base64")), d.final()]);
  const pad = out.length ? out[out.length - 1] : 0;
  if (pad >= 1 && pad <= 32) out = out.subarray(0, out.length - pad);
  if (out.length < 20) throw new Error("解密结果过短");
  const msgLen = out.readUInt32BE(16);
  const msg = out.subarray(20, 20 + msgLen).toString("utf8");
  const receiveid = out.subarray(20 + msgLen).toString("utf8");
  return { msg, receiveid };
}
/** 企微 AES 加密（测试/回包用） */
function wecomEncrypt(encodingAesKey, plain, receiveid) {
  const key = wecomAesKey(encodingAesKey);
  const raw = Buffer.concat([
    crypto.randomBytes(16),
    (() => { const b = Buffer.alloc(4); b.writeUInt32BE(Buffer.byteLength(plain, "utf8"), 0); return b; })(),
    Buffer.from(String(plain || ""), "utf8"),
    Buffer.from(String(receiveid || ""), "utf8"),
  ]);
  const padN = 32 - (raw.length % 32);
  const padded = Buffer.concat([raw, Buffer.alloc(padN, padN)]);
  const c = crypto.createCipheriv("aes-256-cbc", key, key.subarray(0, 16));
  c.setAutoPadding(false); // 只留手动 PKCS7——默认自动垫会再叠一层（密文非 32 倍）
  return Buffer.concat([c.update(padded), c.final()]).toString("base64");
}
/** 钉钉回调签名：Base64(HmacSHA256(key=secret, data=timestamp + "\n" + secret)) */
function dingSign(secret, timestamp) {
  return crypto.createHmac("sha256", String(secret || "")).update(String(timestamp || "") + "\n" + String(secret || ""), "utf8").digest("base64");
}
/** XML 取 CDATA/文本（回调明文解析用，免引 XML 库） */
function xmlField(xml, tag) {
  const m = String(xml || "").match(new RegExp("<" + tag + ">\\s*(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([^<]*))\\s*</" + tag + ">"));
  return m ? (m[1] != null ? m[1] : m[2] || "") : "";
}

function startCallback(port, opts) {
  if (cb.server) return { ok: true, port: cb.port, detail: `回调已在监听 :${cb.port}` };
  const p = Number(port) || 18321;
  const cfg = {
    token: String((opts && opts.token) || ""),
    aesKey: String((opts && opts.aesKey) || ""),
    secret: String((opts && opts.secret) || ""),
  };
  cb.cfg = cfg;
  const verifyWecom = !!(cfg.token && cfg.aesKey);
  const verifyDing = !!cfg.secret;
  try {
    cb.server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (d) => (raw += d.toString("utf8")));
      req.on("end", () => {
        const u = req.url || "/";
        let q = null;
        try { q = new URL("http://x" + u).searchParams; } catch (e) {}
        const isWecomUrl = !!(q && (q.get("echostr") != null || q.get("msg_signature") != null));
        const isDingUrl = !!(q && q.get("challenge") != null) || !!(q && q.get("sign") != null && !q.get("msg_signature"));

        // ── URL 验证握手 ──
        if (q && q.get("echostr") != null) {
          // 企微 GET 握手：验签 + AES 解密 echostr，回明文
          const ts = q.get("timestamp") || "", nonce = q.get("nonce") || "";
          const sig = q.get("msg_signature") || "";
          const enc = q.get("echostr") || "";
          if (verifyWecom) {
            if (wecomSignature(cfg.token, ts, nonce, enc) !== String(sig).toLowerCase()) {
              res.writeHead(403, { "Content-Type": "text/plain" });
              res.end("signature mismatch");
              return;
            }
            let plain = enc;
            try { plain = wecomDecrypt(cfg.aesKey, enc).msg; } catch (e) {
              res.writeHead(400, { "Content-Type": "text/plain" });
              res.end("decrypt failed");
              return;
            }
            res.writeHead(200, { "Content-Type": "text/plain" });
            res.end(plain);
            return;
          }
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end(enc);
          return;
        }
        if (q && q.get("challenge") != null) {
          // 钉钉 GET 握手：验 sign，回 {challenge}
          const ts = q.get("timestamp") || "";
          const sig = q.get("sign") || "";
          const ch = q.get("challenge") || "";
          if (verifyDing && dingSign(cfg.secret, ts) !== String(sig)) {
            res.writeHead(403, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "signature mismatch" }));
            return;
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ challenge: ch }));
          return;
        }

        // ── 事件投递 ──
        let plainXmlOrJson = raw;
        let from = "", content = "", msgtype = "text", rawObj = null;
        if (verifyWecom && (isWecomUrl || /^\s*<xml/i.test(raw) || /<Encrypt>/i.test(raw))) {
          // 企微加密回调：XML <Encrypt> 取密文 → 验签 → 解密
          const enc = xmlField(raw, "Encrypt");
          const ts = q ? (q.get("timestamp") || "") : "";
          const nonce = q ? (q.get("nonce") || "") : "";
          const sig = q ? (q.get("msg_signature") || q.get("msg_signature") || "") : "";
          if (!enc || wecomSignature(cfg.token, ts, nonce, enc) !== String(sig).toLowerCase()) {
            res.writeHead(403, { "Content-Type": "text/plain" });
            res.end("signature mismatch");
            return;
          }
          let dec = null;
          try { dec = wecomDecrypt(cfg.aesKey, enc); } catch (e) {
            res.writeHead(400, { "Content-Type": "text/plain" });
            res.end("decrypt failed");
            return;
          }
          plainXmlOrJson = dec.msg;
          from = xmlField(plainXmlOrJson, "FromUserName");
          content = xmlField(plainXmlOrJson, "Content");
          msgtype = xmlField(plainXmlOrJson, "MsgType") || "text";
          rawObj = { xml: plainXmlOrJson, receiveid: dec.receiveid };
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end("success");
        } else if (verifyDing && isDingUrl) {
          // 钉钉回调：验 sign（POST 事件也带）
          const ts = q ? (q.get("timestamp") || "") : "";
          const sig = q ? (q.get("sign") || "") : "";
          if (dingSign(cfg.secret, ts) !== String(sig)) {
            res.writeHead(403, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "signature mismatch" }));
            return;
          }
          try {
            const j = raw ? JSON.parse(raw) : {};
            rawObj = j;
            from = j.from || j.senderId || j.sender?.userid || j.userid || "";
            content = j.content || j.text?.content || j.msgtype || "";
            msgtype = j.msgtype || j.msgType || "text";
          } catch (e) {
            content = String(raw || "").slice(0, 200);
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        } else {
          // 明文直通（旧口径；未配置凭据）
          try {
            const j = raw ? JSON.parse(raw) : {};
            from = j.from || j.FromUserName || j.senderId || j.userid || j.sender?.userid || "";
            content = j.content || j.text?.content || j.Content || j.msgtype || raw.slice(0, 200);
            msgtype = j.msgtype || j.msgType || "text";
            rawObj = j;
          } catch (e) {
            if (/^\s*<xml/i.test(raw)) {
              from = xmlField(raw, "FromUserName");
              content = xmlField(raw, "Content") || xmlField(raw, "MsgType");
              msgtype = xmlField(raw, "MsgType") || "text";
              rawObj = { xml: raw };
            } else {
              content = String(raw || "").slice(0, 200);
            }
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        }

        const ev = {
          from: from || "",
          content: content || "",
          msgtype: msgtype || "text",
          raw: rawObj,
          time: new Date().toISOString(),
          verified: verifyWecom || verifyDing,
        };
        const w = cb.waiters.shift();
        if (w) w(ev);
        else cb.queue.push(ev);
      });
    });
    cb.server.on("error", () => { cb.server = null; });
    cb.server.listen(p, "0.0.0.0");
    cb.port = p;
    const mode = verifyWecom && verifyDing ? "企微+钉钉验签" : verifyWecom ? "企微验签+解密" : verifyDing ? "钉钉验签" : "明文直通（未配置凭据）";
    return { ok: true, port: p, detail: `回调监听已启动 :${p}（${mode}）` };
  } catch (e) {
    return { ok: false, error: (e && e.message) || "回调启动失败" };
  }
}
function stopCallback() {
  if (cb.server) {
    try { cb.server.close(); } catch (e) {}
  }
  cb.server = null;
  // 释放等待者
  while (cb.waiters.length) cb.waiters.shift()(null);
  return { ok: true, detail: "回调监听已停止" };
}
function waitCallback(timeoutMs) {
  const t = Math.max(0, Number(timeoutMs) || 0);
  if (cb.queue.length) return Promise.resolve({ ok: true, event: cb.queue.shift() });
  if (!cb.server) return Promise.resolve({ ok: false, error: "回调监听未启动" });
  return new Promise((resolve) => {
    let done = false;
    const timer = t > 0 ? setTimeout(() => {
      if (done) return;
      done = true;
      const i = cb.waiters.indexOf(waiter);
      if (i >= 0) cb.waiters.splice(i, 1);
      resolve({ ok: true, event: null, timedOut: true });
    }, t) : null;
    const waiter = (ev) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      resolve({ ok: true, event: ev || null, timedOut: !ev });
    };
    cb.waiters.push(waiter);
  });
}

module.exports = {
  wecomWebhook, wecomWebhookImage, wecomWebhookFile, dingTalkWebhook, dingTalkLink, dingTalkActionCard,
  wecomAppMsg, wecomAppRevoke, wecomChatCreate, wecomChatSend, wecomChatUpdate, wecomAccessToken, wecomNews,
  dingTalkImage, dingTalkFile, dingTalkWorkNotice, dingTalkAccessToken,
  listHistory, clearHistory,
  startCallback, stopCallback, waitCallback,
  wecomSignature, wecomEncrypt, wecomDecrypt, dingSign,
  postJson,
};
