/**
 * 发票审核模块 - 合规性审核 / 业务审核
 * 依赖：invoice-rules.js（规则库）
 */

const {
  REQUIRED_FIELDS,
  AMOUNT_RULES,
  DATE_RULES,
  RISK_RULES,
  VALIDATION_RULES,
  TAX_RATES,
  INVOICE_TYPES
} = require('./invoice-rules.js');

class InvoiceAuditor {
  /**
   * 格式合规性审核
   */
  static auditFormat(invoiceData) {
    const errors = [];

    // 1. 校验发票代码
    if (!invoiceData.invoiceCode) {
      errors.push('发票代码缺失');
    } else if (!VALIDATION_RULES.invoiceCode.test(invoiceData.invoiceCode)) {
      errors.push('发票代码格式不正确（应为10-12位数字）');
    }

    // 2. 校验发票号码
    if (!invoiceData.invoiceNumber) {
      errors.push('发票号码缺失');
    } else if (!VALIDATION_RULES.invoiceNumber.test(invoiceData.invoiceNumber)) {
      errors.push('发票号码格式不正确（应为8位数字）');
    }

    // 3. 校验开票日期
    if (!invoiceData.date) {
      errors.push('开票日期缺失');
    } else if (!VALIDATION_RULES.date.test(invoiceData.date)) {
      errors.push('开票日期格式不正确');
    }

    // 4. 校验销售方信息
    const seller = invoiceData.seller || {};
    if (!seller.name) errors.push('销售方名称缺失');
    if (!seller.taxNumber) {
      errors.push('销售方纳税人识别号缺失');
    } else if (!VALIDATION_RULES.taxNumber.test(seller.taxNumber)) {
      errors.push('销售方纳税人识别号格式不正确');
    }

    // 5. 校验购买方信息
    const buyer = invoiceData.buyer || {};
    if (!buyer.name) errors.push('购买方名称缺失');
    if (!buyer.taxNumber) {
      errors.push('购买方纳税人识别号缺失');
    } else if (!VALIDATION_RULES.taxNumber.test(buyer.taxNumber)) {
      errors.push('购买方纳税人识别号格式不正确');
    }

    // 6. 校验金额
    const total = invoiceData.total || {};
    if (!total.amount) errors.push('合计金额缺失');
    else if (!VALIDATION_RULES.amount.test(total.amount)) errors.push('合计金额格式不正确');

    if (!total.taxAmount) errors.push('合计税额缺失');
    else if (!VALIDATION_RULES.amount.test(total.taxAmount)) errors.push('合计税额格式不正确');

    if (!total.totalAmount) errors.push('价税合计缺失');
    else if (!VALIDATION_RULES.amount.test(total.totalAmount)) errors.push('价税合计格式不正确');

    return {
      ok: errors.length === 0,
      level: errors.length === 0 ? 'pass' : 'error',
      errors
    };
  }

  /**
   * 税率合规性审核
   */
  static auditTaxRate(invoiceData, config = {}) {
    const errors = [];
    const warnings = [];
    const taxpayerType = config.taxpayerType || 'general'; // general | smallScale | exempt

    // 获取允许的税率
    const allowedRates = (TAX_RATES[taxpayerType] || []).map(r => r.rate);

    // 检查每个商品的税率
    const items = invoiceData.items || [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const rate = parseFloat(item.taxRate || 0) / 100;

      if (allowedRates.length > 0 && !allowedRates.includes(rate)) {
        errors.push(`商品${i + 1}税率异常：${item.taxRate}%（${taxpayerType}允许：${allowedRates.map(r => r * 100).join('%, ')}%）`);
      }
    }

    // 检查汇总税额与税率一致性
    const total = invoiceData.total || {};
    if (total.amount && total.taxAmount) {
      const actualRate = parseFloat(total.taxAmount) / parseFloat(total.amount);
      const matchedRate = allowedRates.find(r => Math.abs(r - actualRate) < 0.01);
      if (!matchedRate && allowedRates.length > 0) {
        warnings.push(`汇总税率（${(actualRate * 100).toFixed(2)}%）与标准税率不符`);
      }
    }

    return {
      ok: errors.length === 0,
      level: errors.length === 0 ? (warnings.length > 0 ? 'warning' : 'pass') : 'error',
      errors,
      warnings
    };
  }

