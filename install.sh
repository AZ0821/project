#!/bin/bash
set -e
echo "=== CYAgent Linux 完整安装 ==="
sudo apt update
sudo apt install -y nodejs npm python3 python3-pip python3-venv
sudo apt install -y libreoffice libreoffice-l10n-zh-cn xdotool wmctrl scrot xclip
sudo apt install -y libnss3 libatk-bridge2.0-0 libdrm2 libxkbcommon0 libgbm1
npm install playwright
npx playwright install chromium
sudo mkdir -p /opt/cyagent
sudo cp -r * /opt/cyagent/
cd /opt/cyagent
source python-embed/Scripts/activate 2>/dev/null || python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt 2>/dev/null || pip install python-docx openpyxl python-pptx rapidocr-onnxruntime opencv-python-headless numpy pymupdf ddddocr onnxruntime
echo "=== 安装完成 ==="
