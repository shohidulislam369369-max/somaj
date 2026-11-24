import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Film,
  Flag,
  Lock,
  MapPin,
  MessageSquare,
  RotateCcw,
  Search,
  Share2,
  Shield,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest, getActiveAuthToken, withProblemAttachmentToken } from '../lib/api.ts';
import {
  getProblemCategoryLabel,
  getProblemSubcategoryLabel,
  normalizeProblemStatus,
  PROBLEM_CATEGORIES,
  PROBLEM_STATUS_LABELS,
  ProblemStatus,
} from '../lib/taxonomy.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActiveActor,
  ActorType,
  BootstrapPayload,
  Locale,
  PostItem,
  ReactionType,
} from '../types/somaj.ts';
import { ProblemComposerModal } from './ProblemComposerModal.tsx';
import { ProblemDetailModal } from './ProblemDetailModal.tsx';
import { PostLikeReactionButton } from './PostReactions.tsx';
import { ReportPostModal } from './ReportPostModal.tsx';
import { SharePostModal } from './SharePostModal.tsx';
import { VerifiedBadge } from './VerifiedBadge.tsx';

interface ProblemsSectionProps {
  data: BootstrapPayload;
  locale: Locale;
  activeActor: ActiveActor | null;
  currentUserId: number | null;
  isSignedIn: boolean;
  openComposerSignal: number;
  unreadNotifs?: number;
  onOpenNotifications?: () => void;
  onOpenProfile?: (actorType: ActorType, actorId: number) => void;
  onRefresh: () => Promise<void>;
  onRequireSignIn: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function ProblemsSection({
  data,
  locale,
  activeActor,
  currentUserId,
  isSignedIn,
  openComposerSignal,
  unreadNotifs = 0,
  onOpenNotifications,
  onOpenProfile,
  onRefresh,
  onRequireSignIn,
  onToast,
}: ProblemsSectionProps) {
  const [problems, setProblems] = useState<PostItem[]>(() =>
    (data.problemPosts ?? []).filter((p) => p.postType === 'problem' && !p.problemIsDraft),
  );
  const [loadingList, setLoadingList] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);

  // Navigation & Search States (Demo A)
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [showAllRecent, setShowAllRecent] = useState(false);

