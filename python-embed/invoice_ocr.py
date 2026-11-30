# -*- coding: utf-8 -*-
"""
发票 OCR 识别脚本
支持：扫描件发票 / 拍照发票
依赖：RapidOCR / OpenCV / numpy
"""

import sys
import os
import json

# 设置标准输出编码为 UTF-8
sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

def preprocess_image(image_path):
    """
    图像预处理
    """
    import cv2
    import numpy as np
    
    # 中文路径处理
    img = cv2.imdecode(np.fromfile(image_path, dtype=np.uint8), flags=cv2.IMREAD_COLOR)
    
    if img is None:
        raise ValueError(f"无法读取图片: {image_path}")
    
    # 转灰度
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    
    # 二值化（OTSU 自适应阈值）
    _, binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    
    # 去噪（中值滤波）
    denoised = cv2.medianBlur(binary, 3)
    
    return denoised


def ocr_image(image_path):
    """
    OCR 识别
    """
    from rapidocr_onnxruntime import RapidOCR
    
    # 预处理
    processed = preprocess_image(image_path)
    
    # OCR 识别
    engine = RapidOCR()
    result, _ = engine(processed)
    
    if not result:
        return ''
    
    # 提取文本（按位置排序：从上到下，从左到右）
    texts = []
    for item in result:
        box, text, score = item
        if score > 0.5:  # 置信度过滤
            texts.append(text)
    
    return '\n'.join(texts)


def main():
    if len(sys.argv) < 2:
        print(json.dumps({'ok': False, 'error': '缺少参数：图片路径'}))
        return
    
    image_path = sys.argv[1]
    
    if not os.path.exists(image_path):
        print(json.dumps({'ok': False, 'error': f'文件不存在: {image_path}'}))
        return
    
    try:
        text = ocr_image(image_path)
        print(text)
    except Exception as e:
        print(json.dumps({'ok': False, 'error': str(e)}))


if __name__ == '__main__':
    main()
