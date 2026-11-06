export const POST_AUTH_TARGET_KEY = 'chefvision_post_auth';
export const POST_AUTH_CENNIK = 'cennik';

export function claimLoginRedirectUrl(origin: string): string {
  const base = origin.replace(/\/+$/, '');
  return `${base}/?next=${POST_AUTH_CENNIK}`;
}
