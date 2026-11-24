import React, { useEffect, useRef, useState } from 'react';
import { AtSign, Camera, CheckCircle2, Copy, KeyRound, Loader2, Lock, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { normalizeUsernameInput } from '../lib/username.ts';
import {
  ActiveActor,
  FieldPrivacyScope,
  Locale,
  ProfileViewBundle,
} from '../types/somaj.ts';

interface ProfileEditModalProps {
  bundle: ProfileViewBundle;
  locale: Locale;
  activeActor: ActiveActor | null;
  hasPassword?: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export async function compressProfileImage(file: File, maxDim = 1200): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable'));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => reject(new Error('Could not decode image'));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error('File read error'));
    reader.readAsDataURL(file);
  });
}

function PrivacySelect({
  value,
  onChange,
  label,
}: {
  value: FieldPrivacyScope;
  onChange: (val: FieldPrivacyScope) => void;
  label: string;
}) {
  return (
    <select
      aria-label={`Privacy for ${label}`}
      value={value}
      onChange={(e) => onChange(e.target.value as FieldPrivacyScope)}
      className="px-2 py-1 text-[11px] rounded-md border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#526077] dark:text-[#9FB3C8]"
    >
      <option value="PUBLIC">Public</option>
      <option value="CONNECTIONS">Connections</option>
      <option value="ONLY_ME">Only me</option>
    </select>
  );
}

