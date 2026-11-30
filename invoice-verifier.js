/**
 * 发票查验模块 - 真伪查验 / 重复查验 / 一致性查验
 * 依赖：invoice-engine.js / invoice-rules.js
 */

const fs = require('fs');
const path = require('path');

class InvoiceVerifier {
  /**
   * 发票真伪查验（本地规则）
   * @param {Object} invoiceData - 发票数据
   * @returns {Object} 查验结果
   */
  static verifyAuthenticity(invoiceData) {
    const errors = [];
    const warnings = [];
    
    // 1. 校验发票代码（电子发票可为空）
    if (invoiceData.invoiceCode && !/^\d{10,12}$/.test(invoiceData.invoiceCode)) {
      errors.push('发票代码格式不正确');
    }
    
    // 2. 校验发票号码（支持8位或20位）
    if (!invoiceData.invoiceNumber) {
      errors.push('发票号码缺失');
    } else if (!/^\d{8}$/.test(invoiceData.invoiceNumber) && !/^\d{20}$/.test(invoiceData.invoiceNumber)) {
      errors.push('发票号码格式不正确（应为8位或20位数字）');
    }
    
    // 3. 校验开票日期
    if (!invoiceData.date) {
      errors.push('开票日期缺失');
    } else {
      const dateCheck = this.checkDate(invoiceData.date);
      if (!dateCheck.ok) {
        errors.push(...dateCheck.errors);
      }
    }
    
    // 4. 校验销售方税号
    if (!invoiceData.seller?.taxNumber) {
      errors.push('销售方税号缺失');
    } else if (!/^[0-9A-Z]{15,20}$/.test(invoiceData.seller.taxNumber)) {
      errors.push('销售方税号格式不正确');
    }
    
    // 5. 校验购买方税号
    if (!invoiceData.buyer?.taxNumber) {
      errors.push('购买方税号缺失');
    } else if (!/^[0-9A-Z]{15,20}$/.test(invoiceData.buyer.taxNumber)) {
      errors.push('购买方税号格式不正确');
    }
    
    // 6. 校验金额
    const total = invoiceData.total || {};
    if (!total.amount) {
      errors.push('合计金额缺失');
    }
    if (!total.taxAmount) {
      errors.push('合计税额缺失');
    }
    if (!total.totalAmount) {
      errors.push('价税合计缺失');
    }
    
    // 7. 金额逻辑校验
    if (total.amount && total.taxAmount && total.totalAmount) {
      const amountCheck = this.checkAmountLogic(total);
      if (!amountCheck.ok) {
        errors.push(...amountCheck.errors);
      }
    }
    
    return {
      ok: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * 重复发票查验
   * @param {Object} invoiceData - 发票数据
   * @param {Array} historyData - 历史发票数据
   * @returns {Object} 查验结果
   */
  static verifyDuplicate(invoiceData, historyData = []) {
    const duplicates = [];
    
    // 查找重复发票（同发票代码+发票号码）
    for (const history of historyData) {
      if (history.invoiceCode === invoiceData.invoiceCode &&
          history.invoiceNumber === invoiceData.invoiceNumber) {
        duplicates.push({
          type: '完全重复',
          invoiceCode: history.invoiceCode,
          invoiceNumber: history.invoiceNumber,
          date: history.date
        });
      }
    }
    
    // 查找相似发票（同销售方+同金额+同日期）
    for (const history of historyData) {
      if (history.seller?.taxNumber === invoiceData.seller?.taxNumber &&
          history.total?.amount === invoiceData.total?.amount &&
          history.date === invoiceData.date) {
        // 检查是否已存在完全重复
        const isFullDuplicate = duplicates.some(d => 
          d.invoiceCode === history.invoiceCode && 
          d.invoiceNumber === history.invoiceNumber
        );
        
        if (!isFullDuplicate) {
          duplicates.push({
            type: '疑似重复',
            invoiceCode: history.invoiceCode,
            invoiceNumber: history.invoiceNumber,
            date: history.date
          });
        }
      }
    }
    
    return {
      ok: duplicates.length === 0,
      duplicates
    };
  }

  /**
   * 发票状态查验
   * @param {Object} invoiceData - 发票数据
   * @returns {Object} 查验结果
   */
  static verifyStatus(invoiceData) {
    const status = {
      status: '正常',
      statusDesc: '',
      warnings: []
    };
    
    // 检查是否作废发票
    const text = invoiceData.rawText || '';
    if (/作废|红冲|红字/.test(text)) {
      status.status = '异常';
      status.statusDesc = '发票已作废或红冲';
      status.warnings.push('发票已作废或红冲');
    }
    
    // 检查日期有效性
    const dateCheck = this.checkDate(invoiceData.date);
    if (!dateCheck.ok) {
      status.status = '异常';
      status.statusDesc = '发票日期异常';
      status.warnings.push(...dateCheck.errors);
    }
    
    return status;
  }

  /**
   * 税号一致性查验
   * @param {Object} invoiceData - 发票数据
   * @param {Object} expectedData - 期望数据
   * @returns {Object} 查验结果
   */
  static verifyTaxNumber(invoiceData, expectedData) {
    const errors = [];
    
    // 校验销售方税号
    if (expectedData.sellerTaxNumber) {
      if (invoiceData.seller?.taxNumber !== expectedData.sellerTaxNumber) {
        errors.push(`销售方税号不一致：发票=${invoiceData.seller?.taxNumber}，期望=${expectedData.sellerTaxNumber}`);
      }
    }
    
    // 校验购买方税号
    if (expectedData.buyerTaxNumber) {
      if (invoiceData.buyer?.taxNumber !== expectedData.buyerTaxNumber) {
        errors.push(`购买方税号不一致：发票=${invoiceData.buyer?.taxNumber}，期望=${expectedData.buyerTaxNumber}`);
      }
    }
    
    return {
      ok: errors.length === 0,
      errors
    };
  }

  /**
   * 金额一致性查验
   * @param {Object} invoiceData - 发票数据
   * @param {Object} expectedData - 期望数据
   * @returns {Object} 查验结果
   */
  static verifyAmount(invoiceData, expectedData) {
    const errors = [];
    
    const total = invoiceData.total || {};
    
    // 校验合计金额
    if (expectedData.amount !== undefined) {
      const diff = Math.abs(parseFloat(total.amount || 0) - parseFloat(expectedData.amount));
      if (diff > 0.01) {
        errors.push(`合计金额不一致：发票=${total.amount}，期望=${expectedData.amount}`);
      }
    }
    
    // 校验税额
    if (expectedData.taxAmount !== undefined) {
      const diff = Math.abs(parseFloat(total.taxAmount || 0) - parseFloat(expectedData.taxAmount));
      if (diff > 0.01) {
        errors.push(`税额不一致：发票=${total.taxAmount}，期望=${expectedData.taxAmount}`);
      }
    }
    
    // 校验价税合计
    if (expectedData.totalAmount !== undefined) {
      const diff = Math.abs(parseFloat(total.totalAmount || 0) - parseFloat(expectedData.totalAmount));
      if (diff > 0.01) {
        errors.push(`价税合计不一致：发票=${total.totalAmount}，期望=${expectedData.totalAmount}`);
      }
    }
    
    return {
      ok: errors.length === 0,
      errors
    };
  }

  /**
   * 日期合理性查验
   * @param {Object} invoiceData - 发票数据
   * @returns {Object} 查验结果
   */
  static verifyDate(invoiceData) {
    const errors = [];
    const warnings = [];
    
    const date = invoiceData.date;
    if (!date) {
      errors.push('开票日期缺失');
      return { ok: false, errors, warnings };
    }
    
    // 1. 日期格式校验
    const dateObj = this.parseDate(date);
    if (!dateObj) {
      errors.push('日期格式不正确');
      return { ok: false, errors, warnings };
    }
    
    // 2. 不能晚于当前日期
    const now = new Date();
    if (dateObj > now) {
      errors.push('开票日期不能晚于当前日期');
    }
    
    // 3. 有效期检查（360天）
    const diffDays = Math.floor((now - dateObj) / (1000 * 60 * 60 * 24));
    if (diffDays > 360) {
      warnings.push(`发票已超过360天有效期（${diffDays}天）`);
    }
    
    // 4. 跨年度检查
    if (dateObj.getFullYear() !== now.getFullYear()) {
      warnings.push('发票跨年度');
    }
    
    return {
      ok: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * 商品信息一致性查验
   * @param {Object} invoiceData - 发票数据
   * @param {Object} expectedData - 期望数据
   * @returns {Object} 查验结果
   */
  static verifyItem(invoiceData, expectedData) {
    const errors = [];
    
    if (!expectedData.items || expectedData.items.length === 0) {
      return { ok: true, errors };
    }
    
    const invoiceItems = invoiceData.items || [];
    
    // 校验商品数量
    if (invoiceItems.length !== expectedData.items.length) {
      errors.push(`商品数量不一致：发票=${invoiceItems.length}，期望=${expectedData.items.length}`);
    }
    
    // 校验商品明细
    for (let i = 0; i < expectedData.items.length; i++) {
      const expected = expectedData.items[i];
      const actual = invoiceItems[i];
      
      if (!actual) {
        errors.push(`商品${i+1}缺失`);
        continue;
      }
      
      // 校验商品名称
      if (expected.name && !actual.name.includes(expected.name)) {
        errors.push(`商品${i+1}名称不一致：发票=${actual.name}，期望=${expected.name}`);
      }
      
      // 校验金额
      if (expected.amount !== undefined) {
        const diff = Math.abs(parseFloat(actual.amount || 0) - parseFloat(expected.amount));
        if (diff > 0.01) {
          errors.push(`商品${i+1}金额不一致：发票=${actual.amount}，期望=${expected.amount}`);
        }
      }
    }
    
    return {
      ok: errors.length === 0,
      errors
    };
  }

  /**
   * 日期检查
   */
  static checkDate(date) {
    const errors = [];
    
    if (!/^\d{4}[-年]\d{1,2}[-月]\d{1,2}日?$/.test(date)) {
      errors.push('日期格式不正确');
      return { ok: false, errors };
    }
    
    const dateObj = this.parseDate(date);
    if (!dateObj) {
      errors.push('日期解析失败');
      return { ok: false, errors };
    }
    
    const now = new Date();
    if (dateObj > now) {
      errors.push('开票日期不能晚于当前日期');
    }
    
    return { ok: errors.length === 0, errors };
  }

  /**
   * 金额逻辑检查
   */
  static checkAmountLogic(total) {
    const errors = [];
    
    const amount = parseFloat(total.amount || 0);
    const taxAmount = parseFloat(total.taxAmount || 0);
    const totalAmount = parseFloat(total.totalAmount || 0);
    
    // 价税合计 = 合计 + 税额
    const expectedTotal = amount + taxAmount;
    if (Math.abs(expectedTotal - totalAmount) > 0.01) {
      errors.push(`金额逻辑错误：合计(${amount}) + 税额(${taxAmount}) ≠ 价税合计(${totalAmount})`);
    }
    
    return { ok: errors.length === 0, errors };
  }

  /**
   * 解析日期
   */
  static parseDate(dateStr) {
    const normalized = dateStr.replace(/年|月/g, '-').replace(/日/g, '');
    const parts = normalized.split('-');
    
    if (parts.length >= 3) {
      return new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
    }
    
    return null;
  }
}

module.exports = { InvoiceVerifier };