  /**
   * 金额合规性审核
   */
  static auditAmount(invoiceData, config = {}) {
    const errors = [];
    const warnings = [];
    const total = invoiceData.total || {};
    const items = invoiceData.items || [];

    // 1. 合计金额 = ∑(商品金额)
    if (items.length > 0) {
      const itemSum = AMOUNT_RULES.totalCheck(items);
      if (itemSum.ok && total.amount) {
        const diff = Math.abs(parseFloat(itemSum.sum) - parseFloat(total.amount));
        if (diff > 0.01) {
          errors.push(`合计金额不匹配：商品合计=${itemSum.sum}，发票合计=${total.amount}`);
        }
      }
    }

    // 2. 价税合计 = 合计 + 税额
    if (total.amount && total.taxAmount && total.totalAmount) {
      const check = AMOUNT_RULES.totalAmountCheck(total.amount, total.taxAmount, total.totalAmount);
      if (!check.ok) {
        errors.push(`金额逻辑错误：合计(${check.expected}) ≠ 价税合计(${check.actual})`);
      }
    }

    // 3. 大额发票预警
    const largeCheck = RISK_RULES.checkLargeAmount(total.totalAmount);
    if (!largeCheck.ok) {
      warnings.push(largeCheck.warning);
    }

    return {
      ok: errors.length === 0,
      level: errors.length === 0 ? (warnings.length > 0 ? 'warning' : 'pass') : 'error',
      errors,
      warnings
    };
  }

  /**
   * 日期合规性审核
   */
  static auditDate(invoiceData, config = {}) {
    const errors = [];
    const warnings = [];

    // 1. 不能晚于当前日期
    const futureCheck = DATE_RULES.checkFuture(invoiceData.date);
    if (!futureCheck.ok) {
      errors.push('开票日期不能晚于当前日期');
    }

    // 2. 有效期检查
    const expiryCheck = DATE_RULES.checkExpiry(invoiceData.date);
    if (!expiryCheck.ok) {
      warnings.push(`发票已超过有效期（${expiryCheck.days}天 > 360天）`);
    }

    // 3. 跨年度检查
    const crossYearCheck = DATE_RULES.checkCrossYear(invoiceData.date);
    if (!crossYearCheck.ok && config.allowCrossYear !== true) {
      warnings.push('发票跨年度');
    }

    return {
      ok: errors.length === 0,
      level: errors.length === 0 ? (warnings.length > 0 ? 'warning' : 'pass') : 'error',
      errors,
      warnings
    };
  }

  /**
   * 经营范围匹配审核
   */
  static auditScope(invoiceData, scope = []) {
    const errors = [];
    const warnings = [];

    if (!scope || scope.length === 0) {
      return { ok: true, level: 'pass', errors, warnings };
    }

    // 检查商品是否在经营范围内
    const items = invoiceData.items || [];
    for (const item of items) {
      const matched = scope.some(s => item.name.includes(s) || s.includes(item.name));
      if (!matched) {
        warnings.push(`商品"${item.name}"未在经营范围内`);
      }
    }

    return {
      ok: errors.length === 0,
      level: errors.length === 0 ? (warnings.length > 0 ? 'warning' : 'pass') : 'error',
      errors,
      warnings
    };
  }

  /**
   * 合同匹配审核
   */
  static auditContract(invoiceData, contractData = {}) {
    const errors = [];
    const warnings = [];

    // 比对金额
    if (contractData.amount !== undefined) {
      const invAmount = parseFloat(invoiceData.total?.totalAmount || 0);
      const contractAmount = parseFloat(contractData.amount);
      if (Math.abs(invAmount - contractAmount) > 0.01) {
        errors.push(`金额不匹配：发票=${invAmount}，合同=${contractAmount}`);
      }
    }

    // 比对对方
    if (contractData.sellerName) {
      if (invoiceData.seller?.name !== contractData.sellerName) {
        errors.push(`销售方不匹配：发票=${invoiceData.seller?.name}，合同=${contractData.sellerName}`);
      }
    }

    // 比对日期
    if (contractData.date) {
      if (invoiceData.date !== contractData.date) {
        warnings.push(`日期不一致：发票=${invoiceData.date}，合同=${contractData.date}`);
      }
    }

    return {
      ok: errors.length === 0,
      level: errors.length === 0 ? (warnings.length > 0 ? 'warning' : 'pass') : 'error',
      errors,
      warnings
    };
  }

