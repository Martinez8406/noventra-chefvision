function configuredHosts() {
  const hosts = new Set(['localhost', '127.0.0.1', '[::1]', 'app.chefvision.pl']);
  for (const raw of [process.env.BASE_URL, process.env.VERCEL_URL]) {
    if (!raw || typeof raw !== 'string') continue;
    try {
      const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      hosts.add(new URL(withProto).hostname);
    } catch {
      /* ignore malformed env */
    }
  }
  return hosts;
}

function hostAllowed(hostname) {
  if (!hostname) return false;
  if (configuredHosts().has(hostname)) return true;
  return hostname.endsWith('.chefvision.pl') || hostname.endsWith('.vercel.app');
}

/**
 * Keeps checkout / billing return URLs on this app.
 * Stripe's {CHECKOUT_SESSION_ID} placeholder is left intact when the host is allowed.
 */
export function safeAppUrl(value, fallback) {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  try {
    const url = new URL(value.trim());
    const protocolOk = url.protocol === 'https:' || url.protocol === 'http:';
    if (protocolOk && hostAllowed(url.hostname)) return value.trim();
  } catch {
    /* fall through */
  }
  return fallback;
}
