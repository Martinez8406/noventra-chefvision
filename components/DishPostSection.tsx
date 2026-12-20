import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, Download, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type { Dish } from '../types';
import { dishPosts, type PostQuota } from '../services/dishPostsService';
import { formatPostPrice, renderPostImage, type PostStyle } from '../utils/postImage';

interface Props {
  /** ZAPISANE danie — post powstaje z danych w bazie. */
  dish: Dish;
}

const STYLES: PostStyle[] = ['elegancki', 'luz', 'danie_dnia', 'promocja'];
const PROMO_MAX = 120;

function fileNameFor(dishName: string) {
  const slug = dishName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `post-${slug || 'danie'}.jpg`;
}

export const DishPostSection: React.FC<Props> = ({ dish }) => {
  const { t } = useTranslation('kitchen');
  const [quota, setQuota] = useState<PostQuota | null>(null);
  const [loading, setLoading] = useState(true);
  const [style, setStyle] = useState<PostStyle>('luz');
  const [promo, setPromo] = useState('');
  const [showPrice, setShowPrice] = useState(false);
  const [busy, setBusy] = useState<'all' | 'text' | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const imageUrlRef = useRef<string | null>(null);

  const hasPrice = Boolean(dish.menuPrice && String(dish.menuPrice).trim());
  const hasPhoto = Boolean(dish.imageUrl);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    dishPosts
      .getQuota()
      .then((q) => alive && setQuota(q))
      .catch((e) => alive && setError(e instanceof Error ? e.message : t('posts.loadFailed')))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [dish.id, t]);

  // Sprzątanie podglądu (blob URL) przy zmianie dania / zamknięciu panelu.
  useEffect(() => {
    setImageUrl(null);
    setImageBlob(null);
    setText('');
    setError(null);
  }, [dish.id]);
  useEffect(() => {
    if (imageUrlRef.current && imageUrlRef.current !== imageUrl) URL.revokeObjectURL(imageUrlRef.current);
    imageUrlRef.current = imageUrl;
  }, [imageUrl]);
  useEffect(() => () => {
    if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
  }, []);

  const promoMissing = style === 'promocja' && !promo.trim();

  const generate = async (mode: 'all' | 'text') => {
    if (!quota) return;
    setBusy(mode);
    setError(null);
    setCopied(false);
    try {
      const textPromise = dishPosts.generateText({ dishId: dish.id, style, promo, showPrice: hasPrice && showPrice });
      const imagePromise =
        mode === 'all'
          ? renderPostImage({
              imageUrl: dish.imageUrl,
              objectPosition: dish.imageObjectPosition,
              scale: dish.imageScale,
              dishName: dish.name,
              style,
              restaurantName: quota.restaurantName,
              priceLabel: hasPrice && showPrice ? formatPostPrice(dish.menuPrice, dish.menuPriceCurrency) : null,
              promo: style === 'promocja' ? promo : null,
            })
          : null;
      const [textResult, imageResult] = await Promise.allSettled([textPromise, imagePromise]);

      if (textResult.status === 'fulfilled') {
        setText(textResult.value.text);
        setQuota((q) => (q ? { ...q, remaining: textResult.value.remaining, limit: textResult.value.limit } : q));
      }
      if (mode === 'all') {
        if (imageResult.status === 'fulfilled' && imageResult.value) {
          setImageUrl(imageResult.value.url);
          setImageBlob(imageResult.value.blob);
        } else {
          setImageUrl(null);
          setImageBlob(null);
        }
      }
      const firstError = [textResult, imageResult].find((r) => r.status === 'rejected') as
        | PromiseRejectedResult
        | undefined;
      if (firstError) {
        setError(firstError.reason instanceof Error ? firstError.reason.message : t('posts.failed'));
      }
    } finally {
      setBusy(null);
    }
  };

  const download = () => {
    if (!imageBlob) return;
    const url = URL.createObjectURL(imageBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileNameFor(dish.name);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* schowek niedostępny — tekst można zaznaczyć ręcznie */
    }
  };

  const header = (
    <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest flex items-center gap-2">
      <Sparkles size={12} /> {t('posts.title')}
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

  if (!quota?.canCreate) {
    return (
      <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 space-y-2">
        {header}
        <p className="text-xs text-slate-500 leading-relaxed">{error || t('posts.premiumOnly')}</p>
      </div>
    );
  }

  const noQuota = quota.remaining <= 0;
  const canGenerate = hasPhoto && !noQuota && !promoMissing && !busy;

  return (
    <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-4 space-y-3">
      {header}
      <p className="text-xs text-slate-500 leading-relaxed">{t('posts.intro')}</p>

      <div className="grid grid-cols-2 gap-2">
        {STYLES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={style === s}
            onClick={() => setStyle(s)}
            className={`rounded-xl border-2 px-3 py-2 text-xs font-bold transition-colors ${
              style === s
                ? 'border-amber-500 bg-amber-50 text-amber-800'
                : 'border-slate-100 bg-white text-slate-500 hover:border-slate-200'
            }`}
          >
            {t(`posts.style.${s}`)}
          </button>
        ))}
      </div>

      {style === 'promocja' && (
        <label className="block">
          <span className="text-[11px] font-bold text-slate-600">{t('posts.promoLabel')}</span>
          <input
            type="text"
            value={promo}
            maxLength={PROMO_MAX}
            onChange={(e) => setPromo(e.target.value)}
            placeholder={t('posts.promoPlaceholder')}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:ring-4 focus:ring-amber-500/10"
          />
          <span className="mt-1 block text-[10px] text-slate-400">{t('posts.promoHint')}</span>
        </label>
      )}

      {hasPrice && (
        <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
          <input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />
          {t('posts.showPrice', { price: formatPostPrice(dish.menuPrice, dish.menuPriceCurrency) })}
        </label>
      )}

      <button
        type="button"
        onClick={() => void generate('all')}
        disabled={!canGenerate}
        className="w-full py-3 rounded-2xl bg-amber-500 text-white font-bold text-sm flex items-center justify-center gap-2 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {busy === 'all' ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
        {busy === 'all' ? t('posts.generating') : imageUrl || text ? t('posts.createAgain') : t('posts.create')}
      </button>
      <p className="text-[11px] text-slate-500 leading-relaxed">
        {!hasPhoto
          ? t('posts.needsPhoto')
          : noQuota
            ? t('posts.limitReached', { limit: quota.limit })
            : `${t('posts.remaining', { remaining: quota.remaining, limit: quota.limit })} · ${t('posts.savedDataHint')}`}
      </p>

      {(imageUrl || text) && (
        <div className="space-y-3 pt-1">
          {imageUrl && (
            <>
              <img
                src={imageUrl}
                alt={t('posts.previewAlt', { dish: dish.name })}
                className="w-full aspect-[4/5] rounded-xl object-cover border border-slate-100"
              />
              <button
                type="button"
                onClick={download}
                className="w-full py-3 rounded-2xl bg-slate-900 text-white font-bold text-sm flex items-center justify-center gap-2 hover:bg-slate-800"
              >
                <Download size={16} /> {t('posts.downloadImage')}
              </button>
            </>
          )}
          {text && (
            <div className="space-y-2">
              <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">{t('posts.text')}</p>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={7}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed outline-none focus:ring-4 focus:ring-amber-500/10"
              />
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => void copy()}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900"
                >
                  {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  {copied ? t('posts.copied') : t('posts.copyText')}
                </button>
                <button
                  type="button"
                  onClick={() => void generate('text')}
                  disabled={!canGenerate}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 disabled:opacity-40"
                >
                  {busy === 'text' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  {t('posts.otherText')}
                </button>
              </div>
              <p className="text-[10px] text-slate-400 leading-relaxed">{t('posts.checkBeforePosting')}</p>
            </div>
          )}
        </div>
      )}

      {error && <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{error}</p>}
    </div>
  );
};
