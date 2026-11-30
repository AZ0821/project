/**
 * 发票审计日志模块 - 持久化存储审计记录
 * 支持：记录 / 查询 / 导出
 */

const fs = require('fs');
const path = require('path');

class InvoiceAuditLog {
  static logPath = null;
  static logs = [];
  static MAX_LOGS = 10000;

  /**
   * 初始化日志文件
   */
  static init(logPath) {
    this.logPath = logPath || path.join(process.cwd(), 'invoice-audit-log.json');

    // 加载现有日志
    if (fs.existsSync(this.logPath)) {
      try {
        const data = fs.readFileSync(this.logPath, 'utf8');
        this.logs = JSON.parse(data) || [];
      } catch (e) {
        this.logs = [];
      }
    }
  }

  /**
   * 记录审计日志
   */
  static record(auditRecord) {
    const record = {
      id: this.generateId(),
      timestamp: Date.now(),
      date: new Date().toISOString(),
      ...auditRecord
    };

    this.logs.push(record);

    // 超过最大数量时删除最旧的
    if (this.logs.length > this.MAX_LOGS) {
      this.logs = this.logs.slice(-this.MAX_LOGS);
    }

    // 持久化保存
    this.persist();

    return record;
  }

  /**
   * 查询审计日志
   */
  static query(filter = {}) {
    let results = [...this.logs];

    // 按发票代码过滤
    if (filter.invoiceCode) {
      results = results.filter(r => r.invoiceCode === filter.invoiceCode);
    }

    // 按发票号码过滤
    if (filter.invoiceNumber) {
      results = results.filter(r => r.invoiceNumber === filter.invoiceNumber);
    }

    // 按审核类型过滤
    if (filter.auditType) {
      results = results.filter(r => r.auditType === filter.auditType);
    }

    // 按时间范围过滤
    if (filter.startTime) {
      results = results.filter(r => r.timestamp >= filter.startTime);
    }
    if (filter.endTime) {
      results = results.filter(r => r.timestamp <= filter.endTime);
    }

    // 按结果过滤
    if (filter.ok !== undefined) {
      results = results.filter(r => r.result?.ok === filter.ok);
    }

    // 排序（最新在前）
    results.sort((a, b) => b.timestamp - a.timestamp);

    // 分页
    const page = filter.page || 1;
    const pageSize = filter.pageSize || 100;
    const start = (page - 1) * pageSize;
    const end = start + pageSize;

    return {
      total: results.length,
      page,
      pageSize,
      data: results.slice(start, end)
    };
  }

  /**
   * 导出审计日志
   */
  static export(format = 'json', filter = {}) {
    const result = this.query(filter);
    const data = result.data;

    if (format === 'json') {
      return JSON.stringify(data, null, 2);
    } else if (format === 'csv') {
      return this.toCsv(data);
    } else {
      return JSON.stringify(data, null, 2);
    }
  }

  /**
   * 转换为 CSV 格式
   */
  static toCsv(data) {
    if (data.length === 0) return '';

    const headers = ['id', 'date', 'invoiceCode', 'invoiceNumber', 'auditType', 'ok', 'level', 'score'];
    const rows = [headers.join(',')];

    for (const item of data) {
      const row = [
        item.id,
        item.date,
        item.invoiceCode,
        item.invoiceNumber,
        item.auditType,
        item.result?.ok,
        item.result?.level,
        item.result?.score
      ];
      rows.push(row.join(','));
    }

    return rows.join('\n');
  }

  /**
   * 持久化保存
   */
  static persist() {
    if (!this.logPath) return;

    try {
      fs.writeFileSync(this.logPath, JSON.stringify(this.logs, null, 2), 'utf8');
    } catch (e) {
      console.error('审计日志保存失败:', e.message);
    }
  }

  /**
   * 生成唯一 ID
   */
  static generateId() {
    return 'log_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
  }

  /**
   * 获取重复发票历史
   */
  static getHistory(invoiceCode, invoiceNumber) {
    return this.logs.filter(r =>
      r.invoiceCode === invoiceCode && r.invoiceNumber === invoiceNumber
    );
  }

  /**
   * 清空日志
   */
  static clear() {
    this.logs = [];
    this.persist();
  }
}

module.exports = { InvoiceAuditLog };
