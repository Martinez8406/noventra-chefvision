import React, { useState } from 'react';
import { ArrowLeft, Check, Loader2, Package } from 'lucide-react';
import { BRAND_LOGO_SRC } from '../constants';
import { blackFridayPricingView, formatZlAmount } from '../lib/blackFriday.js';
import {
  PREMIUM_YEAR_DISCOUNT_PERCENT,
  PREMIUM_YEAR_LIST_PLN,
  PREMIUM_YEAR_SAVINGS_PLN,
  PRICES_PLN,
  START_YEAR_LIST_PLN,
  START_YEAR_SAVINGS_PLN,
} from '../lib/pricingCatalog.js';
import { canPurchaseTokenPacks } from '../utils/tokens';
import type { FlyerServiceStatus, MenuServiceStatus, SubscriptionStatus } from '../types';

export type PricingPlanType =
  | 'start'
  | 'start_annual'
  | 'premium'
  | 'annual'
  | 'tokens'
  | 'menu_service'
  | 'flyer_service'
  | 'implementation_bundle';

type BillingInterval = 'month' | 'year';

interface Props {
  subscriptionStatus?: SubscriptionStatus;
  menuServiceStatus?: MenuServiceStatus | null;
  flyerServiceStatus?: FlyerServiceStatus | null;
  onBack: () => void;
  onBuy: (plan: PricingPlanType) => Promise<void>;
}

const START_FEATURES = [
  'Menu bez znaku wodnego',
  'Tłumaczenia menu na 14 języków',
  'Pairingi i upselling',
  'Statystyki otwarć menu',
  'Wiadomość do managera z poziomu menu',
  '10 tokenów AI miesięcznie',
] as const;

const PREMIUM_FEATURES = [
  'Hotel Hub',
  'Panel informacyjny',
  'Klub gości Premium',
  'Poproś kelnera / poproś o rachunek',
  'Ranking popularności dań',
  '50 tokenów AI miesięcznie',
  'Pomoc we wdrożeniu',
] as const;

const TOKEN_PACK_FEATURES = [
  'Bezterminowe',
  'Dostępne w planie Start i Premium',
  'Idealne na zmianę karty sezonowej',
] as const;

const MENU_SERVICE_FEATURES = [
  'Zespół ChefVision buduje Twoje menu cyfrowe',
  'Zdjęcia, opisy, kategorie i ceny',
  'Gotowe publiczne menu z linkiem i QR',
] as const;

const FLYER_FEATURES = [
  'Spersonalizowana ulotka QR do druku (PDF, A5)',
  '3 warianty projektu i 3 drobne poprawki',
] as const;

function isServiceActive(status?: MenuServiceStatus | FlyerServiceStatus | null) {
  return status === 'pending' || status === 'paid' || status === 'in_progress';
}

