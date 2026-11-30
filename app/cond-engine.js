/* ═══════════════════════════════════════════════════════
   I1 · 条件求值引擎（if / else-if / else）
   - 表达式语法（兼容旧流程 condition 字符串）
     ${var} / $var / 变量名 → 取值
     > >= < <= == !=  比较
     ~  包含   !~ 不包含
     &&  ||  !  逻辑
     括号 ( )
   - 不用 eval/new Function，手写解析器（安全）
   ═══════════════════════════════════════════════════════ */
(function (global) {
  "use strict";

  /** 词法 */
  function tokenize(src) {
    const s = String(src || "");
    const toks = [];
    let i = 0;
    const isDigit = (c) => c >= "0" && c <= "9";
    const isAlpha = (c) => /[A-Za-z_\u4e00-\u9fa5]/.test(c);
    while (i < s.length) {
      const c = s[i];
      if (c === " " || c === "\t" || c === "\n") {
        i++;
        continue;
      }
      // 字符串
      if (c === '"' || c === "'") {
        const q = c;
        let j = i + 1;
        let out = "";
        while (j < s.length && s[j] !== q) {
          if (s[j] === "\\" && j + 1 < s.length) {
            out += s[j + 1];
            j += 2;
            continue;
          }
          out += s[j];
          j++;
        }
        toks.push({ t: "str", v: out });
        i = j + 1;
        continue;
      }
      // ${var} 或 $var
      if (c === "$") {
        if (s[i + 1] === "{") {
          let j = i + 2;
          let name = "";
          while (j < s.length && s[j] !== "}") {
            name += s[j];
            j++;
          }
          toks.push({ t: "var", v: name.trim() });
          i = j + 1;
          continue;
        }
        let j = i + 1;
        let name = "";
        while (j < s.length && /[A-Za-z0-9_.]/.test(s[j])) {
          name += s[j];
          j++;
        }
        toks.push({ t: "var", v: name });
        i = j;
        continue;
      }
      // 数字
      if (isDigit(c) || (c === "." && isDigit(s[i + 1]))) {
        let j = i;
        let num = "";
        while (j < s.length && (isDigit(s[j]) || s[j] === ".")) {
          num += s[j];
          j++;
        }
        toks.push({ t: "num", v: Number(num) });
        i = j;
        continue;
      }
      // 运算符
      const two = s.slice(i, i + 2);
      if (two === ">=" || two === "<=" || two === "==" || two === "!=" || two === "!~" || two === "&&" || two === "||") {
        toks.push({ t: "op", v: two });
        i += 2;
        continue;
      }
      if ("><!~|&()+-*/%,".includes(c)) {
        toks.push({ t: "op", v: c });
        i++;
        continue;
      }
      // 标识符 / 关键字 true false null
      if (isAlpha(c) || c === "_") {
        let j = i;
        let w = "";
        while (j < s.length && /[A-Za-z0-9_.\u4e00-\u9fa5]/.test(s[j])) {
          w += s[j];
          j++;
        }
        if (w === "true") toks.push({ t: "bool", v: true });
        else if (w === "false") toks.push({ t: "bool", v: false });
        else if (w === "null") toks.push({ t: "null", v: null });
        else toks.push({ t: "var", v: w });
        i = j;
        continue;
      }
      // 未知字符：必须报错（静默跳过会把「这不是条件 @#$」悄悄当变量名→false，掩盖输入错误）
      throw new Error(`条件含无法识别的字符「${c}」`);
    }
    return toks;
  }

  /**
   * 递归下降解析 + 求值
   * grammar: or = and (|| and)*
   *          and = not (&& not)*
   *          not = ! not | cmp
   *          cmp = add ( (~|!~|==|!=|>|>=|<|<=) add )*
   *          add = mul (+|- mul)*
   *          mul = unary (*|/|% unary)*
   *          unary = - unary | primary
   *          primary = num | str | bool | null | var | ( or )
   */
  function evaluate(expr, vars) {
    const get = (name) => {
      if (!name) return undefined;
      // 1) Map.get
      if (vars && typeof vars.get === 'function' && vars.has(name)) return vars.get(name);
      // 2) plain object
      if (vars && Object.prototype.hasOwnProperty.call(vars, name)) return vars[name];
      // 3) dot path: item.title
      if (name.includes(".") && vars) {
        const parts = name.split(".");
        let cur = typeof vars.get === 'function' ? vars.get(parts[0]) : vars[parts[0]];
        for (let k = 1; k < parts.length; k++) {
          if (cur == null) return undefined;
          cur = cur[parts[k]];
        }
        return cur;
      }
      // 4) fallback
      return vars ? (typeof vars.get === 'function' ? vars.get(name) : vars[name]) : undefined;
    };

    let toks = [];
    try {
      toks = tokenize(expr);
    } catch (e) {
      return { ok: false, result: false, error: e && e.message };
    }
    let pos = 0;
    const peek = () => toks[pos];
    const next = () => toks[pos++];
    const expect = (v) => {
      const t = next();
      if (!t || t.v !== v) throw new Error(`期望 ${v}`);
      return t;
    };

    function parseOr() {
      let left = parseAnd();
      while (peek() && peek().t === "op" && peek().v === "||") {
        next();
        const right = parseAnd();
        const l = truthy(left);
        left = l || truthy(right);
      }
      return left;
    }
    function parseAnd() {
      let left = parseNot();
      while (peek() && peek().t === "op" && peek().v === "&&") {
        next();
        const right = parseNot();
        const l = truthy(left);
        left = l && truthy(right);
      }
      return left;
    }
    function parseNot() {
      if (peek() && peek().t === "op" && peek().v === "!") {
        next();
        return !truthy(parseNot());
      }
      return parseCmp();
    }
    function parseCmp() {
      let left = parseAdd();
      while (peek() && peek().t === "op" && ["~", "!~", "==", "!=", ">", ">=", "<", "<="].includes(peek().v)) {
        const op = next().v;
        const right = parseAdd();
        left = compare(left, op, right);
      }
      return left;
    }
    function parseAdd() {
      let left = parseMul();
      while (peek() && peek().t === "op" && (peek().v === "+" || peek().v === "-")) {
        const op = next().v;
        const right = parseMul();
        if (op === "+") {
          // 数值相加或字符串拼接
          const ln = toNum(left);
          const rn = toNum(right);
          if (ln != null && rn != null && typeof left !== "string" && typeof right !== "string") {
            left = ln + rn;
          } else {
            left = str(left) + str(right);
          }
        } else {
          const ln = toNum(left);
          const rn = toNum(right);
          left = ln != null && rn != null ? ln - rn : NaN;
        }
      }
      return left;
    }
    function parseMul() {
      let left = parseUnary();
      while (peek() && peek().t === "op" && (peek().v === "*" || peek().v === "/" || peek().v === "%")) {
        const op = next().v;
        const right = parseUnary();
        const ln = toNum(left);
        const rn = toNum(right);
        left = op === "*" ? ln * rn : op === "/" ? ln / rn : ln % rn;
      }
      return left;
    }
    function parseUnary() {
      if (peek() && peek().t === "op" && peek().v === "-") {
        next();
        const v = toNum(parseUnary());
        return v == null ? NaN : -v;
      }
      return parsePrimary();
    }
    function parsePrimary() {
      const t = next();
      if (!t) throw new Error("表达式不完整");
      if (t.t === "num" || t.t === "str" || t.t === "bool" || t.t === "null") return t.v;
      if (t.t === "var") {
        // 函数式：contains(a, b) / startsWith(a,b) / endsWith(a,b) / isEmpty(a)
        if (peek() && peek().t === "op" && peek().v === "(") {
          next();
          const args = [];
          if (!(peek() && peek().t === "op" && peek().v === ")")) {
            args.push(parseOr());
            while (peek() && peek().t === "op" && peek().v === ",") {
              next();
              args.push(parseOr());
            }
          }
          expect(")");
          return callFn(t.v, args);
        }
        return get(t.v);
      }
      if (t.t === "op" && t.v === "(") {
        const v = parseOr();
        expect(")");
        return v;
      }
      throw new Error("无法解析: " + (t.v != null ? t.v : t.t));
    }
    function callFn(name, args) {
      const a0 = args[0];
      const a1 = args[1];
      switch (String(name).toLowerCase()) {
        case "contains":
          return str(a0).includes(str(a1));
        case "startswith":
          return str(a0).startsWith(str(a1));
        case "endswith":
          return str(a0).endsWith(str(a1));
        case "isempty":
          return a0 == null || str(a0) === "" || (Array.isArray(a0) && a0.length === 0);
        case "length":
          return Array.isArray(a0) ? a0.length : str(a0).length;
        case "number":
          return toNum(a0);
        case "text":
          return str(a0);
        default:
          throw new Error("未知函数: " + name);
      }
    }

    function truthy(v) {
      if (v == null) return false;
      if (typeof v === "boolean") return v;
      if (typeof v === "number") return v !== 0 && !Number.isNaN(v);
      if (typeof v === "string") return v !== "" && v !== "false" && v !== "0";
      if (Array.isArray(v)) return v.length > 0;
      return true;
    }
    function toNum(v) {
      if (typeof v === "number") return Number.isNaN(v) ? null : v;
      if (typeof v === "boolean") return v ? 1 : 0;
      if (v == null) return null;
      const n = Number(String(v).trim());
      return Number.isNaN(n) ? null : n;
    }
    function str(v) {
      return v == null ? "" : String(v);
    }
    function compare(left, op, right) {
      try { globalThis.__condDbg = (globalThis.__condDbg || '') + 'cmp:' + String(left) + '(' + typeof left + ')>=' + String(right) + '(' + typeof right + ')'; } catch(_e) {}
      try { require('fs').appendFileSync('D:\\1234\\diag.txt', 'compare: left=' + String(left) + '(' + typeof left + ') op=' + op + ' right=' + String(right) + '(' + typeof right + ')\r\n'); } catch(_e) {}
      if (op === "~") return str(left).includes(str(right));
      if (op === "!~") return !str(left).includes(str(right));
      if (op === "==") {
        const ln = toNum(left);
        const rn = toNum(right);
        if (ln != null && rn != null) return ln === rn;
        return str(left) === str(right);
      }
      if (op === "!=") {
        const ln = toNum(left);
        const rn = toNum(right);
        if (ln != null && rn != null) return ln !== rn;
        return str(left) !== str(right);
      }
      const ln = toNum(left);
      const rn = toNum(right);
      if (ln == null || rn == null) {
        // 回退字符串比较
        const a = str(left);
        const b = str(right);
        if (op === ">") return a > b;
        if (op === ">=") return a >= b;
        if (op === "<") return a < b;
        if (op === "<=") return a <= b;
        return false;
      }
      if (op === ">") return ln > rn;
      if (op === ">=") return ln >= rn;
      if (op === "<") return ln < rn;
      if (op === "<=") return ln <= rn;
      return false;
    }

    try {
      const v = parseOr();
      return { ok: true, result: truthy(v), value: v, __vars: (function(){ try { var o = {}; if (vars && typeof vars.forEach === "function") { vars.forEach(function(val, key) { if (String(key).indexOf("captcha") >= 0 || String(key).indexOf("conf") >= 0) o[key] = String(val) + "(" + typeof val + ")"; }); } else if (vars) { for (var k in vars) { if (String(k).indexOf("captcha") >= 0 || String(k).indexOf("conf") >= 0) o[k] = String(vars[k]) + "(" + typeof vars[k] + ")"; } } return o; } catch(_e) { return {}; } })() };
    } catch (e) {
      return { ok: false, result: false, error: e && e.message };
    }
  }

  /**
   * 多分支求值：返回命中的分支索引
   * branches: [{ id, condition, steps }]
   * 返回 { index, detail, error }  index=-1 表示全不中（走 else）
   */
  function evalBranches(branches, vars) {
    const parts = [];
    for (let i = 0; i < (branches || []).length; i++) {
      const b = branches[i];
      const cond = String(b.condition || "").trim();
      if (!cond) {
        parts.push(`#${i + 1}(空)=false`);
        continue;
      }
      const r = evaluate(cond, vars);
      const label = `#${i + 1}(${cond.slice(0, 24)})`;
      if (!r.ok) {
        parts.push(`${label}=err:${r.error||""}`);
        continue;
      }
      parts.push(`${label}=${r.result}` + (r.__vars && Object.keys(r.__vars).length ? " [vars:" + JSON.stringify(r.__vars) + "]" : ""));
      if (r.result) {
        return { index: i, detail: parts.join(" → "), label };
      }
    }
    return { index: -1, detail: parts.join(" → ") || "(无分支)", label: "ELSE" };
  }

  global.CondEngine = {
    evaluate,
    evalBranches,
    truthy: (v) => evaluate(v ? "true" : "false", {}).result || (v != null && v !== "" && v !== false),
  };
})(window);
