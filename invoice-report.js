/**
 * 发票审核报告生成模块 - HTML 报告生成
 * 依赖：invoice-auditor.js / invoice-analyzer.js / invoice-audit-log.js
 */

const fs = require('fs');
const path = require('path');

class InvoiceReport {
  /**
   * 生成审核报告（HTML）
   * @param {Object} auditResult - 审核结果
   * @param {Object} invoiceData - 发票数据
   * @param {Object} options - 选项
   * @returns {Object} 报告路径
   */
  static generateAuditReport(auditResult, invoiceData, options = {}) {
    const htmlPath = options.reportPath || path.join(
      options.outputDir || process.cwd(),
      `发票审核报告_${invoiceData.invoiceNumber || Date.now()}.html`
    );

    const html = this.buildAuditHtml(auditResult, invoiceData, options);
    fs.writeFileSync(htmlPath, html, 'utf8');

    return { ok: true, reportPath: htmlPath };
  }

  /**
   * 生成批量审核报告（HTML）
   * @param {Array} auditResults - 批量审核结果
   * @param {Object} options - 选项
   * @returns {Object} 报告路径
   */
  static generateBatchReport(auditResults, options = {}) {
    const htmlPath = options.reportPath || path.join(
      options.outputDir || process.cwd(),
      `发票批量审核报告_${Date.now()}.html`
    );

    const html = this.buildBatchHtml(auditResults, options);
    fs.writeFileSync(htmlPath, html, 'utf8');

    return { ok: true, reportPath: htmlPath };
  }

  /**
   * 生成分析报告（HTML）
   * @param {Object} analysisResult - 分析结果
   * @param {Object} options - 选项
   * @returns {Object} 报告路径
   */
  static generateAnalysisReport(analysisResult, options = {}) {
    const htmlPath = options.reportPath || path.join(
      options.outputDir || process.cwd(),
      `发票分析报告_${Date.now()}.html`
    );

    const html = this.buildAnalysisHtml(analysisResult, options);
    fs.writeFileSync(htmlPath, html, 'utf8');

    return { ok: true, reportPath: htmlPath };
  }

