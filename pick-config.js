/**
 * 拾取配置中心（Phase 309 · P2）
 * 集中管理拾取通道优先级 / 超时 / 策略配置
 * 供 runLivePickFlow / browser.pickUI / jsFindEl 统一读取
 */
"use strict";

const PICK_CONFIG = {
  // ── 通道优先级（按序尝试）──
  channels: ["ext", "cdp", "inapp"],

  // ── 超时（毫秒）──
  timeouts: {
    extWait: 8000,          // 扩展 SW 重连等待
    extPick: 120000,        // 扩展 pickTab 超时（60s watchdog）
    extWatchdog: 60000,     // 扩展 SW watchdog
    cdpPick: 5000,          // CDP tryWebDomPick 超时
    cdpResolve: 3000,       // resolveCurrentTab 超时
    domPick: 5000,          // 应用内 DOM 拾取超时
  },

  // ── 搜索链优先级（jsFindEl 7 级）──
  searchChain: ["id", "css", "xpath", "text", "name", "loose-css", "ax"],

  // ── 策略权重（ElementRef 生成）──
  strategyScores: {
    id: 95,
    css: 85,
    xpath: 75,
    ax: 70,
    text: 60,
    name: 55,
    attr: 50,
  },

  // ── 性能参数 ──
  performance: {
    maxConcurrentPicks: 3,    // 最大并发拾取数
    pickDebounceMs: 200,      // 拾取去抖
    strategyCacheTTL: 5000,   // 策略缓存 TTL
  },

  // ── 功能开关 ──
  features: {
    extFirst: true,           // 扩展优先
    swAutoReconnect: true,    // SW 自动重连
    axFallback: true,         // AX 树兜底
    inAppFallback: true,      // 应用内兜底
    continuityAutoRestore: true, // 元素延续性自动恢复
  },
};

/** 读取配置（支持深路径） */
function pickConf(path) {
  if (!path) return PICK_CONFIG;
  return path.split(".").reduce((o, k) => (o && o[k] !== undefined ? o[k] : undefined), PICK_CONFIG);
}

/** 更新配置（支持深路径） */
function setPickConf(path, value) {
  if (!path) return;
  const keys = path.split(".");
  let obj = PICK_CONFIG;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!obj[keys[i]]) obj[keys[i]] = {};
    obj = obj[keys[i]];
  }
  obj[keys[keys.length - 1]] = value;
}

/** 获取通道优先级列表（已启用的） */
function getPickChannels() {
  return PICK_CONFIG.channels.filter(c => {
    if (c === "ext") return PICK_CONFIG.features.extFirst;
    if (c === "cdp") return true;
    if (c === "inapp") return PICK_CONFIG.features.inAppFallback;
    return true;
  });
}

/** 获取策略分数 */
function getStrategyScore(kind) {
  return PICK_CONFIG.strategyScores[kind] || 50;
}

module.exports = { PICK_CONFIG, pickConf, setPickConf, getPickChannels, getStrategyScore };
