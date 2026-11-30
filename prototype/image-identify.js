/**
 * 图片预览识别对话框
 * - 弹框显示图片
 * - 支持拖框选择区域
 * - 支持颜色智能识别
 * - 结果写入属性
 */
"use strict";

function createImageIdentifyDialog(imagePath, opts) {
  const o = opts || {};
  return new Promise((resolve) => {
    // 创建全屏遮罩
    const mask = document.createElement("div");
    mask.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,0.85);display:flex;align-items:center;justify-content:center;flex-direction:column;";
    
    // 主容器
    const container = document.createElement("div");
    container.style.cssText = "background:#1e1e1e;border-radius:12px;padding:16px;max-width:95vw;max-height:95vh;display:flex;flex-direction:column;gap:12px;";
    
    // 标题栏
    const titleBar = document.createElement("div");
    titleBar.style.cssText = "display:flex;align-items:center;justify-content:space-between;color:#fff;font-size:14px;";
    titleBar.innerHTML = `
      <div style="font-weight:600">📐 图片预览识别</div>
      <div style="display:flex;gap:8px;">
        <button class="btn sm ghost" id="img-id-close">✕ 关闭</button>
      </div>
    `;
    
    // 工具栏
    const toolbar = document.createElement("div");
    toolbar.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;align-items:center;";
    toolbar.innerHTML = `
      <button class="btn sm ${o.mode === 'region' ? 'primary' : 'ghost'}" id="img-id-region">📷 框选区域</button>
      <button class="btn sm ${o.mode === 'color' ? 'primary' : 'ghost'}" id="img-id-color">🎨 颜色识别</button>
      <select class="xl-sel" id="img-id-color-sel" style="width:100px;">
        <option value="黑色">黑色</option>
        <option value="白色">白色</option>
        <option value="蓝色">蓝色</option>
        <option value="红色">红色</option>
        <option value="绿色">绿色</option>
        <option value="自动" selected>自动</option>
      </select>
      <input class="xl-input" id="img-id-tolerance" type="number" value="30" min="5" max="100" style="width:70px;" title="颜色容差"/>
      <input class="xl-input" id="img-id-minarea" type="number" value="1000" min="100" step="100" style="width:80px;" title="最小面积"/>
      <button class="btn sm primary" id="img-id-execute">▶ 识别</button>
      <span style="color:#888;font-size:11px;margin-left:auto;" id="img-id-status">选择识别方式后点击「识别」</span>
    `;
    
    // 图片容器
    const imgWrap = document.createElement("div");
    imgWrap.style.cssText = "position:relative;overflow:auto;max-height:65vh;background:#111;border-radius:8px;";
    
    const img = document.createElement("img");
    img.style.cssText = "display:block;max-width:100%;height:auto;cursor:crosshair;";
    img.id = "img-id-canvas";
    
    // 识别结果覆盖层
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:absolute;top:0;left:0;pointer-events:none;";
    
    imgWrap.appendChild(img);
    imgWrap.appendChild(overlay);
    
    // 结果栏
    const resultBar = document.createElement("div");
    resultBar.style.cssText = "color:#ccc;font-size:12px;font-family:monospace;max-height:120px;overflow:auto;background:#111;padding:8px;border-radius:6px;";
    resultBar.innerHTML = "<span style='color:#666'>识别结果将显示在这里...</span>";
    
    // 按钮栏
    const btnBar = document.createElement("div");
    btnBar.style.cssText = "display:flex;gap:8px;justify-content:flex-end;";
    btnBar.innerHTML = `
      <button class="btn sm ghost" id="img-id-cancel">取消</button>
      <button class="btn sm primary" id="img-id-ok">✓ 使用结果</button>
    `;
    
    // 组装
    container.appendChild(titleBar);
    container.appendChild(toolbar);
    container.appendChild(imgWrap);
    container.appendChild(resultBar);
    container.appendChild(btnBar);
    mask.appendChild(container);
    document.body.appendChild(mask);
    
    // 加载图片
    let imgLoaded = false;
    let imgW = 0, imgH = 0;
    
    function loadImg() {
      // 支持 base64 和文件路径
      if (imagePath && imagePath.startsWith("data:")) {
        img.src = imagePath;
      } else if (imagePath) {
        // 通过 IPC 读取文件转 base64
        if (window.flowcraft && window.flowcraft.readFileAsDataUrl) {
          window.flowcraft.readFileAsDataUrl(imagePath).then((dataUrl) => {
            img.src = dataUrl;
          }).catch(() => {
            img.src = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect fill="#333" width="400" height="300"/><text fill="#888" x="200" y="150" text-anchor="middle">图片加载失败</text></svg>');
          });
        } else {
          img.src = "file:///" + imagePath.replace(/\\/g, "/");
        }
      }
    }
    
    img.onload = () => {
      imgLoaded = true;
      imgW = img.naturalWidth;
      imgH = img.naturalHeight;
      overlay.style.width = img.width + "px";
      overlay.style.height = img.height + "px";
      resultBar.innerHTML = `<span style="color:#4CAF50">✓ 图片已加载 (${imgW}×${imgH})</span> 选择识别方式后点击「识别」`;
    };
    
    loadImg();
    
    // ── 框选区域 ──
    let isDrawing = false;
    let drawStart = null;
    let drawRect = null;
    let mode = o.mode || "region"; // region | color
    
    function updateMode() {
      document.getElementById("img-id-region").className = "btn sm " + (mode === "region" ? "primary" : "ghost");
      document.getElementById("img-id-color").className = "btn sm " + (mode === "color" ? "primary" : "ghost");
      img.style.cursor = mode === "region" ? "crosshair" : "default";
    }
    
    document.getElementById("img-id-region").onclick = () => { mode = "region"; updateMode(); };
    document.getElementById("img-id-color").onclick = () => { mode = "color"; updateMode(); };
    updateMode();
    
    // 框选鼠标事件
    img.addEventListener("mousedown", (e) => {
      if (mode !== "region") return;
      e.preventDefault();
      isDrawing = true;
      const rect = img.getBoundingClientRect();
      drawStart = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      drawRect = document.createElement("div");
      drawRect.style.cssText = "position:absolute;border:2px dashed #00ff88;background:rgba(0,255,136,0.15);pointer-events:none;";
      overlay.appendChild(drawRect);
    });
    
    img.addEventListener("mousemove", (e) => {
      if (!isDrawing || !drawRect) return;
      const rect = img.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const lx = Math.min(drawStart.x, x);
      const ly = Math.min(drawStart.y, y);
      const w = Math.abs(x - drawStart.x);
      const h = Math.abs(y - drawStart.y);
      drawRect.style.left = lx + "px";
      drawRect.style.top = ly + "px";
      drawRect.style.width = w + "px";
      drawRect.style.height = h + "px";
    });
    
    img.addEventListener("mouseup", (e) => {
      if (!isDrawing || !drawRect) return;
      isDrawing = false;
      const rect = img.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const lx = Math.min(drawStart.x, x);
      const ly = Math.min(drawStart.y, y);
      const w = Math.abs(x - drawStart.x);
      const h = Math.abs(y - drawStart.y);
      
      // 转换为图片像素坐标
      const scaleX = imgW / img.width;
      const scaleY = imgH / img.height;
      const px = Math.round(lx * scaleX);
      const py = Math.round(ly * scaleY);
      const pw = Math.round(w * scaleX);
      const ph = Math.round(h * scaleY);
      
      if (pw > 5 && ph > 5) {
        resultBar.innerHTML = `<span style="color:#00ff88">📷 框选区域</span> x=${px}, y=${py}, w=${pw}, h=${ph} (像素)`;
        // 存储结果
        mask.dataset.result = JSON.stringify({ x: px, y: py, w: pw, h: ph });
      }
    });
    
    // ── 颜色识别 ──
    document.getElementById("img-id-execute").onclick = () => {
      if (!imgLoaded) {
        resultBar.innerHTML = '<span style="color:#ff6b6b">❌ 图片未加载</span>';
        return;
      }
      
      if (mode === "color") {
        resultBar.innerHTML = '<span style="color:#ffaa00">⏳ 正在识别...</span>';
        
        // 用 canvas 读取像素进行颜色识别
        const canvas = document.createElement("canvas");
        canvas.width = imgW;
        canvas.height = imgH;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, imgW, imgH);
        const data = imageData.data;
        
        const colorName = document.getElementById("img-id-color-sel").value;
        const tolerance = Number(document.getElementById("img-id-tolerance").value) || 30;
        const minArea = Number(document.getElementById("img-id-minarea").value) || 1000;
        
        // HSV 颜色分割 + BFS 连通区域
        function rgb2hsv(r, g, b) {
          r /= 255; g /= 255; b /= 255;
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const d = max - min;
          let h = 0;
          if (d > 0) {
            if (max === r) h = ((g - b) / d) % 6;
            else if (max === g) h = (b - r) / d + 2;
            else h = (r - g) / d + 4;
            h = Math.round(h * 60);
            if (h < 0) h += 360;
          }
          const s = max === 0 ? 0 : Math.round((d / max) * 100);
          const v = Math.round(max * 100);
          return { h, s, v };
        }
        
        // 生成掩码
        const mask2 = new Uint8Array(imgW * imgH);
        for (let i = 0; i < imgW * imgH; i++) {
          const o2 = i * 4;
          const hsv = rgb2hsv(data[o2], data[o2 + 1], data[o2 + 2]);
          let match = false;
          
          if (colorName === "黑色") match = hsv.v < 50;
          else if (colorName === "白色") match = hsv.v > 200 && hsv.s < 30;
          else if (colorName === "蓝色") match = hsv.h >= 100 - tolerance && hsv.h <= 130 + tolerance && hsv.s > 50;
          else if (colorName === "红色") match = (hsv.h <= 10 + tolerance || hsv.h >= 350 - tolerance) && hsv.s > 50;
          else if (colorName === "绿色") match = hsv.h >= 80 - tolerance && hsv.h <= 140 + tolerance && hsv.s > 50;
          else match = true; // 自动
          
          if (match) mask2[i] = 1;
        }
        
        // BFS 连通区域
        const visited = new Uint8Array(imgW * imgH);
        let bestRegion = null;
        let bestArea = 0;
        
        for (let y = 0; y < imgH; y++) {
          for (let x = 0; x < imgW; x++) {
            const idx = y * imgW + x;
            if (mask2[idx] && !visited[idx]) {
              const queue = [idx];
              visited[idx] = 1;
              let minX = x, maxX = x, minY = y, maxY = y;
              let area = 0;
              
              while (queue.length > 0) {
                const cur = queue.pop();
                const cy = Math.floor(cur / imgW);
                const cx = cur % imgW;
                area++;
                if (cx < minX) minX = cx;
                if (cx > maxX) maxX = cx;
                if (cy < minY) minY = cy;
                if (cy > maxY) maxY = cy;
                
                const neighbors = [cur - 1, cur + 1, cur - imgW, cur + imgW];
                for (const nIdx of neighbors) {
                  if (nIdx >= 0 && nIdx < imgW * imgH && mask2[nIdx] && !visited[nIdx]) {
                    const ny = Math.floor(nIdx / imgW);
                    const nx = nIdx % imgW;
                    if (Math.abs(nx - cx) + Math.abs(ny - cy) === 1) {
                      visited[nIdx] = 1;
                      queue.push(nIdx);
                    }
                  }
                }
              }
              
              if (area >= minArea && area > bestArea) {
                bestArea = area;
                bestRegion = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, area };
              }
            }
          }
        }
        
        if (bestRegion) {
          // 在 overlay 上画高亮矩形
          const scaleX = img.width / imgW;
          const scaleY = img.height / imgH;
          const hl = document.createElement("div");
          hl.style.cssText = `position:absolute;border:3px solid #ff6b6b;background:rgba(255,107,107,0.2);left:${Math.round(bestRegion.x * scaleX)}px;top:${Math.round(bestRegion.y * scaleY)}px;width:${Math.round(bestRegion.w * scaleX)}px;height:${Math.round(bestRegion.h * scaleY)}px;pointer-events:none;`;
          overlay.appendChild(hl);
          
          resultBar.innerHTML = `<span style="color:#ff6b6b">🎨 颜色识别(${colorName})</span> x=${bestRegion.x}, y=${bestRegion.y}, w=${bestRegion.w}, h=${bestRegion.h} (面积=${bestRegion.area})`;
          mask.dataset.result = JSON.stringify(bestRegion);
        } else {
          resultBar.innerHTML = `<span style="color:#ffaa00">⚠ 未检测到符合条件的区域（颜色=${colorName}, 容差=${tolerance}, 最小面积=${minArea}）</span>`;
        }
      }
    };
    
    // ── 关闭/确认 ──
    function close(val) {
      mask.remove();
      resolve(val);
    }
    
    document.getElementById("img-id-close").onclick = () => close(null);
    document.getElementById("img-id-cancel").onclick = () => close(null);
    document.getElementById("img-id-ok").onclick = () => {
      const result = mask.dataset.result;
      close(result ? JSON.parse(result) : null);
    };
    
    mask.onclick = (e) => { if (e.target === mask) close(null); };
  });
}

// 导出
if (typeof module !== "undefined") module.exports = { createImageIdentifyDialog };
if (typeof window !== "undefined") window.ImageIdentifyDialog = { create: createImageIdentifyDialog };
