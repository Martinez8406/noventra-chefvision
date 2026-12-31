import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, Loader2, Search, Users } from 'lucide-react';
import { teamTrainingDb, type TeamPreviewDish, type TeamPreviewPayload } from '../services/teamTrainingService';
import { dishImageStyle } from '../utils/dishFrame';
import { formatRecommendationPrice, resolveRecommendationCurrency } from '../utils/recommendationCurrency';

interface Props {
  token: string | null;
}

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

  useEffect(() => {
    document.title = 'Podgląd dla zespołu — ChefVision';
    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement('meta');
      robots.setAttribute('name', 'robots');
      document.head.appendChild(robots);
    }
    robots.setAttribute('content', 'noindex, nofollow');
  }, []);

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

  const filtered = useMemo(() => {
    const dishes = payload?.dishes ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return dishes;
    return dishes.filter((dish) => {
      const hay = [
        dish.name,
        dish.description,
        dish.category ?? '',
        dish.trainingNotes,
        dish.technique,
        ...dish.allergens,
        ...dish.ingredients,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [payload, query]);

  const sections = useMemo(
    () => groupDishes(filtered, payload?.menuCategories ?? []),
    [filtered, payload?.menuCategories],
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
        <div className="max-w-md mx-auto bg-white rounded-[28px] border border-slate-100 shadow-sm p-8 text-center space-y-3">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-500">
            <Users size={22} />
          </div>
          <h1 className="text-xl font-black text-slate-900">Link nie działa</h1>
          <p className="text-sm text-slate-500 leading-relaxed">
            Ten podgląd dla zespołu jest wyłączony albo link został zmieniony. Poproś szefa kuchni o nowy adres.
          </p>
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
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Podgląd dla zespołu</p>
            <h1 className="text-lg font-black truncate">{payload.restaurantName}</h1>
          </div>
        </div>
        <div className="max-w-3xl mx-auto px-4 pb-4">
          <p className="text-xs text-slate-500 mb-3">
            Widok tylko do odczytu dla kelnerów i kuchni. Goście tego nie widzą.
          </p>
          <label className="relative block">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Szukaj dania, alergenu albo notatki..."
              className="w-full pl-10 pr-4 py-3 rounded-2xl border border-slate-200 bg-slate-50 text-sm outline-none focus:ring-2 focus:ring-slate-900/10"
            />
          </label>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-5 pb-16 space-y-8">
        {sections.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-10">Brak dań do pokazania.</p>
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
                              Jeszcze nie w menu gościa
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
                              <span className="font-black uppercase tracking-widest text-[10px] text-slate-400">Składniki: </span>
                              {dish.ingredients.join(', ')}
                            </p>
                          ) : null}
                          {dish.technique.trim() ? (
                            <div className="rounded-2xl bg-slate-900 text-amber-50 p-4">
                              <p className="text-[10px] font-black uppercase tracking-widest text-amber-200 mb-2">
                                Technika wykonania — notatki dla pracowników
                              </p>
                              <p className="text-sm whitespace-pre-wrap leading-relaxed">{dish.technique}</p>
                            </div>
                          ) : null}
                          {dish.trainingNotes.trim() ? (
                            <div className="rounded-2xl bg-amber-50 border border-amber-100 p-4">
                              <p className="text-[10px] font-black uppercase tracking-widest text-amber-700 flex items-center gap-1 mb-2">
                                <BookOpen size={12} /> Notatka szkoleniowa
                              </p>
                              <p className="text-sm text-amber-950 whitespace-pre-wrap leading-relaxed">{dish.trainingNotes}</p>
                            </div>
                          ) : null}
                          {!dish.technique.trim() && !dish.trainingNotes.trim() ? (
                            <p className="text-xs text-slate-400">Brak notatek dla zespołu przy tym daniu.</p>
                          ) : null}
                        </div>
                      ) : dish.technique.trim() || dish.trainingNotes.trim() ? (
                        <div className="px-4 pb-3 space-y-2">
                          {dish.technique.trim() ? (
                            <div className="rounded-xl bg-slate-900 text-amber-50 px-3 py-2">
                              <p className="text-[10px] font-black uppercase tracking-widest text-amber-200 mb-1">
                                Technika wykonania
                              </p>
                              <p className="text-xs whitespace-pre-wrap leading-relaxed line-clamp-3">{dish.technique}</p>
                            </div>
                          ) : null}
                          {dish.trainingNotes.trim() ? (
                            <p className="text-[11px] text-amber-800 bg-amber-50 rounded-xl px-3 py-2 line-clamp-2">
                              {dish.trainingNotes}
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