  /**
   * 构建审核报告 HTML
   */
  static buildAuditHtml(auditResult, invoiceData, options) {
    const _h = [];

    _h.push('<!DOCTYPE html><html lang="zh"><head><meta charset="UTF-8"><title>发票审核报告</title>');
    _h.push('<style>');
    _h.push('body{font-family:"Microsoft YaHei",sans-serif;margin:20px;background:#f5f5f5}');
    _h.push('.container{max-width:1000px;margin:0 auto;background:#fff;padding:30px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,0.1)}');
    _h.push('h1{color:#333;border-bottom:2px solid #0078d4;padding-bottom:10px}');
    _h.push('h2{color:#555;margin-top:20px;border-left:4px solid #0078d4;padding-left:10px}');
    _h.push('.section{margin:20px 0;padding:15px;background:#f9f9f9;border-radius:6px}');
    _h.push('.label{font-weight:bold;color:#555;min-width:120px;display:inline-block}');
    _h.push('.value{color:#333}');
    _h.push('.badge{display:inline-block;padding:4px 12px;border-radius:12px;font-size:12px;margin:2px}');
    _h.push('.badge-pass{background:#d4edda;color:#155724}');
    _h.push('.badge-warning{background:#fff3cd;color:#856404}');
    _h.push('.badge-error{background:#f8d7da;color:#721c24}');
    _h.push('.score{font-size:36px;font-weight:bold;text-align:center;padding:20px}');
    _h.push('.score-pass{color:#28a745}');
    _h.push('.score-warning{color:#ffc107}');
    _h.push('.score-error{color:#dc3545}');
    _h.push('table{width:100%;border-collapse:collapse;margin:10px 0}');
    _h.push('th,td{border:1px solid #ddd;padding:8px;text-align:left}');
    _h.push('th{background:#f2f2f2}');
    _h.push('.error{color:#dc3545}');
    _h.push('.warning{color:#ffc107}');
    _h.push('</style></head><body><div class="container">');

    // 标题
    _h.push('<h1>发票审核报告</h1>');

    // 评分
    const scoreClass = auditResult.score >= 80 ? 'score-pass' : (auditResult.score >= 60 ? 'score-warning' : 'score-error');
    _h.push(`<div class="score ${scoreClass}">审核评分：${auditResult.score}分</div>`);

    // 发票信息
    _h.push('<h2>发票信息</h2>');
    _h.push('<div class="section">');
    _h.push(`<p><span class="label">发票代码：</span><span class="value">${invoiceData.invoiceCode || '-'}</span></p>`);
    _h.push(`<p><span class="label">发票号码：</span><span class="value">${invoiceData.invoiceNumber || '-'}</span></p>`);
    _h.push(`<p><span class="label">开票日期：</span><span class="value">${invoiceData.date || '-'}</span></p>`);
    _h.push(`<p><span class="label">销售方：</span><span class="value">${invoiceData.seller?.name || '-'}</span></p>`);
    _h.push(`<p><span class="label">购买方：</span><span class="value">${invoiceData.buyer?.name || '-'}</span></p>`);
    _h.push(`<p><span class="label">金额：</span><span class="value">${invoiceData.total?.amount || '-'}</span></p>`);
    _h.push(`<p><span class="label">税额：</span><span class="value">${invoiceData.total?.taxAmount || '-'}</span></p>`);
    _h.push(`<p><span class="label">价税合计：</span><span class="value">${invoiceData.total?.totalAmount || '-'}</span></p>`);
    _h.push('</div>');

    // 审核结果
    _h.push('<h2>审核结果</h2>');
    _h.push('<div class="section">');
    const levelBadge = auditResult.level === 'pass' ? 'badge-pass' : (auditResult.level === 'warning' ? 'badge-warning' : 'badge-error');
    _h.push(`<p><span class="label">审核结论：</span><span class="badge ${levelBadge}">${auditResult.level === 'pass' ? '通过' : (auditResult.level === 'warning' ? '警告' : '不通过')}</span></p>`);
    _h.push('</div>');

    // 错误项
    if (auditResult.errors && auditResult.errors.length > 0) {
      _h.push('<h2>错误项</h2>');
      _h.push('<div class="section">');
      _h.push('<ul>');
      for (const error of auditResult.errors) {
        _h.push(`<li class="error">${error}</li>`);
      }
      _h.push('</ul>');
      _h.push('</div>');
    }

    // 警告项
    if (auditResult.warnings && auditResult.warnings.length > 0) {
      _h.push('<h2>警告项</h2>');
      _h.push('<div class="section">');
      _h.push('<ul>');
      for (const warning of auditResult.warnings) {
        _h.push(`<li class="warning">${warning}</li>`);
      }
      _h.push('</ul>');
      _h.push('</div>');
    }

    // 详细结果
    if (auditResult.details) {
      _h.push('<h2>详细审核结果</h2>');
      _h.push('<table>');
      _h.push('<tr><th>审核项</th><th>结果</th><th>说明</th></tr>');

      for (const [key, detail] of Object.entries(auditResult.details)) {
        const badgeClass = detail.ok ? 'badge-pass' : 'badge-error';
        const badgeText = detail.ok ? '通过' : '不通过';
        const desc = [...(detail.errors || []), ...(detail.warnings || [])].join('; ') || '-';
        _h.push(`<tr><td>${key}</td><td><span class="badge ${badgeClass}">${badgeText}</span></td><td>${desc}</td></tr>`);
      }

      _h.push('</table>');
    }

    _h.push('<div style="margin-top:20px;color:#999;font-size:12px;text-align:right">生成时间：' + new Date().toLocaleString('zh-CN') + '</div>');
    _h.push('</div></body></html>');

    return _h.join('');
  }

  /**
   * 构建批量审核报告 HTML
   */
  static buildBatchHtml(auditResults, options) {
    const _h = [];

    _h.push('<!DOCTYPE html><html lang="zh"><head><meta charset="UTF-8"><title>发票批量审核报告</title>');
    _h.push('<style>');
    _h.push('body{font-family:"Microsoft YaHei",sans-serif;margin:20px;background:#f5f5f5}');
    _h.push('.container{max-width:1200px;margin:0 auto;background:#fff;padding:30px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,0.1)}');
    _h.push('h1{color:#333;border-bottom:2px solid #0078d4;padding-bottom:10px}');
    _h.push('table{width:100%;border-collapse:collapse;margin:10px 0}');
    _h.push('th,td{border:1px solid #ddd;padding:8px;text-align:left}');
    _h.push('th{background:#f2f2f2}');
    _h.push('.badge{display:inline-block;padding:4px 12px;border-radius:12px;font-size:12px}');
    _h.push('.badge-pass{background:#d4edda;color:#155724}');
    _h.push('.badge-warning{background:#fff3cd;color:#856404}');
    _h.push('.badge-error{background:#f8d7da;color:#721c24}');
    _h.push('</style></head><body><div class="container">');

    _h.push('<h1>发票批量审核报告</h1>');

    // 统计
    const total = auditResults.length;
    const pass = auditResults.filter(r => r.result?.level === 'pass').length;
    const warning = auditResults.filter(r => r.result?.level === 'warning').length;
    const error = auditResults.filter(r => r.result?.level === 'error').length;

    _h.push(`<p>共审核 ${total} 张发票：通过 ${pass} 张，警告 ${warning} 张，不通过 ${error} 张</p>`);

    // 明细表
    _h.push('<table>');
    _h.push('<tr><th>序号</th><th>发票代码</th><th>发票号码</th><th>金额</th><th>审核结果</th><th>评分</th></tr>');

    auditResults.forEach((item, i) => {
      const levelBadge = item.result?.level === 'pass' ? 'badge-pass' : (item.result?.level === 'warning' ? 'badge-warning' : 'badge-error');
      const levelText = item.result?.level === 'pass' ? '通过' : (item.result?.level === 'warning' ? '警告' : '不通过');
      _h.push(`<tr><td>${i + 1}</td><td>${item.invoiceData?.invoiceCode || '-'}</td><td>${item.invoiceData?.invoiceNumber || '-'}</td><td>${item.invoiceData?.total?.totalAmount || '-'}</td><td><span class="badge ${levelBadge}">${levelText}</span></td><td>${item.result?.score || '-'}</td></tr>`);
    });

    _h.push('</table>');
    _h.push('<div style="margin-top:20px;color:#999;font-size:12px;text-align:right">生成时间：' + new Date().toLocaleString('zh-CN') + '</div>');
    _h.push('</div></body></html>');

    return _h.join('');
  }

