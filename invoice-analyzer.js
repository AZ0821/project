/**
 * 发票分析模块 - 统计分析 / 风险分析 / 趋势分析
 * 依赖：invoice-rules.js
 */

const fs = require('fs');
const path = require('path');

class InvoiceAnalyzer {
  /**
   * 发票汇总统计
   * @param {Array} invoices - 发票数据数组
   * @returns {Object} 统计结果
   */
  static summary(invoices) {
    if (!invoices || invoices.length === 0) {
      return { ok: true, count: 0, totalAmount: 0, totalTax: 0, totalWithTax: 0 };
    }

    let totalAmount = 0;
    let totalTax = 0;
    let totalWithTax = 0;
    const byType = {};
    const byMonth = {};
    const bySeller = {};

    for (const inv of invoices) {
      const total = inv.total || {};
      const amount = parseFloat(total.amount || 0);
      const tax = parseFloat(total.taxAmount || 0);
      const withTax = parseFloat(total.totalAmount || 0);

      totalAmount += amount;
      totalTax += tax;
      totalWithTax += withTax;

      // 按发票类型统计
      const type = inv.invoiceCode?.substring(0, 2) || 'unknown';
      if (!byType[type]) byType[type] = { count: 0, amount: 0 };
      byType[type].count++;
      byType[type].amount += withTax;

      // 按月份统计
      const month = inv.date?.substring(0, 7) || 'unknown';
      if (!byMonth[month]) byMonth[month] = { count: 0, amount: 0 };
      byMonth[month].count++;
      byMonth[month].amount += withTax;

      // 按销售方统计
      const seller = inv.seller?.name || 'unknown';
      if (!bySeller[seller]) bySeller[seller] = { count: 0, amount: 0 };
      bySeller[seller].count++;
      bySeller[seller].amount += withTax;
    }

    return {
      ok: true,
      count: invoices.length,
      totalAmount: totalAmount.toFixed(2),
      totalTax: totalTax.toFixed(2),
      totalWithTax: totalWithTax.toFixed(2),
      avgAmount: (totalWithTax / invoices.length).toFixed(2),
      byType,
      byMonth,
      bySeller
    };
  }

  /**
   * 发票趋势分析
   * @param {Array} invoices - 发票数据数组
   * @returns {Object} 趋势分析结果
   */
  static trend(invoices) {
    if (!invoices || invoices.length === 0) {
      return { ok: true, months: [], trend: 'flat' };
    }

    // 按月份汇总
    const byMonth = {};
    for (const inv of invoices) {
      const month = inv.date?.substring(0, 7) || 'unknown';
      const amount = parseFloat(inv.total?.totalAmount || 0);
      if (!byMonth[month]) byMonth[month] = { count: 0, amount: 0 };
      byMonth[month].count++;
      byMonth[month].amount += amount;
    }

    // 排序月份
    const months = Object.keys(byMonth).sort().map(m => ({
      month: m,
      count: byMonth[m].count,
      amount: byMonth[m].amount.toFixed(2)
    }));

    // 计算趋势
    let trend = 'flat';
    if (months.length >= 2) {
      const first = parseFloat(months[0].amount);
      const last = parseFloat(months[months.length - 1].amount);
      const diff = last - first;
      const percent = first > 0 ? (diff / first * 100) : 0;

      if (percent > 10) trend = 'increasing';
      else if (percent < -10) trend = 'decreasing';
    }

    return {
      ok: true,
      months,
      trend,
      trendDesc: {
        increasing: '上升趋势',
        decreasing: '下降趋势',
        flat: '平稳'
      }[trend]
    };
  }

  /**
   * 发票分类统计
   * @param {Array} invoices - 发票数据数组
   * @returns {Object} 分类统计结果
   */
  static category(invoices) {
    if (!invoices || invoices.length === 0) {
      return { ok: true, categories: [] };
    }

    const categories = {};

    for (const inv of invoices) {
      const items = inv.items || [];
      for (const item of items) {
        // 简单分类逻辑（可根据实际需求扩展）
        const cat = this.categorizeItem(item.name);
        if (!categories[cat]) categories[cat] = { count: 0, amount: 0 };
        categories[cat].count++;
        categories[cat].amount += parseFloat(item.amount || 0);
      }
    }

    const result = Object.entries(categories).map(([name, data]) => ({
      name,
      count: data.count,
      amount: data.amount.toFixed(2)
    }));

    return {
      ok: true,
      categories: result
    };
  }

  /**
   * 商品分类
   */
  static categorizeItem(name) {
    const categoryMap = {
      '办公用品': ['纸', '笔', '本', '文件夹', '打印', '耗材', '墨', '办公'],
      '电子设备': ['电脑', '手机', '打印', '扫描', '投影', '电子'],
      '食品饮料': ['食品', '饮料', '餐', '茶', '咖啡'],
      '交通物流': ['运输', '物流', '快递', '运费', '交通'],
      '服务费': ['服务', '咨询', '技术', '维护', '培训'],
      '房租物业': ['房租', '物业', '租金', '水电'],
      '其他': []
    };

    for (const [category, keywords] of Object.entries(categoryMap)) {
      if (keywords.some(k => name.includes(k))) {
        return category;
      }
    }

    return '其他';
  }

