# -*- coding: utf-8 -*-
"""
PDF 转图片脚本
用法: python pdf_to_img.py <input.pdf> <output.png>
"""

import sys
import os

# 设置标准输出编码为 UTF-8
sys.stdout.reconfigure(encoding='utf-8')
sys.stderr.reconfigure(encoding='utf-8')

def pdf_to_image(pdf_path, output_path):
    """
    将 PDF 转换为图片
    """
    import pymupdf as fitz  # PyMuPDF
    
    # 打开 PDF
    doc = fitz.open(pdf_path)
    
    # 获取第一页
    page = doc[0]
    
    # 设置缩放比例（提高清晰度）
    zoom = 2.0
    mat = fitz.Matrix(zoom, zoom)
    
    # 渲染为图片
    pix = page.get_pixmap(matrix=mat)
    
    # 保存图片
    pix.save(output_path)
    
    # 关闭文档
    doc.close()
    
    return True

def main():
    if len(sys.argv) < 3:
        print("用法: python pdf_to_img.py <input.pdf> <output.png>")
        return
    
    pdf_path = sys.argv[1]
    output_path = sys.argv[2]
    
    if not os.path.exists(pdf_path):
        print(f"文件不存在: {pdf_path}")
        return
    
    try:
        pdf_to_image(pdf_path, output_path)
        print(f"转换成功: {output_path}")
    except Exception as e:
        print(f"转换失败: {str(e)}")

if __name__ == '__main__':
    main()
