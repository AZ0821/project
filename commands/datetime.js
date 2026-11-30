/* ═══ datetime.* 命令模块（工具域）═══ */
"use strict";

const _handler = async function (ins, ctx) {
  const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
  
      const fmtDefault = "YYYY-MM-DD HH:mm:ss";
      const WEEK_CN = ["日", "一", "二", "三", "四", "五", "六"];
      // 单位归一（中文枚举为主，存量英文值双兼容）
      const UNIT_MAP = {
        秒: "seconds", 分: "minutes", 分钟: "minutes", 时: "hours", 小时: "hours",
        天: "days", 日: "days", 周: "weeks", 星期: "weeks", 月: "months", 年: "years",
        seconds: "seconds", minutes: "minutes", hours: "hours", days: "days",
        weeks: "weeks", months: "months", years: "years",
      };
      // 取值归一（中文枚举为主，存量英文值双兼容）
      const PART_MAP = {
        年: "year", 月: "month", 日: "day", 天: "day", 时: "hour", 小时: "hour",
        分: "minute", 分钟: "minute", 秒: "second", 毫秒: "millisecond",
        星期: "weekday", 季度: "quarter", 周数: "week", 时间戳: "timestamp",
        年内第几天: "dayOfYear", 月内第几天: "dayOfMonth",
        是否周末: "isWeekend", 是否月末: "isMonthEnd", 是否闰年: "isLeapYear",
        year: "year", month: "month", day: "day", hour: "hour", minute: "minute",
        second: "second", millisecond: "millisecond", weekday: "weekday",
        quarter: "quarter", week: "week", timestamp: "timestamp",
        dayOfYear: "dayOfYear", dayOfMonth: "dayOfMonth",
        isWeekend: "isWeekend", isMonthEnd: "isMonthEnd", isLeapYear: "isLeapYear",
      };
      // 格式化令牌：YYYY MM DD HH mm ss SSS ddd dddd A Q W；中文/其余字面量透传
      const fmtDt = (d, fmt) => {
        const f = fmt || fmtDefault;
        const pad = (n, w = 2) => String(n).padStart(w, "0");
        const hr = d.getHours();
        const map = {
          YYYY: String(d.getFullYear()),
          MM: pad(d.getMonth() + 1),
          DD: pad(d.getDate()),
          HH: pad(hr),
          mm: pad(d.getMinutes()),
          ss: pad(d.getSeconds()),
          SSS: pad(d.getMilliseconds(), 3),
          dddd: "星期" + WEEK_CN[d.getDay()],
          ddd: "周" + WEEK_CN[d.getDay()],
          A: hr < 12 ? "上午" : "下午",
          Q: String(Math.floor(d.getMonth() / 3) + 1),
          W: String(Math.ceil((((d - new Date(d.getFullYear(), 0, 1)) / 86400000) + new Date(d.getFullYear(), 0, 1).getDay() + 1) / 7)),
        };
        // 长令牌先替换（dddd/ddd/SSS 在 mm/ss 之前）
        return f
          .replace(/dddd|ddd|SSS|YYYY|MM|DD|HH|mm|ss|A|Q|W/g, (t) => map[t] != null ? map[t] : t);
      };
      // 解析容错：中文/斜杠/紧凑/ISO/epoch 秒·毫秒
      const parseDt = (str) => {
        const raw = String(str == null ? "" : str).trim();
        if (!raw) return null;
        // 纯数字：10 位=秒、13 位=毫秒
        if (/^\d{10}$/.test(raw)) return new Date(Number(raw) * 1000);
        if (/^\d{13}$/.test(raw)) return new Date(Number(raw));
        let s = raw
          .replace(/[年月]/g, "-").replace(/[日号]/g, "")
          .replace(/\//g, "-").replace(/\s+/g, " ")
          .trim();
        s = s.replace(/-(\d)(?=-|\s|$)/g, "-0$1"); // 月/日补零（2026-1-8 → 2026-01-08）
        s = s.replace(/\b(\d):(\d{2})/, "0$1:$2"); // 小时补零（9:05 → 09:05）
        if (/^\d{8}$/.test(s)) s = s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6, 8);
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += "T00:00:00";
        else if (/^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}(:\d{2})?$/.test(s)) s = s.replace(" ", "T");
        const d = new Date(s);
        return isNaN(d) ? null : d;
      };
      // 日历加减：月/年末日夹紧（1/31 +1月 = 2/28）
      const addCal = (d, amount, unit) => {
        const n = Number(amount) || 0;
        if (unit === "months" || unit === "years") {
          const day = d.getDate();
          const r = new Date(d.getTime());
          r.setDate(1);
          if (unit === "months") r.setMonth(r.getMonth() + n);
          else r.setFullYear(r.getFullYear() + n);
          const last = new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate();
          r.setDate(Math.min(day, last));
          return r;
        }
        const mult = { seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000, weeks: 604800000 }[unit] || 86400000;
        return new Date(d.getTime() + n * mult);
      };
      // 月/年日历差；其余毫秒差
      const diffUnit = (a, b, unit) => {
        if (unit === "months") {
          let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
          if (b.getDate() < a.getDate()) m -= Math.sign(m) || 0; // 不足整月回退
          return m;
        }
        if (unit === "years") {
          let y = b.getFullYear() - a.getFullYear();
          const beforeAnniv = b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate());
          if (beforeAnniv) y -= Math.sign(y) || 0;
          return y;
        }
        const div = { seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000, weeks: 604800000 }[unit] || 86400000;
        return Math.round((b.getTime() - a.getTime()) / div);
      };
      // 时区偏移（毫秒）：该时刻在 tz 的墙钟 − UTC
      const tzOffsetMs = (date, tz) => {
        const dtf = new Intl.DateTimeFormat("en-US", {
          timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
          hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
        });
        const parts = {};
        for (const p of dtf.formatToParts(date)) parts[p.type] = p.value;
        const asUTC = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
          Number(parts.hour) % 24, Number(parts.minute), Number(parts.second));
        return asUTC - date.getTime();
      };
      // 在指定时区格式化
      const fmtInTz = (date, tz, fmt) => {
        const dtf = new Intl.DateTimeFormat("en-US", {
          timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
          hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
          weekday: "short",
        });
        const parts = {};
        for (const p of dtf.formatToParts(date)) parts[p.type] = p.value;
        const y = Number(parts.year), mo = Number(parts.month), d = Number(parts.day);
        const h = Number(parts.hour) % 24, mi = Number(parts.minute), s = Number(parts.second);
        const wdName = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[parts.weekday] ?? 0;
        const pad = (n, w = 2) => String(n).padStart(w, "0");
        const map = {
          YYYY: String(y),
          MM: pad(mo),
          DD: pad(d),
          HH: pad(h),
          mm: pad(mi),
          ss: pad(s),
          SSS: pad(date.getMilliseconds(), 3),
          dddd: "星期" + WEEK_CN[wdName],
          ddd: "周" + WEEK_CN[wdName],
          A: h < 12 ? "上午" : "下午",
          Q: String(Math.floor((mo - 1) / 3) + 1),
          W: String(Math.ceil((((Date.UTC(y, mo - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + new Date(Date.UTC(y, 0, 1)).getUTCDay() + 1) / 7)),
        };
        return (fmt || fmtDefault).replace(/dddd|ddd|SSS|YYYY|MM|DD|HH|mm|ss|A|Q|W/g, (t) => map[t] != null ? map[t] : t);
      };
      const dayKey = (d) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();

      const varName = String(V("var", "dt") || "dt");
      const cmd = commandId.slice("datetime.".length);

      if (cmd === "now") {
        return { ok: true, detail: fmtDt(new Date(), V("format", fmtDefault)), vars: { [varName]: fmtDt(new Date(), V("format", fmtDefault)) } };
      }

      if (cmd === "duration") {
        // 时长不是日期——必须在共享日期解析之前短路（否则「2小时39分」被拒为日期解析失败）
        const opD = String(V("op", "秒转时长") || "秒转时长");
        const srcD = String(V("source", "") || "").trim();
        if (!srcD) return { ok: false, error: "source 为空：请填写时长/秒数" };
        if (opD === "秒转时长") {
          const total = Math.round(Number(srcD));
          if (isNaN(total)) return { ok: false, error: "秒数不是数字: " + srcD };
          const sign = total < 0 ? "-" : "";
          let t = Math.abs(total);
          const d2 = Math.floor(t / 86400); t %= 86400;
          const h2 = Math.floor(t / 3600); t %= 3600;
          const m2 = Math.floor(t / 60);
          const s2 = t % 60;
          const segs = [];
          if (d2) segs.push(d2 + "天");
          if (h2) segs.push(h2 + "小时");
          if (m2) segs.push(m2 + "分");
          if (s2 || !segs.length) segs.push(s2 + "秒");
          const out = sign + segs.join("");
          return { ok: true, detail: out, vars: { [varName]: out } };
        }
        // 时长转秒：2小时39分 / 2h30m / 1天2小时30分
        const pat = /(\d+)\s*(天|日|d|小时|时|h|分钟|分|m|秒|s)/gi;
        let mm2, total2 = 0, seen = false;
        while ((mm2 = pat.exec(srcD))) {
          seen = true;
          const n = Number(mm2[1]);
          const u = mm2[2].toLowerCase();
          if (u === "天" || u === "日" || u === "d") total2 += n * 86400;
          else if (u === "小时" || u === "时" || u === "h") total2 += n * 3600;
          else if (u === "分钟" || u === "分" || u === "m") total2 += n * 60;
          else total2 += n;
        }
        if (!seen) {
          const n2 = Number(srcD);
          if (isNaN(n2)) return { ok: false, error: "无法解析时长: " + srcD };
          total2 = n2;
        }
        return { ok: true, detail: `${total2} 秒`, vars: { [varName]: total2 } };
      }

      if (cmd === "timestamp") {
        const op = String(V("op", "时间戳转日期") || "时间戳转日期");
        const unitTs = String(V("unit", "毫秒") || "毫秒") === "秒" ? 1000 : 1;
        const src = String(V("source", "") || "").trim();
        if (op === "日期转时间戳") {
          const d = src ? parseDt(src) : new Date();
          if (!d || isNaN(d)) return { ok: false, error: "日期解析失败: " + src };
          const ts = unitTs === 1000 ? Math.floor(d.getTime() / 1000) : d.getTime();
          return { ok: true, detail: `${varName}=${ts}`, vars: { [varName]: ts } };
        }
        if (!src) return { ok: false, error: "请填写时间戳" };
        const n = Number(src);
        if (isNaN(n)) return { ok: false, error: "时间戳不是数字: " + src };
        const d = new Date(n * unitTs);
        if (isNaN(d)) return { ok: false, error: "时间戳无效: " + src };
        return { ok: true, detail: fmtDt(d, V("format", fmtDefault)), vars: { [varName]: fmtDt(d, V("format", fmtDefault)) } };
      }

      // 其余命令都要解析源日期
      const srcRaw = String(V("source", "") || "").trim();
      const base = srcRaw ? parseDt(srcRaw) : new Date();
      if (!base || isNaN(base)) return { ok: false, error: "日期解析失败: " + srcRaw };

      if (cmd === "format") {
        return { ok: true, detail: fmtDt(base, V("format", fmtDefault)), vars: { [varName]: fmtDt(base, V("format", fmtDefault)) } };
      }

      if (cmd === "add") {
        const dir = String(V("op", "加") || "加");
        const unit = UNIT_MAP[String(V("unit", "天") || "天").toLowerCase()] || "days";
        const amount = Number(V("amount", 1)) || 0;
        const n = dir === "减" || dir === "sub" ? -amount : amount;
        const d = addCal(base, n, unit);
        return { ok: true, detail: fmtDt(d, V("format", fmtDefault)), vars: { [varName]: fmtDt(d, V("format", fmtDefault)) } };
      }

      if (cmd === "diff") {
        const tRaw = String(V("target", "") || "").trim();
        if (!tRaw) return { ok: false, error: "请填写对比日期" };
        const target = parseDt(tRaw);
        if (!target || isNaN(target)) return { ok: false, error: "对比日期解析失败: " + tRaw };
        const unit = UNIT_MAP[String(V("unit", "天") || "天").toLowerCase()] || "days";
        let diff = diffUnit(base, target, unit);
        const signedRaw = String(V("signed", "带符号") || "带符号");
        if (signedRaw === "绝对值" || signedRaw === "abs" || signedRaw === "absolute") diff = Math.abs(diff);
        return { ok: true, detail: `相差 ${diff} ${unit}`, vars: { [varName]: diff } };
      }

      if (cmd === "parts") {
        const part = PART_MAP[String(V("part", "年") || "年")] || "year";
        const weekDays = ["日", "一", "二", "三", "四", "五", "六"];
        const monthEnd = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
        const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
        const out = {
          year: base.getFullYear(),
          month: base.getMonth() + 1,
          day: base.getDate(),
          hour: base.getHours(),
          minute: base.getMinutes(),
          second: base.getSeconds(),
          millisecond: base.getMilliseconds(),
          weekday: "星期" + weekDays[base.getDay()],
          quarter: Math.floor(base.getMonth() / 3) + 1,
          week: Math.ceil((((base - new Date(base.getFullYear(), 0, 1)) / 86400000) + new Date(base.getFullYear(), 0, 1).getDay() + 1) / 7),
          timestamp: base.getTime(),
          dayOfYear: Math.ceil((base - new Date(base.getFullYear(), 0, 1)) / 86400000) + 1,
          dayOfMonth: base.getDate(),
          isWeekend: base.getDay() === 0 || base.getDay() === 6,
          isMonthEnd: base.getDate() === monthEnd,
          isLeapYear: leap(base.getFullYear()),
        }[part];
        if (out === undefined) return { ok: false, error: "未知取值: " + part };
        return { ok: true, detail: `${part}=${out}`, vars: { [varName]: out } };
      }

      if (cmd === "compare") {
        const op = String(V("op", "早于") || "早于");
        const tRaw = String(V("target", "") || "").trim();
        if (!tRaw) return { ok: false, error: "请填写对比日期" };
        const t = parseDt(tRaw);
        if (!t || isNaN(t)) return { ok: false, error: "对比日期解析失败: " + tRaw };
        const ta = base.getTime(), tb = t.getTime();
        const opLower = String(op).toLowerCase();
        let r;
        if (op === "等于" || opLower === "equal" || opLower === "eq") r = ta === tb;
        else if (op === "不等于" || opLower === "notequal" || opLower === "neq") r = ta !== tb;
        else if (op === "早于" || opLower === "before" || opLower === "lt") r = ta < tb;
        else if (op === "晚于" || opLower === "after" || opLower === "gt") r = ta > tb;
        else if (op === "不早于" || opLower === "notbefore" || opLower === "gte") r = ta >= tb;
        else if (op === "不晚于" || opLower === "notafter" || opLower === "lte") r = ta <= tb;
        else if (op === "介于" || opLower === "between") {
          const t2Raw = String(V("target2", "") || "").trim();
          if (!t2Raw) return { ok: false, error: "介于需要对比日期2" };
          const t2 = parseDt(t2Raw);
          if (!t2 || isNaN(t2)) return { ok: false, error: "对比日期2解析失败: " + t2Raw };
          const lo = Math.min(tb, t2.getTime()), hi = Math.max(tb, t2.getTime());
          r = ta >= lo && ta <= hi;
        } else return { ok: false, error: "未知比较: " + op };
        return { ok: true, detail: `${op} → ${r}`, vars: { [varName]: r } };
      }

      if (cmd === "workday") {
        const op = String(V("op", "加工作日") || "加工作日");
        const wk = String(V("weekend", "周六日") || "周六日") === "周五六" ? [5, 6] : [0, 6];
        const holidays = new Set(
          String(V("holidays", "") || "").split(/[,，;；\s]+/).map((x) => x.trim()).filter(Boolean).map((x) => {
            const d = parseDt(x);
            return d && !isNaN(d) ? dayKey(d) : 0;
          }).filter(Boolean)
        );
        const isWk = (d) => wk.includes(d.getDay()) || holidays.has(dayKey(d));
        if (op === "是否工作日") {
          const r = !isWk(base);
          return { ok: true, detail: r ? "是工作日" : "非工作日", vars: { [varName]: r } };
        }
        if (op === "工作日数") {
          const tRaw = String(V("target", "") || "").trim();
          if (!tRaw) return { ok: false, error: "请填写对比日期" };
          const t = parseDt(tRaw);
          if (!t || isNaN(t)) return { ok: false, error: "对比日期解析失败: " + tRaw };
          let cnt = 0;
          const step = t.getTime() >= base.getTime() ? 1 : -1;
          const cur = new Date(base.getFullYear(), base.getMonth(), base.getDate());
          const end = new Date(t.getFullYear(), t.getMonth(), t.getDate());
          while (dayKey(cur) !== dayKey(end)) {
            cur.setDate(cur.getDate() + step);
            if (dayKey(cur) === dayKey(end)) break;
            if (!isWk(cur)) cnt += step;
          }
          return { ok: true, detail: `工作日数 ${cnt}`, vars: { [varName]: cnt } };
        }
        // 加/减工作日
        const amount = Math.max(0, Number(V("amount", 1)) || 0);
        const dir = op === "减工作日" ? -1 : 1;
        const cur = new Date(base.getFullYear(), base.getMonth(), base.getDate());
        let left = amount;
        while (left > 0) {
          cur.setDate(cur.getDate() + dir);
          if (!isWk(cur)) left--;
        }
        // 保留源时刻
        cur.setHours(base.getHours(), base.getMinutes(), base.getSeconds(), base.getMilliseconds());
        return { ok: true, detail: fmtDt(cur, V("format", fmtDefault)), vars: { [varName]: fmtDt(cur, V("format", fmtDefault)) } };
      }

      if (cmd === "timezone") {
        const fromTz = String(V("fromTz", "Asia/Shanghai") || "Asia/Shanghai").trim();
        const toTz = String(V("toTz", "UTC") || "UTC").trim();
        // 以源时区墙钟构造瞬时：取源日期的墙钟分量 → 按 fromTz 换算成 UTC 瞬时 → 再按 toTz 显示
        let y, mo, d, h, mi, s, ms;
        if (srcRaw) {
          if (/^\d{10}$/.test(srcRaw) || /^\d{13}$/.test(srcRaw)) {
            const inst = new Date(/^\d{10}$/.test(srcRaw) ? Number(srcRaw) * 1000 : Number(srcRaw));
            y = inst.getFullYear(); mo = inst.getMonth() + 1; d = inst.getDate();
            h = inst.getHours(); mi = inst.getMinutes(); s = inst.getSeconds(); ms = inst.getMilliseconds();
          } else {
            y = base.getFullYear(); mo = base.getMonth() + 1; d = base.getDate();
            h = base.getHours(); mi = base.getMinutes(); s = base.getSeconds(); ms = base.getMilliseconds();
          }
        } else {
          const now = new Date();
          y = now.getFullYear(); mo = now.getMonth() + 1; d = now.getDate();
          h = now.getHours(); mi = now.getMinutes(); s = now.getSeconds(); ms = now.getMilliseconds();
        }
        // 墙钟+时区 → 瞬时（迭代两次消 DST 歧义）
        const wallToInstant = (tz) => {
          let guess = Date.UTC(y, mo - 1, d, h, mi, s, ms);
          for (let i = 0; i < 2; i++) {
            const off = tzOffsetMs(new Date(guess), tz);
            guess = Date.UTC(y, mo - 1, d, h, mi, s, ms) - off;
          }
          return new Date(guess);
        };
        let instant;
        try {
          instant = wallToInstant(fromTz);
          // 验证 toTz 有效
          new Intl.DateTimeFormat("en-US", { timeZone: toTz });
        } catch (e) {
          return { ok: false, error: "时区无效: " + (String(e && e.message).includes(toTz) ? toTz : fromTz) };
        }
        const out = fmtInTz(instant, toTz, V("format", fmtDefault));
        return { ok: true, detail: `${fromTz} → ${toTz}: ${out}`, vars: { [varName]: out } };
      }

      if (cmd === "range") {
        const unit = UNIT_MAP[String(V("unit", "天") || "天").toLowerCase()] || "days";
        const step = Math.max(1, Number(V("step", 1)) || 1);
        const fmt = V("format", "YYYY-MM-DD") || "YYYY-MM-DD";
        const startRaw = String(V("start", "") || "").trim();
        const endRaw = String(V("end", "") || "").trim();
        const count = Math.max(0, Number(V("count", 0)) || 0);
        const cur = startRaw ? parseDt(startRaw) : new Date();
        if (!cur || isNaN(cur)) return { ok: false, error: "开始日期解析失败: " + startRaw };
        if (!endRaw && !count) return { ok: false, error: "请填写结束日期或数量（二选一）" };
        let end = null;
        if (endRaw) {
          end = parseDt(endRaw);
          if (!end || isNaN(end)) return { ok: false, error: "结束日期解析失败: " + endRaw };
        }
        const out = [];
        const MAX = 500; // 防呆上限
        const p = new Date(cur.getTime());
        while (out.length < MAX) {
          if (end && p.getTime() > end.getTime()) break;
          if (!end && out.length >= count) break;
          out.push(fmtDt(p, fmt));
          const next = addCal(p, step, unit);
          if (next.getTime() === p.getTime()) break; // 防死循环
          p.setTime(next.getTime());
        }
        return {
          ok: true,
          detail: `${out.length} 个日期`,
          vars: { [varName]: out, [varName + "_count"]: out.length },
        };
      }

      if (cmd === "lunar") {
        // 农历表 1900–2100（标准压缩表：闰月大小月位）
        const lunarInfo = [
          0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
          0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
          0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
          0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
          0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
          0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
          0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
          0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6,
          0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
          0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x05ac0, 0x0ab60, 0x096d5, 0x092e0,
          0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
          0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
          0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
          0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
          0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
          0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0,
          0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
          0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
          0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
          0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
          0x0d520,
        ];
        const lunarLeapMonth = (y) => (y < 1900 || y > 2100) ? 0 : (lunarInfo[y - 1900] & 0xf);
        const lunarLeapDays = (y) => (lunarLeapMonth(y) ? ((lunarInfo[y - 1900] & 0x10000) ? 30 : 29) : 0);
        const lunarMonthDays = (y, m) => ((y < 1900 || y > 2100) ? 29 : ((lunarInfo[y - 1900] & (0x10000 >> m)) ? 30 : 29));
        const lunarYearDays = (y) => {
          let sum = 348;
          for (let i = 0x8000; i > 0x8; i >>= 1) sum += (lunarInfo[y - 1900] & i) ? 1 : 0;
          return sum + lunarLeapDays(y);
        };
        // 公历 → 农历（基准 1900-01-31 = 1900 正月初一）
        const solarToLunar = (date) => {
          let offset = Math.floor((date.getTime() - new Date(1900, 0, 31).getTime()) / 86400000);
          if (offset < 0) return null;
          let i, temp = 0;
          for (i = 1900; i < 2101 && offset > 0; i++) {
            temp = lunarYearDays(i);
            offset -= temp;
          }
          if (offset < 0) { offset += temp; i--; }
          const year = i;
          const leap = lunarLeapMonth(year);
          let isLeap = false;
          for (i = 1; i < 13 && offset > 0; i++) {
            if (leap > 0 && i === leap + 1 && !isLeap) { --i; isLeap = true; temp = lunarLeapDays(year); }
            else temp = lunarMonthDays(year, i);
            if (isLeap && i === leap + 1) isLeap = false;
            offset -= temp;
          }
          if (offset === 0 && leap > 0 && i === leap + 1) {
            if (isLeap) isLeap = false; else { isLeap = true; --i; }
          }
          if (offset < 0) { offset += temp; --i; }
          return { year, month: i, day: offset + 1, isLeap };
        };
        // 农历 → 公历
        const lunarToSolar = (ly, lm, ld, isLeap) => {
          if (ly < 1900 || ly > 2100) return null;
          const leap = lunarLeapMonth(ly);
          if (isLeap && leap !== lm) return null;
          let offset = 0;
          for (let i = 1900; i < ly; i++) offset += lunarYearDays(i);
          for (let i = 1; i < lm; i++) {
            offset += lunarMonthDays(ly, i);
            if (i === leap) offset += lunarLeapDays(ly);
          }
          if (isLeap) offset += lunarMonthDays(ly, lm);
          offset += ld - 1;
          return new Date(1900, 0, 31 + offset);
        };
        const GAN = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
        const ZHI = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
        const ZODIAC = ["鼠", "牛", "虎", "兔", "龙", "蛇", "马", "羊", "猴", "鸡", "狗", "猪"];
        const lunarText = (l) => {
          const names = ["正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"];
          const days = ["初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
            "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
            "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"];
          return (l.isLeap ? "闰" : "") + names[l.month - 1] + "月" + (days[l.day - 1] || l.day);
        };
        const ganZhi = (ly) => {
          const g = ((ly - 4) % 10 + 10) % 10, z = ((ly - 4) % 12 + 12) % 12;
          return GAN[g] + ZHI[z];
        };

        const opL = String(V("op", "公历转农历") || "公历转农历");
        if (opL === "公历转农历") {
          const l = solarToLunar(base);
          if (!l) return { ok: false, error: "超出农历表范围（1900–2100）" };
          const txt = lunarText(l);
          return {
            ok: true,
            detail: `${fmtDt(base, "YYYY-MM-DD")} → ${txt}`,
            vars: {
              [varName]: txt,
              [varName + "_year"]: l.year,
              [varName + "_month"]: l.month,
              [varName + "_day"]: l.day,
              [varName + "_leap"]: l.isLeap,
              [varName + "_ganzhi"]: ganZhi(l.year),
              [varName + "_zodiac"]: ZODIAC[((l.year - 4) % 12 + 12) % 12],
            },
          };
        }
        // 农历转公历
        const ly = Math.max(1900, Math.min(2100, Number(V("year", 0)) || 0));
        if (!ly) return { ok: false, error: "请填写农历年（1900–2100）" };
        const lm = Math.max(1, Math.min(12, Number(V("month", 1)) || 1));
        const ld = Math.max(1, Math.min(30, Number(V("day", 1)) || 1));
        const isLp = V("leap", false) === true || V("leap", false) === "true";
        const sd = lunarToSolar(ly, lm, ld, isLp);
        if (!sd) return { ok: false, error: isLp ? "该年无此闰月或日期无效" : "农历日期无效（该月天数不足）" };
        return {
          ok: true,
          detail: `${ly}年${isLp ? "闰" : ""}${lm}月${ld}日 → ${fmtDt(sd, V("format", "YYYY-MM-DD"))}`,
          vars: {
            [varName]: fmtDt(sd, V("format", "YYYY-MM-DD")),
            [varName + "_ts"]: sd.getTime(),
            [varName + "_year"]: sd.getFullYear(),
            [varName + "_month"]: sd.getMonth() + 1,
            [varName + "_day"]: sd.getDate(),
          },
        };
      }

      if (cmd === "waitUntil") {
        const tRaw = String(V("target", "") || "").trim();
        if (!tRaw) return { ok: false, error: "target 为空：请填写目标时刻" };
        const targetD = parseDt(tRaw);
        if (!targetD || isNaN(targetD)) return { ok: false, error: "目标时刻解析失败: " + tRaw };
        const maxSec = Math.max(1, Number(V("timeout", 60)) || 60);
        let waitMs = targetD.getTime() - Date.now();
        if (waitMs < 0) waitMs = 0;
        const capMs = maxSec * 1000;
        if (waitMs > capMs) {
          return {
            ok: true,
            detail: `目标时刻超出最长等待（${maxSec}s），按取消处理`,
            vars: { [varName]: "" },
            timedOut: true,
            cancelled: true,
          };
        }
        if (waitMs > 0) await sleep(waitMs);
        return { ok: true, detail: `已等到 ${fmtDt(targetD, fmtDefault)}`, vars: { [varName]: fmtDt(targetD, fmtDefault) } };
      }

      if (cmd === "set") {
        // text 语义：空=不变；"0"=设为 0（「设为 0 点」必须可设）
        const pick = (key) => {
          const raw = String(V(key, "") ?? "").trim();
          if (!raw) return null;
          const v = Number(raw);
          return isNaN(v) ? null : v;
        };
        const d3 = new Date(base.getTime());
        const y3 = pick("year"), mo3 = pick("month"), da3 = pick("day");
        const h3 = pick("hour"), mi3 = pick("minute"), se3 = pick("second");
        if (y3 != null) d3.setFullYear(y3);
        if (mo3 != null) {
          // 防溢出：先置日 1 再设月，最后按目标月天数夹紧（1/31 设 2 月 → 2/28）
          const holdDay = d3.getDate();
          d3.setDate(1);
          d3.setMonth(mo3 - 1);
          const last = new Date(d3.getFullYear(), d3.getMonth() + 1, 0).getDate();
          d3.setDate(Math.min(holdDay, last));
        }
        if (da3 != null) {
          const lastD = new Date(d3.getFullYear(), d3.getMonth() + 1, 0).getDate();
          d3.setDate(Math.min(da3, lastD));
        }
        if (h3 != null) d3.setHours(Math.min(23, Math.max(0, h3)));
        if (mi3 != null) d3.setMinutes(Math.min(59, Math.max(0, mi3)));
        if (se3 != null) d3.setSeconds(Math.min(59, Math.max(0, se3)));
        return { ok: true, detail: fmtDt(d3, V("format", fmtDefault)), vars: { [varName]: fmtDt(d3, V("format", fmtDefault)) } };
      }

      if (cmd === "week") {
        const wkStart = String(V("weekStart", "周一") || "周一") === "周日" ? 0 : 1;
        const fmtW = V("format", "YYYY-MM-DD") || "YYYY-MM-DD";
        const dow = base.getDay(); // 0=周日
        // 本周起（含）
        const diffToStart = (dow - wkStart + 7) % 7;
        const startW = new Date(base.getFullYear(), base.getMonth(), base.getDate() - diffToStart);
        const endW = new Date(startW.getFullYear(), startW.getMonth(), startW.getDate() + 6);
        // 周归属年＝本周四所在年（同 ISO：2025-12-29 那周属于 2026 年第 1 周）
        const thu = new Date(startW.getFullYear(), startW.getMonth(), startW.getDate() + 3);
        const yW = thu.getFullYear();
        const jan1 = new Date(yW, 0, 1);
        const janDiff = (jan1.getDay() - wkStart + 7) % 7;
        const firstWeekStart = new Date(yW, 0, 1 - janDiff);
        const weekNo = Math.floor((startW - firstWeekStart) / (7 * 86400000)) + 1;
        const weekDays = ["日", "一", "二", "三", "四", "五", "六"];
        return {
          ok: true,
          detail: `${yW} 年第 ${weekNo} 周 · 星期${weekDays[dow]} · ${fmtDt(startW, fmtW)} ~ ${fmtDt(endW, fmtW)}`,
          vars: {
            [varName]: weekNo,
            [varName + "_year"]: yW,
            [varName + "_weekday"]: "星期" + weekDays[dow],
            [varName + "_start"]: fmtDt(startW, fmtW),
            [varName + "_end"]: fmtDt(endW, fmtW),
          },
        };
      }

      if (cmd === "age") {
        const bRaw = String(V("birthday", "") || "").trim();
        if (!bRaw) return { ok: false, error: "birthday 为空：请填写生日" };
        const b = parseDt(bRaw);
        if (!b || isNaN(b)) return { ok: false, error: "生日解析失败: " + bRaw };
        const tRaw2 = String(V("target", "") || "").trim();
        const t2 = tRaw2 ? parseDt(tRaw2) : new Date();
        if (!t2 || isNaN(t2)) return { ok: false, error: "计算日期解析失败: " + tRaw2 };
        if (b.getTime() > t2.getTime()) return { ok: false, error: "生日不能晚于计算日期" };
        let age = t2.getFullYear() - b.getFullYear();
        const beforeAnniv2 = t2.getMonth() < b.getMonth() || (t2.getMonth() === b.getMonth() && t2.getDate() < b.getDate());
        if (beforeAnniv2) age--;
        return {
          ok: true,
          detail: `${age} 周岁`,
          vars: { [varName]: age, [varName + "_virtual"]: age + 1 },
        };
      }

      if (cmd === "holiday") {
        // 内置 2025–2026 法定节假日（2025 国办全量；2026 为节日日期口径，可被自定义表覆盖）
        const builtin = new Map([
          // 2025
          ["2025-01-01", "元旦"], ["2025-01-28", "春节"], ["2025-01-29", "春节"], ["2025-01-30", "春节"],
          ["2025-01-31", "春节"], ["2025-02-01", "春节"], ["2025-02-02", "春节"], ["2025-02-03", "春节"],
          ["2025-02-04", "春节"], ["2025-04-04", "清明节"], ["2025-04-05", "清明节"], ["2025-04-06", "清明节"],
          ["2025-05-01", "劳动节"], ["2025-05-02", "劳动节"], ["2025-05-03", "劳动节"], ["2025-05-04", "劳动节"],
          ["2025-05-05", "劳动节"], ["2025-05-31", "端午节"], ["2025-06-01", "端午节"], ["2025-06-02", "端午节"],
          ["2025-10-01", "国庆节"], ["2025-10-02", "国庆节"], ["2025-10-03", "国庆节"], ["2025-10-04", "国庆节"],
          ["2025-10-05", "国庆节"], ["2025-10-06", "中秋节"], ["2025-10-07", "国庆节"], ["2025-10-08", "国庆节"],
          // 2026（节日日期口径）
          ["2026-01-01", "元旦"], ["2026-01-02", "元旦"], ["2026-01-03", "元旦"],
          ["2026-02-15", "春节"], ["2026-02-16", "春节"], ["2026-02-17", "春节"], ["2026-02-18", "春节"],
          ["2026-02-19", "春节"], ["2026-02-20", "春节"], ["2026-02-21", "春节"], ["2026-02-22", "春节"],
          ["2026-04-04", "清明节"], ["2026-04-05", "清明节"], ["2026-04-06", "清明节"],
          ["2026-05-01", "劳动节"], ["2026-05-02", "劳动节"], ["2026-05-03", "劳动节"], ["2026-05-04", "劳动节"],
          ["2026-05-05", "劳动节"], ["2026-06-19", "端午节"], ["2026-06-20", "端午节"], ["2026-06-21", "端午节"],
          ["2026-09-25", "中秋节"], ["2026-09-26", "中秋节"], ["2026-09-27", "中秋节"],
          ["2026-10-01", "国庆节"], ["2026-10-02", "国庆节"], ["2026-10-03", "国庆节"], ["2026-10-04", "国庆节"],
          ["2026-10-05", "国庆节"], ["2026-10-06", "国庆节"], ["2026-10-07", "国庆节"], ["2026-10-08", "国庆节"],
        ]);
        // 自定义假日表：可覆盖/追加（"日期" 或 "日期=名称"）
        for (const item of String(V("holidays", "") || "").split(/[,，;；\s]+/).map((x) => x.trim()).filter(Boolean)) {
          const eq = item.indexOf("=");
          const kd = eq > 0 ? item.slice(0, eq) : item;
          const kn = eq > 0 ? item.slice(eq + 1).trim() : "";
          const dd = parseDt(kd);
          if (dd && !isNaN(dd)) builtin.set(fmtDt(dd, "YYYY-MM-DD"), kn || "自定义假日");
        }
        const opH = String(V("op", "是否节假日") || "是否节假日");
        const key = fmtDt(base, "YYYY-MM-DD");
        if (opH === "是否节假日") {
          const name = builtin.get(key);
          return { ok: true, detail: name ? `是节假日（${name}）` : "非节假日", vars: { [varName]: !!name, [varName + "_name"]: name || "" } };
        }
        if (opH === "节日名称") {
          return { ok: true, detail: builtin.get(key) || "非节假日", vars: { [varName]: builtin.get(key) || "" } };
        }
        // 下一个节假日（含当天）
        let curH = new Date(base.getFullYear(), base.getMonth(), base.getDate());
        for (let i = 0; i < 370; i++) {
          const k2 = fmtDt(curH, "YYYY-MM-DD");
          const nm = builtin.get(k2);
          if (nm) {
            return {
              ok: true,
              detail: `下一个节假日：${k2}（${nm}）`,
              vars: { [varName]: k2, [varName + "_name"]: nm, [varName + "_ts"]: curH.getTime() },
            };
          }
          curH.setDate(curH.getDate() + 1);
        }
        return { ok: false, error: "一年内未找到节假日（请扩充假日表）" };
      }

      return { ok: false, error: "未知命令: " + commandId };
};

module.exports = {
  "datetime.now": _handler,
  "datetime.format": _handler,
  "datetime.add": _handler,
  "datetime.diff": _handler,
  "datetime.parts": _handler,
  "datetime.compare": _handler,
  "datetime.timestamp": _handler,
  "datetime.workday": _handler,
  "datetime.timezone": _handler,
  "datetime.range": _handler,
  "datetime.lunar": _handler,
  "datetime.duration": _handler,
  "datetime.waitUntil": _handler,
  "datetime.set": _handler,
  "datetime.week": _handler,
  "datetime.age": _handler,
  "datetime.holiday": _handler,
};
