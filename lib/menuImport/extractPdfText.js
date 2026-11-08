import { extractText } from 'unpdf';

/** Enough extracted characters to structure a menu from text instead of vision. */
export const MIN_MENU_TEXT_CHARS = 40;

export function menuTextIsUsable(text) {
  const value = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  return value.length >= MIN_MENU_TEXT_CHARS;
}

export async function extractPdfText(buffer) {
  const bytes = new Uint8Array(buffer);
  const result = await extractText(bytes, { mergePages: true });
  const text = Array.isArray(result?.text) ? result.text.join('\n') : String(result?.text || '');
  return text.replace(/\u0000/g, '').trim();
}