export const PricingPage: React.FC<Props> = ({
  subscriptionStatus,
  menuServiceStatus,
  flyerServiceStatus,
  onBack,
  onBuy,
}) => {
  const [busy, setBusy] = useState<PricingPlanType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [interval, setInterval] = useState<BillingInterval>('month');
  const canBuyTokens = canPurchaseTokenPacks(subscriptionStatus);
  const menuActive = isServiceActive(menuServiceStatus);
  const flyerActive = isServiceActive(flyerServiceStatus);
  const yearly = interval === 'year';
  const blackFriday = blackFridayPricingView();
  const promo = blackFriday.active;
  const ctaClass = promo
    ? 'mt-8 flex h-12 w-full items-center justify-center rounded-2xl bg-[#3dcf8e] text-base font-bold text-[#102117] transition-colors hover:bg-[#34c484] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4f6f8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#171a21] disabled:cursor-not-allowed disabled:opacity-50'
    : 'mt-8 w-full py-3.5 rounded-2xl font-black text-sm text-[#0a1a12] bg-gradient-to-r from-emerald-400 to-green-500 hover:from-emerald-300 hover:to-green-400 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

  const handleBuy = async (plan: PricingPlanType) => {
    if (plan === 'tokens' && !canBuyTokens) return;
    if (plan === 'menu_service' && menuActive) return;
    if (plan === 'flyer_service' && flyerActive) return;
    setBusy(plan);
    setError(null);
    try {
      await onBuy(plan);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nie udało się otworzyć płatności.');
      setBusy(null);
    }
  };

  return (
    <div className={promo ? 'min-h-screen bg-[#07080c] text-[#f4f6f8]' : 'min-h-screen bg-slate-50 text-slate-900'}>
      {promo && (
        <style>{`
          .cv-bf-glitch{position:relative;isolation:isolate;margin:0;color:#fff;font-weight:900;letter-spacing:-.04em;line-height:.88;white-space:nowrap;transform:skew(-8deg);font-size:clamp(2.15rem,5.6vw,4.15rem)}
          .cv-bf-glitch span{position:relative;z-index:1;color:#fff;text-shadow:0 0 16px rgba(255,255,255,.35)}
          .cv-bf-glitch:before,.cv-bf-glitch:after{content:attr(data-text);position:absolute;inset:0;z-index:0;pointer-events:none}
          .cv-bf-glitch:before{color:#ff2438;text-shadow:0 0 14px rgba(255,36,56,.75);transform:translate(-5px,1px)}
          .cv-bf-glitch:after{color:#2de7ff;text-shadow:0 0 14px rgba(45,231,255,.7);transform:translate(5px,-1px)}
          @media (prefers-reduced-motion: reduce){
            .cv-bf-glitch{transform:none}
            .cv-bf-glitch:before,.cv-bf-glitch:after{display:none}
          }
        `}</style>
      )}
      <header className={promo
        ? 'sticky top-0 z-20 border-b border-white/10 bg-[#07080c]/90 backdrop-blur-sm'
        : 'sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-sm'}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className={promo
              ? 'inline-flex items-center gap-2 rounded-lg text-sm font-bold text-[#d5dbe3] hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3dcf8e]'
              : 'inline-flex items-center gap-2 rounded-lg text-sm font-bold text-slate-600 hover:text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500'}
          >
            <ArrowLeft size={18} />
            Wróć do aplikacji
          </button>
          <div className="flex items-center gap-2">
            <img src={BRAND_LOGO_SRC} alt="" className="h-8 w-8 rounded-lg object-cover" />
            <span className={promo ? 'font-black italic text-[#f4f6f8]' : 'font-black italic text-slate-900'}>Chefvision</span>
          </div>
        </div>
      </header>
      {promo && (
        <div className="border-b border-white/10 bg-[#0f1720] text-white">
          <div className="max-w-6xl mx-auto flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="text-sm font-semibold leading-snug sm:text-[15px]">
              Black Friday w ChefVision: -50% na wdrożenie menu, 3 miesiące Premium i ulotkę QR.
            </p>
            <p className="text-sm leading-snug text-white/75">Od 6 do 30 listopada.</p>
          </div>
        </div>
      )}

      <main className={`max-w-6xl mx-auto px-4 sm:px-6 ${promo ? 'py-8 sm:py-10' : 'py-10 sm:py-14'}`}>
        {promo ? (
          <div className="mb-8 flex flex-col items-start justify-between gap-6 md:mb-10 md:flex-row md:items-center">
            <div className="flex flex-col gap-0.5 text-[1.05rem] font-extrabold leading-tight text-[#f7f8fa]">
              <p><span className="text-[#ff2a2a]">Black Friday</span> w ChefVision:</p>
              <p><span className="text-[#ff2a2a]">-50%</span> na wdrożenie menu</p>
              <p><span className="text-[#ff2a2a]">-50%</span> Premium przez 3 miesiące</p>
              <p><span className="text-[#ff2a2a]">-50%</span> na ulotkę QR.</p>
              <p className="mt-1 font-semibold">Od 6 do 30 listopada.</p>
            </div>
            <p className="cv-bf-glitch" data-text="BLACK FRIDAY" aria-hidden="true">
              <span>BLACK FRIDAY</span>
            </p>
          </div>
        ) : (
          <div className="text-center max-w-2xl mx-auto mb-8 sm:mb-10">
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-slate-900">
              Wybierz plan dla swojej restauracji
            </h1>
            <p className="mt-3 text-slate-600 text-sm sm:text-base">
              Rozwiń menu cyfrowe, zwiększ sprzedaż i obsłuż gości z całego świata.
            </p>
          </div>
        )}
        <div className={promo ? 'mb-8 flex justify-center md:mb-10' : 'mb-8 flex justify-center sm:mb-10'}>
          <div
            className={promo
              ? 'inline-flex rounded-full bg-[#22262e] p-1'
              : 'inline-flex rounded-2xl border border-slate-200 bg-white p-1 shadow-sm'}
            role="group"
            aria-label="Okres rozliczenia"
          >
            <button
              type="button"
              onClick={() => setInterval('month')}
              aria-pressed={interval === 'month'}
              className={`px-4 sm:px-5 py-2.5 text-sm font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3dcf8e] ${
                promo ? 'rounded-full' : 'rounded-xl'
              } ${
                interval === 'month'
                  ? promo ? 'bg-[#f3f5f8] text-[#121418]' : 'bg-slate-900 text-white'
                  : promo ? 'bg-transparent text-[#d5dbe3] hover:text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Miesięcznie
            </button>
            <button
              type="button"
              onClick={() => setInterval('year')}
              aria-pressed={interval === 'year'}
              className={`px-4 sm:px-5 py-2.5 text-sm font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3dcf8e] ${
                promo ? 'rounded-full' : 'rounded-xl'
              } ${
                interval === 'year'
                  ? promo ? 'bg-[#f3f5f8] text-[#121418]' : 'bg-slate-900 text-white'
                  : promo ? 'bg-transparent text-[#d5dbe3] hover:text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Rocznie
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto items-stretch">
          <div className={promo
            ? 'flex flex-col rounded-[1.75rem] border border-[#2a2f38] bg-[#171a21] p-6 sm:p-8'
            : 'flex flex-col rounded-[28px] border border-slate-200 bg-white p-6 sm:p-8 shadow-sm'}>
            <p className={`text-4xl font-black tracking-tight ${promo ? 'text-[#f4f6f8]' : 'text-slate-900'}`}>
              {yearly ? PRICES_PLN.startYear : PRICES_PLN.startMonth} zł
              <span className={`text-lg font-bold ${promo ? 'text-[#f4f6f8]' : 'text-slate-500'}`}> {yearly ? '/ rok' : '/ miesiąc'}</span>
            </p>
            {yearly ? (
              <p className={`mt-2 text-sm font-semibold ${promo ? 'text-[#3dcf8e]' : 'text-emerald-700'}`}>
                2 miesiące gratis — płacisz za 10 miesięcy, korzystasz 12
              </p>
            ) : (
              <p className={`mt-2 text-sm ${promo ? 'text-[#a7b0bb]' : 'text-slate-500'}`}>
                Rocznie {PRICES_PLN.startYear} zł — 2 miesiące gratis
              </p>
            )}
            <h2 className={`mt-3 text-2xl font-black ${promo ? 'text-[#f4f6f8]' : 'text-slate-900'}`}>Start</h2>
            <p className={`mt-2 text-sm leading-relaxed ${promo ? 'text-[#a7b0bb]' : 'text-slate-600'}`}>
              Wszystko, czego potrzebujesz, aby stworzyć profesjonalne cyfrowe menu i lepiej obsługiwać gości.
            </p>
            {yearly && (
              <div className={promo
                ? 'mt-4 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-[#d5dbe3]'
                : 'mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700'}>
                <p>
                  {PRICES_PLN.startMonth} zł × 12 = {START_YEAR_LIST_PLN} zł / rok
                </p>
                <p className={`font-black ${promo ? 'text-[#f4f6f8]' : 'text-slate-900'}`}>Plan roczny: {PRICES_PLN.startYear} zł / rok</p>
                <p className={`font-semibold ${promo ? 'text-[#3dcf8e]' : 'text-emerald-700'}`}>Oszczędzasz {START_YEAR_SAVINGS_PLN} zł</p>
                <p className={`mt-2 ${promo ? 'text-[#a7b0bb]' : 'text-slate-600'}`}>Ulotka QR w cenie.</p>
              </div>
            )}
            <ul className="mt-6 space-y-2.5 flex-1">
              {START_FEATURES.map((f) => (
                <li key={f} className={`flex items-start gap-2.5 text-sm ${promo ? 'text-[#f4f6f8]' : 'text-slate-700'}`}>
                  <Check size={16} className="mt-0.5 shrink-0 text-[#22c55e]" strokeWidth={3} />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void handleBuy(yearly ? 'start_annual' : 'start')}
              className={ctaClass}
            >
              {busy === 'start' || busy === 'start_annual' ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 size={16} className="animate-spin" />
                  Przekierowanie…
                </span>
              ) : (
                'Wybieram Start'
              )}
            </button>
          </div>

          <div className={promo
            ? 'flex flex-col rounded-[1.75rem] border-2 border-[#e3c06a] bg-[radial-gradient(90%_70%_at_100%_0%,rgba(120,84,18,0.42),transparent_58%),#12141a] p-6 sm:p-8 shadow-[0_0_0_1px_rgba(227,192,106,0.45),0_0_34px_rgba(214,168,58,0.38)]'
            : 'flex flex-col rounded-[28px] border-2 border-emerald-400 bg-white p-6 sm:p-8 shadow-sm'}>
            {promo && !yearly ? (
              <div className="mb-4 flex flex-wrap gap-2">
                <span className="inline-flex items-center rounded-full bg-[#e10600] px-3 py-1.5 text-[0.68rem] font-extrabold uppercase tracking-[0.06em] text-white">Black Friday</span>
                <span className="inline-flex items-center rounded-full border border-white/15 bg-[#101218] px-2.5 py-1 text-xs font-extrabold text-white">-50%</span>
              </div>
            ) : (
              <div className="inline-flex self-start items-center rounded-full bg-[#22c55e] text-white px-3 py-1 text-[10px] font-black uppercase tracking-widest">
                Najpopularniejszy
              </div>
            )}
            <p className={`text-4xl font-black tracking-tight ${promo ? 'mt-1 text-[#f4f6f8]' : 'mt-5 text-slate-900'}`}>
              {!yearly && blackFriday.active && (
                <span className="mr-2 text-[1.45rem] font-bold text-[#8d949e] line-through tabular-nums">
                  {formatZlAmount(PRICES_PLN.premiumMonth)} zł
                </span>
              )}
              <span className={!yearly && promo ? 'text-[#ff2d2d]' : undefined}>
                {formatZlAmount(yearly ? PRICES_PLN.premiumYear : blackFriday.premiumMonthlyPln)} zł
              </span>
              <span className={`text-lg font-bold ${promo ? 'text-[#f4f6f8]' : 'text-slate-500'}`}> {yearly ? '/ rok' : '/ miesiąc'}</span>
            </p>
            {yearly ? (
              <p className={`mt-2 text-sm font-semibold ${promo ? 'text-[#3dcf8e]' : 'text-emerald-700'}`}>
                {PREMIUM_YEAR_DISCOUNT_PERCENT}% taniej niż płatność miesięczna
                {promo ? `. Promocja −50% przez 3 miesiące dotyczy tylko planu miesięcznego. Plan roczny zostaje ${PRICES_PLN.premiumYear} zł.` : ''}
              </p>
            ) : blackFriday.active ? (
              <>
                <p className={`mt-2 text-sm font-semibold ${promo ? 'text-[#f4f6f8]' : 'text-emerald-700'}`}>{blackFriday.premiumLine}</p>
                <p className={`mt-1 text-sm ${promo ? 'text-[#a7b0bb]' : 'text-slate-500'}`}>
                  Rocznie {PRICES_PLN.premiumYear} zł — {PREMIUM_YEAR_DISCOUNT_PERCENT}% taniej
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-slate-500">
                Rocznie {PRICES_PLN.premiumYear} zł — {PREMIUM_YEAR_DISCOUNT_PERCENT}% taniej
              </p>
            )}
            <h2 className={`mt-3 text-2xl font-black ${promo ? 'text-[#f4f6f8]' : 'text-slate-900'}`}>Premium</h2>
            <p className={`mt-2 text-sm leading-relaxed ${promo ? 'text-[#a7b0bb]' : 'text-slate-600'}`}>
              Dla restauracji i hoteli, które chcą zapewnić gościom pełniejsze doświadczenie i wykorzystać więcej możliwości ChefVision.
            </p>
            {yearly && (
              <div className={promo
                ? 'mt-4 rounded-2xl border border-[#e3c06a]/30 bg-black/20 px-4 py-3 text-sm text-[#d5dbe3]'
                : 'mt-4 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-slate-700'}>
                <p>
                  Premium miesięcznie: {PRICES_PLN.premiumMonth} zł × 12 = {PREMIUM_YEAR_LIST_PLN} zł / rok
                </p>
                <p className={`font-black ${promo ? 'text-[#f4f6f8]' : 'text-slate-900'}`}>Plan roczny: {PRICES_PLN.premiumYear} zł / rok</p>
                <p className={`font-semibold ${promo ? 'text-[#3dcf8e]' : 'text-emerald-700'}`}>
                  Oszczędzasz {PREMIUM_YEAR_SAVINGS_PLN} zł · {PREMIUM_YEAR_DISCOUNT_PERCENT}% taniej
                </p>
                <p className={`mt-2 ${promo ? 'text-[#a7b0bb]' : 'text-slate-600'}`}>Wdrożenie menu i ulotka QR w cenie.</p>
              </div>
            )}
            <p className={`mt-5 text-sm font-black ${promo ? 'text-[#f4f6f8]' : 'text-slate-900'}`}>Wszystko ze Start +</p>
            <ul className="mt-3 space-y-2.5 flex-1">
              {PREMIUM_FEATURES.map((f) => (
                <li key={f} className={`flex items-start gap-2.5 text-sm ${promo ? 'text-[#f4f6f8]' : 'text-slate-700'}`}>
                  <Check size={16} className="mt-0.5 shrink-0 text-[#22c55e]" strokeWidth={3} />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={!!busy}
              onClick={() => void handleBuy(yearly ? 'annual' : 'premium')}
              className={ctaClass}
            >
              {busy === 'premium' || busy === 'annual' ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 size={16} className="animate-spin" />
                  Przekierowanie…
                </span>
              ) : (
                'Wybieram Premium'
              )}
            </button>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
          <ServiceCard
            title="Wdrożenie menu"
            price={blackFriday.menuPln}
            compareAt={blackFriday.active ? PRICES_PLN.menuService : undefined}
            note={blackFriday.active ? blackFriday.menuLine : 'Gratis przy zakupie rocznego planu Premium.'}
            detail={blackFriday.active ? 'Gratis przy zakupie rocznego planu Premium.' : undefined}
            noteClassName={blackFriday.active ? 'font-semibold text-[#ff5a2a]' : undefined}
            promo={promo}
            features={MENU_SERVICE_FEATURES}
            active={menuActive}
            done={menuServiceStatus === 'done'}
            busy={busy === 'menu_service'}
            disabled={!!busy || menuActive}
            idleLabel="Zlecam wdrożenie"
            onBuy={() => void handleBuy('menu_service')}
          />
          <ServiceCard
            title="Ulotka QR"
            price={blackFriday.flyerPln}
            compareAt={blackFriday.active ? PRICES_PLN.flyerService : undefined}
            note={blackFriday.active ? blackFriday.flyerLine : 'Gratis przy zakupie rocznego planu Start lub Premium.'}
            detail={blackFriday.active ? 'Gratis przy zakupie rocznego planu Start lub Premium.' : undefined}
            noteClassName={blackFriday.active ? 'font-semibold text-[#ff5a2a]' : undefined}
            promo={promo}
            features={FLYER_FEATURES}
            active={flyerActive}
            done={flyerServiceStatus === 'done'}
            busy={busy === 'flyer_service'}
            disabled={!!busy || flyerActive}
            idleLabel="Zamawiam ulotkę"
            onBuy={() => void handleBuy('flyer_service')}
          />
        </div>

        <div className={promo
          ? 'mt-10 max-w-4xl mx-auto rounded-[1.75rem] border border-[#2a2f38] bg-[#171a21] p-6 sm:p-8'
          : 'mt-10 rounded-[28px] border border-slate-200 bg-white p-6 sm:p-8 shadow-sm max-w-4xl mx-auto'}>
          <div className="flex flex-col lg:flex-row lg:items-center gap-8">
            <div className="flex-1 min-w-0">
              <div className={promo
                ? 'inline-flex items-center gap-2 rounded-full border border-white/15 bg-[#101218] text-[#f4f6f8] px-3 py-1 text-[10px] font-black uppercase tracking-widest'
                : 'inline-flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 px-3 py-1 text-[10px] font-black uppercase tracking-widest'}>
                <Package size={12} />
                Paczka tokenów
              </div>
              <h2 className={`mt-4 text-2xl font-black ${promo ? 'text-[#f4f6f8]' : 'text-slate-900'}`}>Paczka +50 tokenów</h2>
              <p className={`mt-2 text-sm leading-relaxed max-w-2xl ${promo ? 'text-[#a7b0bb]' : 'text-slate-600'}`}>
                Jednorazowy zakup. Tokeny nie przedawniają się — czekają na koncie aż do wykorzystania.
              </p>
              <ul className="mt-5 grid sm:grid-cols-2 gap-2.5">
                {TOKEN_PACK_FEATURES.map((f) => (
                  <li key={f} className={`flex items-start gap-2.5 text-sm ${promo ? 'text-[#f4f6f8]' : 'text-slate-700'}`}>
                    <Check size={16} className="mt-0.5 shrink-0 text-[#22c55e]" strokeWidth={3} />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              {!canBuyTokens && (
                <p className={promo
                  ? 'mt-4 text-sm text-[#f6d48a] bg-[#3a2d12] border border-[#e3c06a]/40 rounded-xl px-3 py-2.5'
                  : 'mt-4 text-sm text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2.5'}>
                  Paczka tokenów jest dostępna w aktywnym planie Start lub Premium.
                </p>
              )}
            </div>
            <div className="lg:w-56 shrink-0 text-center lg:text-right space-y-3">
              <p className={`text-4xl font-black ${promo ? 'text-[#f4f6f8]' : 'text-slate-900'}`}>
                30 zł
                <span className={`block text-sm font-bold mt-1 ${promo ? 'text-[#a7b0bb]' : 'text-slate-500'}`}>jednorazowo</span>
              </p>
              <button
                type="button"
                disabled={!!busy || !canBuyTokens}
                onClick={() => void handleBuy('tokens')}
                className={promo
                  ? 'flex h-12 w-full items-center justify-center rounded-2xl bg-[#3dcf8e] text-base font-bold text-[#102117] transition-colors hover:bg-[#34c484] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4f6f8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#171a21] disabled:cursor-not-allowed disabled:opacity-50'
                  : 'w-full py-3.5 rounded-2xl font-black text-sm text-[#0a1a12] bg-gradient-to-r from-emerald-400 to-green-500 hover:from-emerald-300 hover:to-green-400 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed'}
              >
                {busy === 'tokens' ? (
                  <span className="inline-flex items-center justify-center gap-2">
                    <Loader2 size={16} className="animate-spin" />
                    Przekierowanie…
                  </span>
                ) : (
                  'Kupuję'
                )}
              </button>
            </div>
          </div>
        </div>

        {error && (
          <p className={`mt-8 text-center text-sm font-medium ${promo ? 'text-[#ffb4b4]' : 'text-red-600'}`}>{error}</p>
        )}

        <p className={`mt-10 text-center text-[11px] leading-relaxed max-w-2xl mx-auto ${promo ? 'text-[#8d949e]' : 'text-slate-400'}`}>
          Tokeny subskrypcyjne resetują się 1. dnia każdego miesiąca i nie przechodzą na kolejny okres.
          Tokeny z paczki są bezterminowe.{' '}
          {blackFriday.active
            ? `${blackFriday.menuLine}. ${blackFriday.flyerLine}.`
            : `Wdrożenie menu (${PRICES_PLN.menuService} zł) oraz ulotka QR (${PRICES_PLN.flyerService} zł) to płatności jednorazowe — nie zmieniają planu subskrypcji.`}
          Wdrożenie menu jest gratis przy rocznym Premium. Ulotka QR jest gratis przy rocznym Start lub Premium.
          Plan roczny to jedna płatność za 12 miesięcy.
          Paczki +50 tokenów można dokupić w dowolnym momencie.
          Wezwanie kelnera / rachunek jest dostępne w planie Premium.
        </p>
      </main>
    </div>
  );
};

function ServiceCard({
  title,
  price,
  compareAt,
  note,
  detail,
  noteClassName,
  features,
  active,
  done,
  busy,
  disabled,
  idleLabel,
  onBuy,
  promo = false,
}: {
  title: string;
  price: number;
  compareAt?: number;
  note: string;
  detail?: string;
  noteClassName?: string;
  features: readonly string[];
  active: boolean;
  done: boolean;
  busy: boolean;
  disabled: boolean;
  idleLabel: string;
  onBuy: () => void;
  promo?: boolean;
}) {
  const priceBlock = (
    <p className={`text-3xl font-black tracking-tight ${promo ? 'mt-3 text-[#f7f8fa]' : 'mt-3 text-slate-900'}`}>
      {compareAt != null && compareAt !== price && (
        <span className={`mr-2 font-bold line-through tabular-nums ${promo ? 'text-[1.45rem] text-[#8d949e]' : 'text-xl text-slate-400'}`}>
          {formatZlAmount(compareAt)} zł
        </span>
      )}
      {formatZlAmount(price)} zł
      {!promo && <span className="text-base font-bold text-slate-500"> jednorazowo</span>}
    </p>
  );
  return (
    <div className={promo
      ? 'flex flex-col rounded-[1.75rem] border border-[#2a2f38] bg-[#171a21] p-6 sm:p-7'
      : 'flex flex-col rounded-[28px] border border-slate-200 bg-white p-6 sm:p-7 shadow-sm'}>
      {promo ? (
        <span className="inline-flex w-fit items-center rounded-full border border-white/15 bg-[#101218] px-3 py-1.5 text-[0.78rem] font-bold text-[#f4f6f8]">
          Promocja Black Friday
        </span>
      ) : (
        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Usługa jednorazowa</p>
      )}
      {promo && <h2 className="mt-4 text-2xl font-bold tracking-tight text-[#f4f6f8]">{title}</h2>}
      {priceBlock}
      <p className={`mt-1.5 text-sm leading-relaxed ${noteClassName || (promo ? 'text-[#a7b0bb]' : 'text-slate-600')}`}>{note}</p>
      {detail ? <p className={`mt-1 text-sm leading-relaxed ${promo ? 'text-[#a7b0bb]' : 'text-slate-600'}`}>{detail}</p> : null}
      {!promo && <h2 className="mt-3 text-xl font-black text-slate-900">{title}</h2>}
      <ul className="mt-5 space-y-2.5 flex-1">
        {features.map((f) => (
          <li key={f} className={`flex items-start gap-2.5 text-sm ${promo ? 'text-[#f4f6f8]' : 'text-slate-700'}`}>
            <Check size={16} className="mt-0.5 shrink-0 text-[#22c55e]" strokeWidth={3} />
            <span>{f}</span>
          </li>
        ))}
      </ul>
      {active && (
        <div className={promo
          ? 'mt-4 rounded-xl border border-white/10 bg-white/5 px-3.5 py-3'
          : 'mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3'}>
          <p className={`text-sm font-black ${promo ? 'text-[#f4f6f8]' : 'text-slate-900'}`}>Zlecenie w realizacji</p>
          <p className={`mt-1 text-xs leading-relaxed ${promo ? 'text-[#a7b0bb]' : 'text-slate-600'}`}>
            Otrzymaliśmy zlecenie. Damy znać, gdy będzie gotowe.
          </p>
        </div>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={onBuy}
        className={promo
          ? 'mt-6 flex h-12 w-full items-center justify-center rounded-2xl bg-[#3dcf8e] text-base font-bold text-[#102117] transition-colors hover:bg-[#34c484] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f4f6f8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#171a21] disabled:cursor-not-allowed disabled:opacity-50'
          : 'mt-6 w-full py-3.5 rounded-2xl font-black text-sm text-[#0a1a12] bg-gradient-to-r from-emerald-400 to-green-500 hover:from-emerald-300 hover:to-green-400 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed'}
      >
        {busy ? (
          <span className="inline-flex items-center justify-center gap-2">
            <Loader2 size={16} className="animate-spin" />
            Przekierowanie…
          </span>
        ) : active ? (
          'Zlecenie aktywne'
        ) : done ? (
          'Zamów ponownie'
        ) : (
          idleLabel
        )}
      </button>
    </div>
  );
}
