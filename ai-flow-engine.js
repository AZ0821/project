/* ═══════════════════════════════════════════════════════
   AI 流程编排引擎（1.12.121）：自然语言 → RPA 步骤
   - 命令 schema 压缩（357 条 → prompt 可载）
   - prompt 构建 + LLM JSON 解析容错
   ═══════════════════════════════════════════════════════ */
const LlmEngine = require("./llm-engine.js");

/** 命令 schema 紧凑描述（ID | 名称 | 必填参数） */
function buildSchemaBrief(commands) {
  // 按分类取常用 Top 120 + 分类提示
  const seen = new Set();
  const lines = [];
  const catMap = {};
  for (const c of commands || []) {
    if (!c || !c.id || seen.has(c.id)) continue;
    seen.add(c.id);
    const cat = c.category || "other";
    if (!catMap[cat]) catMap[cat] = [];
    const required = (c.inputs || [])
      .filter((i) => i.required || (!i.default && i.type !== "bool" && i.type !== "number"))
      .map((i) => i.key)
      .join(",");
    const optional = (c.inputs || [])
      .filter((i) => i.default !== undefined && i.default !== null && i.default !== "")
      .map((i) => i.key)
      .slice(0, 4)
      .join(",");
    catMap[cat].push(`${c.id} | ${c.name} | 必填:${required || "-"} | 可选:${optional || "-"}`);
  }
  for (const [cat, items] of Object.entries(catMap)) {
    lines.push(`### ${cat}（${items.length} 条）`);
    lines.push(...items.slice(0, 20));
    if (items.length > 20) lines.push(`… 共 ${items.length} 条`);
  }
  return lines.join("\n");
}

/** 从 LLM 输出提取 JSON 数组（容错：```json 块 / 裸数组 / 末尾数组） */
function parseSteps(raw) {
  if (!raw || typeof raw !== "string") return null;
  // 1. ```json … ``` 块
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) {
    try { return JSON.parse(fence[1].trim()); } catch (_) {}
  }
  // 2. 第一个 [ 到最后一个 ] 之间
  const i = raw.indexOf("[");
  const j = raw.lastIndexOf("]");
  if (i >= 0 && j > i) {
    try { return JSON.parse(raw.slice(i, j + 1)); } catch (_) {}
  }
  // 3. 单对象
  try {
    const obj = JSON.parse(raw.trim());
    return Array.isArray(obj) ? obj : [obj];
  } catch (_) {}
  return null;
}

/** 校验/补全步骤（commandId 存在性 + 必填默认值） */
function validateSteps(steps, commandMap) {
  const out = [];
  for (const s of steps || []) {
    if (!s || typeof s !== "object") continue;
    const cmdId = String(s.commandId || s.cmd || s.id || "").trim();
    const cmd = commandMap && commandMap.get ? commandMap.get(cmdId) : null;
    if (!cmd) {
      out.push({ ok: false, commandId: cmdId, comment: s.comment || "", error: "未知命令: " + cmdId });
      continue;
    }
    const inputs = {};
    const missing = [];
    for (const inp of cmd.inputs || []) {
      const v = s.inputs && s.inputs[inp.key];
      if (v !== undefined && v !== null && v !== "") {
        inputs[inp.key] = v;
      } else if (inp.default !== undefined && inp.default !== null) {
        inputs[inp.key] = inp.default;
      } else if (inp.required || inp.type === "element" || inp.type === "text") {
        missing.push(inp.key);
        inputs[inp.key] = inp.default ?? "";
      }
    }
    // 合并 LLM 多给的键（如 comment）
    if (s.inputs && typeof s.inputs === "object") {
      for (const [k, v] of Object.entries(s.inputs)) {
        if (inputs[k] === undefined) inputs[k] = v;
      }
    }
    out.push({
      ok: missing.length === 0,
      commandId: cmdId,
      name: cmd.name,
      comment: s.comment || s.desc || "",
      inputs,
      missing,
    });
  }
  return out;
}

/** 生成流程步骤（对话式编排） */
async function generate(opts) {
  const profile = String(opts.profile || "");
  if (!profile) return { ok: false, error: "请先在「大模型 → ⚙ 模型接口」配置模型" };
  const userInput = String(opts.prompt || "").trim();
  if (!userInput) return { ok: false, error: "请输入编排需求" };

  const schemaBrief = opts.schemaBrief || "";
  const system = `你是 RPA 流程编排助手。根据用户需求生成可执行的自动化步骤数组。

可用命令（格式：命令ID | 名称 | 必填参数 | 可选参数）：
${schemaBrief}

严格输出 JSON 数组，不要输出其他文字：
[{"commandId":"xxx","inputs":{"key":"value"},"comment":"中文说明"}]

规则：
1. 每步必须是上面列出的命令ID
2. 参数用合理默认值补全；元素参数用 CSS 选择器或描述性文本
3. 无法精确映射的用最接近命令，comment 里标注「需人工调整」
4. 步骤按执行顺序排列`;

  const r = await LlmEngine.runChat({
    profile,
    prompt: userInput,
    system,
    temperature: Number(opts.temperature ?? 0.3),
    timeoutMs: Math.max(30000, Number(opts.timeoutSec || 60) * 1000 + 5000),
  });
  if (!r.ok) return { ok: false, error: r.error };

  const raw = String(r.text || "");
  const parsed = parseSteps(raw);
  if (!parsed || !parsed.length) {
    return { ok: false, error: "模型未返回有效步骤", raw, detail: r.detail };
  }

  // commandMap 由调用方传入（main.js 侧无 COMMANDS，由渲染层校验后回传）
  const steps = opts.commandMap
    ? validateSteps(parsed, opts.commandMap)
    : parsed.map((s) => ({
        ok: true,
        commandId: String(s.commandId || s.cmd || s.id || "").trim(),
        comment: s.comment || "",
        inputs: s.inputs || {},
        missing: [],
      }));

  return {
    ok: true,
    steps,
    raw,
    usage: r.usage || null,
    detail: r.detail || "",
  };
}

module.exports = { buildSchemaBrief, parseSteps, validateSteps, generate };
