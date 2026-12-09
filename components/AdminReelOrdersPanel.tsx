import React, { useCallback, useEffect, useState } from 'react';
import { Clapperboard, Clock, ExternalLink, Loader2, MessageSquareText, Play, Upload, XCircle } from 'lucide-react';
import type { AdminReelOrder, ReelOrderStatus } from '../types';
import { adminReelOrders } from '../services/reelOrdersService';

const STATUS_LABEL: Record<ReelOrderStatus, string> = {
  requested: 'Nowe — do zrobienia',
  in_progress: 'W trakcie',
  done: 'Wysłane klientowi',
  cancelled: 'Anulowane',
};

const MOOD_LABEL = { spokojna: 'Spokojna', energiczna: 'Energiczna' } as const;

function isOverdue(order: AdminReelOrder, now = Date.now()) {
  const open = order.status === 'requested' || order.status === 'in_progress';
  return open && !!order.dueAt && Date.parse(order.dueAt) < now;
}

function formatDue(iso: string) {
  return new Date(iso).toLocaleString('pl-PL', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const STATUS_CLASS: Record<ReelOrderStatus, string> = {
  requested: 'bg-amber-50 text-amber-800 border-amber-200',
  in_progress: 'bg-sky-50 text-sky-800 border-sky-200',
  done: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-slate-100 text-slate-500 border-slate-200',
};

/** Jedno zlecenie: dane dania do lektora + wgranie gotowego MP4 i opisu posta. */
const ReelOrderRow: React.FC<{ order: AdminReelOrder; onChanged: () => Promise<void> }> = ({
  order,
  onChanged,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [caption, setCaption] = useState(order.caption ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDelivery, setShowDelivery] = useState(order.status === 'in_progress');

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Coś poszło nie tak.');
    } finally {
      setBusy(false);
    }
  };

  const open = order.status === 'requested' || order.status === 'in_progress';
  const overdue = isOverdue(order);

  return (
    <li
      className={`rounded-[22px] border bg-white p-4 sm:p-5 shadow-sm space-y-4 ${
        overdue ? 'border-red-300 ring-2 ring-red-100' : 'border-slate-200'
      }`}
    >
      <div className="flex flex-col sm:flex-row gap-4">
        {order.dishImageUrl ? (
          <a href={order.dishImageUrl} target="_blank" rel="noopener noreferrer" className="shrink-0" title="Otwórz zdjęcie w pełnym rozmiarze">
            <img src={order.dishImageUrl} alt={order.dishName} className="h-24 w-24 rounded-xl object-cover border border-slate-100" />
          </a>
        ) : (
          <div className="h-24 w-24 rounded-xl bg-slate-100 shrink-0" />
        )}

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-black text-slate-900">{order.dishName}</p>
            <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${STATUS_CLASS[order.status]}`}>
              {STATUS_LABEL[order.status]}
            </span>
          </div>
          <p className="text-sm text-slate-600">
            {order.clientName}
            {order.clientEmail ? <span className="text-slate-400"> · {order.clientEmail}</span> : null}
          </p>
          {open && order.dueAt && (
            <p className={`inline-flex items-center gap-1 text-xs font-black ${overdue ? 'text-red-600' : 'text-slate-700'}`}>
              <Clock size={12} />
              {overdue ? 'Po terminie! ' : 'Termin: '}
              {formatDue(order.dueAt)}
            </p>
          )}
          {(order.note || order.mood) && (
            <div className="rounded-xl bg-amber-50 border border-amber-100 px-3 py-2 text-xs text-amber-900 space-y-0.5">
              <p className="inline-flex items-center gap-1 font-black">
                <MessageSquareText size={12} /> Od klienta
              </p>
              <p>Klimat: {order.mood ? MOOD_LABEL[order.mood] : 'do wyboru'}</p>
              {order.note && <p>Co podkreślić: {order.note}</p>}
            </div>
          )}
          {order.dishPrice && <p className="text-xs text-slate-500">Cena w menu: {order.dishPrice}</p>}
          {order.dishDescription && <p className="text-xs text-slate-500 leading-relaxed">{order.dishDescription}</p>}
          {order.dishIngredients.length > 0 && (
            <p className="text-xs text-slate-400">Składniki: {order.dishIngredients.join(', ')}</p>
          )}
          <p className="text-[11px] text-slate-400">
            Zamówione: {new Date(order.createdAt).toLocaleString('pl-PL')}
            {order.completedAt ? ` · wysłane: ${new Date(order.completedAt).toLocaleString('pl-PL')}` : ''}
          </p>
          {order.videoUrl && (
            <a href={order.videoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-sky-700 hover:underline">
              <ExternalLink size={12} /> Wgrana rolka
            </a>
          )}
        </div>

        <div className="flex flex-wrap sm:flex-col items-start gap-2 shrink-0">
          {order.status === 'requested' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(async () => { await adminReelOrders.setStatus(order.id, 'in_progress'); setShowDelivery(true); })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 text-white px-3 py-2 text-xs font-black disabled:opacity-50"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              Start
            </button>
          )}
          {!showDelivery && order.status !== 'cancelled' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowDelivery(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-3 py-2 text-xs font-black disabled:opacity-50"
            >
              <Upload size={14} />
              {order.status === 'done' ? 'Podmień rolkę' : 'Wgraj rolkę'}
            </button>
          )}
          {open && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(`Anulować rolkę „${order.dishName}”? Klient odzyska 1 rolkę z limitu.`)) return;
                void run(() => adminReelOrders.setStatus(order.id, 'cancelled'));
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 text-slate-600 px-3 py-2 text-xs font-black disabled:opacity-50"
            >
              <XCircle size={14} />
              Anuluj
            </button>
          )}
        </div>
      </div>

      {showDelivery && order.status !== 'cancelled' && (
        <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4 space-y-3">
          <label className="block text-xs font-black text-slate-700">
            Gotowa rolka (MP4)
            <input
              type="file"
              accept="video/mp4"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-xs text-slate-600"
            />
          </label>
          <label className="block text-xs font-black text-slate-700">
            Opis posta dla klienta (z hashtagami)
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={4}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal"
              placeholder={`${order.dishName} — …\n\n#restauracja #jedzenie`}
            />
          </label>
          <button
            type="button"
            disabled={busy || !file}
            onClick={() =>
              file &&
              void run(async () => {
                await adminReelOrders.deliver(order, file, caption);
                setShowDelivery(false);
                setFile(null);
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2.5 text-xs font-black disabled:opacity-40"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            {busy ? 'Wgrywanie…' : 'Wyślij klientowi'}
          </button>
        </div>
      )}

      {error && <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{error}</p>}
    </li>
  );
};

export const AdminReelOrdersPanel: React.FC = () => {
  const [orders, setOrders] = useState<AdminReelOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);

  const reload = useCallback(async () => {
    setError(null);
    try {
      setOrders(await adminReelOrders.list());
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(
        msg.includes('reel_orders')
          ? 'Brak tabeli reel_orders — uruchom supabase/reel_orders.sql w Supabase.'
          : msg || 'Nie udało się wczytać zleceń rolek.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Otwarte: najbliższy termin na górze (spóźnione naturalnie pierwsze).
  const openOrders = orders
    .filter((o) => o.status === 'requested' || o.status === 'in_progress')
    .sort((a, b) => Date.parse(a.dueAt || a.createdAt) - Date.parse(b.dueAt || b.createdAt));
  const closedOrders = orders.filter((o) => o.status === 'done' || o.status === 'cancelled');

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex items-start gap-3">
        <div className="h-11 w-11 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0">
          <Clapperboard size={22} />
        </div>
        <div>
          <h2 className="text-2xl font-black text-slate-900 tracking-tight">Zlecenia rolek</h2>
          <p className="mt-1 text-sm text-slate-600">
            Klienci Premium zamawiają rolkę przy daniu (4 na miesiąc). Obiecany termin: 2 dni robocze. Wyrenderuj ją u
            siebie, wgraj MP4 i opis posta — klient pobierze ją w panelu dania.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-slate-500 py-16 justify-center">
          <Loader2 className="animate-spin" size={20} />
          Ładowanie zleceń…
        </div>
      ) : error ? (
        <p className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-2xl px-4 py-3">{error}</p>
      ) : (
        <>
          {openOrders.length === 0 ? (
            <div className="rounded-[24px] border border-dashed border-slate-200 bg-white px-6 py-10 text-center">
              <p className="font-bold text-slate-800">Brak rolek do zrobienia</p>
              <p className="mt-2 text-sm text-slate-500">Nowe zlecenie pojawi się tutaj i na Discordzie.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {openOrders.map((o) => (
                <ReelOrderRow key={o.id} order={o} onChanged={reload} />
              ))}
            </ul>
          )}

          {closedOrders.length > 0 && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setShowClosed((v) => !v)}
                className="text-sm font-bold text-slate-500 hover:text-slate-800"
              >
                {showClosed ? 'Ukryj' : 'Pokaż'} wysłane i anulowane ({closedOrders.length})
              </button>
              {showClosed && (
                <ul className="space-y-3">
                  {closedOrders.map((o) => (
                    <ReelOrderRow key={o.id} order={o} onChanged={reload} />
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
