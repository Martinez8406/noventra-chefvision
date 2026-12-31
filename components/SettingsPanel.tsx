import React from 'react';
import { useTranslation } from 'react-i18next';
import { Lock } from 'lucide-react';
import { QRGenerator } from './QRGenerator';
import { UploadLogo } from './UploadLogo';
import { GoogleReviewsSettings } from './GoogleReviewsSettings';
import { GuestFeedbackSettings } from './GuestFeedbackSettings';
import { WaiterCallSettings } from './WaiterCallSettings';
import { SubscriptionSettings } from './SubscriptionSettings';
import { PromoCodesPanel } from './PromoCodesPanel';
import { HelpGuide } from './HelpGuide';
import { TeamPreviewSettings } from './TeamPreviewSettings';

export type SettingsSection =
  | 'qr'
  | 'team'
  | 'branding'
  | 'google'
  | 'feedback'
  | 'waiter'
  | 'promo'
  | 'subscription'
  | 'help';

interface Props {
  section: SettingsSection;
  userId: string | null;
  /**
   * Konto, na które idzie logo i cover.
   * W edycji klienta to id lokalu demo — nie id zalogowanego staffa.
   * Pominięte = to samo co userId (własne konto).
   */
  brandingUserId?: string | null;
  /** Tryb „Edytujesz menu klienta” — branding nie może dotknąć konta zalogowanego. */
  brandingForClient?: boolean;
  restaurantName?: string;
  /** Kelner / rachunek — tylko Premium. */
  waiterCallAllowed?: boolean;
  /** Klub gości Premium — tylko Premium. Kody Verify zostają. */
  guestClubAllowed?: boolean;
  onRequestPremium?: () => void;
}

export const SettingsPanel: React.FC<Props> = ({
  section,
  userId,
  brandingUserId,
  brandingForClient = false,
  restaurantName,
  waiterCallAllowed = false,
  guestClubAllowed = false,
  onRequestPremium,
}) => {
  const { t } = useTranslation('settings');

  const waiterUpsell = (
    <div className="bg-white border border-slate-100 rounded-[32px] p-8 shadow-sm text-center space-y-4">
      <div className="mx-auto w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-500">
        <Lock size={22} />
      </div>
      <p className="text-slate-600 text-sm max-w-md mx-auto">
        Wezwanie kelnera i prośba o rachunek są dostępne w planie{' '}
        <strong>Premium</strong>.
      </p>
      {onRequestPremium && (
        <button
          type="button"
          onClick={onRequestPremium}
          className="inline-flex px-6 py-3 rounded-2xl font-black text-sm text-[#0a1a12] bg-gradient-to-r from-emerald-400 to-green-500 shadow-[0_0_20px_rgba(52,211,153,0.3)] hover:from-emerald-300 hover:to-green-400 transition-all"
        >
          Zobacz plany
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-8">
      <div>
        <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">{t('panelLabel')}</p>
        <h2 className="text-3xl font-black text-slate-900 tracking-tight italic mt-1">
          {t(`sections.${section}.title`)}
        </h2>
        <p className="text-sm text-slate-500 mt-2">{t(`sections.${section}.description`)}</p>
      </div>

      {section === 'qr' && (
        <>
          <QRGenerator userId={userId} />
          {waiterCallAllowed ? <WaiterCallSettings userId={userId} /> : waiterUpsell}
        </>
      )}

      {section === 'team' && (
        <TeamPreviewSettings userId={brandingUserId ?? userId} />
      )}

      {section === 'branding' && (brandingUserId ?? userId) && (
        <div className="bg-white p-6 sm:p-8 rounded-[32px] shadow-sm border border-slate-100">
          {brandingForClient && (
            <p className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">
              {t('branding.clientTarget', { name: restaurantName || brandingUserId || userId })}
            </p>
          )}
          <UploadLogo
            key={brandingUserId ?? userId ?? 'own'}
            userId={(brandingUserId ?? userId) as string}
            restaurantName={restaurantName}
            blockUserId={brandingForClient ? userId : null}
          />
        </div>
      )}

      {section === 'branding' && !(brandingUserId ?? userId) && (
        <p className="text-sm text-slate-500">{t('loginRequiredBranding')}</p>
      )}

      {section === 'google' && (
        <div className="bg-white p-6 sm:p-8 rounded-[32px] shadow-sm border border-slate-100">
          <GoogleReviewsSettings userId={userId} />
        </div>
      )}

      {section === 'feedback' && <GuestFeedbackSettings userId={userId} />}

      {section === 'waiter' &&
        (waiterCallAllowed ? <WaiterCallSettings userId={userId} /> : waiterUpsell)}

      {section === 'promo' && (
        <PromoCodesPanel
          userId={userId}
          guestClubAllowed={guestClubAllowed}
          onRequestPremium={onRequestPremium}
        />
      )}

      {section === 'help' ? <HelpGuide /> : null}

      {section === 'subscription' && (
        <div className="bg-white p-6 sm:p-8 rounded-[32px] shadow-sm border border-slate-100">
          <SubscriptionSettings userId={userId} />
        </div>
      )}
    </div>
  );
};
