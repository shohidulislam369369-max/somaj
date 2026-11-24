import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Compass,
  ExternalLink,
  Flag,
  Globe,
  GraduationCap,
  Layers,
  Lock,
  MapPin,
  MessageCircle,
  Newspaper,
  Search,
  ShoppingBag,
  Star,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { VerifiedBadge } from './VerifiedBadge.tsx';
import { formatRelativePostTime } from '../lib/time.ts';
import {
  ActiveActor,
  ActorType,
  BootstrapPayload,
  GlobalSearchPerson,
  GlobalSearchResult,
  Locale,
  MarketplaceListing,
  PageItem,
  PostItem,
  ReactionType,
  WorldItem,
} from '../types/somaj.ts';
import { ExpandablePostText } from './ExpandablePostText.tsx';
import { GiftPostModal, PostGiftsListModal } from './GiftPostModal.tsx';
import { PostCommentsSection } from './PostCommentsSection.tsx';
import { PostActionBar } from './PostReactions.tsx';
import { PostSharesModal } from './PostSharesModal.tsx';
import { ReportPostModal } from './ReportPostModal.tsx';
import { SharedPostEmbed } from './SharedPostEmbed.tsx';
import { SharePostModal } from './SharePostModal.tsx';

export type SearchFilterTab =
  | 'all'
  | 'people'
  | 'products'
  | 'posts'
  | 'pages'
  | 'communities'
  | 'problems';

interface SearchResultsViewProps {
  query: string;
  data: BootstrapPayload;
  locale: Locale;
  activeActor: ActiveActor | null;
  currentUserId: number | null;
  isSignedIn: boolean;
  onRefresh: () => Promise<void>;
  onRequireSignIn: () => void;
  onOpenProfile: (actorType: ActorType, actorId: number) => void;
  onOpenCommunity: (slug: string) => void;
  onOpenPage: (slug: string) => void;
  onOpenListing?: (listing: MarketplaceListing) => void;
  onOpenWallet?: () => void;
  onMessageUser: (targetUserId: number) => void;
  onNavigate: (view: 'feed' | 'problems' | 'marketplace') => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function SearchResultsView({
  query,
  data,
  locale,
  activeActor,
  currentUserId,
  isSignedIn,
  onRefresh,
  onRequireSignIn,
  onOpenProfile,
  onOpenCommunity,
  onOpenPage,
  onOpenListing,
  onOpenWallet,
  onMessageUser,
  onNavigate,
  onToast,
}: SearchResultsViewProps) {
  const [filterTab, setFilterTab] = useState<SearchFilterTab>('all');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<GlobalSearchResult | null>(null);
  const [openCommentsPostId, setOpenCommentsPostId] = useState<number | null>(null);
  const [sharingPost, setSharingPost] = useState<PostItem | null>(null);
  const [reportingPost, setReportingPost] = useState<PostItem | null>(null);
  const [viewingSharesPostId, setViewingSharesPostId] = useState<number | null>(null);
  const [giftingPost, setGiftingPost] = useState<PostItem | null>(null);
  const [viewingGiftsPostId, setViewingGiftsPostId] = useState<number | null>(null);

  const runSearch = useCallback(async () => {
    const clean = query.trim();
    if (!clean) {
      setResults(null);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<GlobalSearchResult>(
        `/search?q=${encodeURIComponent(clean)}`,
        { actor: activeActor, locale },
      );
      setResults(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Search failed', 'error');
    } finally {
      setLoading(false);
    }
  }, [query, activeActor, locale, onToast]);

  useEffect(() => {
    void runSearch();
  }, [runSearch]);

  const handleToggleConnect = async (person: GlobalSearchPerson) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ status: string }>('/profiles/connect', {
        method: 'POST',
        body: { targetUserId: person.userId, action: 'TOGGLE' },
        actor: activeActor,
        locale,
      });
      const connected = res.status === 'CONNECTED';
      setResults((prev) =>
        prev
          ? {
              ...prev,
              people: prev.people.map((p) =>
                p.id === person.id ? { ...p, isConnected: connected } : p,
              ),
            }
          : prev,
      );
      onToast(
        connected
          ? locale === 'bn'
            ? `${person.displayName}-এর সাথে যুক্ত হয়েছেন`
            : `Connected with ${person.displayName}`
          : locale === 'bn'
          ? 'কানেকশন সরানো হয়েছে'
          : 'Connection removed',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const handleToggleFollowPerson = async (person: GlobalSearchPerson) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ isFollowing: boolean }>('/profiles/follow', {
        method: 'POST',
        body: { targetActorType: 'PERSONAL', targetActorId: person.id },
        actor: activeActor,
        locale,
      });
      setResults((prev) =>
        prev
          ? {
              ...prev,
              people: prev.people.map((p) =>
                p.id === person.id
                  ? {
                      ...p,
                      isFollowing: res.isFollowing,
                      followerCount: Math.max(
                        0,
                        p.followerCount + (res.isFollowing ? 1 : -1),
                      ),
                    }
                  : p,
              ),
            }
          : prev,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Follow failed', 'error');
    }
  };

