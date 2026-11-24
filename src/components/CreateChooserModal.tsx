import React from 'react';
import { AlertTriangle, MessageSquarePlus, X } from 'lucide-react';
import { Locale } from '../types/somaj.ts';

interface CreateChooserModalProps {
  open: boolean;
  locale: Locale;
  onClose: () => void;
  onSelect: (choice: 'normal' | 'problem') => void;
}

export function CreateChooserModal({ open, locale, onClose, onSelect }: CreateChooserModalProps) {
  if (!open) return null;

  const choices = [
    {
      id: 'normal' as const,
      icon: MessageSquarePlus,
      accent: 'text-[#2563EB]',
      titleEn: 'Normal Post',
      titleBn: 'সাধারণ পোস্ট',
      descEn:
        'Share status updates, photos, videos, polls, questions, feelings, activities, check-ins, or links in the Feed.',
      descBn:
        'আপনার মনের কথা, ছবি, ভিডিও, পোল, প্রশ্ন, অনুভূতি, চেক-ইন বা লিংক সাধারণ ফিডে শেয়ার করুন।',
    },
    {
      id: 'problem' as const,
      icon: AlertTriangle,
      accent: 'text-amber-600 dark:text-amber-400',
      titleEn: 'Report a Problem',
      titleBn: 'সমস্যা জানান',
      descEn:
        'Report crime & security, accidents, harassment, public service misconduct, or humanitarian issues with identity protection.',
      descBn:
        'অপরাধ, দুর্ঘটনা, হয়রানি, জনসেবা অনিয়ম বা মানবিক সমস্যা রিপোর্ট করুন — পরিচয় সুরক্ষার সুবিধাসহ।',
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-chooser-title"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-6 space-y-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2
              id="create-chooser-title"
              className="text-lg font-bold text-[#102A43] dark:text-white"
            >
              {locale === 'bn' ? 'আপনি কী প্রকাশ করতে চান?' : 'What would you like to publish?'}
            </h2>
            <p className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-0.5">
              {locale === 'bn'
                ? 'সঠিক গন্তব্য নির্বাচন করুন — প্রতিটি ধরন আলাদা জায়গায় প্রকাশিত হয়।'
                : 'Choose one of SOMAJ’s dedicated publishing paths.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close publish menu"
            className="p-2 rounded-lg text-[#526077] hover:bg-slate-100 dark:hover:bg-[#163452]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          {choices.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className="w-full text-left p-4 rounded-xl border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] dark:hover:border-[#2563EB] hover:bg-slate-50 dark:hover:bg-[#163452] transition-colors flex items-start gap-4"
              >
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] shrink-0">
                  <Icon className={`w-5 h-5 ${item.accent}`} />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#102A43] dark:text-white">
                    {locale === 'bn' ? item.titleBn : item.titleEn}
                  </div>
                  <p className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-1 leading-relaxed">
                    {locale === 'bn' ? item.descBn : item.descEn}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
