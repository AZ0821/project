/**
 * 发票识别引擎 - 纯 CPU 混合识别方案
 * 支持：电子发票 PDF / 扫描件图片 / 拍照图片
 * 依赖：PdfEngine / RapidOCR / OpenCV / LlmEngine
 */

const fs = require('fs');
const path = require('path');

// 发票类型定义
const INVOICE_TYPES = {
  '01': { name: '增值税专用发票', codeLength: 10, numLength: 8 },
  '02': { name: '增值税普通发票', codeLength: 10, numLength: 8 },
  '10': { name: '电子发票（普通）', codeLength: 12, numLength: 8 },
  '11': { name: '电子发票（专用）', codeLength: 12, numLength: 8 },
  '03': { name: '机动车销售发票', codeLength: 12, numLength: 8 },
  '04': { name: '二手车销售发票', codeLength: 12, numLength: 8 },
  '07': { name: '通行费发票', codeLength: 12, numLength: 8 }
};

// 税率规则
const TAX_RATES = {
  general: [0.13, 0.09, 0.06, 0],
  smallScale: [0.03, 0.05],
  exempt: 0
};

// 校验规则
const VALIDATION_RULES = {
  invoiceCode: /^[\d]{10,12}$/,
  invoiceNumber: /^[\d]{8}$/,
  date: /^\d{4}[-年]\d{1,2}[-月]\d{1,2}日?$/,
  taxNumber: /^[0-9A-Z]{15,20}$/,
  amount: /^\d+(\.\d{1,2})?$/
};

class InvoiceEngine {
  /**
   * 读取发票（自动识别格式）
   * @param {string} filePath - 发票文件路径
   * @returns {Object} 发票结构化数据
   */
  static async read(filePath) {
    if (!fs.existsSync(filePath)) {
      return { ok: false, error: '文件不存在: ' + filePath };
    }
    
    const ext = path.extname(filePath).toLowerCase();
    
    if (ext === '.pdf') {
      return this.readPdf(filePath);
    } else if (['.jpg', '.jpeg', '.png', '.bmp', '.tiff', '.tif'].includes(ext)) {
      return this.readImage(filePath);
    } else {
      return { ok: false, error: '不支持的文件格式: ' + ext };
    }
  }

  /**
   * PDF 电子发票识别
   * @param {string} filePath - PDF 文件路径
   * @returns {Object} 发票结构化数据
   */
  static async readPdf(filePath) {
    try {
      const { PdfEngine } = require('./pdf-engine.js');
      const result = await PdfEngine.readText(filePath);
      
      if (!result.ok) {
        return { ok: false, error: 'PDF 读取失败: ' + result.error };
      }
      
      const text = result.text || '';
      if (!text.trim()) {
        return { ok: false, error: 'PDF 无文本层，可能是扫描件，请使用图片识别' };
      }
      
      return this.parseText(text);
    } catch (e) {
      return { ok: false, error: 'PDF 识别异常: ' + e.message };
    }
  }

  /**
   * 图片发票识别（OCR）
   * @param {string} filePath - 图片文件路径
   * @returns {Object} 发票结构化数据
   */
  static async readImage(filePath) {
    try {
      // 1. 图像预处理 + OCR 识别
      const ocrResult = await this.ocr(filePath);
      if (!ocrResult.ok) {
        return { ok: false, error: 'OCR 识别失败: ' + ocrResult.error };
      }
      
      // 2. 结构化解析
      return this.parseText(ocrResult.text);
    } catch (e) {
      return { ok: false, error: '图片识别异常: ' + e.message };
    }
  }

  /**
   * OCR 识别（调用 Python 脚本）
   * @param {string} filePath - 图片文件路径
   * @returns {Object} OCR 识别结果
   */
  static async ocr(filePath) {
    return new Promise((resolve) => {
      try {
        const { execSync } = require('child_process');
        const pythonPath = path.join(__dirname, 'python-embed', 'python.exe');
        const scriptPath = path.join(__dirname, 'python-embed', 'invoice_ocr.py');
        
        if (!fs.existsSync(pythonPath)) {
          resolve({ ok: false, error: 'Python 环境不存在' });
          return;
        }
        
        if (!fs.existsSync(scriptPath)) {
          resolve({ ok: false, error: 'OCR 脚本不存在' });
          return;
        }
        
        const result = execSync(`"${pythonPath}" "${scriptPath}" "${filePath}"`, {
          encoding: 'utf8',
          timeout: 30000
        });
        
        resolve({ ok: true, text: result });
      } catch (e) {
        resolve({ ok: false, error: e.message });
      }
    });
  }

