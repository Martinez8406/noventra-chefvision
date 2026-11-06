/**
 * Where Supabase should send the user after Google login or a magic link.
 * Always the browser's current origin. Never a fixed production host:
 * if this URL is not on the Auth redirect allow list, Supabase ignores it
 * and falls back to the Site URL (app.chefvision.pl).
 *
 * Globs such as https://*-team.vercel.app/** only match when the URL has a
 * path, so the result always includes at least "/".
 */
export function buildAuthRedirectUrl({ origin, pathname = '/', search = '' } = {}) {
  if (typeof origin !== 'string' || !origin.trim()) return '';
  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return '';
  }
  if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') return '';

  const path = typeof pathname === 'string' && pathname.startsWith('/') ? pathname : '/';
  const query =
    typeof search === 'string' && search
      ? search.startsWith('?')
        ? search
        : `?${search}`
      : '';
  return `${parsedOrigin.origin}${path}${query}`;
}

export function currentAuthRedirectUrl() {
  if (typeof window === 'undefined' || !window.location?.origin) return undefined;
  const url = buildAuthRedirectUrl({
    origin: window.location.origin,
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
  });
  return url || undefined;
}

function isAllowedAuthOrigin(origin) {
  try {
    const host = new URL(origin).hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
    if (host === 'chefvision.pl' || host.endsWith('.chefvision.pl')) return true;
    if (host.endsWith('.vercel.app')) return true;
    return false;
  } catch {
    return false;
  }
}

/** Keep a requested preview/local URL. Fall back to baseUrl only when the request is missing or not allowed. */
export function resolveAuthRedirect(requested, baseUrl) {
  const fromRequest = absoluteToRedirect(requested);
  if (fromRequest && isAllowedAuthOrigin(fromRequest)) return fromRequest;
  const fromBase = absoluteToRedirect(baseUrl);
  if (fromBase && isAllowedAuthOrigin(fromBase)) return fromBase;
  return fromRequest || undefined;
}

function absoluteToRedirect(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const parsed = new URL(value);
    return buildAuthRedirectUrl({
      origin: parsed.origin,
      pathname: parsed.pathname || '/',
      search: parsed.search || '',
    });
  } catch {
    return '';
  }
}
