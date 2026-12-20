export const TRIAL_TOKENS_DEFAULT: number;
export const SUBSCRIPTION_TOKENS_DEFAULT: number;
export const MENU_TRANSLATION_LOCALES_FULL: readonly string[];
export const MENU_TRANSLATION_LOCALES_FREE: readonly string[];
export function getMenuTranslationLocales(
  row: Record<string, unknown> | null | undefined
): readonly string[];

export const LIFETIME_STRIPE_SENTINEL: 'lifetime';
export function isLifetimeProfile(row: Record<string, unknown> | null | undefined): boolean;
export function inferPlan(row: Record<string, unknown> | null | undefined): 'trial' | 'premium' | 'free' | 'start';
export function isTrialActive(row: Record<string, unknown> | null | undefined): boolean;
export function resolveEffectivePlan(row: Record<string, unknown> | null | undefined): 'trial' | 'premium' | 'free';
export function hasProFeatures(subscriptionStatus: string | undefined): boolean;
export function canUseHotelHub(row: Record<string, unknown> | null | undefined): boolean;
/** Panel informacyjny restauracji — trial + Premium. */
export function canUseRestaurantInfo(row: Record<string, unknown> | null | undefined): boolean;
/** Pairingi i upselling — trial + Start + Premium. */
export function canUsePairings(row: Record<string, unknown> | null | undefined): boolean;
/** Kelner / rachunek — wyłącznie Premium. */
export function canUseWaiterCall(row: Record<string, unknown> | null | undefined): boolean;
/** Klub gości Premium — wyłącznie Premium (Lifetime wliczone). */
export function canUseGuestClub(row: Record<string, unknown> | null | undefined): boolean;
/** Rolki na social media — wyłącznie Premium (Lifetime wliczone). */
export const REEL_ORDERS_MONTHLY_LIMIT: number;
export function canOrderReels(row: Record<string, unknown> | null | undefined): boolean;
/** Automatyczne posty FB/IG — wyłącznie Premium. */
export const DISH_POSTS_MONTHLY_LIMIT: number;
export function canCreatePosts(row: Record<string, unknown> | null | undefined): boolean;
export function canPurchaseTokenPacks(subscriptionStatus: string | undefined): boolean;
export function canUseAiGeneration(row: Record<string, unknown> | null | undefined): boolean;
export function getTokenBalances(row: Record<string, unknown> | null | undefined): {
  plan: string;
  trial: number;
  subscription: number;
  extra: number;
  total: number;
};
export function getTotalSpendableTokens(row: Record<string, unknown> | null | undefined): number;
export function canSpendToken(row: Record<string, unknown> | null | undefined): boolean;
export function pickTokenDebit(
  row: Record<string, unknown> | null | undefined
): { column: string; value: number } | null;
export function buildDebitPatch(debit: { column: string; value: number } | null): Record<string, number> | null;
export function buildRestorePatch(debit: { column: string; value: number } | null): Record<string, number> | null;
export function formatTokenStatus(
  subscriptionStatus: string | undefined,
  credits: number,
  tokens?: { trial: number; subscription: number; extra: number; total: number },
  trialEndsAt?: string | null
): string;
export function mapProfileTokens(
  row: Record<string, unknown> | null | undefined,
  options?: { localPremiumFlag?: boolean }
): {
  plan: string;
  subscriptionStatus: string;
  credits: number;
  tokens: { trial: number; subscription: number; extra: number; total: number };
  trialEndsAt: string | null;
};
