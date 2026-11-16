import { fitInside } from '../utils/imageFit.js';

const MAX_SIZE_BYTES = 1024 * 1024; // 1MB
const MAX_WIDTH = 1200;
const QUALITY_START = 0.85;

/** Dłuższy bok zdjęcia dania w menu publicznym. Karta ma ~380 px, 800 wystarcza na ekran telefonu. */
export const MENU_DISH_MAX_EDGE = 800;
export const MENU_DISH_JPEG_QUALITY = 0.72;
export const MENU_COVER_MAX_EDGE = 1600;
export const MENU_LOGO_MAX_EDGE = 512;

export { fitInside };

function estimatedDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return dataUrl.length;
  return Math.floor(dataUrl.length - comma - 1) * 0.75;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Nie można załadować obrazu'));
    img.src = src;
  });
}

function canvasHasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  const pixels = ctx.getImageData(0, 0, width, height).data;
  for (let i = 3; i < pixels.length; i += 16) {
    if (pixels[i] < 250) return true;
  }
  return false;
}

export type MenuImageOptions = {
  maxEdge?: number;
  quality?: number;
  /** Logo: zostaw PNG, gdy widać przezroczystość. Zdjęcia dań zawsze idą jako JPEG. */
  preserveAlpha?: boolean;
};

/**
 * Zmniejsza zdjęcie do menu publicznego (JPEG, domyślnie 800 px).
 * SVG i pliki, które już są małym JPEG, wracają bez ponownego kodowania.
 */
export async function compressDataUrlForMenu(dataUrl: string, options: MenuImageOptions = {}): Promise<string> {
  if (!dataUrl.startsWith('data:image/') || dataUrl.startsWith('data:image/svg')) return dataUrl;
  const maxEdge = options.maxEdge ?? MENU_DISH_MAX_EDGE;
  const quality = options.quality ?? MENU_DISH_JPEG_QUALITY;
  const img = await loadImageElement(dataUrl);
  const fitted = fitInside(img.width, img.height, maxEdge);
  const alreadySmallJpeg =
    dataUrl.startsWith('data:image/jpeg') &&
    fitted.width === img.width &&
    fitted.height === img.height &&
    estimatedDataUrlBytes(dataUrl) <= 90 * 1024;
  if (alreadySmallJpeg) return dataUrl;

  const canvas = document.createElement('canvas');
  canvas.width = fitted.width;
  canvas.height = fitted.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, fitted.width, fitted.height);
  if (options.preserveAlpha && canvasHasTransparency(ctx, fitted.width, fitted.height)) {
    return canvas.toDataURL('image/png');
  }
  return canvas.toDataURL('image/jpeg', quality);
}

export function dataUrlToBlob(dataUrl: string): { blob: Blob; contentType: string; ext: string } {
  const match = dataUrl.match(/^data:([^;,]+)(;base64)?,(.*)$/);
  if (!match) throw new Error('Nieprawidłowy format obrazu.');
  const contentType = match[1] || 'image/jpeg';
  const isBase64 = Boolean(match[2]);
  const payload = match[3] || '';
  const binary = isBase64 ? atob(payload) : decodeURIComponent(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : contentType === 'image/svg+xml' ? 'svg' : 'jpg';
  return { blob: new Blob([bytes], { type: contentType }), contentType, ext };
}

/** Plik z dysku → wersja do Storage. SVG zostaje oryginałem (zwraca null). */
export async function compressFileForMenu(
  file: File,
  options: MenuImageOptions = {},
): Promise<{ blob: Blob; contentType: string; ext: string } | null> {
  if (file.type === 'image/svg+xml') return null;
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Nie można odczytać pliku'));
    reader.readAsDataURL(file);
  });
  const compressed = await compressDataUrlForMenu(dataUrl, options);
  return dataUrlToBlob(compressed);
}

/**
 * Kompresuje obraz do max 1MB – optymalne ładowanie na telefonach.
 * Zwraca data URL (base64) gotowy do uploadu.
 */
export async function compressImageForUpload(file: File, maxSizeBytes = MAX_SIZE_BYTES): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let { width, height } = img;
      if (width > MAX_WIDTH || height > MAX_WIDTH) {
        if (width > height) {
          height = Math.round((height * MAX_WIDTH) / width);
          width = MAX_WIDTH;
        } else {
          width = Math.round((width * MAX_WIDTH) / height);
          height = MAX_WIDTH;
        }
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Canvas context unavailable'));
      ctx.drawImage(img, 0, 0, width, height);

      let quality = QUALITY_START;
      const maxBase64Len = Math.floor(maxSizeBytes * (4 / 3));
      let result = canvas.toDataURL('image/jpeg', quality);
      while (result.length > maxBase64Len && quality > 0.1) {
        quality -= 0.1;
        result = canvas.toDataURL('image/jpeg', quality);
      }
      resolve(result);
    };
    img.onerror = () => reject(new Error('Nie można załadować obrazu'));
    img.src = URL.createObjectURL(file);
  });
}
