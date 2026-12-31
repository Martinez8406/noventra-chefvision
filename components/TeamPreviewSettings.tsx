import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QRCodeCanvas } from 'qrcode.react';
import { Copy, Download, Link2, RefreshCw, Users } from 'lucide-react';
import { teamTrainingDb, type TeamPreviewAccess } from '../services/teamTrainingService';
import { buildTeamPreviewUrl } from '../utils/teamPreviewRoute';
import { getShareCopiedLabel, getShareFailedLabel, sharePublicLink } from '../utils/publicMenuShare';
import type { AppLanguage } from '../i18n';

interface Props {
  userId: string | null;
}

export const TeamPreviewSettings: React.FC<Props> = ({ userId }) => {
  const { t, i18n } = useTranslation('settings');
  const qrRef = useRef<HTMLDivElement>(null);
  const [access, setAccess] = useState<TeamPreviewAccess | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const shareLocale: AppLanguage = i18n.language.startsWith('en') ? 'en' : 'pl';

  const previewUrl = access?.token ? buildTeamPreviewUrl(access.token) : '';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    if (!userId) {
      setAccess(null);
      setLoading(false);
      return;
    }
    void teamTrainingDb.getAccess(userId).then((row) => {
      if (cancelled) return;
      setAccess(row);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const handleToggle = async () => {
    if (!userId || busy) return;
    setBusy(true);
    setError(null);
    const next = await teamTrainingDb.setEnabled(userId, !(access?.enabled === true));
    setBusy(false);
    if (!next) {
      setError(t('team.missingMigration'));
      return;
    }
    setAccess(next);
  };

  const handleCopy = async () => {
    if (!previewUrl) return;
    const outcome = await sharePublicLink({
      url: previewUrl,
      title: t('team.shareTitle'),
      text: t('team.shareText'),
    });
    if (outcome === 'copied') setCopied(getShareCopiedLabel(shareLocale));
    else if (outcome === 'failed') setCopied(getShareFailedLabel(shareLocale));
    else setCopied(null);
    if (outcome === 'copied' || outcome === 'failed') {
      window.setTimeout(() => setCopied(null), 2600);
    }
  };

  const handleRegenerate = async () => {
    if (!userId || busy) return;
    const ok = window.confirm(t('team.regenerateConfirm'));
    if (!ok) return;
    setBusy(true);
    setError(null);
    const next = await teamTrainingDb.regenerate(userId);
    setBusy(false);
    if (!next) {
      setError(t('team.missingMigration'));
      return;
    }
    setAccess(next);
  };

  const handleDownloadQr = () => {
    const canvas = qrRef.current?.querySelector('canvas');
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = 'chefvision-zespol-qr.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (!userId) {
    return <p className="text-sm text-slate-500">{t('team.loginRequired')}</p>;
  }

  return (
    <div className="bg-white p-6 sm:p-8 rounded-[32px] shadow-sm border border-slate-100 space-y-6">
      <div className="flex items-start gap-3">
        <div className="w-11 h-11 rounded-2xl bg-slate-900 text-white flex items-center justify-center shrink-0">
          <Users size={20} />
        </div>
        <div>
          <h3 className="text-lg font-black text-slate-900">{t('team.cardTitle')}</h3>
          <p className="mt-1 text-sm text-slate-500 leading-relaxed">{t('team.cardIntro')}</p>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">{t('team.loading')}</p>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{t('team.statusLabel')}</p>
              <p className="text-sm font-bold text-slate-800">
                {access?.enabled ? t('team.statusOn') : t('team.statusOff')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleToggle()}
              disabled={busy}
              className={`px-5 py-3 rounded-2xl text-xs font-black uppercase tracking-widest disabled:opacity-50 ${
                access?.enabled
                  ? 'bg-white border border-slate-200 text-slate-800 hover:bg-slate-100'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              {access?.enabled ? t('team.turnOff') : t('team.turnOn')}
            </button>
          </div>

          {access?.enabled && previewUrl ? (
            <div className="flex flex-col md:flex-row gap-6 items-start">
              <div ref={qrRef} className="bg-white p-3 rounded-2xl border border-slate-100 shadow-sm">
                <QRCodeCanvas value={previewUrl} size={180} level="H" includeMargin />
              </div>
              <div className="flex-1 min-w-0 space-y-3 w-full">
                <p className="text-sm text-slate-600 leading-relaxed">{t('team.linkHint')}</p>
                <div className="bg-slate-50 border border-slate-100 rounded-2xl px-4 py-3 text-xs font-mono break-all text-slate-700">
                  {previewUrl}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-slate-900 text-white text-xs font-black uppercase tracking-widest hover:bg-slate-800"
                  >
                    <Copy size={14} />
                    {copied || t('team.copy')}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadQr}
                    className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-white border border-slate-200 text-slate-800 text-xs font-black uppercase tracking-widest hover:bg-slate-50"
                  >
                    <Download size={14} />
                    {t('team.downloadQr')}
                  </button>
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-white border border-slate-200 text-slate-800 text-xs font-black uppercase tracking-widest hover:bg-slate-50"
                  >
                    <Link2 size={14} />
                    {t('team.open')}
                  </a>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">{t('team.offHint')}</p>
          )}

          {access?.token ? (
            <button
              type="button"
              onClick={() => void handleRegenerate()}
              disabled={busy}
              className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-rose-600 hover:text-rose-700 disabled:opacity-50"
            >
              <RefreshCw size={14} />
              {t('team.regenerate')}
            </button>
          ) : null}

          {error ? <p className="text-sm font-semibold text-rose-600">{error}</p> : null}
        </>
      )}
    </div>
  );
};
