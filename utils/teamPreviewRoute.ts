export const TEAM_PREVIEW_TOKEN_RE = /^[0-9a-f]{64}$/;

export type TeamPreviewRoute = {
  isTeamPreview: boolean;
  token: string | null;
};

function safeDecode(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function isTeamPreviewToken(value: string | null | undefined): boolean {
  return typeof value === 'string' && TEAM_PREVIEW_TOKEN_RE.test(value.trim().toLowerCase());
}

export function normalizeTeamPreviewToken(value: string | null | undefined): string | null {
  if (!value) return null;
  const token = value.trim().toLowerCase();
  return TEAM_PREVIEW_TOKEN_RE.test(token) ? token : null;
}

/** /zespol/{token} oraz #/zespol/{token} */
export function parseTeamPreviewRoute(pathname: string, hash: string): TeamPreviewRoute {
  const path = (pathname.split('?')[0] || '').replace(/\/+$/, '') || '/';
  const pathMatch = path.match(/^\/zespol(?:\/([^/]+))?$/);
  const hashMatch = hash.match(/#\/zespol(?:\/([^/?#]+))?/);
  const isTeamPreview = !!pathMatch || !!hashMatch || path === '/zespol' || hash.includes('#/zespol');

  if (!isTeamPreview) {
    return { isTeamPreview: false, token: null };
  }

  const fromPath = pathMatch?.[1] ? safeDecode(pathMatch[1]) : null;
  const fromHash = hashMatch?.[1] ? safeDecode(hashMatch[1]) : null;
  return {
    isTeamPreview: true,
    token: normalizeTeamPreviewToken(fromPath) || normalizeTeamPreviewToken(fromHash),
  };
}

export function buildTeamPreviewUrl(token: string, origin?: string): string {
  const base =
    origin ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://app.chefvision.pl');
  return `${base.replace(/\/+$/, '')}/zespol/${encodeURIComponent(token)}`;
}

export function generateTeamPreviewToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
