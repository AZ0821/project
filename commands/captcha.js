/* ═══════════════════════════════════════════════
   captcha.* 命令模块（从 main.js 迁出）
   handler(ins, ctx) → { ok, detail, vars, value, error }
   ═══════════════════════════════════════════════ */
"use strict";

module.exports = {
  "captcha.solve": async function (ins, ctx) {
    const { V, fs, path, app, ExtBridge, browserSessions, lastBrowserKey, extractSel, cdpEval, cdpPageCall, _cmpReportPath } = ctx;
    /** 元素截图（captcha.solve target 用） */
    async function screenshotElement(target) {
      try {
        const _es = typeof target === "string" ? { css: target } : ctx.extractSel(target);
        const sel = (_es.css || _es.id || _es.value || "").split("ant-tooltip")[0].split("ant-popover")[0].replace(/[.\s]+$/, "").trim();
        const bKey = String(V("browser", "") || lastBrowserKey || "browser1");
        const sess = browserSessions.get(String(bKey));
        if (!sess) return { ok: false, error: "无浏览器会话" };

        // 启发式查找验证码图片：优先精确选择器，再按尺寸/位置找
        const findCaptchaImg = '(function(){var sel=' + JSON.stringify(sel) + ';if(sel&&sel!=="img"){var el=document.querySelector(sel);if(el)return el;}var imgs=document.querySelectorAll("img");var best=null,bestScore=0;for(var i=0;i<imgs.length;i++){var im=imgs[i];if(!im.width||!im.height)continue;if(im.width>200||im.height>100)continue;if(im.width<30||im.height<15)continue;var r=im.getBoundingClientRect();if(r.width<30||r.height<15)continue;var score=0;if(im.src&&(/captcha|verify|code|kaptcha|validCode|randomCode/i.test(im.src)))score+=50;if(im.src&&(/random|code/i.test(im.src)))score+=20;if(r.width>60&&r.width<160&&r.height>20&&r.height<60)score+=30;if(im.parentElement&&im.parentElement.querySelector("input[placeholder*=验证码],input[placeholder*=验证]"))score+=40;if(score>bestScore){bestScore=score;best=im;}}return best;})()';
        const canvasExpr = '(function(){var el=' + findCaptchaImg + ';if(!el)return null;try{var c=document.createElement("canvas");c.width=el.naturalWidth||el.width;c.height=el.naturalHeight||el.height;var ctx=c.getContext("2d");ctx.drawImage(el,0,0);return c.toDataURL("image/png")}catch(e){return null}})()';
        let canvasR = null; try { canvasR = await ExtBridge.evalTab(sess.extTabId || sess.tabId, canvasExpr, 3000, sess.extClientId); } catch(_e) {} if (!canvasR || !canvasR.ok || !canvasR.value) { canvasR = await cdpEval(canvasExpr, bKey, 3000); }
        if (canvasR && canvasR.ok && canvasR.value && canvasR.value.startsWith("data:")) {
          const dir = path.join(app.getPath("documents") || app.getPath("userData"), "CYAgent截图");
          try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
          const imgPath = path.join(dir, "captcha-" + Date.now() + ".png");
          const base64 = canvasR.value.split(",")[1];
          fs.writeFileSync(imgPath, Buffer.from(base64, "base64"));
          return { ok: true, path: imgPath };
        }

        const rectExpr = '(function(){var el=' + findCaptchaImg + ';if(!el)return null;var r=el.getBoundingClientRect();return JSON.stringify({x:r.left+window.scrollX,y:r.top+window.scrollY,w:r.width,h:r.height})})()';
        let rectR = null; try { rectR = await ExtBridge.evalTab(sess.extTabId || sess.tabId, rectExpr, 3000, sess.extClientId); } catch(_e) {} if (!rectR || !rectR.ok || !rectR.value) { rectR = await cdpEval(rectExpr, bKey, 3000); }
        if (!rectR || !rectR.ok || !rectR.value) return { ok: false, error: "找不到元素" };
        const rect = JSON.parse(rectR.value);
        const dir = path.join(app.getPath("documents") || app.getPath("userData"), "CYAgent截图");
        try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
        const imgPath = path.join(dir, "captcha-" + Date.now() + ".png");
        const shotR = await ctx.cdpPageCall("Page.captureScreenshot", {
          format: "png",
          clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 1 }
        }, bKey, 5000);
        if (shotR && shotR.ok && shotR.result && shotR.result.data) {
          fs.writeFileSync(imgPath, Buffer.from(shotR.result.data, "base64"));
          return { ok: true, path: imgPath };
        }
        return { ok: false, error: "截图失败" };
      } catch (e) {
        return { ok: false, error: String(e && e.message || e) };
      }
    }


    const CaptchaEngine = require("../captcha-engine.js");
    const imagePath = String(V("image", "") || "");
    const hasTarget = ins.target || ins.element;
    // 未指定 image/target 时，自动在页面查找验证码
    if (!imagePath && !hasTarget) {
      try { require("fs").appendFileSync("D:\\1234\\diag.txt", "CAPTCHA-AUTO: start\\r\\n"); } catch(_e) {}
      const bKeyAuto = String(V("browser", "") || lastBrowserKey || "browser1");
      const sessAuto = browserSessions.get(String(bKeyAuto));
      if (sessAuto) {
        try {
          const findExpr = '(function(){var imgs=document.querySelectorAll("img");for(var i=0;i<imgs.length;i++){var im=imgs[i];if(!im.width||!im.height)continue;if(im.width>200||im.height>100)continue;if(im.width<30||im.height<15)continue;var r=im.getBoundingClientRect();if(r.width<30||r.height<15)continue;var score=0;if(im.src&&/captcha|verify|code|kaptcha|validCode|randomCode|random|checkcode/i.test(im.src))score+=50;if(im.src&&im.src.includes("?"))score+=15;if(im.src&&/logo|tip|banner|icon/i.test(im.src))score-=30;if(r.width>60&&r.width<160&&r.height>20&&r.height<60)score+=30;if(im.parentElement&&im.parentElement.querySelector("input[placeholder*=验证码],input[placeholder*=验证]"))score+=40;if(score>=30){try{var c=document.createElement("canvas");c.width=im.naturalWidth||im.width;c.height=im.naturalHeight||im.height;c.getContext("2d").drawImage(im,0,0);return c.toDataURL("image/png")}catch(e){}}}return null})()';
          let findR = null;
          try { findR = await ExtBridge.evalTab(sessAuto.extTabId || sessAuto.tabId, findExpr, 5000, sessAuto.extClientId); } catch(_e) {}
          if (!findR || !findR.ok || !findR.value || findR.value === "null") {
            findR = await cdpEval(findExpr, bKeyAuto, 5000);
          }
          try { require("fs").appendFileSync("D:\\1234\\diag.txt", "CAPTCHA-AUTO: findR=" + JSON.stringify({ok: findR && findR.ok, valLen: findR && findR.value ? String(findR.value).length : 0, prefix: findR && findR.value ? String(findR.value).substring(0, 30) : "null"}).substring(0, 200) + "\\r\\n"); } catch(_e) {}
          if (findR && findR.ok && findR.value && String(findR.value).startsWith("data:image")) {
            const dir = path.join(app.getPath("documents") || app.getPath("userData"), "CYAgent截图");
            try { fs.mkdirSync(dir, { recursive: true }); } catch(_) {}
            const imgPath = path.join(dir, "captcha-auto-" + Date.now() + ".png");
            const b64 = String(findR.value).split(",")[1];
            fs.writeFileSync(imgPath, Buffer.from(b64, "base64"));
            try { require("fs").appendFileSync("D:\\1234\\diag.txt", "CAPTCHA-AUTO: written=" + imgPath + " exists=" + require("fs").existsSync(imgPath) + " size=" + require("fs").statSync(imgPath).size + "\\r\\n"); } catch(_e) { require("fs").appendFileSync("D:\\1234\\diag.txt", "CAPTCHA-AUTO: writeErr=" + _e.message + "\\r\\n"); }
            // 直接用 CaptchaEngine 识别
            const CaptchaEngine2 = require("../captcha-engine.js");
            const solveR = await CaptchaEngine2.solve({ imagePath: imgPath });
            try { require("fs").appendFileSync("D:\\1234\\diag.txt", "CAPTCHA-AUTO: solveR=" + JSON.stringify(solveR).substring(0, 200) + " imgPath=" + imgPath + "\\r\\n"); } catch(_e) {}
            if (solveR && solveR.ok && solveR.result) {
              const _vn = String(V("var", "captcha") || "captcha");
              return { ok: true, detail: solveR.result + " · 置信度 " + Math.round((solveR.confidence||0)*100) + "%", vars: { [_vn]: solveR.result, [_vn + "_confidence"]: solveR.confidence != null ? solveR.confidence : 0, [_vn + "_confidencePercent"]: Math.round((solveR.confidence || 0) * 100), [_vn + "_engine"]: solveR.engine || "unknown" }, value: solveR.result };
            }
            return { ok: false, error: "自动识别失败: " + (solveR && solveR.error || "未知") };
          }
        } catch(_e) {}
      }
      return { ok: false, error: "请指定验证码图片路径（image 参数）或验证码元素（target 参数）" };
    }

    let imgPath = imagePath;
    if (!imgPath && ins.target) {
      const shotResult = await screenshotElement(ins.target);
      if (!shotResult.ok) return { ok: false, error: shotResult.error || "元素截图失败" };
      imgPath = shotResult.path;
    }
    if (!imgPath) return { ok: false, error: "请指定验证码图片路径（image 参数）或验证码元素（target 参数）" };

    const engine = String(V("engine", "auto") || "auto");
    const prompt = String(V("prompt", "") || "");
    const profile = String(V("profile", "") || "");
    const varName = String(ins.var != null && ins.var !== "" ? ins.var : "captcha");
    const r = await CaptchaEngine.solve({ engine, imagePath: imgPath, prompt, profile });

    // 立即填写验证码（防止页面刷新验证码）
    const fillTarget = ins.fillTarget || ins.captchaInput || null;
    if (r.ok && fillTarget) {
      try {
        const _fes = ctx.extractSel(fillTarget);
        const _fsel = (_fes.css || _fes.id || _fes.value || "").split("ant-tooltip")[0].split("ant-popover")[0].replace(/[.\s]+$/, "").trim();
        const _fc = '(function(){var el=document.querySelector(' + JSON.stringify(_fsel) + ');if(!el)return 0;el.focus();var ns=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value").set;if(ns){ns.call(el,' + JSON.stringify(String(r.result || '')) + ')}else{el.value=' + JSON.stringify(String(r.result || '')) + '};el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));return 1})()';
        const _sess = browserSessions.get(String(V("browser", "") || lastBrowserKey || "browser1"));
        if (_sess) await ExtBridge.evalTab(_sess.extTabId || _sess.tabId, _fc, 3000, _sess.extClientId);
      } catch (_fe) {}
    }
    if (!r.ok) return { ok: false, error: r.error };
    return {
      ok: true,
      detail: r.engine + " · 置信度 " + (r.confidence * 100).toFixed(0) + "% · " + r.result,
      vars: {
        [varName]: r.result,
        [varName + "_confidence"]: r.confidence != null ? r.confidence : 0,
        [varName + "_confidencePercent"]: Math.round((r.confidence || 0) * 100),
        [varName + "_engine"]: r.engine || "unknown"
      },
      value: r.result,
    };
  },

  "captcha.image": async function (ins, ctx) {
    return module.exports["captcha.solve"](ins, ctx);
  },
};