export function ProfileEditModal({
  bundle,
  locale,
  activeActor,
  hasPassword = false,
  onClose,
  onSaved,
  onToast,
}: ProfileEditModalProps) {
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const p = bundle.personalAbout;

  const [username, setUsername] = useState(bundle.handleOrSlug ?? '');
  const [usernameCheck, setUsernameCheck] = useState<{
    checking: boolean;
    available: boolean | null;
    error?: string;
  }>({ checking: false, available: null });

  const [passwordSectionOpen, setPasswordSectionOpen] = useState(false);
  const [passwordSetDone, setPasswordSetDone] = useState(hasPassword);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [displayName, setDisplayName] = useState(bundle.displayName);
  const [avatarUrl, setAvatarUrl] = useState(bundle.avatarUrl);
  const [shareAvatarPost, setShareAvatarPost] = useState(true);
  const [coverUrl, setCoverUrl] = useState(bundle.coverUrl);
  const [coverPositionY, setCoverPositionY] = useState(bundle.coverPositionY ?? 50);
  const [privacyLevel, setPrivacyLevel] = useState<'PUBLIC' | 'CONNECTIONS' | 'PRIVATE'>(
    bundle.privacyLevel ?? 'PUBLIC',
  );
  const [fieldPrivacy, setFieldPrivacy] = useState<Record<string, FieldPrivacyScope>>(
    bundle.fieldPrivacy ?? {},
  );

  // Personal fields
  const [bio, setBio] = useState(p?.bio ?? '');
  const [location, setLocation] = useState(p?.location ?? '');
  const [hometown, setHometown] = useState(p?.hometown ?? '');
  const [placesLived, setPlacesLived] = useState((p?.placesLived ?? []).join(', '));
  const [workplace, setWorkplace] = useState(p?.workplace ?? '');
  const [education, setEducation] = useState(p?.education ?? '');
  const [website, setWebsite] = useState(p?.website ?? '');
  const [contactEmail, setContactEmail] = useState(p?.contactEmail ?? '');
  const [contactPhone, setContactPhone] = useState(p?.contactPhone ?? '');
  const [languages, setLanguages] = useState((p?.languages ?? []).join(', '));
  const [interests, setInterests] = useState((p?.interests ?? []).join(', '));

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const clean = normalizeUsernameInput(username);
    if (!clean || clean === bundle.handleOrSlug.toLowerCase()) {
      setUsernameCheck({ checking: false, available: null });
      return;
    }
    let cancelled = false;
    setUsernameCheck({ checking: true, available: null });
    const timer = setTimeout(() => {
      void apiRequest<{ available: boolean; username: string; error?: string }>(
        `/auth/check-username?username=${encodeURIComponent(clean)}`,
        { actor: activeActor, locale },
      )
        .then((res) => {
          if (cancelled) return;
          setUsernameCheck({ checking: false, available: res.available, error: res.error });
        })
        .catch(() => {
          if (!cancelled) setUsernameCheck({ checking: false, available: null });
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [username, bundle.handleOrSlug, activeActor, locale]);

  const setFP = (key: string, scope: FieldPrivacyScope) => {
    setFieldPrivacy((prev) => ({ ...prev, [key]: scope }));
  };

  const handleSavePassword = async () => {
    if (newPassword.length < 6) {
      onToast(
        locale === 'bn'
          ? 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।'
          : 'Password must be at least 6 characters.',
        'error',
      );
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest('/auth/set-password', {
        method: 'POST',
        body: {
          currentPassword: passwordSetDone ? currentPassword : undefined,
          newPassword,
        },
        actor: activeActor,
        locale,
      });
      setPasswordSetDone(true);
      setCurrentPassword('');
      setNewPassword('');
      setPasswordSectionOpen(false);
      await onSaved();
      onToast(
        locale === 'bn'
          ? 'লগইন পাসওয়ার্ড সেভ হয়েছে। এখন @username দিয়েও লগইন করতে পারবেন।'
          : 'Login password saved. You can now sign in with your @username.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save password', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleImagePick = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'avatar' | 'cover',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressProfileImage(file, kind === 'avatar' ? 512 : 1280);
      if (kind === 'avatar') setAvatarUrl(dataUrl);
      else setCoverUrl(dataUrl);
    } catch {
      onToast('Could not process selected image.', 'error');
    }
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const prevPath = window.location.pathname.toLowerCase();
      const nextCleanUsername = normalizeUsernameInput(username);
      await apiRequest('/profiles/personal', {
        method: 'PATCH',
        body: {
          username: nextCleanUsername,
          displayName: displayName.trim(),
          avatarUrl,
          shareAvatarPost,
          coverUrl,
          coverPositionY,
          bio,
          location,
          hometown,
          placesLived: placesLived.split(',').map((s) => s.trim()).filter(Boolean),
          workplace,
          education,
          website,
          contactEmail,
          contactPhone,
          languages: languages.split(',').map((s) => s.trim()).filter(Boolean),
          interests: interests.split(',').map((s) => s.trim()).filter(Boolean),
          privacyLevel,
          fieldPrivacy,
        },
        actor: activeActor,
        locale,
      });
      if (
        nextCleanUsername &&
        (prevPath === `/@${bundle.handleOrSlug.toLowerCase()}` ||
          prevPath === `/${bundle.handleOrSlug.toLowerCase()}`)
      ) {
        window.history.replaceState(null, '', `/@${nextCleanUsername}`);
      }
      await onSaved();
      onToast(locale === 'bn' ? 'প্রোফাইল আপডেট হয়েছে।' : 'Profile updated successfully.');
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save profile changes', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit Profile"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-[#102A43] dark:text-white">
              {locale === 'bn' ? 'প্রোফাইল সম্পাদনা ও গোপনীয়তা' : 'Edit Profile & Privacy'}
            </h2>
            <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
              {bundle.displayName} · @{bundle.handleOrSlug}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg text-[#526077] hover:bg-slate-100 dark:hover:bg-[#163452]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-5">
          {/* Cover & Avatar Editor */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
              <span>Cover Photo & Avatar</span>
              <div className="flex items-center gap-2">
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleImagePick(e, 'cover')}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => coverInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-[#2563EB] hover:underline"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Upload Cover
                </button>
                {coverUrl && (
                  <button
                    type="button"
                    onClick={() => setCoverUrl('')}
                    className="inline-flex items-center gap-1 text-red-600 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="relative h-32 rounded-xl overflow-hidden bg-slate-100 dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53]">
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt="Cover preview"
                  style={{ objectPosition: `center ${coverPositionY}%` }}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-r from-[#102A43] via-[#1D4ED8] to-[#12B8A6] opacity-85" />
              )}
            </div>

            {coverUrl && (
              <label className="flex items-center gap-3 text-xs text-[#526077] dark:text-[#9FB3C8]">
                <span className="shrink-0">Cover Focal Y ({coverPositionY}%)</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={coverPositionY}
                  onChange={(e) => setCoverPositionY(Number(e.target.value))}
                  className="flex-1"
                />
              </label>
            )}

            <div className="flex items-center gap-4 pt-1">
              <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-slate-200 dark:border-[#243B53] bg-[#102A43] text-white flex items-center justify-center font-bold text-xl shrink-0">
                {avatarUrl ? (
                  <img src={avatarUrl} alt="Avatar preview" className="w-full h-full object-cover" />
                ) : (
                  displayName.charAt(0).toUpperCase()
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleImagePick(e, 'avatar')}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:bg-slate-50 dark:hover:bg-[#163452]"
                >
                  Change Photo
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    Remove Photo
                  </button>
                )}
              </div>
            </div>
            {avatarUrl && avatarUrl !== bundle.avatarUrl && (
              <label className="flex items-center gap-2 text-xs text-[#102A43] dark:text-slate-200 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={shareAvatarPost}
                  onChange={(e) => setShareAvatarPost(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span>
                  {locale === 'bn'
                    ? 'প্রোফাইলে নতুন প্রোফাইল ছবি পোস্ট হিসেবে দেখান'
                    : 'Share new profile picture as a post on your profile'}
                </span>
              </label>
            )}
          </div>

          {/* Editable @username & Profile Link */}
          <div className="pt-3 border-t border-slate-100 dark:border-[#243B53] space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#102A43] dark:text-white inline-flex items-center gap-1.5">
                    <AtSign className="w-3.5 h-3.5 text-[#2563EB]" />
                    {locale === 'bn' ? '@ইউজারনেম (প্রোফাইল লিংক ও লগইন)' : '@username (Profile Link & Login)'}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const clean = normalizeUsernameInput(username) || bundle.handleOrSlug;
                      const url = `${window.location.origin}/@${clean}`;
                      try {
                        await navigator.clipboard.writeText(url);
                        onToast(locale === 'bn' ? 'প্রোফাইল লিংক কপি হয়েছে।' : 'Profile link copied.');
                      } catch {
                        onToast(url);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                  >
                    <Copy className="w-3 h-3" />
                    {locale === 'bn' ? 'লিংক কপি' : 'Copy link'}
                  </button>
                </div>

                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-[#2563EB]">
                    @
                  </span>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(normalizeUsernameInput(e.target.value))}
                    placeholder="username"
                    className="w-full min-h-[42px] pl-7 pr-9 py-2 text-sm font-mono-tabular rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                  />
                  {usernameCheck.checking && (
                    <Loader2 className="w-4 h-4 animate-spin text-[#526077] absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                  {!usernameCheck.checking && usernameCheck.available === true && (
                    <CheckCircle2 className="w-4 h-4 text-[#12B8A6] absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#526077] dark:text-[#9FB3C8] font-mono-tabular">
                    {locale === 'bn' ? 'প্রোফাইল লিংক:' : 'Profile link:'}{' '}
                    <span className="font-semibold text-[#102A43] dark:text-slate-200">
                      /@{normalizeUsernameInput(username) || bundle.handleOrSlug}
                    </span>
                  </span>
                  {usernameCheck.error ? (
                    <span className="text-red-600 dark:text-red-400 font-medium">
                      {usernameCheck.error}
                    </span>
                  ) : usernameCheck.available === true ? (
                    <span className="text-[#12B8A6] font-semibold">
                      {locale === 'bn' ? 'ব্যবহারযোগ্য' : 'Available'}
                    </span>
                  ) : (
                    <span className="text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn'
                        ? 'যেকোনো সময় পরিবর্তন করা যাবে'
                        : 'Can be edited anytime'}
                    </span>
                  )}
                </div>
              </div>

              {/* Password management for @username login */}
              <div className="rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#102A43] dark:text-white">
                    <KeyRound className="w-3.5 h-3.5 text-[#12B8A6]" />
                    <span>
                      {passwordSetDone
                        ? locale === 'bn'
                          ? '@username লগইন পাসওয়ার্ড পরিবর্তন'
                          : 'Change @username Login Password'
                        : locale === 'bn'
                          ? '@username দিয়ে লগইন করতে পাসওয়ার্ড সেট করুন'
                          : 'Set Password for @username Login'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPasswordSectionOpen((v) => !v)}
                    className="text-xs font-semibold text-[#2563EB] hover:underline whitespace-nowrap"
                  >
                    {passwordSectionOpen
                      ? locale === 'bn'
                        ? 'বন্ধ করুন'
                        : 'Hide'
                      : passwordSetDone
                        ? locale === 'bn'
                          ? 'পাসওয়ার্ড বদলান'
                          : 'Update'
                        : locale === 'bn'
                          ? 'পাসওয়ার্ড সেট করুন'
                          : 'Set Password'}
                  </button>
                </div>

                {passwordSectionOpen && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {passwordSetDone && (
                      <input
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder={locale === 'bn' ? 'বর্তমান পাসওয়ার্ড' : 'Current password'}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                      />
                    )}
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder={
                        locale === 'bn' ? 'নতুন পাসওয়ার্ড (৬+ অক্ষর)' : 'New password (6+ chars)'
                      }
                      className={`px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] ${
                        passwordSetDone ? '' : 'sm:col-span-2'
                      }`}
                    />
                    <div className="sm:col-span-2 flex justify-end">
                      <button
                        type="button"
                        disabled={savingPassword}
                        onClick={() => void handleSavePassword()}
                        className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#102A43] dark:bg-[#2563EB] text-white disabled:opacity-50"
                      >
                        {savingPassword
                          ? locale === 'bn'
                            ? 'সেভ হচ্ছে...'
                            : 'Saving...'
                          : locale === 'bn'
                            ? 'পাসওয়ার্ড সেভ করুন'
                            : 'Save Password'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

          {/* Core Identity & Overall Privacy */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-[#243B53]">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                Display Name
              </span>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8] inline-flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Overall Profile Visibility
              </span>
              <select
                value={privacyLevel}
                onChange={(e) =>
                  setPrivacyLevel(e.target.value as 'PUBLIC' | 'CONNECTIONS' | 'PRIVATE')
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              >
                <option value="PUBLIC">Public (Anyone on SOMAJ)</option>
                <option value="CONNECTIONS">Connections Only</option>
                <option value="PRIVATE">Private (Only Me)</option>
              </select>
            </label>
          </div>

          <div className="space-y-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">Bio</span>
                  <PrivacySelect
                    label="Bio"
                    value={fieldPrivacy.bio ?? 'PUBLIC'}
                    onChange={(v) => setFP('bio', v)}
                  />
                </div>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Workplace
                    </span>
                    <PrivacySelect
                      label="Workplace"
                      value={fieldPrivacy.workplace ?? 'PUBLIC'}
                      onChange={(v) => setFP('workplace', v)}
                    />
                  </div>
                  <input
                    value={workplace}
                    onChange={(e) => setWorkplace(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Education
                    </span>
                    <PrivacySelect
                      label="Education"
                      value={fieldPrivacy.education ?? 'PUBLIC'}
                      onChange={(v) => setFP('education', v)}
                    />
                  </div>
                  <input
                    value={education}
                    onChange={(e) => setEducation(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Current City
                    </span>
                    <PrivacySelect
                      label="Current City"
                      value={fieldPrivacy.location ?? 'PUBLIC'}
                      onChange={(v) => setFP('location', v)}
                    />
                  </div>
                  <input
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Hometown
                    </span>
                    <PrivacySelect
                      label="Hometown"
                      value={fieldPrivacy.hometown ?? 'PUBLIC'}
                      onChange={(v) => setFP('hometown', v)}
                    />
                  </div>
                  <input
                    value={hometown}
                    onChange={(e) => setHometown(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Contact Email
                    </span>
                    <PrivacySelect
                      label="Contact Email"
                      value={fieldPrivacy.contactEmail ?? 'ONLY_ME'}
                      onChange={(v) => setFP('contactEmail', v)}
                    />
                  </div>
                  <input
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                      Contact Phone
                    </span>
                    <PrivacySelect
                      label="Contact Phone"
                      value={fieldPrivacy.contactPhone ?? 'ONLY_ME'}
                      onChange={(v) => setFP('contactPhone', v)}
                    />
                  </div>
                  <input
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Website
                  </span>
                  <input
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Places Lived (comma-separated)
                  </span>
                  <input
                    value={placesLived}
                    onChange={(e) => setPlacesLived(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Languages (comma-separated)
                  </span>
                  <input
                    value={languages}
                    onChange={(e) => setLanguages(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#526077] dark:text-[#9FB3C8]">
                    Interests (comma-separated)
                  </span>
                  <input
                    value={interests}
                    onChange={(e) => setInterests(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />
                </label>
              </div>
            </div>

          <div className="pt-4 border-t border-slate-200 dark:border-[#243B53] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-[#243B53]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
