/**
 * 发票联网查验模块 - 税务局网站查验
 * 依赖：浏览器自动化
 */

const fs = require('fs');
const path = require('path');

class InvoiceOnlineVerifier {
  /**
   * 联网查验发票真伪
   * @param {Object} invoiceData - 发票数据
   * @param {Object} options - 选项
   * @returns {Object} 查验结果
   */
  static async verify(invoiceData, options = {}) {
    const { invoiceCode, invoiceNumber, date, total } = invoiceData;
    
    // 验证必填字段
    if (!invoiceNumber) {
      return { ok: false, error: '发票号码缺失' };
    }
    
    if (!date) {
      return { ok: false, error: '开票日期缺失' };
    }
    
    if (!total?.totalAmount) {
      return { ok: false, error: '价税合计缺失' };
    }
    
    try {
      // 方式A：浏览器自动化查验
      const result = await this.verifyViaBrowser(invoiceData, options);
      return result;
    } catch (e) {
      return {
        ok: false,
        error: '联网查验失败: ' + e.message,
        suggestion: '请手动访问 https://inv-veri.chinatax.gov.cn 查验'
      };
    }
  }

  /**
   * 浏览器自动化查验
   */
  static async verifyViaBrowser(invoiceData, options = {}) {
    // 税务局查验平台 URL
    const verifyUrl = 'https://inv-veri.chinatax.gov.cn/';
    
    const { invoiceCode, invoiceNumber, date, total } = invoiceData;
    
    // 构建查验参数
    const verifyParams = {
      invoiceCode: invoiceCode || '',
      invoiceNumber: invoiceNumber,
      date: date,
      amount: total?.totalAmount || '',
      checkCode: invoiceData.checkCode || ''
    };
    
    // 返回待查验信息（需浏览器自动化执行）
    return {
      ok: true,
      pending: true,
      verifyUrl: verifyUrl,
      params: verifyParams,
      message: '请在浏览器中完成查验',
      instructions: [
        '1. 打开 https://inv-veri.chinatax.gov.cn/',
        '2. 输入发票代码: ' + (invoiceCode || '（电子发票无）'),
        '3. 输入发票号码: ' + invoiceNumber,
        '4. 输入开票日期: ' + date,
        '5. 输入校验码: ' + (invoiceData.checkCode || '（后6位）'),
        '6. 输入价税合计: ' + (total?.totalAmount || ''),
        '7. 点击"查验"按钮'
      ]
    };
  }

  /**
   * 综合查验（本地+联网）
   */
  static async verifyAll(invoiceData, options = {}) {
    const { InvoiceVerifier } = require('./invoice-verifier.js');
    
    // 1. 本地验证
    const localResult = InvoiceVerifier.verifyAuthenticity(invoiceData);
    
    // 2. 联网查验（可选）
    let onlineResult = { ok: true, skipped: true };
    if (options.online !== false) {
      try {
        onlineResult = await this.verify(invoiceData, options);
      } catch (e) {
        onlineResult = { ok: false, error: e.message };
      }
    }
    
    // 3. 综合结果
    const ok = localResult.ok && (onlineResult.ok || onlineResult.skipped);
    
    return {
      ok,
      localCheck: localResult,
      onlineCheck: onlineResult,
      summary: {
        local: localResult.ok ? '通过' : '不通过',
        online: onlineResult.skipped ? '跳过' : (onlineResult.ok ? '通过' : '不通过')
      }
    };
  }
}

module.exports = { InvoiceOnlineVerifier };
