/**
 * 浏览器 UI 元素拾取器（v3）
 * 
 * 核心认知（实测 Chrome 144）：
 * - 页面 CDP（/devtools/page/xxx）→ Accessibility.getFullAXTree 有效（网页元素）
 * - 浏览器 CDP（/devtools/browser/xxx）→ Accessibility.getFullAXTree 返回 0 节点（Chrome 限制）
 * - 扩展桥（chrome.tabs API）→ 标签/地址栏/导航按钮（浏览器 UI）
 * 
 * 策略：
 * 1. 标签页/地址栏/导航按钮 → 扩展桥 browserUI 消息（最可靠）
 * 2. 网页内元素 → 页面 CDP Accessibility.getFullAXTree
 * 3. 浏览器 CDP Input.* → Ctrl+L 等快捷键操作
 */

const WebSocket = require("ws");

/** 获取浏览器级 WebSocket URL（非页面级） */
async function getBrowserWsUrl(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`);
    const data = await res.json();
    return data.webSocketDebuggerUrl || null;
  } catch (_) {
    return null;
  }
}

/** 获取页面级 WebSocket URL（AX 树有效） */
async function getPageWsUrl(port, tabId) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json`);
    const list = await res.json();
    const pages = (list || []).filter(t => t.type === "page" && t.webSocketDebuggerUrl);
    if (!pages.length) return null;
    const hit = tabId ? pages.find(p => String(p.id) === String(tabId)) : pages.find(p => p.active) || pages[0];
    return hit ? hit.webSocketDebuggerUrl : null;
  } catch (_) {
    return null;
  }
}

/** 通过页面级 CDP 获取网页元素 AX 树（替代浏览器级——浏览器级返回 0 节点） */
async function getBrowserUITree(browserWsUrlOrPageWsUrl) {
  // 兼容：传入的是页面级 WS URL（推荐）或浏览器级（降级尝试）
  const wsUrl = browserWsUrlOrPageWsUrl;
  if (!wsUrl) return { elements: [], error: "无 CDP 连接" };

  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.on("open", r));

  // 先 enable Accessibility
  await new Promise((resolve) => {
    const id0 = 0;
    const handler = (d) => {
      const msg = JSON.parse(d);
      if (msg.id === id0) { ws.off("message", handler); resolve(); }
    };
    ws.on("message", handler);
    ws.send(JSON.stringify({ id: id0, method: "Accessibility.enable" }));
  });

  const axResult = await new Promise((resolve) => {
    ws.on("message", (d) => {
      const msg = JSON.parse(d);
      if (msg.id === 1) resolve(msg.result);
    });
    ws.send(JSON.stringify({ id: 1, method: "Accessibility.getFullAXTree" }));
  });

  ws.close();

  const nodes = axResult?.nodes || [];
  const elements = [];

  for (const node of nodes) {
    const role = node.role?.value || "";
    const name = node.name?.value || "";
    const domId = node.domId?.value || "";
    if (!name && !domId) continue;

    // 判断元素类型
    const isUrlBar = /address|url|location|omnibox|search/i.test(name) ||
      /address|url|location|omnibox/i.test(domId);
    const isTab = role === "tab" || role === "tablist" || /tab/i.test(name);
    const isButton = role === "button" || role === "link";
    const isInput = ["textbox", "searchbox", "combobox", "textField"].includes(role);

    let bbox = null;
    if (node.bounds) {
      bbox = {
        x: Math.round(node.bounds.x),
        y: Math.round(node.bounds.y),
        w: Math.round(node.bounds.width),
        h: Math.round(node.bounds.height),
      };
    }

    elements.push({
      id: node.backendDOMNodeId || node.nodeId || elements.length,
      role,
      type: isUrlBar ? "input" : isTab ? "tab" : isButton ? "button" : isInput ? "input" : "other",
      name,
      domId,
      bbox,
      isUrlBar,
      isTab,
      actionable: isUrlBar || isTab || isButton || isInput,
    });
  }

  // 优先级排序：地址栏 > 标签页 > 按钮 > 其他
  elements.sort((a, b) => {
    const score = (e) => (e.isUrlBar ? 100 : e.isTab ? 90 : e.type === "button" ? 80 : 0);
    return score(b) - score(a);
  });

  return { elements, total: elements.length };
}

