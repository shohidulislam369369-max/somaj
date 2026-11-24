import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileText,
  Film,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Paperclip,
  Save,
  Shield,
  Trash2,
  X,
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
  PROBLEM_CATEGORIES,
  ProblemUrgency,
  URGENCY_LABELS,
} from '../lib/taxonomy.ts';
import {
  ActiveActor,
  Locale,
  PostItem,
  ProblemAttachmentItem,
} from '../types/somaj.ts';

interface ProblemComposerModalProps {
  open: boolean;
  locale: Locale;
  activeActor: ActiveActor | null;
  isSignedIn: boolean;
  initialCategory?: string;
  initialSubcategory?: string;
  initialPrefill?: {
    title?: string;
    division?: string;
    district?: string;
    area?: string;
  } | null;
  onClose: () => void;
  onRequireSignIn: () => void;
  onPublished: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function ProblemComposerModal({
  open,
  locale,
  activeActor,
  isSignedIn,
  initialCategory,
  initialSubcategory,
  initialPrefill,
  onClose,
  onRequireSignIn,
  onPublished,
  onToast,
}: ProblemComposerModalProps) {
  const [step, setStep] = useState<'edit' | 'preview'>('edit');
  const [editingDraftId, setEditingDraftId] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<PostItem[]>([]);
  const [loadingDrafts, setLoadingDrafts] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(PROBLEM_CATEGORIES[0].id);
  const [subcategory, setSubcategory] = useState(PROBLEM_CATEGORIES[0].subcategories[0].id);
  const [body, setBody] = useState('');

  const [country, setCountry] = useState('Bangladesh');
  const [division, setDivision] = useState('');
  const [district, setDistrict] = useState('');
  const [area, setArea] = useState('');
  const [preciseLocation, setPreciseLocation] = useState('');
  const [sharePreciseLocation, setSharePreciseLocation] = useState(false);

  const [attachments, setAttachments] = useState<ProblemAttachmentItem[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  const [urgency, setUrgency] = useState<ProblemUrgency>('MEDIUM');
  const [suggestedSolution, setSuggestedSolution] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [tags, setTags] = useState<string[]>([]);

  const [visibility, setVisibility] = useState<'PUBLIC' | 'CONNECTIONS' | 'ONLY_ME'>('PUBLIC');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [isSensitive, setIsSensitive] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);

  const activeCategoryDef = useMemo(
    () => PROBLEM_CATEGORIES.find((c) => c.id === category) ?? PROBLEM_CATEGORIES[0],
    [category],
  );

  useEffect(() => {
    if (!open) return;
    setStep('edit');
    if (initialCategory && PROBLEM_CATEGORIES.some((c) => c.id === initialCategory)) {
      setCategory(initialCategory);
      const cat = PROBLEM_CATEGORIES.find((c) => c.id === initialCategory)!;
      if (initialSubcategory && cat.subcategories.some((s) => s.id === initialSubcategory)) {
        setSubcategory(initialSubcategory);
      } else {
        setSubcategory(cat.subcategories[0].id);
      }
    }
    if (initialPrefill) {
      if (initialPrefill.title) setTitle(initialPrefill.title);
      if (initialPrefill.division) setDivision(initialPrefill.division);
      if (initialPrefill.district) setDistrict(initialPrefill.district);
      if (initialPrefill.area) setArea(initialPrefill.area);
    }
  }, [open, initialCategory, initialSubcategory, initialPrefill]);

  useEffect(() => {
    if (!open || !isSignedIn) return;
    let mounted = true;
    void (async () => {
      const tok = await getActiveAuthToken();
      if (mounted) setAuthToken(tok);
    })();
    setLoadingDrafts(true);
    apiRequest<PostItem[]>('/problems/drafts', { actor: activeActor, locale })
      .then((rows) => {
        if (mounted) setDrafts(rows);
      })
      .catch(() => {
        if (mounted) setDrafts([]);
      })
      .finally(() => {
        if (mounted) setLoadingDrafts(false);
      });
    return () => {
      mounted = false;
    };
  }, [open, isSignedIn, activeActor, locale]);

  if (!open) return null;

  const resetForm = () => {
    setStep('edit');
    setEditingDraftId(null);
    setTitle('');
    setCategory(PROBLEM_CATEGORIES[0].id);
    setSubcategory(PROBLEM_CATEGORIES[0].subcategories[0].id);
    setBody('');
    setCountry('Bangladesh');
    setDivision('');
    setDistrict('');
    setArea('');
    setPreciseLocation('');
    setSharePreciseLocation(false);
    setAttachments([]);
    setUrgency('MEDIUM');
    setSuggestedSolution('');
    setTagInput('');
    setTags([]);
    setVisibility('PUBLIC');
    setIsAnonymous(false);
    setIsSensitive(false);
  };

  const handleLoadDraft = (draft: PostItem) => {
    setEditingDraftId(draft.id);
    setTitle(draft.title || '');
    const catId = PROBLEM_CATEGORIES.some((c) => c.id === draft.problemCategory)
      ? draft.problemCategory
      : PROBLEM_CATEGORIES[0].id;
    setCategory(catId);
    const catDef = PROBLEM_CATEGORIES.find((c) => c.id === catId)!;
    setSubcategory(
      catDef.subcategories.some((s) => s.id === draft.problemSubcategory)
        ? draft.problemSubcategory
        : catDef.subcategories[0].id,
    );
    setBody(draft.body || '');
    setCountry(draft.problemCountry || 'Bangladesh');
    setDivision(draft.problemDivision || '');
    setDistrict(draft.problemDistrict || '');
    setArea(draft.problemArea || '');
    setPreciseLocation(draft.problemPreciseLocation || '');
    setSharePreciseLocation(Boolean(draft.problemSharePreciseLocation));
    setAttachments(draft.problemAttachments ?? []);
    setUrgency((draft.problemUrgency as ProblemUrgency) || 'MEDIUM');
    setSuggestedSolution(draft.problemSuggestedSolution || '');
    setTags(draft.problemTags ?? []);
    setVisibility(
      draft.visibility === 'ONLY_ME' || draft.visibility === 'CONNECTIONS'
        ? draft.visibility
        : 'PUBLIC',
    );
    setIsAnonymous(Boolean(draft.isAnonymous));
    setIsSensitive(Boolean(draft.isSensitive));
    setStep('edit');
    onToast(locale === 'bn' ? 'সংরক্ষিত খসড়া লোড করা হয়েছে।' : 'Draft loaded.');
  };

  const handleDeleteDraft = async (draftId: number) => {
    try {
      await apiRequest(`/problems/drafts/${draftId}`, {
        method: 'DELETE',
        actor: activeActor,
        locale,
      });
      setDrafts((prev) => prev.filter((d) => d.id !== draftId));
      if (editingDraftId === draftId) {
        setEditingDraftId(null);
      }
      onToast(locale === 'bn' ? 'খসড়া মুছে ফেলা হয়েছে।' : 'Draft deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete draft', 'error');
    }
  };

  const handleAttachmentFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 6 - attachments.length);
    e.target.value = '';
    if (files.length === 0) return;

    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }

    setUploadingFiles(true);
    try {
      const uploaded: ProblemAttachmentItem[] = [];
      for (const file of files) {
        if (file.size > 25 * 1024 * 1024) {
          onToast(
            locale === 'bn'
              ? `${file.name} ফাইলটি ২৫ মেগাবাইটের বেশি।`
              : `${file.name} exceeds 25 MB limit.`,
            'error',
          );
          continue;
        }
        const res = await uploadProblemAttachment(file);
        uploaded.push(res);
      }
      if (uploaded.length > 0) {
        setAttachments((prev) => [...prev, ...uploaded].slice(0, 6));
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploadingFiles(false);
    }
  };

  const addTag = () => {
    const clean = tagInput.trim().replace(/^#+/, '').slice(0, 36);
    if (!clean) return;
    if (!tags.includes(clean) && tags.length < 8) {
      setTags((prev) => [...prev, clean]);
    }
    setTagInput('');
  };

  const composedLocation =
    [area.trim(), district.trim(), division.trim()].filter(Boolean).join(', ') || country.trim();

  const validateBeforePublishOrPreview = (): boolean => {
    if (!title.trim()) {
      onToast(locale === 'bn' ? 'সমস্যার শিরোনাম লিখুন।' : 'Please enter a problem title.', 'error');
      return false;
    }
    if (!body.trim()) {
      onToast(
        locale === 'bn' ? 'সমস্যার বিস্তারিত বিবরণ লিখুন।' : 'Please describe the problem.',
        'error',
      );
      return false;
    }
    if (!area.trim() && !district.trim() && !division.trim()) {
      onToast(
        locale === 'bn'
          ? 'কমপক্ষে জেলা বা এলাকার নাম উল্লেখ করুন।'
          : 'Please enter at least a District/City or Area.',
        'error',
      );
      return false;
    }
    return true;
  };

  const handleSaveDraft = async () => {
    if (!isSignedIn) return onRequireSignIn();
    setSavingDraft(true);
    try {
      const payload = {
        postType: 'problem' as const,
        sourceLocale: locale,
        title: title.trim() || (locale === 'bn' ? 'খসড়া প্রতিবেদন' : 'Untitled Draft'),
        body: body.trim(),
        problemCategory: category,
        problemSubcategory: subcategory,
        problemLocation: composedLocation,
        problemCountry: country.trim() || 'Bangladesh',
        problemDivision: division.trim(),
        problemDistrict: district.trim(),
        problemArea: area.trim(),
        problemPreciseLocation: preciseLocation.trim(),
        problemSharePreciseLocation: sharePreciseLocation,
        problemUrgency: urgency,
        problemSuggestedSolution: suggestedSolution.trim(),
        problemTags: tags,
        problemAttachments: attachments,
        problemIsDraft: true,
        isSensitive,
        isAnonymous,
        visibility,
      };

      if (editingDraftId) {
        const updated = await apiRequest<PostItem>(`/problems/drafts/${editingDraftId}`, {
          method: 'PATCH',
          body: payload,
          actor: activeActor,
          locale,
        });
        setDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      } else {
        const created = await apiRequest<PostItem>('/posts', {
          method: 'POST',
          body: payload,
          actor: activeActor,
          locale,
        });
        setEditingDraftId(created.id);
        setDrafts((prev) => [created, ...prev]);
      }
      onToast(locale === 'bn' ? 'খসড়া সংরক্ষণ করা হয়েছে।' : 'Draft saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save draft', 'error');
    } finally {
      setSavingDraft(false);
    }
  };

  const handlePublish = async () => {
    if (!isSignedIn) return onRequireSignIn();
    if (!validateBeforePublishOrPreview()) return;
    setSubmitting(true);
    try {
      const payload = {
        postType: 'problem' as const,
        sourceLocale: locale,
        title: title.trim(),
        body: body.trim(),
        problemCategory: category,
        problemSubcategory: subcategory,
        problemLocation: composedLocation,
        problemCountry: country.trim() || 'Bangladesh',
        problemDivision: division.trim(),
        problemDistrict: district.trim(),
        problemArea: area.trim(),
        problemPreciseLocation: preciseLocation.trim(),
        problemSharePreciseLocation: sharePreciseLocation,
        problemUrgency: urgency,
        problemSuggestedSolution: suggestedSolution.trim(),
        problemTags: tags,
        problemAttachments: attachments,
        mediaUrls: attachments.filter((a) => a.type === 'image').map((a) => a.url).slice(0, 4),
        problemIsDraft: false,
        isSensitive,
        isAnonymous,
        visibility,
      };

      if (editingDraftId) {
        await apiRequest(`/problems/drafts/${editingDraftId}`, {
          method: 'PATCH',
          body: { ...payload, publish: true },
          actor: activeActor,
          locale,
        });
      } else {
        await apiRequest('/posts', {
          method: 'POST',
          body: payload,
          actor: activeActor,
          locale,
        });
      }

      resetForm();
      onClose();
      await onPublished();
      onToast(
        locale === 'bn'
          ? 'সমস্যার প্রতিবেদন সফলভাবে জমা হয়েছে।'
          : 'Problem report submitted successfully.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to submit problem report', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const visibilityLabel =
    visibility === 'PUBLIC'
      ? locale === 'bn'
        ? 'সবার জন্য উন্মুক্ত'
        : 'Public'
      : visibility === 'CONNECTIONS'
      ? locale === 'bn'
        ? 'সীমিত দর্শক (কানেকশন)'
        : 'Limited Audience'
      : locale === 'bn'
      ? 'শুধু আমি (ব্যক্তিগত)'
      : 'Private (Only Me)';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="problem-composer-title"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[94dvh] flex flex-col bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
      >
        {/* Top Modal Bar */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between gap-3 bg-white dark:bg-[#102A43]">
          <div>
            <h2
              id="problem-composer-title"
              className="text-base sm:text-lg font-bold text-[#102A43] dark:text-white"
            >
              {step === 'preview'
                ? locale === 'bn'
                  ? 'প্রতিবেদন প্রিভিউ'
                  : 'Preview Problem Report'
                : locale === 'bn'
                ? 'সমস্যা জানান'
                : 'Report a Problem'}
            </h2>
            <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn'
                ? 'সহজ ধাপে আপনার এলাকার সমস্যা সবার সামনে তুলে ধরুন'
                : 'Share clear details so the community and responders can help'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={locale === 'bn' ? 'বন্ধ করুন' : 'Close'}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-5">
          {/* Emergency Disclaimer */}
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>
              {locale === 'bn'
                ? 'তাৎক্ষণিক জীবন বা নিরাপত্তা ঝুঁকির ক্ষেত্রে অনুগ্রহ করে জাতীয় জরুরি সেবা (৯৯৯) বা নিকটস্থ কর্তৃপক্ষের সাথে সরাসরি যোগাযোগ করুন।'
                : 'For immediate emergencies or life-safety threats, contact local emergency services (999) directly.'}
            </span>
          </div>

          {/* Saved Drafts Bar */}
          {step === 'edit' && (loadingDrafts || drafts.length > 0) && (
            <div className="p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] space-y-2">
              <div className="text-xs font-semibold text-[#102A43] dark:text-white flex items-center justify-between">
                <span>
                  {locale === 'bn'
                    ? `সংরক্ষিত খসড়া (${drafts.length})`
                    : `Saved Drafts (${drafts.length})`}
                </span>
                {loadingDrafts && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />}
              </div>
              {drafts.length > 0 && (
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {drafts.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between gap-2 text-xs bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-lg px-2.5 py-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => handleLoadDraft(d)}
                        className="text-left flex-1 min-w-0 truncate font-medium text-[#102A43] dark:text-white hover:text-[#2563EB]"
                      >
                        {d.title || (locale === 'bn' ? 'শিরোনামহীন খসড়া' : 'Untitled draft')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteDraft(d.id)}
                        aria-label="Delete draft"
                        className="p-1.5 text-[#526077] hover:text-red-600 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {step === 'edit' ? (
            <>
              {/* Section 1: Title, Category & Subcategory */}
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                    {locale === 'bn' ? 'সমস্যার শিরোনাম *' : 'Problem Title *'}
                  </label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={180}
                    placeholder={
                      locale === 'bn'
                        ? 'সংক্ষেপে সমস্যাটি লিখুন (যেমন: মিরপুর ১০ নম্বরে রাস্তার গর্ত)'
                        : 'Clear short title of the problem...'
                    }
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                      {locale === 'bn' ? 'মূল বিভাগ *' : 'Main Category *'}
                    </label>
                    <select
                      value={category}
                      onChange={(e) => {
                        const nextCatId = e.target.value;
                        setCategory(nextCatId);
                        const nextCat = PROBLEM_CATEGORIES.find((c) => c.id === nextCatId);
                        if (nextCat?.subcategories[0]) {
                          setSubcategory(nextCat.subcategories[0].id);
                        }
                      }}
                      className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                    >
                      {PROBLEM_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.icon} {locale === 'bn' ? c.labelBn : c.labelEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                      {locale === 'bn' ? 'উপ-বিভাগ *' : 'Subcategory *'}
                    </label>
                    <select
                      value={subcategory}
                      onChange={(e) => setSubcategory(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                    >
                      {activeCategoryDef.subcategories.map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {locale === 'bn' ? sub.labelBn : sub.labelEn}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Section 2: Description & Location */}
              <div className="space-y-3.5 pt-3 border-t border-slate-100 dark:border-[#243B53]">
                <div>
                  <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                    {locale === 'bn' ? 'বিস্তারিত বিবরণ *' : 'Detailed Description *'}
                  </label>
                  <textarea
                    rows={4}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    maxLength={5000}
                    placeholder={
                      locale === 'bn'
                        ? 'কী ঘটেছে, কবে থেকে সমস্যাটি চলছে এবং কারা ক্ষতিগ্রস্ত হচ্ছেন তা পরিষ্কারভাবে লিখুন...'
                        : 'Describe what happened, when it occurred, and who is affected...'
                    }
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#102A43] dark:text-slate-200">
                    <MapPin className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>{locale === 'bn' ? 'এলাকার তথ্য *' : 'Location Details *'}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      placeholder={locale === 'bn' ? 'দেশ (Bangladesh)' : 'Country'}
                      className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                    />
                    <input
                      value={division}
                      onChange={(e) => setDivision(e.target.value)}
                      placeholder={locale === 'bn' ? 'বিভাগ / প্রদেশ (যেমন: ঢাকা)' : 'Division / State'}
                      className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                    />
                    <input
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      placeholder={locale === 'bn' ? 'জেলা / শহর (যেমন: গাজীপুর)' : 'District / City *'}
                      className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                    />
                    <input
                      value={area}
                      onChange={(e) => setArea(e.target.value)}
                      placeholder={locale === 'bn' ? 'এলাকা / মহল্লা (যেমন: মিরপুর ১০)' : 'Area / Neighborhood *'}
                      className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                    />
                  </div>

                  <input
                    value={preciseLocation}
                    onChange={(e) => setPreciseLocation(e.target.value)}
                    placeholder={
                      locale === 'bn'
                        ? 'সুনির্দিষ্ট ঠিকানা / ল্যান্ডমার্ক (ঐচ্ছিক)'
                        : 'Optional precise address / landmark'
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                  />

                  {preciseLocation.trim() && (
                    <label className="flex items-start gap-2.5 text-xs text-[#526077] dark:text-[#9FB3C8] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sharePreciseLocation}
                        onChange={(e) => setSharePreciseLocation(e.target.checked)}
                        className="mt-0.5 rounded accent-[#2563EB]"
                      />
                      <span>
                        {locale === 'bn'
                          ? 'আমি এই সুনির্দিষ্ট ঠিকানাটি সবার সামনে দেখাতে সম্মতি দিচ্ছি (না টিক দিলে শুধু এলাকা ও জেলা দেখাবে)।'
                          : 'I explicitly permit sharing this precise address publicly (otherwise only Area and District are shown).'}
                      </span>
                    </label>
                  )}
                </div>
              </div>

              {/* Section 3: Evidence Attachments */}
              <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-[#243B53]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#102A43] dark:text-slate-200 flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 text-[#2563EB]" />
                    {locale === 'bn'
                      ? 'ছবি, ভিডিও বা ডকুমেন্ট সংযুক্ত করুন'
                      : 'Attach Photos, Videos or Documents'}
                  </span>
                  <label className="inline-flex items-center gap-2 min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] hover:border-[#2563EB] cursor-pointer text-[#102A43] dark:text-white">
                    {uploadingFiles ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
                    ) : (
                      <ImagePlus className="w-4 h-4 text-[#2563EB]" />
                    )}
                    <span>
                      {uploadingFiles
                        ? locale === 'bn'
                          ? 'আপলোড হচ্ছে...'
                          : 'Uploading...'
                        : locale === 'bn'
                        ? 'ফাইল যোগ করুন'
                        : 'Add Files'}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,application/pdf,text/plain"
                      multiple
                      disabled={uploadingFiles || attachments.length >= 6}
                      onChange={(e) => void handleAttachmentFiles(e)}
                      className="sr-only"
                    />
                  </label>
                </div>

                {attachments.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {attachments.map((att, idx) => {
                      const previewUrl = withProblemAttachmentToken(
                        att.url,
                        authToken,
                        visibility !== 'PUBLIC',
                      );
                      return (
                        <div
                          key={`${att.url}-${idx}`}
                          className="relative rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] overflow-hidden"
                        >
                          {att.type === 'image' ? (
                            <img
                              src={previewUrl}
                              alt={att.name}
                              className="w-full h-24 object-cover"
                            />
                          ) : att.type === 'video' ? (
                            <div className="h-24 flex flex-col items-center justify-center p-2 text-center text-xs text-[#526077] dark:text-[#9FB3C8]">
                              <Film className="w-5 h-5 text-[#2563EB] mb-1" />
                              <span className="truncate w-full font-medium">{att.name}</span>
                            </div>
                          ) : (
                            <div className="h-24 flex flex-col items-center justify-center p-2 text-center text-xs text-[#526077] dark:text-[#9FB3C8]">
                              <FileText className="w-5 h-5 text-[#12B8A6] mb-1" />
                              <span className="truncate w-full font-medium">{att.name}</span>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setAttachments((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Remove attachment"
                            className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-slate-900/75 text-white inline-flex items-center justify-center hover:bg-red-600"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Section 4: Optional Urgency, Suggested Solution & Tags */}
              <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-[#243B53]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                      {locale === 'bn' ? 'জরুরি মাত্রা (ঐচ্ছিক)' : 'Urgency Level (Optional)'}
                    </label>
                    <select
                      value={urgency}
                      onChange={(e) => setUrgency(e.target.value as ProblemUrgency)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                    >
                      {(Object.keys(URGENCY_LABELS) as ProblemUrgency[]).map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {URGENCY_LABELS[lvl][locale]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                      {locale === 'bn' ? 'ট্যাগ (ঐচ্ছিক)' : 'Tags (Optional)'}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ',') {
                            e.preventDefault();
                            addTag();
                          }
                        }}
                        placeholder={locale === 'bn' ? 'যেমন: জলাবদ্ধতা' : 'e.g., waterlogging'}
                        className="flex-1 min-h-[42px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={addTag}
                        className="px-3 min-h-[42px] text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                      >
                        {locale === 'bn' ? 'যোগ' : 'Add'}
                      </button>
                    </div>
                  </div>
                </div>

                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-2 text-xs text-[#2563EB] dark:text-blue-400">
                    {tags.map((t) => (
                      <span key={t} className="inline-flex items-center gap-1 font-medium">
                        #{t}
                        <button
                          type="button"
                          onClick={() => setTags((prev) => prev.filter((item) => item !== t))}
                          className="text-[#526077] hover:text-red-600"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                    {locale === 'bn'
                      ? 'প্রস্তাবিত সমাধান (ঐচ্ছিক)'
                      : 'Suggested Solution (Optional)'}
                  </label>
                  <textarea
                    rows={2}
                    value={suggestedSolution}
                    onChange={(e) => setSuggestedSolution(e.target.value)}
                    maxLength={2000}
                    placeholder={
                      locale === 'bn'
                        ? 'আপনার মতে কীভাবে এই সমস্যার সমাধান হতে পারে...'
                        : 'Optional idea or action needed to fix this issue...'
                    }
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                  />
                </div>
              </div>

              {/* Section 5: Privacy, Anonymity & Visibility Summary */}
              <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-[#243B53]">
                <div>
                  <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                    {locale === 'bn' ? 'কারা দেখতে পারবে?' : 'Audience / Privacy'}
                  </label>
                  <select
                    value={visibility}
                    onChange={(e) =>
                      setVisibility(e.target.value as 'PUBLIC' | 'CONNECTIONS' | 'ONLY_ME')
                    }
                    className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                  >
                    <option value="PUBLIC">
                      {locale === 'bn' ? 'সবার জন্য উন্মুক্ত (Public)' : 'Public'}
                    </option>
                    <option value="CONNECTIONS">
                      {locale === 'bn'
                        ? 'সীমিত দর্শক / কানেকশন (Limited Audience)'
                        : 'Limited Audience (Connections)'}
                    </option>
                    <option value="ONLY_ME">
                      {locale === 'bn' ? 'শুধু আমি (Private / Only Me)' : 'Private (Only Me)'}
                    </option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={isAnonymous}
                      onChange={(e) => setIsAnonymous(e.target.checked)}
                      className="mt-0.5 rounded accent-[#2563EB]"
                    />
                    <div>
                      <div className="font-semibold text-[#102A43] dark:text-white flex items-center gap-1">
                        <Lock className="w-3.5 h-3.5 text-[#12B8A6]" />
                        {locale === 'bn' ? 'পরিচয় গোপন রাখুন' : 'Report Anonymously'}
                      </div>
                      <div className="text-[#526077] dark:text-[#9FB3C8] mt-0.5">
                        {locale === 'bn'
                          ? 'পাবলিকে আপনার নাম ও ছবি গোপন থাকবে।'
                          : 'Your name & photo stay hidden from others.'}
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={isSensitive}
                      onChange={(e) => setIsSensitive(e.target.checked)}
                      className="mt-0.5 rounded accent-[#2563EB]"
                    />
                    <div>
                      <div className="font-semibold text-[#102A43] dark:text-white flex items-center gap-1">
                        <Shield className="w-3.5 h-3.5 text-amber-500" />
                        {locale === 'bn' ? 'সংবেদনশীল বিষয়' : 'Sensitive Content'}
                      </div>
                      <div className="text-[#526077] dark:text-[#9FB3C8] mt-0.5">
                        {locale === 'bn'
                          ? 'প্রথমে সতর্কবার্তা দিয়ে বিবরণ ঢেকে রাখবে।'
                          : 'Hides graphic details behind a tap warning.'}
                      </div>
                    </div>
                  </label>
                </div>

                {/* Plain-Language Public Visibility Summary */}
                <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/50 text-xs space-y-1">
                  <div className="font-bold text-[#102A43] dark:text-white flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>
                      {locale === 'bn'
                        ? 'অন্যান্য ব্যবহারকারীরা কী দেখতে পারবেন:'
                        : 'What others will see:'}
                    </span>
                  </div>
                  <div className="text-[#526077] dark:text-[#9FB3C8]">
                    •{' '}
                    {locale === 'bn' ? 'প্রতিবেদকের নাম:' : 'Reporter:'}{' '}
                    <strong className="text-[#102A43] dark:text-white">
                      {isAnonymous
                        ? locale === 'bn'
                          ? 'সুরক্ষিত প্রতিবেদক (গোপন)'
                          : 'Protected Reporter (Anonymous)'
                        : activeActor?.displayName || (locale === 'bn' ? 'আপনার নাম' : 'Your Name')}
                    </strong>
                  </div>
                  <div className="text-[#526077] dark:text-[#9FB3C8]">
                    • {locale === 'bn' ? 'দৃশ্যমানতা:' : 'Audience:'}{' '}
                    <strong className="text-[#102A43] dark:text-white">{visibilityLabel}</strong>
                  </div>
                  <div className="text-[#526077] dark:text-[#9FB3C8]">
                    • {locale === 'bn' ? 'প্রদর্শিত অবস্থান:' : 'Visible Location:'}{' '}
                    <strong className="text-[#102A43] dark:text-white">
                      {composedLocation || (locale === 'bn' ? 'নির্ধারিত নয়' : 'Not set')}
                      {preciseLocation.trim() && sharePreciseLocation
                        ? ` (${preciseLocation.trim()})`
                        : ''}
                    </strong>
                  </div>
                </div>
              </div>
            </>
          ) : (
            /* Preview Step */
            <div className="space-y-4">
              <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs text-[#526077] dark:text-[#9FB3C8]">
                  <span className="font-semibold text-[#102A43] dark:text-white">
                    {isAnonymous
                      ? locale === 'bn'
                        ? 'সুরক্ষিত প্রতিবেদক (পরিচয় গোপন)'
                        : 'Protected Reporter'
                      : activeActor?.displayName || (locale === 'bn' ? 'প্রতিবেদক' : 'Reporter')}
                  </span>
                  <span>{visibilityLabel}</span>
                </div>

                <h3 className="text-base sm:text-lg font-bold text-[#102A43] dark:text-white">
                  {title}
                </h3>

                <div className="text-xs text-[#526077] dark:text-[#9FB3C8] flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>{getProblemCategoryLabel(category, locale)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{getProblemSubcategoryLabel(category, subcategory, locale)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#2563EB]" />
                    {composedLocation}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{URGENCY_LABELS[urgency][locale]}</span>
                </div>

                <p className="text-sm text-[#172B4D] dark:text-slate-100 whitespace-pre-line leading-relaxed">
                  {body}
                </p>

                {suggestedSolution.trim() && (
                  <div className="p-3 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] text-xs space-y-1">
                    <div className="font-semibold text-[#102A43] dark:text-white">
                      {locale === 'bn' ? 'প্রস্তাবিত সমাধান' : 'Suggested Solution'}
                    </div>
                    <p className="text-[#526077] dark:text-[#9FB3C8] whitespace-pre-line">
                      {suggestedSolution}
                    </p>
                  </div>
                )}

                {attachments.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {attachments.map((att, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg overflow-hidden border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                      >
                        {att.type === 'image' ? (
                          <img
                            src={withProblemAttachmentToken(
                              att.url,
                              authToken,
                              visibility !== 'PUBLIC',
                            )}
                            alt={att.name}
                            className="w-full h-24 object-cover"
                          />
                        ) : (
                          <div className="h-20 flex items-center justify-center p-2 text-xs text-[#526077] truncate">
                            {att.name}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {locale === 'bn'
                    ? 'জমা দেওয়ার পর এটি প্রাথমিকভাবে "পর্যালোচনাধীন" অবস্থায় প্রদর্শিত হবে।'
                    : 'Once submitted, this report will initially appear as Pending Review.'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer Buttons */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white"
            >
              {locale === 'bn' ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={savingDraft || submitting}
              onClick={() => void handleSaveDraft()}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-white hover:border-[#2563EB] disabled:opacity-50"
            >
              {savingDraft ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4 text-[#2563EB]" />
              )}
              <span>{locale === 'bn' ? 'খসড়া সংরক্ষণ' : 'Save Draft'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {step === 'edit' ? (
              <button
                type="button"
                onClick={() => {
                  if (validateBeforePublishOrPreview()) setStep('preview');
                }}
                className="min-h-[44px] px-5 py-2 text-sm font-bold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700"
              >
                {locale === 'bn' ? 'প্রিভিউ দেখুন' : 'Preview & Submit'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setStep('edit')}
                  className="min-h-[44px] px-4 py-2 text-sm font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-white"
                >
                  {locale === 'bn' ? 'সম্পাদনা করুন' : 'Back to Edit'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handlePublish()}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 text-sm font-bold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {submitting
                      ? locale === 'bn'
                        ? 'জমা হচ্ছে...'
                        : 'Submitting...'
                      : locale === 'bn'
                      ? 'প্রতিবেদন জমা দিন'
                      : 'Submit Report'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
