import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '../services/supabaseService';
import { claimLoginRedirectUrl, POST_AUTH_CENNIK, POST_AUTH_TARGET_KEY } from '../utils/postAuthRedirect';

interface Props {
  userId: string;
}

export const ClaimDemoBanner: React.FC<Props> = ({ userId }) => {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/demo-venues?op=claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, email: email.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof data.error === 'string' ? data.error : 'Nie udało się aktywować menu.');
      }
      try {
        localStorage.setItem(POST_AUTH_TARGET_KEY, POST_AUTH_CENNIK);
      } catch {
        /* przeglądarka może blokować pamięć — link w mailu i tak niesie ?next=cennik */
      }
      if (supabase) {
        const { error: otpError } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: {
            emailRedirectTo: claimLoginRedirectUrl(window.location.origin),
            shouldCreateUser: false,
          },
        });
        if (otpError) throw otpError;
      }
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się aktywować menu.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-[140] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto max-w-lg rounded-3xl bg-slate-950 text-white shadow-2xl p-4 sm:p-5">
        {sent ? (
          <div className="space-y-1">
            <p className="font-black">Sprawdź skrzynkę</p>
            <p className="text-sm text-slate-300">
              Wysłaliśmy link na {email}. Po kliknięciu przejdziesz do cennika i płatności Stripe.
              Kupon Black Friday doliczy się sam przy zakupie, jeśli promocja trwa.
            </p>
          </div>
        ) : open ? (
          <form onSubmit={submit} className="space-y-3">
            <p className="font-black">Aktywuj to menu swoim e-mailem</p>
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="biuro@twojhotel.pl"
              className="w-full rounded-2xl bg-white px-4 py-3 font-semibold text-slate-900"
              autoComplete="email"
            />
            {error && <p className="text-sm font-semibold text-red-300">{error}</p>}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-amber-400 px-4 py-3 font-black text-slate-950 disabled:opacity-60"
              >
                {busy && <Loader2 className="animate-spin" size={16} />}
                Wyślij link i przejdź do płatności
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-2xl px-3 py-3 text-sm font-bold text-slate-300"
              >
                Zamknij
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-black">To menu jest przygotowane dla Twojego lokalu</p>
              <p className="text-sm text-slate-300">Aktywuj je swoim e-mailem i przejdź do płatności.</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="shrink-0 rounded-2xl bg-amber-400 px-4 py-3 font-black text-slate-950"
            >
              Aktywuj menu
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
