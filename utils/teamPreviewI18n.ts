export type TeamPreviewLocale = 'pl' | 'uk' | 'en';

export const TEAM_PREVIEW_LANG_KEY = 'chefvision_team_preview_lang';

export type StaffNoteTranslations = Partial<
  Record<'uk' | 'en', { technique?: string; training_notes?: string; trainingNotes?: string }>
>;

const COPY: Record<
  TeamPreviewLocale,
  {
    eyebrow: string;
    intro: string;
    search: string;
    empty: string;
    unpublished: string;
    technique: string;
    techniqueShort: string;
    training: string;
    noNotes: string;
    ingredients: string;
    invalidTitle: string;
    invalidBody: string;
    langLabel: string;
  }
> = {
  pl: {
    eyebrow: 'Podgląd dla zespołu',
    intro: 'Widok tylko do odczytu dla kelnerów i kuchni. Goście tego nie widzą.',
    search: 'Szukaj dania, alergenu albo notatki...',
    empty: 'Brak dań do pokazania.',
    unpublished: 'Jeszcze nie w menu gościa',
    technique: 'Technika wykonania — notatki dla pracowników',
    techniqueShort: 'Technika wykonania',
    training: 'Notatka szkoleniowa',
    noNotes: 'Brak notatek dla zespołu przy tym daniu.',
    ingredients: 'Składniki:',
    invalidTitle: 'Link nie działa',
    invalidBody:
      'Ten podgląd dla zespołu jest wyłączony albo link został zmieniony. Poproś szefa kuchni o nowy adres.',
    langLabel: 'Język',
  },
  uk: {
    eyebrow: 'Перегляд для команди',
    intro: 'Лише перегляд для офіціантів і кухні. Гості цього не бачать.',
    search: 'Шукати страву, алерген або нотатку...',
    empty: 'Немає страв для показу.',
    unpublished: 'Ще немає в меню для гостей',
    technique: 'Техніка виконання — нотатки для персоналу',
    techniqueShort: 'Техніка виконання',
    training: 'Навчальна нотатка',
    noNotes: 'Немає нотаток для команди біля цієї страви.',
    ingredients: 'Складники:',
    invalidTitle: 'Посилання не працює',
    invalidBody:
      'Цей перегляд для команди вимкнено або посилання змінено. Попросіть шеф-кухаря надіслати нову адресу.',
    langLabel: 'Мова',
  },
  en: {
    eyebrow: 'Team preview',
    intro: 'Read-only view for waiters and the kitchen. Guests never see this.',
    search: 'Search for a dish, allergen, or note...',
    empty: 'No dishes to show.',
    unpublished: 'Not on the guest menu yet',
    technique: 'Preparation notes — staff only',
    techniqueShort: 'Preparation notes',
    training: 'Training note',
    noNotes: 'No staff notes for this dish.',
    ingredients: 'Ingredients:',
    invalidTitle: 'This link does not work',
    invalidBody:
      'This team preview is turned off or the link was changed. Ask the head chef for a new address.',
    langLabel: 'Language',
  },
};

export function isTeamPreviewLocale(value: unknown): value is TeamPreviewLocale {
  return value === 'pl' || value === 'uk' || value === 'en';
}

export function readTeamPreviewLocale(): TeamPreviewLocale {
  if (typeof localStorage === 'undefined') return 'pl';
  try {
    const stored = localStorage.getItem(TEAM_PREVIEW_LANG_KEY);
    return isTeamPreviewLocale(stored) ? stored : 'pl';
  } catch {
    return 'pl';
  }
}

export function writeTeamPreviewLocale(locale: TeamPreviewLocale) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(TEAM_PREVIEW_LANG_KEY, locale);
  } catch {
    /* ignore */
  }
}

export function teamPreviewCopy(locale: TeamPreviewLocale) {
  return COPY[locale] ?? COPY.pl;
}

export function pickStaffNoteText(
  locale: TeamPreviewLocale,
  polish: string,
  translations: StaffNoteTranslations | null | undefined,
  field: 'technique' | 'training_notes',
): string {
  const source = (polish || '').trim();
  if (!source || locale === 'pl') return polish || '';
  const entry = translations?.[locale];
  const translated =
    field === 'training_notes'
      ? entry?.training_notes || entry?.trainingNotes
      : entry?.technique;
  return typeof translated === 'string' && translated.trim() ? translated : polish;
}
