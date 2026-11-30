/* ═══════════════════════════════════════════════════════
   奇安信浏览器 CDP 元素拾取引擎
   qax-pick-engine.js
   
   基于 CDP 1.3 协议，兼容 Chromium 102+（含奇安信可信浏览器）
   
   核心能力：
   - CDP WebSocket 连接管理（多标签页）
   - 元素拾取（坐标 → DOM 节点 → 属性/样式/选择器）
   - 实时悬停高亮（Overlay.highlightNode）
   - CSS 选择器生成（id/class/tag/nth-child）
   - 三级拾取策略（精确/选择器/坐标）
   ═══════════════════════════════════════════════════════ */
"use strict";

const WebSocket = require("ws");
const http = require("http");

/* ── CDP 连接管理 ─────────────────────────────────────── */

class CdpConnection {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this._msgId = 0;
    this._pending = new Map();
    this._events = new Map();
    this._connected = false;
  }

  connect(timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl, { perMessageDeflate: false });
      const timer = setTimeout(() => {
        this.ws.close();
        reject(new Error("CDP 连接超时"));
      }, timeoutMs);

      this.ws.on("open", () => {
        clearTimeout(timer);
        this._connected = true;
        resolve(true);
      });

      this.ws.on("message", (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.id && this._pending.has(msg.id)) {
            const { resolve: res, reject: rej } = this._pending.get(msg.id);
            this._pending.delete(msg.id);
            if (msg.error) rej(new Error(msg.error.message || "CDP error"));
            else res(msg.result || {});
          } else if (msg.method) {
            // 事件分发
            const handlers = this._events.get(msg.method);
            if (handlers) handlers.forEach((fn) => fn(msg.params || {}));
          }
        } catch (_) {}
      });

      this.ws.on("error", (e) => {
        clearTimeout(timer);
        this._connected = false;
        if (this._pending.size === 0) reject(e);
      });

      this.ws.on("close", () => {
        this._connected = false;
        for (const [, { reject: rej }] of this._pending) {
          rej(new Error("CDP 连接已关闭"));
        }
        this._pending.clear();
      });
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (!this._connected || !this.ws) return reject(new Error("CDP 未连接"));
      const id = ++this._msgId;
      this._pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this._pending.has(id)) {
          this._pending.delete(id);
          reject(new Error("CDP 调用超时: " + method));
        }
      }, 15000);
    });
  }

  on(event, handler) {
    if (!this._events.has(event)) this._events.set(event, new Set());
    this._events.get(event).add(handler);
    return () => this._events.get(event)?.delete(handler);
  }

  close() {
    this._connected = false;
    if (this.ws) this.ws.close();
    this.ws = null;
  }

  get connected() {
    return this._connected;
  }
}

/* ── 浏览器发现与连接 ─────────────────────────────────── */

class QaxBrowser {
  /**
   * 发现本地浏览器 CDP 端口
   */
  static async discover(ports = [9222, 9223, 9224, 9225, 9226]) {
    for (const port of ports) {
      try {
        const info = await this._fetchVersion(port);
        if (info && info.Browser) {
          return { port, ...info };
        }
      } catch (_) {}
    }
    return null;
  }

  static _fetchVersion(port) {
    return new Promise((resolve, reject) => {
      const req = http.get(`http://127.0.0.1:${port}/json/version`, { timeout: 3000 }, (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve(JSON.parse(d));
          } catch (_) {
            reject(new Error("invalid response"));
          }
        });
      });
      req.on("error", reject);
      req.on("timeout", () => { req.destroy(); reject(new Error("timeout")); });
    });
  }

  /**
   * 获取所有标签页
   */
  static async listTabs(port) {
    return new Promise((resolve, reject) => {
      const req = http.get(`http://127.0.0.1:${port}/json/list`, { timeout: 5000 }, (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            const tabs = JSON.parse(d);
            resolve(tabs.filter((t) => t.type === "page" && t.webSocketDebuggerUrl));
          } catch (_) {
            reject(new Error("解析标签页列表失败"));
          }
        });
      });
      req.on("error", reject);
    });
  }

  /**
   * 创建新标签页
   */
  static async newTab(port, url = "about:blank") {
    return new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { timeout: 5000 }, (res) => {
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => {
          try {
            resolve(JSON.parse(d));
          } catch (_) {
            reject(new Error("创建标签页失败"));
          }
        });
      });
      req.on("error", reject);
    });
  }
}

