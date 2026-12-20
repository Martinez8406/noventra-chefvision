// Obraz posta FB/IG składany w przeglądarce: prawdziwe zdjęcie dania w szablonie ChefVision.
// Format 4:5 (1080×1350) — pasuje do Instagrama i Facebooka. Zdjęcie nie jest zmieniane przez AI,
// szablon tylko je oprawia (napis, cena, oferta, nazwa lokalu).

export type PostStyle = 'elegancki' | 'luz' | 'danie_dnia' | 'promocja';

export const POST_W = 1080;
export const POST_H = 1350;
const PAD = 72;

interface StyleLook {
  kicker: string;
  accent: string;
  /** Font nazwy dania (font-weight + rodzina). */
  nameFont: (size: number) => string;
}

const LOOKS: Record<PostStyle, StyleLook> = {
  elegancki: {
    kicker: 'Z naszej kuchni',
    accent: '#D9B26F',
    nameFont: (s) => `700 ${s}px "Playfair Display", Georgia, serif`,
  },
  luz: {
    kicker: 'Musisz spróbować',
    accent: '#7FBD04',
    nameFont: (s) => `900 ${s}px Inter, Arial, sans-serif`,
  },
  danie_dnia: {
    kicker: 'Danie dnia',
    accent: '#F5A524',
    nameFont: (s) => `900 ${s}px Inter, Arial, sans-serif`,
  },
  promocja: {
    kicker: 'Promocja',
    accent: '#E5484D',
    nameFont: (s) => `900 ${s}px Inter, Arial, sans-serif`,
  },
};

const CURRENCY_LABEL: Record<string, string> = { PLN: 'zł', EUR: '€', USD: '$', GBP: '£' };

export function formatPostPrice(price: string | null | undefined, currency: string | null | undefined) {
  const p = String(price ?? '').trim();
  if (!p) return null;
  const c = String(currency || 'PLN').toUpperCase();
  return `${p} ${CURRENCY_LABEL[c] ?? c}`;
}

export interface PostImageInput {
  imageUrl: string;
  /** CSS object-position dania, np. 'center', 'top left'. */
  objectPosition?: string | null;
  /** Powiększenie kadru (1 = 100%). */
  scale?: number | null;
  dishName: string;
  style: PostStyle;
  restaurantName?: string | null;
  /** Gotowy napis ceny, np. „32 zł”. null = bez ceny. */
  priceLabel?: string | null;
  /** Tekst oferty (tylko styl promocja). */
  promo?: string | null;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Supabase Storage odsyła CORS „*” — bez tego canvas byłby „skażony” i nie dałby się zapisać.
    if (!url.startsWith('data:') && !url.startsWith('blob:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Nie udało się wczytać zdjęcia dania.'));
    // Osobny adres niż w <img> panelu: kopia z pamięci podręcznej bez nagłówków CORS „skaziłaby” canvas.
    img.src = url.startsWith('data:') || url.startsWith('blob:') ? url : `${url}${url.includes('?') ? '&' : '?'}cv-post=1`;
  });
}

/** Ułamki kadrowania z CSS object-position ('top left' → 0, 0). */
function anchor(position: string | null | undefined): [number, number] {
  const p = String(position || 'center');
  const fx = p.includes('left') ? 0 : p.includes('right') ? 1 : 0.5;
  const fy = p.includes('top') ? 0 : p.includes('bottom') ? 1 : 0.5;
  return [fx, fy];
}

/** Jak CSS object-fit: cover + object-position + scale (zoom od punktu kadrowania). */
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, pos: string | null | undefined, scale: number) {
  const s = Math.max(POST_W / img.naturalWidth, POST_H / img.naturalHeight) * Math.max(1, scale || 1);
  const dw = img.naturalWidth * s;
  const dh = img.naturalHeight * s;
  const [fx, fy] = anchor(pos);
  ctx.drawImage(img, (POST_W - dw) * fx, (POST_H - dh) * fy, dw, dh);
}

/** Polska zasada: jednoliterowe spójniki („z”, „i”, „w”) nie zostają na końcu linii. */
function words(text: string): string[] {
  return text
    .trim()
    .replace(/(^|[ \t\n])([a-ząćęłńóśźżA-ZĄĆĘŁŃÓŚŹŻ])[ \t\n]+/g, '$1$2\u00A0')
    // Dzielimy tylko po zwykłych spacjach — twarda spacja (\u00A0) trzyma „z” przy następnym słowie.
    .split(/[ \t\n]+/)
    .filter(Boolean);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of words(text)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Największy rozmiar, przy którym tekst mieści się w maxLines liniach. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: (size: number) => string,
  maxWidth: number,
  maxLines: number,
  sizes: number[],
) {
  for (const size of sizes) {
    ctx.font = font(size);
    const lines = wrap(ctx, text, maxWidth);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth)) {
      return { size, lines };
    }
  }
  const size = sizes[sizes.length - 1];
  ctx.font = font(size);
  const lines = wrap(ctx, text, maxWidth).slice(0, maxLines);
  return { size, lines };
}

