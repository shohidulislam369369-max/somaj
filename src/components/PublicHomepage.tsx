import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  FolderKanban,
  LogIn,
  Newspaper,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { BootstrapPayload, Locale } from '../types/somaj.ts';

interface PublicHomepageProps {
  data: BootstrapPayload;
  locale: Locale;
  onSignUp: () => void;
  onLogIn: () => void;
  onExploreProblems: () => void;
  onExploreCommunities: () => void;
}

export function PublicHomepage({
  data,
  locale,
  onSignUp,
  onLogIn,
  onExploreProblems,
  onExploreCommunities,
}: PublicHomepageProps) {
  const highlights = [
    {
      icon: Newspaper,
      title: locale === 'bn' ? 'সোশ্যাল ফিড ও কমিউনিটি' : 'Social Feed & Communities',
      desc:
        locale === 'bn'
          ? 'ছবি, পোল, পেজ এবং কমিউনিটি আলোচনায় যুক্ত থাকুন আপনার একক প্রোফাইলের মাধ্যমে।'
          : 'Share moments, polls, and updates across dedicated Feed, Pages, and Community spaces.',
      accent: 'text-[#2563EB]',
    },
    {
      icon: ShieldCheck,
      title: locale === 'bn' ? 'সমস্যা যাচাই ও সমাধান' : 'Verified Problem Tracking',
      desc:
        locale === 'bn'
          ? 'নাগরিক ও সামাজিক সমস্যা রিপোর্ট করুন পরিচয় সুরক্ষা ও স্বচ্ছ যাচাইকরণসহ।'
          : 'Report civic and social issues with location context, privacy protection, and live status.',
      accent: 'text-[#12B8A6]',
    },
    {
      icon: FolderKanban,
      title: locale === 'bn' ? 'প্রজেক্ট ও বাস্তব প্রভাব' : 'Collaborative Action & Projects',
      desc:
        locale === 'bn'
          ? 'মাইলস্টোন-ভিত্তিক প্রজেক্ট ও ভলান্টিয়ারিংয়ের মাধ্যমে সমাজে যাচাইকৃত পরিবর্তন আনুন।'
          : 'Organize milestone-driven community projects and measure verified civic impact.',
      accent: 'text-[#102A43] dark:text-blue-400',
    },
  ];

  const stats = [
    {
      label: locale === 'bn' ? 'সাধারণ পোস্ট' : 'Community Posts',
      value: data.feedPosts.length,
    },
    {
      label: locale === 'bn' ? 'সমস্যা ট্র্যাকড' : 'Problems Tracked',
      value: data.problemPosts.length,
    },
    {
      label: locale === 'bn' ? 'কমিউনিটি' : 'Communities',
      value: data.worlds.length,
    },
    {
      label: locale === 'bn' ? 'সক্রিয় প্রজেক্ট' : 'Active Projects',
      value: data.projects.length,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Balanced Hero Section */}
      <section className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl overflow-hidden shadow-xs">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-9 flex flex-col justify-between gap-6">
            <div className="space-y-3.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-[#12B8A6]">
                <span>SOMAJ (সমাজ)</span>
                <span aria-hidden="true">·</span>
                <span>
                  {locale === 'bn'
                    ? 'গ্লোবাল সোশ্যাল অপারেটিং ইকোসিস্টেম'
                    : 'Social Operating Ecosystem'}
                </span>
              </div>

              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-[#102A43] dark:text-white leading-[1.15]">
                {locale === 'bn'
                  ? 'কমিউনিটিকে যুক্ত করুন, সমস্যার সমাধান গড়ুন।'
                  : 'Connect Communities. Solve Real Problems.'}
              </h1>

              <p className="text-sm sm:text-[15px] text-[#526077] dark:text-[#9FB3C8] max-w-xl leading-relaxed">
                {locale === 'bn'
                  ? 'মানুষ, কমিউনিটি, নাগরিক সমস্যা এবং বাস্তব সমাধানকে এক প্ল্যাটফর্মে যুক্ত করুন—বাংলা ও ইংরেজিতে নিরবচ্ছিন্নভাবে।'
                  : 'Connect with people and communities, report civic problems transparently, and collaborate on verifiable real-world progress.'}
              </p>
            </div>

            <div className="space-y-4">
              {/* Primary Auth Actions */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onSignUp}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 transition-colors shadow-xs"
                >
                  <UserPlus className="w-4 h-4" />
                  {locale === 'bn' ? 'অ্যাকাউন্ট খুলুন' : 'Sign Up'}
                </button>
                <button
                  type="button"
                  onClick={onLogIn}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-[#163452] transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  {locale === 'bn' ? 'লগ ইন করুন' : 'Log In'}
                </button>
              </div>

              {/* Separate Destination Links */}
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs sm:text-sm font-semibold">
                <button
                  type="button"
                  onClick={onExploreProblems}
                  className="inline-flex items-center gap-1.5 text-[#102A43] dark:text-slate-200 hover:text-[#2563EB] dark:hover:text-blue-400 transition-colors"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-500" />
                  <span>{locale === 'bn' ? 'সমস্যা দেখুন' : 'Explore Problems'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                  ·
                </span>
                <button
                  type="button"
                  onClick={onExploreCommunities}
                  className="inline-flex items-center gap-1.5 text-[#102A43] dark:text-slate-200 hover:text-[#2563EB] dark:hover:text-blue-400 transition-colors"
                >
                  <Compass className="w-4 h-4 text-[#2563EB]" />
                  <span>{locale === 'bn' ? 'কমিউনিটি' : 'Communities'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Real Visual Photography */}
          <div className="lg:col-span-5 min-h-[240px] lg:min-h-[320px] bg-slate-100 dark:bg-[#0B192C] relative">
            <img
              src="/src/assets/images/somaj_hero_impact_1794686312465.jpg"
              alt="Global community members collaborating on civic solutions in SOMAJ"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        {/* Clean 4-Column Ecosystem Snapshot */}
        <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-slate-200 dark:border-[#243B53] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-[#243B53]">
          {stats.map((s) => (
            <div key={s.label} className="px-5 py-3.5 flex items-center justify-between sm:block">
              <div className="text-xs text-[#526077] dark:text-[#9FB3C8]">{s.label}</div>
              <div className="text-lg sm:text-xl font-bold font-mono-tabular text-[#102A43] dark:text-white mt-0.5">
                {s.value}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3-Column Product Feature Highlights */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {highlights.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 space-y-2 shadow-2xs"
            >
              <div className="flex items-center gap-2.5">
                <Icon className={`w-5 h-5 shrink-0 ${item.accent}`} />
                <h2 className="text-sm font-bold text-[#102A43] dark:text-white">{item.title}</h2>
              </div>
              <p className="text-xs text-[#526077] dark:text-[#9FB3C8] leading-relaxed">
                {item.desc}
              </p>
            </div>
          );
        })}
      </section>

      {/* Public Feed Section Header */}
      <div className="flex items-center justify-between pt-2">
        <div className="flex items-center gap-2 text-sm font-bold text-[#102A43] dark:text-white">
          <CheckCircle2 className="w-4 h-4 text-[#12B8A6]" />
          <span>
            {locale === 'bn' ? 'কমিউনিটির সাম্প্রতিক পোস্ট' : 'Recent Public Community Feed'}
          </span>
        </div>
        <button
          type="button"
          onClick={onSignUp}
          className="text-xs font-semibold text-[#2563EB] hover:underline"
        >
          {locale === 'bn' ? 'পোস্ট করতে সাইন আপ করুন →' : 'Sign up to join the conversation →'}
        </button>
      </div>
    </div>
  );
}
