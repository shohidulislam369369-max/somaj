import React, { useState } from 'react';
import {
  Briefcase,
  Edit3,
  Globe,
  GraduationCap,
  Heart,
  Info,
  Languages,
  Link2,
  Lock,
  Mail,
  MapPin,
  Phone,
  Users,
} from 'lucide-react';
import { FieldPrivacyScope, Locale, ProfileViewBundle } from '../types/somaj.ts';

interface ProfileAboutTabProps {
  bundle: ProfileViewBundle;
  locale: Locale;
  onOpenEdit: () => void;
}

function PrivacyPill({
  scope,
  isOwner,
  locale,
}: {
  scope?: FieldPrivacyScope;
  isOwner: boolean;
  locale: Locale;
}) {
  if (!isOwner) return null;
  const effective = scope ?? 'PUBLIC';
  const label =
    effective === 'ONLY_ME'
      ? locale === 'bn'
        ? 'শুধু আমি'
        : 'Only me'
      : effective === 'CONNECTIONS'
      ? locale === 'bn'
        ? 'পরিচিতজন'
        : 'Connections'
      : locale === 'bn'
      ? 'পাবলিক'
      : 'Public';

  const Icon = effective === 'ONLY_ME' ? Lock : effective === 'CONNECTIONS' ? Users : Globe;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#526077] dark:text-[#9FB3C8] shrink-0">
      <Icon className="w-3 h-3" />
      {label}
    </span>
  );
}

