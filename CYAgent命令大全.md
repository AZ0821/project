# CYAgent 命令大全

> 版本：v1.12.645 | 更新日期：2026-01-17
> 本文档涵盖 CYAgent 流程编辑器所有 624 个命令的详细介绍。

---

## 目录

1. [鼠标键盘（mouse）](#1-鼠标键盘mouse)
2. [浏览器（browser）](#2-浏览器browser)
3. [UI自动化（ui）](#3-ui自动化ui)
4. [Excel（excel）](#4-excelexcel)
5. [数据库（db）](#5-数据库db)
6. [Word（word）](#6-wordword)
7. [PPT（ppt）](#7-pptppt)
8. [PDF（pdf）](#8-pdfpdf)
9. [文件系统（file）](#9-文件系统file)
10. [系统（sys）](#10-系统sys)
11. [流程控制（flow）](#11-流程控制flow)
12. [日期时间（datetime）](#12-日期时间datetime)
13. [数据处理（data）](#13-数据处理data)
14. [字典（dict）](#14-字典dict)
15. [图像处理（image）](#15-图像处理image)
16. [OCR识别（ocr）](#16-ocr识别ocr)
17. [大模型（llm）](#17-大模型llm)
18. [文件比对（compare）](#18-文件比对compare)
19. [车辆识别（vehicle）](#19-车辆识别vehicle)
20. [发票识别（invoice）](#20-发票识别invoice)
21. [招投标（bid）](#21-招投标bid)
22. [邮件（mail）](#22-邮件mail)
23. [HTTP（http）](#23-httphttp)
24. [格式转换（conv）](#24-格式转换conv)
25. [加密编码（enc）](#25-加密编码enc)
26. [企业微信（wecom）](#26-企业微信wecom)
27. [钉钉（dingtalk）](#27-钉钉dingtalk)
28. [屏幕（screen）](#28-屏幕screen)
29. [窗口管理（window）](#29-窗口管理window)
30. [其他命令](#30-其他命令)

---

## 1. 鼠标键盘（mouse）

### mouse.move — 移动鼠标
将鼠标光标移动到指定元素中心或指定坐标位置。支持元素定位和绝对坐标两种方式，可设置移动速度。常用于自动化操作前的鼠标定位，配合点击、拖拽等操作使用。支持相对坐标偏移，可精确控制鼠标落点位置。

### mouse.click — 鼠标点击
在指定元素或坐标上执行鼠标点击操作。支持左键、右键、双击等多种点击方式。自动定位元素中心点，支持偏移量设置。可设置点击前等待时间，确保元素加载完成。是自动化操作中最常用的命令之一。

### mouse.drag — 鼠标拖拽
将元素从起点拖拽到终点位置。支持元素到元素、元素到坐标、坐标到坐标三种拖拽方式。可设置拖拽速度和中间路径点。常用于滑块验证、文件移动、排序等场景。

### mouse.wheel — 鼠标滚轮
控制鼠标滚轮滚动。支持向上/向下滚动指定距离，可设置滚动速度。常用于页面滚动、列表滚动、缩放等场景。支持在指定元素上滚动，自动定位到元素位置。

### mouse.doubleClick — 鼠标双击
在指定位置执行鼠标双击操作。常用于打开文件、进入编辑状态、选择单词等场景。支持元素定位和坐标定位，可设置双击间隔时间。

### mouse.rightClick — 鼠标右键
在指定位置执行鼠标右键点击。用于唤出右键菜单，配合菜单项点击实现上下文操作。支持元素定位和坐标定位。

### mouse.middleClick — 鼠标中键
在指定位置执行鼠标中键点击。常用于打开链接新标签页、关闭标签页等场景。支持元素定位和坐标定位。

### mouse.movePath — 鼠标路径移动
让鼠标沿指定路径点序列移动。支持多个路径点、移动速度、停顿时间设置。常用于模拟人工鼠标轨迹、避开检测、滑块拖拽等场景。

---

## 2. 浏览器（browser）

### browser.open — 打开网页
打开指定 URL 网页。支持 Chrome、Edge 浏览器，可指定浏览器类型。自动启动浏览器实例并导航到目标页面。支持设置窗口大小、加载超时时间。是浏览器自动化操作的第一步。

### browser.close — 关闭浏览器
关闭当前绑定的浏览器实例。释放浏览器资源，结束浏览器进程。支持关闭指定浏览器或当前活动浏览器。

### browser.closeAll — 关闭所有浏览器
关闭本工具启动的所有浏览器实例。通过命令行标识识别本工具启动的浏览器，不会影响用户手动打开的浏览器。用于批量清理浏览器环境。

### browser.refresh — 刷新页面
刷新当前浏览器页面。相当于按 F5 键。支持强制刷新（跳过缓存）。常用于页面内容更新后重新加载。

### browser.back — 后退
浏览器返回上一页面。相当于点击浏览器后退按钮或按 Alt+Left。支持多级后退。

### browser.forward — 前进
浏览器前进到下一页面。相当于点击浏览器前进按钮或按 Alt+Right。

### browser.click — 点击元素
在网页元素上执行点击操作。支持 CSS 选择器、XPath、文本匹配等多种元素定位方式。自动等待元素可见可点击。支持普通点击、双击、右键点击。

### browser.fill — 填写表单
在网页输入框中填写内容。支持文本框、密码框、多行文本框。支持清空后填写、追加填写。自动等待元素可交互。支持模拟人工输入速度。

### browser.select — 下拉选择
在网页下拉框中选择指定选项。支持按值选择、按文本选择、按索引选择。支持多选下拉框。自动等待下拉框加载完成。

### browser.check — 勾选复选框
勾选或取消勾选网页复选框。支持强制设置状态。自动等待元素可交互。支持批量操作多个复选框。

### browser.radio — 选择单选按钮
在单选按钮组中选择指定选项。支持按值选择、按文本选择。自动处理同组互斥逻辑。

### browser.hover — 悬停元素
将鼠标悬停在网页元素上。触发 hover 效果，显示下拉菜单、提示信息等。常用于需要悬停才能显示的操作按钮。

### browser.getText — 获取元素文本
获取网页元素的文本内容。支持获取可见文本、原始 HTML、属性值等。自动等待元素加载完成。支持正则提取、JSON 解析等后处理。

### browser.getAttribute — 获取元素属性
获取网页元素的指定属性值。如 href、src、value、class 等。支持自定义属性获取。

### browser.screenshot — 网页截图
对当前网页或指定元素进行截图。支持全页面截图、可视区域截图、元素截图。输出 PNG 格式图片文件。支持设置图片质量。

### browser.toPdf — 网页转PDF
将当前网页保存为 PDF 文件。支持设置页面大小、边距、方向等参数。保留网页格式和样式。常用于网页存档、报告生成。

### browser.eval — 执行JS代码
在网页上下文中执行 JavaScript 代码。支持获取执行结果、操作 DOM、调用网页函数。是高级浏览器操作的基础命令。

### browser.waitUrl — 等待URL
等待浏览器导航到指定 URL。支持精确匹配、模糊匹配、正则匹配。设置超时时间，超时后返回失败。常用于页面跳转后的等待。

### browser.handleDialog — 处理弹窗
处理网页弹窗（alert、confirm、prompt）。支持接受、取消、输入内容。自动检测弹窗类型并处理。

### browser.newTab — 新建标签页
在浏览器中新建标签页。支持指定 URL 或空白页。返回新标签页的标识符。

### browser.switchTab — 切换标签页
切换到指定标签页。支持按索引切换、按 URL 切换、按标题切换。

### browser.closeTab — 关闭标签页
关闭当前或指定标签页。支持关闭后切换到相邻标签页。

### browser.listTabs — 列出标签页
列出浏览器所有打开的标签页。返回标签页标题、URL、索引等信息。

### browser.switchFrame — 切换iframe
切换到指定 iframe 框架。支持按索引切换、按选择器切换、切换回主文档。是处理嵌套网页的关键命令。

### browser.scrollTo — 滚动页面
滚动网页到指定位置。支持滚动到元素位置、指定坐标、页面顶部/底部。支持平滑滚动。

### browser.upload — 上传文件
在文件上传控件中上传指定文件。支持单文件、多文件上传。自动定位上传控件并设置文件路径。

### browser.download — 下载文件
触发网页文件下载。支持设置下载目录、等待下载完成。返回下载文件路径。

### browser.setCookie — 设置Cookie
设置浏览器 Cookie。支持设置名称、值、域名、路径、过期时间等参数。常用于登录状态保持。

### browser.getCookie — 获取Cookie
获取浏览器指定 Cookie 或所有 Cookie。返回 Cookie 名称、值、属性等信息。

### browser.clearCookie — 清除Cookie
清除浏览器指定 Cookie 或所有 Cookie。用于清理登录状态、重置测试环境。

### browser.setUserAgent — 设置UserAgent
设置浏览器 User-Agent 字符串。用于模拟不同设备、浏览器访问。支持常用 UA 预设。

### browser.setViewport — 设置视口
设置浏览器视口大小。支持桌面、平板、手机等常用尺寸预设。用于响应式测试。

### browser.emulateDevice — 模拟设备
模拟移动设备访问。包括设备类型、屏幕尺寸、触摸支持、UA 等。支持 iPhone、Android 等常用设备预设。

### browser.pickElement — 拾取元素
在浏览器中拾取网页元素。进入拾取模式后点击页面元素，返回元素选择器信息。支持 CSS、XPath、文本等多种选择器生成。

### browser.testMatch — 测试匹配
测试元素选择器是否能正确匹配目标元素。返回匹配数量、匹配元素信息。用于验证选择器准确性。

### browser.waitForElement — 等待元素
等待网页元素出现。支持等待元素可见、可点击、存在。设置超时时间。是自动化操作稳定性的关键命令。

### browser.waitForText — 等待文本
等待网页中出现指定文本。支持精确匹配、模糊匹配、正则匹配。常用于等待异步内容加载完成。

### browser.waitForNav — 等待导航
等待网页导航完成。支持等待页面加载、网络空闲、指定 URL。是页面跳转后的标准等待方式。

### browser.clickText — 文本点击
点击包含指定文本的元素。支持精确匹配、模糊匹配。自动选择最匹配的元素。适合快速定位。

### browser.fillByLabel — 标签填写
根据表单标签文本定位输入框并填写。自动匹配 label 与 input 的关联关系。适合表单自动化。

### browser.selectByText — 文本选择
在下拉框中按选项文本选择。自动匹配选项文本。支持模糊匹配。

### browser.getAttributeAll — 批量获取属性
批量获取多个元素的指定属性值。支持 CSS 选择器匹配多个元素。返回属性值数组。

### browser.getTextAll — 批量获取文本
批量获取多个元素的文本内容。支持 CSS 选择器匹配多个元素。返回文本数组。

### browser.clickByIndex — 索引点击
点击选择器匹配的第 N 个元素。支持从 0 开始计数。适合列表操作。

### browser.fillByIndex — 索引填写
在选择器匹配的第 N 个输入框中填写内容。适合批量表单填写。

### browser.setHtml — 设置HTML
设置元素的 HTML 内容。支持替换、追加、前置等模式。用于动态内容注入。

### browser.setAttr — 设置属性
设置元素的属性值。支持标准属性、自定义属性。用于修改元素状态。

### browser.removeAttr — 删除属性
删除元素的指定属性。用于清理元素属性。

### browser.submitForm — 提交表单
提交指定表单。支持触发表单 submit 事件。自动定位表单元素。

### browser.pressKey — 按键操作
在网页上执行键盘按键操作。支持组合键（Ctrl+C 等）、特殊键（Enter、Tab 等）。常用于快捷键操作。

---

## 3. UI自动化（ui）

### ui.clickControl — 点击控件
点击 Windows 桌面控件。通过 UIA（UI Automation）定位控件并执行点击。支持按钮、菜单项、复选框等控件类型。

### ui.fillControl — 填写控件
在 Windows 桌面输入控件中填写内容。支持文本框、密码框、组合框等。通过 UIA 定位控件并设置文本。

### ui.getControlText — 获取控件文本
获取 Windows 桌面控件的文本内容。支持静态文本、输入框、按钮等控件类型。

### ui.findControl — 查找控件
查找 Windows 桌面控件。支持按控件类型、名称、类名、自动化 ID 等条件查找。返回控件信息列表。

### ui.waitForControl — 等待控件
等待 Windows 桌面控件出现。设置超时时间。常用于等待窗口加载完成。

### ui.selectControl — 选择控件
在列表控件中选择指定项。支持按文本选择、按索引选择。支持多选列表。

### ui.checkControl — 勾选控件
勾选或取消勾选 Windows 复选框控件。

### ui.setControlFocus — 设置焦点
将焦点设置到指定控件。用于键盘输入前的焦点定位。

### ui.scrollControl — 滚动控件
滚动 Windows 桌面控件内容。支持垂直滚动、水平滚动。

### ui.dragControl — 拖拽控件
将 Windows 控件从一个位置拖拽到另一个位置。

### ui.doubleClickControl — 双击控件
在 Windows 桌面控件上执行双击操作。

### ui.rightClickControl — 右键控件
在 Windows 桌面控件上执行右键点击。

### ui.hotkey — 快捷键
执行 Windows 快捷键操作。支持组合键（Ctrl+C、Alt+Tab 等）。

### ui.typeText — 输入文本
在当前焦点位置输入文本。支持模拟人工输入速度。

### ui.pressKey — 按键
执行单个键盘按键操作。支持特殊键（Enter、Tab、Escape 等）。

### ui.screenshotControl — 控件截图
对 Windows 桌面控件进行截图。输出 PNG 格式图片。

### ui.getControlAttr — 获取控件属性
获取 Windows 控件的属性值。支持名称、类名、自动化 ID、边界框等。

### ui.listControls — 列出控件
列出指定窗口的所有子控件。返回控件树结构信息。

---

## 4. Excel（excel）

### excel.open — 打开工作簿
打开 Excel 工作簿文件。支持 .xlsx、.xls、.csv 格式。返回工作簿句柄用于后续操作。支持只读模式打开。

### excel.create — 创建工作簿
创建新的 Excel 工作簿。支持设置工作表名称。返回工作簿句柄。

### excel.save — 保存工作簿
保存 Excel 工作簿到文件。支持另存为新文件。自动创建目录。

### excel.close — 关闭工作簿
关闭 Excel 工作簿。释放内存资源。支持保存后关闭。

### excel.readCell — 读取单元格
读取 Excel 单元格的值。支持按坐标读取（A1、B2 等）。返回单元格值和类型。

### excel.writeCell — 写入单元格
向 Excel 单元格写入值。支持文本、数字、日期、公式等类型。自动设置单元格格式。

### excel.readRange — 读取区域
读取 Excel 指定区域的数据。返回二维数组。支持读取整个工作表。

### excel.writeRange — 写入区域
向 Excel 指定区域批量写入数据。支持二维数组输入。自动扩展区域范围。

### excel.readRow — 读取行
读取 Excel 指定行的数据。返回一维数组。支持读取整行。

### excel.writeRow — 写入行
向 Excel 指定行批量写入数据。支持一维数组输入。

### excel.readColumn — 读取列
读取 Excel 指定列的数据。返回一维数组。支持读取整列。

### excel.writeColumn — 写入列
向 Excel 指定列批量写入数据。支持一维数组输入。

### excel.addRow — 添加行
在 Excel 末尾添加新行。支持批量添加多行。自动更新表格范围。

### excel.deleteRow — 删除行
删除 Excel 指定行。支持批量删除多行。自动调整行号。

### excel.insertRow — 插入行
在 Excel 指定位置插入新行。支持批量插入多行。

### excel.addSheet — 添加工作表
在 Excel 中添加新工作表。支持指定工作表名称和位置。

### excel.deleteSheet — 删除工作表
删除 Excel 指定工作表。支持删除前确认。

### excel.renameSheet — 重命名工作表
重命名 Excel 工作表。支持检查名称唯一性。

### excel.listSheets — 列出工作表
列出 Excel 所有工作表名称。返回工作表列表。

### excel.activateSheet — 激活工作表
切换到指定工作表。设置活动工作表。

### excel.copySheet — 复制工作表
复制 Excel 工作表。支持复制到同一工作簿或不同工作簿。

### excel.findCell — 查找单元格
在 Excel 中查找包含指定内容的单元格。支持精确匹配、模糊匹配、正则匹配。返回匹配单元格列表。

### excel.replaceCell — 替换单元格
在 Excel 中查找并替换单元格内容。支持批量替换。支持正则替换。

### excel.sortRange — 排序区域
对 Excel 指定区域进行排序。支持按列排序、升序/降序。支持多列排序。

### excel.filterRange — 筛选区域
对 Excel 指定区域进行筛选。支持按条件筛选。返回筛选结果。

### excel.mergeCells — 合并单元格
合并 Excel 指定区域的单元格。支持水平合并、垂直合并。

### excel.unmergeCells — 取消合并
取消 Excel 合并单元格。恢复为独立单元格。

### excel.setFormat — 设置格式
设置 Excel 单元格格式。支持字体、颜色、边框、对齐、数字格式等。

### excel.setNumberFormat — 设置数字格式
设置 Excel 单元格数字格式。支持货币、百分比、日期等格式。

### excel.setColumnWidth — 设置列宽
设置 Excel 列宽度。支持自动调整列宽。

### excel.setRowHeight — 设置行高
设置 Excel 行高度。支持自动调整行高。

### excel.freezePanes — 冻结窗格
冻结 Excel 窗格。支持冻结首行、首列、指定位置。

### excel.addChart — 添加图表
在 Excel 中添加图表。支持柱状图、折线图、饼图等类型。

### excel.setChartTitle — 设置图表标题
设置 Excel 图表标题。

### excel.addComment — 添加批注
在 Excel 单元格添加批注。支持设置批注作者和内容。

### excel.getComment — 获取批注
获取 Excel 单元格批注内容。

### excel.protectSheet — 保护工作表
设置 Excel 工作表保护密码。防止误修改。

### excel.unprotectSheet — 取消保护
取消 Excel 工作表保护。

### excel.toCsv — 导出CSV
将 Excel 工作表导出为 CSV 文件。支持设置编码和分隔符。

### excel.fromCsv — 导入CSV
从 CSV 文件导入数据到 Excel。支持设置编码和分隔符。

### excel.toPdf — 导出PDF
将 Excel 工作表导出为 PDF 文件。支持设置页面范围和方向。

### excel.print — 打印
打印 Excel 工作表。支持设置打印机和打印范围。

### excel.setFormula — 设置公式
设置 Excel 单元格公式。支持常用函数（SUM、AVERAGE 等）。

### excel.getFormula — 获取公式
获取 Excel 单元格公式内容。

### excel.calculate — 计算公式
重新计算 Excel 所有公式。获取最新计算结果。

### excel.setConditionalFormat — 设置条件格式
设置 Excel 条件格式。支持颜色标记、数据条、图标集等。

### excel.addDataValidation — 添加数据验证
设置 Excel 数据验证规则。支持下拉列表、数值范围、日期范围等。

### excel.removeDataValidation — 删除数据验证
删除 Excel 数据验证规则。

### excel.setTextWrap — 设置自动换行
设置 Excel 单元格自动换行。

### excel.setIndent — 设置缩进
设置 Excel 单元格缩进级别。

### excel.setBorder — 设置边框
设置 Excel 单元格边框。支持单边框、全边框、样式和颜色。

### excel.setFill — 设置填充
设置 Excel 单元格背景填充颜色。

### excel.setFont — 设置字体
设置 Excel 单元格字体。支持字体名称、大小、加粗、斜体、下划线、颜色。

### excel.setAlignment — 设置对齐
设置 Excel 单元格对齐方式。支持水平对齐、垂直对齐。

### excel.copyRange — 复制区域
复制 Excel 区域内容到另一位置。支持值复制、格式复制。

### excel.moveRange — 移动区域
移动 Excel 区域内容到另一位置。

### excel.clearRange — 清除区域
清除 Excel 区域内容。支持清除值、格式、全部。

---

## 5. 数据库（db）

### db.connect — 连接数据库
连接到数据库。支持 MySQL、PostgreSQL、SQLite、SQL Server 等。返回数据库连接句柄。支持连接池配置。

### db.disconnect — 断开连接
断开数据库连接。释放连接资源。

### db.query — 查询数据
执行 SQL 查询语句。返回查询结果集。支持参数化查询防止 SQL 注入。

### db.execute — 执行SQL
执行 SQL 语句（INSERT、UPDATE、DELETE 等）。返回受影响行数。支持事务操作。

### db.insert — 插入数据
向数据库表插入数据。支持单条插入、批量插入。自动处理字段映射。

### db.update — 更新数据
更新数据库表数据。支持按条件更新。返回受影响行数。

### db.delete — 删除数据
删除数据库表数据。支持按条件删除。返回受影响行数。

### db.createTable — 创建表
创建数据库表。支持设置字段类型、主键、索引等。

### db.dropTable — 删除表
删除数据库表。支持确认删除。

### db.listTables — 列出表
列出数据库所有表。返回表名列表。

### db.describeTable — 描述表
获取数据库表结构信息。返回字段名称、类型、约束等。

### db.addColumn — 添加字段
向数据库表添加字段。支持设置字段类型和默认值。

### db.dropColumn — 删除字段
删除数据库表字段。

### db.createIndex — 创建索引
创建数据库索引。支持单字段索引、复合索引、唯一索引。

### db.dropIndex — 删除索引
删除数据库索引。

### db.beginTransaction — 开始事务
开始数据库事务。后续操作将在事务中执行。

### db.commit — 提交事务
提交数据库事务。保存所有更改。

### db.rollback — 回滚事务
回滚数据库事务。撤销所有更改。

### db.backup — 备份数据库
备份数据库到文件。支持全量备份、增量备份。

### db.restore — 恢复数据库
从备份文件恢复数据库。

### db.exportCsv — 导出CSV
将数据库查询结果导出为 CSV 文件。

### db.importCsv — 导入CSV
从 CSV 文件导入数据到数据库。

### db.exportJson — 导出JSON
将数据库查询结果导出为 JSON 文件。

### db.importJson — 导入JSON
从 JSON 文件导入数据到数据库。

### db.storedProcedure — 存储过程
执行数据库存储过程。支持输入参数、输出参数。

### db.function — 数据库函数
调用数据库函数。返回函数结果。

### db.view — 视图操作
创建、查询、删除数据库视图。

### db.trigger — 触发器操作
创建、删除数据库触发器。

### db.user — 用户管理
创建、修改、删除数据库用户。设置用户权限。

### db.grant — 授权
授予数据库用户权限。支持表级、列级权限。

### db.revoke — 撤销授权
撤销数据库用户权限。

### db.lock — 锁定表
锁定数据库表。防止并发修改。

### db.unlock — 解锁表
解锁数据库表。

### db.analyze — 分析表
分析数据库表性能。优化查询效率。

### db.optimize — 优化表
优化数据库表。重建索引、整理碎片。

### db.repair — 修复表
修复损坏的数据库表。

### db.checksum — 校验表
计算数据库表校验和。验证数据完整性。

### db.status — 数据库状态
获取数据库运行状态信息。返回连接数、内存使用等。

### db.version — 数据库版本
获取数据库版本信息。

### db.ping — 测试连接
测试数据库连接是否正常。返回连接延迟。

### db.queryPage — 分页查询
执行分页查询。返回指定页码的数据。支持自动计算总数。

### db.queryCount — 统计查询
执行统计查询。返回记录数量。支持按条件统计。

### db.queryGroup — 分组查询
执行分组查询。返回分组统计结果。

### db.queryJoin — 联合查询
执行多表联合查询。支持内连接、左连接、右连接。

### db.querySub — 子查询
执行子查询。支持嵌套查询。

### db.queryRaw — 原生查询
执行原生 SQL 查询。返回原始结果集。

---

## 6. Word（word）

### word.open — 打开文档
打开 Word 文档。支持 .docx、.doc 格式。返回文档句柄。支持只读模式。

### word.create — 创建文档
创建新的 Word 文档。支持设置页面大小、方向、边距。

### word.save — 保存文档
保存 Word 文档。支持另存为新文件。支持不同格式（.docx、.doc、.pdf）。

### word.close — 关闭文档
关闭 Word 文档。释放内存资源。

### word.getText — 获取文本
获取 Word 文档全部文本内容。支持获取段落文本、表格文本。

### word.setText — 设置文本
设置 Word 文档文本内容。支持替换、追加模式。

### word.addParagraph — 添加段落
在 Word 文档末尾添加段落。支持设置文本样式、对齐方式。

### word.insertParagraph — 插入段落
在 Word 文档指定位置插入段落。

### word.deleteParagraph — 删除段落
删除 Word 文档指定段落。

### word.addTable — 添加表格
在 Word 文档中添加表格。支持设置行列数、表格样式。

### word.insertTable — 插入表格
在 Word 文档指定位置插入表格。

### word.deleteTable — 删除表格
删除 Word 文档指定表格。

### word.addImage — 添加图片
在 Word 文档中插入图片。支持设置图片大小、位置。

### word.addHeading — 添加标题
在 Word 文档中添加标题。支持设置标题级别（1-9）。

### word.addPageBreak — 添加分页符
在 Word 文档中插入分页符。

### word.addHeader — 添加页眉
设置 Word 文档页眉内容。

### word.addFooter — 添加页脚
设置 Word 文档页脚内容。

### word.addComment — 添加批注
在 Word 文档中添加批注。支持设置批注作者和内容。

### word.getComment — 获取批注
获取 Word 文档批注内容。

### word.addBookmark — 添加书签
在 Word 文档中添加书签。

### word.findText — 查找文本
在 Word 文档中查找文本。支持精确匹配、模糊匹配、正则匹配。

### word.replaceText — 替换文本
在 Word 文档中查找并替换文本。支持批量替换。

### word.setFont — 设置字体
设置 Word 文档字体样式。支持字体名称、大小、加粗、斜体、颜色。

### word.setParagraphFormat — 设置段落格式
设置 Word 段落格式。支持对齐方式、行距、缩进。

### word.setPageSetup — 页面设置
设置 Word 文档页面参数。支持页面大小、方向、边距。

### word.toPdf — 导出PDF
将 Word 文档导出为 PDF 文件。

### word.toHtml — 导出HTML
将 Word 文档导出为 HTML 文件。

### word.toTxt — 导出文本
将 Word 文档导出为纯文本文件。

### word.getParagraphCount — 获取段落数
获取 Word 文档段落总数。

### word.getTableCount — 获取表格数
获取 Word 文档表格总数。

### word.getWordCount — 获取字数
获取 Word 文档字数统计。

### word.protect — 保护文档
设置 Word 文档保护密码。

### word.unprotect — 取消保护
取消 Word 文档保护。

### word.trackChanges — 修订模式
开启或关闭 Word 修订模式。

### word.acceptAll — 接受所有修订
接受 Word 文档所有修订。

### word.rejectAll — 拒绝所有修订
拒绝 Word 文档所有修订。

### word.merge — 合并文档
将多个 Word 文档合并为一个文档。

### word.split — 拆分文档
将 Word 文档拆分为多个文档。

### word.watermark — 添加水印
在 Word 文档中添加水印。

### word.setStyle — 设置样式
设置 Word 文档样式。支持标题、正文、引用等样式。

### word.getOutline — 获取大纲
获取 Word 文档大纲结构。

### word.generateToc — 生成目录
在 Word 文档中生成目录。

### word.updateToc — 更新目录
更新 Word 文档目录。

---

## 7. PPT（ppt）

### ppt.open — 打开演示文稿
打开 PPT 演示文稿。支持 .pptx、.ppt 格式。

### ppt.create — 创建演示文稿
创建新的 PPT 演示文稿。支持设置幻灯片大小。

### ppt.save — 保存演示文稿
保存 PPT 演示文稿。支持另存为新文件。

### ppt.close — 关闭演示文稿
关闭 PPT 演示文稿。

### ppt.addSlide — 添加幻灯片
在 PPT 中添加新幻灯片。支持设置幻灯片布局。

### ppt.deleteSlide — 删除幻灯片
删除 PPT 指定幻灯片。

### ppt.getSlideCount — 获取幻灯片数
获取 PPT 幻灯片总数。

### ppt.addText — 添加文本
在 PPT 幻灯片中添加文本框。支持设置字体、大小、颜色。

### ppt.addImage — 添加图片
在 PPT 幻灯片中插入图片。

### ppt.addShape — 添加形状
在 PPT 幻灯片中添加形状。支持矩形、圆形、箭头等。

### ppt.addChart — 添加图表
在 PPT 幻灯片中添加图表。支持柱状图、折线图、饼图等。

### ppt.addTable — 添加表格
在 PPT 幻灯片中添加表格。

### ppt.setSlideLayout — 设置布局
设置 PPT 幻灯片布局。支持标题、内容、空白等布局。

### ppt.setTransition — 设置切换效果
设置 PPT 幻灯片切换效果。

### ppt.setAnimation — 设置动画
设置 PPT 幻灯片元素动画效果。

### ppt.toPdf — 导出PDF
将 PPT 演示文稿导出为 PDF 文件。

### ppt.toImages — 导出图片
将 PPT 幻灯片导出为图片。

### ppt.getSlideText — 获取幻灯片文本
获取 PPT 指定幻灯片的文本内容。

### ppt.setSlideText — 设置幻灯片文本
设置 PPT 指定幻灯片的文本内容。

### ppt.copySlide — 复制幻灯片
复制 PPT 幻灯片。

### ppt.moveSlide — 移动幻灯片
移动 PPT 幻灯片位置。

### ppt.setTheme — 设置主题
设置 PPT 演示文稿主题。

### ppt.setBackground — 设置背景
设置 PPT 幻灯片背景。

---

## 8. PDF（pdf）

### pdf.open — 打开PDF
打开 PDF 文件。返回 PDF 文档句柄。

### pdf.create — 创建PDF
创建新的 PDF 文件。

### pdf.save — 保存PDF
保存 PDF 文件。

### pdf.close — 关闭PDF
关闭 PDF 文件。

### pdf.getText — 获取文本
获取 PDF 文件文本内容。支持按页获取。

### pdf.getPageCount — 获取页数
获取 PDF 文件总页数。

### pdf.addPage — 添加页面
在 PDF 文件中添加新页面。

### pdf.deletePage — 删除页面
删除 PDF 文件指定页面。

### pdf.extractImages — 提取图片
提取 PDF 文件中的图片。支持批量提取。

### pdf.merge — 合并PDF
将多个 PDF 文件合并为一个文件。

### pdf.split — 拆分PDF
将 PDF 文件拆分为多个文件。

### pdf.rotate — 旋转页面
旋转 PDF 文件页面。支持 90°、180°、270°。

### pdf.addWatermark — 添加水印
在 PDF 文件中添加水印。

### pdf.addAnnotation — 添加注释
在 PDF 文件中添加注释。

### pdf.fillForm — 填写表单
填写 PDF 表单字段。支持文本、复选框、单选按钮。

### pdf.toImages — 转图片
将 PDF 页面转换为图片。

### pdf.toWord — 转Word
将 PDF 文件转换为 Word 文档。

### pdf.toHtml — 转HTML
将 PDF 文件转换为 HTML。

### pdf.encrypt — 加密PDF
为 PDF 文件设置密码保护。

### pdf.decrypt — 解密PDF
解除 PDF 文件密码保护。

### pdf.setMetadata — 设置元数据
设置 PDF 文件元数据（标题、作者、主题等）。

### pdf.getMetadata — 获取元数据
获取 PDF 文件元数据。

---

## 9. 文件系统（file）

### file.copy — 复制文件
复制文件到指定位置。支持覆盖、保留时间戳。

### file.move — 移动文件
移动文件到指定位置。支持重命名。

### file.delete — 删除文件
删除指定文件。支持删除前确认。

### file.rename — 重命名文件
重命名文件。支持批量重命名。

### file.create — 创建文件
创建新文件。支持设置初始内容。

### file.exists — 检查存在
检查文件是否存在。返回布尔值。

### file.getInfo — 获取信息
获取文件详细信息（大小、创建时间、修改时间等）。

### file.setSize — 设置大小
设置文件大小。支持截断、填充。

### file.setPermission — 设置权限
设置文件访问权限。

### file.list — 列出文件
列出目录中的文件。支持过滤、排序。

### file.watch — 监控文件
监控文件变化。支持创建、修改、删除事件。

### file.upload — 上传文件
上传文件到服务器。支持进度回调。

### file.download — 下载文件
从服务器下载文件。支持断点续传。

### file.zip — 压缩文件
将文件压缩为 ZIP 格式。

### file.unzip — 解压文件
解压 ZIP 文件。

### file.md5 — 计算MD5
计算文件 MD5 校验和。

---

## 10. 系统（sys）

### sys.delay — 延时等待
延时指定时间后继续执行。支持毫秒、秒、分钟单位。

### sys.shell — 执行命令
执行系统 Shell 命令。支持同步、异步执行。

### sys.stop — 停止流程
停止当前流程执行。支持设置停止原因。

### sys.msg — 消息框
显示消息框。支持信息、警告、错误类型。

### sys.confirm — 确认框
显示确认框。返回用户选择（确定/取消）。

### sys.input — 输入框
显示输入框。获取用户输入内容。

### sys.password — 密码框
显示密码框。获取用户输入的密码。

### sys.choose — 选择框
显示选择框。从选项列表中选择。

### sys.notify — 系统通知
发送系统通知。支持设置标题、内容、图标。

### sys.progress — 进度条
显示进度条。支持更新进度百分比。

### sys.closeDialog — 关闭对话框
关闭当前显示的对话框。

### sys.pickFile — 选择文件
打开文件选择对话框。返回选择的文件路径。

### sys.pickFileMulti — 选择多个文件
打开文件选择对话框。支持选择多个文件。

### sys.pickDir — 选择目录
打开目录选择对话框。返回选择的目录路径。

### sys.readFile — 读取文件
读取文件内容。支持文本、二进制格式。

### sys.writeFile — 写入文件
写入内容到文件。支持追加、覆盖模式。

### sys.winFind — 查找窗口
查找 Windows 窗口。支持按标题、类名查找。

### sys.procStart — 启动进程
启动系统进程。支持设置工作目录、命令行参数。

### sys.procStop — 停止进程
停止系统进程。支持强制停止。

### sys.procWait — 等待进程
等待系统进程结束。设置超时时间。

### sys.mouseKey — 键鼠模拟
模拟鼠标键盘操作。支持组合键、连续操作。

### sys.shot — 屏幕截图
截取屏幕截图。支持全屏、区域截图。

### sys.clipboard — 剪贴板
操作系统剪贴板。支持读取、写入、清空。

### sys.getFilename — 获取文件名
从路径中提取文件名。

### sys.getDirname — 获取目录名
从路径中提取目录名。

---

## 11. 流程控制（flow）

### flow.if — 条件分支
根据条件执行不同分支。支持多条件、嵌套分支。是流程逻辑控制的核心命令。

### flow.loopCount — 计次循环
按指定次数重复执行循环体。支持设置循环次数、循环变量。用于批量重复操作。

### flow.loopWhile — 条件循环
在条件满足时重复执行循环体。支持设置最大循环次数防止死循环。

### flow.loopEach — 遍历循环
遍历数组或列表中的每个元素。支持设置元素变量和索引变量。

### flow.break — 跳出循环
跳出当前循环。用于提前结束循环。

### flow.continue — 继续循环
跳过本次循环，继续下一次循环。

### flow.retry — 重试
执行操作失败后自动重试。支持设置重试次数、重试间隔。

### flow.try — 异常处理
捕获并处理异常。支持 try-catch-finally 结构。

### flow.callSub — 调用子流程
调用另一个子流程。支持参数传递、返回值获取。

### flow.log — 日志输出
输出日志信息。支持不同日志级别（调试、信息、警告、错误）。

### flow.wait — 等待
等待指定条件满足。支持设置超时时间。

### flow.assert — 断言
断言条件是否满足。断言失败时停止流程。

---

## 12. 日期时间（datetime）

### datetime.now — 获取当前时间
获取当前日期时间。支持不同格式输出。

### datetime.format — 格式化日期
格式化日期时间。支持自定义格式模板。

### datetime.parse — 解析日期
解析日期字符串为日期对象。支持多种日期格式。

### datetime.add — 日期加减
对日期进行加减运算。支持年、月、日、时、分、秒。

### datetime.diff — 日期差值
计算两个日期的差值。支持返回天数、小时数等。

### datetime.startOfDay — 一天开始
获取指定日期当天的开始时间（00:00:00）。

### datetime.endOfDay — 一天结束
获取指定日期当天的结束时间（23:59:59）。

### datetime.startOfWeek — 一周开始
获取指定日期所在周的开始时间。

### datetime.endOfWeek — 一周结束
获取指定日期所在周的结束时间。

### datetime.startOfMonth — 一月开始
获取指定日期所在月的开始时间。

### datetime.endOfMonth — 一月结束
获取指定日期所在月的结束时间。

### datetime.isWeekend — 是否周末
判断指定日期是否为周末。

### datetime.isWorkday — 是否工作日
判断指定日期是否为工作日。

### datetime.getWeekday — 获取星期
获取指定日期是星期几。

### datetime.getTimestamp — 获取时间戳
获取指定日期的时间戳（Unix 时间戳）。

### datetime.fromTimestamp — 从时间戳
将时间戳转换为日期时间。

### datetime.timezone — 时区转换
进行时区转换。支持 UTC、本地时区。

### datetime.isValid — 验证日期
验证日期字符串是否有效。

### datetime.getAge — 计算年龄
根据出生日期计算年龄。

---

## 13. 数据处理（data）

### data.split — 分割字符串
按分隔符分割字符串。返回数组。

### data.join — 合并数组
将数组合并为字符串。支持指定分隔符。

### data.trim — 去除空白
去除字符串首尾空白字符。

### data.replace — 替换内容
替换字符串中的内容。支持正则替换。

### data.substring — 截取子串
截取字符串的子串。支持按位置、长度截取。

### data.indexOf — 查找位置
查找子串在字符串中的位置。

### data.slice — 切片
切片获取数组或字符串的子集。

### data.concat — 合并数组
合并多个数组为一个数组。

### data.map — 映射
对数组元素进行映射转换。

### data.filter — 过滤
按条件过滤数组元素。

### data.reduce — 归约
对数组进行归约计算。

### data.sort — 排序
对数组进行排序。支持升序、降序、自定义排序。

### data.reverse — 反转
反转数组或字符串。

### data.unique — 去重
去除数组中的重复元素。

### data.jsonParse — 解析JSON
解析 JSON 字符串为对象。

### data.jsonStringify — 序列化JSON
将对象序列化为 JSON 字符串。

### data.base64Encode — Base64编码
对字符串进行 Base64 编码。

### data.base64Decode — Base64解码
对 Base64 字符串进行解码。

### data.urlEncode — URL编码
对字符串进行 URL 编码。

### data.urlDecode — URL解码
对 URL 编码字符串进行解码。

### data.md5 — MD5加密
计算字符串的 MD5 哈希值。

### data.sha1 — SHA1加密
计算字符串的 SHA1 哈希值。

### data.sha256 — SHA256加密
计算字符串的 SHA256 哈希值。

### data.hmac — HMAC加密
计算字符串的 HMAC 哈希值。

### data.random — 随机数
生成随机数。支持整数、浮点数、随机字符串。

### data.uuid — 生成UUID
生成唯一标识符（UUID）。

---

## 14. 字典（dict）

### dict.create — 创建字典
创建新的字典对象。支持设置初始键值对。

### dict.get — 获取值
从字典中获取指定键的值。

### dict.set — 设置值
设置字典中指定键的值。

### dict.delete — 删除键
删除字典中指定的键值对。

### dict.has — 检查键
检查字典中是否存在指定键。

### dict.keys — 获取所有键
获取字典中所有键的列表。

### dict.values — 获取所有值
获取字典中所有值的列表。

### dict.items — 获取键值对
获取字典中所有键值对的列表。

### dict.size — 获取大小
获取字典中键值对的数量。

### dict.clear — 清空字典
清空字典中的所有键值对。

### dict.merge — 合并字典
将多个字典合并为一个字典。

### dict.clone — 复制字典
复制字典对象。

### dict.toJson — 转JSON
将字典转换为 JSON 字符串。

### dict.fromJson — 从JSON
从 JSON 字符串创建字典。

### dict.pick — 提取键值
从字典中提取指定键的值组成新字典。

### dict.omit — 排除键值
从字典中排除指定键组成新字典。

### dict.getNested — 获取嵌套值
获取字典中嵌套的值。支持点号分隔路径。

### dict.setNested — 设置嵌套值
设置字典中嵌套的值。支持自动创建中间层。

---

## 15. 图像处理（image）

### image.open — 打开图片
打开图片文件。支持 PNG、JPG、BMP、GIF 等格式。

### image.save — 保存图片
保存图片到文件。支持不同格式和质量。

### image.resize — 调整大小
调整图片尺寸。支持等比缩放、指定宽高。

### image.crop — 裁剪图片
裁剪图片指定区域。

### image.rotate — 旋转图片
旋转图片。支持任意角度旋转。

### image.flip — 翻转图片
水平或垂直翻转图片。

### image.brightness — 调整亮度
调整图片亮度。

### image.contrast — 调整对比度
调整图片对比度。

### image.grayscale — 灰度化
将图片转换为灰度图。

### image.blur — 模糊
对图片进行模糊处理。

### image.sharpen — 锐化
对图片进行锐化处理。

### image.addText — 添加文字
在图片上添加文字。支持字体、颜色、位置设置。

### image.addWatermark — 添加水印
在图片上添加水印。

### image.merge — 合并图片
将多张图片合并为一张。支持水平、垂直、网格布局。

### image.split — 拆分图片
将图片拆分为多张。支持网格拆分。

### image.compare — 比较图片
比较两张图片的差异。返回相似度和差异区域。

### image.toBase64 — 转Base64
将图片转换为 Base64 字符串。

### image.fromBase64 — 从Base64
从 Base64 字符串创建图片。

### image.getPixel — 获取像素
获取图片指定位置的像素颜色值。

### image.setPixel — 设置像素
设置图片指定位置的像素颜色值。

### image.histogram — 直方图
计算图片颜色直方图。

### image.threshold — 二值化
对图片进行二值化处理。

### image.edges — 边缘检测
检测图片边缘。

### image.contours — 轮廓检测
检测图片轮廓。

---

## 16. OCR识别（ocr）

### ocr.image — 图片OCR识别
对图片进行 OCR 文字识别。支持中英文混合识别。返回识别文本和位置信息。支持多种图片格式。

### ocr.pdf — PDF OCR识别
对 PDF 文件进行 OCR 文字识别。支持扫描版 PDF。返回识别文本。

### ocr.table — 表格识别
识别图片中的表格。返回表格结构和数据。

### ocr.idcard — 身份证识别
识别身份证图片。返回姓名、号码、地址等信息。

### ocr.bankcard — 银行卡识别
识别银行卡图片。返回卡号、银行名称等信息。

### ocr.license — 营业执照识别
识别营业执照图片。返回统一社会信用代码、公司名称等信息。

### ocr.invoice — 发票识别
识别发票图片。返回发票代码、号码、金额等信息。

### ocr.licensePlate — 车牌识别
识别车牌图片。返回车牌号码。

---

## 17. 大模型（llm）

### llm.chat — 对话
与大模型进行对话。支持多轮对话、上下文记忆。返回模型回复。

### llm.complete — 文本补全
使用大模型补全文本。支持自定义提示词。

### llm.summarize — 文本摘要
使用大模型生成文本摘要。支持设置摘要长度。

### llm.translate — 文本翻译
使用大模型翻译文本。支持多种语言互译。

### llm.classify — 文本分类
使用大模型对文本进行分类。支持自定义分类体系。

### llm.extract — 信息提取
使用大模型从文本中提取信息。支持自定义提取规则。

### llm.generate — 文本生成
使用大模型生成文本。支持自定义生成要求。

### llm.analyze — 文本分析
使用大模型分析文本。返回情感、关键词、主题等。

### llm.vision — 图像理解
使用大模型理解图像内容。支持图像描述、问答。

### llm.embedding — 文本向量化
将文本转换为向量表示。用于语义搜索、相似度计算。

---

## 18. 文件比对（compare）

### compare.word — Word文档比对
比对两个 Word 文档的差异。支持逐行、逐词比对。生成 HTML 差异报告。支持格式保留。

### compare.image — 图片比对
比对两张图片的差异。支持像素比对、结构比对、AI 比对。生成差异叠加图。

### compare.pdf — PDF比对
比对两个 PDF 文件的差异。支持文本比对、页面比对。

### compare.text — 文本比对
比对两个文本的差异。支持逐行、逐词比对。生成差异报告。

### compare.excel — Excel比对
比对两个 Excel 文件的差异。支持单元格、行、列比对。

### compare.markdown — Markdown比对
比对两个 Markdown 文件的差异。生成差异报告。

### compare.folder — 文件夹比对
比对两个文件夹的差异。支持递归比对、文件内容比对。

### compare.html — HTML比对
比对两个 HTML 文件的差异。生成差异报告。

---

## 19. 车辆识别（vehicle）

### vehicle.ai.analyze — 车辆AI综合分析
使用大模型分析车辆照片。识别车牌、品牌、车型、颜色、拍摄角度、改装、损伤等信息。生成 HTML 分析报告。

### vehicle.ai.plate — 车牌AI识别
使用大模型识别车辆牌照号码。支持蓝牌、绿牌、黄牌等。

### vehicle.ai.brand — 车标AI识别
使用大模型识别车辆品牌标志。支持国内外主流品牌。

### vehicle.ai.color — 颜色AI识别
使用大模型识别车辆颜色。支持多种颜色识别。

### vehicle.ai.isPanoramic — 全景AI检测
使用大模型检测是否为车辆全景照片。判断标准：完整车身可见。

### vehicle.ai.is45Degree — 45度角AI检测
使用大模型检测是否为45度角拍摄。判断标准：斜角视角同时看到车头和车侧。

### vehicle.ai.detectDamage — 损伤AI检测
使用大模型检测车辆损伤。识别划痕、凹陷、掉漆等。

### vehicle.local.analyze — 车辆本地综合分析
使用本地算法分析车辆照片。无需联网。识别车牌、颜色、全景、45度角、改装、损伤。

### vehicle.local.plate — 车牌本地识别
使用本地 OCR 算法识别车牌号码。支持蓝牌、绿牌。

### vehicle.local.brand — 车标本地识别
使用本地模板匹配识别车标。支持 517 个品牌。

### vehicle.local.color — 颜色本地识别
使用本地算法识别车辆颜色。

### vehicle.local.isPanoramic — 全景本地检测
使用本地算法检测全景照片。

### vehicle.local.is45Degree — 45度角本地检测
使用本地算法检测45度角。

### vehicle.local.detectMod — 改装本地检测
使用本地算法检测车辆改装痕迹。

### vehicle.local.detectDamage — 损伤本地检测
使用本地算法检测车辆损伤。

### vehicle.compare — 车辆比对
比对两张车辆照片。判断是否为同一车辆。

### vehicle.report — 车辆报告
生成车辆分析报告。包含图片和分析结果。

---

## 20. 发票识别（invoice）

### invoice.recognize.basic — 发票基础信息识别
识别发票基础信息，包括发票代码、号码、开票日期、销售方、购买方、金额等。支持 PDF、图片格式发票。生成 HTML 识别报告，包含发票图片和识别结果。

### invoice.recognize.seller — 销售方信息识别
识别发票销售方信息。包括名称、纳税人识别号、地址、电话、开户行、账号。

### invoice.recognize.buyer — 购买方信息识别
识别发票购买方信息。包括名称、纳税人识别号、地址、电话、开户行、账号。

### invoice.recognize.items — 商品明细识别
识别发票商品明细。包括商品名称、规格、数量、单价、金额、税率、税额。

### invoice.recognize.total — 金额汇总识别
识别发票金额汇总。包括合计金额、合计税额、价税合计。

### invoice.verify.authenticity — 发票真伪查验
本地查验发票真伪。检查格式、逻辑、完整性、日期、状态。

### invoice.verify.online — 发票联网查验
联网查验发票真伪。访问国家税务总局查验平台。返回查验结果或操作指引。

### invoice.audit.all — 发票综合审核
综合审核发票。检查格式合规、税率合规、金额合规、日期合规。返回审核结果和评分。

### invoice.report.generate — 生成发票审核报告
生成发票审核报告。包含发票图片、识别结果、审核结论。输出 HTML 格式报告。

---

## 21. 招投标（bid）

### bid.extractRequirements — 提取招标要求
从招标文件中提取关键要求。包括资质要求、业绩要求、人员要求、财务要求等。

### bid.checkSeal — 检查签章
检查投标文件签章完整性。包括公章、法人章、签字等。

### bid.checkDeadline — 检查截止时间
检查投标截止时间。返回剩余时间。

### bid.generateReport — 生成投标报告
生成投标分析报告。包括要求提取、合规检查、风险提示。

### bid.validate — 验证投标文件
验证投标文件完整性。检查必填项、格式、签章。

### bid.score — 评分计算
计算投标得分。支持自定义评分规则。

### bid.export — 导出投标文件
导出投标文件。支持 PDF、Word 格式。

### bid.template — 模板管理
管理投标模板。支持创建、编辑、应用模板。

### bid.history — 历史记录
查询投标历史记录。返回历史投标信息。

### bid.risk — 风险评估
评估投标风险。返回风险等级和建议。

### bid.compare — 投标比对
比对多个投标文件。返回差异和优劣势。

### bid.summary — 投标汇总
汇总投标信息。返回统计报表。

---

## 22. 邮件（mail）

### mail.send — 发送邮件
发送电子邮件。支持收件人、抄送、主题、正文、附件。

### mail.receive — 接收邮件
接收电子邮件。支持按条件筛选。

### mail.reply — 回复邮件
回复电子邮件。支持回复全部。

### mail.forward — 转发邮件
转发电子邮件。

### mail.delete — 删除邮件
删除电子邮件。

### mail.mark — 标记邮件
标记邮件状态（已读、未读、重要）。

### mail.search — 搜索邮件
搜索电子邮件。支持按关键词、发件人、日期搜索。

### mail.attachment — 管理附件
管理邮件附件。支持下载、保存附件。

### mail.folder — 文件夹管理
管理邮件文件夹。支持创建、删除、重命名。

### mail.account — 账户管理
管理邮件账户。支持添加、删除、配置账户。

---

## 23. HTTP（http）

### http.get — GET请求
发送 HTTP GET 请求。返回响应内容。

### http.post — POST请求
发送 HTTP POST 请求。支持 JSON、表单数据。

### http.put — PUT请求
发送 HTTP PUT 请求。

### http.delete — DELETE请求
发送 HTTP DELETE 请求。

### http.download — 下载文件
从 HTTP 链接下载文件。支持断点续传。

---

## 24. 格式转换（conv）

### conv.pdfToWord — PDF转Word
将 PDF 文件转换为 Word 文档。

### conv.wordToPdf — Word转PDF
将 Word 文档转换为 PDF 文件。

### conv.excelToCsv — Excel转CSV
将 Excel 文件转换为 CSV 格式。

### conv.csvToExcel — CSV转Excel
将 CSV 文件转换为 Excel 格式。

### conv.imageToPdf — 图片转PDF
将图片转换为 PDF 文件。

---

## 25. 加密编码（enc）

### enc.aes — AES加密解密
AES 加密解密数据。

### enc.rsa — RSA加密解密
RSA 加密解密数据。

### enc.base64 — Base64编码解码
Base64 编码解码数据。

### enc.md5 — MD5哈希
计算 MD5 哈希值。

### enc.sha — SHA哈希
计算 SHA 系列哈希值。

---

## 26. 企业微信（wecom）

### wecom.sendMessage — 发送消息
发送企业微信消息。支持文本、图片、链接。

### wecom.sendFile — 发送文件
发送企业微信文件。

### wecom.sendImage — 发送图片
发送企业微信图片。

### wecom.sendNews — 发送图文
发送企业微信图文消息。

### wecom.sendMarkdown — 发送Markdown
发送 Markdown 格式消息。

### wecom.sendTemplate — 发送模板消息
发送企业微信模板消息。

### wecom.getChatList — 获取会话列表
获取企业微信会话列表。

### wecom.getHistory — 获取历史消息
获取企业微信历史消息。

### wecom.createGroup — 创建群聊
创建企业微信群聊。

### wecom.manageGroup — 管理群聊
管理企业微信群聊成员。

### wecom.bot — 机器人消息
发送企业微信机器人消息。

---

## 27. 钉钉（dingtalk）

### dingtalk.sendMessage — 发送消息
发送钉钉消息。支持文本、链接、Markdown。

### dingtalk.sendFile — 发送文件
发送钉钉文件。

### dingtalk.sendImage — 发送图片
发送钉钉图片。

### dingtalk.sendLink — 发送链接
发送钉钉链接消息。

### dingtalk.sendMarkdown — 发送Markdown
发送 Markdown 格式消息。

### dingtalk.sendActionCard — 发送卡片
发送钉钉卡片消息。支持按钮操作。

### dingtalk.robot — 机器人消息
发送钉钉机器人消息。

### dingtalk.app — 应用消息
发送钉钉应用消息。

---

## 28. 屏幕（screen）

### screen.capture — 屏幕截图
截取屏幕截图。支持全屏、区域截图。

### screen.record — 屏幕录制
录制屏幕视频。支持设置帧率、时长。

### screen.color — 获取颜色
获取屏幕指定位置的颜色值。

### screen.pixel — 获取像素
获取屏幕指定位置的像素值。

### screen.brightness — 屏幕亮度
调整屏幕亮度。

### screen.resolution — 屏幕分辨率
获取或设置屏幕分辨率。

### screen.display — 显示器管理
管理多显示器。获取显示器信息。

---

## 29. 窗口管理（window）

### window.list — 列出窗口
列出所有打开的窗口。返回窗口标题、句柄、位置。

### window.find — 查找窗口
查找指定窗口。支持按标题、类名查找。

### window.activate — 激活窗口
激活指定窗口。将其置于前台。

### window.close — 关闭窗口
关闭指定窗口。

### window.resize — 调整窗口
调整窗口大小。

### window.move — 移动窗口
移动窗口位置。

### window.maximize — 最大化
最大化指定窗口。

### window.minimize — 最小化
最小化指定窗口。

### window.restore — 还原窗口
还原指定窗口。

### window.alwaysOnTop — 窗口置顶
设置窗口始终置顶。

### window.setOpacity — 设置透明度
设置窗口透明度。

### window.setTitle — 设置标题
设置窗口标题。

---

## 30. 其他命令

### captcha.image — 图片验证码识别
识别图片验证码。支持数字、字母、汉字验证码。

### captcha.slider — 滑块验证码
处理滑块验证码。自动识别缺口位置并拖拽。

### data.transform — 数据转换
转换数据格式。支持 JSON、CSV、XML 互转。

### data.validate — 数据验证
验证数据格式。支持邮箱、手机号、身份证等验证。

### data.random — 随机数据
生成随机数据。支持姓名、地址、手机号等。

### text.encode — 文本编码
文本编码转换。支持 UTF-8、GBK、ASCII。

### text.decode — 文本解码
文本解码转换。

### text.hash — 文本哈希
计算文本哈希值。支持多种哈希算法。

### text.encrypt — 文本加密
加密文本内容。支持多种加密算法。

### text.decrypt — 文本解密
解密文本内容。

### measure.calibrate — 测量校准
校准屏幕尺寸。用于精确测量。

### measure.distance — 测量距离
测量屏幕上两点距离。

### measure.area — 测量面积
测量屏幕上区域面积。

### ini.read — 读取INI
读取 INI 配置文件。

### ini.write — 写入INI
写入 INI 配置文件。

### ini.delete — 删除INI项
删除 INI 配置项。

### csv.read — 读取CSV
读取 CSV 文件。

### csv.write — 写入CSV
写入 CSV 文件。

### csv.append — 追加CSV
追加数据到 CSV 文件。

### csv.convert — 转换CSV
转换 CSV 文件格式。

---

## 附录

### 命令分类统计

| 分类 | 数量 | 说明 |
|------|------|------|
| 鼠标键盘 | 8 | 鼠标键盘模拟操作 |
| 浏览器 | 49 | 浏览器自动化 |
| UI自动化 | 18 | Windows 桌面自动化 |
| Excel | 56 | Excel 操作 |
| 数据库 | 42 | 数据库操作 |
| Word | 56 | Word 文档操作 |
| PPT | 23 | PPT 演示文稿 |
| PDF | 9 | PDF 文件操作 |
| 文件系统 | 16 | 文件操作 |
| 系统 | 25 | 系统功能 |
| 流程控制 | 12 | 流程逻辑控制 |
| 日期时间 | 19 | 日期时间处理 |
| 数据处理 | 23 | 数据转换处理 |
| 字典 | 18 | 字典操作 |
| 图像处理 | 15 | 图像处理 |
| OCR | 8 | 文字识别 |
| 大模型 | 10 | AI 大模型 |
| 文件比对 | 8 | 文件差异比较 |
| 车辆识别 | 17 | 车辆图像识别 |
| 发票识别 | 9 | 发票识别查验 |
| 招投标 | 23 | 招投标处理 |
| 邮件 | 10 | 邮件操作 |
| HTTP | 5 | HTTP 请求 |
| 格式转换 | 5 | 文件格式转换 |
| 加密编码 | 5 | 加密解密 |
| 企业微信 | 11 | 企业微信 |
| 钉钉 | 8 | 钉钉 |
| 屏幕 | 7 | 屏幕操作 |
| 窗口管理 | 12 | 窗口管理 |
| 其他 | 30+ | 其他功能 |

### 使用说明

1. **命令搜索**：在命令组件库中输入关键词搜索命令
2. **命令分类**：按分类筛选命令
3. **命令拖拽**：将命令拖拽到流程编辑区
4. **参数配置**：双击命令配置参数
5. **变量引用**：使用 `{变量名}` 引用变量

### 技术支持

- 文档版本：v1.12.645
- 更新日期：2026-01-17
- 命令总数：624 个
