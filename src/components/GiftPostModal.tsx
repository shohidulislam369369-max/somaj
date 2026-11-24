import React, { useEffect, useMemo, useState } from 'react';
import { Gift, Loader2, Sparkles, Wallet, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActiveActor,
  GiftType,
  Locale,
  PostGiftItem,
  PostItem,
  ReactionType,
  UserWallet,
} from '../types/somaj.ts';
import { FACEBOOK_REACTIONS } from './PostReactions.tsx';

const GIFT_CATALOG: Array<{
  type: GiftType;
  emoji: string;
  labelEn: string;
  labelBn: string;
  priceBdt: number;
}> = [
  { type: 'STAR', emoji: '⭐', labelEn: 'Star', labelBn: 'স্টার', priceBdt: 10 },
  { type: 'ROSE', emoji: '🌹', labelEn: 'Rose', labelBn: 'গোলাপ', priceBdt: 20 },
  { type: 'TROPHY', emoji: '🏆', labelEn: 'Trophy', labelBn: 'ট্রফি', priceBdt: 30 },
  { type: 'DIAMOND', emoji: '💎', labelEn: 'Diamond', labelBn: 'ডায়মন্ড', priceBdt: 50 },
  { type: 'CROWN', emoji: '👑', labelEn: 'Crown', labelBn: 'ক্রাউন', priceBdt: 100 },
];

const GIFT_EMOJI_MAP: Record<GiftType, string> = {
  STAR: '⭐',
  ROSE: '🌹',
  TROPHY: '🏆',
  DIAMOND: '💎',
  CROWN: '👑',
};

function roundBdt(n: number): number {
  return Math.round(n * 100) / 100;
}

