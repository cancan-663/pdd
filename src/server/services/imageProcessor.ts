import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { CACHE_IMAGES_DIR } from '../paths.js';
import type {
  ImageAsset,
  ImageCheckSummary,
  ImageFitMode,
  ImageRole,
} from '../../shared/types.js';

const MAX_MAIN_BYTES = 2 * 1024 * 1024; // 2MB
const MAX_SKU_BYTES = 1.5 * 1024 * 1024; // 1.5MB
const MAX_DETAIL_BYTES = 2 * 1024 * 1024; // 2MB

const FIT_MODE_LABEL: Record<ImageFitMode, string> = {
  white: '白边居中至正方形',
  edge: '取边缘主色填充至正方形',
  blur: '模糊延展背景至正方形',
  cover: '居中裁剪至正方形',
};

export async function processImageAsset(
  productId: string,
  asset: ImageAsset,
  fitMode: ImageFitMode = 'white',
): Promise<ImageAsset> {
  if (!fs.existsSync(asset.originalPath)) {
    return {
      ...asset,
      complianceStatus: 'error',
      complianceNote: `原图文件不存在: ${asset.originalPath}`,
    };
  }

  try {
    const stat = fs.statSync(asset.originalPath);
    const meta = await sharp(asset.originalPath).metadata();
    const width = meta.width || 0;
    const height = meta.height || 0;

    if (width === 0 || height === 0) {
      return {
        ...asset,
        sizeBytes: stat.size,
        complianceStatus: 'error',
        complianceNote: '无法识别图片分辨率或文件已损坏',
      };
    }

    const outDir = path.join(CACHE_IMAGES_DIR, productId);
    fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, `${asset.id}.jpg`);

    const notes: string[] = [];
    let needsTransform = false;

    if (asset.role === 'main' || asset.role === 'sku') {
      const targetMin = asset.role === 'main' ? 800 : 800;
      const maxBytes = asset.role === 'main' ? MAX_MAIN_BYTES : MAX_SKU_BYTES;
      const ratioDiff = Math.abs(width - height) / Math.max(width, height);

      if (ratioDiff > 0.03) {
        needsTransform = true;
        notes.push(`比例 ${width}x${height} 非1:1，已${FIT_MODE_LABEL[fitMode]}`);
      }
      if (width < targetMin || height < targetMin) {
        needsTransform = true;
        notes.push(`分辨率 ${width}x${height} 偏小，已放大至 ${targetMin}x${targetMin}`);
      }
      if (width > 1600 || height > 1600) {
        needsTransform = true;
        notes.push(`分辨率 ${width}x${height} 过大，已优化至 1200x1200`);
      }
      if (stat.size > maxBytes) {
        needsTransform = true;
        notes.push(`体积 ${(stat.size / 1024 / 1024).toFixed(2)}MB 超限，已轻量压缩`);
      }

      if (!needsTransform && (meta.format === 'jpeg' || meta.format === 'png')) {
        return {
          ...asset,
          width,
          height,
          sizeBytes: stat.size,
          processedPath: asset.originalPath,
          processedWidth: width,
          processedHeight: height,
          processedSizeBytes: stat.size,
          complianceStatus: 'ok',
          complianceNote: `合规 (${width}x${height}, ${(stat.size / 1024).toFixed(0)}KB)`,
        };
      }

      const targetSize = Math.min(Math.max(width, height, targetMin), 1200);
      await renderSquareJpeg(asset.originalPath, outPath, targetSize, maxBytes, fitMode);
      const outStat = fs.statSync(outPath);
      return {
        ...asset,
        width,
        height,
        sizeBytes: stat.size,
        processedPath: outPath,
        processedWidth: targetSize,
        processedHeight: targetSize,
        processedSizeBytes: outStat.size,
        complianceStatus: 'auto_fixed',
        complianceNote:
          notes.length > 0
            ? notes.join('；')
            : `已转换为标准 JPG (${targetSize}x${targetSize})`,
      };
    }

    // detail 详情图处理：宽度保持 750~1200，高度不强求正方形但单张限体积
    if (width < 480) {
      needsTransform = true;
      notes.push(`详情图宽度 ${width}px 偏窄，已放大至 750px 宽`);
    } else if (width > 1200) {
      needsTransform = true;
      notes.push(`详情图宽度 ${width}px 过宽，已等比缩放至 790px 宽`);
    }
    if (stat.size > MAX_DETAIL_BYTES) {
      needsTransform = true;
      notes.push(`体积 ${(stat.size / 1024 / 1024).toFixed(2)}MB 超限，已压缩`);
    }

    if (!needsTransform && (meta.format === 'jpeg' || meta.format === 'png')) {
      return {
        ...asset,
        width,
        height,
        sizeBytes: stat.size,
        processedPath: asset.originalPath,
        processedWidth: width,
        processedHeight: height,
        processedSizeBytes: stat.size,
        complianceStatus: 'ok',
        complianceNote: `合规 (${width}x${height}, ${(stat.size / 1024).toFixed(0)}KB)`,
      };
    }

    const targetWidth = width < 480 ? 750 : width > 1200 ? 790 : width;
    let quality = 88;
    await sharp(asset.originalPath)
      .resize({ width: targetWidth, withoutEnlargement: false })
      .jpeg({ quality, mozjpeg: true })
      .toFile(outPath);

    let outStat = fs.statSync(outPath);
    while (outStat.size > MAX_DETAIL_BYTES && quality > 55) {
      quality -= 10;
      await sharp(asset.originalPath)
        .resize({ width: targetWidth })
        .jpeg({ quality, mozjpeg: true })
        .toFile(outPath);
      outStat = fs.statSync(outPath);
    }

    const outMeta = await sharp(outPath).metadata();
    return {
      ...asset,
      width,
      height,
      sizeBytes: stat.size,
      processedPath: outPath,
      processedWidth: outMeta.width || targetWidth,
      processedHeight: outMeta.height || height,
      processedSizeBytes: outStat.size,
      complianceStatus: 'auto_fixed',
      complianceNote:
        notes.length > 0
          ? notes.join('；')
          : `已转标准详情图 (${outMeta.width}x${outMeta.height})`,
    };
  } catch (err) {
    return {
      ...asset,
      complianceStatus: 'error',
      complianceNote: `图片处理失败: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

async function sampleEdgeColor(
  srcPath: string,
): Promise<{ r: number; g: number; b: number }> {
  try {
    const { data, info } = await sharp(srcPath)
      .resize(16, 16, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const corners = [
      0,
      info.width - 1,
      (info.height - 1) * info.width,
      info.height * info.width - 1,
    ];
    let r = 0;
    let g = 0;
    let b = 0;
    for (const idx of corners) {
      r += data[idx * info.channels];
      g += data[idx * info.channels + 1];
      b += data[idx * info.channels + 2];
    }
    return {
      r: Math.round(r / corners.length),
      g: Math.round(g / corners.length),
      b: Math.round(b / corners.length),
    };
  } catch {
    return { r: 255, g: 255, b: 255 };
  }
}

async function renderSquareJpeg(
  srcPath: string,
  destPath: string,
  targetSize: number,
  maxBytes: number,
  fitMode: ImageFitMode = 'white',
): Promise<void> {
  const bg =
    fitMode === 'edge'
      ? await sampleEdgeColor(srcPath)
      : { r: 255, g: 255, b: 255 };

  let quality = 90;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (fitMode === 'blur') {
      const bgBuf = await sharp(srcPath)
        .resize(targetSize, targetSize, { fit: 'cover' })
        .blur(28)
        .toBuffer();
      const fgBuf = await sharp(srcPath)
        .resize(targetSize, targetSize, {
          fit: 'inside',
          withoutEnlargement: false,
        })
        .toBuffer();
      await sharp(bgBuf)
        .composite([{ input: fgBuf, gravity: 'center' }])
        .jpeg({ quality, mozjpeg: true })
        .toFile(destPath);
    } else if (fitMode === 'cover') {
      await sharp(srcPath)
        .resize(targetSize, targetSize, { fit: 'cover', position: 'centre' })
        .flatten({ background: { r: 255, g: 255, b: 255 } })
        .jpeg({ quality, mozjpeg: true })
        .toFile(destPath);
    } else {
      await sharp(srcPath)
        .resize(targetSize, targetSize, {
          fit: 'contain',
          background: { ...bg, alpha: 1 },
        })
        .flatten({ background: bg })
        .jpeg({ quality, mozjpeg: true })
        .toFile(destPath);
    }

    const stat = fs.statSync(destPath);
    if (stat.size <= maxBytes) break;
    quality -= 12;
  }
}

export async function processAllProductImages(params: {
  productId: string;
  mainImages: ImageAsset[];
  detailImages: ImageAsset[];
  skuImages: ImageAsset[];
  fitMode?: ImageFitMode;
}): Promise<{
  mainImages: ImageAsset[];
  detailImages: ImageAsset[];
  skuImages: ImageAsset[];
  summary: ImageCheckSummary;
}> {
  const fitMode = params.fitMode || 'white';
  const mainImages = await Promise.all(
    params.mainImages.map((img) => processImageAsset(params.productId, img, fitMode)),
  );
  const detailImages = await Promise.all(
    params.detailImages.map((img) => processImageAsset(params.productId, img, fitMode)),
  );
  const skuImages = await Promise.all(
    params.skuImages.map((img) => processImageAsset(params.productId, img, fitMode)),
  );

  const all = [...mainImages, ...skuImages, ...detailImages];
  const warnings: string[] = [];

  if (mainImages.length === 0) {
    warnings.push('缺少轮播主图（至少需要 1 张）');
  }
  if (skuImages.length === 0) {
    warnings.push('缺少款式 SKU 图');
  }
  if (detailImages.length === 0) {
    warnings.push('缺少详情图');
  }

  for (const img of all) {
    if (img.complianceStatus === 'error') {
      warnings.push(`${labelOfRole(img.role)}「${img.fileName}」异常: ${img.complianceNote}`);
    }
  }

  const summary: ImageCheckSummary = {
    total: all.length,
    compliant: all.filter((i) => i.complianceStatus === 'ok').length,
    fixed: all.filter((i) => i.complianceStatus === 'auto_fixed').length,
    errors: all.filter((i) => i.complianceStatus === 'error').length,
    warnings,
  };

  return { mainImages, detailImages, skuImages, summary };
}

function labelOfRole(role: ImageRole): string {
  if (role === 'main') return '主图';
  if (role === 'sku') return 'SKU图';
  return '详情图';
}
