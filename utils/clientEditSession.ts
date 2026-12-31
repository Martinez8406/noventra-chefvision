import type { ManagingClientContext, MenuServiceStatus } from '../types';

/** Tryb „edytujesz menu klienta” — przeżywa odświeżenie tej samej karty, nie inne karty. */
export const CLIENT_EDIT_STORAGE_KEY = 'chefvision.clientEdit.v1';

export type ClientEditTab =
  | 'kuchnia'
  | 'studio'
  | 'themes'
  | 'backdrops'
  | 'menu'
  | 'hotel-hub'
  | 'restaurant-info'
  | 'stats'
  | 'promotions'
  | 'orders'
  | 'demos'
  | 'settings-qr'
  | 'settings-team'
  | 'settings-branding'
  | 'settings-google'
  | 'settings-feedback'
  | 'settings-waiter'
  | 'settings-promo'
  | 'settings-subscription'
  | 'settings-help';

const CLIENT_EDIT_TABS: readonly ClientEditTab[] = [
  'kuchnia',
  'studio',
  'themes',
  'backdrops',
  'menu',
  'hotel-hub',
  'restaurant-info',
  'stats',
  'promotions',
  'orders',
  'demos',
  'settings-qr',
  'settings-team',
  'settings-branding',
  'settings-google',
  'settings-feedback',
  'settings-waiter',
  'settings-promo',
  'settings-subscription',
  'settings-help',
];

const MENU_STATUSES: readonly MenuServiceStatus[] = [
  'pending',
  'paid',
  'in_progress',
  'done',
  'cancelled',
];

export type StoredClientEdit = {
  client: ManagingClientContext;
  tab?: ClientEditTab;
};

function isClientEditTab(value: unknown): value is ClientEditTab {
  return typeof value === 'string' && (CLIENT_EDIT_TABS as readonly string[]).includes(value);
}

function isMenuServiceStatus(value: unknown): value is MenuServiceStatus {
  return typeof value === 'string' && (MENU_STATUSES as readonly string[]).includes(value);
}

/** Czyta zapis z sessionStorage. Uszkodzony JSON jest odrzucany (zwraca null). */
export function parseStoredClientEdit(raw: string | null): StoredClientEdit | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { client?: Partial<ManagingClientContext>; tab?: unknown };
    const client = parsed?.client;
    const clientUserId = typeof client?.clientUserId === 'string' ? client.clientUserId.trim() : '';
    const clientName = typeof client?.clientName === 'string' ? client.clientName.trim() : '';
    if (!clientUserId || !clientName) return null;
    const email = client?.clientEmail;
    const orderId = client?.menuOrderId;
    return {
      client: {
        clientUserId,
        clientName,
        clientEmail: typeof email === 'string' ? email : null,
        menuOrderId: typeof orderId === 'string' && orderId.trim() ? orderId : null,
        menuOrderStatus: isMenuServiceStatus(client?.menuOrderStatus) ? client.menuOrderStatus : null,
      },
      tab: isClientEditTab(parsed.tab) ? parsed.tab : undefined,
    };
  } catch {
    return null;
  }
}

export function readStoredClientEdit(): StoredClientEdit | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(CLIENT_EDIT_STORAGE_KEY);
    const parsed = parseStoredClientEdit(raw);
    if (raw && !parsed) sessionStorage.removeItem(CLIENT_EDIT_STORAGE_KEY);
    return parsed;
  } catch {
    return null;
  }
}

export function writeStoredClientEdit(client: ManagingClientContext, tab: ClientEditTab): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const payload: StoredClientEdit = { client, tab };
    sessionStorage.setItem(CLIENT_EDIT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* tryb prywatny / pełny storage — odświeżenie wróci do własnego menu, baner zniknie */
  }
}

export function clearStoredClientEdit(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(CLIENT_EDIT_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
