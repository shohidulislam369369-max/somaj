import React, { useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  AtSign,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogIn,
  Mail,
  Phone,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import { apiRequest, setStoredAuthToken } from '../lib/api.ts';
import { normalizeUsernameInput } from '../lib/username.ts';
import { Locale } from '../types/somaj.ts';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'signup';
  locale: Locale;
  onClose: () => void;
  onAuthenticated: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

export function AuthModal({
  open,
  initialMode = 'login',
  locale,
  onClose,
  onAuthenticated,
  onToast,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [twoFactorChallenge, setTwoFactorChallenge] = useState<{
    challengeToken: string;
    username: string;
    displayName?: string;
  } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');

  const [usernameCheck, setUsernameCheck] = useState<{
    checking: boolean;
    available: boolean | null;
    error?: string;
    clean?: string;
  }>({ checking: false, available: null });

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setErrorMsg('');
      setPhone('');
      setTwoFactorChallenge(null);
      setTwoFactorCode('');
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open || mode !== 'signup') return;
    const raw = normalizeUsernameInput(username);
    if (!raw || raw.length < 3) {
      setUsernameCheck({ checking: false, available: null });
      return;
    }

    let cancelled = false;
    setUsernameCheck({ checking: true, available: null });
    const timer = setTimeout(() => {
      void apiRequest<{ available: boolean; username: string; error?: string }>(
        `/auth/check-username?username=${encodeURIComponent(raw)}`,
        { locale },
      )
        .then((res) => {
          if (cancelled) return;
          setUsernameCheck({
            checking: false,
            available: res.available,
            error: res.error,
            clean: res.username,
          });
        })
        .catch(() => {
          if (!cancelled) setUsernameCheck({ checking: false, available: null });
        });
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, mode, username, locale]);

  if (!open) return null;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        token?: string;
        username: string;
        requiresTwoFactor?: boolean;
        challengeToken?: string;
        displayName?: string;
        user?: { displayName: string };
      }>('/auth/login', {
        method: 'POST',
        body: { identifier: identifier.trim(), password },
        locale,
      });

      if (res.requiresTwoFactor && res.challengeToken) {
        setTwoFactorChallenge({
          challengeToken: res.challengeToken,
          username: res.username,
          displayName: res.displayName ?? res.user?.displayName,
        });
        setTwoFactorCode('');
        return;
      }

      if (!res.token) {
        throw new Error('Authentication token missing');
      }

      setStoredAuthToken(res.token);
      await onAuthenticated();
      onToast(
        locale === 'bn'
          ? `@${res.username} হিসেবে লগইন সম্পন্ন হয়েছে।`
          : `Signed in as @${res.username}.`,
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorChallenge) return;
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        token: string;
        username: string;
        usedRecoveryCode?: boolean;
      }>('/auth/2fa/verify', {
        method: 'POST',
        body: {
          challengeToken: twoFactorChallenge.challengeToken,
          code: twoFactorCode.trim(),
        },
        locale,
      });
      setStoredAuthToken(res.token);
      setTwoFactorChallenge(null);
      setTwoFactorCode('');
      await onAuthenticated();
      onToast(
        res.usedRecoveryCode
          ? locale === 'bn'
            ? `@${res.username} লগইন সম্পন্ন হয়েছে (রিকভারি কোড ব্যবহৃত)।`
            : `Signed in as @${res.username} using a recovery code.`
          : locale === 'bn'
          ? `@${res.username} হিসেবে 2FA যাচাইসহ লগইন সম্পন্ন হয়েছে।`
          : `Signed in as @${res.username}.`,
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        token: string;
        username: string;
      }>('/auth/register', {
        method: 'POST',
        body: {
          displayName: displayName.trim(),
          username: username.trim(),
          email: email.trim(),
          phone: phone.trim(),
          password,
        },
        locale,
      });
      setStoredAuthToken(res.token);
      await onAuthenticated();
      onToast(
        locale === 'bn'
          ? `@${res.username} অ্যাকাউন্ট তৈরি হয়েছে!`
          : `Account @${res.username} created!`,
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setGoogleLoading(true);
    try {
      setStoredAuthToken(null);
      await signInWithPopup(auth, googleAuthProvider);
      await onAuthenticated();
      onToast(
        locale === 'bn'
          ? 'আপনার SOMAJ অ্যাকাউন্টে লগইন সম্পন্ন হয়েছে।'
          : 'Signed in to your SOMAJ Account.',
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed or was cancelled.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const cleanPreview = normalizeUsernameInput(username) || 'username';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'login' ? 'Log In to SOMAJ' : 'Create SOMAJ Account'}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-[#102A43] dark:text-white">
              {twoFactorChallenge
                ? locale === 'bn'
                  ? 'টু-ফ্যাক্টর যাচাইকরণ (2FA)'
                  : 'Two-Factor Verification'
                : mode === 'login'
                ? locale === 'bn'
                  ? 'SOMAJ-এ লগ ইন করুন'
                  : 'Log In to SOMAJ'
                : locale === 'bn'
                  ? 'নতুন অ্যাকাউন্ট তৈরি করুন'
                  : 'Create SOMAJ Account'}
            </h2>
            <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
              {twoFactorChallenge
                ? locale === 'bn'
                  ? `@${twoFactorChallenge.username} অ্যাকাউন্টে প্রবেশ করতে কোড দিন`
                  : `Enter code for @${twoFactorChallenge.username}`
                : locale === 'bn'
                ? 'ইমেইল, ফোন নাম্বার বা @ইউজারনেম এবং একই পাসওয়ার্ড দিয়ে লগইন করুন'
                : 'Sign in with Email, Phone Number, or @username using one password'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-lg text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        {!twoFactorChallenge && (
          <div className="px-6 pt-4">
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg('');
                  setTwoFactorChallenge(null);
                }}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white shadow-xs'
                    : 'text-[#526077] dark:text-[#9FB3C8]'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                {locale === 'bn' ? 'লগ ইন' : 'Log In'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setErrorMsg('');
                  setTwoFactorChallenge(null);
                }}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  mode === 'signup'
                    ? 'bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white shadow-xs'
                    : 'text-[#526077] dark:text-[#9FB3C8]'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                {locale === 'bn' ? 'সাইন আপ' : 'Sign Up'}
              </button>
            </div>
          </div>
        )}

        <div className="p-6 space-y-4">
          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-medium text-red-700 dark:text-red-200">
              {errorMsg}
            </div>
          )}

          {twoFactorChallenge ? (
            <form onSubmit={handleVerifyTwoFactor} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-[#102A43] dark:text-blue-200 leading-relaxed">
                {locale === 'bn'
                  ? 'আপনার Authenticator অ্যাপ (Google Authenticator / Authy) থেকে ৬ ডিজিটের কোড অথবা ৮ অক্ষরের একটি ব্যাকআপ রিকভারি কোড লিখুন।'
                  : 'Enter the 6-digit code from your Authenticator app or an 8-character backup recovery code.'}
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? '২এফএ কোড বা রিকভারি কোড' : '6-Digit 2FA Code or Recovery Code'}
                </span>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#2563EB] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoFocus
                    autoComplete="one-time-code"
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value.toUpperCase())}
                    placeholder="123456"
                    className="w-full min-h-[44px] pl-9 pr-3 py-2 text-base font-bold font-mono-tabular tracking-widest rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorChallenge(null);
                    setTwoFactorCode('');
                    setErrorMsg('');
                  }}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#243B53] text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]"
                >
                  {locale === 'bn' ? 'পেছনে যান' : 'Back'}
                </button>
                <button
                  type="submit"
                  disabled={submitting || twoFactorCode.trim().length < 6}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{locale === 'bn' ? 'যাচাই ও লগ ইন' : 'Verify & Log In'}</span>
                </button>
              </div>
            </form>
          ) : mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'ইমেইল, ফোন নাম্বার বা @ইউজারনেম'
                    : 'Email, Phone Number, or @username'}
                </span>
                <div className="relative">
                  <User className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="name@example.com / 01XXXXXXXXX / @username"
                    className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'পাসওয়ার্ড' : 'Password'}
                </span>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[44px] pl-9 pr-10 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#526077] dark:text-[#9FB3C8]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'ইমেইল, ফোন নাম্বার ও @ইউজারনেম সবগুলোর জন্য একই পাসওয়ার্ড কাজ করবে।'
                    : 'Your single password works for email, phone number, and @username.'}
                </p>
              </label>

              <button
                type="submit"
                disabled={submitting || googleLoading}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{locale === 'bn' ? 'লগ ইন করুন' : 'Log In'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleSignupSubmit} className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'পুরো নাম' : 'Full Name'}
                </span>
                <div className="relative">
                  <User className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={locale === 'bn' ? 'আপনার নাম' : 'e.g. Rahim Uddin'}
                    className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </div>
              </label>

              <div className="space-y-1">
                <span className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? '@ইউজারনেম (প্রোফাইল লিংক ও লগইন)' : '@username (Profile Link & Login)'}
                </span>
                <div className="relative">
                  <AtSign className="w-4 h-4 text-[#2563EB] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(normalizeUsernameInput(e.target.value))}
                    placeholder="rahim_dhaka"
                    className="w-full min-h-[44px] pl-9 pr-9 py-2 text-sm font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                  {usernameCheck.checking && (
                    <Loader2 className="w-4 h-4 animate-spin text-[#526077] absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                  {!usernameCheck.checking && usernameCheck.available === true && (
                    <CheckCircle2 className="w-4 h-4 text-[#12B8A6] absolute right-3 top-1/2 -translate-y-1/2" />
                  )}
                </div>
                <div className="flex items-center justify-between text-[11px] px-0.5">
                  <span className="text-[#526077] dark:text-[#9FB3C8] font-mono-tabular truncate">
                    {locale === 'bn' ? 'প্রোফাইল লিংক:' : 'Profile link:'} /@{cleanPreview}
                  </span>
                  {usernameCheck.error ? (
                    <span className="text-red-600 dark:text-red-400 font-medium">
                      {usernameCheck.error}
                    </span>
                  ) : usernameCheck.available === true ? (
                    <span className="text-[#12B8A6] font-semibold">
                      {locale === 'bn' ? 'ব্যবহারযোগ্য' : 'Available'}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn' ? 'ইমেইল (ঐচ্ছিক)' : 'Email (Optional)'}
                  </span>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    />
                  </div>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn' ? 'ফোন নাম্বার (ঐচ্ছিক)' : 'Phone Number (Optional)'}
                  </span>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                    />
                  </div>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)' : 'Password (min 6 chars)'}
                </span>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[44px] pl-9 pr-10 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#526077] dark:text-[#9FB3C8]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'এই একই পাসওয়ার্ড দিয়ে ইমেইল, ফোন নাম্বার ও @ইউজারনেম সবগুলোতে লগইন করা যাবে।'
                    : 'Use this same password to log in via email, phone number, or @username.'}
                </p>
              </label>

              <button
                type="submit"
                disabled={submitting || googleLoading || usernameCheck.available === false}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{locale === 'bn' ? 'অ্যাকাউন্ট খুলুন' : 'Create Account'}</span>
              </button>
            </form>
          )}

          <div className="relative flex items-center py-1">
            <div className="flex-1 border-t border-slate-200 dark:border-[#243B53]" />
            <span className="px-3 text-[11px] font-medium text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn' ? 'অথবা' : 'OR'}
            </span>
            <div className="flex-1 border-t border-slate-200 dark:border-[#243B53]" />
          </div>

          <button
            type="button"
            disabled={googleLoading || submitting}
            onClick={() => void handleGoogleSignIn()}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#0B192C] hover:bg-slate-50 dark:hover:bg-[#163452] text-sm font-semibold text-[#102A43] dark:text-white transition-colors inline-flex items-center justify-center gap-2"
          >
            {googleLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <span className="w-4 h-4 rounded-full bg-gradient-to-tr from-[#2563EB] to-[#12B8A6] inline-block" />
            )}
            <span>
              {locale === 'bn' ? 'Google দিয়ে চালিয়ে যান' : 'Continue with Google'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