/* ── CSS 选择器生成器 ─────────────────────────────────── */

function generateSelector(node) {
  // node: { tag, id, classes, attributes, parent, index, nth }
  if (node.id) return "#" + node.id.replace(/[^a-zA-Z0-9_-]/g, function(m) { return "\\" + m; });

  let sel = node.tag.toLowerCase();
  if (node.classes && node.classes.length > 0) {
    sel += "." + node.classes.map((c) => c.replace(/[^a-zA-Z0-9_-]/g, (m) => "\\" + m)).join(".");
  }

  // 唯一性检查
  if (node.parent) {
    const nth = node.nth || node.index;
    if (nth > 1) sel += `:nth-child(${nth})`;
  }
  return sel;
}

/* ── 元素拾取引擎 ─────────────────────────────────────── */

class PickEngine {
  constructor() {
    this.conn = null;
    this.tabInfo = null;
    this._enabled = false;
    this._hoverHandler = null;
  }

  /**
   * 连接到指定标签页
   */
  async connect(wsUrl) {
    if (this.conn) this.conn.close();
    this.conn = new CdpConnection(wsUrl);
    await this.conn.connect();
    // 启用核心域
    await this.conn.send("DOM.enable");
    await this.conn.send("Runtime.enable");
    await this.conn.send("CSS.enable");
    await this.conn.send("Overlay.enable");
    this._enabled = true;
    return true;
  }

  /**
   * 连接到浏览器（自动发现 + 选择标签页）
   */
  async connectToBrowser(port = null, tabIndex = 0) {
    if (!port) {
      const discovered = await QaxBrowser.discover();
      if (!discovered) throw new Error("未发现 CDP 浏览器，请用 --remote-debugging-port 启动");
      port = discovered.port;
    }
    const tabs = await QaxBrowser.listTabs(port);
    if (!tabs || tabs.length === 0) throw new Error("无可用标签页");
    const tab = tabs[Math.min(tabIndex, tabs.length - 1)];
    this.tabInfo = tab;
    await this.connect(tab.webSocketDebuggerUrl);
    return { port, tab: { title: tab.title, url: tab.url } };
  }

  /**
   * 坐标拾取：屏幕坐标 → 元素信息
   */
  async pickAt(x, y) {
    if (!this._enabled) throw new Error('引擎未连接');
    
    // 获取文档信息
    const { root } = await this.conn.send('DOM.getDocument', { depth: 0 });
    
    // 坐标 → 节点（使用绝对坐标）
    let nodeId = 0;
    try {
      const r1 = await this.conn.send('DOM.getNodeForLocation', {
        x: Math.round(x), y: Math.round(y),
        includeUserAgentShadowDOM: true,
      });
      nodeId = r1.nodeId || 0;
    } catch(_) {}
    
    // 备选：通过 JS 查询坐标下的元素
    if (!nodeId) {
      try {
        const { result } = await this.conn.send('Runtime.evaluate', {
          expression: `(function() {
            var el = document.elementFromPoint(${Math.round(x)}, ${Math.round(y)});
            if (!el) return '0';
            // 返回元素路径让 DOM.querySelector 定位
            return '1';
          })()`,
          returnByValue: true,
        });
        if (result.value === '1') {
          const { result: r2 } = await this.conn.send('Runtime.evaluate', {
            expression: `(function() {
              var el = document.elementFromPoint(${Math.round(x)}, ${Math.round(y)});
              if (!el) return null;
              var r = el.getBoundingClientRect();
              return JSON.stringify({
                tag: el.tagName.toLowerCase(),
                id: el.id || '',
                name: el.name || '',
                type: el.type || '',
                classes: Array.from(el.classList),
                text: (el.textContent || '').trim().substring(0, 100),
                rect: {x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height)},
                attributes: (function(){var a={};for(var i=0;i<el.attributes.length;i++)a[el.attributes[i].name]=el.attributes[i].value;return a;})()
              });
            })()`,
            returnByValue: true,
          });
          if (r2.value) {
            const info = JSON.parse(r2.value);
            info.nodeId = 0;
            info.selector = info.id ? '#'+info.id : info.tag.toLowerCase();
            info.boxModel = { width: info.rect.width, height: info.rect.height, content: [info.rect.x, info.rect.y, info.rect.x+info.rect.width, info.rect.y, info.rect.x+info.rect.width, info.rect.y+info.rect.height, info.rect.x, info.rect.y+info.rect.height] };
            info.styles = {};
            return { ok: true, ...info };
          }
        }
      } catch(_) {}
    }
    
    if (!nodeId) return { ok: false, error: '该位置无元素' };
    const nodeInfo = await this._describeNode(nodeId);
    await this.highlightNode(nodeId);
    return { ok: true, ...nodeInfo };
  }

