/* CYAgent 浏览器桥 · background.js (Chrome 102 兼容) */
"use strict";

var WS_PORTS = [9337, 9336];
var ws = null;
var clientId = null;
var tabsTimer = null;
var kind = "chrome";

// 浏览器类型检测（安全方式）
try {
  var ua = (typeof navigator !== "undefined" && navigator.userAgent) ? String(navigator.userAgent) : "";
  if (/msedge|edg\//i.test(ua)) kind = "edge";
  else if (/360/i.test(ua)) kind = "360";
  else if (/qax|qianxin/i.test(ua)) kind = "qax";
} catch(_) {}

// 获取或生成客户端 ID
function getClientId(cb) {
  try {
    chrome.storage.local.get("cyagentClientId", function(o) {
      if (o && o.cyagentClientId) { cb(o.cyagentClientId); return; }
      var id = "cid-" + Date.now() + "-" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      chrome.storage.local.set({ cyagentClientId: id }, function() { cb(id); });
    });
  } catch(_) {
    cb("cid-" + Date.now() + "-" + Math.random().toString(36).slice(2));
  }
}

// WebSocket 连接
function connect() {
  if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
  getClientId(function(id) {
    clientId = id;
    for (var pi = 0; pi < WS_PORTS.length; pi++) {
      try {
        var w = new WebSocket("ws://127.0.0.1:" + WS_PORTS[pi]);
        (function(port) {
          var timer = setTimeout(function() { try { w.close(); } catch(_){} }, 2000);
          w.onopen = function() {
            clearTimeout(timer);
            ws = w;
            sendMsg({ t: "hello", clientId: clientId, kind: kind });
            startTabsPoll();
          };
          w.onmessage = function(ev) {
            try {
              var msg = JSON.parse(ev.data);
              if (msg && msg.id) handleRequest(msg);
            } catch(_) {}
          };
          w.onclose = function() {
            if (ws === w) { ws = null; stopTabsPoll(); setTimeout(connect, 3000); }
          };
          w.onerror = function() {};
        })(WS_PORTS[pi]);
        return;
      } catch(_) {}
    }
    setTimeout(connect, 3000);
  });
}

function sendMsg(obj) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch(_) {}
  }
}

function reply(id, data) {
  var msg = { id: id, ok: true };
  for (var k in data) msg[k] = data[k];
  sendMsg(msg);
}

function replyErr(id, err) {
  sendMsg({ id: id, ok: false, error: String(err || "unknown") });
}

function startTabsPoll() {
  stopTabsPoll();
  reportTabs();
  tabsTimer = setInterval(reportTabs, 2000);
}

function stopTabsPoll() {
  if (tabsTimer) { clearInterval(tabsTimer); tabsTimer = null; }
}

function reportTabs() {
  try {
    chrome.tabs.query({}, function(tabs) {
      var list = [];
      for (var i = 0; i < (tabs || []).length; i++) {
        var t = tabs[i];
        list.push({ id: String(t.id), url: t.url || "", title: t.title || "", windowId: t.windowId, active: t.active, kind: kind });
      }
      sendMsg({ t: "tabs", tabs: list });
    });
  } catch(_) {}
}

function handleRequest(msg) {
  var id = msg.id;
  var t = msg.t;
  try {
    if (t === "ping") { reply(id, {}); return; }

    if (t === "tabs") {
      chrome.tabs.query({}, function(tabs) {
        var list = [];
        for (var i = 0; i < (tabs || []).length; i++) {
          var tab = tabs[i];
          list.push({ id: String(tab.id), url: tab.url || "", title: tab.title || "", windowId: tab.windowId, active: tab.active, kind: kind });
        }
        reply(id, { tabs: list });
      });
      return;
    }

    if (t === "eval") {
      chrome.scripting.executeScript({
        target: { tabId: Number(msg.tabId) },
        func: function(code) {
          try {
            var r = eval(code);
            return { ok: true, value: r === undefined ? null : JSON.parse(JSON.stringify(r)) };
          } catch(e) { return { ok: false, error: e.message }; }
        },
        args: [String(msg.expr || "")]
      }, function(results) {
        if (chrome.runtime.lastError) { replyErr(id, chrome.runtime.lastError.message); return; }
        var r = results && results[0] && results[0].result;
        if (r && r.ok) reply(id, { value: r.value });
        else replyErr(id, (r && r.error) || "eval failed");
      });
      return;
    }

    if (t === "framesEval") {
      chrome.scripting.executeScript({
        target: { tabId: Number(msg.tabId), allFrames: true },
        func: function(code) {
          try {
            var r = eval(code);
            return { ok: true, value: r === undefined ? null : JSON.parse(JSON.stringify(r)) };
          } catch(e) { return { ok: false, error: e.message }; }
        },
        args: [String(msg.expr || "")]
      }, function(results) {
        if (chrome.runtime.lastError) { replyErr(id, chrome.runtime.lastError.message); return; }
        var frames = [];
        for (var i = 0; i < (results || []).length; i++) {
          var r = results[i];
          frames.push({ frameId: i, ok: r && r.result && r.result.ok, value: r && r.result ? r.result.value : null, error: r && r.result ? r.result.error : "" });
        }
        reply(id, { frames: frames });
      });
      return;
    }

    if (t === "pick") {
      chrome.scripting.executeScript({
        target: { tabId: Number(msg.tabId) },
        func: function(code) {
          try {
            var r = eval(code);
            return r === undefined ? null : JSON.parse(JSON.stringify(r));
          } catch(e) { return { error: e.message }; }
        },
        args: [String(msg.script || "")]
      }, function(results) {
        if (chrome.runtime.lastError) { replyErr(id, chrome.runtime.lastError.message); return; }
        var r = results && results[0] && results[0].result;
        if (r && r.error) replyErr(id, r.error);
        else reply(id, { result: r });
      });
      return;
    }

    if (t === "activate") {
      chrome.tabs.update(Number(msg.tabId), { active: true }, function() {
        if (chrome.runtime.lastError) replyErr(id, chrome.runtime.lastError.message);
        else reply(id, {});
      });
      return;
    }

    if (t === "close") {
      chrome.tabs.remove(Number(msg.tabId), function() {
        if (chrome.runtime.lastError) replyErr(id, chrome.runtime.lastError.message);
        else reply(id, {});
      });
      return;
    }

    if (t === "browserUI") {
      chrome.tabs.query({}, function(tabs) {
        var ui = [];
        for (var i = 0; i < (tabs || []).length; i++) {
          var tab = tabs[i];
          ui.push({ kind: "tab", tabId: String(tab.id), title: tab.title || "", url: tab.url || "", active: tab.active });
        }
        reply(id, { elements: ui });
      });
      return;
    }

    if (t === "debugFrames") {
      chrome.scripting.executeScript({
        target: { tabId: Number(msg.tabId), allFrames: true },
        func: function() { return { url: location.href, frameId: 0 }; }
      }, function(results) {
        if (chrome.runtime.lastError) { replyErr(id, chrome.runtime.lastError.message); return; }
        var frames = [];
        for (var i = 0; i < (results || []).length; i++) {
          frames.push({ frameId: i, url: results[i] && results[i].result && results[i].result.url });
        }
        reply(id, { frames: frames });
      });
      return;
    }

    replyErr(id, "unknown command: " + t);
  } catch(e) {
    replyErr(id, e && e.message || e);
  }
}

// 启动
connect();

// SW 生命周期
if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(function() { connect(); });
  chrome.runtime.onInstalled.addListener(function() { connect(); });
}