  const handleToggleJoinCommunity = async (community: WorldItem) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ joined: boolean }>(`/communities/${community.id}/join`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      setResults((prev) =>
        prev
          ? {
              ...prev,
              communities: prev.communities.map((c) =>
                c.id === community.id
                  ? {
                      ...c,
                      isJoined: res.joined,
                      memberCount: Math.max(0, c.memberCount + (res.joined ? 1 : -1)),
                    }
                  : c,
              ),
            }
          : prev,
      );
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const handleToggleFollowPage = async (page: PageItem) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ isFollowing: boolean }>(`/pages/${page.id}/follow`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      setResults((prev) =>
        prev
          ? {
              ...prev,
              pages: prev.pages.map((pg) =>
                pg.id === page.id
                  ? {
                      ...pg,
                      isFollowing: res.isFollowing,
                      followerCount: Math.max(
                        0,
                        pg.followerCount + (res.isFollowing ? 1 : -1),
                      ),
                    }
                  : pg,
              ),
            }
          : prev,
      );
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Follow failed', 'error');
    }
  };

  const handleReactPost = async (postId: number, reactionType: ReactionType) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ post: PostItem }>(`/posts/${postId}/react`, {
        method: 'POST',
        body: { reactionType },
        actor: activeActor,
        locale,
      });
      setResults((prev) =>
        prev
          ? {
              ...prev,
              posts: prev.posts.map((p) => (p.id === postId ? res.post : p)),
            }
          : prev,
      );
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reaction failed', 'error');
    }
  };

  const peopleByUserId = React.useMemo(() => {
    const map = new Map<number, { avatarUrl: string; verified: boolean }>();
    for (const p of data.publicPeople ?? []) {
      map.set(p.userId, { avatarUrl: p.avatarUrl, verified: p.verified });
    }
    return map;
  }, [data.publicPeople]);

  const rawCounts = results?.counts ?? {
    all: 0,
    people: 0,
    products: 0,
    posts: 0,
    pages: 0,
    communities: 0,
    problems: 0,
    ideas: 0,
  };

  const productCount = rawCounts.products ?? results?.products?.length ?? 0;

  const counts = {
    ...rawCounts,
    products: productCount,
    all:
      rawCounts.people +
      productCount +
      rawCounts.posts +
      rawCounts.pages +
      rawCounts.communities +
      rawCounts.problems,
  };

  const tabs: Array<{
    id: SearchFilterTab;
    label: string;
    count: number;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'all', label: locale === 'bn' ? 'সব ফলাফল' : 'All', count: counts.all, icon: Layers },
    { id: 'people', label: locale === 'bn' ? 'মানুষ' : 'People', count: counts.people, icon: Users },
    {
      id: 'products',
      label: locale === 'bn' ? 'মার্কেটপ্লেস পণ্য' : 'Products',
      count: counts.products,
      icon: ShoppingBag,
    },
    { id: 'posts', label: locale === 'bn' ? 'পোস্ট' : 'Posts', count: counts.posts, icon: Newspaper },
    { id: 'pages', label: locale === 'bn' ? 'পেজ' : 'Pages', count: counts.pages, icon: Flag },
    {
      id: 'communities',
      label: locale === 'bn' ? 'কমিউনিটি' : 'Communities',
      count: counts.communities,
      icon: Compass,
    },
    {
      id: 'problems',
      label: locale === 'bn' ? 'সমস্যা' : 'Problems',
      count: counts.problems,
      icon: AlertTriangle,
    },
  ];

  const showSection = (tab: SearchFilterTab, itemCount: number) =>
    itemCount > 0 && (filterTab === 'all' || filterTab === tab);

  const visibleEmpty =
    !loading &&
    results &&
    (filterTab === 'all' ? counts.all === 0 : counts[filterTab] === 0);

  return (
    <div className="space-y-4">
      {/* Facebook-style Mobile Horizontal Filter Tabs */}
      <div className="md:hidden bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-3 space-y-2.5">
        <div className="text-sm font-bold text-[#102A43] dark:text-white truncate">
          {locale === 'bn' ? `"${query}"-এর সার্চ ফলাফল` : `Search results for "${query}"`}
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#F0F2F5] dark:bg-[#0B192C] text-[#172B4D] dark:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                <span className="opacity-75 font-mono-tabular">({tab.count})</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-5 items-start">
        {/* Facebook-style Left Filter Sidebar (Desktop) */}
        <aside className="hidden md:block w-64 shrink-0 bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-3.5 space-y-3 sticky top-20 shadow-2xs">
          <div className="px-2 pb-2 border-b border-slate-100 dark:border-[#243B53]">
            <h1 className="text-base font-extrabold text-[#102A43] dark:text-white">
              {locale === 'bn' ? 'সার্চ ফলাফল' : 'Search results'}
            </h1>
            <p className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate mt-0.5">
              “{query}”
            </p>
          </div>

          <div className="space-y-1">
            <div className="px-2 text-[11px] font-bold uppercase tracking-wider text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn' ? 'ফিল্টার' : 'Filters'}
            </div>
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-sm transition-colors ${
                    active
                      ? 'bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#2563EB] dark:text-white font-semibold'
                      : 'text-[#172B4D] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#163452]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <span
                      className={`w-8 h-8 rounded-full flex items-center justify-center ${
                        active
                          ? 'bg-[#2563EB] text-white dark:bg-white/20'
                          : 'bg-[#F0F2F5] dark:bg-[#0B192C] text-[#102A43] dark:text-slate-200'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <span>{tab.label}</span>
                  </span>
                  <span className="text-xs font-mono-tabular opacity-75">{tab.count}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Facebook-Style Search Stream */}
        <div className="flex-1 min-w-0 w-full space-y-5">
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-3 animate-pulse"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-slate-200 dark:bg-[#243B53]" />
                    <div className="space-y-2 flex-1">
                      <div className="h-4 w-44 bg-slate-200 dark:bg-[#243B53] rounded" />
                      <div className="h-3 w-28 bg-slate-100 dark:bg-[#0B192C] rounded" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : visibleEmpty ? (
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-[#0B192C] flex items-center justify-center mx-auto text-[#526077]">
                <Search className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                {locale === 'bn'
                  ? `"${query}"-এর জন্য কোনো ফলাফল পাওয়া যায়নি`
                  : `No results found for "${query}"`}
              </h2>
              <p className="text-xs sm:text-sm text-[#526077] dark:text-[#9FB3C8] max-w-md mx-auto">
                {locale === 'bn'
                  ? 'ভিন্ন কোনো শব্দ দিয়ে চেষ্টা করুন অথবা পাশের ফিল্টার পরিবর্তন করে দেখুন।'
                  : 'Try searching with different keywords or switch to All results.'}
              </p>
              {filterTab !== 'all' && (
                <button
                  type="button"
                  onClick={() => setFilterTab('all')}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                >
                  {locale === 'bn' ? 'সব ফলাফল দেখুন' : 'Show All Results'}
                </button>
              )}
            </div>
          ) : (
            <>
              {/* People Results */}
              {results && showSection('people', results.people.length) && (
                <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 sm:p-5 space-y-4 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                      {locale === 'bn' ? 'মানুষ' : 'People'}
                    </h2>
                    {filterTab === 'all' && results.people.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setFilterTab('people')}
                        className="text-xs font-semibold text-[#2563EB] hover:underline"
                      >
                        {locale === 'bn' ? 'সব দেখুন' : 'See all'}
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                    {(filterTab === 'all' ? results.people.slice(0, 4) : results.people).map(
                      (person) => {
                        const isSelf = currentUserId !== null && person.userId === currentUserId;
                        return (
                          <div
                            key={person.id}
                            className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <button
                              type="button"
                              onClick={() => onOpenProfile('PERSONAL', person.id)}
                              className="flex items-start gap-3.5 min-w-0 text-left group"
                            >
                              <div className="w-14 h-14 rounded-full overflow-hidden bg-[#102A43] text-white font-bold text-lg flex items-center justify-center shrink-0 ring-2 ring-slate-100 dark:ring-[#243B53] group-hover:ring-[#2563EB] transition-all">
                                {person.avatarUrl ? (
                                  <img
                                    src={person.avatarUrl}
                                    alt={person.displayName}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  person.displayName.charAt(0).toUpperCase()
                                )}
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 text-sm sm:text-[15px] font-bold text-[#102A43] dark:text-white group-hover:underline">
                                  <span className="truncate">{person.displayName}</span>
                                  {person.verified && (
                                    <VerifiedBadge size="sm" locale={locale} />
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#526077] dark:text-[#9FB3C8]">
                                  {person.workplace && (
                                    <span className="inline-flex items-center gap-1">
                                      <Briefcase className="w-3 h-3" />
                                      {person.workplace}
                                    </span>
                                  )}
                                  {person.education && (
                                    <span className="inline-flex items-center gap-1">
                                      <GraduationCap className="w-3 h-3" />
                                      {person.education}
                                    </span>
                                  )}
                                  {person.location && (
                                    <span className="inline-flex items-center gap-1">
                                      <MapPin className="w-3 h-3" />
                                      {person.location}
                                    </span>
                                  )}
                                </div>
                                {person.bio && (
                                  <p className="text-xs text-[#526077] dark:text-[#9FB3C8] line-clamp-1 pt-0.5">
                                    {person.bio}
                                  </p>
                                )}
                              </div>
                            </button>

                            {!isSelf && (
                              <div className="flex items-center gap-2 shrink-0 pl-16 sm:pl-0">
                                <button
                                  type="button"
                                  onClick={() => void handleToggleConnect(person)}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                                    person.isConnected
                                      ? 'bg-slate-100 dark:bg-[#0B192C] text-[#102A43] dark:text-white border border-slate-200 dark:border-[#243B53]'
                                      : 'bg-[#2563EB]/10 text-[#2563EB] hover:bg-[#2563EB]/20'
                                  }`}
                                >
                                  {person.isConnected ? (
                                    <>
                                      <UserCheck className="w-3.5 h-3.5" />
                                      {locale === 'bn' ? 'যুক্ত আছেন' : 'Connected'}
                                    </>
                                  ) : (
                                    <>
                                      <UserPlus className="w-3.5 h-3.5" />
                                      {locale === 'bn' ? 'কানেক্ট' : 'Connect'}
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleFollowPerson(person)}
                                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                                    person.isFollowing
                                      ? 'border-[#12B8A6] text-[#12B8A6]'
                                      : 'border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-[#163452]'
                                  }`}
                                >
                                  {person.isFollowing
                                    ? locale === 'bn'
                                      ? 'ফলোয়িং'
                                      : 'Following'
                                    : locale === 'bn'
                                    ? 'ফলো'
                                    : 'Follow'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onMessageUser(person.userId)}
                                  aria-label={`Message ${person.displayName}`}
                                  className="p-2 rounded-lg bg-[#F0F2F5] dark:bg-[#0B192C] text-[#102A43] dark:text-white hover:bg-slate-200 dark:hover:bg-[#163452]"
                                >
                                  <MessageCircle className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      },
                    )}
                  </div>
                </section>
              )}

              {/* Marketplace Products Results */}
              {results && showSection('products', results.products?.length ?? 0) && (
                <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 sm:p-5 space-y-4 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-[#102A43] dark:text-white flex items-center gap-2">
                      <ShoppingBag className="w-4 h-4 text-[#2563EB]" />
                      <span>{locale === 'bn' ? 'মার্কেটপ্লেস পণ্য' : 'Marketplace Products'}</span>
                    </h2>
                    {filterTab === 'all' && (results.products?.length ?? 0) > 4 ? (
                      <button
                        type="button"
                        onClick={() => setFilterTab('products')}
                        className="text-xs font-semibold text-[#2563EB] hover:underline"
                      >
                        {locale === 'bn' ? 'সব দেখুন' : 'See all'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onNavigate('marketplace')}
                        className="text-xs font-semibold text-[#2563EB] hover:underline"
                      >
                        {locale === 'bn' ? 'মার্কেটপ্লেসে যান' : 'Open Marketplace'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {(filterTab === 'all'
                      ? (results.products ?? []).slice(0, 4)
                      : results.products ?? []
                    ).map((prod) => {
                      const img = prod.imageUrl || prod.mediaUrls?.[0] || '';
                      const finalPrice =
                        typeof prod.finalPriceBdt === 'number'
                          ? prod.finalPriceBdt
                          : prod.priceBdt;
                      const discount = Math.max(0, Number(prod.discountPercent ?? 0));
                      return (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => {
                            if (onOpenListing) {
                              onOpenListing(prod);
                            } else {
                              onNavigate('marketplace');
                            }
                          }}
                          className="text-left group bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] rounded-xl overflow-hidden flex items-stretch gap-3 p-3 transition-colors"
                        >
                          <div className="w-24 h-24 rounded-lg overflow-hidden bg-slate-200 dark:bg-[#102A43] shrink-0 flex items-center justify-center">
                            {img ? (
                              <img
                                src={img}
                                alt={prod.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <ShoppingBag className="w-6 h-6 text-[#2563EB]" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1 flex flex-col justify-between gap-1">
                            <div>
                              <div className="flex items-baseline gap-2 flex-wrap">
                                <span className="text-sm font-bold font-mono-tabular text-[#102A43] dark:text-white">
                                  ৳{finalPrice.toLocaleString()}
                                </span>
                                {discount > 0 && (
                                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                    -{discount}%
                                  </span>
                                )}
                                {(prod.reviewCount ?? 0) > 0 && (
                                  <span className="inline-flex items-center gap-0.5 text-[11px] font-mono-tabular text-amber-600 dark:text-amber-400">
                                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                                    {(prod.avgRating ?? 0).toFixed(1)}
                                  </span>
                                )}
                              </div>
                              <h3 className="text-xs sm:text-sm font-semibold text-[#102A43] dark:text-white leading-[1.55] break-words group-hover:text-[#2563EB] mt-0.5">
                                {prod.title}
                              </h3>
                            </div>
                            <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] leading-normal break-words">
                              {prod.sellerName} · {prod.location}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Pages Results */}
              {results && showSection('pages', results.pages.length) && (
                <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 sm:p-5 space-y-4 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                      {locale === 'bn' ? 'পেজসমূহ' : 'Pages'}
                    </h2>
                    {filterTab === 'all' && results.pages.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setFilterTab('pages')}
                        className="text-xs font-semibold text-[#2563EB] hover:underline"
                      >
                        {locale === 'bn' ? 'সব দেখুন' : 'See all'}
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                    {(filterTab === 'all' ? results.pages.slice(0, 3) : results.pages).map((pg) => (
                      <div
                        key={pg.id}
                        className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenPage(pg.slug)}
                          className="flex items-center gap-3 min-w-0 text-left group"
                        >
                          <div className="w-12 h-12 rounded-full overflow-hidden bg-[#102A43] text-white font-bold flex items-center justify-center shrink-0">
                            {pg.avatarUrl ? (
                              <img
                                src={pg.avatarUrl}
                                alt={pg.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              pg.name.charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-sm font-bold text-[#102A43] dark:text-white group-hover:underline">
                              <span className="truncate">{pg.name}</span>
                              {pg.verified && (
                                <VerifiedBadge size="sm" locale={locale} />
                              )}
                            </div>
                            <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                              {pg.category}
                              {pg.location ? ` · ${pg.location}` : ''} · {pg.followerCount}{' '}
                              {locale === 'bn' ? 'ফলোয়ার' : 'followers'}
                            </div>
                            {pg.description && (
                              <p className="text-xs text-[#526077] dark:text-[#9FB3C8] line-clamp-1 mt-0.5">
                                {pg.description}
                              </p>
                            )}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleToggleFollowPage(pg)}
                          className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg shrink-0 transition-colors ${
                            pg.isFollowing
                              ? 'bg-slate-100 dark:bg-[#0B192C] text-[#102A43] dark:text-white border border-slate-200 dark:border-[#243B53]'
                              : 'bg-[#2563EB] text-white hover:bg-blue-700'
                          }`}
                        >
                          {pg.isFollowing
                            ? locale === 'bn'
                              ? 'ফলোয়িং'
                              : 'Following'
                            : locale === 'bn'
                            ? 'ফলো'
                            : 'Follow'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Communities Results */}
              {results && showSection('communities', results.communities.length) && (
                <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 sm:p-5 space-y-4 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                      {locale === 'bn' ? 'কমিউনিটিসমূহ' : 'Communities'}
                    </h2>
                    {filterTab === 'all' && results.communities.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setFilterTab('communities')}
                        className="text-xs font-semibold text-[#2563EB] hover:underline"
                      >
                        {locale === 'bn' ? 'সব দেখুন' : 'See all'}
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                    {(filterTab === 'all'
                      ? results.communities.slice(0, 3)
                      : results.communities
                    ).map((c) => (
                      <div
                        key={c.id}
                        className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenCommunity(c.slug)}
                          className="flex items-center gap-3 min-w-0 text-left group"
                        >
                          <img
                            src={
                              c.coverImage ||
                              '/src/assets/images/world_civic_tech_1794686312657.jpg'
                            }
                            alt={c.name}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-[#243B53]"
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[#102A43] dark:text-white group-hover:underline truncate">
                              {locale === 'bn' && c.nameBn ? c.nameBn : c.name}
                            </div>
                            <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                              {c.category} · {c.memberCount}{' '}
                              {locale === 'bn' ? 'সদস্য' : 'members'}
                            </div>
                            {c.description && (
                              <p className="text-xs text-[#526077] dark:text-[#9FB3C8] line-clamp-1 mt-0.5">
                                {c.description}
                              </p>
                            )}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleToggleJoinCommunity(c)}
                          className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg shrink-0 transition-colors ${
                            c.isJoined
                              ? 'bg-slate-100 dark:bg-[#0B192C] text-[#102A43] dark:text-white border border-slate-200 dark:border-[#243B53]'
                              : 'bg-[#12B8A6] text-white hover:bg-teal-600'
                          }`}
                        >
                          {c.isJoined
                            ? locale === 'bn'
                              ? 'যুক্ত আছেন'
                              : 'Joined'
                            : locale === 'bn'
                            ? 'যুক্ত হন'
                            : 'Join'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Normal Social Posts Results */}
              {results && showSection('posts', results.posts.length) && (
                <section className="space-y-3.5">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                      {locale === 'bn' ? 'পোস্টসমূহ' : 'Posts'}
                    </h2>
                    {filterTab === 'all' && results.posts.length > 3 && (
                      <button
                        type="button"
                        onClick={() => setFilterTab('posts')}
                        className="text-xs font-semibold text-[#2563EB] hover:underline"
                      >
                        {locale === 'bn' ? 'সব পোস্ট দেখুন' : 'See all posts'}
                      </button>
                    )}
                  </div>

                  {(filterTab === 'all' ? results.posts.slice(0, 5) : results.posts).map(
                    (post) => {
                      const authorMeta = peopleByUserId.get(post.authorUserId);
                      const myReaction = data.account?.myReactions?.[post.id];
                      return (
                        <article
                          key={post.id}
                          className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-3 shadow-2xs"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <button
                                type="button"
                                onClick={() => onOpenProfile(post.actorType, post.actorId)}
                                className="w-10 h-10 rounded-full overflow-hidden bg-[#102A43] text-white font-bold flex items-center justify-center shrink-0 text-sm"
                              >
                                {authorMeta?.avatarUrl ? (
                                  <img
                                    src={authorMeta.avatarUrl}
                                    alt={post.actorDisplayName}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  post.actorDisplayName.charAt(0).toUpperCase()
                                )}
                              </button>
                              <div>
                                <div className="flex items-center gap-1.5 text-sm font-bold text-[#102A43] dark:text-white">
                                  <button
                                    type="button"
                                    onClick={() => onOpenProfile(post.actorType, post.actorId)}
                                    className="hover:underline text-left"
                                  >
                                    {post.actorDisplayName}
                                  </button>
                                  {authorMeta?.verified && (
                                    <VerifiedBadge size="sm" locale={locale} />
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 text-xs text-[#526077] dark:text-[#9FB3C8] mt-0.5 tabular-nums">
                                  <span title={new Date(post.createdAt).toLocaleString()}>
                                    {formatRelativePostTime(post.createdAt, locale)}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1">
                                    {post.visibility === 'CONNECTIONS' ? (
                                      <Users className="w-3 h-3" />
                                    ) : post.visibility === 'WORLD_ONLY' ? (
                                      <Lock className="w-3 h-3" />
                                    ) : (
                                      <Globe className="w-3 h-3" />
                                    )}
                                    {post.visibility || 'PUBLIC'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => onNavigate('feed')}
                              className="text-xs font-semibold text-[#2563EB] hover:underline shrink-0"
                            >
                              {locale === 'bn' ? 'ফিডে দেখুন' : 'Open Feed'}
                            </button>
                          </div>

                          {post.body && <ExpandablePostText text={post.body} locale={locale} />}

                          {post.sharedPost && (
                            <SharedPostEmbed
                              sharedPost={post.sharedPost}
                              locale={locale}
                              onOpenProfile={onOpenProfile}
                            />
                          )}

                          {post.sharedLinkUrl && (
                            <a
                              href={post.sharedLinkUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold truncate">
                                  {post.sharedLinkTitle || post.sharedLinkUrl}
                                </div>
                                <div className="text-[11px] text-[#526077] truncate">
                                  {post.sharedLinkUrl}
                                </div>
                              </div>
                              <ExternalLink className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                            </a>
                          )}

                          {post.mediaUrls && post.mediaUrls.length > 0 && (
                            <div
                              className={`grid gap-2 ${
                                post.mediaUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                              }`}
                            >
                              {post.mediaUrls.map((url, idx) => (
                                <img
                                  key={idx}
                                  src={url}
                                  alt={`Post attachment ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className={`w-full rounded-lg object-cover border border-slate-200 dark:border-[#243B53] ${
                                    post.mediaUrls.length === 1 ? 'max-h-80' : 'h-48'
                                  }`}
                                />
                              ))}
                            </div>
                          )}

                          <PostActionBar
                            counts={post.reactionCounts}
                            totalFallback={post.endorsementCount}
                            myReaction={myReaction}
                            commentCount={post.commentCount}
                            shareCount={post.shareCount ?? 0}
                            giftCount={post.giftCount ?? 0}
                            giftTotalBdt={post.giftTotalBdt ?? 0}
                            locale={locale}
                            canGift={post.authorUserId !== currentUserId}
                            onReact={(reactionType) => handleReactPost(post.id, reactionType)}
                            onToggleComments={() =>
                              setOpenCommentsPostId((prev) => (prev === post.id ? null : post.id))
                            }
                            onShare={() => {
                              if (!isSignedIn) return onRequireSignIn();
                              setSharingPost(post);
                            }}
                            onOpenGift={() => {
                              if (!isSignedIn) return onRequireSignIn();
                              setGiftingPost(post);
                            }}
                            onViewShares={() => setViewingSharesPostId(post.id)}
                            onViewGifts={() => setViewingGiftsPostId(post.id)}
                            extraActions={
                              <button
                                type="button"
                                onClick={() => {
                                  if (!isSignedIn) return onRequireSignIn();
                                  setReportingPost(post);
                                }}
                                aria-label={locale === 'bn' ? 'রিপোর্ট করুন' : 'Report post'}
                                title={locale === 'bn' ? 'রিপোর্ট করুন' : 'Report'}
                                className="inline-flex items-center px-2 py-1.5 rounded-lg text-[#526077] dark:text-[#9FB3C8] hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-[#163452]"
                              >
                                <Flag className="w-4 h-4" />
                              </button>
                            }
                          />

                          {openCommentsPostId === post.id && (
                            <PostCommentsSection
                              postId={post.id}
                              locale={locale}
                              activeActor={activeActor}
                              viewerAvatarUrl={data.account?.personalProfile?.avatarUrl}
                              isSignedIn={isSignedIn}
                              onRequireSignIn={onRequireSignIn}
                              onOpenProfile={onOpenProfile}
                              onToast={onToast}
                              onCommentCountDelta={(pid, delta) => {
                                setResults((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        posts: prev.posts.map((p) =>
                                          p.id === pid
                                            ? {
                                                ...p,
                                                commentCount: Math.max(0, p.commentCount + delta),
                                              }
                                            : p,
                                        ),
                                      }
                                    : prev,
                                );
                              }}
                              onRefresh={onRefresh}
                            />
                          )}
                        </article>
                      );
                    },
                  )}
                </section>
              )}

              {/* Problems Results */}
              {results && showSection('problems', results.problems.length) && (
                <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 sm:p-5 space-y-3.5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[#102A43] dark:text-white flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                      {locale === 'bn' ? 'সমস্যাসমূহ' : 'Problems'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => onNavigate('problems')}
                      className="text-xs font-semibold text-[#2563EB] hover:underline"
                    >
                      {locale === 'bn' ? 'সমস্যা পেজে যান' : 'Go to Problems'}
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                    {results.problems.map((prob) => (
                      <div key={prob.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#102A43] dark:text-white">
                            {prob.title || prob.problemCategory}
                          </h3>
                          <span className="text-[11px] font-semibold text-[#12B8A6]">
                            {prob.resolutionStatus}
                          </span>
                        </div>
                        <div className="text-xs text-[#526077] dark:text-[#9FB3C8] flex items-center gap-2">
                          <span>{prob.actorDisplayName}</span>
                          {prob.problemLocation && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="w-3 h-3" />
                                {prob.problemLocation}
                              </span>
                            </>
                          )}
                          <span>·</span>
                          <span>{formatRelativePostTime(prob.createdAt, locale)}</span>
                        </div>
                        <ExpandablePostText
                          text={prob.body}
                          locale={locale}
                          className="text-xs sm:text-sm text-[#172B4D] dark:text-slate-200 leading-relaxed whitespace-pre-line"
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>

      <SharePostModal
        post={sharingPost}
        data={data}
        locale={locale}
        activeActor={activeActor}
        isSignedIn={isSignedIn}
        onClose={() => setSharingPost(null)}
        onRequireSignIn={onRequireSignIn}
        onShared={({ postId, shareCount }) => {
          setResults((prev) =>
            prev
              ? {
                  ...prev,
                  posts: prev.posts.map((p) => (p.id === postId ? { ...p, shareCount } : p)),
                }
              : prev,
          );
        }}
        onRefresh={onRefresh}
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
        onPostHidden={(pid) => {
          setResults((prev) =>
            prev
              ? { ...prev, posts: prev.posts.filter((p) => p.id !== pid) }
              : prev,
          );
        }}
        onRefresh={onRefresh}
        onToast={onToast}
      />

      <PostSharesModal
        postId={viewingSharesPostId}
        locale={locale}
        onClose={() => setViewingSharesPostId(null)}
        onOpenProfile={onOpenProfile}
      />

      <GiftPostModal
        post={giftingPost}
        walletBalance={data.account?.wallet?.balanceBdt ?? 0}
        currentReaction={giftingPost ? data.account?.myReactions?.[giftingPost.id] : undefined}
        locale={locale}
        activeActor={activeActor}
        isSignedIn={isSignedIn}
        onClose={() => setGiftingPost(null)}
        onRequireSignIn={onRequireSignIn}
        onOpenWallet={() => onOpenWallet?.()}
        onGifted={async ({ post: updatedPost }) => {
          setResults((prev) =>
            prev
              ? {
                  ...prev,
                  posts: prev.posts.map((p) => (p.id === updatedPost.id ? updatedPost : p)),
                }
              : prev,
          );
          await onRefresh();
        }}
        onToast={onToast}
      />

      <PostGiftsListModal
        postId={viewingGiftsPostId}
        locale={locale}
        onClose={() => setViewingGiftsPostId(null)}
      />
    </div>
  );
}