  /**
   * CSS 选择器拾取
   */
  async pickBySelector(selector) {
    if (!this._enabled) throw new Error("引擎未连接");

    const { root } = await this.conn.send("DOM.getDocument", { depth: 0 });
    const { nodeId } = await this.conn.send("DOM.querySelector", {
      nodeId: root.nodeId,
      selector,
    });

    if (!nodeId) return { ok: false, error: "未找到元素: " + selector };

    const nodeInfo = await this._describeNode(nodeId);
    await this.highlightNode(nodeId);
    return { ok: true, ...nodeInfo };
  }

  /**
   * JavaScript 表达式拾取
   */
  async pickByExpression(expression) {
    if (!this._enabled) throw new Error("引擎未连接");

    const { result } = await this.conn.send("Runtime.evaluate", {
      expression: `
        (function() {
          var el = ${expression};
          if (!el) return null;
          var r = el.getBoundingClientRect();
          return JSON.stringify({
            tag: el.tagName,
            id: el.id || '',
            name: el.name || '',
            type: el.type || '',
            classes: Array.from(el.classList),
            text: (el.textContent || '').trim().substring(0, 100),
            value: el.value || '',
            placeholder: el.placeholder || '',
            href: el.href || '',
            src: el.src || '',
            rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
            attributes: (function() {
              var attrs = {};
              for (var i = 0; i < el.attributes.length; i++) {
                attrs[el.attributes[i].name] = el.attributes[i].value;
              }
              return attrs;
            })()
          });
        })()
      `,
      returnByValue: true,
    });

    if (!result || !result.value) return { ok: false, error: "未找到元素" };
    return { ok: true, ...JSON.parse(result.value) };
  }

  /**
   * 批量拾取：获取页面所有可交互元素
   */
  async pickAllInteractive() {
    if (!this._enabled) throw new Error("引擎未连接");

    const { result } = await this.conn.send("Runtime.evaluate", {
      expression: `
        (function() {
          var sels = 'a, button, input, select, textarea, [role=button], [role=link], [onclick], [tabindex]';
          var els = document.querySelectorAll(sels);
          var items = [];
          for (var i = 0; i < els.length; i++) {
            var el = els[i];
            var r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) continue;
            var style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') continue;
            items.push({
              index: i,
              tag: el.tagName.toLowerCase(),
              id: el.id || '',
              name: el.name || '',
              type: el.type || '',
              classes: Array.from(el.classList),
              text: (el.textContent || '').trim().substring(0, 50),
              value: (el.value || '').substring(0, 30),
              rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }
            });
          }
          return JSON.stringify(items);
        })()
      `,
      returnByValue: true,
    });

    return { ok: true, elements: JSON.parse(result.value || "[]") };
  }