interface GiftPostModalProps {
  post: PostItem | null;
  walletBalance: number;
  currentReaction?: ReactionType;
  locale: Locale;
  activeActor: ActiveActor | null;
  isSignedIn: boolean;
  onClose: () => void;
  onRequireSignIn: () => void;
  onOpenWallet: () => void;
  onGifted: (result: {
    post: PostItem;
    wallet: UserWallet;
    myReaction: ReactionType | null;
  }) => Promise<void> | void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function GiftPostModal({
  post,
  walletBalance,
  currentReaction,
  locale,
  activeActor,
  isSignedIn,
  onClose,
  onRequireSignIn,
  onOpenWallet,
  onGifted,
  onToast,
}: GiftPostModalProps) {
  const [giftType, setGiftType] = useState<GiftType>('STAR');
  const [selectedReaction, setSelectedReaction] = useState<ReactionType | ''>('love');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (post) {
      setGiftType('STAR');
      setSelectedReaction(currentReaction ?? 'love');
      setMessage('');
    }
  }, [post?.id, currentReaction]);

  const selectedGift = useMemo(
    () => GIFT_CATALOG.find((g) => g.type === giftType) ?? GIFT_CATALOG[0],
    [giftType],
  );
  const parsedAmount = selectedGift.priceBdt;

  const recipientReceives = useMemo(() => roundBdt(parsedAmount * 0.99), [parsedAmount]);
  const serviceCharge = useMemo(() => roundBdt(parsedAmount * 0.01), [parsedAmount]);
  const insufficientBalance = parsedAmount > walletBalance;
  const invalidMinAmount = parsedAmount < 10;

  if (!post) return null;

  const recipientName = post.identityProtected
    ? locale === 'bn'
      ? 'সুরক্ষিত লেখক'
      : 'Protected Author'
    : post.actorDisplayName;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onClose();
      onRequireSignIn();
      return;
    }
    if (invalidMinAmount) {
      onToast(
        locale === 'bn' ? 'সর্বনিম্ন গিফট পরিমাণ ৳১০।' : 'Minimum gift amount is ৳10.',
        'error',
      );
      return;
    }
    if (insufficientBalance) {
      onToast(
        locale === 'bn'
          ? 'আপনার ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই। আগে টাকা যোগ করুন।'
          : 'Insufficient wallet balance. Please add funds first.',
        'error',
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{
        post: PostItem;
        wallet: UserWallet;
        myReaction: ReactionType | null;
      }>(`/posts/${post.id}/gift`, {
        method: 'POST',
        body: {
          amountBdt: parsedAmount,
          giftType,
          reactionType: selectedReaction || undefined,
          message: message.trim() || undefined,
        },
        actor: activeActor,
        locale,
      });

      await onGifted(res);
      onToast(
        locale === 'bn'
          ? `${GIFT_EMOJI_MAP[giftType]} ৳${parsedAmount} গিফট পাঠানো হয়েছে! প্রাপক পেয়েছেন ৳${recipientReceives} (৯৯%)।`
          : `${GIFT_EMOJI_MAP[giftType]} Sent ৳${parsedAmount} gift! Recipient received ৳${recipientReceives} (99%).`,
      );
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to send gift', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={locale === 'bn' ? 'পোস্টে গিফট পাঠান' : 'Send Gift on Post'}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-400 flex items-center justify-center shrink-0">
              <Gift className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#102A43] dark:text-white truncate">
                {locale === 'bn' ? 'রিয়্যাক্ট ও গিফট পাঠান' : 'React & Send Gift'}
              </h2>
              <p className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                {locale === 'bn' ? `প্রাপক: ${recipientName}` : `To: ${recipientName}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close gift modal"
            className="w-9 h-9 rounded-full bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 overflow-y-auto space-y-4">
          {/* Live Wallet Balance Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53]">
            <div className="flex items-center gap-2 text-xs">
              <Wallet className="w-4 h-4 text-[#12B8A6]" />
              <span className="text-[#526077] dark:text-[#9FB3C8]">
                {locale === 'bn' ? 'আপনার ওয়ালেট ব্যালেন্স:' : 'Your Wallet Balance:'}
              </span>
              <span className="font-bold text-sm text-[#102A43] dark:text-white tabular-nums">
                ৳{walletBalance.toLocaleString()}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWallet();
              }}
              className="text-xs font-semibold text-[#2563EB] dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              {locale === 'bn' ? '+ টাকা যোগ করুন' : '+ Add Money'}
            </button>
          </div>

          {/* Optional Simultaneous Emoji Reaction */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#102A43] dark:text-white">
                {locale === 'bn' ? 'সাথে অনুভূতি (ইমোজি) দিন' : 'Pair with an emoji reaction'}
              </span>
              {selectedReaction && (
                <button
                  type="button"
                  onClick={() => setSelectedReaction('')}
                  className="text-[11px] text-[#526077] dark:text-[#9FB3C8] hover:underline"
                >
                  {locale === 'bn' ? 'শুধু গিফট দিন' : 'Gift only'}
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {FACEBOOK_REACTIONS.map((rx) => {
                const active = selectedReaction === rx.type;
                return (
                  <button
                    key={rx.type}
                    type="button"
                    onClick={() => setSelectedReaction(active ? '' : rx.type)}
                    className={`min-h-[40px] px-2.5 py-1.5 rounded-xl border text-xs inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-300 font-semibold'
                        : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] hover:border-slate-300'
                    }`}
                  >
                    <span className="text-base leading-none">{rx.emoji}</span>
                    <span>{locale === 'bn' ? rx.labelBn : rx.labelEn}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Gift Tier Selector */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#102A43] dark:text-white">
              {locale === 'bn' ? 'গিফট নির্বাচন করুন' : 'Choose Gift'}
            </label>
            <div className="grid grid-cols-5 gap-2">
              {GIFT_CATALOG.map((g) => {
                const active = giftType === g.type;
                return (
                  <button
                    key={g.type}
                    type="button"
                    onClick={() => setGiftType(g.type)}
                    className={`p-2.5 rounded-xl border text-center transition-colors ${
                      active
                        ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#102A43] dark:text-white ring-1 ring-[#2563EB]'
                        : 'border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] hover:border-slate-300'
                    }`}
                  >
                    <div className="text-2xl leading-none mb-1.5">{g.emoji}</div>
                    <div className="text-[11px] font-semibold truncate">
                      {locale === 'bn' ? g.labelBn : g.labelEn}
                    </div>
                    <div className="text-xs font-bold tabular-nums mt-0.5 text-[#102A43] dark:text-white">
                      ৳{g.priceBdt}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Transparent 99% Recipient + 1% Service Charge Breakdown */}
          <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] space-y-1.5 text-xs tabular-nums">
            <div className="flex items-center justify-between text-[#526077] dark:text-[#9FB3C8]">
              <span>
                {locale === 'bn'
                  ? `নির্বাচিত গিফট (${selectedGift.emoji} ${selectedGift.labelBn})`
                  : `Selected Gift (${selectedGift.emoji} ${selectedGift.labelEn})`}
              </span>
              <span className="font-semibold text-[#102A43] dark:text-white">
                ৳{parsedAmount.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400">
              <span>
                {locale === 'bn'
                  ? 'পোস্টদাতার ওয়ালেটে জমা হবে (৯৯%)'
                  : 'Credited to author wallet (99%)'}
              </span>
              <span className="font-bold">+৳{recipientReceives.toLocaleString()}</span>
            </div>
            <div className="flex items-center justify-between text-[#526077] dark:text-[#9FB3C8]">
              <span>{locale === 'bn' ? 'সার্ভিস চার্জ (১%)' : 'Service Charge (1%)'}</span>
              <span>৳{serviceCharge.toLocaleString()}</span>
            </div>
          </div>

          {insufficientBalance && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-300">
              <span>
                {locale === 'bn'
                  ? 'ব্যালেন্স কম রয়েছে। বিকাশ, রকেট, নগদ, উপায়, কার্ড বা ব্যাংক থেকে টাকা যোগ করুন।'
                  : 'Insufficient balance. Add money via bKash, Rocket, Nagad, Upay, Card, or Bank.'}
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenWallet();
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[#2563EB] text-white font-semibold whitespace-nowrap shrink-0"
              >
                {locale === 'bn' ? 'টাকা যোগ' : 'Top Up'}
              </button>
            </div>
          )}

          <div>
            <input
              type="text"
              maxLength={200}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={
                locale === 'bn'
                  ? 'প্রশংসা বা বার্তা লিখুন (ঐচ্ছিক)...'
                  : 'Add an appreciation note (optional)...'
              }
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#172B4D] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8]"
            >
              {locale === 'bn' ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting || insufficientBalance || invalidMinAmount}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>
                {locale === 'bn'
                  ? `৳${parsedAmount} গিফট পাঠান`
                  : `Send ৳${parsedAmount} Gift`}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface PostGiftsListModalProps {
  postId: number | null;
  locale: Locale;
  onClose: () => void;
}

export function PostGiftsListModal({ postId, locale, onClose }: PostGiftsListModalProps) {
  const [gifts, setGifts] = useState<PostGiftItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!postId) return;
    setLoading(true);
    void apiRequest<PostGiftItem[]>(`/posts/${postId}/gifts`, { locale })
      .then((rows) => setGifts(rows))
      .catch(() => setGifts([]))
      .finally(() => setLoading(false));
  }, [postId, locale]);

  if (!postId) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={locale === 'bn' ? 'পোস্টের গিফটসমূহ' : 'Post Gifts'}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[80vh] flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm text-[#102A43] dark:text-white">
            <Gift className="w-4 h-4 text-[#2563EB]" />
            <span>{locale === 'bn' ? 'গিফটদাতাদের তালিকা' : 'Supporters & Gifts'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close gifts list"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto divide-y divide-slate-100 dark:divide-[#243B53]">
          {loading ? (
            <div className="py-8 flex items-center justify-center text-xs text-[#526077] dark:text-[#9FB3C8] gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{locale === 'bn' ? 'লোড হচ্ছে...' : 'Loading gifts...'}</span>
            </div>
          ) : gifts.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn' ? 'এখনো কোনো গিফট পাঠানো হয়নি।' : 'No gifts sent on this post yet.'}
            </p>
          ) : (
            gifts.map((g) => (
              <div key={g.id} className="py-3 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-full overflow-hidden bg-[#102A43] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {g.senderAvatarUrl ? (
                      <img
                        src={g.senderAvatarUrl}
                        alt={g.senderDisplayName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      g.senderDisplayName.charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#102A43] dark:text-white truncate">
                      {g.senderDisplayName}{' '}
                      {g.senderHandle && (
                        <span className="font-normal text-[#526077] dark:text-[#9FB3C8]">
                          @{g.senderHandle}
                        </span>
                      )}
                    </div>
                    {g.message && (
                      <p className="text-xs text-[#172B4D] dark:text-slate-200 mt-0.5">{g.message}</p>
                    )}
                    <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] mt-0.5 tabular-nums">
                      {formatRelativePostTime(g.createdAt, locale)} ·{' '}
                      {locale === 'bn'
                        ? `প্রাপক পেয়েছেন ৳${g.recipientAmountBdt} (৯৯%)`
                        : `Creator received ৳${g.recipientAmountBdt} (99%)`}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-sm font-bold text-[#2563EB] dark:text-blue-400">
                    {GIFT_EMOJI_MAP[g.giftType] ?? '🎁'} ৳{g.amountBdt}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
