/* ═══ sys.* 命令模块（系统域）═══ */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawn, exec, execSync } = require("child_process");
const SysEngine = require("../sys-engine.js").SysEngine || require("../sys-engine.js");
const DialogEngine = require("../dialog-engine.js").DialogEngine || require("../dialog-engine.js");

module.exports = {
  "sys.delay": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const sec = Number(V("seconds", 1)) || 0;
      await sleep(Math.max(0, sec * 1000));
      return { ok: true, detail: `等待 ${sec}s` };
  },

  "sys.shell": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const cmd = String(V("command", ""));
      if (!cmd) return { ok: false, error: "命令为空" };
      const timeout = (Number(V("timeout", 30)) || 30) * 1000;
      const { stdout, stderr } = await execAsync(cmd, { timeout });
      return {
        ok: true,
        detail: (stdout || stderr || "执行完成").toString().slice(0, 200),
      };
  },

  "sys.notify": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const title = String(V("title", "CYAgent"));
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写通知内容" };
      const rn = await DialogEngine.notify({ title, message });
      return rn.ok
        ? { ok: true, detail: rn.detail || `${title}: ${message}` }
        : { ok: false, error: rn.error };
  },

  "sys.progress": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const message = resolveMessage(ins.message, vars);
      const r = await DialogEngine.progress({
        message,
        title: V("title", "执行中"),
        value: Number(V("value", 0)) || 0,
        total: Number(V("total", 0)) || 0,
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      return r.ok
        ? { ok: true, detail: r.detail || "进度窗已显示" }
        : { ok: false, error: r.error };
  },

  "sys.closeDialog": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const r = await DialogEngine.closeDialogs({});
      return r.ok
        ? { ok: true, detail: r.detail || `已关闭 ${r.closed} 个对话框` }
        : { ok: false, error: r.error };
  },

  "sys.pickFile": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "filePath") || "filePath");
      const r = await DialogEngine.pickFile({
        title: V("title", "选择文件"),
        mode: V("mode", "open") === "save" ? "save" : "open",
        filter: V("filter", ""),
        defaultPath: V("defaultPath", ""),
        fileName: V("fileName", ""),
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      if (r.timedOut || r.cancelled) {
        return {
          ok: true,
          detail: r.timedOut ? "文件选择超时，按取消处理" : "用户取消文件选择",
          vars: { [varName]: "" },
          timedOut: !!r.timedOut,
          cancelled: true,
        };
      }
      return {
        ok: true,
        detail: `已选择：${r.value}`,
        vars: { [varName]: r.value },
      };
  },

  "sys.pickDir": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "dirPath") || "dirPath");
      const r = await DialogEngine.pickDir({
        title: V("title", "选择目录"),
        defaultPath: V("defaultPath", ""),
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      if (r.timedOut || r.cancelled) {
        return {
          ok: true,
          detail: r.timedOut ? "目录选择超时，按取消处理" : "用户取消目录选择",
          vars: { [varName]: "" },
          timedOut: !!r.timedOut,
          cancelled: true,
        };
      }
      return {
        ok: true,
        detail: `已选择目录：${r.value}`,
        vars: { [varName]: r.value },
      };
  },

  "sys.pickFileMulti": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const varName = String(V("var", "filePaths") || "filePaths");
      const countVar = String(V("countVar", "fileCount") || "fileCount");
      const r = await DialogEngine.pickFileMulti({
        title: V("title", "选择文件（可多选）"),
        filter: V("filter", ""),
        defaultPath: V("defaultPath", ""),
        timeout: Math.max(0, Number(V("timeout", 120)) || 0) * 1000,
      });
      if (r.timedOut || r.cancelled) {
        return {
          ok: true,
          detail: r.timedOut ? "文件选择超时，按取消处理" : "用户取消文件选择",
          vars: { [varName]: [], [countVar]: 0 },
          timedOut: !!r.timedOut,
          cancelled: true,
        };
      }
      const files = Array.isArray(r.values) ? r.values : [];
      return {
        ok: true,
        detail: "已选择 " + files.length + " 个文件",
        vars: { [varName]: files, [countVar]: files.length },
      };
    },

  "sys.readFile": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const p = String(V("path", "") || "");
      const varName = String(V("var", "fileContent") || "fileContent");
      const enc = String(V("encoding", "utf8") || "utf8");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      if (!p) return { ok: false, error: "文件路径不能为空" };
      const doRead = (async () => {
        const buf = await fs.promises.readFile(p);
        if (enc === "gbk") {
          try { return new TextDecoder("gbk").decode(buf); } catch (e) { return buf.toString("utf8"); }
        }
        if (enc === "utf16le") return buf.toString("utf16le").replace(/^\uFEFF/, "");
        return buf.toString("utf8");
      })();
      let content;
      try {
        content = timeoutMs > 0
          ? await Promise.race([
            doRead,
            new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error("TIMEOUT"), { __to: true })), timeoutMs)),
          ])
          : await doRead;
      } catch (e) {
        if (e && e.__to) {
          return {
            ok: true,
            detail: "文件读取超时，按取消处理",
            vars: { [varName]: "" },
            timedOut: true,
            cancelled: true,
          };
        }
        return { ok: false, error: "读取失败：" + ((e && e.message) || e) };
      }
      return {
        ok: true,
        detail: `读取 ${p}（${content.length} 字符）`,
        vars: { [varName]: content },
      };
  },

  "sys.writeFile": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const p = String(V("path", "") || "");
      const content = resolveMessage(ins.content, vars);
      const mode = String(V("mode", "overwrite") || "overwrite");
      const enc = String(V("encoding", "utf8") || "utf8");
      const autoMkdir = V("autoMkdir", true) !== false && V("autoMkdir", "true") !== "false";
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      if (!p) return { ok: false, error: "文件路径不能为空" };
      const doWrite = (async () => {
        if (autoMkdir) await fs.promises.mkdir(path.dirname(p), { recursive: true }).catch(() => {});
        const buf = enc === "utf16le" ? Buffer.from("\uFEFF" + content, "utf16le") : Buffer.from(content, "utf8");
        if (mode === "append") await fs.promises.appendFile(p, buf);
        else await fs.promises.writeFile(p, buf);
      })();
      try {
        if (timeoutMs > 0) {
          await Promise.race([
            doWrite,
            new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error("TIMEOUT"), { __to: true })), timeoutMs)),
          ]);
        } else await doWrite;
      } catch (e) {
        if (e && e.__to) {
          return { ok: true, detail: "文件写入超时，按取消处理", timedOut: true, cancelled: true };
        }
        return { ok: false, error: "写入失败：" + ((e && e.message) || e) };
      }
      return {
        ok: true,
        detail: `${mode === "append" ? "追加" : "写入"} ${p}（${content.length} 字符）`,
        path: p,
      };
    },

  "sys.clipboard": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const op = String(V("op", "get") || "get");
      const varName = String(V("var", "clipboard") || "clipboard");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      const t0 = Date.now();
      const toCancel = (detail) => ({ ok: true, detail, vars: { [varName]: "" }, timedOut: true, cancelled: true });
      if (op === "set") {
        const content = resolveMessage(ins.content, vars);
        const r = await SysEngine.clipboardCopy(content);
        if (timeoutMs > 0 && Date.now() - t0 > timeoutMs) return toCancel("剪贴板写入超时，按取消处理");
        return r.ok ? { ok: true, detail: `已写入剪贴板（${String(content).length} 字符）` } : { ok: false, error: r.error };
      }
      if (op === "clear") {
        const r = await SysEngine.clipboardCopy("");
        if (timeoutMs > 0 && Date.now() - t0 > timeoutMs) return toCancel("剪贴板清空超时，按取消处理");
        return r.ok ? { ok: true, detail: "剪贴板已清空" } : { ok: false, error: r.error };
      }
      const r = await SysEngine.clipboardPaste();
      if (timeoutMs > 0 && Date.now() - t0 > timeoutMs) return toCancel("剪贴板读取超时，按取消处理");
      return r.ok
        ? { ok: true, detail: `剪贴板 → ${varName}（${String(r.text || "").length} 字符）`, vars: { [varName]: r.text } }
        : { ok: false, error: r.error };
    },

  "sys.winFind": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const title = String(V("title", "") || "");
      const mode = String(V("mode", "appear") || "appear");
      const sec = Math.max(0, Number(V("timeout", 60)) || 0);
      const varName = String(V("var", "winPid") || "winPid");
      if (!title) return { ok: false, error: "窗口标题不能为空" };
      const waitBefore = Math.max(0, Number(V("waitBefore", 0)) || 0);
      const waitAfter = Math.max(0, Number(V("waitAfter", 0)) || 0);
      if (waitBefore) await sleep(waitBefore);
      const once = mode === "once" || sec === 0;
      const t0 = Date.now();
      let last = null;
      for (;;) {
        last = await SysEngine.windowFind(title);
        const found = last && last.ok && last.count > 0;
        if (mode === "disappear") {
          if (!found) {
            if (waitAfter) await sleep(waitAfter);
            return {
              ok: true,
              detail: `窗口已消失「${title}」`,
              vars: { [varName]: 0, [varName + "_title"]: "" },
            };
          }
        } else if (found) {
          if (waitAfter) await sleep(waitAfter);
          return {
            ok: true,
            detail: `已找到窗口「${last.items[0].title}」(PID=${last.pid}${last.count > 1 ? `，共 ${last.count} 个` : ""})`,
            vars: { [varName]: last.pid, [varName + "_title"]: last.items[0].title, [varName + "_count"]: last.count },
          };
        }
        if (once) {
          // 单查未命中
          return {
            ok: true,
            detail: mode === "disappear" ? `窗口仍在「${title}」` : `未找到窗口「${title}」`,
            vars: { [varName]: 0, [varName + "_title"]: "" },
            cancelled: mode !== "disappear",
          };
        }
        if (Date.now() - t0 >= sec * 1000) {
          return {
            ok: true,
            detail: `窗口等待超时，按取消处理（${title}）`,
            vars: { [varName]: 0, [varName + "_title"]: "" },
            timedOut: true,
            cancelled: true,
          };
        }
        await sleep(500);
      }
  },

  "sys.procStart": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const p = String(V("path", "") || "");
      const varName = String(V("var", "procPid") || "procPid");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      if (!p) return { ok: false, error: "程序路径不能为空" };
      const t0 = Date.now();
      const r = await SysEngine.processStart(p, V("args", ""), {
        workDir: V("workDir", ""),
        waitExit: V("waitExit", false) === true || V("waitExit", false) === "true",
        timeoutMs: timeoutMs || 60000,
      });
      if (!r.ok) {
        // PS 超时（err 含 timeout）→ 取消语义
        if (timeoutMs > 0 && /timed ?out|TIMEOUT/i.test(r.error || "")) {
          return { ok: true, detail: "进程启动等待超时，按取消处理", vars: { [varName]: 0 }, timedOut: true, cancelled: true };
        }
        return { ok: false, error: r.error };
      }
      return {
        ok: true,
        detail: r.detail + (r.exited && r.exitCode != null ? ` · 已退出（码 ${r.exitCode}）` : ""),
        vars: { [varName]: r.pid, [varName + "_exitCode"]: r.exitCode },
        elapsed: Date.now() - t0,
      };
  },

  "sys.procStop": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const target = String(V("target", "") || "");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      if (!target) return { ok: false, error: "目标进程不能为空" };
      const r = await SysEngine.processStop(target, {
        force: V("force", true),
        timeoutMs: timeoutMs || 60000,
      });
      if (!r.ok) {
        if (timeoutMs > 0 && /timed ?out|TIMEOUT/i.test(r.error || "")) {
          return { ok: true, detail: "停止进程超时，按取消处理", timedOut: true, cancelled: true };
        }
        return { ok: false, error: r.error };
      }
      return { ok: true, detail: r.detail };
  },

  "sys.procWait": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const target = String(V("target", "") || "");
      const state = String(V("state", "exited") || "exited");
      const sec = Math.max(0, Number(V("timeout", 60)) || 0);
      const varName = String(V("var", "procPid") || "procPid");
      if (!target) return { ok: false, error: "目标进程不能为空" };
      const once = sec === 0;
      const t0 = Date.now();
      for (;;) {
        const r = await SysEngine.processFind(target);
        if (!r.ok) return { ok: false, error: r.error };
        const alive = !!r.exists;
        if (state === "exited" ? !alive : alive) {
          return {
            ok: true,
            detail: state === "exited" ? `进程已退出：${target}` : `进程已出现：${r.name || target}（PID=${r.pid}）`,
            vars: { [varName]: r.pid },
          };
        }
        if (once) {
          return {
            ok: true,
            detail: state === "exited" ? `进程仍在运行：${target}` : `进程未出现：${target}`,
            vars: { [varName]: r.pid },
            cancelled: true,
          };
        }
        if (Date.now() - t0 >= sec * 1000) {
          return {
            ok: true,
            detail: `等待进程${state === "exited" ? "退出" : "出现"}超时，按取消处理（${target}）`,
            vars: { [varName]: r.pid },
            timedOut: true,
            cancelled: true,
          };
        }
        await sleep(500);
      }
    },

  "sys.mouseKey": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const op = String(V("op", "click") || "click");
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      const t0 = Date.now();
      let r;
      if (op === "move") {
        r = await DeskEngine.mouseMove(Number(V("x", 0)) || 0, Number(V("y", 0)) || 0, V("smooth", false));
      } else if (op === "click") {
        r = await DeskEngine.mouseClick(
          Number(V("x", 0)) || 0, Number(V("y", 0)) || 0,
          V("button", "left"), Math.max(1, Number(V("times", 1)) || 1), Math.max(0, Number(V("interval", 80)) || 80)
        );
      } else if (op === "drag") {
        r = await DeskEngine.mouseDrag(
          Number(V("x1", 0)) || 0, Number(V("y1", 0)) || 0,
          Number(V("x2", 100)) || 0, Number(V("y2", 100)) || 0,
          V("button", "left") === "middle" ? "left" : V("button", "left")
        );
      } else if (op === "scroll") {
        r = await DeskEngine.mouseScroll(Number(V("x", 0)) || 0, Number(V("y", 0)) || 0, Number(V("amount", 3)) || 0);
      } else if (op === "type") {
        const content = resolveMessage(ins.content, vars);
        if (!String(content)) return { ok: false, error: "文本内容不能为空" };
        r = await DeskEngine.type(content, Number(V("interval", 80)) || 0);
      } else if (op === "hotkey") {
        const keys = String(V("keys", "") || "");
        if (!keys) return { ok: false, error: "热键不能为空" };
        r = await DeskEngine.hotkey(keys);
      } else {
        return { ok: false, error: "未知操作：" + op };
      }
      if (timeoutMs > 0 && Date.now() - t0 > timeoutMs) return { ok: true, detail: "键鼠操作超时，按取消处理", timedOut: true, cancelled: true };
      return r && r.ok ? { ok: true, detail: r.detail || `键鼠 ${op} 完成` } : { ok: false, error: (r && r.error) || "执行失败" };
  },

  "sys.msg": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写要提示的内容" };
      const varName = String(V("var", "msgButton") || "msgButton");
      const btns = String(V("buttons", "确定") || "确定")
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const r = await DialogEngine.msg({
        message,
        title: V("title", "CYAgent"),
        icon: V("icon", "info"),
        buttons: btns.length ? btns : ["确定"],
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      return {
        ok: true,
        detail: r.timedOut ? `消息框超时自动关闭（${message.slice(0, 30)}）` : `点击「${r.button}」`,
        vars: { [varName]: r.button },
        timedOut: !!r.timedOut,
      };
  },

  "sys.confirm": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写要确认的内容" };
      const varName = String(V("var", "confirmed") || "confirmed");
      const r = await DialogEngine.confirmBox({
        message,
        title: V("title", "请确认"),
        okText: V("okText", "确定"),
        cancelText: V("cancelText", "取消"),
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      const yes = !!r.button && !r.cancelled && !r.timedOut;
      return {
        ok: true,
        detail: r.timedOut ? "确认框超时，按取消处理" : yes ? `确认（${V("okText", "确定")}）` : "取消",
        vars: { [varName]: yes },
        timedOut: !!r.timedOut,
        cancelled: r.cancelled || r.timedOut,
      };
  },

  "sys.input": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写输入提示" };
      const varName = String(V("var", "userInput") || "userInput");
      const required = V("required", false) === true || V("required", false) === "true";
      const pattern = String(V("pattern", "") || "");
      const patternHint = String(V("patternHint", "") || "");
      let re = null;
      if (pattern) {
        try { re = new RegExp(pattern); } catch (e) { return { ok: false, error: "正则表达式无效：" + pattern }; }
      }
      // 必填/正则未通过则原窗重试（上限 3 次）
      for (let attempt = 0; attempt < 3; attempt++) {
        const r = await DialogEngine.input({
          message: attempt > 0 && patternHint ? message + "\n⚠ " + patternHint : message,
          title: V("title", "请输入"),
          defaultText: V("default", ""),
          placeholder: V("placeholder", ""),
          timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
        });
        if (r.timedOut || r.cancelled) {
          return {
            ok: !required,
            error: required ? "输入框超时/取消，必填项未获得输入" : undefined,
            detail: r.timedOut ? "输入框超时，按取消处理" : "用户取消输入",
            vars: { [varName]: "" },
            timedOut: !!r.timedOut,
            cancelled: true,
          };
        }
        const val = String(r.value ?? "");
        if (required && !val.trim()) {
          if (attempt < 2) continue; // 重试
          return { ok: false, error: "必填输入为空（已重试 3 次）" };
        }
        if (re && val && !re.test(val)) {
          if (attempt < 2) continue; // 格式不符重试
          return { ok: false, error: `输入不符合格式要求${patternHint ? "：" + patternHint : "（" + pattern + "）"}（已重试 3 次）` };
        }
        return {
          ok: true,
          detail: `输入：${val.slice(0, 40)}`,
          vars: { [varName]: val },
        };
      }
      return { ok: false, error: "必填输入为空（已重试 3 次）" };
  },

  "sys.password": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写口令提示" };
      const varName = String(V("var", "secret") || "secret");
      const required = V("required", true) !== false && V("required", "true") !== "false";
      const confirmSecond = V("confirmSecond", false) === true || V("confirmSecond", false) === "true";
      const timeoutMs = Math.max(0, Number(V("timeout", 60)) || 0) * 1000;
      const pattern = String(V("pattern", "") || "");
      const patternHint = String(V("patternHint", "") || "");
      let re = null;
      if (pattern) {
        try { re = new RegExp(pattern); } catch (e) { return { ok: false, error: "正则表达式无效：" + pattern }; }
      }
      for (let attempt = 0; attempt < 3; attempt++) {
        const r = await DialogEngine.password({
          message: attempt > 0 && patternHint ? message + "\n⚠ " + patternHint : message,
          title: V("title", "请输入口令"),
          timeout: timeoutMs,
          pressEnter: V("pressEnter", false) === true || V("pressEnter", "false") === "true",
        });
        if (r.timedOut || r.cancelled) {
          return {
            ok: !required,
            error: required ? "口令框超时/取消，必填项未获得输入" : undefined,
            detail: r.timedOut ? "口令框超时，按取消处理" : "用户取消口令输入",
            vars: { [varName]: "" },
            timedOut: !!r.timedOut,
            cancelled: true,
          };
        }
        const val = String(r.value ?? "");
        if (required && !val.trim()) {
          if (attempt < 2) continue;
          return { ok: false, error: "必填口令为空（已重试 3 次）" };
        }
        if (re && val && !re.test(val)) {
          if (attempt < 2) continue;
          return { ok: false, error: `口令不符合格式要求${patternHint ? "：" + patternHint : "（" + pattern + "）"}（已重试 3 次）` };
        }
        if (confirmSecond && val) {
          const r2 = await DialogEngine.password({
            message: "请再次输入口令确认",
            title: V("title", "确认口令"),
            timeout: timeoutMs,
          });
          if (r2.timedOut || r2.cancelled) {
            return {
              ok: !required,
              error: required ? "口令确认超时/取消" : undefined,
              detail: "用户取消口令确认",
              vars: { [varName]: "" },
              timedOut: !!r2.timedOut,
              cancelled: true,
            };
          }
          if (String(r2.value ?? "") !== val) {
            if (attempt < 2) continue; // 两次不一致 → 重输
            return { ok: false, error: "两次口令不一致（已重试 3 次）" };
          }
        }
        return {
          ok: true,
          detail: confirmSecond ? "口令已输入并确认（内容不记录）" : "口令已输入（内容不记录）",
          vars: { [varName]: val },
          redact: true,
        };
      }
      return { ok: false, error: "口令输入失败（已重试 3 次）" };
  },

  "sys.choose": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const message = resolveMessage(ins.message, vars);
      if (!String(message || "").trim()) return { ok: false, error: "message 为空：请填写选择提示" };
      const varName = String(V("var", "choice") || "choice");
      const opts = String(V("options", "是,否") || "是,否")
        .split(/[,，\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const r = await DialogEngine.choose({
        message,
        title: V("title", "请选择"),
        options: opts.length ? opts : ["是", "否"],
        defaultText: V("default", ""),
        allowOther: V("allowOther", false) === true || V("allowOther", false) === "true",
        timeout: Math.max(0, Number(V("timeout", 60)) || 0) * 1000,
      });
      if (r.timedOut || r.cancelled) {
        return {
          ok: true,
          detail: r.timedOut ? "选项框超时，按取消处理" : "用户取消选择",
          vars: { [varName]: "" },
          timedOut: !!r.timedOut,
          cancelled: true,
        };
      }
      return {
        ok: true,
        detail: `选择：${String(r.value ?? "").slice(0, 40)}`,
        vars: { [varName]: String(r.value ?? "") },
      };
    },

};
