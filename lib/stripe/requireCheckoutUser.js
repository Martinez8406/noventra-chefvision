import { verifyOwnerToken } from '../promoAuth.js';
import { sanitizeAppUrl } from '../aiGuard.js';

export async function requireCheckoutUser(authorization) {
  const user = await verifyOwnerToken(authorization);
  if (!user?.id) {
    return { ok: false, status: 401, error: 'Musisz być zalogowany.' };
  }
  return { ok: true, user };
}

export function checkoutReturnUrl(value, fallback) {
  return sanitizeAppUrl(value, fallback);
}
