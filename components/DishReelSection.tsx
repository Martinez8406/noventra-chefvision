import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Clapperboard, Copy, Download, Loader2 } from 'lucide-react';
import type { ReelMood, ReelOrder, ReelQuota } from '../types';
import { reelOrders } from '../services/reelOrdersService';

interface Props {
  dishId: string;
  dishName: string;
  /** Czy danie ma ZAPISANE zdjęcie (rolka powstaje z danych w bazie). */
  hasSavedPhoto: boolean;
}

const NOTE_MAX = 200;
const MOODS: ReelMood[] = ['spokojna', 'energiczna'];

const STATUS_CLASS: Record<ReelOrder['status'], string> = {
  requested: 'bg-amber-50 text-amber-800 border-amber-200',
  in_progress: 'bg-sky-50 text-sky-800 border-sky-200',
  done: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-slate-100 text-slate-500 border-slate-200',
};

/** Pobranie MP4 z innej domeny (Supabase Storage): atrybut `download` tam nie działa, więc przez blob. */
async function downloadFile(url: string, fileName: string) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const blobUrl = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}

function fileNameFor(dishName: string) {
  const slug = dishName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `rolka-${slug || 'danie'}.mp4`;
}

export const DishReelSection: React.FC<Props> = ({ dishId, dishName, hasSavedPhoto }) => {
  const { t, i18n } = useTranslation('kitchen');
  const [quota, setQuota] = useState<ReelQuota | null>(null);
  const [orders, setOrders] = useState<ReelOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [mood, setMood] = useState<ReelMood | null>(null);
  const locale = i18n.language === 'en' ? 'en-GB' : 'pl-PL';

  const reload = useCallback(async () => {
    try {
      const data = await reelOrders.getMine();
      setQuota(data.quota);
      setOrders(data.orders);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('reels.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    setLoading(true);
    void reload();
  }, [reload, dishId]);

  // Najnowsze nieanulowane zlecenie tego dania.
  const latest = orders.find((o) => o.dishId === dishId && o.status !== 'cancelled') ?? null;
  const isOpen = latest?.status === 'requested' || latest?.status === 'in_progress';

  const order = async () => {
    if (!quota) return;
    const ok = window.confirm(t('reels.confirm', { dish: dishName, remaining: quota.remaining }));
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await reelOrders.request(dishId, { note, mood });
      setNote('');
      setMood(null);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('reels.loadFailed'));
    } finally {
      setBusy(false);
    }
  };

  const copyCaption = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* schowek niedostępny — tekst i tak jest widoczny do zaznaczenia */
    }
  };

  const header = (
    <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest flex items-center gap-2">
      <Clapperboard size={12} /> {t('reels.title')}
    </p>
  );

  if (loading) {
    return (
      <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 space-y-3">
        {header}
        <Loader2 size={16} className="animate-spin text-slate-400" />
      </div>
    );
  }

  if (!quota?.canOrder) {
    return (
      <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 space-y-2">
        {header}
        <p className="text-xs text-slate-500 leading-relaxed">{error || t('reels.premiumOnly')}</p>
      </div>
    );
  }

  const canOrderNow = !isOpen && quota.remaining > 0 && hasSavedPhoto && !busy;

  return (
    <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 space-y-3">
      {header}

      {latest ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${STATUS_CLASS[latest.status]}`}
            >
              {t(`reels.status.${latest.status}`)}
            </span>
            <span className="text-[11px] text-slate-400">
              {t('reels.orderedAt', {
                date: new Date(latest.createdAt).toLocaleDateString(locale),
              })}
            </span>
          </div>

          {isOpen && latest.dueAt && (
            <p className="text-xs font-bold text-slate-700">
              {t('reels.dueAt', {
                date: new Date(latest.dueAt).toLocaleDateString(locale, {
                  weekday: 'long',
                  day: '2-digit',
                  month: '2-digit',
                }),
              })}
            </p>
          )}
          {(latest.note || latest.mood) && (
            <div className="text-[11px] text-slate-500 space-y-0.5">
              {latest.mood && <p>{t('reels.yourMood', { mood: t(`reels.mood.${latest.mood}`) })}</p>}
              {latest.note && <p>{t('reels.yourNote', { note: latest.note })}</p>}
            </div>
          )}

          {latest.status === 'done' && latest.videoUrl && (
            <div className="space-y-3">
              <video
                src={latest.videoUrl}
                controls
                playsInline
                preload="metadata"
                className="w-40 aspect-[9/16] rounded-xl bg-black object-cover"
              />
              <button
                type="button"
                disabled={downloading}
                onClick={async () => {
                  setDownloading(true);
                  await downloadFile(latest.videoUrl!, fileNameFor(latest.dishName));
                  setDownloading(false);
                }}
                className="w-full py-3 rounded-2xl bg-slate-900 text-white font-bold text-sm flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50"
              >
                {downloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                {downloading ? t('reels.downloading') : t('reels.download')}
              </button>
              {latest.caption && (
                <div className="space-y-2">
                  <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">{t('reels.caption')}</p>
                  <p className="text-xs text-slate-700 whitespace-pre-line bg-white border border-slate-100 rounded-xl p-3 select-text">
                    {latest.caption}
                  </p>
                  <button
                    type="button"
                    onClick={() => void copyCaption(latest.caption!)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900"
                  >
                    {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                    {copied ? t('reels.copied') : t('reels.copyCaption')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="text-xs text-slate-500 leading-relaxed">{t('reels.intro')}</p>
      )}

      {!isOpen && (
        <>
          {quota.remaining > 0 && hasSavedPhoto && (
            <div className="space-y-3">
              <label className="block">
                <span className="text-[11px] font-bold text-slate-600">{t('reels.noteLabel')}</span>
                <textarea
                  value={note}
                  maxLength={NOTE_MAX}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  placeholder={t('reels.notePlaceholder')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:ring-4 focus:ring-amber-500/10 resize-none"
                />
                <span className="block text-right text-[10px] text-slate-400">
                  {note.length}/{NOTE_MAX}
                </span>
              </label>
              <div>
                <span className="text-[11px] font-bold text-slate-600">{t('reels.moodLabel')}</span>
                <div className="mt-1 flex gap-2">
                  {MOODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mood === m}
                      onClick={() => setMood((cur) => (cur === m ? null : m))}
                      className={`flex-1 rounded-xl border-2 px-3 py-2 text-xs font-bold transition-colors ${
                        mood === m
                          ? 'border-amber-500 bg-amber-50 text-amber-800'
                          : 'border-slate-100 bg-white text-slate-500 hover:border-slate-200'
                      }`}
                    >
                      {t(`reels.mood.${m}`)}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[10px] text-slate-400">{t('reels.moodHint')}</p>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => void order()}
            disabled={!canOrderNow}
            className="w-full py-3 rounded-2xl bg-amber-500 text-white font-bold text-sm flex items-center justify-center gap-2 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Clapperboard size={16} />}
            {busy ? t('reels.ordering') : latest ? t('reels.orderAnother') : t('reels.order')}
          </button>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            {!hasSavedPhoto
              ? t('reels.needsPhoto')
              : quota.remaining > 0
                ? `${t('reels.remaining', { remaining: quota.remaining, limit: quota.limit })} · ${t('reels.savedDataHint')}`
                : t('reels.limitReached', { limit: quota.limit })}
          </p>
          {quota.remaining > 0 && hasSavedPhoto && (
            <p className="text-[11px] text-slate-500 leading-relaxed">
              {t('reels.turnaround')} {t('reels.weekendTip')}
            </p>
          )}
        </>
      )}

      {error && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{error}</p>
      )}
    </div>
  );
};
