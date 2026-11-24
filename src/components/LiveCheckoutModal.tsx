import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  Receipt,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  ActiveActor,
  Locale,
  MarketplaceOrder,
  PaymentIntentItem,
  PaymentProviderMeta,
  UserWallet,
  WalletTransactionItem,
} from '../types/somaj.ts';

interface LiveCheckoutModalProps {
  open: boolean;
  intent: PaymentIntentItem | null;
  providerInfo?: PaymentProviderMeta | null;
  locale: Locale;
  activeActor: ActiveActor | null;
  onClose: () => void;
  onVerified: (payload: {
    intent: PaymentIntentItem;
    wallet: UserWallet | null;
    transaction: WalletTransactionItem | null;
    order: MarketplaceOrder | null;
  }) => Promise<void> | void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function LiveCheckoutModal({
  open,
  intent,
  providerInfo,
  locale,
  activeActor,
  onClose,
  onVerified,
  onToast,
}: LiveCheckoutModalProps) {
  const [trxId, setTrxId] = useState('');
  const [senderAccount, setSenderAccount] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [verifiedData, setVerifiedData] = useState<{
    intent: PaymentIntentItem;
    wallet: UserWallet | null;
    transaction: WalletTransactionItem | null;
    order: MarketplaceOrder | null;
  } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(900);

  useEffect(() => {
    if (open && intent) {
      setTrxId('');
      setSenderAccount(intent.senderAccount || '');
      setVerifiedData(null);
      const diff = Math.max(
        0,
        Math.floor((new Date(intent.expiresAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(diff);
    }
  }, [open, intent]);

  useEffect(() => {
    if (!open || !intent || verifiedData) return;
    const timer = setInterval(() => {
      const diff = Math.max(
        0,
        Math.floor((new Date(intent.expiresAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(diff);
    }, 1000);
    return () => clearInterval(timer);
  }, [open, intent, verifiedData]);

  if (!open || !intent) return null;

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  const copyText = async (val: string, label: string) => {
    try {
      await navigator.clipboard.writeText(val);
      onToast(locale === 'bn' ? `${label} কপি হয়েছে।` : `${label} copied.`);
    } catch {
      onToast(val);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTrx = trxId.trim();
    if (cleanTrx.length < 6) {
      onToast(
        locale === 'bn'
          ? 'সঠিক ট্রানজেকশন আইডি (TrxID - কমপক্ষে ৬ অক্ষর) লিখুন।'
          : 'Enter a valid Transaction ID (TrxID, at least 6 characters).',
        'error',
      );
      return;
    }

    setVerifying(true);
    try {
      const res = await apiRequest<{
        intent: PaymentIntentItem;
        wallet: UserWallet | null;
        transaction: WalletTransactionItem | null;
        order: MarketplaceOrder | null;
      }>(`/payments/intents/${encodeURIComponent(intent.intentRef)}/verify`, {
        method: 'POST',
        body: {
          gatewayTrxId: cleanTrx,
          senderAccount: senderAccount.trim() || undefined,
        },
        actor: activeActor,
        locale,
      });
      setVerifiedData(res);
      await onVerified(res);
      onToast(
        locale === 'bn'
          ? `পেমেন্ট যাচাই সম্পন্ন (TrxID: ${res.intent.gatewayTrxId})!`
          : `Payment verified (TrxID: ${res.intent.gatewayTrxId})!`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Payment verification failed', 'error');
    } finally {
      setVerifying(false);
    }
  };

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await apiRequest(`/payments/intents/${encodeURIComponent(intent.intentRef)}/cancel`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      onClose();
    } catch {
      onClose();
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={locale === 'bn' ? 'লাইভ পেমেন্ট গেটওয়ে চেকআউট' : 'Live Payment Gateway Checkout'}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between bg-[#F8FAFC] dark:bg-[#0B192C]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#2563EB]/10 text-[#2563EB] flex items-center justify-center shrink-0">
              {verifiedData ? <Receipt className="w-4.5 h-4.5" /> : <CreditCard className="w-4.5 h-4.5" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-[#102A43] dark:text-white truncate">
                {verifiedData
                  ? locale === 'bn'
                    ? 'পেমেন্ট রিসিপ্ট (সফল)'
                    : 'Verified Payment Receipt'
                  : locale === 'bn'
                  ? 'SOMAJ লাইভ পেমেন্ট গেটওয়ে'
                  : 'SOMAJ Live Payment Checkout'}
              </h3>
              <p className="text-[11px] font-mono-tabular text-[#526077] dark:text-[#9FB3C8] truncate">
                Ref: {intent.intentRef} · {providerInfo ? (locale === 'bn' ? providerInfo.labelBn : providerInfo.labelEn) : intent.provider}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout"
            className="p-2 rounded-lg text-[#526077] hover:bg-slate-200/60 dark:hover:bg-[#163452]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {verifiedData ? (
          <div className="p-5 sm:p-6 space-y-4">
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                  {locale === 'bn' ? 'পেমেন্ট সফলভাবে যাচাই ও সম্পন্ন হয়েছে!' : 'Payment Verified & Completed!'}
                </div>
                <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">
                  {locale === 'bn'
                    ? 'আপনার লেনদেন স্থায়ীভাবে সংরক্ষিত হয়েছে।'
                    : 'Your transaction has been permanently settled.'}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-[#243B53] divide-y divide-slate-100 dark:divide-[#243B53] text-xs">
              <div className="px-4 py-2.5 flex justify-between">
                <span className="text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'গেটওয়ে রেফারেন্স' : 'Gateway Ref'}
                </span>
                <span className="font-bold font-mono-tabular text-[#102A43] dark:text-white">
                  {verifiedData.intent.intentRef}
                </span>
              </div>
              <div className="px-4 py-2.5 flex justify-between">
                <span className="text-[#526077] dark:text-[#9FB3C8]">TrxID</span>
                <span className="font-bold font-mono-tabular text-[#2563EB] dark:text-blue-400">
                  {verifiedData.intent.gatewayTrxId}
                </span>
              </div>
              <div className="px-4 py-2.5 flex justify-between">
                <span className="text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'পরিমাণ' : 'Paid Amount'}
                </span>
                <span className="font-bold font-mono-tabular text-[#102A43] dark:text-white">
                  ৳{verifiedData.intent.totalPayableBdt.toLocaleString()}
                </span>
              </div>
              {verifiedData.wallet && (
                <div className="px-4 py-2.5 flex justify-between">
                  <span className="text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn' ? 'নতুন ওয়ালেট ব্যালেন্স' : 'Updated Wallet Balance'}
                  </span>
                  <span className="font-bold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                    ৳{verifiedData.wallet.balanceBdt.toLocaleString()}
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700"
              >
                {locale === 'bn' ? 'সম্পন্ন' : 'Done'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleVerify(e)} className="p-5 sm:p-6 space-y-4">
            {/* Amount + Countdown */}
            <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'মোট পরিশোধযোগ্য' : 'Total Payable'}
                </div>
                <div className="text-2xl font-extrabold text-[#102A43] dark:text-white font-mono-tabular">
                  ৳{intent.totalPayableBdt.toLocaleString()}
                </div>
              </div>
              <div className="text-right">
                <div className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 font-mono-tabular">
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {mins}:{secs}
                  </span>
                </div>
                <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                  {intent.gatewayMode === 'SSLCOMMERZ_LIVE'
                    ? 'SSLCommerz Live'
                    : intent.gatewayMode === 'STRIPE_LIVE'
                    ? 'Stripe Live'
                    : 'SOMAJ MFS Gateway'}
                </div>
              </div>
            </div>

            {intent.metadata?.paymentMode === 'COD_DELIVERY_CHARGE' && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-1 leading-relaxed">
                <div className="font-bold">
                  {locale === 'bn'
                    ? 'ক্যাশ অন ডেলিভারি (COD) — অগ্রিম ডেলিভারি চার্জ'
                    : 'Cash on Delivery (COD) — Advance Delivery Charge'}
                </div>
                <p>
                  {locale === 'bn'
                    ? `এখন ডেলিভারি চার্জ ৳${intent.amountBdt.toLocaleString()} পরিশোধ করলে আপনার COD অর্ডার কনফার্ম হবে। পণ্য হাতে পেয়ে বাকি ৳${Number(intent.metadata?.productSubtotalBdt || 0).toLocaleString()} ক্যাশে পরিশোধ করবেন।`
                    : `Pay the delivery charge of ৳${intent.amountBdt.toLocaleString()} now to confirm your COD order. Remaining ৳${Number(intent.metadata?.productSubtotalBdt || 0).toLocaleString()} will be collected in cash on delivery.`}
                </p>
              </div>
            )}

            {/* External Live Gateway URL (SSLCommerz / Stripe if configured) */}
            {intent.gatewayCheckoutUrl && (
              <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-2">
                <p className="text-xs text-[#102A43] dark:text-blue-200">
                  {locale === 'bn'
                    ? 'লাইভ গেটওয়ে পেজে গিয়ে পেমেন্ট সম্পন্ন করুন, অথবা নিচে ট্রানজেকশন আইডি দিয়ে যাচাই করুন।'
                    : 'Complete payment on the live gateway checkout page, then verify below.'}
                </p>
                <a
                  href={intent.gatewayCheckoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700"
                >
                  <span>{locale === 'bn' ? 'গেটওয়ে চেকআউট ওপেন করুন' : 'Open Live Gateway Page'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            {/* Merchant Account & Instructions */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-[#243B53] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-[#526077] dark:text-[#9FB3C8]">
                    {providerInfo
                      ? locale === 'bn'
                        ? providerInfo.accountTypeBn
                        : providerInfo.accountTypeEn
                      : intent.provider}
                  </div>
                  <div className="text-base font-bold font-mono-tabular text-[#102A43] dark:text-white">
                    {intent.merchantAccount}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      intent.merchantAccount,
                      locale === 'bn' ? 'পেমেন্ট নাম্বার' : 'Payment number',
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{locale === 'bn' ? 'কপি' : 'Copy'}</span>
                </button>
              </div>
              {providerInfo && (
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8] leading-relaxed">
                  {locale === 'bn' ? providerInfo.instructionsBn : providerInfo.instructionsEn}
                </p>
              )}
            </div>

            {/* TrxID & Sender Account Form */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'প্রেরক নম্বর / অ্যাকাউন্ট' : 'Your Account / Mobile'}
                </span>
                <input
                  type="text"
                  required
                  value={senderAccount}
                  onChange={(e) => setSenderAccount(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'ট্রানজেকশন আইডি (TrxID) *' : 'Transaction ID (TrxID) *'}
                </span>
                <input
                  type="text"
                  required
                  minLength={6}
                  value={trxId}
                  onChange={(e) => setTrxId(e.target.value.toUpperCase())}
                  placeholder={locale === 'bn' ? 'যেমন: BKA9X24M81' : 'e.g. BKA9X24M81'}
                  className="w-full px-3.5 py-2.5 text-sm font-mono-tabular uppercase rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </label>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-[#526077] dark:text-[#9FB3C8]">
              <ShieldCheck className="w-4 h-4 text-[#12B8A6] shrink-0" />
              <span>
                {locale === 'bn'
                  ? 'প্রতিটি TrxID সার্ভারে ইউনিকভাবে যাচাই হয় এবং ডুপ্লিকেট ব্যবহার প্রতিরোধ করা হয়।'
                  : 'Every TrxID is verified server-side with strict uniqueness & anti-replay protection.'}
              </span>
            </div>

            <div className="pt-1 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleCancel()}
                className="px-4 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8] hover:text-rose-600"
              >
                {locale === 'bn' ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={verifying || secondsLeft === 0}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {verifying ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>
                  {locale === 'bn' ? 'পেমেন্ট যাচাই ও সম্পন্ন করুন' : 'Verify & Complete Payment'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