  /**
   * 解析发票文本
   * @param {string} text - 发票文本内容
   * @returns {Object} 发票结构化数据
   */
  
  /**
   * 预处理文本 - 按字段标签分割
   */
  static preprocessText(text) {
    if (!text) return '';
    
    // 常见字段标签
    const labels = [
      '发票代码', '发票号码', '开票日期',
      '购买方信息', '销售方信息',
      '统一社会信用代码/纳税人识别号', '纳税人识别号',
      '名称', '地址', '电话', '开户行', '账号',
      '项目名称', '规格型号', '单位', '数量', '单价', '金额', '税率', '税额',
      '合计', '价税合计', '备注', '开票人', '校验码', '机器编号'
    ];
    
    let processed = text;
    
    // 在字段标签前插入换行符
    for (const label of labels) {
      const regex = new RegExp('(?!^)(' + label + ')', 'g');
      processed = processed.replace(regex, '\n$1');
    }
    
    return processed;
  }

  
  /**
   * 解析非结构化发票文本（电子发票常见格式）
   */
  static parseUnstructuredText(text) {
    const data = {
      invoiceCode: '',
      invoiceNumber: '',
      date: '',
      seller: { name: '', taxNumber: '' },
      buyer: { name: '', taxNumber: '' },
      total: { amount: '', taxAmount: '', totalAmount: '' },
      items: [],
      rawText: text
    };
    
    // 提取发票号码（2637开头的20位数字）
    const invoiceMatch = text.match(/(2637\d{16})/);
    if (invoiceMatch) data.invoiceNumber = invoiceMatch[1];
    
    // 提取日期
    const dateMatch = text.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
    if (dateMatch) {
      data.date = dateMatch[1] + '-' + dateMatch[2].padStart(2, '0') + '-' + dateMatch[3].padStart(2, '0');
    }
    
    // 提取税号（18位，91开头）
    const taxNumbers = text.match(/91[0-9A-Z]{16}(?![0-9A-Z])/g) || [];
    if (taxNumbers.length >= 1) data.seller.taxNumber = taxNumbers[1].replace(/Y$/, "");
    if (taxNumbers.length >= 2) data.buyer.taxNumber = taxNumbers[0].replace(/Y$/, "");
    
    // 提取公司名称（从日期后开始，以"公司"结尾）
    const afterDate = text.indexOf('日');
    const afterDateText = afterDate > 0 ? text.substring(afterDate + 1) : text;
    const companyNames = afterDateText.match(/([\u4e00-\u9fa5]+(?:科技|能源|电子|信息|贸易|工程|工业|产业|发展|投资|管理|运营)?有限公司)/g) || [];
    // 清理名称中的日期前缀（如"日"）
    const cleanNames = companyNames.map(n => n.replace(/^[\u4e00-\u9fa5]?[\u4e00-\u9fa5]?[\u4e00-\u9fa5]?日/, ''));
    if (cleanNames.length >= 1) data.seller.name = cleanNames[1];
    if (cleanNames.length >= 2) data.buyer.name = cleanNames[0];
    
    // 提取金额（¥符号后面的数字）
    const amounts = text.match(/¥([\d.]+)/g) || [];
    const amountValues = amounts.map(a => a.replace('¥', ''));
    if (amountValues.length >= 1) data.total.amount = amountValues[0];
    if (amountValues.length >= 2) data.total.taxAmount = amountValues[1];
    if (amountValues.length >= 3) data.total.totalAmount = amountValues[2];
    
    // 提取税率
    const taxRateMatch = text.match(/(\d+)%/);
    const taxRate = taxRateMatch ? taxRateMatch[1] + '%' : '';
    
    // 提取商品名称和开票人（格式：开票人*商品名称）
    const itemMatch = text.match(/([\u4e00-\u9fa5*]+)\s*\d+%/);
    if (itemMatch) {
      const itemText = itemMatch[1];
      // 分离开票人和商品名称（格式：开票人*商品名称 或 开票人*商品*规格）
      const parts = itemText.split('*');
      let issuer = '';
      let itemName = itemText;
      
      if (parts.length >= 2) {
        issuer = parts[0];
        itemName = parts.slice(1).join('*');
      }
      
      data.issuer = issuer;
      data.items.push({
        name: itemName,
        quantity: '',
        price: '',
        amount: data.total.amount || '',
        taxRate: taxRate,
        taxAmount: data.total.taxAmount || ''
      });
    }
    
    return data;
  }

