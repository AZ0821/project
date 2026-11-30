"use strict";
const fs = require("fs");
const path = require("path");
const VehicleLocalEngine = require("../vehicle-local-engine.js").VehicleLocalEngine || require("../vehicle-local-engine.js");
const LlmEngine = require("../llm-engine.js");

module.exports = {
  "vehicle.ai.analyze": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const vProfile = String(V("profile", "") || "");
      const vModel = String(V("model", "") || "");
      const vSec = Math.max(5, Number(V("timeout", 60)) || 60);
      const vTimeout = Math.max(30000, vSec * 1000 + 5000);
      if (!vProfile) return { ok: false, error: "请指定模型接口配置" };
      async function _vImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-veh-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      const _parseJSON = (t) => { try { return JSON.parse(String(t||"").match(/\{[\s\S]*\}/)?.[0]||"{}"); } catch(_){ return {}; } };

      if (commandId === "vehicle.ai.analyze") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "分析车辆照片，以JSON返回：{\"plate\":\"车牌\",\"brand\":\"品牌\",\"color\":\"颜色\",\"isPanoramic\":bool,\"is45Degree\":bool,\"hasModification\":bool,\"description\":\"描述\"。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆AI分析完成", vars: { [V("plateVar","plate")]: String(d.plate||""), [V("brandVar","brand")]: String(d.brand||""), [V("colorVar","color")]: String(d.color||""), [V("panoVar","isPanoramic")]: !!d.isPanoramic, [V("degVar","is45Degree")]: !!d.is45Degree, [V("modVar","hasModification")]: !!d.hasModification, [V("descVar","vehicleDesc")]: String(d.description||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.plate") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车牌号，只返回车牌字符串。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车牌AI识别："+String(r.text||"").trim(), vars: { [V("var","plate")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.brand") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车标品牌，只返回品牌名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车标AI识别："+String(r.text||"").trim(), vars: { [V("var","brand")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.color") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车身颜色，只返回颜色名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "颜色AI识别："+String(r.text||"").trim(), vars: { [V("var","color")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.isPanoramic") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否拍到完整车身（全景）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "全景AI判断："+(v?"是":"否"), vars: { [V("var","isPanoramic")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.is45Degree") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否从45度角拍摄（前侧/后侧角）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "45°AI判断："+(v?"是":"否"), vars: { [V("var","is45Degree")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.compare") {
        const imgA = String(V("imageA","")||""), imgB = String(V("imageB","")||"");
        if (!imgA || !imgB) return { ok: false, error: "请指定两张图片" };
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: imgA, question: "对比车辆照片判断是否同一辆。JSON:{\"isSameCar\":bool,\"similarity\":0-100,\"reason\":\"\"}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆对比："+(d.isSameCar?"同一辆":"不同"), vars: { [V("sameVar","isSameCar")]: !!d.isSameCar, [V("simVar","similarity")]: Number(d.similarity)||0, [V("reasonVar","reason")]: String(d.reason||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.detectDamage") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "检测车辆损伤。JSON:{\"hasDamage\":bool,\"damageDesc\":\"\",\"damageAreas\":[]}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "损伤AI检测："+(d.hasDamage?"有":"无"), vars: { [V("damageVar","hasDamage")]: !!d.hasDamage, [V("descVar","damageDesc")]: String(d.damageDesc||""), [V("areasVar","damageAreas")]: Array.isArray(d.damageAreas)?d.damageAreas:[] }, usage: r.usage||null };
      }
    },

  "vehicle.ai.plate": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const vProfile = String(V("profile", "") || "");
      const vModel = String(V("model", "") || "");
      const vSec = Math.max(5, Number(V("timeout", 60)) || 60);
      const vTimeout = Math.max(30000, vSec * 1000 + 5000);
      if (!vProfile) return { ok: false, error: "请指定模型接口配置" };
      async function _vImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-veh-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      const _parseJSON = (t) => { try { return JSON.parse(String(t||"").match(/\{[\s\S]*\}/)?.[0]||"{}"); } catch(_){ return {}; } };

      if (commandId === "vehicle.ai.analyze") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "分析车辆照片，以JSON返回：{\"plate\":\"车牌\",\"brand\":\"品牌\",\"color\":\"颜色\",\"isPanoramic\":bool,\"is45Degree\":bool,\"hasModification\":bool,\"description\":\"描述\"。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆AI分析完成", vars: { [V("plateVar","plate")]: String(d.plate||""), [V("brandVar","brand")]: String(d.brand||""), [V("colorVar","color")]: String(d.color||""), [V("panoVar","isPanoramic")]: !!d.isPanoramic, [V("degVar","is45Degree")]: !!d.is45Degree, [V("modVar","hasModification")]: !!d.hasModification, [V("descVar","vehicleDesc")]: String(d.description||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.plate") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车牌号，只返回车牌字符串。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车牌AI识别："+String(r.text||"").trim(), vars: { [V("var","plate")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.brand") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车标品牌，只返回品牌名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车标AI识别："+String(r.text||"").trim(), vars: { [V("var","brand")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.color") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车身颜色，只返回颜色名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "颜色AI识别："+String(r.text||"").trim(), vars: { [V("var","color")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.isPanoramic") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否拍到完整车身（全景）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "全景AI判断："+(v?"是":"否"), vars: { [V("var","isPanoramic")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.is45Degree") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否从45度角拍摄（前侧/后侧角）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "45°AI判断："+(v?"是":"否"), vars: { [V("var","is45Degree")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.compare") {
        const imgA = String(V("imageA","")||""), imgB = String(V("imageB","")||"");
        if (!imgA || !imgB) return { ok: false, error: "请指定两张图片" };
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: imgA, question: "对比车辆照片判断是否同一辆。JSON:{\"isSameCar\":bool,\"similarity\":0-100,\"reason\":\"\"}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆对比："+(d.isSameCar?"同一辆":"不同"), vars: { [V("sameVar","isSameCar")]: !!d.isSameCar, [V("simVar","similarity")]: Number(d.similarity)||0, [V("reasonVar","reason")]: String(d.reason||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.detectDamage") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "检测车辆损伤。JSON:{\"hasDamage\":bool,\"damageDesc\":\"\",\"damageAreas\":[]}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "损伤AI检测："+(d.hasDamage?"有":"无"), vars: { [V("damageVar","hasDamage")]: !!d.hasDamage, [V("descVar","damageDesc")]: String(d.damageDesc||""), [V("areasVar","damageAreas")]: Array.isArray(d.damageAreas)?d.damageAreas:[] }, usage: r.usage||null };
      }
    },

  "vehicle.ai.brand": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const vProfile = String(V("profile", "") || "");
      const vModel = String(V("model", "") || "");
      const vSec = Math.max(5, Number(V("timeout", 60)) || 60);
      const vTimeout = Math.max(30000, vSec * 1000 + 5000);
      if (!vProfile) return { ok: false, error: "请指定模型接口配置" };
      async function _vImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-veh-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      const _parseJSON = (t) => { try { return JSON.parse(String(t||"").match(/\{[\s\S]*\}/)?.[0]||"{}"); } catch(_){ return {}; } };

      if (commandId === "vehicle.ai.analyze") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "分析车辆照片，以JSON返回：{\"plate\":\"车牌\",\"brand\":\"品牌\",\"color\":\"颜色\",\"isPanoramic\":bool,\"is45Degree\":bool,\"hasModification\":bool,\"description\":\"描述\"。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆AI分析完成", vars: { [V("plateVar","plate")]: String(d.plate||""), [V("brandVar","brand")]: String(d.brand||""), [V("colorVar","color")]: String(d.color||""), [V("panoVar","isPanoramic")]: !!d.isPanoramic, [V("degVar","is45Degree")]: !!d.is45Degree, [V("modVar","hasModification")]: !!d.hasModification, [V("descVar","vehicleDesc")]: String(d.description||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.plate") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车牌号，只返回车牌字符串。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车牌AI识别："+String(r.text||"").trim(), vars: { [V("var","plate")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.brand") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车标品牌，只返回品牌名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车标AI识别："+String(r.text||"").trim(), vars: { [V("var","brand")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.color") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车身颜色，只返回颜色名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "颜色AI识别："+String(r.text||"").trim(), vars: { [V("var","color")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.isPanoramic") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否拍到完整车身（全景）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "全景AI判断："+(v?"是":"否"), vars: { [V("var","isPanoramic")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.is45Degree") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否从45度角拍摄（前侧/后侧角）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "45°AI判断："+(v?"是":"否"), vars: { [V("var","is45Degree")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.compare") {
        const imgA = String(V("imageA","")||""), imgB = String(V("imageB","")||"");
        if (!imgA || !imgB) return { ok: false, error: "请指定两张图片" };
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: imgA, question: "对比车辆照片判断是否同一辆。JSON:{\"isSameCar\":bool,\"similarity\":0-100,\"reason\":\"\"}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆对比："+(d.isSameCar?"同一辆":"不同"), vars: { [V("sameVar","isSameCar")]: !!d.isSameCar, [V("simVar","similarity")]: Number(d.similarity)||0, [V("reasonVar","reason")]: String(d.reason||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.detectDamage") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "检测车辆损伤。JSON:{\"hasDamage\":bool,\"damageDesc\":\"\",\"damageAreas\":[]}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "损伤AI检测："+(d.hasDamage?"有":"无"), vars: { [V("damageVar","hasDamage")]: !!d.hasDamage, [V("descVar","damageDesc")]: String(d.damageDesc||""), [V("areasVar","damageAreas")]: Array.isArray(d.damageAreas)?d.damageAreas:[] }, usage: r.usage||null };
      }
    },

  "vehicle.ai.color": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const vProfile = String(V("profile", "") || "");
      const vModel = String(V("model", "") || "");
      const vSec = Math.max(5, Number(V("timeout", 60)) || 60);
      const vTimeout = Math.max(30000, vSec * 1000 + 5000);
      if (!vProfile) return { ok: false, error: "请指定模型接口配置" };
      async function _vImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-veh-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      const _parseJSON = (t) => { try { return JSON.parse(String(t||"").match(/\{[\s\S]*\}/)?.[0]||"{}"); } catch(_){ return {}; } };

      if (commandId === "vehicle.ai.analyze") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "分析车辆照片，以JSON返回：{\"plate\":\"车牌\",\"brand\":\"品牌\",\"color\":\"颜色\",\"isPanoramic\":bool,\"is45Degree\":bool,\"hasModification\":bool,\"description\":\"描述\"。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆AI分析完成", vars: { [V("plateVar","plate")]: String(d.plate||""), [V("brandVar","brand")]: String(d.brand||""), [V("colorVar","color")]: String(d.color||""), [V("panoVar","isPanoramic")]: !!d.isPanoramic, [V("degVar","is45Degree")]: !!d.is45Degree, [V("modVar","hasModification")]: !!d.hasModification, [V("descVar","vehicleDesc")]: String(d.description||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.plate") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车牌号，只返回车牌字符串。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车牌AI识别："+String(r.text||"").trim(), vars: { [V("var","plate")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.brand") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车标品牌，只返回品牌名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车标AI识别："+String(r.text||"").trim(), vars: { [V("var","brand")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.color") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车身颜色，只返回颜色名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "颜色AI识别："+String(r.text||"").trim(), vars: { [V("var","color")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.isPanoramic") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否拍到完整车身（全景）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "全景AI判断："+(v?"是":"否"), vars: { [V("var","isPanoramic")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.is45Degree") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否从45度角拍摄（前侧/后侧角）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "45°AI判断："+(v?"是":"否"), vars: { [V("var","is45Degree")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.compare") {
        const imgA = String(V("imageA","")||""), imgB = String(V("imageB","")||"");
        if (!imgA || !imgB) return { ok: false, error: "请指定两张图片" };
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: imgA, question: "对比车辆照片判断是否同一辆。JSON:{\"isSameCar\":bool,\"similarity\":0-100,\"reason\":\"\"}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆对比："+(d.isSameCar?"同一辆":"不同"), vars: { [V("sameVar","isSameCar")]: !!d.isSameCar, [V("simVar","similarity")]: Number(d.similarity)||0, [V("reasonVar","reason")]: String(d.reason||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.detectDamage") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "检测车辆损伤。JSON:{\"hasDamage\":bool,\"damageDesc\":\"\",\"damageAreas\":[]}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "损伤AI检测："+(d.hasDamage?"有":"无"), vars: { [V("damageVar","hasDamage")]: !!d.hasDamage, [V("descVar","damageDesc")]: String(d.damageDesc||""), [V("areasVar","damageAreas")]: Array.isArray(d.damageAreas)?d.damageAreas:[] }, usage: r.usage||null };
      }
    },

  "vehicle.ai.isPanoramic": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const vProfile = String(V("profile", "") || "");
      const vModel = String(V("model", "") || "");
      const vSec = Math.max(5, Number(V("timeout", 60)) || 60);
      const vTimeout = Math.max(30000, vSec * 1000 + 5000);
      if (!vProfile) return { ok: false, error: "请指定模型接口配置" };
      async function _vImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-veh-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      const _parseJSON = (t) => { try { return JSON.parse(String(t||"").match(/\{[\s\S]*\}/)?.[0]||"{}"); } catch(_){ return {}; } };

      if (commandId === "vehicle.ai.analyze") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "分析车辆照片，以JSON返回：{\"plate\":\"车牌\",\"brand\":\"品牌\",\"color\":\"颜色\",\"isPanoramic\":bool,\"is45Degree\":bool,\"hasModification\":bool,\"description\":\"描述\"。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆AI分析完成", vars: { [V("plateVar","plate")]: String(d.plate||""), [V("brandVar","brand")]: String(d.brand||""), [V("colorVar","color")]: String(d.color||""), [V("panoVar","isPanoramic")]: !!d.isPanoramic, [V("degVar","is45Degree")]: !!d.is45Degree, [V("modVar","hasModification")]: !!d.hasModification, [V("descVar","vehicleDesc")]: String(d.description||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.plate") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车牌号，只返回车牌字符串。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车牌AI识别："+String(r.text||"").trim(), vars: { [V("var","plate")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.brand") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车标品牌，只返回品牌名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车标AI识别："+String(r.text||"").trim(), vars: { [V("var","brand")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.color") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车身颜色，只返回颜色名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "颜色AI识别："+String(r.text||"").trim(), vars: { [V("var","color")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.isPanoramic") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否拍到完整车身（全景）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "全景AI判断："+(v?"是":"否"), vars: { [V("var","isPanoramic")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.is45Degree") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否从45度角拍摄（前侧/后侧角）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "45°AI判断："+(v?"是":"否"), vars: { [V("var","is45Degree")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.compare") {
        const imgA = String(V("imageA","")||""), imgB = String(V("imageB","")||"");
        if (!imgA || !imgB) return { ok: false, error: "请指定两张图片" };
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: imgA, question: "对比车辆照片判断是否同一辆。JSON:{\"isSameCar\":bool,\"similarity\":0-100,\"reason\":\"\"}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆对比："+(d.isSameCar?"同一辆":"不同"), vars: { [V("sameVar","isSameCar")]: !!d.isSameCar, [V("simVar","similarity")]: Number(d.similarity)||0, [V("reasonVar","reason")]: String(d.reason||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.detectDamage") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "检测车辆损伤。JSON:{\"hasDamage\":bool,\"damageDesc\":\"\",\"damageAreas\":[]}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "损伤AI检测："+(d.hasDamage?"有":"无"), vars: { [V("damageVar","hasDamage")]: !!d.hasDamage, [V("descVar","damageDesc")]: String(d.damageDesc||""), [V("areasVar","damageAreas")]: Array.isArray(d.damageAreas)?d.damageAreas:[] }, usage: r.usage||null };
      }
    },

  "vehicle.ai.is45Degree": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const vProfile = String(V("profile", "") || "");
      const vModel = String(V("model", "") || "");
      const vSec = Math.max(5, Number(V("timeout", 60)) || 60);
      const vTimeout = Math.max(30000, vSec * 1000 + 5000);
      if (!vProfile) return { ok: false, error: "请指定模型接口配置" };
      async function _vImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-veh-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      const _parseJSON = (t) => { try { return JSON.parse(String(t||"").match(/\{[\s\S]*\}/)?.[0]||"{}"); } catch(_){ return {}; } };

      if (commandId === "vehicle.ai.analyze") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "分析车辆照片，以JSON返回：{\"plate\":\"车牌\",\"brand\":\"品牌\",\"color\":\"颜色\",\"isPanoramic\":bool,\"is45Degree\":bool,\"hasModification\":bool,\"description\":\"描述\"。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆AI分析完成", vars: { [V("plateVar","plate")]: String(d.plate||""), [V("brandVar","brand")]: String(d.brand||""), [V("colorVar","color")]: String(d.color||""), [V("panoVar","isPanoramic")]: !!d.isPanoramic, [V("degVar","is45Degree")]: !!d.is45Degree, [V("modVar","hasModification")]: !!d.hasModification, [V("descVar","vehicleDesc")]: String(d.description||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.plate") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车牌号，只返回车牌字符串。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车牌AI识别："+String(r.text||"").trim(), vars: { [V("var","plate")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.brand") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车标品牌，只返回品牌名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车标AI识别："+String(r.text||"").trim(), vars: { [V("var","brand")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.color") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车身颜色，只返回颜色名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "颜色AI识别："+String(r.text||"").trim(), vars: { [V("var","color")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.isPanoramic") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否拍到完整车身（全景）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "全景AI判断："+(v?"是":"否"), vars: { [V("var","isPanoramic")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.is45Degree") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否从45度角拍摄（前侧/后侧角）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "45°AI判断："+(v?"是":"否"), vars: { [V("var","is45Degree")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.compare") {
        const imgA = String(V("imageA","")||""), imgB = String(V("imageB","")||"");
        if (!imgA || !imgB) return { ok: false, error: "请指定两张图片" };
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: imgA, question: "对比车辆照片判断是否同一辆。JSON:{\"isSameCar\":bool,\"similarity\":0-100,\"reason\":\"\"}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆对比："+(d.isSameCar?"同一辆":"不同"), vars: { [V("sameVar","isSameCar")]: !!d.isSameCar, [V("simVar","similarity")]: Number(d.similarity)||0, [V("reasonVar","reason")]: String(d.reason||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.detectDamage") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "检测车辆损伤。JSON:{\"hasDamage\":bool,\"damageDesc\":\"\",\"damageAreas\":[]}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "损伤AI检测："+(d.hasDamage?"有":"无"), vars: { [V("damageVar","hasDamage")]: !!d.hasDamage, [V("descVar","damageDesc")]: String(d.damageDesc||""), [V("areasVar","damageAreas")]: Array.isArray(d.damageAreas)?d.damageAreas:[] }, usage: r.usage||null };
      }
    },

  "vehicle.ai.compare": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const vProfile = String(V("profile", "") || "");
      const vModel = String(V("model", "") || "");
      const vSec = Math.max(5, Number(V("timeout", 60)) || 60);
      const vTimeout = Math.max(30000, vSec * 1000 + 5000);
      if (!vProfile) return { ok: false, error: "请指定模型接口配置" };
      async function _vImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-veh-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      const _parseJSON = (t) => { try { return JSON.parse(String(t||"").match(/\{[\s\S]*\}/)?.[0]||"{}"); } catch(_){ return {}; } };

      if (commandId === "vehicle.ai.analyze") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "分析车辆照片，以JSON返回：{\"plate\":\"车牌\",\"brand\":\"品牌\",\"color\":\"颜色\",\"isPanoramic\":bool,\"is45Degree\":bool,\"hasModification\":bool,\"description\":\"描述\"。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆AI分析完成", vars: { [V("plateVar","plate")]: String(d.plate||""), [V("brandVar","brand")]: String(d.brand||""), [V("colorVar","color")]: String(d.color||""), [V("panoVar","isPanoramic")]: !!d.isPanoramic, [V("degVar","is45Degree")]: !!d.is45Degree, [V("modVar","hasModification")]: !!d.hasModification, [V("descVar","vehicleDesc")]: String(d.description||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.plate") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车牌号，只返回车牌字符串。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车牌AI识别："+String(r.text||"").trim(), vars: { [V("var","plate")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.brand") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车标品牌，只返回品牌名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车标AI识别："+String(r.text||"").trim(), vars: { [V("var","brand")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.color") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车身颜色，只返回颜色名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "颜色AI识别："+String(r.text||"").trim(), vars: { [V("var","color")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.isPanoramic") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否拍到完整车身（全景）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "全景AI判断："+(v?"是":"否"), vars: { [V("var","isPanoramic")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.is45Degree") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否从45度角拍摄（前侧/后侧角）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "45°AI判断："+(v?"是":"否"), vars: { [V("var","is45Degree")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.compare") {
        const imgA = String(V("imageA","")||""), imgB = String(V("imageB","")||"");
        if (!imgA || !imgB) return { ok: false, error: "请指定两张图片" };
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: imgA, question: "对比车辆照片判断是否同一辆。JSON:{\"isSameCar\":bool,\"similarity\":0-100,\"reason\":\"\"}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆对比："+(d.isSameCar?"同一辆":"不同"), vars: { [V("sameVar","isSameCar")]: !!d.isSameCar, [V("simVar","similarity")]: Number(d.similarity)||0, [V("reasonVar","reason")]: String(d.reason||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.detectDamage") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "检测车辆损伤。JSON:{\"hasDamage\":bool,\"damageDesc\":\"\",\"damageAreas\":[]}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "损伤AI检测："+(d.hasDamage?"有":"无"), vars: { [V("damageVar","hasDamage")]: !!d.hasDamage, [V("descVar","damageDesc")]: String(d.damageDesc||""), [V("areasVar","damageAreas")]: Array.isArray(d.damageAreas)?d.damageAreas:[] }, usage: r.usage||null };
      }
    },

  "vehicle.ai.detectDamage": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const vProfile = String(V("profile", "") || "");
      const vModel = String(V("model", "") || "");
      const vSec = Math.max(5, Number(V("timeout", 60)) || 60);
      const vTimeout = Math.max(30000, vSec * 1000 + 5000);
      if (!vProfile) return { ok: false, error: "请指定模型接口配置" };
      async function _vImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-veh-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      const _parseJSON = (t) => { try { return JSON.parse(String(t||"").match(/\{[\s\S]*\}/)?.[0]||"{}"); } catch(_){ return {}; } };

      if (commandId === "vehicle.ai.analyze") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "分析车辆照片，以JSON返回：{\"plate\":\"车牌\",\"brand\":\"品牌\",\"color\":\"颜色\",\"isPanoramic\":bool,\"is45Degree\":bool,\"hasModification\":bool,\"description\":\"描述\"。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆AI分析完成", vars: { [V("plateVar","plate")]: String(d.plate||""), [V("brandVar","brand")]: String(d.brand||""), [V("colorVar","color")]: String(d.color||""), [V("panoVar","isPanoramic")]: !!d.isPanoramic, [V("degVar","is45Degree")]: !!d.is45Degree, [V("modVar","hasModification")]: !!d.hasModification, [V("descVar","vehicleDesc")]: String(d.description||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.plate") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车牌号，只返回车牌字符串。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车牌AI识别："+String(r.text||"").trim(), vars: { [V("var","plate")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.brand") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车标品牌，只返回品牌名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "车标AI识别："+String(r.text||"").trim(), vars: { [V("var","brand")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.color") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "识别车身颜色，只返回颜色名。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        return { ok: true, detail: "颜色AI识别："+String(r.text||"").trim(), vars: { [V("var","color")]: String(r.text||"").trim() }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.isPanoramic") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否拍到完整车身（全景）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "全景AI判断："+(v?"是":"否"), vars: { [V("var","isPanoramic")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.is45Degree") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "这张照片是否从45度角拍摄（前侧/后侧角）？只返回 true 或 false。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const v = /true/i.test(String(r.text||""));
        return { ok: true, detail: "45°AI判断："+(v?"是":"否"), vars: { [V("var","is45Degree")]: v }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.compare") {
        const imgA = String(V("imageA","")||""), imgB = String(V("imageB","")||"");
        if (!imgA || !imgB) return { ok: false, error: "请指定两张图片" };
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: imgA, question: "对比车辆照片判断是否同一辆。JSON:{\"isSameCar\":bool,\"similarity\":0-100,\"reason\":\"\"}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "车辆对比："+(d.isSameCar?"同一辆":"不同"), vars: { [V("sameVar","isSameCar")]: !!d.isSameCar, [V("simVar","similarity")]: Number(d.similarity)||0, [V("reasonVar","reason")]: String(d.reason||"") }, usage: r.usage||null };
      }
      if (commandId === "vehicle.ai.detectDamage") {
        const vi = await _vImg("image"); if (!vi.ok) return vi;
        const r = await LlmEngine.runImageQA({ profile: vProfile, image: vi.path, question: "检测车辆损伤。JSON:{\"hasDamage\":bool,\"damageDesc\":\"\",\"damageAreas\":[]}。只返回JSON。", model: vModel, timeoutMs: vTimeout });
        if (!r.ok) return { ok: false, error: r.error };
        const d = _parseJSON(r.text);
        return { ok: true, detail: "损伤AI检测："+(d.hasDamage?"有":"无"), vars: { [V("damageVar","hasDamage")]: !!d.hasDamage, [V("descVar","damageDesc")]: String(d.damageDesc||""), [V("areasVar","damageAreas")]: Array.isArray(d.damageAreas)?d.damageAreas:[] }, usage: r.usage||null };
      }
    },

  "vehicle.local.analyze": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const VE = require("../vehicle-local-engine.js");
      async function _lvImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-vehlocal-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      if (commandId === "vehicle.local.analyze") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.analyzeLocal(vi.path);
        return { ok: true, detail: "车辆本地分析完成 · " + (r.plate||r.color||""), vars: { [V("plateVar","plate")]: r.plate, [V("colorVar","color")]: r.color, [V("panoVar","isPanoramic")]: r.isPanoramic, [V("degVar","is45Degree")]: r.is45Degree, [V("modVar","hasModification")]: r.hasModification, [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } };
      }
      if (commandId === "vehicle.local.plate") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.recognizePlate(vi.path);
        return { ok: r.ok, detail: r.ok ? "车牌OCR："+r.plate : r.error, vars: r.ok ? { [V("var","plate")]: r.plate } : undefined };
      }
      if (commandId === "vehicle.local.brand") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.matchBrand(vi.path);
        return { ok: r.ok, detail: r.ok ? "车标匹配："+(r.brand||r.error) : r.error, vars: r.ok ? { [V("var","brand")]: r.brand } : undefined };
      }
      if (commandId === "vehicle.local.color") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.analyzeColor(vi.path);
        return { ok: r.ok, detail: r.ok ? "颜色分析："+r.color : r.error, vars: r.ok ? { [V("var","color")]: r.color } : undefined };
      }
      if (commandId === "vehicle.local.isPanoramic") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectPanoramic(vi.path);
        return { ok: r.ok, detail: r.ok ? "全景检测："+(r.isPanoramic?"是":"否") : r.error, vars: r.ok ? { [V("var","isPanoramic")]: r.isPanoramic } : undefined };
      }
      if (commandId === "vehicle.local.is45Degree") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detect45Degree(vi.path);
        return { ok: r.ok, detail: r.ok ? "45°检测："+(r.is45Degree?"是":"否") : r.error, vars: r.ok ? { [V("var","is45Degree")]: r.is45Degree } : undefined };
      }
      if (commandId === "vehicle.local.detectMod") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectModification(vi.path);
        return { ok: r.ok, detail: r.ok ? "改装检测："+(r.hasModification?"有":"无") : r.error, vars: r.ok ? { [V("var","hasModification")]: r.hasModification } : undefined };
      }
      if (commandId === "vehicle.local.detectDamage") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectDamage(vi.path);
        return { ok: r.ok, detail: r.ok ? "损伤检测："+(r.hasDamage?"有":"无") : r.error, vars: r.ok ? { [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } : undefined };
      }
    },

  "vehicle.local.plate": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const VE = require("../vehicle-local-engine.js");
      async function _lvImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-vehlocal-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      if (commandId === "vehicle.local.analyze") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.analyzeLocal(vi.path);
        return { ok: true, detail: "车辆本地分析完成 · " + (r.plate||r.color||""), vars: { [V("plateVar","plate")]: r.plate, [V("colorVar","color")]: r.color, [V("panoVar","isPanoramic")]: r.isPanoramic, [V("degVar","is45Degree")]: r.is45Degree, [V("modVar","hasModification")]: r.hasModification, [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } };
      }
      if (commandId === "vehicle.local.plate") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.recognizePlate(vi.path);
        return { ok: r.ok, detail: r.ok ? "车牌OCR："+r.plate : r.error, vars: r.ok ? { [V("var","plate")]: r.plate } : undefined };
      }
      if (commandId === "vehicle.local.brand") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.matchBrand(vi.path);
        return { ok: r.ok, detail: r.ok ? "车标匹配："+(r.brand||r.error) : r.error, vars: r.ok ? { [V("var","brand")]: r.brand } : undefined };
      }
      if (commandId === "vehicle.local.color") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.analyzeColor(vi.path);
        return { ok: r.ok, detail: r.ok ? "颜色分析："+r.color : r.error, vars: r.ok ? { [V("var","color")]: r.color } : undefined };
      }
      if (commandId === "vehicle.local.isPanoramic") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectPanoramic(vi.path);
        return { ok: r.ok, detail: r.ok ? "全景检测："+(r.isPanoramic?"是":"否") : r.error, vars: r.ok ? { [V("var","isPanoramic")]: r.isPanoramic } : undefined };
      }
      if (commandId === "vehicle.local.is45Degree") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detect45Degree(vi.path);
        return { ok: r.ok, detail: r.ok ? "45°检测："+(r.is45Degree?"是":"否") : r.error, vars: r.ok ? { [V("var","is45Degree")]: r.is45Degree } : undefined };
      }
      if (commandId === "vehicle.local.detectMod") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectModification(vi.path);
        return { ok: r.ok, detail: r.ok ? "改装检测："+(r.hasModification?"有":"无") : r.error, vars: r.ok ? { [V("var","hasModification")]: r.hasModification } : undefined };
      }
      if (commandId === "vehicle.local.detectDamage") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectDamage(vi.path);
        return { ok: r.ok, detail: r.ok ? "损伤检测："+(r.hasDamage?"有":"无") : r.error, vars: r.ok ? { [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } : undefined };
      }
    },

  "vehicle.local.brand": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const VE = require("../vehicle-local-engine.js");
      async function _lvImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-vehlocal-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      if (commandId === "vehicle.local.analyze") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.analyzeLocal(vi.path);
        return { ok: true, detail: "车辆本地分析完成 · " + (r.plate||r.color||""), vars: { [V("plateVar","plate")]: r.plate, [V("colorVar","color")]: r.color, [V("panoVar","isPanoramic")]: r.isPanoramic, [V("degVar","is45Degree")]: r.is45Degree, [V("modVar","hasModification")]: r.hasModification, [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } };
      }
      if (commandId === "vehicle.local.plate") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.recognizePlate(vi.path);
        return { ok: r.ok, detail: r.ok ? "车牌OCR："+r.plate : r.error, vars: r.ok ? { [V("var","plate")]: r.plate } : undefined };
      }
      if (commandId === "vehicle.local.brand") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.matchBrand(vi.path);
        return { ok: r.ok, detail: r.ok ? "车标匹配："+(r.brand||r.error) : r.error, vars: r.ok ? { [V("var","brand")]: r.brand } : undefined };
      }
      if (commandId === "vehicle.local.color") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.analyzeColor(vi.path);
        return { ok: r.ok, detail: r.ok ? "颜色分析："+r.color : r.error, vars: r.ok ? { [V("var","color")]: r.color } : undefined };
      }
      if (commandId === "vehicle.local.isPanoramic") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectPanoramic(vi.path);
        return { ok: r.ok, detail: r.ok ? "全景检测："+(r.isPanoramic?"是":"否") : r.error, vars: r.ok ? { [V("var","isPanoramic")]: r.isPanoramic } : undefined };
      }
      if (commandId === "vehicle.local.is45Degree") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detect45Degree(vi.path);
        return { ok: r.ok, detail: r.ok ? "45°检测："+(r.is45Degree?"是":"否") : r.error, vars: r.ok ? { [V("var","is45Degree")]: r.is45Degree } : undefined };
      }
      if (commandId === "vehicle.local.detectMod") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectModification(vi.path);
        return { ok: r.ok, detail: r.ok ? "改装检测："+(r.hasModification?"有":"无") : r.error, vars: r.ok ? { [V("var","hasModification")]: r.hasModification } : undefined };
      }
      if (commandId === "vehicle.local.detectDamage") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectDamage(vi.path);
        return { ok: r.ok, detail: r.ok ? "损伤检测："+(r.hasDamage?"有":"无") : r.error, vars: r.ok ? { [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } : undefined };
      }
    },

  "vehicle.local.color": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const VE = require("../vehicle-local-engine.js");
      async function _lvImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-vehlocal-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      if (commandId === "vehicle.local.analyze") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.analyzeLocal(vi.path);
        return { ok: true, detail: "车辆本地分析完成 · " + (r.plate||r.color||""), vars: { [V("plateVar","plate")]: r.plate, [V("colorVar","color")]: r.color, [V("panoVar","isPanoramic")]: r.isPanoramic, [V("degVar","is45Degree")]: r.is45Degree, [V("modVar","hasModification")]: r.hasModification, [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } };
      }
      if (commandId === "vehicle.local.plate") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.recognizePlate(vi.path);
        return { ok: r.ok, detail: r.ok ? "车牌OCR："+r.plate : r.error, vars: r.ok ? { [V("var","plate")]: r.plate } : undefined };
      }
      if (commandId === "vehicle.local.brand") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.matchBrand(vi.path);
        return { ok: r.ok, detail: r.ok ? "车标匹配："+(r.brand||r.error) : r.error, vars: r.ok ? { [V("var","brand")]: r.brand } : undefined };
      }
      if (commandId === "vehicle.local.color") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.analyzeColor(vi.path);
        return { ok: r.ok, detail: r.ok ? "颜色分析："+r.color : r.error, vars: r.ok ? { [V("var","color")]: r.color } : undefined };
      }
      if (commandId === "vehicle.local.isPanoramic") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectPanoramic(vi.path);
        return { ok: r.ok, detail: r.ok ? "全景检测："+(r.isPanoramic?"是":"否") : r.error, vars: r.ok ? { [V("var","isPanoramic")]: r.isPanoramic } : undefined };
      }
      if (commandId === "vehicle.local.is45Degree") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detect45Degree(vi.path);
        return { ok: r.ok, detail: r.ok ? "45°检测："+(r.is45Degree?"是":"否") : r.error, vars: r.ok ? { [V("var","is45Degree")]: r.is45Degree } : undefined };
      }
      if (commandId === "vehicle.local.detectMod") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectModification(vi.path);
        return { ok: r.ok, detail: r.ok ? "改装检测："+(r.hasModification?"有":"无") : r.error, vars: r.ok ? { [V("var","hasModification")]: r.hasModification } : undefined };
      }
      if (commandId === "vehicle.local.detectDamage") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectDamage(vi.path);
        return { ok: r.ok, detail: r.ok ? "损伤检测："+(r.hasDamage?"有":"无") : r.error, vars: r.ok ? { [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } : undefined };
      }
    },

  "vehicle.local.isPanoramic": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const VE = require("../vehicle-local-engine.js");
      async function _lvImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-vehlocal-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      if (commandId === "vehicle.local.analyze") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.analyzeLocal(vi.path);
        return { ok: true, detail: "车辆本地分析完成 · " + (r.plate||r.color||""), vars: { [V("plateVar","plate")]: r.plate, [V("colorVar","color")]: r.color, [V("panoVar","isPanoramic")]: r.isPanoramic, [V("degVar","is45Degree")]: r.is45Degree, [V("modVar","hasModification")]: r.hasModification, [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } };
      }
      if (commandId === "vehicle.local.plate") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.recognizePlate(vi.path);
        return { ok: r.ok, detail: r.ok ? "车牌OCR："+r.plate : r.error, vars: r.ok ? { [V("var","plate")]: r.plate } : undefined };
      }
      if (commandId === "vehicle.local.brand") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.matchBrand(vi.path);
        return { ok: r.ok, detail: r.ok ? "车标匹配："+(r.brand||r.error) : r.error, vars: r.ok ? { [V("var","brand")]: r.brand } : undefined };
      }
      if (commandId === "vehicle.local.color") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.analyzeColor(vi.path);
        return { ok: r.ok, detail: r.ok ? "颜色分析："+r.color : r.error, vars: r.ok ? { [V("var","color")]: r.color } : undefined };
      }
      if (commandId === "vehicle.local.isPanoramic") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectPanoramic(vi.path);
        return { ok: r.ok, detail: r.ok ? "全景检测："+(r.isPanoramic?"是":"否") : r.error, vars: r.ok ? { [V("var","isPanoramic")]: r.isPanoramic } : undefined };
      }
      if (commandId === "vehicle.local.is45Degree") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detect45Degree(vi.path);
        return { ok: r.ok, detail: r.ok ? "45°检测："+(r.is45Degree?"是":"否") : r.error, vars: r.ok ? { [V("var","is45Degree")]: r.is45Degree } : undefined };
      }
      if (commandId === "vehicle.local.detectMod") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectModification(vi.path);
        return { ok: r.ok, detail: r.ok ? "改装检测："+(r.hasModification?"有":"无") : r.error, vars: r.ok ? { [V("var","hasModification")]: r.hasModification } : undefined };
      }
      if (commandId === "vehicle.local.detectDamage") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectDamage(vi.path);
        return { ok: r.ok, detail: r.ok ? "损伤检测："+(r.hasDamage?"有":"无") : r.error, vars: r.ok ? { [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } : undefined };
      }
    },

  "vehicle.local.is45Degree": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const VE = require("../vehicle-local-engine.js");
      async function _lvImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-vehlocal-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      if (commandId === "vehicle.local.analyze") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.analyzeLocal(vi.path);
        return { ok: true, detail: "车辆本地分析完成 · " + (r.plate||r.color||""), vars: { [V("plateVar","plate")]: r.plate, [V("colorVar","color")]: r.color, [V("panoVar","isPanoramic")]: r.isPanoramic, [V("degVar","is45Degree")]: r.is45Degree, [V("modVar","hasModification")]: r.hasModification, [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } };
      }
      if (commandId === "vehicle.local.plate") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.recognizePlate(vi.path);
        return { ok: r.ok, detail: r.ok ? "车牌OCR："+r.plate : r.error, vars: r.ok ? { [V("var","plate")]: r.plate } : undefined };
      }
      if (commandId === "vehicle.local.brand") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.matchBrand(vi.path);
        return { ok: r.ok, detail: r.ok ? "车标匹配："+(r.brand||r.error) : r.error, vars: r.ok ? { [V("var","brand")]: r.brand } : undefined };
      }
      if (commandId === "vehicle.local.color") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.analyzeColor(vi.path);
        return { ok: r.ok, detail: r.ok ? "颜色分析："+r.color : r.error, vars: r.ok ? { [V("var","color")]: r.color } : undefined };
      }
      if (commandId === "vehicle.local.isPanoramic") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectPanoramic(vi.path);
        return { ok: r.ok, detail: r.ok ? "全景检测："+(r.isPanoramic?"是":"否") : r.error, vars: r.ok ? { [V("var","isPanoramic")]: r.isPanoramic } : undefined };
      }
      if (commandId === "vehicle.local.is45Degree") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detect45Degree(vi.path);
        return { ok: r.ok, detail: r.ok ? "45°检测："+(r.is45Degree?"是":"否") : r.error, vars: r.ok ? { [V("var","is45Degree")]: r.is45Degree } : undefined };
      }
      if (commandId === "vehicle.local.detectMod") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectModification(vi.path);
        return { ok: r.ok, detail: r.ok ? "改装检测："+(r.hasModification?"有":"无") : r.error, vars: r.ok ? { [V("var","hasModification")]: r.hasModification } : undefined };
      }
      if (commandId === "vehicle.local.detectDamage") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectDamage(vi.path);
        return { ok: r.ok, detail: r.ok ? "损伤检测："+(r.hasDamage?"有":"无") : r.error, vars: r.ok ? { [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } : undefined };
      }
    },

  "vehicle.local.detectMod": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const VE = require("../vehicle-local-engine.js");
      async function _lvImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-vehlocal-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      if (commandId === "vehicle.local.analyze") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.analyzeLocal(vi.path);
        return { ok: true, detail: "车辆本地分析完成 · " + (r.plate||r.color||""), vars: { [V("plateVar","plate")]: r.plate, [V("colorVar","color")]: r.color, [V("panoVar","isPanoramic")]: r.isPanoramic, [V("degVar","is45Degree")]: r.is45Degree, [V("modVar","hasModification")]: r.hasModification, [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } };
      }
      if (commandId === "vehicle.local.plate") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.recognizePlate(vi.path);
        return { ok: r.ok, detail: r.ok ? "车牌OCR："+r.plate : r.error, vars: r.ok ? { [V("var","plate")]: r.plate } : undefined };
      }
      if (commandId === "vehicle.local.brand") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.matchBrand(vi.path);
        return { ok: r.ok, detail: r.ok ? "车标匹配："+(r.brand||r.error) : r.error, vars: r.ok ? { [V("var","brand")]: r.brand } : undefined };
      }
      if (commandId === "vehicle.local.color") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.analyzeColor(vi.path);
        return { ok: r.ok, detail: r.ok ? "颜色分析："+r.color : r.error, vars: r.ok ? { [V("var","color")]: r.color } : undefined };
      }
      if (commandId === "vehicle.local.isPanoramic") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectPanoramic(vi.path);
        return { ok: r.ok, detail: r.ok ? "全景检测："+(r.isPanoramic?"是":"否") : r.error, vars: r.ok ? { [V("var","isPanoramic")]: r.isPanoramic } : undefined };
      }
      if (commandId === "vehicle.local.is45Degree") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detect45Degree(vi.path);
        return { ok: r.ok, detail: r.ok ? "45°检测："+(r.is45Degree?"是":"否") : r.error, vars: r.ok ? { [V("var","is45Degree")]: r.is45Degree } : undefined };
      }
      if (commandId === "vehicle.local.detectMod") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectModification(vi.path);
        return { ok: r.ok, detail: r.ok ? "改装检测："+(r.hasModification?"有":"无") : r.error, vars: r.ok ? { [V("var","hasModification")]: r.hasModification } : undefined };
      }
      if (commandId === "vehicle.local.detectDamage") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectDamage(vi.path);
        return { ok: r.ok, detail: r.ok ? "损伤检测："+(r.hasDamage?"有":"无") : r.error, vars: r.ok ? { [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } : undefined };
      }
    },

  "vehicle.local.detectDamage": async function (ins, ctx) {
    const { V, vars, fs, app, resolveVars, resolveMessage, sleep } = ctx;
    
      const VE = require("../vehicle-local-engine.js");
      async function _lvImg(key) {
        let img = String(V(key, "") || "");
        if (!img) {
          const sp = require("os").tmpdir() + "/cyagent-vehlocal-" + Date.now() + ".png";
          const shot = await SysEngine.screenshot(sp, {});
          if (!shot.ok) return { ok: false, error: shot.error };
          img = shot.path;
        }
        return { ok: true, path: img };
      }
      if (commandId === "vehicle.local.analyze") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.analyzeLocal(vi.path);
        return { ok: true, detail: "车辆本地分析完成 · " + (r.plate||r.color||""), vars: { [V("plateVar","plate")]: r.plate, [V("colorVar","color")]: r.color, [V("panoVar","isPanoramic")]: r.isPanoramic, [V("degVar","is45Degree")]: r.is45Degree, [V("modVar","hasModification")]: r.hasModification, [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } };
      }
      if (commandId === "vehicle.local.plate") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = await VE.recognizePlate(vi.path);
        return { ok: r.ok, detail: r.ok ? "车牌OCR："+r.plate : r.error, vars: r.ok ? { [V("var","plate")]: r.plate } : undefined };
      }
      if (commandId === "vehicle.local.brand") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.matchBrand(vi.path);
        return { ok: r.ok, detail: r.ok ? "车标匹配："+(r.brand||r.error) : r.error, vars: r.ok ? { [V("var","brand")]: r.brand } : undefined };
      }
      if (commandId === "vehicle.local.color") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.analyzeColor(vi.path);
        return { ok: r.ok, detail: r.ok ? "颜色分析："+r.color : r.error, vars: r.ok ? { [V("var","color")]: r.color } : undefined };
      }
      if (commandId === "vehicle.local.isPanoramic") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectPanoramic(vi.path);
        return { ok: r.ok, detail: r.ok ? "全景检测："+(r.isPanoramic?"是":"否") : r.error, vars: r.ok ? { [V("var","isPanoramic")]: r.isPanoramic } : undefined };
      }
      if (commandId === "vehicle.local.is45Degree") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detect45Degree(vi.path);
        return { ok: r.ok, detail: r.ok ? "45°检测："+(r.is45Degree?"是":"否") : r.error, vars: r.ok ? { [V("var","is45Degree")]: r.is45Degree } : undefined };
      }
      if (commandId === "vehicle.local.detectMod") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectModification(vi.path);
        return { ok: r.ok, detail: r.ok ? "改装检测："+(r.hasModification?"有":"无") : r.error, vars: r.ok ? { [V("var","hasModification")]: r.hasModification } : undefined };
      }
      if (commandId === "vehicle.local.detectDamage") {
        const vi = await _lvImg("image"); if (!vi.ok) return vi;
        const r = VE.detectDamage(vi.path);
        return { ok: r.ok, detail: r.ok ? "损伤检测："+(r.hasDamage?"有":"无") : r.error, vars: r.ok ? { [V("damageVar","hasDamage")]: r.hasDamage, [V("descVar","damageDesc")]: r.damageDesc } : undefined };
      }
    },

};
