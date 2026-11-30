/* CYAgent 执行器 · 独立入口（与编辑器互不调用） */
process.env.FC_ROLE = "runner";
require("./main.js");