  static parseText(text) {
    // 先尝试非结构化解析
    const unstructured = this.parseUnstructuredText(text);
    if (unstructured.seller.name || unstructured.buyer.name) {
      return { ok: true, ...unstructured };
    }
    
    text = this.preprocessText(text);
    const data = {
      ok: true,
      // 基础信息
      invoiceCode: this.extractInvoiceCode(text),
      invoiceNumber: this.extractInvoiceNumber(text),
      date: this.extractDate(text),
      // 销售方
      seller: this.extractSeller(text),
      // 购买方
      buyer: this.extractBuyer(text),
      // 商品明细
      items: this.extractItems(text),
      // 金额
      total: this.extractTotal(text),
      // 备注
      remark: this.extractRemark(text),
      // 原始文本
      rawText: text
    };
    
    return data;
  }

  /**
   * 提取发票代码
   */
  static extractInvoiceCode(text) {
    // 发票代码：10-12位数字
    const patterns = [
      /发票代码[：:]\s*(\d{10,12})/,
      /(\d{12})\s*发票代码/,
      /(\d{10})\s*发票代码/
    ];
    
    for (const p of patterns) {
      const m = text.match(p);
      if (m) return m[1];
    }
    
    // 尝试提取独立的10-12位数字
    const codes = text.match(/\b(\d{10,12})\b/g);
    if (codes && codes.length > 0) {
      return codes[0];
    }
    
    return '';
  }

  /**
   * 提取发票号码
   */
  static extractInvoiceNumber(text) {
    const patterns = [
      /发票号码[：:]\s*(\d{8})/,
      /发票号码[：:]\s*(\d{20})/,
      /(\d{8})\s*发票号码/
    ];
    
    for (const p of patterns) {
      const m = text.match(p);
      if (m) return m[1];
    }
    
    return '';
  }

  /**
   * 提取开票日期
   */
  static extractDate(text) {
    const patterns = [
      /开票日期[：:]\s*(\d{4}[-年]\d{1,2}[-月]\d{1,2}日?)/,
      /(\d{4}[-年]\d{1,2}[-月]\d{1,2}日?)\s*开票日期/,
      /(\d{4}-\d{2}-\d{2})/,
      /(\d{4}年\d{1,2}月\d{1,2}日)/
    ];
    
    for (const p of patterns) {
      const m = text.match(p);
      if (m) {
        // 标准化日期格式
        let date = m[1].replace(/年|月/g, '-').replace(/日/g, '');
        return date;
      }
    }
    
    return '';
  }