  /**
   * 获取节点详细信息
   */
  async _describeNode(nodeId) {
    // 描述节点
    const { node } = await this.conn.send("DOM.describeNode", { nodeId });

    // 属性
    const { attributes } = await this.conn.send("DOM.getAttributes", { nodeId });
    const attrs = {};
    for (let i = 0; i < attributes.length; i += 2) {
      attrs[attributes[i]] = attributes[i + 1];
    }

    // BoxModel（坐标/尺寸）
    let boxModel = null;
    try {
      const { model } = await this.conn.send("DOM.getBoxModel", { nodeId });
      boxModel = {
        content: model.content,
        padding: model.padding,
        border: model.border,
        margin: model.margin,
        width: model.width,
        height: model.height,
      };
    } catch (_) {}

    // 计算样式
    let styles = {};
    try {
      const { computedStyle } = await this.conn.send("CSS.getComputedStyleForNode", { nodeId });
      for (const s of computedStyle) {
        styles[s.name] = s.value;
      }
    } catch (_) {}

    // 生成选择器
    const selector = generateSelector({
      tag: node.nodeName.toLowerCase(),
      id: attrs.id,
      classes: (attrs.class || "").split(/\s+/).filter(Boolean),
      nth: node.parent ? (node.index || 0) + 1 : 1,
    });

    return {
      nodeId,
      tag: node.nodeName.toLowerCase(),
      id: attrs.id || "",
      name: attrs.name || "",
      type: attrs.type || "",
      classes: (attrs.class || "").split(/\s+/).filter(Boolean),
      attributes: attrs,
      text: (node.nodeValue || "").trim().substring(0, 100),
      boxModel,
      styles,
      selector,
    };
  }

  /**
   * 高亮元素
   */
  async highlightNode(nodeId) {
    if (!this.conn) return;
    try {
      await this.conn.send("Overlay.highlightNode", {
        nodeId,
        highlightConfig: {
          contentColor: { r: 47, g: 129, b: 247, a: 0.3 },
          paddingColor: { r: 47, g: 129, b: 247, a: 0.2 },
          borderColor: { r: 47, g: 129, b: 247, a: 0.8 },
          marginColor: { r: 47, g: 129, b: 247, a: 0.1 },
          eventTargetColor: { r: 255, g: 69, b: 0, a: 0.4 },
          shapeColor: { r: 47, g: 129, b: 247, a: 0.4 },
        },
      });
    } catch (_) {}
  }

  /**
   * 取消高亮
   */
  async hideHighlight() {
    if (!this.conn) return;
    try {
      await this.conn.send("Overlay.hideHighlight");
    } catch (_) {}
  }

