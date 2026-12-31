import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, Loader2, Search, Users } from 'lucide-react';
import { teamTrainingDb, type TeamPreviewDish, type TeamPreviewPayload } from '../services/teamTrainingService';
import { dishImageStyle } from '../utils/dishFrame';
import { formatRecommendationPrice, resolveRecommendationCurrency } from '../utils/recommendationCurrency';
import {
  pickStaffNoteText,
  readTeamPreviewLocale,
  teamPreviewCopy,
  writeTeamPreviewLocale,
  type TeamPreviewLocale,
} from '../utils/teamPreviewI18n';

interface Props {
  token: string | null;
}

const LOCALES: TeamPreviewLocale[] = ['pl', 'uk', 'en'];
const LOCALE_LABEL: Record<TeamPreviewLocale, string> = { pl: 'PL', uk: 'UA', en: 'EN' };

function groupDishes(dishes: TeamPreviewDish[], categoryOrder: string[]) {
  const groups = new Map<string, TeamPreviewDish[]>();
  for (const dish of dishes) {
    const key = dish.category?.trim() || 'Pozostałe';
    const list = groups.get(key) ?? [];
    list.push(dish);
    groups.set(key, list);
  }
  const ordered: Array<{ category: string; dishes: TeamPreviewDish[] }> = [];
  for (const category of categoryOrder) {
    const list = groups.get(category);
    if (list?.length) {
      ordered.push({ category, dishes: list });
      groups.delete(category);
    }
  }
  for (const [category, list] of groups) {
    ordered.push({ category, dishes: list });
  }
  return ordered;
}

