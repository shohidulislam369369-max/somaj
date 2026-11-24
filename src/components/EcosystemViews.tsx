import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Flag,
  Globe2,
  MessageSquare,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  ActiveActor,
  BootstrapPayload,
  Locale,
  MessageItem,
  VerificationApplicationItem,
} from '../types/somaj.ts';
import { VerifiedBadge } from './VerifiedBadge.tsx';

interface CommonProps {
  data: BootstrapPayload;
  locale: Locale;
  activeActor: ActiveActor | null;
  isSignedIn: boolean;
  onRefresh: () => Promise<void>;
  onRequireSignIn: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function WorldsView({ data, isSignedIn, activeActor, locale, onRefresh, onRequireSignIn, onToast }: CommonProps) {
  const handleJoin = async (worldId: number) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      await apiRequest(`/worlds/${worldId}/join`, { method: 'POST', actor: activeActor, locale });
      await onRefresh();
      onToast('Joined World community.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to join', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#102A43] dark:text-white">
          {locale === 'bn' ? 'কমিউনিটি ও ওয়ার্ল্ডস' : 'Communities / Worlds'}
        </h1>
        <p className="mt-1 text-sm text-[#526077] dark:text-[#9FB3C8]">
          Mission-driven Worlds uniting local knowledge and global collaboration across languages.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {data.worlds.map((world) => (
          <article
            key={world.id}
            className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden flex flex-col"
          >
            <div className="aspect-[4/3] bg-slate-100 dark:bg-[#0B192C] relative overflow-hidden">
              <img
                src={world.coverImage}
                alt={world.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
              <div>
                <div className="text-xs text-[#526077] dark:text-[#9FB3C8] tabular-nums">
                  {world.category} · {world.memberCount.toLocaleString()} members · {world.primaryLocale.toUpperCase()}
                </div>
                <h2 className="text-lg font-bold mt-1 text-[#102A43] dark:text-white">
                  {locale === 'bn' ? world.nameBn : world.name}
                </h2>
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-0.5">
                  {locale === 'bn' ? world.name : world.nameBn}
                </p>
                <p className="text-sm text-[#172B4D] dark:text-slate-200 mt-3 leading-relaxed">
                  {world.description}
                </p>
              </div>
              <button
                onClick={() => void handleJoin(world.id)}
                className="w-full py-2 px-4 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 transition-colors"
              >
                {locale === 'bn' ? 'ওয়ার্ল্ডে যুক্ত হোন' : 'Join World'}
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export function ProjectsAndLedgerView({
  mode,
  data,
  locale,
  activeActor,
  isSignedIn,
  onRefresh,
  onRequireSignIn,
  onToast,
}: CommonProps & { mode: 'projects' | 'ledger' }) {
  const handleApproveMilestone = async (projectId: number, milestoneId: number) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ contribution: { verificationCode: string } }>(
        `/projects/${projectId}/milestones/${milestoneId}/approve`,
        { method: 'POST', actor: activeActor, locale },
      );
      await onRefresh();
      onToast(`Milestone approved! Proof minted: ${res.contribution.verificationCode}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Approval blocked', 'error');
    }
  };

  if (mode === 'ledger') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#102A43] dark:text-white">
            Proof of Contribution Ledger
          </h1>
          <p className="mt-1 text-sm text-[#526077] dark:text-[#9FB3C8]">
            Verifiable record of completed project milestones and verified volunteer impact hours—never vanity likes.
          </p>
        </div>

        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-[#243B53] text-xs text-[#526077] dark:text-[#9FB3C8]">
                <tr>
                  <th className="py-3 px-4 font-semibold">Verification Code</th>
                  <th className="py-3 px-4 font-semibold">Contributor</th>
                  <th className="py-3 px-4 font-semibold">Verified Outcome</th>
                  <th className="py-3 px-4 font-semibold">Issuer</th>
                  <th className="py-3 px-4 font-semibold text-right">Units / Hours</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#243B53]">
                {data.contributionLedger.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50 dark:hover:bg-[#163452]">
                    <td className="py-3 px-4 font-mono-tabular text-xs font-semibold text-[#12B8A6]">
                      {entry.verificationCode}
                    </td>
                    <td className="py-3 px-4 font-medium">{entry.recipientName}</td>
                    <td className="py-3 px-4">{entry.summary}</td>
                    <td className="py-3 px-4 text-[#526077] dark:text-[#9FB3C8]">
                      {entry.issuerName}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold">
                      {entry.hoursOrUnits}h
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#102A43] dark:text-white">
          Collaborative Projects
        </h1>
        <p className="mt-1 text-sm text-[#526077] dark:text-[#9FB3C8]">
          Milestone-driven execution teams. Approving deliverables automatically issues Proof of Contribution.
        </p>
      </div>

      <div className="space-y-6">
        {data.projects.map((proj) => (
          <section
            key={proj.id}
            className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                  Lead: {proj.actorDisplayName} · Status: {proj.status} · Skills:{' '}
                  {proj.neededSkills.join(', ')}
                </div>
                <h2 className="text-lg font-bold mt-1">{proj.title}</h2>
                <p className="text-sm text-[#526077] dark:text-[#9FB3C8] mt-1">{proj.scope}</p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-[#243B53] border-t border-slate-100 dark:border-[#243B53]">
              {proj.milestones.map((ms) => (
                <div
                  key={ms.id}
                  className="py-3.5 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-sm font-semibold flex items-center gap-2">
                      {ms.status === 'APPROVED' && (
                        <CheckCircle2 className="w-4 h-4 text-[#12B8A6]" />
                      )}
                      {ms.title}
                    </div>
                    <div className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-0.5 tabular-nums">
                      {ms.deliverableSpec} · Assignee: {ms.assigneeName} · Due: {ms.dueDate}
                    </div>
                  </div>
                  {ms.status === 'APPROVED' ? (
                    <span className="text-xs font-semibold text-[#12B8A6] inline-flex items-center gap-1">
                      <Award className="w-4 h-4" /> Approved & Proof Minted
                    </span>
                  ) : (
                    <button
                      onClick={() => void handleApproveMilestone(proj.id, ms.id)}
                      className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
                    >
                      Approve & Mint Proof
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export function OpportunitiesView({
  mode,
  data,
  locale,
  activeActor,
  isSignedIn,
  onRefresh,
  onRequireSignIn,
  onToast,
}: CommonProps & { mode: 'skills' | 'marketplace' | 'impact' }) {
  const [showNewListing, setShowNewListing] = useState(false);
  const [lType, setLType] = useState<'SERVICE' | 'DIGITAL' | 'BOUNTY' | 'GOODS'>('SERVICE');
  const [lTitle, setLTitle] = useState('');
  const [lDesc, setLDesc] = useState('');
  const [lPrice, setLPrice] = useState('250');
  const [lImpact, setLImpact] = useState('Community Verified Impact');

  const handleEnroll = async (id: number) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      await apiRequest(`/courses/${id}/enroll`, { method: 'POST', actor: activeActor, locale });
      await onRefresh();
      onToast('Enrolled in skill workshop.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Enrollment failed', 'error');
    }
  };

  const handleCreateListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    try {
      await apiRequest('/marketplace/listings', {
        method: 'POST',
        body: {
          listingType: lType,
          title: lTitle,
          description: lDesc,
          priceUsd: Number(lPrice),
          impactTag: lImpact,
        },
        actor: activeActor,
        locale,
      });
      setLTitle('');
      setLDesc('');
      setShowNewListing(false);
      await onRefresh();
      onToast('Marketplace offering published.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Publish failed', 'error');
    }
  };

  const handleOrder = async (listingId: number) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      await apiRequest(`/marketplace/listings/${listingId}/order`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      await onRefresh();
      onToast('Escrow order placed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Order failed', 'error');
    }
  };

  const handleVolunteer = async (oppId: number) => {
    if (!isSignedIn) return onRequireSignIn();
    try {
      const res = await apiRequest<{ alreadySignedUp?: boolean; contribution?: { verificationCode: string } }>(
        `/impact/opportunities/${oppId}/signup`,
        { method: 'POST', actor: activeActor, locale },
      );
      await onRefresh();
      onToast(
        res.alreadySignedUp
          ? 'Already registered for this drive.'
          : `Verified volunteer shift logged! Proof: ${res.contribution?.verificationCode}`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Signup failed', 'error');
    }
  };

  if (mode === 'skills') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[#102A43] dark:text-white">
            Skills & Learning
          </h1>
          <p className="mt-1 text-sm text-[#526077] dark:text-[#9FB3C8]">
            Applied courses and workshops mapped directly to open Collaborative Project roles.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {data.courses.map((c) => (
            <article
              key={c.id}
              className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 flex flex-col justify-between space-y-4"
            >
              <div>
                <div className="text-xs text-[#526077] dark:text-[#9FB3C8] tabular-nums">
                  {c.skillTag} · {c.level} · {c.durationHours}h · {c.enrolledCount} learners
                </div>
                <h2 className="text-lg font-bold mt-1">{c.title}</h2>
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-1">
                  Instructor: {c.actorName}
                </p>
              </div>
              <button
                onClick={() => void handleEnroll(c.id)}
                className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 self-start"
              >
                Enroll in Workshop
              </button>
            </article>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'marketplace') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#102A43] dark:text-white">
              SOMAJ Marketplace
            </h1>
            <p className="mt-1 text-sm text-[#526077] dark:text-[#9FB3C8]">
              Services, open bounties, and impact goods offered by SOMAJ community members.
            </p>
          </div>
          <button
            onClick={() => (isSignedIn ? setShowNewListing((v) => !v) : onRequireSignIn())}
            className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            Publish Offering
          </button>
        </div>

        {showNewListing && (
          <form
            onSubmit={handleCreateListing}
            className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <select
                value={lType}
                onChange={(e) =>
                  setLType(e.target.value as 'SERVICE' | 'DIGITAL' | 'BOUNTY' | 'GOODS')
                }
                className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              >
                <option value="SERVICE">Service</option>
                <option value="BOUNTY">Project Bounty</option>
                <option value="DIGITAL">Digital Asset</option>
                <option value="GOODS">Impact Goods</option>
              </select>
              <input
                required
                value={lTitle}
                onChange={(e) => setLTitle(e.target.value)}
                placeholder="Offering Title"
                className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              />
              <input
                type="number"
                min={1}
                required
                value={lPrice}
                onChange={(e) => setLPrice(e.target.value)}
                placeholder="Price (USD)"
                className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              />
            </div>
            <textarea
              required
              rows={2}
              value={lDesc}
              onChange={(e) => setLDesc(e.target.value)}
              placeholder="Deliverables, timeline, and impact alignment..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
            />
            <div className="flex items-center justify-between gap-4">
              <input
                value={lImpact}
                onChange={(e) => setLImpact(e.target.value)}
                placeholder="Impact Tag"
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              />
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#12B8A6] text-white"
              >
                Publish
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {data.marketplaceListings.map((item) => (
            <article
              key={item.id}
              className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 flex flex-col justify-between space-y-4"
            >
              <div>
                <div className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                  {item.listingType} · {item.sellerName} · {item.impactTag}
                </div>
                <div className="flex items-baseline justify-between gap-4 mt-1">
                  <h2 className="text-lg font-bold">{item.title}</h2>
                  <span className="font-mono-tabular text-lg font-bold text-[#102A43] dark:text-[#14B8A6]">
                    ${item.priceUsd}
                  </span>
                </div>
                <p className="text-sm text-[#526077] dark:text-[#9FB3C8] mt-2">
                  {item.description}
                </p>
              </div>
              <button
                onClick={() => void handleOrder(item.id)}
                className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#102A43] dark:bg-[#2563EB] text-white hover:opacity-90 self-start"
              >
                Engage via Escrow
              </button>
            </article>
          ))}
        </div>

        {data.account && data.account.orders.length > 0 && (
          <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-3">
            <h3 className="text-base font-semibold">Your Escrow Orders</h3>
            <div className="divide-y divide-slate-100 dark:divide-[#243B53] text-sm">
              {data.account.orders.map((ord) => (
                <div key={ord.id} className="py-2.5 flex items-center justify-between">
                  <span>
                    Order #{ord.id} · Buyer Identity: {ord.buyerName}
                  </span>
                  <span className="font-mono-tabular font-semibold">
                    ${ord.amountUsd} · {ord.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Impact & Volunteering
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#102A43] dark:text-white">
          Impact & Volunteering
        </h1>
        <p className="mt-1 text-sm text-[#526077] dark:text-[#9FB3C8]">
          Verified community shifts and remote impact drives that credit directly to your Proof of Contribution ledger.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {data.volunteerOpportunities.map((opp) => (
          <article
            key={opp.id}
            className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 flex flex-col justify-between space-y-4"
          >
            <div>
              <div className="text-xs text-[#526077] dark:text-[#9FB3C8] tabular-nums">
                {opp.hostName} · {opp.location} · {opp.hoursCredit}h credit · {opp.spotsFilled}/
                {opp.spotsTotal} filled
              </div>
              <h2 className="text-lg font-bold mt-1">{opp.title}</h2>
              <p className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-1">
                Skill Focus: {opp.requiredSkill} · Date: {opp.startsAt}
              </p>
            </div>
            <button
              onClick={() => void handleVolunteer(opp.id)}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#12B8A6] text-white hover:bg-teal-600 self-start"
            >
              Commit & Verify Hours
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}

export function MessengerView({
  data,
  locale,
  activeActor,
  isSignedIn,
  onRequireSignIn,
  onToast,
  incomingMessage,
}: CommonProps & { incomingMessage: MessageItem | null }) {
  const [selectedConvId, setSelectedConvId] = useState<number>(data.conversations[0]?.id ?? 0);
  const [msgs, setMsgs] = useState<MessageItem[]>([]);
  const [draft, setDraft] = useState('');
  const [translatedMsgs, setTranslatedMsgs] = useState<Record<number, string>>({});

  useEffect(() => {
    if (!selectedConvId && data.conversations.length > 0) {
      setSelectedConvId(data.conversations[0].id);
    }
  }, [data.conversations, selectedConvId]);

  useEffect(() => {
    if (!selectedConvId) return;
    void apiRequest<MessageItem[]>(`/conversations/${selectedConvId}/messages`, { locale })
      .then(setMsgs)
      .catch(() => {});
  }, [selectedConvId, locale]);

  useEffect(() => {
    if (incomingMessage && incomingMessage.conversationId === selectedConvId) {
      setMsgs((prev) =>
        prev.some((m) => m.id === incomingMessage.id) ? prev : [...prev, incomingMessage],
      );
    }
  }, [incomingMessage, selectedConvId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    if (!draft.trim() || !selectedConvId) return;
    try {
      const created = await apiRequest<MessageItem>(`/conversations/${selectedConvId}/messages`, {
        method: 'POST',
        body: { body: draft, sourceLocale: locale },
        actor: activeActor,
        locale,
      });
      setMsgs((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      setDraft('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Message send failed', 'error');
    }
  };

  const handleTranslateMsg = async (msg: MessageItem) => {
    if (translatedMsgs[msg.id]) {
      setTranslatedMsgs((prev) => {
        const copy = { ...prev };
        delete copy[msg.id];
        return copy;
      });
      return;
    }
    try {
      const target = locale === 'bn' ? 'en' : 'bn';
      const res = await apiRequest<{ translatedText: string }>('/translate', {
        method: 'POST',
        body: { text: msg.body, targetLocale: target },
        locale,
      });
      setTranslatedMsgs((prev) => ({ ...prev, [msg.id]: res.translatedText }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Translation failed', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-[#102A43] dark:text-white">
          Real-Time Messenger
        </h1>
        <p className="mt-1 text-sm text-[#526077] dark:text-[#9FB3C8]">
          WebSocket-synced Project Build Rooms and Business Shared Inboxes with live Language Bridge.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden min-h-[480px]">
        <div className="border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-[#243B53] p-4 space-y-2">
          <div className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8] px-2">
            Channels & Shared Inboxes
          </div>
          {data.conversations.map((c) => (
            <button
              key={c.id}
              onClick={() => setSelectedConvId(c.id)}
              className={`w-full text-left p-3 rounded-lg transition-colors ${
                c.id === selectedConvId
                  ? 'bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-400 font-semibold'
                  : 'hover:bg-slate-50 dark:hover:bg-[#163452]'
              }`}
            >
              <div className="text-xs text-[#526077] dark:text-[#9FB3C8]">{c.kind}</div>
              <div className="text-sm truncate">{c.title}</div>
            </button>
          ))}
        </div>

        <div className="lg:col-span-2 flex flex-col justify-between p-4">
          <div className="space-y-3 overflow-y-auto max-h-[380px] pr-1">
            {msgs.map((m) => (
              <div
                key={m.id}
                className="p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53]"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[#526077] dark:text-[#9FB3C8]">
                  <span className="font-semibold text-[#102A43] dark:text-white">
                    {m.senderName}
                  </span>
                  <button
                    onClick={() => void handleTranslateMsg(m)}
                    className="inline-flex items-center gap-1 text-[#12B8A6] hover:underline"
                  >
                    <Globe2 className="w-3 h-3" />
                    {translatedMsgs[m.id] ? 'Original' : 'Translate'}
                  </button>
                </div>
                <p className="text-sm mt-1.5 leading-relaxed">
                  {translatedMsgs[m.id] ?? m.body}
                </p>
              </div>
            ))}
          </div>

          <form onSubmit={handleSend} className="flex items-center gap-2 pt-4 border-t border-slate-100 dark:border-[#243B53]">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Message as ${activeActor?.displayName ?? 'Signed-in Member'}...`}
              className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function AIAssistantView({
  locale,
  activeActor,
  isSignedIn,
  onRequireSignIn,
  onToast,
}: CommonProps) {
  const [mode, setMode] = useState<'structure_idea' | 'draft_post' | 'project_plan' | 'summarize'>(
    'structure_idea',
  );
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [loading, setLoading] = useState(false);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    setLoading(true);
    try {
      const res = await apiRequest<{ output: string }>('/ai/assist', {
        method: 'POST',
        body: { mode, prompt, locale },
        actor: activeActor,
        locale,
      });
      setOutput(res.output);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI request failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#102A43] dark:text-white">
          Personal Social AI
        </h1>
        <p className="mt-1 text-sm text-[#526077] dark:text-[#9FB3C8]">
          Context-aware assistant for your SOMAJ profile ({activeActor?.displayName ?? 'Sign in required'}).
        </p>
      </div>

      <form
        onSubmit={handleRun}
        className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-4"
      >
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'structure_idea', label: 'Structure Action Plan' },
            { id: 'draft_post', label: 'Draft Ecosystem Post' },
            { id: 'project_plan', label: 'Break Down Project Milestones' },
            { id: 'summarize', label: 'Executive Summary' },
          ].map((m) => (
            <button
              type="button"
              key={m.id}
              onClick={() => setMode(m.id as typeof mode)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                mode === m.id
                  ? 'bg-[#102A43] text-white border-[#102A43] dark:bg-[#2563EB] dark:border-[#2563EB]'
                  : 'border-slate-200 dark:border-[#243B53]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <textarea
          rows={4}
          required
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe a community problem or project goal in English or বাংলা..."
          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
        />

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <Sparkles className="w-4 h-4" />
          {loading ? 'Synthesizing...' : 'Generate with Personal Social AI'}
        </button>
      </form>

      {output && (
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 whitespace-pre-wrap text-sm leading-relaxed">
          {output}
        </div>
      )}
    </div>
  );
}

export function GovernanceAdminView({
  locale,
  activeActor,
  isSignedIn,
  onRefresh,
  onRequireSignIn,
  onToast,
}: CommonProps) {
  const [overview, setOverview] = useState<{
    metrics: Record<string, number>;
    reports: Array<{ id: number; targetType: string; targetId: number; reason: string; status: string }>;
    auditLogs: Array<{ id: number; action: string; resourceType: string; resourceId: string; createdAt: string }>;
  } | null>(null);
  const [verifApps, setVerifApps] = useState<VerificationApplicationItem[]>([]);
  const [isReviewer, setIsReviewer] = useState(false);
  const [reviewingId, setReviewingId] = useState<number | null>(null);

  const load = async () => {
    if (!isSignedIn) return;
    try {
      const [res, appsRes] = await Promise.all([
        apiRequest<typeof overview>('/admin/overview', {
          actor: activeActor,
          locale,
        }),
        apiRequest<{ isReviewer: boolean; applications: VerificationApplicationItem[] }>(
          '/verification/applications/admin',
          {
            actor: activeActor,
            locale,
          },
        ).catch(() => ({ isReviewer: false, applications: [] })),
      ]);
      setOverview(res);
      setIsReviewer(appsRes.isReviewer);
      setVerifApps(appsRes.applications);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load Admin metrics', 'error');
    }
  };

  useEffect(() => {
    void load();
  }, [isSignedIn]);

  const handleResolve = async (id: number, action: 'RESOLVE' | 'DISMISS') => {
    try {
      await apiRequest(`/moderation/reports/${id}/resolve`, {
        method: 'POST',
        body: { action, notes: 'Reviewed via Trust & Safety console' },
        actor: activeActor,
        locale,
      });
      await load();
      onToast(`Report #${id} ${action === 'RESOLVE' ? 'resolved & content quarantined' : 'dismissed'}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Moderation failed', 'error');
    }
  };

  const handleReviewVerification = async (id: number, action: 'APPROVE' | 'REJECT') => {
    setReviewingId(id);
    try {
      await apiRequest(`/verification/applications/${id}/review`, {
        method: 'POST',
        body: {
          action,
          reviewerNote:
            action === 'APPROVE'
              ? 'Verified via Governance & Trust review'
              : 'Insufficient public notability / organization documentation provided.',
        },
        actor: activeActor,
        locale,
      });
      await Promise.all([load(), onRefresh()]);
      onToast(
        action === 'APPROVE'
          ? locale === 'bn'
            ? 'আবেদন অনুমোদিত ও ফ্রি সবুজ ব্যাজ সক্রিয় করা হয়েছে!'
            : 'Application approved & free Green Verified Badge granted!'
          : locale === 'bn'
          ? 'আবেদনটি প্রত্যাখ্যান করা হয়েছে।'
          : 'Verification application rejected.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Review failed', 'error');
    } finally {
      setReviewingId(null);
    }
  };

  if (!isSignedIn) {
    return (
      <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-10 text-center space-y-3">
        <ShieldAlert className="w-8 h-8 mx-auto text-[#2563EB]" />
        <h2 className="text-lg font-semibold">Governance & Moderation Access</h2>
        <p className="text-sm text-[#526077] dark:text-[#9FB3C8]">
          Sign in to inspect platform Trust & Safety queues and immutable audit trails.
        </p>
        <button
          onClick={onRequireSignIn}
          className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#2563EB] text-white"
        >
          Sign In
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#102A43] dark:text-white">
          Trust, Safety & Admin Dashboard
        </h1>
        <p className="mt-1 text-sm text-[#526077] dark:text-[#9FB3C8]">
          Live PostgreSQL ecosystem telemetry, abuse report triage, and governance audit logs.
        </p>
      </div>

      {overview && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
            {Object.entries(overview.metrics).map(([k, v]) => (
              <div
                key={k}
                className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4"
              >
                <div className="text-xs text-[#526077] dark:text-[#9FB3C8] capitalize">{k}</div>
                <div className="text-2xl font-bold font-mono-tabular mt-1">{v}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Flag className="w-4 h-4 text-amber-600" />
                <h2 className="text-base font-semibold">Moderation Queue</h2>
              </div>
              {overview.reports.length === 0 ? (
                <p className="text-sm text-[#526077] dark:text-[#9FB3C8]">
                  No open safety reports.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                  {overview.reports.map((rep) => (
                    <div key={rep.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium">
                          {rep.targetType} #{rep.targetId} · {rep.status}
                        </div>
                        <div className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                          {rep.reason}
                        </div>
                      </div>
                      {rep.status === 'OPEN' && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => void handleResolve(rep.id, 'RESOLVE')}
                            className="px-2.5 py-1 text-xs font-semibold rounded bg-amber-600 text-white"
                          >
                            Quarantine
                          </button>
                          <button
                            onClick={() => void handleResolve(rep.id, 'DISMISS')}
                            className="px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-[#243B53]"
                          >
                            Dismiss
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#2563EB]" />
                <h2 className="text-base font-semibold">System Audit Stream</h2>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#243B53] text-xs max-h-80 overflow-y-auto">
                {overview.auditLogs.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                    <span className="font-mono-tabular font-medium">
                      {log.action} ({log.resourceType} #{log.resourceId})
                    </span>
                    <span className="font-mono-tabular text-[#526077] dark:text-[#9FB3C8]">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Green Verified Badge Free Applications (Celebrities & Organizations) */}
          <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <VerifiedBadge size="sm" locale={locale} />
                <h2 className="text-base font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn'
                    ? 'ফ্রি সবুজ ভেরিফায়েড ব্যাজ আবেদন (সেলিব্রিটি ও সংগঠন)'
                    : 'Free Green Verified Badge Applications (Celebrities & Organizations)'}
                </h2>
              </div>
              <span className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                {verifApps.filter((a) => a.status === 'PENDING').length}{' '}
                {locale === 'bn' ? 'পেন্ডিং' : 'pending'}
              </span>
            </div>

            {verifApps.length === 0 ? (
              <p className="text-sm text-[#526077] dark:text-[#9FB3C8]">
                {locale === 'bn'
                  ? 'এখনো কোনো ফ্রি ভেরিফিকেশন আবেদন জমা পড়েনি।'
                  : 'No free celebrity or organization verification applications submitted yet.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                {verifApps.map((app) => (
                  <div
                    key={app.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#102A43] dark:text-white">
                          {app.applicantName}
                        </span>
                        {app.applicantHandle && (
                          <span className="text-xs font-mono-tabular text-[#2563EB] dark:text-blue-400">
                            @{app.applicantHandle}
                          </span>
                        )}
                        <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                          {app.applicantCategory === 'CELEBRITY'
                            ? locale === 'bn'
                              ? 'সেলিব্রিটি'
                              : 'Celebrity'
                            : locale === 'bn'
                            ? 'সংগঠন / প্রতিষ্ঠান'
                            : 'Organization'}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded-md ${
                            app.status === 'APPROVED'
                              ? 'bg-emerald-600 text-white'
                              : app.status === 'REJECTED'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                          }`}
                        >
                          {app.status}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-[#172B4D] dark:text-slate-200">
                        {app.organizationOrTitle}
                      </div>
                      <p className="text-xs text-[#526077] dark:text-[#9FB3C8] line-clamp-2">
                        {app.justification}
                      </p>
                      <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] break-all">
                        {locale === 'bn' ? 'রেফারেন্স:' : 'Ref:'} {app.referenceLinks}
                        {app.contactInfo ? ` · ${app.contactInfo}` : ''}
                      </div>
                    </div>

                    {app.status === 'PENDING' && isReviewer && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={reviewingId === app.id}
                          onClick={() => void handleReviewVerification(app.id, 'APPROVE')}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16A34A] text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
                        >
                          {locale === 'bn' ? 'অনুমোদন (ফ্রি ব্যাজ)' : 'Approve Free Badge'}
                        </button>
                        <button
                          type="button"
                          disabled={reviewingId === app.id}
                          onClick={() => void handleReviewVerification(app.id, 'REJECT')}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-rose-500 text-rose-600 dark:text-rose-400 disabled:opacity-50 whitespace-nowrap"
                        >
                          {locale === 'bn' ? 'প্রত্যাখ্যান' : 'Reject'}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