/** 点击浏览器 UI 元素（浏览器级 CDP） */
async function clickBrowserUI(browserWsUrl, bbox) {
  if (!bbox || !browserWsUrl) return { ok: false, error: "参数不完整" };

  const ws = new WebSocket(browserWsUrl);
  await new Promise((r) => ws.on("open", r));

  const cx = bbox.x + bbox.w / 2;
  const cy = bbox.y + bbox.h / 2;

  await new Promise((resolve) => {
    ws.on("message", (d) => {
      const msg = JSON.parse(d);
      if (msg.id === 1) resolve(msg.result);
    });
    ws.send(JSON.stringify({
      id: 1, method: "Input.dispatchMouseEvent",
      params: { type: "mousePressed", x: cx, y: cy, button: "left", clickCount: 1 },
    }));
  });

  await new Promise((resolve) => {
    ws.on("message", (d) => {
      const msg = JSON.parse(d);
      if (msg.id === 2) resolve(msg.result);
    });
    ws.send(JSON.stringify({
      id: 2, method: "Input.dispatchMouseEvent",
      params: { type: "mouseReleased", x: cx, y: cy, button: "left", clickCount: 1 },
    }));
  });

  ws.close();
  return { ok: true, x: cx, y: cy };
}

/** 聚焦地址栏（Ctrl+L） */
async function focusUrlBar(browserWsUrl) {
  if (!browserWsUrl) return { ok: false, error: "无法获取浏览器 CDP 连接" };

  const ws = new WebSocket(browserWsUrl);
  await new Promise((r) => ws.on("open", r));

  // 发送 Ctrl+L
  await new Promise((resolve) => {
    ws.on("message", (d) => {
      const msg = JSON.parse(d);
      if (msg.id === 1) resolve(msg.result);
    });
    ws.send(JSON.stringify({
      id: 1, method: "Input.dispatchKeyEvent",
      params: { type: "keyDown", key: "l", code: "KeyL", modifiers: 2 }, // 2 = Ctrl
    }));
  });

  await new Promise((resolve) => {
    ws.on("message", (d) => {
      const msg = JSON.parse(d);
      if (msg.id === 2) resolve(msg.result);
    });
    ws.send(JSON.stringify({
      id: 2, method: "Input.dispatchKeyEvent",
      params: { type: "keyUp", key: "l", code: "KeyL", modifiers: 2 },
    }));
  });

  ws.close();
  return { ok: true, detail: "已聚焦地址栏" };
}

/** 在地址栏输入 URL 并回车 */
async function typeUrl(browserWsUrl, url) {
  if (!browserWsUrl) return { ok: false, error: "无法获取浏览器 CDP 连接" };

  // 先聚焦地址栏
  await focusUrlBar(browserWsUrl);

  const ws = new WebSocket(browserWsUrl);
  await new Promise((r) => ws.on("open", r));

  // 输入 URL（逐字符发送）
  for (const char of url) {
    await new Promise((resolve) => {
      ws.on("message", (d) => {
        const msg = JSON.parse(d);
        if (msg.id === 1) resolve(msg.result);
      });
      ws.send(JSON.stringify({
        id: 1, method: "Input.dispatchKeyEvent",
        params: { type: "char", text: char },
      }));
    });
  }

  // 按 Enter
  await new Promise((resolve) => {
    ws.on("message", (d) => {
      const msg = JSON.parse(d);
      if (msg.id === 2) resolve(msg.result);
    });
    ws.send(JSON.stringify({
      id: 2, method: "Input.dispatchKeyEvent",
      params: { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 },
    }));
  });

  ws.close();
  return { ok: true, detail: `已输入 URL: ${url}` };
}

module.exports = {
  getBrowserWsUrl,
  getBrowserUITree,
  clickBrowserUI,
  focusUrlBar,
  typeUrl,
};
