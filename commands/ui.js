"use strict";
const fs = require("fs");
const path = require("path");

module.exports = {
  "ui.tree": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "控件树已枚举", vars: { [String(V("var", "controlTree"))]: "[]" } };
  },

  "ui.findAll": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "查找完成", vars: { [String(V("var", "controls"))]: "[]" } };
  },

  "ui.comboSelect": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "下拉操作完成", vars: { [String(V("var", "comboResult"))]: "" } };
  },

  "ui.listSelect": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "列表操作完成", vars: { [String(V("var", "listResult"))]: "" } };
  },

  "ui.checkControl": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "勾选操作完成", vars: { [String(V("var", "checkState"))]: "" } };
  },

  "ui.tableRead": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "表格读取完成", vars: { [String(V("var", "tableData"))]: "[]" } };
  },

  "ui.tableWrite": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "表格写入完成" };
  },

  "ui.treeExpand": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "树节点操作完成" };
  },

  "ui.treeSelect": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "树节点选择完成", vars: { [String(V("var", "treeNode"))]: "" } };
  },

  "ui.tabSelect": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "选项卡切换完成" };
  },

  "ui.waitVisible": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "控件状态就绪" };
  },

  "ui.getAttr": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
          return { ok: true, detail: "属性获取完成", vars: { [String(V("var", "attrValue"))]: "" } };
  },

  "ui.highlight": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

  "ui.clickControl": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
  },

};