function setSpacing(ctx: CanvasRenderingContext2D, px: number) {
  // letterSpacing: Chrome 99+, Safari 17+; starsze przeglądarki po prostu go pominą.
  (ctx as unknown as { letterSpacing?: string }).letterSpacing = `${px}px`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function ensureFonts() {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.all([
    document.fonts.load('900 80px Inter'),
    document.fonts.load('700 80px Inter'),
    document.fonts.load('700 80px "Playfair Display"'),
  ]).catch(() => undefined);
}

/** Rysuje post i zwraca JPEG (do pobrania) oraz adres podglądu. */
export async function renderPostImage(input: PostImageInput): Promise<{ blob: Blob; url: string }> {
  await ensureFonts();
  const img = await loadImage(input.imageUrl);
  const look = LOOKS[input.style];

  const canvas = document.createElement('canvas');
  canvas.width = POST_W;
  canvas.height = POST_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Przeglądarka nie obsługuje rysowania obrazów.');

  drawCover(ctx, img, input.objectPosition, input.scale ?? 1);

  // Przyciemnienie dołu pod tekst (miękkie, bez twardej krawędzi).
  const shade = ctx.createLinearGradient(0, POST_H * 0.38, 0, POST_H);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(0.45, 'rgba(0,0,0,0.45)');
  shade.addColorStop(1, 'rgba(0,0,0,0.82)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, POST_W, POST_H);

  const maxW = POST_W - PAD * 2;
  ctx.textBaseline = 'alphabetic';

  // --- Pomiar bloków od dołu w górę ---
  const restaurant = (input.restaurantName || '').trim().toUpperCase();
  const restaurantSize = 30;

  const promoText = input.style === 'promocja' ? (input.promo || '').trim() : '';
  const promoFont = (s: number) => `800 ${s}px Inter, Arial, sans-serif`;
  const promo = promoText ? fitText(ctx, promoText, promoFont, maxW - 56, 2, [52, 48, 44, 40, 36]) : null;

  const name = fitText(ctx, input.dishName.trim(), look.nameFont, maxW, 3, [112, 104, 96, 88, 80, 72, 64, 56]);
  const nameLead = Math.round(name.size * 1.05);

  const kickerSize = 32;

  let y = POST_H - PAD;
  if (restaurant) {
    ctx.font = `700 ${restaurantSize}px Inter, Arial, sans-serif`;
    setSpacing(ctx, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.fillText(restaurant, PAD, y, maxW);
    setSpacing(ctx, 0);
    y -= restaurantSize + 44;
  }

  if (promo) {
    // Oferta na plakietce w kolorze akcentu — czytelna na każdym zdjęciu.
    const lead = Math.round(promo.size * 1.18);
    const padX = 28;
    const padY = 20;
    ctx.font = promoFont(promo.size);
    const boxW = Math.min(maxW, Math.max(...promo.lines.map((l) => ctx.measureText(l).width)) + padX * 2);
    const boxH = promo.lines.length * lead + padY * 2 - Math.round(promo.size * 0.18);
    const boxTop = y - boxH + padY;
    ctx.fillStyle = look.accent;
    roundRect(ctx, PAD, boxTop, boxW, boxH, 18);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    promo.lines.forEach((line, i) => {
      ctx.fillText(line, PAD + padX, boxTop + padY + promo.size * 0.82 + i * lead);
    });
    y = boxTop - 34;
  }

  ctx.font = look.nameFont(name.size);
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 18;
  for (let i = name.lines.length - 1; i >= 0; i -= 1) {
    ctx.fillText(name.lines[i], PAD, y);
    y -= nameLead;
  }
  ctx.shadowBlur = 0;
  ctx.shadowColor = 'transparent';

  // Kicker z kreską w kolorze akcentu (jak w rolkach).
  y -= 10;
  ctx.fillStyle = look.accent;
  ctx.fillRect(PAD, y - kickerSize + 4, 8, kickerSize);
  ctx.font = `800 ${kickerSize}px Inter, Arial, sans-serif`;
  setSpacing(ctx, 4);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(look.kicker.toUpperCase(), PAD + 24, y);
  setSpacing(ctx, 0);

  // Cena: biała plakietka w prawym górnym rogu.
  if (input.priceLabel) {
    ctx.font = `800 44px Inter, Arial, sans-serif`;
    const tw = ctx.measureText(input.priceLabel).width;
    const pw = tw + 56;
    const ph = 84;
    const px = POST_W - PAD - pw;
    const py = PAD;
    ctx.shadowColor = 'rgba(0,0,0,0.25)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, px, py, pw, ph, ph / 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#111827';
    ctx.textBaseline = 'middle';
    ctx.fillText(input.priceLabel, px + 28, py + ph / 2 + 2);
    ctx.textBaseline = 'alphabetic';
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Nie udało się zapisać obrazu.'))), 'image/jpeg', 0.92);
    } catch {
      reject(new Error('Zdjęcie dania jest na serwerze, który blokuje użycie w poście. Wgraj zdjęcie ponownie.'));
    }
  });
  return { blob, url: URL.createObjectURL(blob) };
}
