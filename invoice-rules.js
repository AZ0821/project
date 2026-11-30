/**
 * 发票规则库 - 发票类型/税率/校验规则
 */

// 发票类型定义
const INVOICE_TYPES = {
  '01': { 
    name: '增值税专用发票', 
    codeLength: 10, 
    numLength: 8,
    fields: ['invoiceCode', 'invoiceNumber', 'date', 'seller', 'buyer', 'items', 'total']
  },
  '02': { 
    name: '增值税普通发票', 
    codeLength: 10, 
    numLength: 8,
    fields: ['invoiceCode', 'invoiceNumber', 'date', 'seller', 'buyer', 'items', 'total']
  },
  '10': { 
    name: '电子发票（普通）', 
    codeLength: 12, 
    numLength: 8,
    fields: ['invoiceCode', 'invoiceNumber', 'date', 'seller', 'buyer', 'items', 'total']
  },
  '11': { 
    name: '电子发票（专用）', 
    codeLength: 12, 
    numLength: 8,
    fields: ['invoiceCode', 'invoiceNumber', 'date', 'seller', 'buyer', 'items', 'total']
  },
  '03': { 
    name: '机动车销售发票', 
    codeLength: 12, 
    numLength: 8,
    fields: ['invoiceCode', 'invoiceNumber', 'date', 'seller', 'buyer', 'total']
  },
  '04': { 
    name: '二手车销售发票', 
    codeLength: 12, 
    numLength: 8,
    fields: ['invoiceCode', 'invoiceNumber', 'date', 'seller', 'buyer', 'total']
  },
  '07': { 
    name: '通行费发票', 
    codeLength: 12, 
    numLength: 8,
    fields: ['invoiceCode', 'invoiceNumber', 'date', 'seller', 'buyer', 'total']
  }
};

// 税率规则
const TAX_RATES = {
  // 一般纳税人
  general: [
    { rate: 0.13, desc: '13%（销售货物/加工修理修配/有形动产租赁）' },
    { rate: 0.09, desc: '9%（交通运输/邮政/基础电信/建筑/不动产租赁/销售不动产/转让土地使用权）' },
    { rate: 0.06, desc: '6%（现代服务/金融服务/生活服务/销售无形资产）' },
    { rate: 0, desc: '0%（出口货物/跨境应税行为）' }
  ],
  // 小规模纳税人
  smallScale: [
    { rate: 0.03, desc: '3%（销售货物/加工修理修配/服务）' },
    { rate: 0.05, desc: '5%（销售不动产/不动产租赁）' }
  ],
  // 免税
  exempt: [
    { rate: 0, desc: '免税（农产品/图书/教育服务等）' }
  ]
};

// 校验规则
const VALIDATION_RULES = {
  invoiceCode: /^[\d]{10,12}$/,
  invoiceNumber: /^[\d]{8}$/,
  date: /^\d{4}[-年]\d{1,2}[-月]\d{1,2}日?$/,
  taxNumber: /^[0-9A-Z]{15,20}$/,
  amount: /^\d+(\.\d{1,2})?$/,
  phone: /^[\d\-+()]{7,20}$/,
  account: /^[\d]{10,25}$/
};

// 必填字段
const REQUIRED_FIELDS = {
  all: ['invoiceCode', 'invoiceNumber', 'date', 'seller', 'buyer', 'total'],
  seller: ['name', 'taxNumber'],
  buyer: ['name', 'taxNumber'],
  total: ['amount', 'taxAmount', 'totalAmount']
};

// 金额计算规则
const AMOUNT_RULES = {
  // 合计 = ∑(商品金额)
  totalCheck: (items) => {
    if (!items || items.length === 0) return { ok: true };
    const sum = items.reduce((acc, item) => acc + parseFloat(item.amount || 0), 0);
    return { ok: true, sum: sum.toFixed(2) };
  },
  // 税额 = ∑(商品税额)
  taxCheck: (items) => {
    if (!items || items.length === 0) return { ok: true };
    const sum = items.reduce((acc, item) => acc + parseFloat(item.taxAmount || 0), 0);
    return { ok: true, sum: sum.toFixed(2) };
  },
  // 价税合计 = 合计 + 税额
  totalAmountCheck: (amount, taxAmount, totalAmount) => {
    const expected = parseFloat(amount || 0) + parseFloat(taxAmount || 0);
    const actual = parseFloat(totalAmount || 0);
    const diff = Math.abs(expected - actual);
    return { ok: diff <= 0.01, expected: expected.toFixed(2), actual: actual.toFixed(2) };
  }
};

// 日期规则
const DATE_RULES = {
  // 开票日期不能晚于当前日期
  checkFuture: (date) => {
    const d = new Date(date.replace(/年|月/g, '-').replace(/日/g, ''));
    return { ok: d <= new Date() };
  },
  // 有效期：360天
  checkExpiry: (date) => {
    const d = new Date(date.replace(/年|月/g, '-').replace(/日/g, ''));
    const now = new Date();
    const diff = (now - d) / (1000 * 60 * 60 * 24);
    return { ok: diff <= 360, days: Math.floor(diff) };
  },
  // 不得跨年度
  checkCrossYear: (date) => {
    const d = new Date(date.replace(/年|月/g, '-').replace(/日/g, ''));
    const now = new Date();
    return { ok: d.getFullYear() === now.getFullYear() };
  }
};

// 风险规则
const RISK_RULES = {
  // 连号发票
  checkSerial: (invoiceNumbers) => {
    if (!invoiceNumbers || invoiceNumbers.length < 2) return { ok: true };
    const sorted = invoiceNumbers.sort();
    for (let i = 1; i < sorted.length; i++) {
      const diff = parseInt(sorted[i]) - parseInt(sorted[i-1]);
      if (diff === 1) {
        return { ok: false, warning: '发现连号发票' };
      }
    }
    return { ok: true };
  },
  // 大额发票
  checkLargeAmount: (totalAmount) => {
    const amount = parseFloat(totalAmount || 0);
    return { ok: amount <= 100000, warning: amount > 100000 ? '大额发票（>10万）' : '' };
  },
  // 频繁作废
  checkFrequentVoid: (voidCount) => {
    return { ok: voidCount <= 5, warning: voidCount > 5 ? '频繁作废（月>5张）' : '' };
  }
};

module.exports = {
  INVOICE_TYPES,
  TAX_RATES,
  VALIDATION_RULES,
  REQUIRED_FIELDS,
  AMOUNT_RULES,
  DATE_RULES,
  RISK_RULES
};
