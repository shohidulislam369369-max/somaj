import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileText,
  Flag,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  RotateCcw,
  Search,
  Send,
  Share2,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import {
  apiRequest,
  getActiveAuthToken,
  uploadProblemAttachment,
  withProblemAttachmentToken,
} from '../lib/api.ts';
import {
  getProblemCategoryLabel,
  getProblemSubcategoryLabel,
  normalizeProblemStatus,
  PROBLEM_STATUS_LABELS,
  ProblemStatus,
  ProblemUrgency,
  URGENCY_LABELS,
  VERIFICATION_LABELS,
} from '../lib/taxonomy.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActiveActor,
  ActorType,
  Locale,
  PostItem,
  ProblemDetailPayload,
  ProblemVerificationVerdict,
  ReactionType,
} from '../types/somaj.ts';
import { PostCommentsSection } from './PostCommentsSection.tsx';
import { PostLikeReactionButton } from './PostReactions.tsx';
import { VerifiedBadge } from './VerifiedBadge.tsx';

interface ProblemDetailModalProps {
  problemId: number | null;
  initialProblem: PostItem | null;
  locale: Locale;
  activeActor: ActiveActor | null;
  viewerAvatarUrl?: string | null;
  isSignedIn: boolean;
  myReaction?: ReactionType;
  onClose: () => void;
  onRequireSignIn: () => void;
  onOpenProfile?: (actorType: ActorType, actorId: number) => void;
  onShare: (post: PostItem) => void;
  onReport: (post: PostItem) => void;
  onReReport?: (post: PostItem) => void;
  onUpdated: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function ProblemDetailModal({
  problemId,
  initialProblem,
  locale,
  activeActor,
  viewerAvatarUrl,
  isSignedIn,
  myReaction,
  onClose,
  onRequireSignIn,
  onOpenProfile,
  onShare,
  onReport,
  onReReport,
  onUpdated,
  onToast,
}: ProblemDetailModalProps) {
  const [detail, setDetail] = useState<ProblemDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'reported' | 'verified' | 'resolution'>('reported');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const [updateKind, setUpdateKind] = useState<'REPORTED_INFO' | 'VERIFIED_INFO' | 'RESOLUTION_UPDATE'>(
    'RESOLUTION_UPDATE',
  );
  const [updateBody, setUpdateBody] = useState('');
  const [submittingUpdate, setSubmittingUpdate] = useState(false);

  const [statusNote, setStatusNote] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [verifyVerdict, setVerifyVerdict] = useState<ProblemVerificationVerdict | null>(null);
  const [verifyNote, setVerifyNote] = useState('');
  const [verifyEvidenceUrl, setVerifyEvidenceUrl] = useState('');
  const [uploadingVerifyEvidence, setUploadingVerifyEvidence] = useState(false);
  const [submittingVerify, setSubmittingVerify] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!problemId) return;
    setLoading(true);
    try {
      const [res, tok] = await Promise.all([
        apiRequest<ProblemDetailPayload>(`/problems/${problemId}`, {
          actor: activeActor,
          locale,
        }),
        getActiveAuthToken(),
      ]);
      setDetail(res);
      setAuthToken(tok);
      if (res.verificationSummary?.myVote) {
        setVerifyNote(res.verificationSummary.myVote.note || '');
        setVerifyEvidenceUrl(res.verificationSummary.myVote.evidenceUrl || '');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load problem details', 'error');
    } finally {
      setLoading(false);
    }
  }, [problemId, activeActor, locale, onToast]);

  useEffect(() => {
    if (!problemId) {
      setDetail(null);
      setVerifyVerdict(null);
      setVerifyNote('');
      setVerifyEvidenceUrl('');
      return;
    }
    setActiveTab('reported');
    setVerifyVerdict(null);
    void loadDetail();
  }, [problemId, loadDetail]);

  if (!problemId) return null;

  const prob = detail?.problem ?? initialProblem;
  if (!prob) return null;

  const normalizedStatus = normalizeProblemStatus(
    prob.problemStatus,
    prob.resolutionStatus,
    prob.verificationStatus,
  );
  const statusLabel = PROBLEM_STATUS_LABELS[normalizedStatus]?.[locale] ?? normalizedStatus;
  const isUnverified =
    prob.verificationStatus === 'UNVERIFIED' && normalizedStatus !== 'VERIFIED';
  const canAuthorEdit = Boolean(prob.isAuthorViewer);
  const canModerate = Boolean(detail?.canModerate);
  const needsAttachmentAuth = prob.visibility !== 'PUBLIC' || Boolean(prob.problemIsDraft);

  const reactionCounts = prob.reactionCounts ?? {};
  const totalReactions = Object.values(reactionCounts).reduce(
    (sum, n) => sum + (Number(n) || 0),
    0,
  ) || prob.endorsementCount || 0;

  const attachments =
    prob.problemAttachments && prob.problemAttachments.length > 0
      ? prob.problemAttachments
      : (prob.mediaUrls ?? []).map((url, idx) => ({
          url,
          type: 'image' as const,
          name: `Attachment ${idx + 1}`,
          mimeType: 'image/jpeg',
          sizeBytes: 0,
        }));

  const reportedUpdates = (detail?.updates ?? []).filter((u) => u.updateKind === 'REPORTED_INFO');
  const verifiedUpdates = (detail?.updates ?? []).filter((u) => u.updateKind === 'VERIFIED_INFO');
  const resolutionUpdates = (detail?.updates ?? []).filter(
    (u) => u.updateKind === 'RESOLUTION_UPDATE',
  );

  const handleReact = async (reactionType: ReactionType) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ post: PostItem }>(`/posts/${prob.id}/react`, {
        method: 'POST',
        body: { reactionType },
        actor: activeActor,
        locale,
      });
      setDetail((prev) =>
        prev ? { ...prev, problem: { ...prev.problem, ...res.post } } : prev,
      );
      await onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reaction failed', 'error');
    }
  };

  const handleStatusChange = async (nextStatus: ProblemStatus) => {
    if (!isSignedIn) return onRequireSignIn();
    setUpdatingStatus(true);
    try {
      await apiRequest(`/problems/${prob.id}/status`, {
        method: 'PATCH',
        body: { problemStatus: nextStatus, notes: statusNote.trim() },
        actor: activeActor,
        locale,
      });
      setStatusNote('');
      await loadDetail();
      await onUpdated();
      onToast(locale === 'bn' ? 'অবস্থা আপডেট করা হয়েছে।' : 'Status updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Status update failed', 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleAddUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    if (!updateBody.trim()) return;
    setSubmittingUpdate(true);
    try {
      await apiRequest(`/problems/${prob.id}/updates`, {
        method: 'POST',
        body: {
          updateKind,
          body: updateBody.trim(),
          isAnonymous: Boolean(prob.isAnonymous && canAuthorEdit && !canModerate),
        },
        actor: activeActor,
        locale,
      });
      setUpdateBody('');
      await loadDetail();
      onToast(locale === 'bn' ? 'আপডেট যোগ করা হয়েছে।' : 'Update added.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to add update', 'error');
    } finally {
      setSubmittingUpdate(false);
    }
  };

  const handleUploadVerifyEvidence = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isSignedIn) return onRequireSignIn();
    setUploadingVerifyEvidence(true);
    try {
      const uploaded = await uploadProblemAttachment(file);
      setVerifyEvidenceUrl(uploaded.url);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to upload proof', 'error');
    } finally {
      setUploadingVerifyEvidence(false);
    }
  };

  const handleSubmitVerification = async (verdictToSubmit: ProblemVerificationVerdict) => {
    if (!isSignedIn) return onRequireSignIn();
    setSubmittingVerify(true);
    try {
      await apiRequest(`/problems/${prob.id}/verify`, {
        method: 'POST',
        body: {
          verdict: verdictToSubmit,
          note: verifyNote.trim(),
          evidenceUrl: verifyEvidenceUrl,
        },
        actor: activeActor,
        locale,
      });
      setVerifyVerdict(null);
      await loadDetail();
      await onUpdated();
      onToast(
        verdictToSubmit === 'STILL_UNRESOLVED'
          ? locale === 'bn'
            ? 'সমাধান হয়নি মর্মে আপনার রিপোর্ট জমা হয়েছে।'
            : 'Unresolved report submitted.'
          : locale === 'bn'
          ? 'সমস্যার ভেরিফিকেশন সফলভাবে জমা হয়েছে।'
          : 'Verification submitted.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Verification failed', 'error');
    } finally {
      setSubmittingVerify(false);
    }
  };

  const verSummary = detail?.verificationSummary ?? {
    confirmedCount: prob.problemConfirmCount ?? 0,
    needsInfoCount: 0,
    disputedCount: prob.problemDisputeCount ?? 0,
    stillUnresolvedCount: 0,
    myVote: null,
  };
  const verificationTierLabel =
    VERIFICATION_LABELS[prob.verificationStatus]?.[locale] ?? prob.verificationStatus;

  const statusTextTone =
    normalizedStatus === 'RESOLVED'
      ? 'text-emerald-600 dark:text-emerald-400'
      : normalizedStatus === 'VERIFIED' || normalizedStatus === 'IN_PROGRESS'
      ? 'text-[#2563EB] dark:text-blue-400'
      : normalizedStatus === 'REJECTED'
      ? 'text-red-600 dark:text-red-400'
      : 'text-amber-600 dark:text-amber-400';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="problem-detail-title"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-3xl max-h-[94dvh] flex flex-col bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
      >
        {/* Top Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between gap-3 bg-white dark:bg-[#102A43]">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 min-h-[44px] pr-3 text-sm font-semibold text-[#102A43] dark:text-white hover:text-[#2563EB]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{locale === 'bn' ? 'ফিরে যান' : 'Back'}</span>
          </button>

          <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusTextTone}`}>
            {normalizedStatus === 'RESOLVED' || normalizedStatus === 'VERIFIED' ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <Clock className="w-4 h-4" />
            )}
            <span>{statusLabel}</span>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
          {/* Reporter Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {prob.identityProtected && !prob.isAuthorViewer ? (
                <div className="w-10 h-10 rounded-full bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/50 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4 text-[#12B8A6]" />
                </div>
              ) : prob.authorAvatarUrl ? (
                <img
                  src={prob.authorAvatarUrl}
                  alt={prob.actorDisplayName}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-[#243B53] shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-400 font-bold text-sm flex items-center justify-center shrink-0">
                  {(prob.actorDisplayName || 'S').slice(0, 1).toUpperCase()}
                </div>
              )}

              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-bold text-[#102A43] dark:text-white">
                  {prob.identityProtected && !prob.isAuthorViewer ? (
                    <span>
                      {locale === 'bn'
                        ? 'সুরক্ষিত প্রতিবেদক (পরিচয় গোপন)'
                        : 'Protected Reporter'}
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenProfile?.(prob.actorType, prob.actorId)}
                        className="hover:underline truncate text-left"
                      >
                        {prob.actorDisplayName}
                      </button>
                      {prob.authorVerified && <VerifiedBadge size="xs" locale={locale} />}
                    </>
                  )}
                </div>
                <div className="text-xs text-[#526077] dark:text-[#9FB3C8] tabular-nums">
                  {formatRelativePostTime(prob.createdAt, locale)}
                  {prob.problemUrgency && (
                    <>
                      {' · '}
                      {URGENCY_LABELS[prob.problemUrgency as ProblemUrgency]?.[locale] ??
                        prob.problemUrgency}
                    </>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onReport(prob)}
              aria-label={locale === 'bn' ? 'রিপোর্ট করুন' : 'Report'}
              className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-[#526077] dark:text-[#9FB3C8] hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-[#163452]"
            >
              <Flag className="w-4 h-4" />
            </button>
          </div>

          {/* Unverified Information Disclaimer */}
          {isUnverified && (
            <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] flex items-start gap-2.5 text-xs text-[#526077] dark:text-[#9FB3C8]">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <span>
                {locale === 'bn'
                  ? 'এটি ব্যবহারকারীর দাখিলকৃত তথ্য। স্বাধীনভাবে যাচাই সম্পন্ন না হওয়া পর্যন্ত এটি নিশ্চিত সত্য হিসেবে গণ্য নয়।'
                  : 'User-submitted report. Details have not yet been independently verified.'}
              </span>
            </div>
          )}

          {/* Title & Unboxed Category / Location Line */}
          <div className="space-y-2">
            <h1
              id="problem-detail-title"
              className="text-lg sm:text-xl font-bold text-[#102A43] dark:text-white leading-snug"
            >
              {prob.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#526077] dark:text-[#9FB3C8]">
              <span className="font-semibold text-[#102A43] dark:text-slate-200">
                {getProblemCategoryLabel(prob.problemCategory, locale)}
              </span>
              {prob.problemSubcategory && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {getProblemSubcategoryLabel(
                      prob.problemCategory,
                      prob.problemSubcategory,
                      locale,
                    )}
                  </span>
                </>
              )}
              {prob.problemLocation && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>{prob.problemLocation}</span>
                    {prob.problemPreciseLocation ? ` (${prob.problemPreciseLocation})` : ''}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Full Description */}
          <p className="text-sm sm:text-base text-[#172B4D] dark:text-slate-100 leading-relaxed whitespace-pre-line">
            {prob.body}
          </p>

          {/* Suggested Solution & Tags */}
          {prob.problemSuggestedSolution && (
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] space-y-1">
              <div className="text-xs font-bold text-[#102A43] dark:text-white">
                {locale === 'bn' ? 'প্রস্তাবিত সমাধান' : 'Suggested Solution'}
              </div>
              <p className="text-xs sm:text-sm text-[#526077] dark:text-[#9FB3C8] whitespace-pre-line">
                {prob.problemSuggestedSolution}
              </p>
            </div>
          )}

          {prob.problemTags && prob.problemTags.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs text-[#2563EB] dark:text-blue-400">
              {prob.problemTags.map((tag) => (
                <span key={tag}>#{tag}</span>
              ))}
            </div>
          )}

          {/* Attachments Gallery */}
          {attachments.length > 0 && (
            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {attachments.map((att, idx) => {
                  const resolvedUrl = withProblemAttachmentToken(
                    att.url,
                    authToken,
                    needsAttachmentAuth,
                  );
                  if (att.type === 'image') {
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setLightboxUrl(resolvedUrl)}
                        className="overflow-hidden rounded-xl border border-slate-200 dark:border-[#243B53] bg-slate-100 dark:bg-[#0B192C]"
                      >
                        <img
                          src={resolvedUrl}
                          alt={att.name}
                          referrerPolicy="no-referrer"
                          className="w-full max-h-72 object-cover"
                        />
                      </button>
                    );
                  }
                  if (att.type === 'video') {
                    return (
                      <video
                        key={idx}
                        src={resolvedUrl}
                        controls
                        playsInline
                        className="w-full max-h-72 rounded-xl border border-slate-200 dark:border-[#243B53] bg-black"
                      />
                    );
                  }
                  return (
                    <a
                      key={idx}
                      href={resolvedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-xs font-semibold text-[#2563EB] hover:underline"
                    >
                      <FileText className="w-4 h-4 shrink-0" />
                      <span className="truncate">{att.name}</span>
                    </a>
                  );
                })}
              </div>
            </div>
          )}

          {/* Action Row (Icons + Totals) */}
          <div className="pt-3 border-t border-slate-100 dark:border-[#243B53] flex items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <PostLikeReactionButton
                iconOnly
                myReaction={myReaction}
                locale={locale}
                onReact={handleReact}
              />
              <span className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-[#526077] dark:text-[#9FB3C8] tabular-nums">
                <MessageSquare className="w-4 h-4" />
                <span>{prob.commentCount}</span>
              </span>
              <button
                type="button"
                onClick={() => onShare(prob)}
                aria-label={locale === 'bn' ? 'শেয়ার করুন' : 'Share'}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[#526077] dark:text-[#9FB3C8] hover:text-[#2563EB] hover:bg-slate-100 dark:hover:bg-[#163452]"
              >
                <Share2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onReport(prob)}
                aria-label={locale === 'bn' ? 'রিপোর্ট করুন' : 'Report'}
                className="inline-flex items-center gap-1 px-2.5 min-h-[40px] rounded-lg text-xs font-medium text-[#526077] dark:text-[#9FB3C8] hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-[#163452]"
              >
                <Flag className="w-4 h-4" />
                <span>{locale === 'bn' ? 'রিপোর্ট' : 'Report'}</span>
              </button>
            </div>
            <div className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8] tabular-nums">
              {locale === 'bn'
                ? `${totalReactions}টি সমর্থন`
                : `${totalReactions} reaction${totalReactions === 1 ? '' : 's'}`}
            </div>
          </div>

          {/* Community Verification System & Post-Resolution Reporting */}
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#102A43] dark:text-white">
                <ShieldCheck
                  className={`w-4 h-4 ${
                    prob.verificationStatus === 'OFFICIAL_VERIFIED'
                      ? 'text-[#12B8A6]'
                      : prob.verificationStatus === 'COMMUNITY_VERIFIED'
                      ? 'text-[#2563EB]'
                      : 'text-amber-500'
                  }`}
                />
                <span>
                  {locale === 'bn' ? 'সমস্যা ভেরিফিকেশন:' : 'Report Verification:'}{' '}
                  {verificationTierLabel}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#526077] dark:text-[#9FB3C8] tabular-nums">
                <span>
                  {locale === 'bn'
                    ? `নিশ্চিত: ${verSummary.confirmedCount}`
                    : `Confirmed: ${verSummary.confirmedCount}`}
                </span>
                {verSummary.needsInfoCount > 0 && (
                  <span>
                    {locale === 'bn'
                      ? `প্রমাণ চায়: ${verSummary.needsInfoCount}`
                      : `Needs Proof: ${verSummary.needsInfoCount}`}
                  </span>
                )}
                {(verSummary.disputedCount > 0 || verSummary.stillUnresolvedCount > 0) && (
                  <span className="text-amber-600 dark:text-amber-400 font-medium">
                    {locale === 'bn'
                      ? `আপত্তি/অমীমাংসিত: ${
                          verSummary.disputedCount + verSummary.stillUnresolvedCount
                        }`
                      : `Disputed/Unresolved: ${
                          verSummary.disputedCount + verSummary.stillUnresolvedCount
                        }`}
                  </span>
                )}
              </div>
            </div>

            {normalizedStatus === 'RESOLVED' ? (
              <div className="space-y-2.5 pt-1">
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'এই সমস্যাটি সমাধান হয়েছে হিসেবে চিহ্নিত। তবুও সমস্যাটি থেকে থাকলে বা ভুয়া সমাধান হলে নিচ থেকে রিপোর্ট করতে পারেন:'
                    : 'This report is marked Resolved. If the issue still persists or was falsely closed, you can still report or challenge it:'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setVerifyVerdict((prev) =>
                        prev === 'STILL_UNRESOLVED' ? null : 'STILL_UNRESOLVED',
                      )
                    }
                    className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl border transition-colors ${
                      verifyVerdict === 'STILL_UNRESOLVED' ||
                      verSummary.myVote?.verdict === 'STILL_UNRESOLVED'
                        ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                        : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white hover:border-amber-500'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                    <span>
                      {locale === 'bn'
                        ? 'সমাধান হয়নি — রিপোর্ট করুন'
                        : 'Still Unresolved — Report'}
                    </span>
                  </button>

                  {!canAuthorEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        setVerifyVerdict((prev) => (prev === 'CONFIRMED' ? null : 'CONFIRMED'))
                      }
                      className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl border transition-colors ${
                        verifyVerdict === 'CONFIRMED' ||
                        verSummary.myVote?.verdict === 'CONFIRMED'
                          ? 'border-[#12B8A6] bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300'
                          : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white hover:border-[#12B8A6]'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#12B8A6]" />
                      <span>
                        {locale === 'bn' ? 'সমাধান নিশ্চিত করুন' : 'Confirm Resolved'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onReport(prob)}
                    className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white hover:border-[#2563EB]"
                  >
                    <Flag className="w-3.5 h-3.5 text-amber-500" />
                    <span>{locale === 'bn' ? 'অভিযোগ / রিপোর্ট করুন' : 'Report Issue'}</span>
                  </button>

                  {onReReport && (
                    <button
                      type="button"
                      onClick={() => onReReport(prob)}
                      className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700"
                    >
                      <span>
                        {locale === 'bn' ? '＋ পুনরায় নতুন রিপোর্ট' : '＋ File Follow-up Report'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2 pt-1">
                {!canAuthorEdit && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setVerifyVerdict((prev) => (prev === 'CONFIRMED' ? null : 'CONFIRMED'))
                      }
                      className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl border transition-colors ${
                        verifyVerdict === 'CONFIRMED' ||
                        verSummary.myVote?.verdict === 'CONFIRMED'
                          ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-blue-300'
                          : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white hover:border-[#2563EB]'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#2563EB]" />
                      <span>
                        {locale === 'bn' ? 'সত্যতা নিশ্চিত করুন' : 'Verify / Confirm Issue'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setVerifyVerdict((prev) => (prev === 'NEEDS_INFO' ? null : 'NEEDS_INFO'))
                      }
                      className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl border transition-colors ${
                        verifyVerdict === 'NEEDS_INFO' ||
                        verSummary.myVote?.verdict === 'NEEDS_INFO'
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                          : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white hover:border-amber-500'
                      }`}
                    >
                      <Search className="w-3.5 h-3.5 text-amber-500" />
                      <span>{locale === 'bn' ? 'আরও প্রমাণ প্রয়োজন' : 'Needs Proof'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setVerifyVerdict((prev) => (prev === 'DISPUTED' ? null : 'DISPUTED'))
                      }
                      className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl border transition-colors ${
                        verifyVerdict === 'DISPUTED' ||
                        verSummary.myVote?.verdict === 'DISPUTED'
                          ? 'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                          : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white hover:border-red-500'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-red-500" />
                      <span>{locale === 'bn' ? 'ভুল / ভুয়া রিপোর্ট' : 'Dispute Report'}</span>
                    </button>
                  </>
                )}

                {canAuthorEdit && (
                  <div className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn'
                      ? 'এলাকার অন্যান্য সদস্য বা মডারেটর এই রিপোর্টের সত্যতা যাচাই করতে পারবেন।'
                      : 'Other local members or moderators can verify this report.'}
                  </div>
                )}
              </div>
            )}

            {/* Expanded Verification Note & Evidence Submission Box */}
            {verifyVerdict && (
              <div className="pt-2 border-t border-slate-200 dark:border-[#243B53] space-y-2.5">
                <textarea
                  rows={2}
                  value={verifyNote}
                  onChange={(e) => setVerifyNote(e.target.value)}
                  maxLength={1000}
                  placeholder={
                    verifyVerdict === 'STILL_UNRESOLVED'
                      ? locale === 'bn'
                        ? 'কেন এখনো সমাধান হয়নি তা সংক্ষেপে লিখুন (ঐচ্ছিক)...'
                        : 'Explain briefly why the issue is still unresolved (optional)...'
                      : locale === 'bn'
                      ? 'যাচাই সংক্রান্ত মন্তব্য বা প্রমাণ লিখুন (ঐচ্ছিক)...'
                      : 'Add verification notes or local observation (optional)...'
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] cursor-pointer hover:border-[#2563EB]">
                    {uploadingVerifyEvidence ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5 text-[#2563EB]" />
                    )}
                    <span>
                      {verifyEvidenceUrl
                        ? locale === 'bn'
                          ? 'প্রমাণ ছবি যুক্ত হয়েছে'
                          : 'Proof attached'
                        : locale === 'bn'
                        ? 'প্রমাণ ছবি দিন (ঐচ্ছিক)'
                        : 'Attach Proof Photo'}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleUploadVerifyEvidence(e)}
                      className="sr-only"
                    />
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVerifyVerdict(null)}
                      className="min-h-[38px] px-3 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8]"
                    >
                      {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      disabled={submittingVerify || uploadingVerifyEvidence}
                      onClick={() => void handleSubmitVerification(verifyVerdict)}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-4 text-xs font-bold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {submittingVerify && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{locale === 'bn' ? 'জমা দিন' : 'Submit'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Separated Information Tabs: Reported Info | Verified Info | Resolution Updates */}
          <div className="border-t border-slate-200 dark:border-[#243B53] pt-4 space-y-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setActiveTab('reported')}
                className={`px-3.5 min-h-[38px] text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === 'reported'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#F8FAFC] dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8]'
                }`}
              >
                {locale === 'bn' ? 'প্রতিবেদিত তথ্য' : 'Reported Info'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('verified')}
                className={`px-3.5 min-h-[38px] text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === 'verified'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#F8FAFC] dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8]'
                }`}
              >
                {locale === 'bn' ? 'যাচাইকৃত তথ্য' : 'Verified Info'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('resolution')}
                className={`px-3.5 min-h-[38px] text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === 'resolution'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#F8FAFC] dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8]'
                }`}
              >
                {locale === 'bn' ? 'সমাধানের অগ্রগতি' : 'Resolution Updates'}
              </button>
            </div>

            {loading && !detail ? (
              <div className="py-4 flex items-center justify-center text-xs text-[#526077]">
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                {locale === 'bn' ? 'তথ্য লোড হচ্ছে...' : 'Loading verification timeline...'}
              </div>
            ) : activeTab === 'reported' ? (
              <div className="space-y-2">
                <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] text-xs text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'মূল প্রতিবেদকের প্রদত্ত তথ্য ও সংযুক্তি উপরে প্রদর্শিত হয়েছে।'
                    : 'Initial report details and attachments submitted by the reporter are shown above.'}
                </div>
                {reportedUpdates.map((u) => (
                  <div
                    key={u.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-[#243B53] text-xs space-y-1"
                  >
                    <div className="font-semibold text-[#102A43] dark:text-white flex items-center justify-between">
                      <span>{u.actorDisplayName}</span>
                      <span className="text-[#526077] font-normal">
                        {formatRelativePostTime(u.createdAt, locale)}
                      </span>
                    </div>
                    <p className="text-[#172B4D] dark:text-slate-200 whitespace-pre-line">
                      {u.body}
                    </p>
                  </div>
                ))}
              </div>
            ) : activeTab === 'verified' ? (
              <div className="space-y-2.5">
                {verifiedUpdates.length === 0 &&
                (detail?.verifications ?? []).length === 0 &&
                (detail?.communityVerifications ?? []).length === 0 ? (
                  <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] text-xs text-[#526077] dark:text-[#9FB3C8] flex items-center gap-2">
                    <Shield className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>
                      {locale === 'bn'
                        ? 'এখনো কোনো যাচাইকৃত তথ্য বা কমিউনিটি ভেরিফিকেশন যুক্ত হয়নি।'
                        : 'No verified information or community verification records yet.'}
                    </span>
                  </div>
                ) : (
                  <>
                    {verifiedUpdates.map((u) => (
                      <div
                        key={u.id}
                        className="p-3 rounded-xl bg-teal-50/60 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/40 text-xs space-y-1"
                      >
                        <div className="font-semibold text-[#0F766E] dark:text-teal-300 flex items-center justify-between">
                          <span className="inline-flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {u.actorDisplayName}
                          </span>
                          <span>{formatRelativePostTime(u.createdAt, locale)}</span>
                        </div>
                        <p className="text-[#172B4D] dark:text-slate-100 whitespace-pre-line">
                          {u.body}
                        </p>
                      </div>
                    ))}

                    {(detail?.communityVerifications ?? []).map((cv) => (
                      <div
                        key={`cv-${cv.id}`}
                        className="p-3 rounded-xl border border-slate-200 dark:border-[#243B53] text-xs space-y-1.5"
                      >
                        <div className="font-semibold text-[#102A43] dark:text-white flex items-center justify-between gap-2">
                          <span>{cv.voterDisplayName}</span>
                          <span className="text-[#526077] font-normal">
                            {formatRelativePostTime(cv.updatedAt, locale)}
                          </span>
                        </div>
                        <div
                          className={`font-semibold ${
                            cv.verdict === 'CONFIRMED'
                              ? 'text-[#12B8A6]'
                              : cv.verdict === 'STILL_UNRESOLVED' || cv.verdict === 'DISPUTED'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-[#2563EB]'
                          }`}
                        >
                          {cv.verdict === 'CONFIRMED'
                            ? locale === 'bn'
                              ? '✅ সত্যতা নিশ্চিত করেছেন'
                              : 'Confirmed Report'
                            : cv.verdict === 'NEEDS_INFO'
                            ? locale === 'bn'
                              ? '🔎 আরও প্রমাণ প্রয়োজন বলেছেন'
                              : 'Requested More Proof'
                            : cv.verdict === 'STILL_UNRESOLVED'
                            ? locale === 'bn'
                              ? '🔁 সমাধান হয়নি মর্মে রিপোর্ট করেছেন'
                              : 'Reported Still Unresolved'
                            : locale === 'bn'
                            ? '⚠️ তথ্যের বিষয়ে আপত্তি জানিয়েছেন'
                            : 'Disputed Report'}
                        </div>
                        {cv.note && (
                          <p className="text-[#172B4D] dark:text-slate-200 whitespace-pre-line">
                            {cv.note}
                          </p>
                        )}
                        {cv.evidenceUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxUrl(
                                withProblemAttachmentToken(
                                  cv.evidenceUrl,
                                  authToken,
                                  needsAttachmentAuth,
                                ),
                              )
                            }
                            className="block rounded-lg overflow-hidden border border-slate-200 dark:border-[#243B53]"
                          >
                            <img
                              src={withProblemAttachmentToken(
                                cv.evidenceUrl,
                                authToken,
                                needsAttachmentAuth,
                              )}
                              alt="Verification proof"
                              className="max-h-36 object-cover"
                            />
                          </button>
                        )}
                      </div>
                    ))}

                    {(detail?.verifications ?? []).map((v) => (
                      <div
                        key={v.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-[#243B53] text-xs space-y-1"
                      >
                        <div className="font-semibold text-[#102A43] dark:text-white flex items-center justify-between">
                          <span>{v.reviewerDisplayName}</span>
                          <span className="text-[#526077] font-normal">
                            {formatRelativePostTime(v.createdAt, locale)}
                          </span>
                        </div>
                        <div className="text-[#2563EB] dark:text-blue-400 font-medium">
                          {PROBLEM_STATUS_LABELS[v.previousStatus as ProblemStatus]?.[locale] ??
                            v.previousStatus}{' '}
                          →{' '}
                          {PROBLEM_STATUS_LABELS[v.newStatus as ProblemStatus]?.[locale] ??
                            v.newStatus}
                        </div>
                        {v.notes && (
                          <p className="text-[#526077] dark:text-[#9FB3C8]">{v.notes}</p>
                        )}
                      </div>
                    ))}
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {resolutionUpdates.length === 0 ? (
                  <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] text-xs text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn'
                      ? 'এখনো সমাধান সংক্রান্ত কোনো অগ্রগতির আপডেট যোগ করা হয়নি।'
                      : 'No resolution progress updates added yet.'}
                  </div>
                ) : (
                  resolutionUpdates.map((u) => (
                    <div
                      key={u.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-[#243B53] text-xs space-y-1"
                    >
                      <div className="font-semibold text-[#102A43] dark:text-white flex items-center justify-between">
                        <span>{u.actorDisplayName}</span>
                        <span className="text-[#526077] font-normal">
                          {formatRelativePostTime(u.createdAt, locale)}
                        </span>
                      </div>
                      <p className="text-[#172B4D] dark:text-slate-200 whitespace-pre-line">
                        {u.body}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Authorized Status & Update Controls (Moderators or Original Reporter) */}
            {(canModerate || canAuthorEdit) && (
              <div className="p-3.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                    {locale === 'bn' ? 'অবস্থা পরিবর্তন:' : 'Update Status:'}
                  </span>
                  <select
                    aria-label="Problem workflow status"
                    disabled={updatingStatus}
                    value={normalizedStatus}
                    onChange={(e) => void handleStatusChange(e.target.value as ProblemStatus)}
                    className="min-h-[38px] px-2.5 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white"
                  >
                    {(Object.keys(PROBLEM_STATUS_LABELS) as ProblemStatus[])
                      .filter(
                        (st) =>
                          canModerate ||
                          st === normalizedStatus ||
                          st === 'IN_PROGRESS' ||
                          st === 'RESOLVED',
                      )
                      .map((st) => (
                        <option key={st} value={st}>
                          {PROBLEM_STATUS_LABELS[st][locale]}
                        </option>
                      ))}
                  </select>
                </div>

                <form onSubmit={handleAddUpdate} className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <select
                      aria-label="Update category"
                      value={updateKind}
                      onChange={(e) =>
                        setUpdateKind(
                          e.target.value as 'REPORTED_INFO' | 'VERIFIED_INFO' | 'RESOLUTION_UPDATE',
                        )
                      }
                      className="min-h-[38px] px-2.5 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white"
                    >
                      <option value="RESOLUTION_UPDATE">
                        {locale === 'bn' ? 'সমাধান আপডেট' : 'Resolution Update'}
                      </option>
                      <option value="REPORTED_INFO">
                        {locale === 'bn' ? 'অতিরিক্ত তথ্য' : 'Additional Reported Info'}
                      </option>
                      {canModerate && (
                        <option value="VERIFIED_INFO">
                          {locale === 'bn' ? 'যাচাইকৃত তথ্য (মডারেটর)' : 'Verified Info (Moderator)'}
                        </option>
                      )}
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={updateBody}
                      onChange={(e) => setUpdateBody(e.target.value)}
                      placeholder={
                        locale === 'bn'
                          ? 'অগ্রগতি বা আপডেট লিখুন...'
                          : 'Add a progress or verification update...'
                      }
                      className="flex-1 min-h-[40px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={submittingUpdate || !updateBody.trim()}
                      className="inline-flex items-center gap-1 min-h-[40px] px-3.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {submittingUpdate ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>{locale === 'bn' ? 'যোগ করুন' : 'Post'}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>

          {/* Community Discussion / Comments */}
          <div className="border-t border-slate-200 dark:border-[#243B53] pt-3">
            <PostCommentsSection
              postId={prob.id}
              locale={locale}
              activeActor={activeActor}
              viewerAvatarUrl={viewerAvatarUrl ?? undefined}
              isSignedIn={isSignedIn}
              onRequireSignIn={onRequireSignIn}
              onOpenProfile={onOpenProfile}
              onToast={onToast}
              onRefresh={async () => {
                await loadDetail();
                await onUpdated();
              }}
            />
          </div>
        </div>
      </div>

      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-slate-950/90 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <img
            src={lightboxUrl}
            alt={prob.title}
            className="max-w-full max-h-[88vh] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
