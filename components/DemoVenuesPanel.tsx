import React, { useCallback, useEffect, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Copy, ExternalLink, Loader2, Store } from 'lucide-react';
import { supabase } from '../services/supabaseService';
import { buildPublicMenuUrl } from '../utils/publicMenuShare';

export interface DemoVenueSummary {
  id: string;
  name: string;
  email: string | null;
  claimed: boolean;
  menuPath: string;
}

interface Props {
  onOpen: (venue: DemoVenueSummary) => void;
}

async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!supabase) return headers;
  const { data } = await supabase.auth.getSession();
  if (data.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`;
  return headers;
}

export const DemoVenuesPanel: React.FC<Props> = ({ onOpen }) => {
  const [venues, setVenues] = useState<DemoVenueSummary[]>([]);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/demo-venues', { headers: await authHeaders() });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Nie udało się pobrać menu demo.');
      setVenues(Array.isArray(data.venues) ? data.venues : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać menu demo.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const createVenue = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const response = await fetch('/api/demo-venues', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ venueName: name.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Nie udało się utworzyć demo.');
      setName('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się utworzyć demo.');
    } finally {
      setCreating(false);
    }
  };

  const resetClaim = async (venue: DemoVenueSummary) => {
    if (!window.confirm(`Cofnąć przejęcie „${venue.name}”? Link publiczny zostaje ten sam.`)) return;
    setError(null);
    try {
      const response = await fetch('/api/demo-venues?op=reset', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ userId: venue.id }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Nie udało się cofnąć przejęcia.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się cofnąć przejęcia.');
    }
  };

  const copyLink = async (venue: DemoVenueSummary) => {
    const url = buildPublicMenuUrl(venue.id, { usePathRouting: true });
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(venue.id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setError('Nie udało się skopiować linku.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h2 className="text-3xl font-black text-slate-900 tracking-tight italic flex items-center gap-3">
          <Store className="text-chef-gold" size={32} />
          Menu demo
        </h2>
        <p className="mt-2 text-sm text-slate-500 max-w-2xl">
          Złóż kartę lokalu zanim klient założy konto. Link i kod QR działają na telefonie bez logowania.
          Właściciel przejmuje menu swoim e-mailem i przechodzi do istniejącego cennika Stripe.
        </p>
      </div>

      <form onSubmit={createVenue} className="bg-white border border-slate-100 rounded-[28px] p-6 shadow-sm flex flex-col sm:flex-row gap-3">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Nazwa lokalu, np. Hotel Marina"
          className="flex-1 rounded-2xl border border-slate-200 px-4 py-3 font-semibold text-slate-800"
        />
        <button
          type="submit"
          disabled={creating || !name.trim()}
          className="rounded-2xl bg-slate-900 px-5 py-3 text-sm font-black text-white disabled:opacity-50 inline-flex items-center justify-center gap-2"
        >
          {creating && <Loader2 className="animate-spin" size={16} />}
          Utwórz demo
        </button>
      </form>

      {error && <p className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-600">{error}</p>}
      {loading && (
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-500">
          <Loader2 className="animate-spin" size={16} />
          Wczytywanie…
        </p>
      )}

      <div className="space-y-4">
        {venues.map((venue) => {
          const url = buildPublicMenuUrl(venue.id, { usePathRouting: true });
          return (
            <article key={venue.id} className="bg-white border border-slate-100 rounded-[28px] p-6 shadow-sm">
              <div className="flex flex-col lg:flex-row gap-6">
                <div className="bg-white p-3 rounded-2xl border border-slate-100 self-start">
                  <QRCodeCanvas value={url} size={148} level="H" includeMargin />
                </div>
                <div className="min-w-0 flex-1 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xl font-black text-slate-900">{venue.name}</h3>
                    <span className={`text-[11px] font-black uppercase tracking-wide px-2 py-1 rounded-full ${venue.claimed ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                      {venue.claimed ? 'Przejęte' : 'Czeka na właściciela'}
                    </span>
                  </div>
                  {venue.email && <p className="text-sm text-slate-500">{venue.email}</p>}
                  <p className="text-sm font-medium text-slate-600 break-all">{url}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onOpen(venue)}
                      className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white"
                    >
                      Zbuduj menu
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyLink(venue)}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700"
                    >
                      <Copy size={14} />
                      {copiedId === venue.id ? 'Skopiowano' : 'Kopiuj link'}
                    </button>
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700"
                    >
                      <ExternalLink size={14} />
                      Otwórz
                    </a>
                    {venue.claimed && (
                      <button
                        type="button"
                        onClick={() => void resetClaim(venue)}
                        className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-500"
                      >
                        Cofnij przejęcie
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
        {!loading && venues.length === 0 && (
          <p className="text-sm text-slate-500">Nie ma jeszcze menu demo. Utwórz lokal, zaimportuj kartę i wyślij link.</p>
        )}
      </div>
    </div>
  );
};
