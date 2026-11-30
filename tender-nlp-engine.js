/* ═══════════════════════════════════════════════════════
   招标文件要求提取引擎（本地 NLP 版）
   - 零 API / 零网络 / 零 GPU
   - 纯规则匹配 + 关键词 + 模式抽取
   - 适用: 格式规范的标准招标文件（政府采购/工程建设/服务采购）
   ═══════════════════════════════════════════════════════ */
"use strict";

// ── 规则库 ──────────────────────────────────────────────

const RULES = {
  "资质要求": {
    patterns: [
      /投标人(?:须|应|必须|应当|需|需要)?(?:具备|具有|持有|拥有|取得)[^。；\n]{2,80}/g,
      /资格(?:要求|条件)[：:][^。；\n]{2,120}/g,
      /资质(?:等级|证书|要求)[^。；\n]{0,60}/g,
      /须(?:具备|具有|持有|取得|满足)[^。；\n]{2,80}/g,
      /[《【]([^》】]{2,30})[》】]?(?:资质|证书|许可|牌照|资格)/g,
      /注册(?:资金|资本|资本金)(?:不低于|不少于|≥|大于)[^。；\n]{2,40}/g,
      /项目负责人(?:须|应)?[^。；\n]{2,80}/g,
      /类似(?:项目|工程|业绩|经验)[^。；\n]{2,60}/g,
    ],
    keywords: ["资质", "资格", "证书", "许可证", "执照", "等级", "注册", "业绩", "类似项目", "项目负责人", "建造师", "项目经理", "安全员", "职称", "上岗证", "安全生产许可证"],
  },
  "技术要求": {
    patterns: [
      /技术(?:参数|指标|规格|标准|规范|要求)[：:][^。；\n]{2,150}/g,
      /(?:不低于|不小于|不少于|≥|大于等于|至少)(?:达到)?[^。；\n]{2,60}(?:GHz|MHz|GB|TB|MB|核|线程|寸|英寸|mm|cm|m|米|像素|dpi|万|千瓦|KV|吨|台|套|个|块|张)/g,
      /性能(?:要求|指标|参数)[^。；\n]{2,100}/g,
      /配置(?:要求|标准|清单)[：:][^。；\n]{2,150}/g,
      /(?:支持|兼容|符合)(?:标准|规范|协议|格式)[^。；\n]{2,60}/g,
      /(?:CPU|内存|硬盘|显卡|显示器|服务器|存储|网络|带宽)[^。；\n]{2,80}/g,
      /技术(?:方案|路线|架构|实现)[^。；\n]{2,100}/g,
    ],
    keywords: ["技术", "参数", "指标", "规格", "性能", "配置", "标准", "规范", "支持", "兼容", "CPU", "内存", "硬盘", "服务器", "带宽", "接口", "协议", "架构", "方案", "功能", "模块"],
  },
  "商务要求": {
    patterns: [
      /(?:报价|价格|金额|费用|造价|预算)[^。；\n]{2,80}/g,
      /(?:付款|支付|结算|发票)[^。；\n]{2,80}/g,
      /(?:工期|交货|交付|完工|竣工)(?:时间|期限|日期)?[^。；\n]{2,60}/g,
      /(?:违约|赔偿|罚款|扣款|罚则)[^。；\n]{2,80}/g,
      /(?:投标|履约|质量|预付款)?保证金[^。；\n]{2,60}/g,
      /(?:合同|协议|条款|条件)[^。；\n]{2,80}/g,
      /(?:维护|保修|质保|售后|培训)[^。；\n]{2,60}/g,
    ],
    keywords: ["报价", "价格", "金额", "费用", "预算", "付款", "支付", "结算", "工期", "交货", "交付", "违约", "赔偿", "保证金", "合同", "条款", "保修", "质保", "维护", "售后", "培训", "发票"],
  },
  "评分标准": {
    patterns: [
      /(?:分值|评分|权重|占分|得分|计分|赋分)(?:标准|方法|办法|细则)?[^。；\n]{2,120}/g,
      /\d+(?:\.\d+)?\s*分(?:[（(]|$)/g,
      /(?:技术|商务|价格|综合|服务)评分[^。；\n]{2,100}/g,
      /(?:评审|评标|打分|评定)[^。；\n]{2,100}/g,
    ],
    keywords: ["评分", "分值", "权重", "得分", "计分", "赋分", "评审", "评标", "打分", "标准"],
  },
  "禁止条件": {
    patterns: [
      /(?:不得|不允许|禁止|严禁|不可)(?:有|存在|出现|发生|被)[^。；\n]{2,80}/g,
      /(?:取消|剥夺|丧失)(?:投标|中标|成交|资格)[^。；\n]{2,60}/g,
      /(?:违法|违规|不良|失信|黑名单|处罚)[^。；\n]{2,80}/g,
      /(?:串通|围标|陪标|串标|围猎|弄虚作假)[^。；\n]{2,60}/g,
      /(?:联合体|分包|转包|挂靠)(?:不得|禁止|不允许|不可)[^。；\n]{2,60}/g,
      /(?:关联|利益|回避|利害关系)[^。；\n]{2,80}/g,
    ],
    keywords: ["不得", "禁止", "不允许", "取消资格", "违法", "违规", "失信", "黑名单", "串通", "围标", "弄虚作假", "分包", "转包", "挂靠", "回避"],
  },
};

// ── 实体抽取 ──────────────────────────────────────────────

const ENTITY_PATTERNS = {
  "金额": /(?:人民币|RMB|￥|¥|元|万元)?\s*(\d[\d,，]*(?:\.\d+)?)\s*(?:万元|元|万|亿元|亿)/g,
  "百分比": /(\d+(?:\.\d+)?)\s*[%％]/g,
  "日期": /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})?\s*日?/g,
  "工期": /(\d+)\s*(?:个)?\s*(?:日历)?天|(\d+)\s*个月|(\d+)\s*年/g,
  "资质等级": /[《【]([^》】]{2,30})[》】]|\b(甲级|乙级|丙级|壹级|贰级|叁级|一级|二级|三级|特级|A级|B级|C级)\b/g,
};