  /**
   * 实时悬停拾取模式
   * 返回 start/stop 控制函数
   */
  startHoverPick(callback) {
    if (!this._enabled) throw new Error("引擎未连接");

    let active = true;
    let lastNodeId = 0;

    const onMouseMove = async (params) => {
      if (!active) return;
      try {
        // 用 Runtime.evaluate 精确定位元素（比 getNodeForLocation 更可靠）
        const { result } = await this.conn.send("Runtime.evaluate", {
          expression: `(function(){
            var el = document.elementFromPoint(${Math.round(params.x)}, ${Math.round(params.y)});
            if (!el) return 'null';
            var r = el.getBoundingClientRect();
            return JSON.stringify({tag:el.tagName.toLowerCase(), id:el.id||'', name:el.name||'', selector:el.id?('#'+el.id):(el.tagName.toLowerCase()), rect:{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}, text:(el.textContent||'').trim().substring(0,50)});
          })()`,
          returnByValue: true,
        });
        if (!result || !result.value || result.value === 'null') return;
        const info = JSON.parse(result.value);
        if (!info || !info.tag) return;
        
        // 用 Overlay.highlightQuad 高亮矩形区域（比 highlightNode 更可靠）
        const r = info.rect;
        await this.conn.send("Overlay.highlightQuad", {
          quad: [r.x, r.y, r.x + r.w, r.y, r.x + r.w, r.y + r.h, r.x, r.y + r.h],
          highlightConfig: {
            contentColor: { r: 47, g: 129, b: 247, a: 0.25 },
            paddingColor: { r: 47, g: 129, b: 247, a: 0.15 },
            borderColor: { r: 47, g: 129, b: 247, a: 0.9 },
            marginColor: { r: 47, g: 129, b: 247, a: 0.05 },
            eventTargetColor: { r: 255, g: 69, b: 0, a: 0.3 },
            shapeColor: { r: 47, g: 129, b: 247, a: 0.3 },
          },
        }).catch(()=>{});
        
        // 构建完整元素信息
        const fullInfo = {
          tag: info.tag,
          id: info.id,
          name: info.name,
          selector: info.selector,
          text: info.text,
          rect: info.rect,
          boxModel: { width: info.rect.w, height: info.rect.h, content: [info.rect.x, info.rect.y, info.rect.x + info.rect.w, info.rect.y, info.rect.x + info.rect.w, info.rect.y + info.rect.h, info.rect.x, info.rect.y + info.rect.h] },
          attributes: {},
          styles: {},
        };
        callback(fullInfo);
      } catch (_) {}
    };

    // 注入鼠标移动监听器
    this.conn.send("Runtime.evaluate", {
      expression: `(function(){
        if (!window.__qaxPickActive) {
          window.__qaxPickActive = true;
          window.__qaxPickListener = function(e) {
            window.__qaxPickPos = { x: e.clientX, y: e.clientY };
          };
          document.addEventListener('mousemove', window.__qaxPickListener, true);
        }
      })()`,
      returnByValue: true,
    }).catch(() => {});

    // 轮询获取鼠标位置并高亮
    const poll = setInterval(async () => {
      if (!active) { clearInterval(poll); return; }
      try {
        const { result } = await this.conn.send("Runtime.evaluate", {
          expression: "JSON.stringify(window.__qaxPickPos || {})",
          returnByValue: true,
        });
        if (result && result.value && result.value !== '{}') {
          const pos = JSON.parse(result.value);
          if (pos.x != null) await onMouseMove(pos);
        }
      } catch (_) {}
    }, 120);

    return {
      stop: () => {
        active = false;
        clearInterval(poll);
        this.hideHighlight();
        this.conn.send("Runtime.evaluate", {
          expression: `
            if (window.__qaxPickListener) {
              document.removeEventListener('mousemove', window.__qaxPickListener, true);
              window.__qaxPickActive = false;
            }
          `,
          returnByValue: true,
        }).catch(() => {});
      },
    };
  }

  /**
   * 在页面中执行 JavaScript
   */
  async evaluate(expression) {
    if (!this._enabled) throw new Error("引擎未连接");
    const { result, exceptionDetails } = await this.conn.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) {
      return { ok: false, error: exceptionDetails.text || "执行出错" };
    }
    return { ok: true, value: result.value };
  }

  /**
   * 模拟点击元素
   */
  async clickAt(x, y) {
    if (!this._enabled) throw new Error("引擎未连接");
    await this.conn.send("Input.dispatchMouseEvent", {
      type: "mousePressed", x: Math.round(x), y: Math.round(y),
      button: "left", clickCount: 1,
    });
    await this.conn.send("Input.dispatchMouseEvent", {
      type: "mouseReleased", x: Math.round(x), y: Math.round(y),
      button: "left", clickCount: 1,
    });
    return { ok: true };
  }

  /**
   * 在元素中输入文本
   */
  async typeText(text) {
    if (!this._enabled) throw new Error("引擎未连接");
    for (const char of text) {
      await this.conn.send("Input.dispatchKeyEvent", {
        type: "keyDown", text: char, key: char,
      });
      await this.conn.send("Input.dispatchKeyEvent", {
        type: "keyUp", text: char, key: char,
      });
    }
    return { ok: true };
  }

  /**
   * 断开连接
   */
  disconnect() {
    this._enabled = false;
    if (this.conn) this.conn.close();
    this.conn = null;
    this.tabInfo = null;
  }

  get enabled() {
    return this._enabled;
  }
}

module.exports = {
  CdpConnection,
  QaxBrowser,
  PickEngine,
  generateSelector,
};
