import { buildAuthRedirectUrl } from '../lib/authRedirect.js';

export const POST_AUTH_TARGET_KEY = 'chefvision_post_auth';
export const POST_AUTH_CENNIK = 'cennik';

export function claimLoginRedirectUrl(origin: string): string {
  const url = new URL(buildAuthRedirectUrl({ origin, pathname: '/', search: '' }));
  url.searchParams.set('next', POST_AUTH_CENNIK);
  return url.toString();
}