  /**
   * 提取销售方信息
   */
  static extractSeller(text) {
    return {
      name: this.extractField(text, /销售方[：:]?\s*名称[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|纳税人识别号|地址|电话|开户行|账号|合计|价税|$))/, /名\s*称[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|纳税人识别号|地址|电话|开户行|账号|合计|价税|$))/),
      taxNumber: this.extractField(text, /销售方[：:]?\s*纳税人识别号[：:]?\s*([0-9A-Z]+)(?=\s*(?:销售方|购买方|名称|地址|电话|开户行|账号|合计|价税|$))/, /纳税人识别号[：:]?\s*([0-9A-Z]+)(?=\s*(?:销售方|购买方|名称|地址|电话|开户行|账号|合计|价税|$))/),
      address: this.extractField(text, /销售方[：:]?\s*地址[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|名称|纳税人识别号|电话|开户行|账号|合计|价税|$))/),
      phone: this.extractField(text, /销售方[：:]?\s*电话[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|名称|纳税人识别号|地址|开户行|账号|合计|价税|$))/),
      bank: this.extractField(text, /销售方[：:]?\s*开户行[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|名称|纳税人识别号|地址|电话|账号|合计|价税|$))/),
      account: this.extractField(text, /销售方[：:]?\s*账号[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|名称|纳税人识别号|地址|电话|开户行|合计|价税|$))/)
    };
  }

  /**
   * 提取购买方信息
   */
  static extractBuyer(text) {
    return {
      name: this.extractField(text, /购买方[：:]?\s*名称[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|纳税人识别号|地址|电话|开户行|账号|合计|价税|$))/, /购\s*买\s*方[：:]?\s*名\s*称[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|纳税人识别号|地址|电话|开户行|账号|合计|价税|$))/),
      taxNumber: this.extractField(text, /购买方[：:]?\s*纳税人识别号[：:]?\s*([0-9A-Z]+)(?=\s*(?:销售方|购买方|名称|地址|电话|开户行|账号|合计|价税|$))/, /购\s*买\s*方[：:]?\s*纳税人识别号[：:]?\s*([0-9A-Z]+)(?=\s*(?:销售方|购买方|名称|地址|电话|开户行|账号|合计|价税|$))/),
      address: this.extractField(text, /购买方[：:]?\s*地址[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|名称|纳税人识别号|电话|开户行|账号|合计|价税|$))/),
      phone: this.extractField(text, /购买方[：:]?\s*电话[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|名称|纳税人识别号|地址|开户行|账号|合计|价税|$))/),
      bank: this.extractField(text, /购买方[：:]?\s*开户行[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|名称|纳税人识别号|地址|电话|账号|合计|价税|$))/),
      account: this.extractField(text, /购买方[：:]?\s*账号[：:]?\s*([^\n]+?)(?=\s*(?:销售方|购买方|名称|纳税人识别号|地址|电话|开户行|合计|价税|$))/)
    };
  }

  /**
   * 提取商品明细
   */
  static extractItems(text) {
    const items = [];
    
    // 查找商品明细区域
    const itemPatterns = [
      /货物或应税劳务、服务名称\s*规格型号\s*单位\s*数量\s*单价\s*金额\s*税率\s*税额/g,
      /商品名称\s*规格\s*数量\s*单价\s*金额/g
    ];
    
    // 简单解析：查找金额行
    const lines = text.split('\n');
    for (const line of lines) {
      // 匹配商品行（包含金额）
      const itemMatch = line.match(/([^\d]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
      if (itemMatch) {
        items.push({
          name: itemMatch[1].trim(),
          quantity: itemMatch[2],
          price: itemMatch[3],
          amount: itemMatch[4]
        });
      }
    }
    
    return items;
  }

  /**
   * 提取金额汇总
   */
  static extractTotal(text) {
    return {
      amount: this.extractField(text, /合计\s*金额\s*[:：]?\s*([\d.]+)/, /金额合计\s*[:：]?\s*([\d.]+)/, /合\s*计\s*金\s*额\s*[:：]?\s*([\d.]+)/),
      taxAmount: this.extractField(text, /合计\s*税额\s*[:：]?\s*([\d.]+)/, /税额合计\s*[:：]?\s*([\d.]+)/, /合\s*计\s*税\s*额\s*[:：]?\s*([\d.]+)/),
      totalAmount: this.extractField(text, /价税合计\s*[:：]?\s*([\d.]+)/, /价税合计.*?([\d.]+)/, /价\s*税\s*合\s*计\s*[:：]?\s*([\d.]+)/),
      totalAmountCN: this.extractField(text, /价税合计.*?\(([^)]+)\)/, /价税合计.*?（([^）]+)）/)
    };
  }

  /**
   * 提取备注
   */
  static extractRemark(text) {
    return this.extractField(text, /备注[：:]\s*([^\n]+)/);
  }

  /**
   * 通用字段提取
   */
  static extractField(text, ...patterns) {
    for (const p of patterns) {
      const m = text.match(p);
      if (m && m[1]) {
        return m[1].trim();
      }
    }
    return '';
  }

  /**
   * 校验发票数据
   * @param {Object} data - 发票数据
   * @returns {Object} 校验结果
   */
  static validate(data) {
    const errors = [];
    
    // 校验发票代码
    if (data.invoiceCode && !VALIDATION_RULES.invoiceCode.test(data.invoiceCode)) {
      errors.push('发票代码格式不正确');
    }
    
    // 校验发票号码
    if (data.invoiceNumber && !VALIDATION_RULES.invoiceNumber.test(data.invoiceNumber)) {
      errors.push('发票号码格式不正确');
    }
    
    // 校验日期
    if (data.date && !VALIDATION_RULES.date.test(data.date)) {
      errors.push('开票日期格式不正确');
    }
    
    // 校验税号
    if (data.seller.taxNumber && !VALIDATION_RULES.taxNumber.test(data.seller.taxNumber)) {
      errors.push('销售方税号格式不正确');
    }
    
    if (data.buyer.taxNumber && !VALIDATION_RULES.taxNumber.test(data.buyer.taxNumber)) {
      errors.push('购买方税号格式不正确');
    }
    
    // 校验金额
    const total = data.total || {};
    if (total.amount && !VALIDATION_RULES.amount.test(total.amount)) {
      errors.push('金额格式不正确');
    }
    
    return {
      ok: errors.length === 0,
      errors
    };
  }
}

module.exports = { InvoiceEngine, INVOICE_TYPES, TAX_RATES, VALIDATION_RULES };
