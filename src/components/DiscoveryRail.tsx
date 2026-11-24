import React from 'react';
import {
  AlertTriangle,
  Award,
  Compass,
  FolderKanban,
  Globe2,
  MessageSquare,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  ActorType,
  BootstrapPayload,
  Locale,
  PublicPersonSummary,
} from '../types/somaj.ts';
import { VerifiedBadge } from './VerifiedBadge.tsx';

interface DiscoveryRailProps {
  data: BootstrapPayload;
  locale: Locale;
  currentUserId: number | null;
  bridgeInput: string;
  bridgeOutput: string;
  bridgeLoading: boolean;
  onBridgeInputChange: (val: string) => void;
  onQuickBridge: (targetLocale: 'en' | 'bn') => void;
  onOpenProfile: (actorType: ActorType, actorId: number) => void;
  onOpenCommunity: (slug: string) => void;
  onNavigate: (
    view: 'feed' | 'problems' | 'pages' | 'communities' | 'projects' | 'ledger',
  ) => void;
}

export function DiscoveryRail({
  data,
  locale,
  currentUserId,
  bridgeInput,
  bridgeOutput,
  bridgeLoading,
  onBridgeInputChange,
  onQuickBridge,
  onOpenProfile,
  onOpenCommunity,
  onNavigate,
}: DiscoveryRailProps) {
  const publicPeople: PublicPersonSummary[] = data.publicPeople ?? [];

  // Suggested people excluding self
  const suggestedPeople = publicPeople
    .filter((p) => p.userId !== currentUserId)
    .slice(0, 4);

  // Recently active members (real users sorted by updatedAt)
  const activeMembers = publicPeople.slice(0, 6);

  // Popular communities sorted by memberCount
  const popularCommunities = [...(data.worlds ?? [])]
    .sort((a, b) => b.memberCount - a.memberCount)
    .slice(0, 3);

  // Trending discussions (strictly normal Feed posts ranked by engagement)
  const trendingDiscussions = [...(data.feedPosts ?? [])]
    .filter((p) => p.postType === 'normal')
    .sort((a, b) => {
      const scoreA = (a.endorsementCount || 0) + (a.commentCount || 0) * 2;
      const scoreB = (b.endorsementCount || 0) + (b.commentCount || 0) * 2;
      return scoreB - scoreA;
    })
    .slice(0, 3);

  const featuredProblem = data.problemPosts[0] ?? null;
  const featuredProject = data.projects[0] ?? null;

  return (
    <aside className="hidden xl:block w-80 shrink-0 space-y-5">
      {/* Recently Active Members */}
      {activeMembers.length > 0 && (
        <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn' ? 'সক্রিয় সদস্যরা' : 'Recently Active'}
            </h2>
            <span className="text-xs font-mono-tabular text-[#12B8A6] font-semibold">
              {activeMembers.length} {locale === 'bn' ? 'সক্রিয়' : 'active'}
            </span>
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {activeMembers.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onOpenProfile('PERSONAL', m.id)}
                title={`${m.displayName} (@${m.handle})`}
                className="group flex flex-col items-center gap-1 w-12 shrink-0"
              >
                <div className="relative w-10 h-10 rounded-full overflow-hidden bg-[#102A43] text-white text-xs font-bold flex items-center justify-center ring-2 ring-white dark:ring-[#102A43] group-hover:ring-[#2563EB] transition-all">
                  {m.avatarUrl ? (
                    <img
                      src={m.avatarUrl}
                      alt={m.displayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    m.displayName.charAt(0).toUpperCase()
                  )}
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#12B8A6] ring-2 ring-white dark:ring-[#102A43]"
                  />
                </div>
                <span className="text-[11px] text-[#526077] dark:text-[#9FB3C8] truncate w-full text-center group-hover:text-[#102A43] dark:group-hover:text-white">
                  {m.displayName.split(' ')[0]}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Suggested People */}
      {suggestedPeople.length > 0 && (
        <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#102A43] dark:text-white flex items-center gap-1.5">
              <Users className="w-4 h-4 text-[#2563EB]" />
              {locale === 'bn' ? 'পরিচিত হওয়ার মানুষ' : 'Suggested People'}
            </h2>
          </div>
          <div className="space-y-3">
            {suggestedPeople.map((person) => (
              <div key={person.id} className="flex items-center justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenProfile('PERSONAL', person.id)}
                  className="flex items-center gap-2.5 min-w-0 text-left group"
                >
                  <div className="w-9 h-9 rounded-full overflow-hidden bg-slate-200 dark:bg-[#243B53] text-[#102A43] dark:text-white text-xs font-bold flex items-center justify-center shrink-0">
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
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 text-xs font-bold text-[#102A43] dark:text-white group-hover:text-[#2563EB] truncate">
                      <span className="truncate">{person.displayName}</span>
                      {person.verified && (
                        <VerifiedBadge size="xs" locale={locale} />
                      )}
                    </div>
                    {person.location && (
                      <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] truncate">
                        {person.location}
                      </div>
                    )}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProfile('PERSONAL', person.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white shrink-0"
                >
                  <UserPlus className="w-3 h-3 text-[#2563EB]" />
                  {locale === 'bn' ? 'দেখুন' : 'View'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Trending Discussions */}
      {trendingDiscussions.length > 0 && (
        <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#102A43] dark:text-white flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-[#12B8A6]" />
              {locale === 'bn' ? 'আলোচিত পোস্ট' : 'Trending Discussions'}
            </h2>
          </div>
          <div className="space-y-3 divide-y divide-slate-100 dark:divide-[#243B53]">
            {trendingDiscussions.map((post) => (
              <div key={post.id} className="pt-2.5 first:pt-0 space-y-1">
                <button
                  type="button"
                  onClick={() => onOpenProfile(post.actorType, post.actorId)}
                  className="text-xs font-semibold text-[#2563EB] dark:text-blue-400 hover:underline text-left"
                >
                  {post.actorDisplayName}
                </button>
                <p className="text-xs text-[#172B4D] dark:text-slate-200 line-clamp-2 leading-relaxed">
                  {post.body}
                </p>
                <div className="flex items-center gap-3 text-[11px] text-[#526077] dark:text-[#9FB3C8] tabular-nums">
                  <span>{post.endorsementCount} reactions</span>
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="w-3 h-3" />
                    {post.commentCount}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Popular Communities */}
      {popularCommunities.length > 0 && (
        <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#102A43] dark:text-white flex items-center gap-1.5">
              <Compass className="w-4 h-4 text-[#2563EB]" />
              {locale === 'bn' ? 'জনপ্রিয় কমিউনিটি' : 'Popular Communities'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('communities')}
              className="text-xs font-semibold text-[#2563EB] hover:underline"
            >
              {locale === 'bn' ? 'সব দেখুন' : 'See all'}
            </button>
          </div>
          <div className="space-y-2.5">
            {popularCommunities.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onOpenCommunity(c.slug)}
                className="w-full flex items-center justify-between gap-2.5 p-2 -mx-2 rounded-lg hover:bg-slate-50 dark:hover:bg-[#163452] transition-colors text-left"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={c.coverImage || '/src/assets/images/world_civic_tech_1794686312657.jpg'}
                    alt={c.name}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-lg object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#102A43] dark:text-white truncate">
                      {locale === 'bn' && c.nameBn ? c.nameBn : c.name}
                    </div>
                    <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] truncate font-mono-tabular">
                      /community/{c.slug} · {c.memberCount}
                    </div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Featured Problem & Active Project */}
      {(featuredProblem || featuredProject) && (
        <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 space-y-3 shadow-2xs">
          <h2 className="text-sm font-bold text-[#102A43] dark:text-white flex items-center gap-1.5">
            <Award className="w-4 h-4 text-[#12B8A6]" />
            {locale === 'bn' ? 'গুরুত্বপূর্ণ সমস্যা ও প্রজেক্ট' : 'Featured Reports & Projects'}
          </h2>
          {featuredProblem && (
            <button
              type="button"
              onClick={() => onNavigate('problems')}
              className="w-full text-left p-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] hover:border-amber-500 transition-colors space-y-1"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                <span className="inline-flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" />
                  {featuredProblem.resolutionStatus}
                </span>
                <span className="font-mono-tabular">{featuredProblem.endorsementCount} confirmed</span>
              </div>
              <div className="text-xs font-bold text-[#102A43] dark:text-white line-clamp-1">
                {featuredProblem.title || featuredProblem.problemLocation}
              </div>
            </button>
          )}
          {featuredProject && (() => {
            const totalM = featuredProject.milestones?.length ?? 0;
            const approvedM = (featuredProject.milestones ?? []).filter(
              (m) => m.status === 'APPROVED',
            ).length;
            const pct = totalM > 0 ? Math.round((approvedM / totalM) * 100) : 0;
            return (
              <button
                type="button"
                onClick={() => onNavigate('projects')}
                className="w-full text-left p-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] transition-colors space-y-1"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#2563EB]">
                  <span className="inline-flex items-center gap-1">
                    <FolderKanban className="w-3 h-3" />
                    Project
                  </span>
                  <span className="font-mono-tabular">{pct}%</span>
                </div>
                <div className="text-xs font-bold text-[#102A43] dark:text-white line-clamp-1">
                  {featuredProject.title}
                </div>
              </button>
            );
          })()}
        </section>
      )}

      {/* Global Language Bridge */}
      <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 space-y-2.5 shadow-2xs">
        <div className="flex items-center gap-2">
          <Globe2 className="w-4 h-4 text-[#12B8A6]" />
          <h2 className="text-xs font-bold text-[#102A43] dark:text-white">
            Global Language Bridge
          </h2>
        </div>
        <textarea
          rows={2}
          value={bridgeInput}
          onChange={(e) => onBridgeInputChange(e.target.value)}
          placeholder={locale === 'bn' ? 'বাংলা বা ইংরেজিতে লিখুন...' : 'Write in English or বাংলা...'}
          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={bridgeLoading}
            onClick={() => onQuickBridge('bn')}
            className="flex-1 py-1.5 text-xs font-semibold rounded-lg bg-[#102A43] dark:bg-[#2563EB] text-white"
          >
            To বাংলা
          </button>
          <button
            type="button"
            disabled={bridgeLoading}
            onClick={() => onQuickBridge('en')}
            className="flex-1 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53]"
          >
            To English
          </button>
        </div>
        {bridgeOutput && (
          <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] text-xs leading-relaxed">
            {bridgeOutput}
          </div>
        )}
      </section>
    </aside>
  );
}
