import net from 'net';
import { lookup } from 'node:dns/promises';

const MAX_PDF_BYTES = 8_000_000;

function isPrivateIp(ip) {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map((part) => Number(part));
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (version === 6) {
    const value = ip.toLowerCase();
    if (value === '::1' || value === '::') return true;
    if (value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80')) return true;
    const mapped = value.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
  }
  return false;
}

export async function assertPublicHttpsUrl(rawUrl, lookupImpl = lookup) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Podaj pełny adres https do pliku PDF.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Adres PDF musi zaczynać się od https://.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Adres PDF nie może zawierać loginu ani hasła.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Adres PDF musi używać portu 443.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === 'metadata.google.internal' ||
    host === 'metadata.internal'
  ) {
    throw new Error('Ten adres PDF jest niedozwolony.');
  }

  const records = await lookupImpl(host, { all: true });
  const list = Array.isArray(records) ? records : [records];
  if (list.length === 0) {
    throw new Error('Nie udało się ustalić adresu serwera PDF.');
  }
  for (const record of list) {
    const address = typeof record === 'string' ? record : record?.address;
    if (!address || isPrivateIp(address)) {
      throw new Error('Ten adres PDF jest niedozwolony.');
    }
  }
  return parsed;
}

async function readLimited(response, maxBytes) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > maxBytes) throw new Error('PDF jest za duży (maks. 8 MB).');
    return buf;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('PDF jest za duży (maks. 8 MB).');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

/**
 * Download a public HTTPS PDF. Redirects are checked one hop at a time so a
 * menu URL cannot bounce to an internal address.
 */
export async function fetchPdfFromUrl(rawUrl, deps = {}) {
  const lookupImpl = deps.lookup || lookup;
  const fetchImpl = deps.fetch || fetch;
  let current = String(rawUrl || '').trim();
  if (!current || current.length > 2000) {
    throw new Error('Podaj adres https do pliku PDF.');
  }

  for (let hop = 0; hop < 3; hop += 1) {
    const parsed = await assertPublicHttpsUrl(current, lookupImpl);
    const response = await fetchImpl(parsed.toString(), {
      redirect: 'manual',
      headers: { Accept: 'application/pdf,*/*' },
      signal: AbortSignal.timeout(15000),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new Error('Serwer PDF odesłał puste przekierowanie.');
      current = new URL(location, parsed).toString();
      continue;
    }
    if (!response.ok) {
      throw new Error('Nie udało się pobrać PDF (sprawdź, czy link jest publiczny).');
    }
    const type = String(response.headers.get('content-type') || '').toLowerCase();
    if (type.includes('text/html') || type.startsWith('image/')) {
      throw new Error('Ten adres nie wskazuje pliku PDF.');
    }
    const buffer = await readLimited(response, MAX_PDF_BYTES);
    if (buffer.length < 5 || buffer.subarray(0, 5).toString('utf8') !== '%PDF-') {
      throw new Error('Pobrany plik nie jest dokumentem PDF.');
    }
    return buffer;
  }
  throw new Error('Zbyt wiele przekierowań przy pobieraniu PDF.');
}