export const TeamPreviewPage: React.FC<Props> = ({ token }) => {
  const [payload, setPayload] = useState<TeamPreviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [locale, setLocale] = useState<TeamPreviewLocale>(() => readTeamPreviewLocale());
  const copy = teamPreviewCopy(locale);

  useEffect(() => {
    document.title = `${copy.eyebrow} — ChefVision`;
    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement('meta');
      robots.setAttribute('name', 'robots');
      document.head.appendChild(robots);
    }
    robots.setAttribute('content', 'noindex, nofollow');
  }, [copy.eyebrow]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPayload(null);
    if (!token) {
      setLoading(false);
      return;
    }
    void teamTrainingDb.loadPreview(token).then((data) => {
      if (cancelled) return;
      setPayload(data);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const changeLocale = (next: TeamPreviewLocale) => {
    setLocale(next);
    writeTeamPreviewLocale(next);
  };

  const filtered = useMemo(() => {
    const dishes = payload?.dishes ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return dishes;
    return dishes.filter((dish) => {
      const technique = pickStaffNoteText(locale, dish.technique, dish.staffTranslations, 'technique');
      const notes = pickStaffNoteText(locale, dish.trainingNotes, dish.staffTranslations, 'training_notes');
      const hay = [
        dish.name,
        dish.description,
        dish.category ?? '',
        notes,
        technique,
        dish.trainingNotes,
        dish.technique,
        ...dish.allergens,
        ...dish.ingredients,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [payload, query, locale]);

  const sections = useMemo(
    () => groupDishes(filtered, payload?.menuCategories ?? []),
    [filtered, payload?.menuCategories],
  );

  const languageSwitch = (
    <div className="flex items-center gap-1" role="group" aria-label={copy.langLabel}>
      {LOCALES.map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => changeLocale(code)}
          className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black tracking-widest ${
            locale === code ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'
          }`}
        >
          {LOCALE_LABEL[code]}
        </button>
      ))}
    </div>
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="animate-spin text-slate-400" size={36} />
      </div>
    );
  }

  if (!token || !payload) {
    return (
      <div className="min-h-screen bg-slate-50 px-5 py-16">
        <div className="max-w-md mx-auto mb-4 flex justify-end">{languageSwitch}</div>
        <div className="max-w-md mx-auto bg-white rounded-[28px] border border-slate-100 shadow-sm p-8 text-center space-y-3">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-500">
            <Users size={22} />
          </div>
          <h1 className="text-xl font-black text-slate-900">{copy.invalidTitle}</h1>
          <p className="text-sm text-slate-500 leading-relaxed">{copy.invalidBody}</p>
        </div>
      </div>
    );
  }

  const accent = payload.primaryColor || '#0f172a';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900" style={{ fontFamily: payload.fontFamily || 'Inter, sans-serif' }}>
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center gap-3">
          {payload.logoUrl ? (
            <img src={payload.logoUrl} alt="" className="w-11 h-11 rounded-2xl object-cover border border-slate-100" />
          ) : (
            <div className="w-11 h-11 rounded-2xl bg-slate-900 text-white flex items-center justify-center">
              <Users size={18} />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{copy.eyebrow}</p>
            <h1 className="text-lg font-black truncate">{payload.restaurantName}</h1>
          </div>
          {languageSwitch}
        </div>
        <div className="max-w-3xl mx-auto px-4 pb-4">
          <p className="text-xs text-slate-500 mb-3">{copy.intro}</p>
          <label className="relative block">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={copy.search}
              className="w-full pl-10 pr-4 py-3 rounded-2xl border border-slate-200 bg-slate-50 text-sm outline-none focus:ring-2 focus:ring-slate-900/10"
            />
          </label>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-5 pb-16 space-y-8">
        {sections.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-10">{copy.empty}</p>
        ) : (
          sections.map((section) => (
            <section key={section.category} className="space-y-3">
              <h2 className="text-xs font-black uppercase tracking-widest" style={{ color: accent }}>
                {section.category}
              </h2>
              <div className="space-y-3">
                {section.dishes.map((dish) => {
                  const open = openId === dish.id;
                  const price = dish.menuPrice
                    ? formatRecommendationPrice(dish.menuPrice, resolveRecommendationCurrency(dish.menuPriceCurrency))
                    : '';
                  const technique = pickStaffNoteText(locale, dish.technique, dish.staffTranslations, 'technique');
                  const trainingNotes = pickStaffNoteText(
                    locale,
                    dish.trainingNotes,
                    dish.staffTranslations,
                    'training_notes',
                  );
                  return (
                    <article key={dish.id} className="bg-white rounded-[24px] border border-slate-100 shadow-sm overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setOpenId(open ? null : dish.id)}
                        className="w-full text-left flex gap-3 p-3"
                      >
                        <div className="w-20 h-20 rounded-2xl overflow-hidden bg-slate-100 shrink-0">
                          {dish.imageUrl ? (
                            <img
                              src={dish.imageUrl}
                              alt=""
                              className="w-full h-full"
                              style={dishImageStyle(dish.imageObjectPosition, dish.imageScale)}
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-black text-slate-900 leading-tight">{dish.name}</h3>
                            {price ? <span className="text-sm font-black shrink-0">{price}</span> : null}
                          </div>
                          {dish.description ? (
                            <p className="mt-1 text-xs text-slate-500 line-clamp-2">{dish.description}</p>
                          ) : null}
                          {dish.allergens.length > 0 ? (
                            <p className="mt-2 text-[11px] font-bold text-rose-600 flex items-center gap-1">
                              <AlertTriangle size={12} />
                              {dish.allergens.join(', ')}
                            </p>
                          ) : null}
                          {!dish.isOnline && !dish.visibleInHotelHub ? (
                            <p className="mt-2 text-[10px] font-black uppercase tracking-widest text-slate-400">
                              {copy.unpublished}
                            </p>
                          ) : null}
                        </div>
                      </button>
                      {open ? (
                        <div className="px-4 pb-4 space-y-3 border-t border-slate-50 pt-3">
                          {dish.description ? (
                            <p className="text-sm text-slate-600 leading-relaxed">{dish.description}</p>
                          ) : null}
                          {dish.ingredients.length > 0 ? (
                            <p className="text-xs text-slate-500">
                              <span className="font-black uppercase tracking-widest text-[10px] text-slate-400">{copy.ingredients} </span>
                              {dish.ingredients.join(', ')}
                            </p>
                          ) : null}
                          {technique.trim() ? (
                            <div className="rounded-2xl bg-slate-900 text-amber-50 p-4">
                              <p className="text-[10px] font-black uppercase tracking-widest text-amber-200 mb-2">
                                {copy.technique}
                              </p>
                              <p className="text-sm whitespace-pre-wrap leading-relaxed">{technique}</p>
                            </div>
                          ) : null}
                          {trainingNotes.trim() ? (
                            <div className="rounded-2xl bg-amber-50 border border-amber-100 p-4">
                              <p className="text-[10px] font-black uppercase tracking-widest text-amber-700 flex items-center gap-1 mb-2">
                                <BookOpen size={12} /> {copy.training}
                              </p>
                              <p className="text-sm text-amber-950 whitespace-pre-wrap leading-relaxed">{trainingNotes}</p>
                            </div>
                          ) : null}
                          {!technique.trim() && !trainingNotes.trim() ? (
                            <p className="text-xs text-slate-400">{copy.noNotes}</p>
                          ) : null}
                        </div>
                      ) : technique.trim() || trainingNotes.trim() ? (
                        <div className="px-4 pb-3 space-y-2">
                          {technique.trim() ? (
                            <div className="rounded-xl bg-slate-900 text-amber-50 px-3 py-2">
                              <p className="text-[10px] font-black uppercase tracking-widest text-amber-200 mb-1">
                                {copy.techniqueShort}
                              </p>
                              <p className="text-xs whitespace-pre-wrap leading-relaxed line-clamp-3">{technique}</p>
                            </div>
                          ) : null}
                          {trainingNotes.trim() ? (
                            <p className="text-[11px] text-amber-800 bg-amber-50 rounded-xl px-3 py-2 line-clamp-2">
                              {trainingNotes}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </main>
    </div>
  );
};
