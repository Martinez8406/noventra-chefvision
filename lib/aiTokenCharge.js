import {
  buildDebitPatch,
  canSpendToken,
  normalizeProfileForTokenOps,
  pickTokenDebit,
  resolveEffectivePlan,
} from '../utils/tokens.js';

/** Every /api/generate-image branch calls Gemini, including backdrop processing. */
export function imageRequestConsumesToken(_type) {
  return true;
}

const TOKEN_SELECT =
  'trial_tokens, ai_credits, subscription_tokens, extra_tokens, plan, subscription_status, trial_ends_at, stripe_subscription_id, stripe_subscription_status, lifetime_purchased_at';

/**
 * Subtracts one AI token with the service-role client.
 * The profile trigger ignores the same write when it comes from a logged-in user.
 */
export async function chargeOneAiToken(admin, userId) {
  if (!admin) {
    return {
      ok: false,
      status: 503,
      error: 'Brak konfiguracji serwera. Płatne akcje AI są chwilowo niedostępne.',
    };
  }

  const { data: profileRaw, error: profileError } = await admin
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();

  if (profileError || !profileRaw) {
    return {
      ok: false,
      status: 402,
      error: 'Nie znaleziono profilu. Wyloguj się i zaloguj ponownie lub skontaktuj się z supportem.',
    };
  }

  const profile = normalizeProfileForTokenOps(profileRaw);
  const effectivePlan = resolveEffectivePlan(profile);
  if (effectivePlan === 'free') {
    return {
      ok: false,
      status: 403,
      error:
        'Plan darmowy nie obejmuje płatnych akcji AI. Wykup Start lub Premium albo dokup paczkę tokenów.',
    };
  }
  if (!canSpendToken(profile)) {
    const error =
      effectivePlan === 'trial'
        ? 'Wykorzystałeś tokeny trial. Do końca okresu próbnego możesz dodawać własne zdjęcia bez AI lub przejść na Premium.'
        : 'Brak tokenów. Odśwież subskrypcję albo dokup paczkę tokenów.';
    return { ok: false, status: 402, error };
  }

  const debit = pickTokenDebit(profileRaw);
  const patch = buildDebitPatch(debit);
  if (!debit || !patch) {
    return { ok: false, status: 402, error: 'Brak tokenów.' };
  }

  const column = debit.column;
  const before = Number(profileRaw[column] ?? 0);
  const { data: debitedRow, error: debitError } = await admin
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .gte(column, 1)
    .select(TOKEN_SELECT)
    .maybeSingle();

  if (debitError || !debitedRow) {
    return {
      ok: false,
      status: 402,
      error: 'Brak tokenów do odjęcia. Odśwież stronę i sprawdź licznik.',
    };
  }

  const after = Number(debitedRow[column] ?? before);
  if (!(after < before)) {
    return {
      ok: false,
      status: 503,
      error: 'Nie udało się odjąć tokenu. Uruchom migrację supabase/security_lockdown.sql w Supabase.',
    };
  }

  return {
    ok: true,
    debit,
    admin,
    profile: normalizeProfileForTokenOps({ ...profileRaw, ...debitedRow }),
  };
}

/** Gives back one token after a failed paid call. Uses +1 so a parallel debit is not wiped. */
export async function refundOneAiToken(admin, userId, debit) {
  if (!admin || !userId || !debit?.column) return;
  const column = debit.column;
  const { data, error } = await admin
    .from('profiles')
    .select('trial_tokens, ai_credits, subscription_tokens, extra_tokens')
    .eq('id', userId)
    .maybeSingle();
  if (error || !data) return;

  const next = Number(data[column] ?? 0) + 1;
  const patch = { [column]: next };
  if (column === 'trial_tokens' || column === 'ai_credits') {
    patch.trial_tokens = next;
    patch.ai_credits = next;
  }
  await admin.from('profiles').update(patch).eq('id', userId);
}
