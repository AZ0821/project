/**
 * 发票识别引擎 - 扩展识别模块
 * 支持：商品明细 / 金额汇总 / 电子发票 / 扫描件 / 批量识别
 */

const fs = require('fs');
const path = require('path');

class InvoiceEngineExtended {
  /**
   * 识别商品明细
   * @param {string} text - 发票文本
   * @returns {Array} 商品明细数组
   */
  static extractItems(text) {
    const items = [];
    const lines = text.split('\n');
    
    // 商品明细区域开始/结束标记
    let inItemArea = false;
    let itemStartPatterns = [
      /货物或应税劳务.*名称/,
      /商品.*名称.*规格/,
      /项目.*名称.*规格/
    ];
    let itemEndPatterns = [
      /合计/,
      /价税合计/,
      /小写/,
      /备注/
    ];
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      
      // 检查是否进入商品区域
      for (const p of itemStartPatterns) {
        if (p.test(line)) {
          inItemArea = true;
          continue;
        }
      }
      
      // 检查是否离开商品区域
      for (const p of itemEndPatterns) {
        if (p.test(line)) {
          inItemArea = false;
          break;
        }
      }
      
      if (!inItemArea) continue;
      
      // 解析商品行
      const item = this.parseItemLine(line);
      if (item) {
        items.push(item);
      }
    }
    
    // 如果未找到商品区域，尝试直接解析
    if (items.length === 0) {
      for (const line of lines) {
        const item = this.parseItemLine(line.trim());
        if (item) {
          items.push(item);
        }
      }
    }
    