// ── 条款切分 ──────────────────────────────────────────────

const CLAUSE_SPLITERS = [
  /第[一二三四五六七八九十百千零\d]+[条章节款项]/g,
  /[（(][一二三四五六七八九十\d]+[)）]/g,
  /\d+[.、．]\s*/g,
  /(?:^|\n)\s*[•·●○◆■□★☆]/g,
];

function splitClauses(text) {
  const clauses = [];
  // 先按段落分，再在段落内按条款标记分
  const paragraphs = String(text || "").split(/\r?\n+/).map((s) => s.trim()).filter(Boolean);
  for (const para of paragraphs) {
    // 尝试按条款号拆分
    let parts = [para];
    const spliter = /(?:^|\s)(第[一二三四五六七八九十百千零\d]+[条章节款项](?:[^第]*?)(?=第[一二三四五六七八九十百千零\d]+[条章节款项]|$))/g;
    const matches = [...para.matchAll(spliter)];
    if (matches.length > 1) {
      parts = matches.map((m) => m[0].trim()).filter(Boolean);
    }
    for (const part of parts) {
      if (part.length >= 4) clauses.push(part);
    }
  }
  return clauses;
}

// ── 要求抽取 ──────────────────────────────────────────────

function extractRequirements(text, categories, minConfidence) {
  const clauses = splitClauses(text);
  const results = [];

  for (const clause of clauses) {
    for (const [catName, rule] of Object.entries(RULES)) {
      if (categories && categories.length && !categories.includes(catName)) continue;

      let hitScore = 0;
      const hitKeywords = [];
      const matchedPatterns = [];

      // 关键词匹配
      for (const kw of rule.keywords) {
        if (clause.includes(kw)) {
          hitScore += 10;
          hitKeywords.push(kw);
        }
      }

      // 模式匹配
      for (const pat of rule.patterns) {
        pat.lastIndex = 0;
        const m = clause.match(pat);
        if (m) {
          hitScore += 25;
          matchedPatterns.push(m[0].slice(0, 40));
        }
      }

      // 实体加分
      const entities = {};
      for (const [eName, ePat] of Object.entries(ENTITY_PATTERNS)) {
        ePat.lastIndex = 0;
        const em = clause.match(ePat);
        if (em) {
          hitScore += 5;
          entities[eName] = em.slice(0, 3);
        }
      }

      // 置信度 = min(100, score)
      const confidence = Math.min(100, hitScore);
      if (confidence >= minConfidence && hitScore > 0) {
        results.push({
          category: catName,
          text: clause.length > 200 ? clause.slice(0, 200) + "…" : clause,
          keywords: hitKeywords.slice(0, 5),
          patterns: matchedPatterns.slice(0, 3),
          entities,
          confidence,
        });
        break; // 一个条款只归入最匹配的一个类别
      }
    }
  }

  // 按置信度降序排列
  results.sort((a, b) => b.confidence - a.confidence);
  return results;
}

// ── 主入口 ──────────────────────────────────────────────

function extract(text, options) {
  const opts = options || {};
  const categories = opts.categories || null;
  const minConf = Math.max(0, Math.min(100, Number(opts.minConfidence) || 30));

  const requirements = extractRequirements(text, categories, minConf);

  // 分类统计
  const byCategory = {};
  for (const r of requirements) {
    byCategory[r.category] = (byCategory[r.category] || 0) + 1;
  }

  return {
    ok: true,
    requirements,
    count: requirements.length,
    byCategory,
    summary: `提取 ${requirements.length} 条要求（${Object.entries(byCategory).map(([k, v]) => k + " " + v + " 条").join("，")}）`,
  };
}

module.exports = { extract, RULES, ENTITY_PATTERNS, splitClauses };
