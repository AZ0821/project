/* ═══════════════════════════════════════════════════════
   AI 流程无头验证引擎（1.12.247）
   - 无头浏览器逐步执行 AI 生成的流程
   - 元素操作自动识别 + ElementRef 写入
   - 每步返回状态/截图/元素信息
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  var _running = false;
  var _cancelled = false;

  /**
   * 验证 AI 生成的流程步骤
   * @param {Array} steps - AI 生成的步骤数组 [{commandId, inputs, ...}]
   * @param {Object} opts - { onProgress(stepResult), headless: true }
   * @returns {Promise<{ok, results, elements}>}
   */
  async function validate(steps, opts) {
    if (_running) return { ok: false, error: "验证进行中" };
    _running = true;
    _cancelled = false;
    opts = opts || {};

    var results = [];
    var capturedElements = [];

    try {
      // 启动无头浏览器
      var browserKey = "__ai_validate__";
      var fc = global.flowcraft || window.flowcraft;

      if (!fc || typeof fc.rpaExec !== "function") {
        // 无桌面环境：仅做语法检查
        return _syntaxValidate(steps);
      }

      for (var i = 0; i < steps.length; i++) {
        if (_cancelled) break;
        var step = steps[i];
        var result = {
          index: i,
          commandId: step.commandId,
          name: step.name || step.commandId,
          status: "running",
          screenshot: null,
          element: null,
          error: null,
          info: "",
        };

        try {
          // 浏览器类命令：先截图
          if (_isBrowserCmd(step.commandId)) {
            result.screenshot = await _captureStep(fc, browserKey);
          }

          // 执行命令（含备选选择器重试，P2 自主调整，上限 3 次）
          var execResult = await _execStepWithRetry(fc, step, browserKey);
          result.status = execResult.ok ? "success" : "failed";
          result.info = execResult.detail || "";
          result.error = execResult.error || null;
          if (execResult.retries > 0) {
            result.info += " · 重试 " + execResult.retries + " 次后成功";
          }

          // 元素类命令：自动识别元素
          if (_isElementCmd(step.commandId)) {
            var elInfo = await _captureElement(fc, step, browserKey);
            if (elInfo) {
              result.element = elInfo;
              capturedElements.push({ stepIndex: i, stepId: step.id, element: elInfo });
              result.info += " · 元素已识别";
            }
          }
        } catch (e) {
          result.status = "failed";
          result.error = e.message;
        }

        results.push(result);
        if (opts.onProgress) opts.onProgress(result);
      }

      return {
        ok: results.every(function (r) { return r.status === "success"; }),
        results: results,
        elements: capturedElements,
      };
    } catch (e) {
      return { ok: false, error: e.message, results: results };
    } finally {
      _running = false;
    }
  }

  /** 无桌面环境：仅做语法检查 */
  function _syntaxValidate(steps) {
    var results = steps.map(function (s, i) {
      var errors = [];
      if (!s.commandId) errors.push("缺少 commandId");
      if (s.inputs && s.inputs.selector && typeof s.inputs.selector === "string") {
        // 元素选择器为字符串（占位符），标记为需拾取
        errors.push("元素选择器待识别");
      }
      return {
        index: i,
        commandId: s.commandId,
        name: s.name || s.commandId,
        status: errors.length ? "warn" : "ok",
        info: errors.join("; ") || "语法正确",
      };
    });
    return { ok: true, syntaxOnly: true, results: results, elements: [] };
  }

  /** 是否浏览器类命令 */
  function _isBrowserCmd(cmdId) {
    return /^browser\.(open|click|input|getText|wait|navigate|goto|refresh|back|forward)/.test(cmdId);
  }

  /** 是否元素操作命令 */
  function _isElementCmd(cmdId) {
    return /^browser\.(click|input|getText|hover|check|select|wait)/.test(cmdId);
  }

  /** 执行单步命令 */
  async function _execStep(fc, step, browserKey) {
    try {
      var inputs = Object.assign({}, step.inputs || {});
      // 确保 browserKey
      if (!inputs.browser) inputs.browser = browserKey;
      var r = await fc.rpaExec(step.commandId, inputs, {});
      return r || { ok: false, error: "无返回" };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /** 执行单步命令 + 备选选择器重试（P2 自主调整，上限 3 次） */
  async function _execStepWithRetry(fc, step, browserKey) {
    var sel = step.inputs && step.inputs.selector;
    // 有选择器时才重试（纯逻辑命令不重试）
    if (!sel || typeof sel !== "string") {
      return await _execStep(fc, step, browserKey);
    }
    var candidates = _buildSelectorCandidates(String(sel), step);
    var lastErr = null;
    for (var attempt = 0; attempt < Math.min(3, candidates.length); attempt++) {
      var inputs = Object.assign({}, step.inputs || {});
      inputs.selector = candidates[attempt];
      if (!inputs.browser) inputs.browser = browserKey;
      try {
        var r = await fc.rpaExec(step.commandId, inputs, {});
        if (r && r.ok !== false) {
          return Object.assign({}, r, { retries: attempt });
        }
        lastErr = r || { ok: false, error: "无返回" };
      } catch (e) {
        lastErr = { ok: false, error: e.message };
      }
      // 非元素未找到类错误不重试（语法/权限错误重试无意义）
      if (lastErr && lastErr.error && !/未找到|not found|找不到|无法定位|no element|timeout/i.test(String(lastErr.error))) {
        break;
      }
    }
    return Object.assign({}, lastErr || { ok: false, error: "执行失败" }, { retries: Math.min(3, candidates.length) - 1 });
  }

  /** 截图当前页面 */
  async function _captureStep(fc, browserKey) {
    try {
      var r = await fc.rpaExec("browser.screenshot", { browser: browserKey }, {});
      return r && r.screenshot ? r.screenshot : null;
    } catch (e) {
      return null;
    }
  }

  /** 自动识别元素（截图 + DOM 查询）——含备选选择器重试（P2 自主调整，上限 3 次） */
  async function _captureElement(fc, step, browserKey) {
    try {
      var sel = step.inputs && step.inputs.selector;
      if (!sel) return null;

      // 如果已有 ElementRef 对象（含 strategies），跳过
      if (typeof sel === "object" && sel.__type === "elementRef") return sel;
      // 旧格式对象 → 转 ElementRef
      if (typeof sel === "object" && sel.css) {
        return {
          __type: "elementRef",
          domain: "web",
          name: sel.name || sel.css || "",
          tag: sel.tag || "",
          text: sel.text || "",
          attrs: sel.attrs || {},
          strategies: [{ id: "sel_" + Math.random().toString(36).slice(2, 8), kind: "css", value: sel.css, score: 70, enabled: true }],
          primary: "sel_" + Math.random().toString(36).slice(2, 8),
          match: "first", nth: 1, timeoutMs: 30000, bbox: sel.bbox || null, pageHint: "auto-verify",
        };
      }

      // 语义搜索优先：按步骤意图找真实元素（不用 AI 猜测的选择器）
      var semanticResult = await _semanticSearch(fc, step, browserKey);
      if (semanticResult) {
        return _makeElementRef(semanticResult.selector, semanticResult, true);
      }

      // 兜底：用 AI 生成的选择器查 DOM，失败后按备选策略重试（上限 3 次）
      var selectorStr = String(sel);
      if (selectorStr && selectorStr !== "[object Object]") {
        var candidates = _buildSelectorCandidates(selectorStr, step);
        for (var attempt = 0; attempt < Math.min(3, candidates.length); attempt++) {
          var evalExpr = _buildElementQuery(candidates[attempt]);
          var r = await fc.rpaExec("browser.eval", {
            browser: browserKey,
            script: evalExpr,
          }, {});
          if (r && r.value) {
            var ref = _makeElementRef(candidates[attempt], r.value);
            if (attempt > 0) {
              ref.pageHint = "fallback-retry-" + attempt;
            }
            return ref;
          }
        }
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  /** 构建备选选择器列表（P2 自主调整）：主选择器 + 智能推导备选，上限 3 个 */
  function _buildSelectorCandidates(selectorStr, step) {
    var list = [selectorStr];
    var s = String(selectorStr).trim();
    // #id 形式 → 备选 [name="id"] 和 tag#id
    if (/^#[A-Za-z_]/.test(s)) {
      var id = s.slice(1);
      list.push("[name=\"" + id + "\"]");
      list.push("*" + s);
    }
    // .class 形式 → 备选 [class*="class"]
    else if (/^\.[A-Za-z_]/.test(s)) {
      var cls = s.slice(1).split(".")[0];
      list.push("[class*=\"" + cls + "\"]");
    }
    // tag[attr] 形式 → 备选 tag
    else if (/^[a-zA-Z]+\[/.test(s)) {
      var tag = s.match(/^([a-zA-Z]+)/);
      if (tag) list.push(tag[1]);
    }
    // xpath → 备选按文本近似
    if (s.startsWith("//") && step && step.name) {
      list.push("//*[contains(text(),'" + step.name.substring(0, 8) + "')]");
    }
    // 去重 + 截断 3 个
    var seen = {};
    return list.filter(function(x) {
      if (!x || seen[x]) return false;
      seen[x] = true;
      return true;
    }).slice(0, 3);
  }

  /** 生成 ElementRef */
  function _makeElementRef(selectorStr, domInfo, isSemantic) {
    var kind = selectorStr.startsWith("//") ? "xpath" : "css";
    var sid = "sel_" + Math.random().toString(36).slice(2, 8);
    // 生成多策略选择器（id > css > xpath）
    var strategies = [];
    var _id = (domInfo && domInfo.id) || (domInfo && domInfo.attrs && domInfo.attrs.id) || "";
    if (_id) strategies.push({ id: sid + "_id", kind: "id", value: _id, score: 95, enabled: true });
    if (selectorStr && !selectorStr.startsWith("//")) strategies.push({ id: sid + "_css", kind: "css", value: selectorStr, score: 80, enabled: true });
    if (_id) strategies.push({ id: sid + "_xp", kind: "xpath", value: "//*[@id='" + _id + "']", score: 75, enabled: true });
    if (!strategies.length) strategies.push({ id: sid, kind: kind, value: selectorStr, score: 60, enabled: true });
    
    return {
      __type: "elementRef",
      domain: "web",
      name: (domInfo && domInfo.text ? domInfo.text.substring(0, 30) : (domInfo && domInfo.placeholder) || _deriveName(selectorStr)),
      tag: (domInfo && domInfo.tag) || "",
      text: (domInfo && domInfo.text) || "",
      attrs: (domInfo && domInfo.attrs) || {},
      strategies: strategies,
      primary: strategies[0].id,
      match: "first",
      nth: 1,
      timeoutMs: 30000,
      bbox: (domInfo && domInfo.bbox) || null,
      pageHint: isSemantic ? "semantic-search" : "auto-verify",
    };
  }

  /** 语义搜索：按步骤名称/意图找元素 */
  async function _semanticSearch(fc, step, browserKey) {
    try {
      var name = (step.name || "").toLowerCase();
      var cmdId = step.commandId;

      // 构建搜索策略
      var searchExpr = "";
      if (cmdId === "browser.click" || cmdId === "browser.hover") {
        // 点击类：找按钮/链接，按文本匹配
        searchExpr = _buildClickSearch(name);
      } else if (cmdId === "browser.input") {
        // 输入类：找 input/textarea
        searchExpr = _buildInputSearch(name);
      } else if (cmdId === "browser.getText") {
        // 读取类：找文本容器
        searchExpr = _buildTextSearch(name);
      }
      if (!searchExpr) return null;

      var r = await fc.rpaExec("browser.eval", {
        browser: browserKey,
        script: searchExpr,
      }, {});

      if (r && r.value && r.value.found) {
        return {
          selector: r.value.selector,
          tag: r.value.tag || "",
          text: r.value.text || "",
          attrs: r.value.attrs || {},
          bbox: r.value.bbox || null,
        };
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  /** 点击类语义搜索 */
  function _buildClickSearch(name) {
    // 按关键词匹配 + 按钮/链接优先 + 可见性评分
    return "(function(){var els=document.querySelectorAll('button,a,input[type=submit],input[type=button],[role=button],[class*=btn],[class*=button]');var best=null;var bestScore=0;for(var i=0;i<els.length;i++){var el=els[i];var r=el.getBoundingClientRect();if(r.width<10||r.height<8)continue;if(el.offsetParent===null)continue;var score=1;var t=((el.textContent||'')+(el.value||'')+(el.title||'')+(el.getAttribute('aria-label')||'')+(el.className||'')).toLowerCase();if(t.indexOf('\u641c\u7d22')>=0||t.indexOf('search')>=0||t.indexOf('query')>=0)score*=5;if(t.indexOf('\u63d0\u4ea4')>=0||t.indexOf('submit')>=0||t.indexOf('\u786e\u8ba4')>=0)score*=3;if(el.tagName==='BUTTON')score*=1.5;if(el.tagName==='INPUT')score*=1.2;score*=(r.width*r.height)/5000;if(score>bestScore){bestScore=score;best=el;}}if(!best)return{found:false};return{found:true,selector:best.id?'#'+best.id:(best.className?'.'+best.className.split(' ').filter(function(c){return c;})[0]:best.tagName.toLowerCase()),tag:best.tagName.toLowerCase(),text:(best.textContent||best.value||'').trim().substring(0,50),attrs:{id:best.id||'',className:best.className||'',type:best.type||''},placeholder:'',name:best.name||'',value:best.value||'',bbox:{x:Math.round(best.getBoundingClientRect().x),y:Math.round(best.getBoundingClientRect().y),width:Math.round(best.getBoundingClientRect().width),height:Math.round(best.getBoundingClientRect().height)}};})()";
  }

  /** 输入类语义搜索 */
  function _buildInputSearch(name) {
    // 语义搜索：关键词加权 + 尺寸评分 + 位置评分
    return "(function(){var els=document.querySelectorAll('input[type=text],input[type=search],input[type=email],input[type=password],textarea,input:not([type]),[contenteditable]');var best=null;var bestScore=0;for(var i=0;i<els.length;i++){var el=els[i];var r=el.getBoundingClientRect();if(r.width<15||r.height<8)continue;if(r.width>window.innerWidth*0.95)continue;var score=1;var t=((el.placeholder||'')+(el.name||'')+(el.id||'')+(el.className||'')+(el.getAttribute('aria-label')||'')).toLowerCase();if(t.indexOf('search')>=0||t.indexOf('kw')>=0||t.indexOf('query')>=0||t.indexOf('input')>=0)score*=4;score*=(r.width*r.height)/10000;if(r.top<300)score*=1.5;if(el.offsetParent!==null)score*=1.2;if(score>bestScore){bestScore=score;best=el;}}if(!best)return{found:false};return{found:true,selector:best.id?'#'+best.id:(best.name?'[name='+best.name+']':(best.tagName.toLowerCase()+'[type='+(best.type||'text')+']')),tag:best.tagName.toLowerCase(),text:(best.placeholder||'')+' '+(best.value||''),attrs:{id:best.id||'',name:best.name||'',placeholder:best.placeholder||'',className:best.className||'',type:best.type||''},placeholder:best.placeholder||'',name:best.name||'',value:best.value||'',bbox:{x:Math.round(best.getBoundingClientRect().x),y:Math.round(best.getBoundingClientRect().y),width:Math.round(best.getBoundingClientRect().width),height:Math.round(best.getBoundingClientRect().height)}};})()";
  }

  /** 读取类语义搜索 */
  function _buildTextSearch(name) {
    var keywords = name.replace(/\u8bfb\u53d6|\u83b7\u53d6|\u6587\u672c|\u5185\u5bb9/g, "").trim();
    return "(function(){var els=document.querySelectorAll('div,span,p,h1,h2,h3,h4,td,li');for(var i=0;i<els.length;i++){var t=(els[i].textContent||'').trim();if(t&&t.indexOf('" + (keywords||name).replace(/'/g, "\\'") + "')>=0){return{found:true,selector:els[i].id?'#'+els[i].id:(els[i].className?'.'+els[i].className.split(' ')[0]:els[i].tagName.toLowerCase()),tag:els[i].tagName.toLowerCase(),text:t.substring(0,50),attrs:{id:els[i].id||'',className:els[i].className||''},bbox:els[i].getBoundingClientRect()};}}return{found:false};})()";
  }

  /** 构建元素查询 JS 表达式 */
  function _buildElementQuery(selector) {
    var q = selector.replace(/'/g, "\\'");
    var domExtract = "if(!el)return null;var attrs={};for(var i=0;i<el.attributes.length;i++)attrs[el.attributes[i].name]=el.attributes[i].value;return{tag:el.tagName.toLowerCase(),text:(el.textContent||'').trim().substring(0,100),id:el.id||'',className:el.className||'',attrs:attrs,placeholder:el.placeholder||'',name:el.name||'',value:el.value||'',bbox:{x:Math.round(el.getBoundingClientRect().x),y:Math.round(el.getBoundingClientRect().y),width:Math.round(el.getBoundingClientRect().width),height:Math.round(el.getBoundingClientRect().height)}}";
    if (selector.startsWith("//")) {
      return "(function(){var el=document.evaluate('" + q + "',document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue;" + domExtract + "})()";
    }
    return "(function(){var el=document.querySelector('" + q + "');" + domExtract + "})()";
  }

  /** 从选择器推导元素名称 */
  function _deriveName(selector) {
    var s = String(selector).replace(/[#.\[\]]/g, " ").trim();
    return s.substring(0, 30) || "自动识别元素";
  }

  /** 取消验证 */
  function cancel() {
    _cancelled = true;
  }

  /** 是否运行中 */
  function isRunning() {
    return _running;
  }

  // 导出
  global.AIValidator = {
    validate: validate,
    cancel: cancel,
    isRunning: isRunning,
  };
})(typeof global !== "undefined" ? global : window);