    return items;
  }

  /**
   * 解析单行商品信息
   */
  static parseItemLine(line) {
    // 匹配模式：名称 规格 单位 数量 单价 金额 税率 税额
    const patterns = [
      // 完整格式
      /(.+?)\s+([\d.]+)\s*[*×x]\s*([\d.]+)\s*=\s*([\d.]+)/,
      // 简化格式：名称 数量 单价 金额
      /([^\d]+?)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/,
      // 带税率
      /(.+?)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)%\s+([\d.]+)/
    ];
    
    for (const p of patterns) {
      const m = line.match(p);
      if (m) {
        return {
          name: m[1].trim(),
          quantity: m[2] || '',
          price: m[3] || '',
          amount: m[4] || '',
          taxRate: m[5] || '',
          taxAmount: m[6] || ''
        };
      }
    }
    
    return null;
  }

  /**
   * 识别金额汇总（增强版）
   */
  static extractTotalEnhanced(text) {
    const total = {
      amount: '',
      taxAmount: '',
      totalAmount: '',
      totalAmountCN: '',
      items: []
    };
    
    // 提取合计金额
    const amountPatterns = [
      /合计\s*金额\s*[:：]?\s*([\d,]+\.?\d*)/,
      /金额合计\s*[:：]?\s*([\d,]+\.?\d*)/,
      /合\s*计.*?([\d,]+\.?\d*)\s*([\d,]+\.?\d*)/
    ];
    
    for (const p of amountPatterns) {
      const m = text.match(p);
      if (m) {
        total.amount = m[1].replace(/,/g, '');
        if (m[2]) total.taxAmount = m[2].replace(/,/g, '');
        break;
      }
    }
    
    // 提取税额
    const taxPatterns = [
      /合计\s*税额\s*[:：]?\s*([\d,]+\.?\d*)/,
      /税额合计\s*[:：]?\s*([\d,]+\.?\d*)/
    ];
    
    for (const p of taxPatterns) {
      const m = text.match(p);
      if (m) {
        total.taxAmount = m[1].replace(/,/g, '');
        break;
      }
    }
    
    // 提取价税合计
    const totalPatterns = [
      /价税合计\s*[:：]?\s*([\d,]+\.?\d*)/,
      /价税合计.*?\(小写\)\s*[:：]?\s*([\d,]+\.?\d*)/,
      /价税合计.*?（小写）\s*[:：]?\s*([\d,]+\.?\d*)/
    ];
    
    for (const p of totalPatterns) {
      const m = text.match(p);
      if (m) {
        total.totalAmount = m[1].replace(/,/g, '');
        break;
      }
    }
    
    // 提取价税合计（大写）
    const cnPatterns = [
      /价税合计.*?\(大写\)\s*[:：]?\s*([^\n]+)/,
      /价税合计.*?（大写）\s*[:：]?\s*([^\n]+)/
    ];
    
    for (const p of cnPatterns) {
      const m = text.match(p);
      if (m) {
        total.totalAmountCN = m[1].trim();
        break;
      }
    }
    
    return total;
  }

  /**
   * 识别电子发票（PDF/OFD）
   */
  static async readElectronic(filePath) {
    try {
      const ext = path.extname(filePath).toLowerCase();
      
      if (ext === '.pdf') {
        return this.readPdfEnhanced(filePath);
      } else if (ext === '.ofd') {
        return this.readOfd(filePath);
      } else {
        return { ok: false, error: '不支持的电子发票格式: ' + ext };
      }
    } catch (e) {
      return { ok: false, error: '电子发票识别异常: ' + e.message };
    }
  }

  /**
   * PDF 电子发票识别（增强版）
   */
  static async readPdfEnhanced(filePath) {
    try {
      const { PdfEngine } = require('./pdf-engine.js');
      const result = await PdfEngine.readText(filePath);
      
      if (!result.ok) {
        return { ok: false, error: 'PDF 读取失败: ' + result.error };
      }
      
      const text = result.text || '';
      if (!text.trim()) {
        return { ok: false, error: 'PDF 无文本层' };
      }
      
      return this.parseTextEnhanced(text);
    } catch (e) {
      return { ok: false, error: 'PDF 识别异常: ' + e.message };
    }
  }

  /**
   * OFD 电子发票识别
   */
  static async readOfd(filePath) {
    // OFD 格式需要专用解析器，暂不支持
    return { ok: false, error: 'OFD 格式暂不支持，请转换为 PDF 或图片' };
  }

  /**
   * 扫描件识别（增强版）
   */
  static async readScan(filePath) {
    try {
      // 1. OCR 识别
      const ocrResult = await this.ocrEnhanced(filePath);
      if (!ocrResult.ok) {
        return { ok: false, error: 'OCR 识别失败: ' + ocrResult.error };
      }
      
      // 2. 结构化解析
      return this.parseTextEnhanced(ocrResult.text);
    } catch (e) {
      return { ok: false, error: '扫描件识别异常: ' + e.message };
    }
  }

  /**
   * OCR 识别（增强版）
   */
  static async ocrEnhanced(filePath) {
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
          timeout: 60000,
          maxBuffer: 1024 * 1024 * 10
        });
        
        resolve({ ok: true, text: result });
      } catch (e) {
        resolve({ ok: false, error: e.message });
      }
    });
  }

  /**
   * 解析发票文本（增强版）
   */
  static parseTextEnhanced(text) {
    const data = {
      ok: true,
      // 基础信息
      invoiceCode: this.extractInvoiceCode(text),
      invoiceNumber: this.extractInvoiceNumber(text),
      date: this.extractDate(text),
      // 销售方
      seller: this.extractSellerEnhanced(text),
      // 购买方
      buyer: this.extractBuyerEnhanced(text),
      // 商品明细
      items: this.extractItems(text),
      // 金额
      total: this.extractTotalEnhanced(text),
      // 备注
      remark: this.extractRemark(text),
      // 校验码
      checkCode: this.extractCheckCode(text),
      // 机器编号
      machineCode: this.extractMachineCode(text),
      // 原始文本
      rawText: text
    };
    
    return data;
  }

  /**
   * 提取销售方信息（增强版）
   */
  static extractSellerEnhanced(text) {
    return {
      name: this.extractField(text, 
        /销售方[：:]?\s*名称[：:]?\s*([^\n]+)/,
        /销\s*售\s*方[：:]?\s*名\s*称[：:]?\s*([^\n]+)/,
        /名\s*称[：:]?\s*([^\n]+)/
      ),
      taxNumber: this.extractField(text,
        /销售方[：:]?\s*纳税人识别号[：:]?\s*([^\n]+)/,
        /销\s*售\s*方[：:]?\s*纳税人识别号[：:]?\s*([^\n]+)/,
        /纳税人识别号[：:]?\s*([0-9A-Z]+)/
      ),
      address: this.extractField(text,
        /销售方[：:]?\s*地址[：:]?\s*([^\n]+)/,
        /销\s*售\s*方[：:]?\s*地\s*址[：:]?\s*([^\n]+)/,
        /地\s*址[：:]?\s*([^\n]+)/
      ),
      phone: this.extractField(text,
        /销售方[：:]?\s*电话[：:]?\s*([^\n]+)/,
        /销\s*售\s*方[：:]?\s*电\s*话[：:]?\s*([^\n]+)/,
        /电\s*话[：:]?\s*([^\n]+)/
      ),
      bank: this.extractField(text,
        /销售方[：:]?\s*开户行[：:]?\s*([^\n]+)/,
        /销\s*售\s*方[：:]?\s*开户行[：:]?\s*([^\n]+)/,
        /开户行[：:]?\s*([^\n]+)/
      ),
      account: this.extractField(text,
        /销售方[：:]?\s*账号[：:]?\s*([^\n]+)/,
        /销\s*售\s*方[：:]?\s*账\s*号[：:]?\s*([^\n]+)/,
        /账\s*号[：:]?\s*([^\n]+)/
      )
    };
  }

  /**
   * 提取购买方信息（增强版）
   */
  static extractBuyerEnhanced(text) {
    return {
      name: this.extractField(text,
        /购买方[：:]?\s*名称[：:]?\s*([^\n]+)/,
        /购\s*买\s*方[：:]?\s*名\s*称[：:]?\s*([^\n]+)/
      ),
      taxNumber: this.extractField(text,
        /购买方[：:]?\s*纳税人识别号[：:]?\s*([^\n]+)/,
        /购\s*买\s*方[：:]?\s*纳税人识别号[：:]?\s*([^\n]+)/
      ),
      address: this.extractField(text,
        /购买方[：:]?\s*地址[：:]?\s*([^\n]+)/,
        /购\s*买\s*方[：:]?\s*地\s*址[：:]?\s*([^\n]+)/
      ),
      phone: this.extractField(text,
        /购买方[：:]?\s*电话[：:]?\s*([^\n]+)/,
        /购\s*买\s*方[：:]?\s*电\s*话[：:]?\s*([^\n]+)/
      ),
      bank: this.extractField(text,
        /购买方[：:]?\s*开户行[：:]?\s*([^\n]+)/,
        /购\s*买\s*方[：:]?\s*开户行[：:]?\s*([^\n]+)/
      ),
      account: this.extractField(text,
        /购买方[：:]?\s*账号[：:]?\s*([^\n]+)/,
        /购\s*买\s*方[：:]?\s*账\s*号[：:]?\s*([^\n]+)/
      )
    };
  }

  /**
   * 提取校验码
   */
  static extractCheckCode(text) {
    return this.extractField(text,
      /校验码[：:]?\s*([0-9\s]+)/,
      /校\s*验\s*码[：:]?\s*([0-9\s]+)/
    );
  }

  /**
   * 提取机器编号
   */
  static extractMachineCode(text) {
    return this.extractField(text,
      /机器编号[：:]?\s*([0-9]+)/,
      /机\s*器\s*编\s*号[：:]?\s*([0-9]+)/
    );
  }

  /**
   * 提取发票代码
   */
  static extractInvoiceCode(text) {
    const patterns = [
      /发票代码[：:]?\s*(\d{10,12})/,
      /发\s*票\s*代\s*码[：:]?\s*(\d{10,12})/,
      /(\d{12})\s*发票代码/,
      /(\d{10})\s*发票代码/
    ];
    
    for (const p of patterns) {
      const m = text.match(p);
      if (m) return m[1];
    }
    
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
      /发票号码[：:]?\s*(\d{8})/,
      /发\s*票\s*号\s*码[：:]?\s*(\d{8})/,
      /发票号码[：:]?\s*(\d{20})/,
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
      /开票日期[：:]?\s*(\d{4}[-年]\d{1,2}[-月]\d{1,2}日?)/,
      /开\s*票\s*日\s*期[：:]?\s*(\d{4}[-年]\d{1,2}[-月]\d{1,2}日?)/,
      /(\d{4}-\d{2}-\d{2})/,
      /(\d{4}年\d{1,2}月\d{1,2}日)/
    ];
    
    for (const p of patterns) {
      const m = text.match(p);
      if (m) {
        let date = m[1].replace(/年|月/g, '-').replace(/日/g, '');
        return date;
      }
    }
    
    return '';
  }

  /**
   * 提取备注
   */
  static extractRemark(text) {
    return this.extractField(text, /备注[：:]?\s*([^\n]+)/, /备\s*注[：:]?\s*([^\n]+)/);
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
   * 批量识别
   * @param {Array} filePaths - 文件路径数组
   * @returns {Array} 识别结果数组
   */
  static async batchRead(filePaths) {
    const results = [];
    
    for (const filePath of filePaths) {
      try {
        const result = await this.read(filePath);
        results.push({
          file: filePath,
          ok: result.ok,
          data: result.ok ? result : null,
          error: result.ok ? null : result.error
        });
      } catch (e) {
        results.push({
          file: filePath,
          ok: false,
          data: null,
          error: e.message
        });
      }
    }
    
    return results;
  }

  /**
   * 读取发票（自动识别格式）
   */
  static async read(filePath) {
    if (!fs.existsSync(filePath)) {
      return { ok: false, error: '文件不存在: ' + filePath };
    }
    
    const ext = path.extname(filePath).toLowerCase();
    
    if (ext === '.pdf' || ext === '.ofd') {
      return this.readElectronic(filePath);
    } else if (['.jpg', '.jpeg', '.png', '.bmp', '.tiff', '.tif'].includes(ext)) {
      return this.readScan(filePath);
    } else {
      return { ok: false, error: '不支持的文件格式: ' + ext };
    }
  }
}

module.exports = { InvoiceEngineExtended };
