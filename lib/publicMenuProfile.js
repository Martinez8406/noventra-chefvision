/**
 * Columns a guest menu may read. Anything else (email, payments, waiter
 * webhook, pin hash, token balances, staff role) stays off this list.
 * Keep in sync with the view in supabase/security_lockdown.sql.
 */
export const PUBLIC_MENU_PROFILE_VIEW = 'public_menu_profiles';

export const PUBLIC_MENU_PROFILE_COLUMNS = [
  'id',
  'name',
  'restaurant_name',
  'logo_url',
  'logo_object_position',
  'logo_scale',
  'cover_url',
  'cover_object_position',
  'cover_scale',
  'primary_color',
  'secondary_color',
  'font_family',
  'google_place_id',
  'menu_categories',
  'menu_category_translations',
  'feedback_available',
  'waiter_call_available',
  'waiter_call_enabled',
  'hotel_hub_enabled',
  'restaurant_info_enabled',
  'restaurant_info',
  'plan',
  'subscription_status',
  'trial_ends_at',
  'is_lifetime',
  'demo_venue',
  'demo_claimed_at',
];

/** Must never appear as readable output of the public menu view. */
export const SENSITIVE_PROFILE_COLUMNS = [
  'email',
  'feedback_email',
  'ai_credits',
  'trial_tokens',
  'subscription_tokens',
  'extra_tokens',
  'platform_role',
  'stripe_customer_id',
  'stripe_subscription_id',
  'stripe_subscription_status',
  'discord_waiter_webhook_url',
  'waiter_pin_hash',
  'waiter_pin_updated_at',
  'payment_failed_at',
  'guest_promo',
  'current_period_end',
  'tokens_reset_at',
  'lifetime_price_pln',
  'generations_used',
];