function InfoRow({
  icon: Icon,
  label,
  value,
  privacyScope,
  isOwner,
  locale,
  isLink,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value?: string;
  privacyScope?: FieldPrivacyScope;
  isOwner: boolean;
  locale: Locale;
  isLink?: boolean;
}) {
  const emptyText =
    locale === 'bn'
      ? isOwner
        ? 'এখনো যোগ করা হয়নি'
        : 'ব্যক্তিগত বা প্রদত্ত নয়'
      : isOwner
      ? 'Not added yet'
      : 'Not shared publicly';

  return (
    <div className="py-3.5 flex items-start justify-between gap-4 border-b border-slate-100 dark:border-[#243B53] last:border-b-0">
      <div className="flex items-start gap-3 min-w-0">
        <Icon className="w-4 h-4 mt-0.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
        <div className="min-w-0">
          <div className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">{label}</div>
          {value ? (
            isLink ? (
              <a
                href={value.startsWith('http') ? value : `https://${value}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm font-medium text-[#2563EB] hover:underline break-all mt-0.5 inline-block"
              >
                {value}
              </a>
            ) : (
              <div className="text-sm font-medium text-[#102A43] dark:text-white mt-0.5 break-words">
                {value}
              </div>
            )
          ) : (
            <div className="text-sm italic text-slate-400 dark:text-slate-500 mt-0.5">
              {emptyText}
            </div>
          )}
        </div>
      </div>
      <PrivacyPill scope={privacyScope} isOwner={isOwner} locale={locale} />
    </div>
  );
}

export function ProfileAboutTab({ bundle, locale, onOpenEdit }: ProfileAboutTabProps) {
  const isOwner = bundle.viewer.canEdit;
  const fp = bundle.fieldPrivacy ?? {};

  const sections = [
    { id: 'overview', label: locale === 'bn' ? 'মৌলিক তথ্য' : 'Overview & Bio' },
    { id: 'work_edu', label: locale === 'bn' ? 'কর্মস্থল ও শিক্ষা' : 'Work & Education' },
    { id: 'places', label: locale === 'bn' ? 'বসবাসের স্থান' : 'Places Lived' },
    { id: 'contact', label: locale === 'bn' ? 'যোগাযোগ ও গোপনীয়তা' : 'Contact & Privacy' },
    { id: 'interests', label: locale === 'bn' ? 'আগ্রহ ও ভাষা' : 'Interests & Languages' },
  ];

  const [activeSub, setActiveSub] = useState(sections[0].id);
  const currentSub = sections.some((s) => s.id === activeSub) ? activeSub : sections[0].id;

  const p = bundle.personalAbout;

  return (
    <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden">
      <div className="grid grid-cols-1 md:grid-cols-12">
        {/* Left Subsection Navigation */}
        <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 dark:border-[#243B53] p-4 space-y-1 bg-[#F8FAFC]/60 dark:bg-[#0B192C]/40">
          <div className="px-2.5 pb-2 flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#102A43] dark:text-white">
              {locale === 'bn' ? 'সম্পর্কে (About)' : 'About'}
            </h2>
            {isOwner && (
              <button
                type="button"
                onClick={onOpenEdit}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
              >
                <Edit3 className="w-3.5 h-3.5" />
                {locale === 'bn' ? 'সম্পাদনা' : 'Edit'}
              </button>
            )}
          </div>
          <div className="flex md:flex-col gap-1 overflow-x-auto">
            {sections.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSub(sec.id)}
                className={`text-left px-3 py-2 text-xs sm:text-sm rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  currentSub === sec.id
                    ? 'bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#2563EB] dark:text-white font-semibold'
                    : 'text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452]'
                }`}
              >
                {sec.label}
              </button>
            ))}
          </div>
        </div>

        {/* Right Structured Detail Panel */}
        <div className="md:col-span-8 p-5 sm:p-6">
          {bundle.actorType === 'PERSONAL' && p && (
            <>
              {currentSub === 'overview' && (
                <div>
                  <InfoRow
                    icon={Info}
                    label={locale === 'bn' ? 'সংক্ষিপ্ত পরিচয় (Bio)' : 'Bio'}
                    value={p.bio}
                    privacyScope={fp.bio}
                    isOwner={isOwner}
                    locale={locale}
                  />
                  <InfoRow
                    icon={Briefcase}
                    label={locale === 'bn' ? 'বর্তমান কর্মস্থল' : 'Workplace'}
                    value={p.workplace}
                    privacyScope={fp.workplace}
                    isOwner={isOwner}
                    locale={locale}
                  />
                  <InfoRow
                    icon={MapPin}
                    label={locale === 'bn' ? 'বর্তমান শহর' : 'Current City'}
                    value={p.location}
                    privacyScope={fp.location}
                    isOwner={isOwner}
                    locale={locale}
                  />
                </div>
              )}

              {currentSub === 'work_edu' && (
                <div>
                  <InfoRow
                    icon={Briefcase}
                    label={locale === 'bn' ? 'পেশা / কর্মস্থল' : 'Work'}
                    value={p.workplace}
                    privacyScope={fp.workplace}
                    isOwner={isOwner}
                    locale={locale}
                  />
                  <InfoRow
                    icon={GraduationCap}
                    label={locale === 'bn' ? 'শিক্ষা' : 'Education'}
                    value={p.education}
                    privacyScope={fp.education}
                    isOwner={isOwner}
                    locale={locale}
                  />
                </div>
              )}

              {currentSub === 'places' && (
                <div>
                  <InfoRow
                    icon={MapPin}
                    label={locale === 'bn' ? 'বর্তমান শহর' : 'Current City'}
                    value={p.location}
                    privacyScope={fp.location}
                    isOwner={isOwner}
                    locale={locale}
                  />
                  <InfoRow
                    icon={MapPin}
                    label={locale === 'bn' ? 'নিজ শহর (Hometown)' : 'Hometown'}
                    value={p.hometown}
                    privacyScope={fp.hometown}
                    isOwner={isOwner}
                    locale={locale}
                  />
                  <div className="py-3.5 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <Globe className="w-4 h-4 mt-0.5 text-[#2563EB] shrink-0" />
                      <div>
                        <div className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                          {locale === 'bn' ? 'পূর্বে বসবাসকৃত স্থান' : 'Places Lived'}
                        </div>
                        <div className="text-sm font-medium mt-1">
                          {(p.placesLived ?? []).length > 0
                            ? p.placesLived.join(' · ')
                            : locale === 'bn'
                            ? 'কোনো স্থান যোগ করা হয়নি'
                            : 'No previous cities listed'}
                        </div>
                      </div>
                    </div>
                    <PrivacyPill scope={fp.placesLived} isOwner={isOwner} locale={locale} />
                  </div>
                </div>
              )}

              {currentSub === 'contact' && (
                <div>
                  <InfoRow
                    icon={Mail}
                    label={locale === 'bn' ? 'যোগাযোগের ইমেইল' : 'Contact Email'}
                    value={p.contactEmail}
                    privacyScope={fp.contactEmail ?? 'ONLY_ME'}
                    isOwner={isOwner}
                    locale={locale}
                  />
                  <InfoRow
                    icon={Phone}
                    label={locale === 'bn' ? 'ফোন নম্বর' : 'Contact Phone'}
                    value={p.contactPhone}
                    privacyScope={fp.contactPhone ?? 'ONLY_ME'}
                    isOwner={isOwner}
                    locale={locale}
                  />
                  <InfoRow
                    icon={Link2}
                    label={locale === 'bn' ? 'ওয়েবসাইট' : 'Website'}
                    value={p.website}
                    privacyScope={fp.website}
                    isOwner={isOwner}
                    locale={locale}
                    isLink
                  />
                  <div className="py-3.5 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <Globe className="w-4 h-4 mt-0.5 text-[#12B8A6] shrink-0" />
                      <div>
                        <div className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                          {locale === 'bn' ? 'সোশ্যাল ও কমিউনিটি লিংক' : 'Social Links'}
                        </div>
                        <div className="mt-1 space-y-1">
                          {(p.socialLinks ?? []).length > 0 ? (
                            p.socialLinks.map((l, idx) => (
                              <div key={idx} className="text-sm">
                                <span className="font-semibold">{l.label}:</span>{' '}
                                <a
                                  href={l.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#2563EB] hover:underline break-all"
                                >
                                  {l.url}
                                </a>
                              </div>
                            ))
                          ) : (
                            <span className="text-sm italic text-slate-400">
                              {locale === 'bn' ? 'কোনো লিংক নেই' : 'No social links added'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <PrivacyPill scope={fp.socialLinks} isOwner={isOwner} locale={locale} />
                  </div>
                </div>
              )}

              {currentSub === 'interests' && (
                <div>
                  <div className="py-3.5 flex items-start justify-between gap-4 border-b border-slate-100 dark:border-[#243B53]">
                    <div className="flex items-start gap-3">
                      <Heart className="w-4 h-4 mt-0.5 text-rose-500 shrink-0" />
                      <div>
                        <div className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                          {locale === 'bn' ? 'আগ্রহের বিষয়' : 'Civic & Personal Interests'}
                        </div>
                        <div className="text-sm font-medium mt-1">
                          {(p.interests ?? []).length > 0
                            ? p.interests.join(' · ')
                            : 'None shared'}
                        </div>
                      </div>
                    </div>
                    <PrivacyPill scope={fp.interests} isOwner={isOwner} locale={locale} />
                  </div>
                  <div className="py-3.5 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <Languages className="w-4 h-4 mt-0.5 text-[#12B8A6] shrink-0" />
                      <div>
                        <div className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                          {locale === 'bn' ? 'ভাষা' : 'Languages'}
                        </div>
                        <div className="text-sm font-medium mt-1">
                          {(p.languages ?? []).length > 0
                            ? p.languages.join(' · ')
                            : 'Not specified'}
                        </div>
                      </div>
                    </div>
                    <PrivacyPill scope={fp.languages} isOwner={isOwner} locale={locale} />
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