  // Modals
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerPrefill, setComposerPrefill] = useState<{
    category?: string;
    subcategory?: string;
    title?: string;
    division?: string;
    district?: string;
    area?: string;
  } | null>(null);
  const [selectedProblemId, setSelectedProblemId] = useState<number | null>(null);
  const [sharingPost, setSharingPost] = useState<PostItem | null>(null);
  const [reportingPost, setReportingPost] = useState<PostItem | null>(null);
  const [revealedSensitiveIds, setRevealedSensitiveIds] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (openComposerSignal > 0) {
      setComposerOpen(true);
    }
  }, [openComposerSignal]);

  useEffect(() => {
    let active = true;
    void getActiveAuthToken().then((tok) => {
      if (active) setAuthToken(tok);
    });
    return () => {
      active = false;
    };
  }, [isSignedIn]);

  const fetchProblems = useCallback(async () => {
    setLoadingList(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (selectedCategory !== 'ALL') params.set('category', selectedCategory);
      if (selectedSubcategory !== 'ALL') params.set('subcategory', selectedSubcategory);
      if (selectedStatus !== 'ALL') params.set('status', selectedStatus);
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      const query = params.toString();
      const rows = await apiRequest<PostItem[]>(`/problems${query ? `?${query}` : ''}`, {
        actor: activeActor,
        locale,
      });
      setProblems(rows.filter((p) => p.postType === 'problem' && !p.problemIsDraft));
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : locale === 'bn'
          ? 'সমস্যা তালিকা লোড করা যায়নি।'
          : 'Could not load problems.',
      );
    } finally {
      setLoadingList(false);
    }
  }, [selectedCategory, selectedSubcategory, selectedStatus, searchQuery, activeActor, locale]);

  useEffect(() => {
    void fetchProblems();
  }, [fetchProblems]);

  const activeCategoryDef = useMemo(
    () => PROBLEM_CATEGORIES.find((c) => c.id === selectedCategory) ?? null,
    [selectedCategory],
  );

  const visibleProblems = useMemo(() => {
    if (selectedCategory !== 'ALL' || showAllRecent || searchQuery.trim() || selectedStatus !== 'ALL') {
      return problems;
    }
    return problems.slice(0, 12);
  }, [problems, selectedCategory, showAllRecent, searchQuery, selectedStatus]);

  const selectedProblemInitial = useMemo(
    () => problems.find((p) => p.id === selectedProblemId) ?? null,
    [problems, selectedProblemId],
  );

  const handleOpenComposer = () => {
    if (!isSignedIn) return onRequireSignIn();
    setComposerPrefill(null);
    setComposerOpen(true);
  };

  const handleReReportProblem = (prob: PostItem) => {
    if (!isSignedIn) return onRequireSignIn();
    setSelectedProblemId(null);
    setComposerPrefill({
      category: prob.problemCategory,
      subcategory: prob.problemSubcategory,
      title:
        locale === 'bn'
          ? `পুনরায় রিপোর্ট: ${prob.title}`.slice(0, 180)
          : `Follow-up: ${prob.title}`.slice(0, 180),
      division: prob.problemDivision || '',
      district: prob.problemDistrict || '',
      area: prob.problemArea || prob.problemLocation || '',
    });
    setComposerOpen(true);
  };

  const handleReact = async (postId: number, reactionType: ReactionType) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ post: PostItem }>(`/posts/${postId}/react`, {
        method: 'POST',
        body: { reactionType },
        actor: activeActor,
        locale,
      });
      setProblems((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, ...res.post } : p)),
      );
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reaction failed', 'error');
    }
  };

  const handleSelectCategory = (catId: string) => {
    setSelectedCategory(catId);
    setSelectedSubcategory('ALL');
  };

  const handleResetToAll = () => {
    setSelectedCategory('ALL');
    setSelectedSubcategory('ALL');
    setSelectedStatus('ALL');
    setSearchQuery('');
    setShowAllRecent(true);
  };

  const statusFilters: Array<{ id: 'ALL' | ProblemStatus; label: string }> = [
    { id: 'ALL', label: locale === 'bn' ? 'সব' : 'All' },
    { id: 'PENDING_REVIEW', label: PROBLEM_STATUS_LABELS.PENDING_REVIEW[locale] },
    { id: 'UNDER_VERIFICATION', label: PROBLEM_STATUS_LABELS.UNDER_VERIFICATION[locale] },
    { id: 'IN_PROGRESS', label: PROBLEM_STATUS_LABELS.IN_PROGRESS[locale] },
    { id: 'RESOLVED', label: PROBLEM_STATUS_LABELS.RESOLVED[locale] },
  ];

  return (
    <div className="space-y-5 pb-4">
      {/* 1. PAGE HEADER */}
      <header className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-[#102A43] dark:text-white">
            {locale === 'bn' ? 'সমস্যা' : 'Problems'}
          </h1>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSearchOpen((prev) => !prev)}
              aria-label={locale === 'bn' ? 'সমস্যা খুঁজুন' : 'Search problems'}
              aria-expanded={searchOpen}
              className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border transition-colors ${
                searchOpen || searchQuery.trim()
                  ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-blue-400'
                  : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white hover:border-[#2563EB]'
              }`}
            >
              <Search className="w-5 h-5" />
            </button>

            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                aria-label={locale === 'bn' ? 'নোটিফিকেশন' : 'Notifications'}
                className="relative min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white hover:border-[#2563EB]"
              >
                <Bell className="w-5 h-5" />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifs > 9 ? '9+' : unreadNotifs}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>

        {/* 2. SHORT INTRODUCTION */}
        <p className="text-sm text-[#526077] dark:text-[#9FB3C8]">
          {locale === 'bn'
            ? 'আপনার এলাকার সমস্যা খুঁজুন এবং সমাধানে অংশ নিন।'
            : 'Find local issues in your area and help solve them.'}
        </p>

        {/* Expandable Compact Search Input */}
        {searchOpen && (
          <div className="pt-1">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-[#526077] absolute left-3.5 pointer-events-none" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                autoFocus
                placeholder={
                  locale === 'bn'
                    ? 'শিরোনাম, এলাকা বা বিভাগ দিয়ে খুঁজুন...'
                    : 'Search by title, area, or category...'
                }
                className="w-full min-h-[44px] pl-10 pr-10 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white focus:outline-none focus:border-[#2563EB]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={locale === 'bn' ? 'খোঁজা মুছুন' : 'Clear search'}
                  className="absolute right-2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[#526077] hover:text-[#102A43] dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* 3. PROMINENT PROBLEM REPORTING BANNER */}
      <section className="rounded-2xl bg-[#2563EB] text-white p-5 sm:p-6 shadow-sm space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-bold leading-snug">
            {locale === 'bn' ? 'আপনার এলাকায় কোনো সমস্যা?' : 'Facing an issue in your area?'}
          </h2>
          <p className="text-sm text-blue-100">
            {locale === 'bn'
              ? 'সমস্যাটি জানান, সবাইকে সচেতন করুন।'
              : 'Report the issue and raise awareness in your community.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenComposer}
          className="w-full sm:w-auto min-h-[48px] px-6 py-3 rounded-xl bg-white text-[#2563EB] font-bold text-sm sm:text-base hover:bg-blue-50 active:scale-[0.99] transition-all inline-flex items-center justify-center gap-2 shadow-xs"
        >
          <span>{locale === 'bn' ? '＋ সমস্যা জানান' : '＋ Report a Problem'}</span>
        </button>
      </section>

      {/* 4. FIVE MAIN PROBLEM CATEGORIES OR DEDICATED CATEGORY VIEW */}
      {activeCategoryDef ? (
        <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('ALL');
                setSelectedSubcategory('ALL');
              }}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 -ml-2 rounded-xl text-sm font-semibold text-[#2563EB] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{locale === 'bn' ? 'সব সমস্যায় ফিরুন' : 'Back to All Problems'}</span>
            </button>

            <button
              type="button"
              onClick={handleOpenComposer}
              className="min-h-[40px] px-3.5 py-2 text-xs font-bold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700"
            >
              {locale === 'bn' ? '＋ এই বিভাগে জানান' : '＋ Report Here'}
            </button>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-2xl" aria-hidden="true">
              {activeCategoryDef.icon}
            </span>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[#102A43] dark:text-white">
                {locale === 'bn' ? activeCategoryDef.labelBn : activeCategoryDef.labelEn}
              </h2>
              <p className="text-xs text-[#526077] dark:text-[#9FB3C8] tabular-nums">
                {locale === 'bn'
                  ? `${problems.length}টি প্রতিবেদন পাওয়া গেছে`
                  : `${problems.length} matching report${problems.length === 1 ? '' : 's'}`}
              </p>
            </div>
          </div>

          {/* 10 Subcategories Scrollable Selector */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedSubcategory('ALL')}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                selectedSubcategory === 'ALL'
                  ? 'bg-[#102A43] text-white dark:bg-[#2563EB]'
                  : 'bg-[#F8FAFC] dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] border border-slate-200 dark:border-[#243B53]'
              }`}
            >
              {locale === 'bn' ? 'সব উপ-বিভাগ' : 'All Subcategories'}
            </button>
            {activeCategoryDef.subcategories.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setSelectedSubcategory(sub.id)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  selectedSubcategory === sub.id
                    ? 'bg-[#102A43] text-white dark:bg-[#2563EB]'
                    : 'bg-[#F8FAFC] dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] border border-slate-200 dark:border-[#243B53]'
                }`}
              >
                {locale === 'bn' ? sub.labelBn : sub.labelEn}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-[#102A43] dark:text-white">
            {locale === 'bn' ? 'মূল বিভাগসমূহ' : 'Main Categories'}
          </h2>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3">
            {PROBLEM_CATEGORIES.map((cat, idx) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleSelectCategory(cat.id)}
                className={`min-h-[76px] p-3.5 rounded-2xl border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] hover:border-[#2563EB] active:scale-[0.99] transition-all text-left flex ${
                  idx === 4
                    ? 'col-span-2 lg:col-span-1 flex-row lg:flex-col items-center lg:items-start gap-3 lg:gap-2'
                    : 'flex-col items-start justify-between gap-2'
                }`}
              >
                <span className="text-xl leading-none" aria-hidden="true">
                  {cat.icon}
                </span>
                <span className="text-xs sm:text-sm font-semibold text-[#102A43] dark:text-white leading-snug">
                  {locale === 'bn' ? cat.labelBn : cat.labelEn}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 5. RECENT PROBLEMS SECTION & OPTIONAL COMPACT STATUS FILTERS */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold text-[#102A43] dark:text-white">
            {activeCategoryDef
              ? locale === 'bn'
                ? 'এই বিভাগের সমস্যাসমূহ'
                : 'Category Reports'
              : locale === 'bn'
              ? 'সাম্প্রতিক সমস্যা'
              : 'Recent Problems'}
          </h2>

          <button
            type="button"
            onClick={handleResetToAll}
            className="min-h-[36px] px-2 text-xs sm:text-sm font-semibold text-[#2563EB] dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            {locale === 'bn' ? 'সব দেখুন →' : 'See All →'}
          </button>
        </div>

        {/* Compact Optional Status Filters */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {statusFilters.map((st) => {
            const active = selectedStatus === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setSelectedStatus(st.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-white dark:bg-[#102A43] text-[#526077] dark:text-[#9FB3C8] border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]'
                }`}
              >
                {st.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* 6. PROBLEM REPORT CARDS */}
      <section className="space-y-3.5">
        {loadingList ? (
          <div className="space-y-3">
            {[1, 2, 3].map((sk) => (
              <div
                key={sk}
                className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl p-4 sm:p-5 space-y-3 animate-pulse"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-[#243B53]" />
                  <div className="space-y-1.5 flex-1">
                    <div className="h-3.5 w-32 bg-slate-200 dark:bg-[#243B53] rounded" />
                    <div className="h-3 w-20 bg-slate-100 dark:bg-[#163452] rounded" />
                  </div>
                </div>
                <div className="h-4 w-3/4 bg-slate-200 dark:bg-[#243B53] rounded" />
                <div className="h-3 w-full bg-slate-100 dark:bg-[#163452] rounded" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl p-6 text-center space-y-3">
            <AlertTriangle className="w-7 h-7 mx-auto text-amber-500" />
            <p className="text-sm font-medium text-[#102A43] dark:text-white">{loadError}</p>
            <button
              type="button"
              onClick={() => void fetchProblems()}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{locale === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}</span>
            </button>
          </div>
        ) : visibleProblems.length === 0 ? (
          <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl p-8 text-center space-y-3">
            <AlertTriangle className="w-7 h-7 mx-auto text-amber-500" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#102A43] dark:text-white">
                {locale === 'bn' ? 'কোনো সমস্যা পাওয়া যায়নি' : 'No problem reports found'}
              </h3>
              <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                {locale === 'bn'
                  ? 'অনুসন্ধান বা ফিল্টার পরিবর্তন করুন অথবা নতুন সমস্যা জানান।'
                  : 'Try another filter or be the first to report an issue here.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-1">
              {(selectedCategory !== 'ALL' || selectedStatus !== 'ALL' || searchQuery.trim()) && (
                <button
                  type="button"
                  onClick={handleResetToAll}
                  className="min-h-[42px] px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#243B53]"
                >
                  {locale === 'bn' ? 'সব দেখুন' : 'Reset'}
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenComposer}
                className="min-h-[42px] px-4 py-2 text-xs font-bold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700"
              >
                {locale === 'bn' ? '＋ সমস্যা জানান' : '＋ Report a Problem'}
              </button>
            </div>
          </div>
        ) : (
          visibleProblems.map((prob) => {
            const normalizedStatus = normalizeProblemStatus(
              prob.problemStatus,
              prob.resolutionStatus,
              prob.verificationStatus,
            );
            const statusLabel = PROBLEM_STATUS_LABELS[normalizedStatus]?.[locale] ?? normalizedStatus;
            const isSensitiveLocked = Boolean(prob.isSensitive && !revealedSensitiveIds[prob.id]);
            const isAnonymousHidden = Boolean(prob.identityProtected && !prob.isAuthorViewer);
            const needsAttachmentAuth = prob.visibility !== 'PUBLIC' || Boolean(prob.problemIsDraft);

            const firstAttachment =
              prob.problemAttachments && prob.problemAttachments.length > 0
                ? prob.problemAttachments[0]
                : prob.mediaUrls && prob.mediaUrls.length > 0
                ? {
                    url: prob.mediaUrls[0],
                    type: 'image' as const,
                    name: prob.title,
                    mimeType: 'image/jpeg',
                    sizeBytes: 0,
                  }
                : null;

            const reactionCounts = prob.reactionCounts ?? {};
            const totalReactions =
              Object.values(reactionCounts).reduce((sum, n) => sum + (Number(n) || 0), 0) ||
              prob.endorsementCount ||
              0;

            const statusColor =
              normalizedStatus === 'RESOLVED'
                ? 'text-emerald-600 dark:text-emerald-400'
                : normalizedStatus === 'VERIFIED' || normalizedStatus === 'IN_PROGRESS'
                ? 'text-[#2563EB] dark:text-blue-400'
                : normalizedStatus === 'REJECTED'
                ? 'text-red-600 dark:text-red-400'
                : 'text-amber-600 dark:text-amber-400';

            return (
              <article
                key={prob.id}
                className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xs hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
              >
                {/* Reporter Header + Subtle Status Label */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isAnonymousHidden ? (
                      <div className="w-9 h-9 rounded-full bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/40 flex items-center justify-center shrink-0">
                        <Lock className="w-4 h-4 text-[#12B8A6]" />
                      </div>
                    ) : prob.authorAvatarUrl ? (
                      <img
                        src={prob.authorAvatarUrl}
                        alt={prob.actorDisplayName}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-[#243B53] shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-400 font-bold text-xs flex items-center justify-center shrink-0">
                        {(prob.actorDisplayName || 'S').slice(0, 1).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-xs sm:text-sm font-bold text-[#102A43] dark:text-white truncate">
                        {isAnonymousHidden ? (
                          <span className="truncate">
                            {locale === 'bn' ? 'সুরক্ষিত প্রতিবেদক' : 'Protected Reporter'}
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
                      <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] tabular-nums">
                        {formatRelativePostTime(prob.createdAt, locale)}
                      </div>
                    </div>
                  </div>

                  {/* Subtle Unboxed Status Label (Zero-Pill) */}
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${statusColor}`}
                  >
                    {normalizedStatus === 'RESOLVED' || normalizedStatus === 'VERIFIED' ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Clock className="w-3.5 h-3.5" />
                    )}
                    <span>{statusLabel}</span>
                  </span>
                </div>

                {/* Clickable Main Card Content -> Opens ProblemDetailModal */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedProblemId(prob.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedProblemId(prob.id);
                    }
                  }}
                  className="space-y-2 text-left cursor-pointer focus:outline-none"
                >
                  <h3 className="text-base font-bold text-[#102A43] dark:text-white leading-snug hover:text-[#2563EB] dark:hover:text-blue-400">
                    {prob.title}
                  </h3>

                  {/* Unboxed Metadata Line (Zero-Pill Rule) */}
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#526077] dark:text-[#9FB3C8]">
                    <span className="font-medium text-[#102A43] dark:text-slate-200">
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
                          <MapPin className="w-3 h-3 text-[#2563EB] shrink-0" />
                          <span>{prob.problemLocation}</span>
                        </span>
                      </>
                    )}
                  </div>

                  {isSensitiveLocked ? (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] flex flex-wrap items-center justify-between gap-2 text-xs text-[#526077] dark:text-[#9FB3C8]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Shield className="w-4 h-4 text-amber-500 shrink-0" />
                        <span>
                          {locale === 'bn'
                            ? 'সংবেদনশীল প্রতিবেদন — দেখতে ট্যাপ করুন'
                            : 'Sensitive report — tap to reveal'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedSensitiveIds((prev) => ({ ...prev, [prob.id]: true }))
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] font-semibold text-[#102A43] dark:text-white"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{locale === 'bn' ? 'দেখুন' : 'View'}</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm text-[#172B4D] dark:text-slate-200 line-clamp-3 leading-relaxed">
                        {prob.body}
                      </p>

                      {firstAttachment && (
                        <div className="pt-1">
                          {firstAttachment.type === 'image' ? (
                            <img
                              src={withProblemAttachmentToken(
                                firstAttachment.url,
                                authToken,
                                needsAttachmentAuth,
                              )}
                              alt={prob.title}
                              referrerPolicy="no-referrer"
                              className="w-full max-h-56 object-cover rounded-xl border border-slate-200 dark:border-[#243B53]"
                            />
                          ) : firstAttachment.type === 'video' ? (
                            <div className="flex items-center gap-2 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] text-xs font-medium text-[#102A43] dark:text-slate-200">
                              <Film className="w-4 h-4 text-[#2563EB] shrink-0" />
                              <span className="truncate">{firstAttachment.name}</span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] text-xs font-medium text-[#102A43] dark:text-slate-200">
                              <FileText className="w-4 h-4 text-[#12B8A6] shrink-0" />
                              <span className="truncate">{firstAttachment.name}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Card Footer Actions */}
                <div className="pt-2.5 border-t border-slate-100 dark:border-[#243B53] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-0.5 sm:gap-1">
                    <PostLikeReactionButton
                      iconOnly
                      myReaction={data.account?.myReactions?.[prob.id]}
                      locale={locale}
                      onReact={(reactionType) => handleReact(prob.id, reactionType)}
                    />

                    <button
                      type="button"
                      onClick={() => setSelectedProblemId(prob.id)}
                      aria-label={locale === 'bn' ? 'মন্তব্য ও বিস্তারিত' : 'Comments and details'}
                      className="inline-flex items-center gap-1 px-2 min-h-[38px] rounded-lg text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452] hover:text-[#2563EB] tabular-nums"
                    >
                      <MessageSquare className="w-4 h-4" />
                      {prob.commentCount > 0 && (
                        <span className="font-semibold">{prob.commentCount}</span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (!isSignedIn) return onRequireSignIn();
                        setSharingPost(prob);
                      }}
                      aria-label={locale === 'bn' ? 'শেয়ার করুন' : 'Share'}
                      className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] rounded-lg text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452] hover:text-[#2563EB]"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>

                    {/* Always keep Report option visible on cards, even when status is RESOLVED */}
                    <button
                      type="button"
                      onClick={() => {
                        if (!isSignedIn) return onRequireSignIn();
                        setReportingPost(prob);
                      }}
                      aria-label={
                        normalizedStatus === 'RESOLVED'
                          ? locale === 'bn'
                            ? 'সমাধান হলেও রিপোর্ট করুন'
                            : 'Report resolved issue'
                          : locale === 'bn'
                          ? 'রিপোর্ট করুন'
                          : 'Report'
                      }
                      title={
                        normalizedStatus === 'RESOLVED'
                          ? locale === 'bn'
                            ? 'সমাধান না হলে বা সমস্যা থাকলে রিপোর্ট করুন'
                            : 'Report if still unresolved or inaccurate'
                          : locale === 'bn'
                          ? 'রিপোর্ট করুন'
                          : 'Report'
                      }
                      className="inline-flex items-center gap-1 px-2 min-h-[38px] rounded-lg text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452] hover:text-amber-600"
                    >
                      <Flag className="w-4 h-4" />
                      {normalizedStatus === 'RESOLVED' && (
                        <span className="font-medium">
                          {locale === 'bn' ? 'রিপোর্ট' : 'Report'}
                        </span>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-2.5 tabular-nums">
                    {((prob.problemConfirmCount ?? 0) > 0 ||
                      prob.verificationStatus !== 'UNVERIFIED') && (
                      <button
                        type="button"
                        onClick={() => setSelectedProblemId(prob.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#12B8A6]"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>
                          {(prob.problemConfirmCount ?? 0) > 0
                            ? locale === 'bn'
                              ? `${prob.problemConfirmCount} যাচাই`
                              : `${prob.problemConfirmCount} verified`
                            : locale === 'bn'
                            ? 'যাচাইকৃত'
                            : 'Verified'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedProblemId(prob.id)}
                      className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8] hover:text-[#2563EB]"
                    >
                      {totalReactions > 0
                        ? locale === 'bn'
                          ? `${totalReactions}টি সমর্থন`
                          : `${totalReactions} support`
                        : locale === 'bn'
                        ? 'বিস্তারিত'
                        : 'Details'}
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Problem Composer Modal */}
      <ProblemComposerModal
        open={composerOpen}
        locale={locale}
        activeActor={activeActor}
        isSignedIn={isSignedIn}
        initialCategory={
          composerPrefill?.category ??
          (selectedCategory !== 'ALL' ? selectedCategory : undefined)
        }
        initialSubcategory={
          composerPrefill?.subcategory ??
          (selectedSubcategory !== 'ALL' ? selectedSubcategory : undefined)
        }
        initialPrefill={composerPrefill}
        onClose={() => {
          setComposerOpen(false);
          setComposerPrefill(null);
        }}
        onRequireSignIn={onRequireSignIn}
        onPublished={async () => {
          await onRefresh();
          await fetchProblems();
        }}
        onToast={onToast}
      />

      {/* Problem Details Modal */}
      <ProblemDetailModal
        problemId={selectedProblemId}
        initialProblem={selectedProblemInitial}
        locale={locale}
        activeActor={activeActor}
        viewerAvatarUrl={data.account?.personalProfile?.avatarUrl}
        isSignedIn={isSignedIn}
        myReaction={
          selectedProblemId ? data.account?.myReactions?.[selectedProblemId] : undefined
        }
        onClose={() => setSelectedProblemId(null)}
        onRequireSignIn={onRequireSignIn}
        onOpenProfile={onOpenProfile}
        onShare={(post) => {
          if (!isSignedIn) return onRequireSignIn();
          setSharingPost(post);
        }}
        onReport={(post) => {
          if (!isSignedIn) return onRequireSignIn();
          setReportingPost(post);
        }}
        onReReport={handleReReportProblem}
        onUpdated={async () => {
          await onRefresh();
          await fetchProblems();
        }}
        onToast={onToast}
      />

      <SharePostModal
        post={sharingPost}
        data={data}
        locale={locale}
        activeActor={activeActor}
        isSignedIn={isSignedIn}
        onClose={() => setSharingPost(null)}
        onRequireSignIn={onRequireSignIn}
        onRefresh={async () => {
          await onRefresh();
          await fetchProblems();
        }}
        onToast={onToast}
      />

      <ReportPostModal
        post={reportingPost}
        locale={locale}
        activeActor={activeActor}
        currentUserId={currentUserId}
        isSignedIn={isSignedIn}
        onClose={() => setReportingPost(null)}
        onRequireSignIn={onRequireSignIn}
        onPostHidden={() => {
          setSelectedProblemId(null);
          void fetchProblems();
        }}
        onRefresh={async () => {
          await onRefresh();
          await fetchProblems();
        }}
        onToast={onToast}
      />
    </div>
  );
}