  /**
   * 风险评估
   * @param {Array} invoices - 发票数据数组
   * @param {Object} config - 配置
   * @returns {Object} 风险评估结果
   */
  static risk(invoices, config = {}) {
    const risks = [];
    const warnings = [];

    if (!invoices || invoices.length === 0) {
      return { ok: true, level: 'low', risks, warnings };
    }

    // 1. 连号发票检测
    const invoiceNumbers = invoices.map(i => i.invoiceNumber).filter(Boolean);
    const serialCheck = this.checkSerial(invoiceNumbers);
    if (!serialCheck.ok) {
      risks.push({ type: '连号发票', level: 'medium', desc: serialCheck.warning });
    }

    // 2. 大额发票检测
    for (const inv of invoices) {
      const amount = parseFloat(inv.total?.totalAmount || 0);
      if (amount > 100000) {
        risks.push({
          type: '大额发票',
          level: 'high',
          desc: `发票${inv.invoiceNumber}金额${amount}元（>10万）`
        });
      }
    }

    // 3. 频繁作废检测
    const voidCount = invoices.filter(i => i.rawText?.includes('作废') || i.rawText?.includes('红冲')).length;
    if (voidCount > 5) {
      risks.push({ type: '频繁作废', level: 'medium', desc: `作废发票${voidCount}张（>5张）` });
    }

    // 4. 同一销售方集中度
    const sellerStats = {};
    for (const inv of invoices) {
      const seller = inv.seller?.name || 'unknown';
      sellerStats[seller] = (sellerStats[seller] || 0) + parseFloat(inv.total?.totalAmount || 0);
    }
    const totalAmount = Object.values(sellerStats).reduce((a, b) => a + b, 0);
    for (const [seller, amount] of Object.entries(sellerStats)) {
      const percent = totalAmount > 0 ? (amount / totalAmount * 100) : 0;
      if (percent > 50) {
        warnings.push(`销售方"${seller}"占比${percent.toFixed(1)}%（>50%）`);
      }
    }

    // 5. 日期异常检测
    for (const inv of invoices) {
      const date = inv.date;
      if (date) {
        const d = new Date(date.replace(/年|月/g, '-').replace(/日/g, ''));
        const now = new Date();
        if (d > now) {
          risks.push({ type: '未来日期', level: 'high', desc: `发票${inv.invoiceNumber}开票日期${date}晚于当前日期` });
        }
      }
    }

    // 计算风险等级
    const highRisks = risks.filter(r => r.level === 'high').length;
    const mediumRisks = risks.filter(r => r.level === 'medium').length;
    let level = 'low';
    if (highRisks > 0) level = 'high';
    else if (mediumRisks > 0) level = 'medium';

    return {
      ok: risks.length === 0,
      level,
      levelDesc: { high: '高风险', medium: '中风险', low: '低风险' }[level],
      risks,
      warnings
    };
  }

  /**
   * 异常发票识别
   * @param {Array} invoices - 发票数据数组
   * @returns {Object} 异常识别结果
   */
  static abnormal(invoices) {
    const abnormalInvoices = [];

    if (!invoices || invoices.length === 0) {
      return { ok: true, abnormal: [] };
    }

    for (const inv of invoices) {
      const issues = [];

      // 1. 金额异常
      const total = inv.total || {};
      const amount = parseFloat(total.amount || 0);
      const tax = parseFloat(total.taxAmount || 0);
      const withTax = parseFloat(total.totalAmount || 0);

      if (Math.abs(amount + tax - withTax) > 0.01) {
        issues.push('金额逻辑错误');
      }

      // 2. 税率异常
      const items = inv.items || [];
      for (const item of items) {
        const rate = parseFloat(item.taxRate || 0);
        if (rate > 17 || rate < 0) {
          issues.push(`税率异常：${rate}%`);
        }
      }

      // 3. 日期异常
      if (inv.date) {
        const d = new Date(inv.date.replace(/年|月/g, '-').replace(/日/g, ''));
        const now = new Date();
        if (d > now) {
          issues.push('开票日期晚于当前日期');
        }
      }

      // 4. 必填字段缺失
      if (!inv.invoiceCode) issues.push('发票代码缺失');
      if (!inv.invoiceNumber) issues.push('发票号码缺失');
      if (!inv.seller?.name) issues.push('销售方名称缺失');
      if (!inv.buyer?.name) issues.push('购买方名称缺失');

      if (issues.length > 0) {
        abnormalInvoices.push({
          invoiceCode: inv.invoiceCode,
          invoiceNumber: inv.invoiceNumber,
          issues
        });
      }
    }

    return {
      ok: abnormalInvoices.length === 0,
      abnormal: abnormalInvoices
    };
  }

  /**
   * 连号检测
   */
  static checkSerial(invoiceNumbers) {
    if (!invoiceNumbers || invoiceNumbers.length < 2) return { ok: true };

    const sorted = [...invoiceNumbers].sort();
    for (let i = 1; i < sorted.length; i++) {
      const diff = parseInt(sorted[i]) - parseInt(sorted[i - 1]);
      if (diff === 1) {
        return { ok: false, warning: `发现连号发票：${sorted[i - 1]}-${sorted[i]}` };
      }
    }

    return { ok: true };
  }
}

module.exports = { InvoiceAnalyzer };
