import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  ChevronRight,
  EyeOff,
  Flag,
  ShieldAlert,
  VolumeX,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { ActiveActor, Locale, PostItem } from '../types/somaj.ts';

interface ReportPostModalProps {
  post: PostItem | null;
  locale: Locale;
  activeActor: ActiveActor | null;
  currentUserId: number | null;
  isSignedIn: boolean;
  onClose: () => void;
  onRequireSignIn: () => void;
  onPostHidden?: (postId: number) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

interface ReportCategoryOption {
  id: string;
  labelEn: string;
  labelBn: string;
  descEn: string;
  descBn: string;
  subOptions: Array<{ id: string; en: string; bn: string }>;
}

const REPORT_CATEGORIES: ReportCategoryOption[] = [
  {
    id: 'spam',
    labelEn: 'Spam or misleading',
    labelBn: 'স্প্যাম বা বিভ্রান্তিকর',
    descEn: 'Repeated posts, fake links, or unsolicited promotion',
    descBn: 'অপ্রয়োজনীয় বার্তা, ভুয়া লিঙ্ক বা বিরক্তিকর প্রচারণা',
    subOptions: [
      { id: 'fake_engagement', en: 'Fake engagement or clickbait', bn: 'ভুয়া এনগেজমেন্ট বা ক্লিকবেইট' },
      { id: 'unwanted_links', en: 'Repeated unsolicited links', bn: 'বারবার অপ্রত্যাশিত লিঙ্ক শেয়ার' },
      { id: 'bot_spam', en: 'Automated or bot-like spam', bn: 'অটোমেটেড স্প্যাম' },
    ],
  },
  {
    id: 'harassment',
    labelEn: 'Harassment or bullying',
    labelBn: 'হয়রানি বা বুলিং',
    descEn: 'Targeted insults, threats, or intimidation',
    descBn: 'ব্যক্তিগত আক্রমণ, হুমকি বা মানসিক হয়রানি',
    subOptions: [
      { id: 'targeting_me', en: 'Targeting me directly', bn: 'সরাসরি আমাকে লক্ষ্য করে' },
      { id: 'targeting_other', en: 'Targeting someone else', bn: 'অন্য কাউকে লক্ষ্য করে' },
      { id: 'doxxing', en: 'Sharing private personal info', bn: 'ব্যক্তিগত তথ্য প্রকাশ করা' },
    ],
  },
  {
    id: 'hate_speech',
    labelEn: 'Hate speech or symbols',
    labelBn: 'বিদ্বেষমূলক বক্তব্য বা প্রতীক',
    descEn: 'Attacks based on identity, religion, gender, or origin',
    descBn: 'ধর্ম, লিঙ্গ, জাতি বা পরিচয়ের ভিত্তিতে বিদ্বেষ ছড়ানো',
    subOptions: [
      { id: 'slurs_dehumanizing', en: 'Hate slurs or dehumanizing speech', bn: 'অপমানজনক বা বিদ্বেষী ভাষা' },
      { id: 'inciting_discrimination', en: 'Inciting discrimination or hostility', bn: 'বৈষম্য বা শত্রুতা উসকে দেওয়া' },
    ],
  },
  {
    id: 'violence',
    labelEn: 'Violence or dangerous content',
    labelBn: 'সহিংসতা বা বিপজ্জনক বিষয়বস্তু',
    descEn: 'Graphic violence, threats, or dangerous organizations',
    descBn: 'সহিংস দৃশ্য, শারীরিক ক্ষতির হুমকি বা বিপজ্জনক কার্যকলাপ',
    subOptions: [
      { id: 'credible_threat', en: 'Credible threat of violence', bn: 'সহিংসতার সরাসরি হুমকি' },
      { id: 'graphic_content', en: 'Graphic injury or violence', bn: 'ভয়াবহ বা রক্তাক্ত সহিংস ছবি' },
    ],
  },
  {
    id: 'misinformation',
    labelEn: 'False information',
    labelBn: 'ভুয়া তথ্য বা গুজব',
    descEn: 'Demonstrably false claims, altered media, or public hoaxes',
    descBn: 'মিথ্যা দাবি, বিকৃত ছবি বা জনমনে বিভ্রান্তি সৃষ্টিকারী গুজব',
    subOptions: [
      { id: 'health_hoax', en: 'Dangerous health misinformation', bn: 'ক্ষতিকর স্বাস্থ্য বিষয়ক গুজব' },
      { id: 'civic_misinfo', en: 'Civic or public safety misinformation', bn: 'নাগরিক বা জননিরাপত্তা বিষয়ক মিথ্যা তথ্য' },
      { id: 'manipulated_media', en: 'Manipulated photo or video', bn: 'এডিট করা ভুয়া ছবি বা ভিডিও' },
    ],
  },
  {
    id: 'scam',
    labelEn: 'Scam or fraud',
    labelBn: 'প্রতারণা বা জালিয়াতি',
    descEn: 'Financial scams, phishing, or impersonation',
    descBn: 'আর্থিক প্রতারণা, ফিশিং বা ছদ্মবেশ ধারণ',
    subOptions: [
      { id: 'financial_scam', en: 'Financial fraud or fake fundraiser', bn: 'আর্থিক জালিয়াতি বা ভুয়া অনুদান' },
      { id: 'impersonation', en: 'Pretending to be someone else', bn: 'অন্য কারো ছদ্মবেশ ধারণ' },
    ],
  },
  {
    id: 'nudity',
    labelEn: 'Nudity or inappropriate content',
    labelBn: 'অশ্লীল বা অনুপযুক্ত বিষয়বস্তু',
    descEn: 'Explicit or non-consensual imagery',
    descBn: 'অনুপযুক্ত বা অশ্লীল ছবি ও লেখা',
    subOptions: [
      { id: 'explicit_media', en: 'Adult or explicit imagery', bn: 'প্রাপ্তবয়স্ক বা অশ্লীল কনটেন্ট' },
      { id: 'non_consensual', en: 'Shared without consent', bn: 'সম্মতি ছাড়া ব্যক্তিগত ছবি প্রকাশ' },
    ],
  },
  {
    id: 'other',
    labelEn: 'Something else',
    labelBn: 'অন্যান্য সমস্যা',
    descEn: 'Other community standard or safety concern',
    descBn: 'কমিউনিটির নীতিমালা বিরোধী অন্য কোনো বিষয়',
    subOptions: [
      { id: 'intellectual_property', en: 'Copyright or stolen work', bn: 'কপিরাইট বা কনটেন্ট চুরি' },
      { id: 'other_concern', en: 'Other safety concern', bn: 'অন্যান্য নিরাপত্তা উদ্বেগ' },
    ],
  },
];

const PROBLEM_REPORT_CATEGORIES: ReportCategoryOption[] = [
  {
    id: 'false_resolution',
    labelEn: 'Marked Resolved, Issue Still Exists',
    labelBn: 'সমাধান দেখানো হলেও সমস্যা এখনো আছে',
    descEn: 'Report that the problem is unresolved or has reoccurred',
    descBn: 'সমস্যাটি আদৌ সমাধান হয়নি, আংশিক হয়েছে বা আবার দেখা দিয়েছে',
    subOptions: [
      {
        id: 'issue_still_exists',
        en: 'Problem is not solved at all',
        bn: 'সমস্যাটির কোনো সমাধান হয়নি',
      },
      {
        id: 'partial_fix',
        en: 'Only partially fixed / temporary patch',
        bn: 'আংশিক বা অস্থায়ী সমাধান হয়েছে',
      },
      {
        id: 'reoccurred_problem',
        en: 'Problem has returned after resolution',
        bn: 'সমাধানের পর সমস্যাটি আবার শুরু হয়েছে',
      },
    ],
  },
  {
    id: 'fabricated_problem',
    labelEn: 'False or Inaccurate Problem Report',
    labelBn: 'ভুয়া বা ভুল সমস্যা প্রতিবেদন',
    descEn: 'Report fabricated incident, wrong location, or old recycled media',
    descBn: 'সাজানো ঘটনা, ভুল এলাকা বা পুরনো ছবি ব্যবহার করা হয়েছে',
    subOptions: [
      {
        id: 'never_happened',
        en: 'Incident did not occur here',
        bn: 'এই এলাকায় এমন ঘটনা ঘটেনি',
      },
      {
        id: 'recycled_media',
        en: 'Old or unrelated photo/video used',
        bn: 'পুরনো বা অপ্রাসঙ্গিক ছবি/ভিডিও দেওয়া হয়েছে',
      },
    ],
  },
];

export function ReportPostModal({
  post,
  locale,
  activeActor,
  currentUserId,
  isSignedIn,
  onClose,
  onRequireSignIn,
  onPostHidden,
  onRefresh,
  onToast,
}: ReportPostModalProps) {
  const [step, setStep] = useState<'category' | 'details' | 'done'>('category');
  const [selectedCat, setSelectedCat] = useState<ReportCategoryOption | null>(null);
  const [selectedSub, setSelectedSub] = useState<string>('');
  const [extraDetails, setExtraDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Follow-up action states
  const [hiddenDone, setHiddenDone] = useState(false);
  const [mutedDone, setMutedDone] = useState(false);
  const [blockedDone, setBlockedDone] = useState(false);

  useEffect(() => {
    if (!post) return;
    setStep('category');
    setSelectedCat(null);
    setSelectedSub('');
    setExtraDetails('');
    setHiddenDone(false);
    setMutedDone(false);
    setBlockedDone(false);
  }, [post?.id]);

  if (!post) return null;

  const activeReportCategories =
    post.postType === 'problem'
      ? [...PROBLEM_REPORT_CATEGORIES, ...REPORT_CATEGORIES]
      : REPORT_CATEGORIES;

  const canActOnAuthor =
    Boolean(currentUserId) &&
    post.authorUserId > 0 &&
    post.authorUserId !== currentUserId &&
    !post.identityProtected;

  const handleSubmitReport = async () => {
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    if (!selectedCat) return;
    setSubmitting(true);
    try {
      const subObj = selectedCat.subOptions.find((s) => s.id === selectedSub);
      const reasonText = subObj
        ? `${selectedCat.labelEn}: ${subObj.en}`
        : selectedCat.labelEn;

      await apiRequest('/moderation/reports', {
        method: 'POST',
        body: {
          targetType: 'POST',
          targetId: post.id,
          category: selectedCat.id,
          subcategory: selectedSub || selectedCat.subOptions[0]?.id || '',
          reason: reasonText,
          details: extraDetails.trim(),
        },
        actor: activeActor,
        locale,
      });

      setStep('done');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Report failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleHidePost = async () => {
    if (!isSignedIn || hiddenDone) return;
    try {
      await apiRequest(`/posts/${post.id}/hide`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      setHiddenDone(true);
      onPostHidden?.(post.id);
      await onRefresh();
      onToast(locale === 'bn' ? 'পোস্টটি আপনার ফিড থেকে লুকানো হয়েছে।' : 'Post hidden from your feed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not hide post', 'error');
    }
  };

  const handleSafetyAction = async (relationType: 'MUTED' | 'BLOCKED') => {
    if (!canActOnAuthor) return;
    try {
      await apiRequest('/profiles/safety', {
        method: 'POST',
        body: { targetUserId: post.authorUserId, relationType },
        actor: activeActor,
        locale,
      });
      if (relationType === 'MUTED') setMutedDone(true);
      if (relationType === 'BLOCKED') setBlockedDone(true);
      await onRefresh();
      onToast(
        relationType === 'BLOCKED'
          ? locale === 'bn'
            ? `${post.actorDisplayName}-কে ব্লক করা হয়েছে।`
            : `Blocked ${post.actorDisplayName}.`
          : locale === 'bn'
          ? `${post.actorDisplayName}-কে মিউট করা হয়েছে।`
          : `Muted ${post.actorDisplayName}.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={locale === 'bn' ? 'পোস্ট রিপোর্ট করুন' : 'Report post'}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
          {step === 'details' ? (
            <button
              type="button"
              onClick={() => setStep('category')}
              aria-label="Back"
              className="w-8 h-8 rounded-full bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] flex items-center justify-center hover:bg-slate-200 dark:hover:bg-[#163452]"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          ) : (
            <div className="w-8" />
          )}

          <h2 className="text-base font-bold text-[#102A43] dark:text-white flex items-center gap-2">
            <Flag className="w-4 h-4 text-amber-500" />
            <span>{locale === 'bn' ? 'রিপোর্ট' : 'Report'}</span>
          </h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            className="w-8 h-8 rounded-full bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] flex items-center justify-center hover:bg-slate-200 dark:hover:bg-[#163452]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5">
          {step === 'category' && (
            <div className="space-y-3">
              <div>
                <h3 className="text-base font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'সমস্যা নির্বাচন করুন' : 'Select a problem'}
                </h3>
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-1">
                  {locale === 'bn'
                    ? 'এই পোস্টটিতে কী ধরনের সমস্যা আছে তা জানান। আপনার রিপোর্ট গোপন থাকবে।'
                    : "Tell us what's wrong with this post. Your report is confidential."}
                </p>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-[#243B53] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden">
                {activeReportCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setSelectedCat(cat);
                      setSelectedSub(cat.subOptions[0]?.id ?? '');
                      setStep('details');
                    }}
                    className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-[#163452] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? cat.labelBn : cat.labelEn}
                      </div>
                      <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                        {locale === 'bn' ? cat.descBn : cat.descEn}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#526077] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 'details' && selectedCat && (
            <div className="space-y-4">
              <div>
                <div className="text-xs font-semibold text-[#2563EB]">
                  {locale === 'bn' ? selectedCat.labelBn : selectedCat.labelEn}
                </div>
                <h3 className="text-base font-bold text-[#102A43] dark:text-white mt-0.5">
                  {locale === 'bn'
                    ? 'সুনির্দিষ্ট কারণ নির্বাচন করুন'
                    : 'Help us understand the issue'}
                </h3>
              </div>

              <div className="space-y-2">
                {selectedCat.subOptions.map((sub) => {
                  const active = selectedSub === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setSelectedSub(sub.id)}
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                        active
                          ? 'border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-300'
                          : 'border-slate-200 dark:border-[#243B53] text-[#172B4D] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#163452]'
                      }`}
                    >
                      <span>{locale === 'bn' ? sub.bn : sub.en}</span>
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                          active
                            ? 'border-[#2563EB] bg-[#2563EB]'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {active && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'অতিরিক্ত তথ্য (ঐচ্ছিক)'
                    : 'Additional details (optional)'}
                </span>
                <textarea
                  rows={3}
                  value={extraDetails}
                  onChange={(e) => setExtraDetails(e.target.value)}
                  placeholder={
                    locale === 'bn'
                      ? 'রিভিউ টিমকে সাহায্য করার জন্য কোনো প্রসঙ্গ থাকলে লিখুন...'
                      : 'Add any context that helps our Trust & Safety team...'
                  }
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#172B4D] dark:text-slate-100 focus:outline-none"
                />
              </label>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitReport()}
                className="w-full py-2.5 px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold disabled:opacity-50"
              >
                {submitting
                  ? locale === 'bn'
                    ? 'জমা হচ্ছে...'
                    : 'Submitting...'
                  : locale === 'bn'
                  ? 'রিপোর্ট জমা দিন'
                  : 'Submit report'}
              </button>
            </div>
          )}

          {step === 'done' && (
            <div className="space-y-4">
              <div className="text-center space-y-2 py-2">
                <div className="w-12 h-12 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn'
                    ? 'জানানোর জন্য ধন্যবাদ'
                    : 'Thanks for letting us know'}
                </h3>
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8] leading-relaxed">
                  {locale === 'bn'
                    ? 'আপনার রিপোর্টটি SOMAJ Trust & Safety টিমের কাছে পাঠানো হয়েছে। প্রয়োজনে নিচের সুরক্ষা পদক্ষেপগুলো নিতে পারেন:'
                    : 'Your feedback helps keep SOMAJ safe. While our Trust & Safety team reviews this, you can take extra steps below:'}
                </p>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={hiddenDone}
                  onClick={() => void handleHidePost()}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] hover:border-[#2563EB] flex items-center justify-between gap-3 text-left disabled:opacity-60"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <EyeOff className="w-4 h-4 text-[#526077] shrink-0" />
                    <div>
                      <div className="text-xs font-bold text-[#102A43] dark:text-white">
                        {hiddenDone
                          ? locale === 'bn'
                            ? 'পোস্ট লুকানো হয়েছে'
                            : 'Post hidden'
                          : locale === 'bn'
                          ? 'এই পোস্টটি লুকান'
                          : 'Hide this post'}
                      </div>
                      <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                        {locale === 'bn'
                          ? 'আপনার ফিডে আর এই পোস্ট দেখাবে না'
                          : 'See fewer posts like this in your feed'}
                      </div>
                    </div>
                  </div>
                </button>

                {canActOnAuthor && (
                  <>
                    <button
                      type="button"
                      disabled={mutedDone}
                      onClick={() => void handleSafetyAction('MUTED')}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] hover:border-amber-500 flex items-center justify-between gap-3 text-left disabled:opacity-60"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <VolumeX className="w-4 h-4 text-amber-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#102A43] dark:text-white truncate">
                            {mutedDone
                              ? locale === 'bn'
                                ? `${post.actorDisplayName} মিউট করা হয়েছে`
                                : `Muted ${post.actorDisplayName}`
                              : locale === 'bn'
                              ? `${post.actorDisplayName}-কে মিউট করুন`
                              : `Mute ${post.actorDisplayName}`}
                          </div>
                          <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                            {locale === 'bn'
                              ? 'তার নতুন পোস্টগুলো আপনার ফিডে আসবে না'
                              : 'Stop seeing their posts without blocking'}
                          </div>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={blockedDone}
                      onClick={() => void handleSafetyAction('BLOCKED')}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] hover:border-rose-500 flex items-center justify-between gap-3 text-left disabled:opacity-60"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Ban className="w-4 h-4 text-rose-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-rose-600 dark:text-rose-400 truncate">
                            {blockedDone
                              ? locale === 'bn'
                                ? `${post.actorDisplayName} ব্লক করা হয়েছে`
                                : `Blocked ${post.actorDisplayName}`
                              : locale === 'bn'
                              ? `${post.actorDisplayName}-কে ব্লক করুন`
                              : `Block ${post.actorDisplayName}`}
                          </div>
                          <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                            {locale === 'bn'
                              ? 'আপনার সাথে আর কোনো যোগাযোগ বা পোস্ট দেখতে পাবে না'
                              : "They won't be able to see your profile or contact you"}
                          </div>
                        </div>
                      </div>
                    </button>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 rounded-xl bg-[#102A43] dark:bg-[#2563EB] text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                <ShieldAlert className="w-4 h-4" />
                <span>{locale === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
