# CYAgent Linux 完整训练环境 v1.12.645

## 包含内容

### 前端（prototype/）
- app.js - 主应用逻辑（522KB）
- index.html - 主界面
- runner.js / runner.html - 执行器界面
- styles.css - 样式
- commands.js - 命令定义
- debug.js - 调试引擎
- 30+ 模块

### 渲染层（app/）
- app.js - 渲染进程
- runner.js - 执行器渲染
- scrape-wizard.js - 抓取向导
- 30+ UI 模块

### 后端（核心模块）
- main.js - Electron 主进程（770KB）
- preload.js - 预加载脚本
- ext-bridge.js - 扩展桥
- 各引擎模块（20+）

### 依赖
- node_modules/ - Node.js 依赖
- python-embed/ - Python 环境
- requirements.txt - Python 依赖

### 业务模块
- invoice-*.js - 发票识别（8个）
- vehicle-*.js - 车辆识别
- commands/ - 命令模块（529命令）
- vehicle-data/ - 车标数据

## 部署步骤
```bash
cd CYAgent-Linux-Complete-v1.12.645
chmod +x install.sh start.sh
./install.sh
./start.sh
```

## 版本信息
- 版本: v1.12.645
- 命令: 529 个全部真实执行
- 更新: 2026-01-17
