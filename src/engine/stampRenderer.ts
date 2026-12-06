import type { ImageLoadResult } from '../types/models';

const INK_COLOR = '#241C14';
const PAPER_CREAM = '#FFFCF5';
const GOLD_MAIN = '#E5B33A';

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function getSourceDimensions(source: HTMLImageElement | HTMLCanvasElement): {
  width: number;
  height: number;
} {
  if ('naturalWidth' in source) {
    return {
      width: source.naturalWidth || source.width || 0,
      height: source.naturalHeight || source.height || 0,
    };
  }
  return {
    width: source.width || 0,
    height: source.height || 0,
  };
}

export function detectImageHasTransparency(
  source: HTMLImageElement | HTMLCanvasElement,
): boolean {
  try {
    const sampleSize = 48;
    const canvas = document.createElement('canvas');
    canvas.width = sampleSize;
    canvas.height = sampleSize;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof ctx.getImageData !== 'function') return false;

    const { width: srcW, height: srcH } = getSourceDimensions(source);
    if (srcW <= 0 || srcH <= 0) return false;

    ctx.clearRect(0, 0, sampleSize, sampleSize);
    ctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, sampleSize, sampleSize);
    const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;

    let transparentPixels = 0;
    const totalPixels = sampleSize * sampleSize;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 240) {
        transparentPixels += 1;
      }
    }
    return transparentPixels / totalPixels >= 0.04;
  } catch {
    return false;
  }
}

export function createCutoutFromImage(
  source: HTMLImageElement | HTMLCanvasElement,
  size = 160,
): string {
  const safeSize = Number.isFinite(size) && size >= 32 ? Math.round(size) : 160;
  const canvas = document.createElement('canvas');
  canvas.width = safeSize;
  canvas.height = safeSize;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không thể khởi tạo 2D Canvas để xử lý ảnh tách phông.');
  }

  const { width: srcW, height: srcH } = getSourceDimensions(source);
  if (srcW <= 0 || srcH <= 0) {
    throw new Error('Ảnh nguồn có kích thước không hợp lệ.');
  }

  ctx.clearRect(0, 0, safeSize, safeSize);
  const pad = Math.max(4, Math.round(safeSize * 0.04));
  const maxDim = safeSize - pad * 2;
  const scale = Math.min(maxDim / srcW, maxDim / srcH);
  const drawW = Math.max(1, Math.round(srcW * scale));
  const drawH = Math.max(1, Math.round(srcH * scale));
  const dx = Math.floor((safeSize - drawW) / 2);
  const dy = Math.floor((safeSize - drawH) / 2);

  ctx.drawImage(source, 0, 0, srcW, srcH, dx, dy, drawW, drawH);
  return canvas.toDataURL('image/png');
}