  /**
   * 付款匹配审核
   */
  static auditPayment(invoiceData, paymentData = {}) {
    const errors = [];
    const warnings = [];

    // 比对金额
    if (paymentData.amount !== undefined) {
      const invAmount = parseFloat(invoiceData.total?.totalAmount || 0);
      const payAmount = parseFloat(paymentData.amount);
      if (Math.abs(invAmount - payAmount) > 0.01) {
        errors.push(`金额不匹配：发票=${invAmount}，付款=${payAmount}`);
      }
    }

    // 比对对方
    if (paymentData.sellerName) {
      if (invoiceData.seller?.name !== paymentData.sellerName) {
        errors.push(`收款方不匹配：发票=${invoiceData.seller?.name}，付款=${paymentData.sellerName}`);
      }
    }

    return {
      ok: errors.length === 0,
      level: errors.length === 0 ? 'pass' : 'error',
      errors,
      warnings
    };
  }

  /**
   * 入库/签收匹配审核
   */
  static auditReceipt(invoiceData, receiptData = {}) {
    const errors = [];
    const warnings = [];

    // 比对商品
    if (receiptData.items && receiptData.items.length > 0) {
      const invItems = invoiceData.items || [];
      if (invItems.length !== receiptData.items.length) {
        warnings.push(`商品数量不一致：发票=${invItems.length}，签收=${receiptData.items.length}`);
      }
    }

    // 比对日期
    if (receiptData.date) {
      if (invoiceData.date !== receiptData.date) {
        warnings.push(`日期不一致：发票=${invoiceData.date}，签收=${receiptData.date}`);
      }
    }

    return {
      ok: errors.length === 0,
      level: errors.length === 0 ? (warnings.length > 0 ? 'warning' : 'pass') : 'error',
      errors,
      warnings
    };
  }

  /**
   * 预算匹配审核
   */
  static auditBudget(invoiceData, budgetData = {}) {
    const errors = [];
    const warnings = [];

    // 比对金额
    if (budgetData.amount !== undefined) {
      const invAmount = parseFloat(invoiceData.total?.totalAmount || 0);
      const budgetAmount = parseFloat(budgetData.amount);
      if (invAmount > budgetAmount) {
        errors.push(`超出预算：发票=${invAmount}，预算=${budgetAmount}`);
      }
    }

    // 比对科目
    if (budgetData.category) {
      const items = invoiceData.items || [];
      for (const item of items) {
        if (item.name && !item.name.includes(budgetData.category)) {
          warnings.push(`商品"${item.name}"与预算科目"${budgetData.category}"不符`);
        }
      }
    }

    return {
      ok: errors.length === 0,
      level: errors.length === 0 ? (warnings.length > 0 ? 'warning' : 'pass') : 'error',
      errors,
      warnings
    };
  }

  /**
   * 综合审核（调用所有审核项）
   */
  static auditAll(invoiceData, config = {}) {
    const details = {
      format: this.auditFormat(invoiceData),
      taxRate: this.auditTaxRate(invoiceData, config),
      amount: this.auditAmount(invoiceData, config),
      date: this.auditDate(invoiceData, config),
      scope: this.auditScope(invoiceData, config.scope)
    };

    // 汇总错误和警告
    const errors = [];
    const warnings = [];

    for (const [key, result] of Object.entries(details)) {
      errors.push(...(result.errors || []));
      warnings.push(...(result.warnings || []));
    }

    // 计算评分（满分100，每个错误-10，每个警告-5）
    const score = Math.max(0, 100 - errors.length * 10 - warnings.length * 5);

    const level = errors.length > 0 ? 'error' : (warnings.length > 0 ? 'warning' : 'pass');

    return {
      ok: errors.length === 0,
      level,
      errors,
      warnings,
      details,
      score
    };
  }
}

module.exports = { InvoiceAuditor };