  /**
   * 构建分析报告 HTML
   */
  static buildAnalysisHtml(analysisResult, options) {
    const _h = [];

    _h.push('<!DOCTYPE html><html lang="zh"><head><meta charset="UTF-8"><title>发票分析报告</title>');
    _h.push('<style>');
    _h.push('body{font-family:"Microsoft YaHei",sans-serif;margin:20px;background:#f5f5f5}');
    _h.push('.container{max-width:1000px;margin:0 auto;background:#fff;padding:30px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,0.1)}');
    _h.push('h1{color:#333;border-bottom:2px solid #0078d4;padding-bottom:10px}');
    _h.push('h2{color:#555;margin-top:20px;border-left:4px solid #0078d4;padding-left:10px}');
    _h.push('.section{margin:20px 0;padding:15px;background:#f9f9f9;border-radius:6px}');
    _h.push('table{width:100%;border-collapse:collapse;margin:10px 0}');
    _h.push('th,td{border:1px solid #ddd;padding:8px;text-align:left}');
    _h.push('th{background:#f2f2f2}');
    _h.push('</style></head><body><div class="container">');

    _h.push('<h1>发票分析报告</h1>');

    // 汇总统计
    if (analysisResult.summary) {
      _h.push('<h2>汇总统计</h2>');
      _h.push('<div class="section">');
      _h.push(`<p>发票数量：${analysisResult.summary.count}</p>`);
      _h.push(`<p>合计金额：${analysisResult.summary.totalAmount}</p>`);
      _h.push(`<p>合计税额：${analysisResult.summary.totalTax}</p>`);
      _h.push(`<p>价税合计：${analysisResult.summary.totalWithTax}</p>`);
      _h.push(`<p>平均金额：${analysisResult.summary.avgAmount}</p>`);
      _h.push('</div>');
    }

    // 趋势分析
    if (analysisResult.trend) {
      _h.push('<h2>趋势分析</h2>');
      _h.push('<div class="section">');
      _h.push(`<p>趋势：${analysisResult.trend.trendDesc}</p>`);
      if (analysisResult.trend.months && analysisResult.trend.months.length > 0) {
        _h.push('<table>');
        _h.push('<tr><th>月份</th><th>数量</th><th>金额</th></tr>');
        for (const m of analysisResult.trend.months) {
          _h.push(`<tr><td>${m.month}</td><td>${m.count}</td><td>${m.amount}</td></tr>`);
        }
        _h.push('</table>');
      }
      _h.push('</div>');
    }

    // 风险评估
    if (analysisResult.risk) {
      _h.push('<h2>风险评估</h2>');
      _h.push('<div class="section">');
      _h.push(`<p>风险等级：${analysisResult.risk.levelDesc}</p>`);
      if (analysisResult.risk.risks && analysisResult.risk.risks.length > 0) {
        _h.push('<ul>');
        for (const risk of analysisResult.risk.risks) {
          _h.push(`<li>[${risk.level}] ${risk.type}：${risk.desc}</li>`);
        }
        _h.push('</ul>');
      }
      _h.push('</div>');
    }

    _h.push('<div style="margin-top:20px;color:#999;font-size:12px;text-align:right">生成时间：' + new Date().toLocaleString('zh-CN') + '</div>');
    _h.push('</div></body></html>');

    return _h.join('');
  }
}

module.exports = { InvoiceReport };
