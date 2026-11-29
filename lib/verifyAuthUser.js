import { createClient } from '@supabase/supabase-js';
import { getSupabaseServerCredentials } from './supabaseServerEnv.js';

/**
 * User id from the caller's Supabase access token.
 * Returns null when the header is missing or the token does not verify.
 */
export async function verifyAuthUser(authHeader) {
  const header = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  const token = typeof header === 'string' ? header.replace(/^Bearer\s+/i, '').trim() : '';
  if (!token) return null;

  const { url, key } = getSupabaseServerCredentials();
  if (!url || !key) return null;

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user?.id) return null;
  return { id: data.user.id };
}