export function createPaperStampFromImage(
  source: HTMLImageElement | HTMLCanvasElement,
  size = 160
): string {
  const safeSize = Number.isFinite(size) && size >= 32 ? Math.round(size) : 160;
  const canvas = document.createElement('canvas');
  canvas.width = safeSize;
  canvas.height = safeSize;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không thể khởi tạo 2D Canvas để tạo tem giấy.');
  }

  const { width: srcW, height: srcH } = getSourceDimensions(source);
  if (srcW <= 0 || srcH <= 0) {
    throw new Error('Ảnh nguồn có kích thước không hợp lệ.');
  }

  const cropSize = Math.min(srcW, srcH);
  const sx = Math.floor((srcW - cropSize) / 2);
  const sy = Math.floor((srcH - cropSize) / 2);

  const borderWidth = Math.max(2.2, (safeSize / 100) * 2.2);
  const outerPad = Math.max(4, Math.ceil(borderWidth) + 2);
  const frameSize = safeSize - outerPad * 2;
  const cornerRadius = Math.min(16, Math.floor(frameSize / 4));
  const matInset = Math.max(4, Math.round(safeSize * 0.04));

  // Warm cream paper mat
  ctx.save();
  traceRoundedRect(ctx, outerPad, outerPad, frameSize, frameSize, cornerRadius);
  ctx.fillStyle = PAPER_CREAM;
  ctx.fill();
  ctx.restore();

  // Center-cropped image clipped inside inner rounded paper frame
  const imgX = outerPad + matInset;
  const imgY = outerPad + matInset;
  const imgSize = Math.max(8, frameSize - matInset * 2);
  const innerRadius = Math.max(4, cornerRadius - Math.round(matInset * 0.6));

  ctx.save();
  traceRoundedRect(ctx, imgX, imgY, imgSize, imgSize, innerRadius);
  ctx.clip();
  ctx.drawImage(source, sx, sy, cropSize, cropSize, imgX, imgY, imgSize, imgSize);
  ctx.restore();

  // Crisp cel-shaded #241C14 ink outline
  ctx.save();
  traceRoundedRect(ctx, outerPad, outerPad, frameSize, frameSize, cornerRadius);
  ctx.lineWidth = borderWidth;
  ctx.strokeStyle = INK_COLOR;
  ctx.stroke();
  ctx.restore();

  // Top-right gold corner pin (#E5B33A + #241C14 outline + #FFFCF5 specular dot)
  const pinRadius = Math.max(5.5, Math.round(safeSize * 0.068));
  const pinX = safeSize - outerPad - Math.round(pinRadius * 0.85);
  const pinY = outerPad + Math.round(pinRadius * 0.85);
  const pinOutline = Math.max(1.8, (safeSize / 160) * 2);

  ctx.save();
  ctx.beginPath();
  ctx.arc(pinX, pinY, pinRadius, 0, Math.PI * 2);
  ctx.fillStyle = GOLD_MAIN;
  ctx.fill();
  ctx.lineWidth = pinOutline;
  ctx.strokeStyle = INK_COLOR;
  ctx.stroke();

  // Specular highlight dot
  ctx.beginPath();
  ctx.arc(
    pinX - pinRadius * 0.32,
    pinY - pinRadius * 0.32,
    Math.max(1.6, pinRadius * 0.28),
    0,
    Math.PI * 2
  );
  ctx.fillStyle = PAPER_CREAM;
  ctx.fill();
  ctx.restore();

  return canvas.toDataURL('image/png');
}

export function isValidImportUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  if (/^data:image\/[a-zA-Z0-9.+-]+(?:;[^,]*)?,/i.test(trimmed)) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function decodeImageElement(src: string, useAnonymousCors: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (useAnonymousCors) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error('IMAGE_LOAD_ERROR'));
    };
    img.src = src;
  });
}

function verifyCanvasExportable(img: HTMLImageElement): boolean {
  try {
    const probe = document.createElement('canvas');
    probe.width = 1;
    probe.height = 1;
    const ctx = probe.getContext('2d');
    if (!ctx) return true;
    ctx.drawImage(img, 0, 0, 1, 1);
    probe.toDataURL('image/png');
    return true;
  } catch {
    return false;
  }
}

export async function loadImageForStamp(input: File | Blob | string): Promise<ImageLoadResult> {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!isValidImportUrl(trimmed)) {
      return {
        errorType: 'invalid-url',
        errorMessage: 'URL không hợp lệ. Chỉ chấp nhận http://, https:// hoặc data:image/.',
      };
    }

    const isRemoteHttp = /^https?:\/\//i.test(trimmed);
    try {
      const image = await decodeImageElement(trimmed, isRemoteHttp);
      if (isRemoteHttp && !verifyCanvasExportable(image)) {
        return {
          errorType: 'cors-or-image-error',
          errorMessage:
            'Máy chủ ảnh chặn CORS khi xuất Tem Giấy. Hãy copy ảnh rồi nhấn Ctrl+V hoặc kéo thả file trực tiếp.',
        };
      }
      return { image };
    } catch {
      return {
        errorType: 'cors-or-image-error',
        errorMessage:
          'Không thể tải ảnh từ URL (lỗi mạng hoặc CORS). Hãy copy ảnh rồi nhấn Ctrl+V hoặc kéo thả file vào khung.',
      };
    }
  }

  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(input);
    const image = await decodeImageElement(objectUrl, false);
    return { image };
  } catch {
    return {
      errorType: 'cors-or-image-error',
      errorMessage:
        'Không thể đọc file ảnh này. Hãy thử định dạng PNG/JPG/WebP khác hoặc dán bằng Ctrl+V.',
    };
  } finally {
    if (objectUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
