import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileUp, Loader2, Trash2 } from 'lucide-react';
import { ALLERGENS_LIST } from '../constants';
import { db, supabase } from '../services/supabaseService';
import { requestMenuTranslations } from '../services/aiService';
import { shouldRequestMenuTranslation } from '../utils/menuTranslations';
import {
  RECOMMENDATION_CURRENCY_CODES,
  resolveRecommendationCurrency,
} from '../utils/recommendationCurrency';
import type { Allergen, Dish, RecommendationCurrency } from '../types';
import { DishStatus } from '../types';

export interface ImportedDishDraft {
  name: string;
  description: string;
  price: string;
  currency: string;
  category: string;
  allergens: string[];
}

interface Props {
  menuUserId: string | null;
  existingCategories: string[];
  onDishesAdded: (dishes: Dish[]) => void;
  onCategoriesSaved: (categories: string[]) => void;
  /** Formularz od razu otwarty — na telefonie, bez drugiego kliknięcia. */
  defaultOpen?: boolean;
  /** Zwiększ, żeby otworzyć kartę i przewinąć do niej. */
  openSignal?: number;
}

async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!supabase) return headers;
  const { data } = await supabase.auth.getSession();
  if (data.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`;
  return headers;
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Nie udało się odczytać pliku.'));
    reader.readAsDataURL(file);
  });
}

function mergeCategories(existing: string[], imported: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...existing, ...imported]) {
    const name = raw.trim();
    const key = name.toLocaleLowerCase('pl');
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export const MenuImportPanel: React.FC<Props> = ({
  menuUserId,
  existingCategories,
  onDishesAdded,
  onCategoriesSaved,
  defaultOpen = false,
  openSignal = 0,
}) => {
  const { t } = useTranslation('menu');
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(defaultOpen);
  const [pdfUrl, setPdfUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [source, setSource] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<ImportedDishDraft[] | null>(null);

  useEffect(() => {
    if (!openSignal) return;
    setOpen(true);
    rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [openSignal]);

  const sourceLabel =
    source === 'pdf-text'
      ? t('import.sourceText')
      : source === 'pdf-vision'
        ? t('import.sourcePdf')
        : source === 'image'
          ? t('import.sourceImage')
          : null;

  const updateDraft = (index: number, patch: Partial<ImportedDishDraft>) => {
    setDrafts((prev) => (prev ? prev.map((row, i) => (i === index ? { ...row, ...patch } : row)) : prev));
  };

  const toggleAllergen = (index: number, allergen: string) => {
    setDrafts((prev) => {
      if (!prev) return prev;
      return prev.map((row, i) => {
        if (i !== index) return row;
        const has = row.allergens.includes(allergen);
        return {
          ...row,
          allergens: has ? row.allergens.filter((item) => item !== allergen) : [...row.allergens, allergen],
        };
      });
    });
  };

  const extract = async (payload: Record<string, string>) => {
    setBusy(true);
    setError(null);
    setWarnings([]);
    setDrafts(null);
    setSource(null);
    try {
      const response = await fetch('/api/import-menu', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : t('import.failed'));
      }
      const dishes = Array.isArray(data.dishes) ? (data.dishes as ImportedDishDraft[]) : [];
      setDrafts(
        dishes.map((dish) => ({
          name: String(dish.name || ''),
          description: String(dish.description || ''),
          price: String(dish.price || ''),
          currency: String(dish.currency || 'PLN'),
          category: String(dish.category || ''),
          allergens: Array.isArray(dish.allergens) ? dish.allergens.map(String) : [],
        })),
      );
      setWarnings(Array.isArray(data.warnings) ? data.warnings.map(String) : []);
      setSource(typeof data.source === 'string' ? data.source : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('import.failed'));
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File | null) => {
    if (!file) return;
    const dataUrl = await readFile(file);
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    await extract(isPdf ? { pdfBase64: dataUrl } : { imageBase64: dataUrl });
  };

  const save = async () => {
    if (!menuUserId || !drafts) return;
    const rows = drafts.filter((row) => row.name.trim());
    if (rows.length === 0) {
      setError(t('import.empty'));
      return;
    }
    setSaving(true);
    setError(null);
    const saved: Dish[] = [];
    try {
      for (const row of rows) {
        const currency = resolveRecommendationCurrency(row.currency);
        const dish = await db.saveDish({
          name: row.name.trim(),
          description: row.description.trim(),
          technique: '',
          ingredients: [],
          allergens: row.allergens.filter((item): item is Allergen =>
            (ALLERGENS_LIST as string[]).includes(item),
          ),
          imageUrl: '',
          menuPrice: row.price.trim() || null,
          menuPriceCurrency: currency as RecommendationCurrency,
          category: row.category.trim() || null,
          isStandard: true,
          isOnline: true,
          status: DishStatus.APPROVED,
          createdAt: Date.now(),
          clicks: 0,
          restaurantId: menuUserId,
        });
        if (dish) saved.push(dish);
      }
      if (saved.length === 0) throw new Error(t('import.saveFailed'));
      onDishesAdded(saved);

      let knownCategories = existingCategories;
      if (supabase && menuUserId) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('menu_categories')
          .eq('id', menuUserId)
          .maybeSingle();
        if (Array.isArray(profile?.menu_categories)) {
          knownCategories = profile.menu_categories.map((item: unknown) => String(item));
        }
      }
      const categories = mergeCategories(
        knownCategories,
        rows.map((row) => row.category).filter(Boolean),
      );
      if (categories.length > 0 && supabase) {
        const response = await fetch('/api/save-menu-categories', {
          method: 'POST',
          headers: await authHeaders(),
          body: JSON.stringify({ categories, targetUserId: menuUserId }),
        });
        if (response.ok) onCategoriesSaved(categories);
      }

      const toTranslate = saved.filter((dish) => shouldRequestMenuTranslation(dish, null));
      void (async () => {
        for (const dish of toTranslate) {
          await requestMenuTranslations(dish.id);
        }
      })();

      setDrafts(null);
      setPdfUrl('');
      setWarnings([]);
      setOpen(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : t('import.saveFailed');
      const hint = /row-level security|permission|policy/i.test(message)
        ? ` ${t('import.rlsHint')}`
        : '';
      setError(`${message}${hint}`);
      if (saved.length > 0) onDishesAdded(saved);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={rootRef} data-import-menu className="bg-white rounded-3xl shadow-xl border border-slate-100 p-6 sm:p-8 scroll-mt-20">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h3 className="text-lg font-black text-slate-800">{t('import.title')}</h3>
          <p className="text-sm text-slate-500 mt-1">{t('import.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="inline-flex items-center justify-center gap-2 bg-slate-900 text-white px-5 py-2.5 rounded-2xl text-sm font-bold hover:bg-slate-800"
        >
          <FileUp size={16} />
          {t('import.open')}
        </button>
      </div>

      {open && (
        <div className="mt-6 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-semibold text-slate-600">
              {t('import.file')}
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                className="mt-2 block w-full text-sm"
                disabled={busy || saving || !menuUserId}
                onChange={(event) => {
                  const file = event.target.files?.[0] || null;
                  event.target.value = '';
                  void onFile(file);
                }}
              />
            </label>
            <form
              className="block text-sm font-semibold text-slate-600"
              onSubmit={(event) => {
                event.preventDefault();
                if (!pdfUrl.trim()) return;
                void extract({ pdfUrl: pdfUrl.trim() });
              }}
            >
              {t('import.url')}
              <div className="mt-2 flex gap-2">
                <input
                  type="url"
                  value={pdfUrl}
                  onChange={(event) => setPdfUrl(event.target.value)}
                  placeholder="https://..."
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium"
                />
                <button
                  type="submit"
                  disabled={busy || saving || !pdfUrl.trim()}
                  className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                >
                  {t('import.fetch')}
                </button>
              </div>
            </form>
          </div>

          {busy && (
            <p className="flex items-center gap-2 text-sm font-semibold text-slate-500">
              <Loader2 className="animate-spin" size={16} />
              {t('import.reading')}
            </p>
          )}
          {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-600">{error}</p>}
          {sourceLabel && <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{sourceLabel}</p>}
          {warnings.length > 0 && (
            <ul className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 space-y-1">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}

          {drafts && (
            <div className="space-y-4">
              <p className="text-sm text-slate-500">{t('import.previewHint', { count: drafts.length })}</p>
              {drafts.map((draft, index) => (
                <div key={`${draft.name}-${index}`} className="rounded-2xl border border-slate-100 p-4 space-y-3">
                  <div className="flex items-start gap-2">
                    <input
                      value={draft.name}
                      onChange={(event) => updateDraft(index, { name: event.target.value })}
                      className="flex-1 rounded-xl border border-slate-200 px-3 py-2 font-bold text-slate-800"
                      aria-label={t('import.name')}
                    />
                    <button
                      type="button"
                      onClick={() => setDrafts((prev) => prev?.filter((_, i) => i !== index) || null)}
                      className="p-2 text-slate-400 hover:text-red-500"
                      aria-label={t('import.remove')}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <textarea
                    value={draft.description}
                    onChange={(event) => updateDraft(index, { description: event.target.value })}
                    rows={2}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    placeholder={t('import.description')}
                  />
                  <div className="grid gap-2 sm:grid-cols-3">
                    <input
                      value={draft.category}
                      onChange={(event) => updateDraft(index, { category: event.target.value })}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      placeholder={t('import.category')}
                    />
                    <input
                      value={draft.price}
                      onChange={(event) => updateDraft(index, { price: event.target.value })}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                      placeholder={t('import.price')}
                    />
                    <select
                      value={draft.currency}
                      onChange={(event) => updateDraft(index, { currency: event.target.value })}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    >
                      {RECOMMENDATION_CURRENCY_CODES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ALLERGENS_LIST.map((allergen) => {
                      const active = draft.allergens.includes(allergen);
                      return (
                        <button
                          key={allergen}
                          type="button"
                          onClick={() => toggleAllergen(index, allergen)}
                          className={`rounded-full border px-3 py-1 text-[11px] font-black uppercase ${
                            active ? 'border-red-500 bg-red-50 text-red-600' : 'border-slate-200 text-slate-400'
                          }`}
                        >
                          {t(`allergens.${allergen}`, { defaultValue: allergen })}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving || drafts.length === 0}
                className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-black text-white disabled:opacity-50"
              >
                {saving && <Loader2 className="animate-spin" size={16} />}
                {t('import.save')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
