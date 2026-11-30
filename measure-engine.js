/**
 * 测量引擎 - 屏幕坐标/距离/区域测量
 */
"use strict";
const { execSync } = require("child_process");

class MeasureEngine {
  /** 获取屏幕尺寸 */
  static async getScreenSize() {
    try {
      const result = execSync("xdpyinfo | grep dimensions", { encoding: "utf8" });
      const match = result.match(/(\d+)x(\d+)/);
      if (match) return { ok: true, width: parseInt(match[1]), height: parseInt(match[2]) };
      return { ok: false, error: "无法获取屏幕尺寸" };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /** 获取鼠标位置 */
  static async getMousePos() {
    try {
      const result = execSync("xdotool getmouselocation", { encoding: "utf8" });
      const match = result.match(/x:(\d+)\s+y:(\d+)/);
      if (match) return { ok: true, x: parseInt(match[1]), y: parseInt(match[2]) };
      return { ok: false, error: "无法获取鼠标位置" };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /** 计算两点距离 */
  static distance(x1, y1, x2, y2) {
    return Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
  }

  /** 计算区域中心 */
  static center(x, y, w, h) {
    return { x: x + w / 2, y: y + h / 2 };
  }

  /** 判断点是否在区域内 */
  static isInside(px, py, x, y, w, h) {
    return px >= x && px <= x + w && py >= y && py <= y + h;
  }

  /** 获取窗口尺寸 */
  static async getWindowRect(windowId) {
    try {
      const result = execSync(`xdotool getwindowgeometry ${windowId}`, { encoding: "utf8" });
      const posMatch = result.match(/Position:\s*(\d+),(\d+)/);
      const sizeMatch = result.match(/Geometry:\s*(\d+)x(\d+)/);
      if (posMatch && sizeMatch) {
        return {
          ok: true,
          x: parseInt(posMatch[1]), y: parseInt(posMatch[2]),
          width: parseInt(sizeMatch[1]), height: parseInt(sizeMatch[2]),
        };
      }
      return { ok: false, error: "无法获取窗口几何信息" };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  /** 缩放坐标（DPI 适配） */
  static scaleCoord(x, y, fromDPI = 96, toDPI = 96) {
    const ratio = toDPI / fromDPI;
    return { x: Math.round(x * ratio), y: Math.round(y * ratio) };
  }
}

module.exports = { MeasureEngine };
