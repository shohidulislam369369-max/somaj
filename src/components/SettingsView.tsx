import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  AtSign,
  Award,
  Ban,
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Globe2,
  Key,
  KeyRound,
  Landmark,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Megaphone,
  Moon,
  Pause,
  Phone,
  Play,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  User,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatRelativePostTime } from '../lib/time.ts';
import { normalizeUsernameInput } from '../lib/username.ts';
import {
  ActiveActor,
  ActorType,
  AdCampaignItem,
  BootstrapPayload,
  Locale,
  PaymentConfigPayload,
  PaymentIntentItem,
  PaymentMethodItem,
  PaymentProvider,
  PaymentProviderMeta,
  PersonalProfile,
  SecurityOverviewPayload,
  UserSettings,
  UserWallet,
  VerificationBundle,
  WalletTransactionItem,
} from '../types/somaj.ts';
import { LiveCheckoutModal } from './LiveCheckoutModal.tsx';
import { VerifiedBadge } from './VerifiedBadge.tsx';

export type SettingsTab =
  | 'general'
  | 'wallet'
  | 'verification'
  | 'ads'
  | 'security'
  | 'privacy'
  | 'notifications'
  | 'appearance';

interface SafetyControlRow {
  id: number;
  targetUserId: number;
  relationType: 'BLOCKED' | 'MUTED' | 'RESTRICTED';
  displayName: string;
  handle: string;
  avatarUrl: string;
  createdAt: string;
}

interface SettingsBundleResponse {
  settings: UserSettings;
  wallet: UserWallet;
  personalProfile: PersonalProfile | null;
  safetyList: SafetyControlRow[];
}

interface WalletBundleResponse {
  wallet: UserWallet;
  paymentMethods: PaymentMethodItem[];
  transactions: WalletTransactionItem[];
  adCampaigns: AdCampaignItem[];
}

interface AdsBundleResponse {
  campaigns: AdCampaignItem[];
  myPosts: Array<{
    id: number;
    title: string;
    body: string;
    postType: string;
    createdAt: string;
  }>;
  wallet: UserWallet;
}

interface SettingsViewProps {
  data: BootstrapPayload;
  locale: Locale;
  darkMode: boolean;
  activeActor: ActiveActor | null;
  isSignedIn: boolean;
  initialTab?: SettingsTab;
  onSetLocale: (locale: Locale) => void;
  onToggleDarkMode: () => void;
  onRefresh: () => Promise<void>;
  onOpenProfile: (actorType: ActorType, actorId: number) => void;
  onRequireSignIn: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const PAYMENT_PROVIDERS: Array<{
  id: PaymentProvider;
  labelEn: string;
  labelBn: string;
  placeholderEn: string;
  placeholderBn: string;
  badgeText: string;
  accentClass: string;
}> = [
  {
    id: 'BKASH',
    labelEn: 'bKash',
    labelBn: 'বিকাশ (bKash)',
    placeholderEn: '01XXXXXXXXX (bKash wallet)',
    placeholderBn: '০১XXXXXXXXX (বিকাশ নম্বর)',
    badgeText: 'bKash',
    accentClass: 'text-pink-600 dark:text-pink-400 bg-pink-50 dark:bg-pink-950/40',
  },
  {
    id: 'ROCKET',
    labelEn: 'Rocket',
    labelBn: 'রকেট (Rocket)',
    placeholderEn: '01XXXXXXXXX-X (Rocket A/C)',
    placeholderBn: '০১XXXXXXXXX-X (রকেট নম্বর)',
    badgeText: 'Rocket',
    accentClass: 'text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/40',
  },
  {
    id: 'NAGAD',
    labelEn: 'Nagad',
    labelBn: 'নগদ (Nagad)',
    placeholderEn: '01XXXXXXXXX (Nagad wallet)',
    placeholderBn: '০১XXXXXXXXX (নগদ নম্বর)',
    badgeText: 'Nagad',
    accentClass: 'text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/40',
  },
  {
    id: 'UPAY',
    labelEn: 'Upay',
    labelBn: 'উপায় (Upay)',
    placeholderEn: '01XXXXXXXXX (Upay wallet)',
    placeholderBn: '০১XXXXXXXXX (উপায় নম্বর)',
    badgeText: 'Upay',
    accentClass: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40',
  },
  {
    id: 'CARD',
    labelEn: 'Credit / Debit Card',
    labelBn: 'ক্রেডিট / ডেবিট কার্ড',
    placeholderEn: '**** **** **** 4242 (Visa / Master)',
    placeholderBn: 'কার্ড নম্বর (শেষ ৪ ডিজিট বা পূর্ণ নম্বর)',
    badgeText: 'Card',
    accentClass: 'text-[#2563EB] dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40',
  },
  {
    id: 'BANK',
    labelEn: 'Bank Account',
    labelBn: 'ব্যাংক একাউন্ট',
    placeholderEn: 'Bank Name · A/C Number / Routing',
    placeholderBn: 'ব্যাংকের নাম ও একাউন্ট নম্বর',
    badgeText: 'Bank',
    accentClass: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40',
  },
];

const DEPOSIT_PRESETS = [100, 500, 1000, 2500, 5000];

function ProviderIcon({ provider, className = 'w-4 h-4' }: { provider: PaymentProvider; className?: string }) {
  if (provider === 'CARD') return <CreditCard className={className} />;
  if (provider === 'BANK') return <Landmark className={className} />;
  return <Smartphone className={className} />;
}

function ToggleRow({
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="py-3.5 flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="text-sm font-semibold text-[#102A43] dark:text-white">{title}</div>
        <div className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-0.5">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${
          checked ? 'bg-[#2563EB]' : 'bg-slate-300 dark:bg-[#243B53]'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition duration-200 ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export function SettingsView({
  data,
  locale,
  darkMode,
  activeActor,
  isSignedIn,
  initialTab = 'general',
  onSetLocale,
  onToggleDarkMode,
  onRefresh,
  onOpenProfile,
  onRequireSignIn,
  onToast,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [savingSetting, setSavingSetting] = useState(false);

  const [settings, setSettings] = useState<UserSettings | null>(data.account?.settings ?? null);
  const [wallet, setWallet] = useState<UserWallet | null>(data.account?.wallet ?? null);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodItem[]>([]);
  const [transactions, setTransactions] = useState<WalletTransactionItem[]>([]);
  const [safetyList, setSafetyList] = useState<SafetyControlRow[]>([]);
  const [campaigns, setCampaigns] = useState<AdCampaignItem[]>([]);
  const [myPosts, setMyPosts] = useState<AdsBundleResponse['myPosts']>([]);

  // General / Username quick edit
  const [usernameDraft, setUsernameDraft] = useState(data.account?.personalProfile?.handle ?? '');
  const [usernameChecking, setUsernameChecking] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState<{
    available: boolean | null;
    error?: string;
  }>({ available: null });
  const [savingUsername, setSavingUsername] = useState(false);
  const [loginEmailDraft, setLoginEmailDraft] = useState(data.account?.user.email ?? '');
  const [loginPhoneDraft, setLoginPhoneDraft] = useState(data.account?.user.phone ?? '');
  const [savingContact, setSavingContact] = useState(false);

  // Security / Password / 2FA / Wallet PIN / Sessions
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [securityOverview, setSecurityOverview] = useState<SecurityOverviewPayload | null>(null);
  const [setup2faData, setSetup2faData] = useState<{
    secret: string;
    otpauthUri: string;
    recoveryCodes: string[];
  } | null>(null);
  const [setup2faCode, setSetup2faCode] = useState('');
  const [twoFaActionLoading, setTwoFaActionLoading] = useState(false);
  const [disable2faOpen, setDisable2faOpen] = useState(false);
  const [disable2faPassword, setDisable2faPassword] = useState('');
  const [disable2faCode, setDisable2faCode] = useState('');
  const [walletPinInput, setWalletPinInput] = useState('');
  const [walletPinConfirm, setWalletPinConfirm] = useState('');
  const [walletPinAuth, setWalletPinAuth] = useState('');
  const [savingWalletPin, setSavingWalletPin] = useState(false);
  const [removingWalletPin, setRemovingWalletPin] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<number | null>(null);
  const [revokingAllSessions, setRevokingAllSessions] = useState(false);

  // Live Payment Gateway State
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfigPayload | null>(null);
  const [paymentIntents, setPaymentIntents] = useState<PaymentIntentItem[]>([]);
  const [activeCheckout, setActiveCheckout] = useState<{
    intent: PaymentIntentItem;
    providerInfo?: PaymentProviderMeta | null;
  } | null>(null);
  const [selectedReceiptTx, setSelectedReceiptTx] = useState<WalletTransactionItem | null>(null);

  // Wallet Sub-views: Deposit, Transfer, Withdraw, History
  const [walletSubTab, setWalletSubTab] = useState<'deposit' | 'transfer' | 'withdraw' | 'methods'>(
    'deposit',
  );
  const [txFilter, setTxFilter] = useState<'ALL' | 'DEPOSIT' | 'GIFT' | 'TRANSFER' | 'WITHDRAWAL' | 'AD_SPEND' | 'VERIFICATION_FEE'>('ALL');

  // Green Verified Badge State
  const [verification, setVerification] = useState<VerificationBundle | null>(
    data.account?.verification ?? null,
  );
  const [subscribingVerif, setSubscribingVerif] = useState(false);
  const [verifAutoRenew, setVerifAutoRenew] = useState(true);
  const [togglingAutoRenew, setTogglingAutoRenew] = useState(false);
  const [appCategory, setAppCategory] = useState<'CELEBRITY' | 'ORGANIZATION'>('CELEBRITY');
  const [appName, setAppName] = useState(data.account?.user.displayName ?? '');
  const [appOrgOrTitle, setAppOrgOrTitle] = useState('');
  const [appRefLinks, setAppRefLinks] = useState('');
  const [appJustification, setAppJustification] = useState('');
  const [appContact, setAppContact] = useState(data.account?.user.email ?? '');
  const [submittingVerifApp, setSubmittingVerifApp] = useState(false);

  // Deposit Form
  const [depProvider, setDepProvider] = useState<PaymentProvider>('BKASH');
  const [depAmount, setDepAmount] = useState('500');
  const [depAccount, setDepAccount] = useState('');
  const [depHolderName, setDepHolderName] = useState(data.account?.user.displayName ?? '');
  const [depSaveMethod, setDepSaveMethod] = useState(true);
  const [depositing, setDepositing] = useState(false);

  // Transfer Form
  const [transferUsername, setTransferUsername] = useState('');
  const [transferAmount, setTransferAmount] = useState('100');
  const [transferNote, setTransferNote] = useState('');
  const [transferWalletPin, setTransferWalletPin] = useState('');
  const [transferring, setTransferring] = useState(false);

  // Withdraw Form (min 500 BDT)
  const [withdrawProvider, setWithdrawProvider] = useState<PaymentProvider>('BKASH');
  const [withdrawAmount, setWithdrawAmount] = useState('500');
  const [withdrawAccount, setWithdrawAccount] = useState('');
  const [withdrawNote, setWithdrawNote] = useState('');
  const [withdrawWalletPin, setWithdrawWalletPin] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);

  // Add Saved Method Form
  const [newMethodProvider, setNewMethodProvider] = useState<PaymentProvider>('BKASH');
  const [newMethodLabel, setNewMethodLabel] = useState('');
  const [newMethodAccount, setNewMethodAccount] = useState('');
  const [savingMethod, setSavingMethod] = useState(false);

  // Ad Campaign Form
  const [adPostId, setAdPostId] = useState<string>('');
  const [adTitle, setAdTitle] = useState('');
  const [adBody, setAdBody] = useState('');
  const [adAudience, setAdAudience] = useState('Bangladesh · Tech, Civic & Community Leaders');
  const [adCtaLabel, setAdCtaLabel] = useState('Learn More');
  const [adCtaUrl, setAdCtaUrl] = useState('');
  const [adBudget, setAdBudget] = useState('200');
  const [adDays, setAdDays] = useState('7');
  const [launchingAd, setLaunchingAd] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (data.account?.personalProfile?.handle) {
      setUsernameDraft(data.account.personalProfile.handle);
    }
    if (data.account?.user.displayName && !depHolderName) {
      setDepHolderName(data.account.user.displayName);
    }
    if (data.account?.user.displayName && !appName) {
      setAppName(data.account.user.displayName);
    }
    if (data.account?.user.email && !appContact) {
      setAppContact(data.account.user.email);
    }
    if (data.account?.user.email !== undefined) {
      setLoginEmailDraft(data.account.user.email);
    }
    if (data.account?.user.phone !== undefined) {
      setLoginPhoneDraft(data.account.user.phone ?? '');
    }
  }, [
    data.account?.personalProfile?.handle,
    data.account?.user.displayName,
    data.account?.user.email,
    data.account?.user.phone,
  ]);

  const loadAllSettingsData = useCallback(async () => {
    if (!isSignedIn) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [settingsRes, walletRes, adsRes, verifRes, secRes, payCfgRes, intentsRes] =
        await Promise.all([
          apiRequest<SettingsBundleResponse>('/settings', { actor: activeActor, locale }),
          apiRequest<WalletBundleResponse>('/wallet', { actor: activeActor, locale }),
          apiRequest<AdsBundleResponse>('/ads/campaigns', { actor: activeActor, locale }),
          apiRequest<VerificationBundle & { wallet: UserWallet }>('/verification', {
            actor: activeActor,
            locale,
          }),
          apiRequest<SecurityOverviewPayload>('/security/overview', { actor: activeActor, locale }).catch(
            () => null,
          ),
          apiRequest<PaymentConfigPayload>('/payments/config', { locale }).catch(() => null),
          apiRequest<PaymentIntentItem[]>('/payments/intents', { actor: activeActor, locale }).catch(
            () => [],
          ),
        ]);
      setSettings(settingsRes.settings);
      setWallet(verifRes.wallet ?? walletRes.wallet ?? settingsRes.wallet);
      setSafetyList(settingsRes.safetyList);
      setPaymentMethods(walletRes.paymentMethods);
      setTransactions(walletRes.transactions);
      setCampaigns(adsRes.campaigns);
      setMyPosts(adsRes.myPosts);
      setVerification(verifRes);
      if (secRes) setSecurityOverview(secRes);
      if (payCfgRes) setPaymentConfig(payCfgRes);
      setPaymentIntents(Array.isArray(intentsRes) ? intentsRes : []);
      if (verifRes.subscription) {
        setVerifAutoRenew(verifRes.subscription.autoRenew);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load settings', 'error');
    } finally {
      setLoading(false);
    }
  }, [isSignedIn, activeActor, locale, onToast]);

  useEffect(() => {
    void loadAllSettingsData();
  }, [loadAllSettingsData]);

  // Live username check
  useEffect(() => {
    const clean = normalizeUsernameInput(usernameDraft);
    const current = (data.account?.personalProfile?.handle ?? '').toLowerCase();
    if (!clean || clean === current || clean.length < 3) {
      setUsernameStatus({ available: null });
      return;
    }
    let cancelled = false;
    setUsernameChecking(true);
    const t = setTimeout(() => {
      void apiRequest<{ available: boolean; error?: string }>(
        `/auth/check-username?username=${encodeURIComponent(clean)}`,
        { locale },
      )
        .then((res) => {
          if (!cancelled) setUsernameStatus({ available: res.available, error: res.error });
        })
        .catch(() => {
          if (!cancelled) setUsernameStatus({ available: null });
        })
        .finally(() => {
          if (!cancelled) setUsernameChecking(false);
        });
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [usernameDraft, data.account?.personalProfile?.handle, locale]);

  const patchSettings = async (patch: Partial<UserSettings> & { preferredLocale?: Locale; profilePrivacyLevel?: 'PUBLIC' | 'CONNECTIONS' | 'PRIVATE' }) => {
    setSavingSetting(true);
    try {
      const updated = await apiRequest<UserSettings>('/settings', {
        method: 'PATCH',
        body: patch,
        actor: activeActor,
        locale,
      });
      setSettings(updated);
      await onRefresh();
      onToast(locale === 'bn' ? 'সেটিংস সেভ হয়েছে।' : 'Settings updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save setting', 'error');
    } finally {
      setSavingSetting(false);
    }
  };

  const handleSaveUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeUsernameInput(usernameDraft);
    if (!clean || clean.length < 3) return;
    setSavingUsername(true);
    try {
      await apiRequest('/profiles/personal/username', {
        method: 'PATCH',
        body: { username: clean },
        actor: activeActor,
        locale,
      });
      await onRefresh();
      onToast(
        locale === 'bn'
          ? `ইউজারনেম "@${clean}" হিসেবে আপডেট হয়েছে।`
          : `Username updated to "@${clean}".`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update username', 'error');
    } finally {
      setSavingUsername(false);
    }
  };

  const handleSaveLoginContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingContact(true);
    try {
      const res = await apiRequest<{ email: string; phone: string }>('/auth/contact', {
        method: 'PATCH',
        body: {
          email: loginEmailDraft.trim() || undefined,
          phone: loginPhoneDraft.trim(),
        },
        actor: activeActor,
        locale,
      });
      setLoginEmailDraft(res.email);
      setLoginPhoneDraft(res.phone);
      await onRefresh();
      onToast(
        locale === 'bn'
          ? 'লগইন ইমেইল ও ফোন নাম্বার আপডেট হয়েছে। একই পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।'
          : 'Login email & phone updated. Use the same password to sign in.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update contact details', 'error');
    } finally {
      setSavingContact(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      onToast(
        locale === 'bn' ? 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' : 'New password must be at least 6 characters.',
        'error',
      );
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest('/auth/set-password', {
        method: 'POST',
        body: {
          currentPassword: data.account?.user.hasPassword ? currentPassword : undefined,
          newPassword,
        },
        actor: activeActor,
        locale,
      });
      setCurrentPassword('');
      setNewPassword('');
      await onRefresh();
      onToast(locale === 'bn' ? 'পাসওয়ার্ড আপডেট হয়েছে।' : 'Password updated securely.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update password', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleRemoveSafetyControl = async (row: SafetyControlRow) => {
    try {
      await apiRequest('/profiles/safety', {
        method: 'POST',
        body: { targetUserId: row.targetUserId, relationType: row.relationType },
        actor: activeActor,
        locale,
      });
      setSafetyList((prev) => prev.filter((s) => s.id !== row.id));
      await onRefresh();
      onToast(
        locale === 'bn'
          ? `${row.displayName}-কে তালিকা থেকে সরানো হয়েছে।`
          : `Removed ${row.displayName} from ${row.relationType.toLowerCase()} list.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const copySecurityText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(locale === 'bn' ? `${label} কপি হয়েছে।` : `${label} copied.`);
    } catch {
      onToast(text);
    }
  };

  const handleStart2faSetup = async () => {
    setTwoFaActionLoading(true);
    try {
      const res = await apiRequest<{
        secret: string;
        otpauthUri: string;
        recoveryCodes: string[];
      }>('/security/2fa/setup', {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      setSetup2faData(res);
      setSetup2faCode('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to start 2FA setup', 'error');
    } finally {
      setTwoFaActionLoading(false);
    }
  };

  const handleEnable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaActionLoading(true);
    try {
      await apiRequest('/security/2fa/enable', {
        method: 'POST',
        body: { code: setup2faCode.trim() },
        actor: activeActor,
        locale,
      });
      setSetup2faData(null);
      setSetup2faCode('');
      await Promise.all([loadAllSettingsData(), onRefresh()]);
      onToast(
        locale === 'bn'
          ? 'টু-ফ্যাক্টর অথেনটিকেশন (2FA) সফলভাবে চালু হয়েছে!'
          : 'Two-Factor Authentication (2FA) enabled!',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to verify 2FA code', 'error');
    } finally {
      setTwoFaActionLoading(false);
    }
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaActionLoading(true);
    try {
      await apiRequest('/security/2fa/disable', {
        method: 'POST',
        body: {
          password: disable2faPassword || undefined,
          code: disable2faCode.trim() || undefined,
        },
        actor: activeActor,
        locale,
      });
      setDisable2faOpen(false);
      setDisable2faPassword('');
      setDisable2faCode('');
      await Promise.all([loadAllSettingsData(), onRefresh()]);
      onToast(locale === 'bn' ? '২এফএ বন্ধ করা হয়েছে।' : 'Two-Factor Authentication disabled.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to disable 2FA', 'error');
    } finally {
      setTwoFaActionLoading(false);
    }
  };

  const handleSaveWalletPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPin = walletPinInput.trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      onToast(
        locale === 'bn' ? '৪ থেকে ৬ সংখ্যার পিন দিন।' : 'Wallet PIN must be 4 to 6 numeric digits.',
        'error',
      );
      return;
    }
    if (cleanPin !== walletPinConfirm.trim()) {
      onToast(locale === 'bn' ? 'পিন দুটি মেলেনি।' : 'PIN confirmation does not match.', 'error');
      return;
    }
    setSavingWalletPin(true);
    try {
      const hasExistingPin = Boolean(securityOverview?.hasWalletPin || data.account?.user.hasWalletPin);
      await apiRequest('/security/wallet-pin', {
        method: 'POST',
        body: {
          newPin: cleanPin,
          currentPin: hasExistingPin ? walletPinAuth.trim() || undefined : undefined,
          accountPassword: hasExistingPin ? walletPinAuth || undefined : undefined,
        },
        actor: activeActor,
        locale,
      });
      setWalletPinInput('');
      setWalletPinConfirm('');
      setWalletPinAuth('');
      await Promise.all([loadAllSettingsData(), onRefresh()]);
      onToast(
        locale === 'bn'
          ? 'ওয়ালেট ট্রানজেকশন পিন নিরাপদভাবে সেট হয়েছে।'
          : 'Wallet transaction PIN saved securely.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save Wallet PIN', 'error');
    } finally {
      setSavingWalletPin(false);
    }
  };

  const handleRemoveWalletPin = async () => {
    if (!walletPinAuth.trim()) {
      onToast(
        locale === 'bn' ? 'পিন রিমুভ করতে বর্তমান পিন দিন।' : 'Enter your current Wallet PIN to remove it.',
        'error',
      );
      return;
    }
    setRemovingWalletPin(true);
    try {
      await apiRequest('/security/wallet-pin', {
        method: 'DELETE',
        body: { currentPin: walletPinAuth.trim() },
        actor: activeActor,
        locale,
      });
      setWalletPinAuth('');
      await Promise.all([loadAllSettingsData(), onRefresh()]);
      onToast(locale === 'bn' ? 'ওয়ালেট পিন সরানো হয়েছে।' : 'Wallet PIN removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to remove Wallet PIN', 'error');
    } finally {
      setRemovingWalletPin(false);
    }
  };

  const handleRevokeSession = async (sessionId: number) => {
    setRevokingSessionId(sessionId);
    try {
      await apiRequest(`/security/sessions/${sessionId}`, {
        method: 'DELETE',
        actor: activeActor,
        locale,
      });
      await loadAllSettingsData();
      onToast(locale === 'bn' ? 'সেশন লগআউট করা হয়েছে।' : 'Device session revoked.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to revoke session', 'error');
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleRevokeAllOtherSessions = async () => {
    setRevokingAllSessions(true);
    try {
      await apiRequest('/security/sessions/revoke-all', {
        method: 'POST',
        body: { keepCurrent: true },
        actor: activeActor,
        locale,
      });
      await loadAllSettingsData();
      onToast(
        locale === 'bn'
          ? 'অন্য সব ডিভাইস থেকে লগআউট সম্পন্ন হয়েছে।'
          : 'Logged out of all other devices.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to revoke sessions', 'error');
    } finally {
      setRevokingAllSessions(false);
    }
  };

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(depAmount);
    if (!Number.isFinite(amount) || amount < 10) {
      onToast(locale === 'bn' ? 'সর্বনিম্ন ৳১০ যোগ করা যাবে।' : 'Minimum deposit is ৳10.', 'error');
      return;
    }
    if (depAccount.trim().length < 4) {
      onToast(
        locale === 'bn' ? 'সঠিক মোবাইল/কার্ড/ব্যাংক নম্বর লিখুন।' : 'Enter a valid account or card number.',
        'error',
      );
      return;
    }
    setDepositing(true);
    try {
      const res = await apiRequest<{
        intent: PaymentIntentItem;
        providerInfo: PaymentProviderMeta;
      }>('/payments/intents', {
        method: 'POST',
        body: {
          purpose: 'WALLET_TOPUP',
          provider: depProvider,
          amountBdt: amount,
          senderAccount: depAccount.trim(),
          accountHolderName: depHolderName.trim() || undefined,
          saveMethod: depSaveMethod,
        },
        actor: activeActor,
        locale,
      });
      setPaymentIntents((prev) => [res.intent, ...prev]);
      setActiveCheckout({ intent: res.intent, providerInfo: res.providerInfo });
      setDepAccount('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Checkout initiation failed', 'error');
    } finally {
      setDepositing(false);
    }
  };

  const handleCancelPendingIntent = async (intentRef: string) => {
    try {
      await apiRequest(`/payments/intents/${encodeURIComponent(intentRef)}/cancel`, {
        method: 'POST',
        actor: activeActor,
        locale,
      });
      setPaymentIntents((prev) =>
        prev.map((item) => (item.intentRef === intentRef ? { ...item, status: 'CANCELLED' } : item)),
      );
      onToast(locale === 'bn' ? 'পেমেন্ট সেশন বাতিল হয়েছে।' : 'Payment session cancelled.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Cancel failed', 'error');
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(transferAmount);
    const cleanHandle = transferUsername.trim().replace(/^@+/, '');
    if (!cleanHandle) {
      onToast(
        locale === 'bn' ? 'প্রাপকের @username লিখুন।' : 'Enter recipient @username.',
        'error',
      );
      return;
    }
    if (!Number.isFinite(amount) || amount < 10) {
      onToast(locale === 'bn' ? 'সর্বনিম্ন ৳১০ ট্রান্সফার করা যাবে।' : 'Minimum transfer is ৳10.', 'error');
      return;
    }
    if (wallet && amount > wallet.balanceBdt) {
      onToast(locale === 'bn' ? 'আপনার ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই।' : 'Insufficient wallet balance.', 'error');
      return;
    }
    const requiresPin = Boolean(securityOverview?.hasWalletPin || data.account?.user.hasWalletPin);
    if (requiresPin && !transferWalletPin.trim()) {
      onToast(
        locale === 'bn' ? 'ওয়ালেট নিরাপত্তা পিন লিখুন।' : 'Enter your Wallet PIN to authorize transfer.',
        'error',
      );
      return;
    }
    setTransferring(true);
    try {
      const res = await apiRequest<{
        wallet: UserWallet;
        transaction: WalletTransactionItem;
        recipient: { displayName: string; handle: string };
      }>('/wallet/transfer', {
        method: 'POST',
        body: {
          recipientUsername: cleanHandle,
          amountBdt: amount,
          note: transferNote.trim() || undefined,
          walletPin: transferWalletPin.trim() || undefined,
        },
        actor: activeActor,
        locale,
      });
      setWallet(res.wallet);
      setTransactions((prev) => [res.transaction, ...prev]);
      setTransferUsername('');
      setTransferNote('');
      setTransferWalletPin('');
      await Promise.all([loadAllSettingsData(), onRefresh()]);
      onToast(
        locale === 'bn'
          ? `@${res.recipient.handle}-এর একাউন্টে ৳${amount} সফলভাবে ট্রান্সফার হয়েছে।`
          : `Transferred ৳${amount} to @${res.recipient.handle}.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Transfer failed', 'error');
    } finally {
      setTransferring(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(withdrawAmount);
    if (!Number.isFinite(amount) || amount < 500) {
      onToast(
        locale === 'bn'
          ? 'ন্যূনতম ৫০০ টাকা উইথড্র করা যাবে।'
          : 'Minimum withdrawal amount is ৳500.',
        'error',
      );
      return;
    }
    if (withdrawAccount.trim().length < 4) {
      onToast(
        locale === 'bn' ? 'উইথড্র করার একাউন্ট নম্বর লিখুন।' : 'Enter your payout account number.',
        'error',
      );
      return;
    }
    if (wallet && amount > wallet.balanceBdt) {
      onToast(locale === 'bn' ? 'আপনার ওয়ালেটে পর্যাপ্ত ব্যালেন্স নেই।' : 'Insufficient wallet balance.', 'error');
      return;
    }
    const requiresPin = Boolean(securityOverview?.hasWalletPin || data.account?.user.hasWalletPin);
    if (requiresPin && !withdrawWalletPin.trim()) {
      onToast(
        locale === 'bn' ? 'ওয়ালেট নিরাপত্তা পিন লিখুন।' : 'Enter your Wallet PIN to authorize payout.',
        'error',
      );
      return;
    }
    setWithdrawing(true);
    try {
      const res = await apiRequest<{ wallet: UserWallet; transaction: WalletTransactionItem }>(
        '/wallet/withdraw',
        {
          method: 'POST',
          body: {
            provider: withdrawProvider,
            amountBdt: amount,
            accountReference: withdrawAccount.trim(),
            note: withdrawNote.trim() || undefined,
            walletPin: withdrawWalletPin.trim() || undefined,
          },
          actor: activeActor,
          locale,
        },
      );
      setWallet(res.wallet);
      setTransactions((prev) => [res.transaction, ...prev]);
      setWithdrawAccount('');
      setWithdrawNote('');
      setWithdrawWalletPin('');
      await Promise.all([loadAllSettingsData(), onRefresh()]);
      onToast(
        locale === 'bn'
          ? `৳${amount} উইথড্র সম্পন্ন হয়েছে! বর্তমান ব্যালেন্স: ৳${res.wallet.balanceBdt}`
          : `Withdrew ৳${amount} cleanly! Remaining balance: ৳${res.wallet.balanceBdt}`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Withdrawal failed', 'error');
    } finally {
      setWithdrawing(false);
    }
  };

  const handleSavePaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newMethodAccount.trim().length < 4) return;
    setSavingMethod(true);
    try {
      const created = await apiRequest<PaymentMethodItem>('/wallet/payment-methods', {
        method: 'POST',
        body: {
          provider: newMethodProvider,
          label: newMethodLabel.trim() || `${newMethodProvider} · ${newMethodAccount.trim().slice(-4)}`,
          accountIdentifier: newMethodAccount.trim(),
        },
        actor: activeActor,
        locale,
      });
      setPaymentMethods((prev) => [created, ...prev]);
      setNewMethodLabel('');
      setNewMethodAccount('');
      onToast(locale === 'bn' ? 'পেমেন্ট মেথড সেভ হয়েছে।' : 'Payment method saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save method', 'error');
    } finally {
      setSavingMethod(false);
    }
  };

  const handleDeletePaymentMethod = async (id: number) => {
    try {
      await apiRequest(`/wallet/payment-methods/${id}`, {
        method: 'DELETE',
        actor: activeActor,
        locale,
      });
      setPaymentMethods((prev) => prev.filter((m) => m.id !== id));
      onToast(locale === 'bn' ? 'পেমেন্ট মেথড মুছে ফেলা হয়েছে।' : 'Payment method removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const handleLaunchAd = async (e: React.FormEvent) => {
    e.preventDefault();
    const budget = Number(adBudget);
    const days = Number(adDays);
    if (!adTitle.trim() || adTitle.trim().length < 3) {
      onToast(locale === 'bn' ? 'বিজ্ঞাপনের শিরোনাম লিখুন।' : 'Enter an ad campaign title.', 'error');
      return;
    }
    if (!Number.isFinite(budget) || budget < 50) {
      onToast(locale === 'bn' ? 'সর্বনিম্ন এড বাজেট ৳৫০।' : 'Minimum ad budget is ৳50.', 'error');
      return;
    }
    if (wallet && budget > wallet.balanceBdt) {
      onToast(
        locale === 'bn' ? 'এড রান করার জন্য ওয়ালেটে টাকা যোগ করুন।' : 'Insufficient wallet balance. Add money first.',
        'error',
      );
      return;
    }
    setLaunchingAd(true);
    try {
      const res = await apiRequest<{
        wallet: UserWallet;
        campaign: AdCampaignItem;
        transaction: WalletTransactionItem;
      }>('/ads/campaigns', {
        method: 'POST',
        body: {
          postId: adPostId ? Number(adPostId) : null,
          title: adTitle.trim(),
          body: adBody.trim() || undefined,
          targetAudience: adAudience.trim() || undefined,
          ctaLabel: adCtaLabel.trim() || undefined,
          ctaUrl: adCtaUrl.trim() || undefined,
          budgetBdt: budget,
          durationDays: days,
        },
        actor: activeActor,
        locale,
      });
      setWallet(res.wallet);
      setCampaigns((prev) => [res.campaign, ...prev]);
      setTransactions((prev) => [res.transaction, ...prev]);
      setAdTitle('');
      setAdBody('');
      setAdPostId('');
      await onRefresh();
      onToast(
        locale === 'bn'
          ? `এড ক্যাম্পেইন "${res.campaign.title}" চালু হয়েছে! (বাজেট: ৳${budget})`
          : `Ad campaign "${res.campaign.title}" launched for ৳${budget}!`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to launch ad', 'error');
    } finally {
      setLaunchingAd(false);
    }
  };

  const handleToggleCampaignStatus = async (camp: AdCampaignItem) => {
    const nextStatus = camp.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    try {
      const updated = await apiRequest<AdCampaignItem>(`/ads/campaigns/${camp.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
        actor: activeActor,
        locale,
      });
      setCampaigns((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      onToast(
        nextStatus === 'ACTIVE'
          ? locale === 'bn'
            ? 'ক্যাম্পেইন পুনরায় চালু হয়েছে।'
            : 'Campaign resumed.'
          : locale === 'bn'
          ? 'ক্যাম্পেইন পজ করা হয়েছে।'
          : 'Campaign paused.',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update campaign', 'error');
    }
  };

  const handleSubscribeVerification = async () => {
    setSubscribingVerif(true);
    try {
      const res = await apiRequest<
        VerificationBundle & { wallet: UserWallet; transaction: WalletTransactionItem }
      >('/verification/subscribe', {
        method: 'POST',
        body: { autoRenew: verifAutoRenew },
        actor: activeActor,
        locale,
      });
      setVerification(res);
      setWallet(res.wallet);
      if (res.transaction) {
        setTransactions((prev) => [res.transaction, ...prev]);
      }
      await onRefresh();
      onToast(
        locale === 'bn'
          ? 'সবুজ ভেরিফায়েড ব্যাজ ১ মাসের জন্য চালু হয়েছে! (৳১০০ চার্জ)'
          : 'Green Verified Badge activated for 1 month (৳100 charged)!',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to activate verification', 'error');
    } finally {
      setSubscribingVerif(false);
    }
  };

  const handleToggleAutoRenew = async (next: boolean) => {
    setTogglingAutoRenew(true);
    try {
      await apiRequest('/verification/auto-renew', {
        method: 'PATCH',
        body: { autoRenew: next },
        actor: activeActor,
        locale,
      });
      setVerifAutoRenew(next);
      setVerification((prev) =>
        prev && prev.subscription
          ? { ...prev, subscription: { ...prev.subscription, autoRenew: next } }
          : prev,
      );
      onToast(
        locale === 'bn'
          ? `অটো-রিনিউ ${next ? 'চালু' : 'বন্ধ'} করা হয়েছে।`
          : `Auto-renew ${next ? 'enabled' : 'disabled'}.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update auto-renew', 'error');
    } finally {
      setTogglingAutoRenew(false);
    }
  };

  const handleApplyFreeVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingVerifApp(true);
    try {
      const res = await apiRequest<VerificationBundle>('/verification/apply-free', {
        method: 'POST',
        body: {
          applicantCategory: appCategory,
          applicantName: appName.trim(),
          organizationOrTitle: appOrgOrTitle.trim(),
          referenceLinks: appRefLinks.trim(),
          justification: appJustification.trim(),
          contactInfo: appContact.trim(),
        },
        actor: activeActor,
        locale,
      });
      setVerification((prev) => ({
        ...(prev ?? {
          verified: false,
          verifiedType: 'NONE',
          verifiedExpiresAt: null,
          monthlyFeeBdt: 100,
          subscription: null,
          applications: [],
        }),
        ...res,
      }));
      setAppOrgOrTitle('');
      setAppRefLinks('');
      setAppJustification('');
      await onRefresh();
      onToast(
        locale === 'bn'
          ? 'ফ্রি সবুজ ভেরিফায়েড ব্যাজের আবেদন সফলভাবে জমা হয়েছে!'
          : 'Free Green Verified Badge application submitted!',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to submit application', 'error');
    } finally {
      setSubmittingVerifApp(false);
    }
  };

  const filteredTransactions = useMemo(() => {
    if (txFilter === 'ALL') return transactions;
    if (txFilter === 'GIFT') {
      return transactions.filter((t) => t.txType === 'GIFT_SENT' || t.txType === 'GIFT_RECEIVED');
    }
    if (txFilter === 'TRANSFER') {
      return transactions.filter(
        (t) => t.txType === 'TRANSFER_SENT' || t.txType === 'TRANSFER_RECEIVED',
      );
    }
    return transactions.filter((t) => t.txType === txFilter);
  }, [transactions, txFilter]);

  const transferSuggestions = useMemo(() => {
    const myId = data.account?.user.id;
    return (data.publicPeople ?? []).filter((p) => p.userId !== myId && p.handle).slice(0, 6);
  }, [data.publicPeople, data.account?.user.id]);

  if (!isSignedIn || !data.account) {
    return (
      <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-10 text-center space-y-3">
        <Settings className="w-9 h-9 mx-auto text-[#2563EB]" />
        <h1 className="text-xl font-bold text-[#102A43] dark:text-white">
          {locale === 'bn' ? 'সেটিংস ও ওয়ালেট ব্যবহার করতে লগ ইন করুন' : 'Sign in for Settings & Wallet'}
        </h1>
        <p className="text-sm text-[#526077] dark:text-[#9FB3C8] max-w-md mx-auto">
          {locale === 'bn'
            ? 'অ্যাকাউন্ট প্রাইভেসি, নিরাপত্তা, বিকাশ/রকেট/নগদ/কার্ড/ব্যাংক দিয়ে টাকা যোগ, ফান্ড ট্রান্সফার ও এড ক্যাম্পেইন চালাতে সাইন ইন করুন।'
            : 'Manage privacy, security, add funds via bKash/Rocket/Nagad/Upay/Card/Bank, transfer funds, send gifts, and run ads.'}
        </p>
        <button
          type="button"
          onClick={onRequireSignIn}
          className="px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700"
        >
          {locale === 'bn' ? 'লগ ইন করুন' : 'Log In'}
        </button>
      </div>
    );
  }

  const menuItems: Array<{
    id: SettingsTab;
    labelEn: string;
    labelBn: string;
    descEn: string;
    descBn: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'general',
      labelEn: 'Accounts Center & General',
      labelBn: 'অ্যাকাউন্ট সেন্টার ও সাধারণ',
      descEn: 'Name, @username, language',
      descBn: 'নাম, @ইউজারনেম, ভাষা',
      icon: User,
    },
    {
      id: 'wallet',
      labelEn: 'Wallet, Payments & Payouts',
      labelBn: 'ওয়ালেট, টাকা যোগ ও উইথড্র',
      descEn: 'Balance, add money, transfer, withdraw',
      descBn: 'ব্যালেন্স, বিকাশ/নগদ/কার্ড, ট্রান্সফার',
      icon: Wallet,
    },
    {
      id: 'verification',
      labelEn: 'Green Verified Badge',
      labelBn: 'সবুজ ভেরিফায়েড ব্যাজ',
      descEn: '৳100/month or free celebrity/org apply',
      descBn: '৳১০০/মাস বা সেলিব্রিটি/সংগঠন ফ্রি আবেদন',
      icon: CheckCircle2,
    },
    {
      id: 'ads',
      labelEn: 'Ads Manager & Preferences',
      labelBn: 'এড ম্যানেজার ও বিজ্ঞাপন',
      descEn: 'Run ads from wallet balance',
      descBn: 'এড রান ও বাজেট নিয়ন্ত্রণ',
      icon: Megaphone,
    },
    {
      id: 'security',
      labelEn: 'Password & Security',
      labelBn: 'পাসওয়ার্ড ও নিরাপত্তা',
      descEn: 'Password, login alerts, 2FA',
      descBn: 'পাসওয়ার্ড, লগইন অ্যালার্ট, ২এফএ',
      icon: KeyRound,
    },
    {
      id: 'privacy',
      labelEn: 'Privacy & Blocking',
      labelBn: 'প্রাইভেসি ও ব্লক তালিকা',
      descEn: 'Audience, messages, blocked users',
      descBn: 'পোস্ট দৃশ্যমানতা, মেসেজ, ব্লক',
      icon: Shield,
    },
    {
      id: 'notifications',
      labelEn: 'Notifications',
      labelBn: 'নোটিফিকেশন',
      descEn: 'Reactions, gifts, comments, wallet',
      descBn: 'রিয়্যাক্ট, গিফট, কমেন্ট ও ওয়ালেট',
      icon: Bell,
    },
    {
      id: 'appearance',
      labelEn: 'Feed & Display',
      labelBn: 'ফিড ও থিম (ডিসপ্লে)',
      descEn: 'Dark mode & reading preferences',
      descBn: 'ডার্ক মোড ও ফিড প্রদর্শন',
      icon: Sun,
    },
  ];

  const myPersonal = data.account.personalProfile;
  const currentBalance = wallet?.balanceBdt ?? data.account.wallet?.balanceBdt ?? 0;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#2563EB]/10 text-[#2563EB] dark:text-blue-400 flex items-center justify-center shrink-0">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#102A43] dark:text-white">
              {locale === 'bn' ? 'সেটিংস ও প্রাইভেসি' : 'Settings & Privacy'}
            </h1>
            <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn'
                ? 'Facebook-এর মতো অ্যাকাউন্ট নিয়ন্ত্রণ, ওয়ালেট ব্যালেন্স, ফান্ড ট্রান্সফার ও এড ম্যানেজার'
                : 'Accounts Center, Privacy Controls, Wallet Payments, Fund Transfers & Ads Manager'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('wallet')}
          className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] transition-colors"
        >
          <Wallet className="w-4 h-4 text-[#12B8A6]" />
          <div className="text-left">
            <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn' ? 'বর্তমান ব্যালেন্স' : 'Wallet Balance'}
            </div>
            <div className="text-sm font-bold text-[#102A43] dark:text-white font-mono-tabular">
              ৳{currentBalance.toLocaleString()}
            </div>
          </div>
          <span className="ml-1 text-xs font-semibold text-[#2563EB] dark:text-blue-400 whitespace-nowrap">
            {locale === 'bn' ? '+ যোগ করুন' : '+ Top Up'}
          </span>
        </button>
      </div>

      {/* Facebook-style 2-Pane Settings Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Settings Navigation */}
        <aside className="lg:col-span-4 bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-2 space-y-1">
          <div className="px-3 py-2 border-b border-slate-100 dark:border-[#243B53] mb-1">
            <div className="text-xs font-bold text-[#2563EB] dark:text-blue-400">
              {locale === 'bn' ? 'SOMAJ অ্যাকাউন্টস সেন্টার' : 'SOMAJ Accounts Center'}
            </div>
            <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate mt-0.5">
              {data.account.user.displayName} · @{myPersonal?.handle || 'member'}
            </div>
          </div>

          <div className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const selected = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors shrink-0 lg:w-full ${
                    selected
                      ? 'bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#2563EB] dark:text-white font-semibold'
                      : 'text-[#172B4D] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#163452]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm whitespace-nowrap lg:whitespace-normal truncate">
                      {locale === 'bn' ? item.labelBn : item.labelEn}
                    </div>
                    <div
                      className={`hidden lg:block text-[11px] truncate ${
                        selected
                          ? 'text-[#2563EB]/80 dark:text-blue-100'
                          : 'text-[#526077] dark:text-[#9FB3C8]'
                      }`}
                    >
                      {locale === 'bn' ? item.descBn : item.descEn}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Content Pane */}
        <section className="lg:col-span-8 space-y-5">
          {loading && !settings ? (
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-8 flex items-center justify-center gap-2 text-sm text-[#526077]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{locale === 'bn' ? 'সেটিংস লোড হচ্ছে...' : 'Loading settings...'}</span>
            </div>
          ) : null}

          {/* 1. ACCOUNTS CENTER & GENERAL */}
          {activeTab === 'general' && (
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'সাধারণ অ্যাকাউন্ট সেটিংস' : 'General Account Settings'}
                </h2>
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'আপনার পরিচয়, @username প্রোফাইল লিংক ও ভাষা পরিচালনা করুন।'
                    : 'Manage your identity details, @username profile link, and preferred language.'}
                </p>
              </div>

              {/* Profile Summary Card */}
              <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-full overflow-hidden bg-[#102A43] text-white font-bold flex items-center justify-center shrink-0">
                    {myPersonal?.avatarUrl ? (
                      <img
                        src={myPersonal.avatarUrl}
                        alt={data.account.user.displayName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      data.account.user.displayName.charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#102A43] dark:text-white truncate">
                      {myPersonal?.displayName || data.account.user.displayName}
                    </div>
                    <div className="text-xs font-mono-tabular text-[#2563EB] dark:text-blue-400 truncate">
                      @{myPersonal?.handle || 'member'}
                    </div>
                    <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                      {data.account.user.email}
                      {data.account.user.phone ? ` · ${data.account.user.phone}` : ''}
                    </div>
                  </div>
                </div>
                {myPersonal && (
                  <button
                    type="button"
                    onClick={() => onOpenProfile('PERSONAL', myPersonal.id)}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white whitespace-nowrap"
                  >
                    {locale === 'bn' ? 'প্রোফাইল এডিট করুন' : 'Open Profile'}
                  </button>
                )}
              </div>

              {/* @username Editor */}
              <form onSubmit={(e) => void handleSaveUsername(e)} className="space-y-2.5">
                <label className="block text-xs font-semibold text-[#102A43] dark:text-white">
                  {locale === 'bn'
                    ? '@ইউজারনেম (লগইন ও প্রোফাইল লিংক)'
                    : '@Username (Login & Profile URL)'}
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <AtSign className="w-4 h-4 text-[#526077] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={usernameDraft}
                      onChange={(e) => setUsernameDraft(normalizeUsernameInput(e.target.value))}
                      placeholder="username"
                      className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] font-mono-tabular"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={
                      savingUsername ||
                      usernameChecking ||
                      usernameStatus.available === false ||
                      usernameDraft.toLowerCase() === (myPersonal?.handle ?? '').toLowerCase()
                    }
                    className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingUsername
                      ? locale === 'bn'
                        ? 'সেভ হচ্ছে...'
                        : 'Saving...'
                      : locale === 'bn'
                      ? 'ইউজারনেম আপডেট'
                      : 'Update Username'}
                  </button>
                </div>
                {usernameChecking && (
                  <p className="text-xs text-[#526077]">
                    {locale === 'bn' ? 'যাচাই করা হচ্ছে...' : 'Checking availability...'}
                  </p>
                )}
                {!usernameChecking && usernameStatus.available === true && (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {locale === 'bn' ? `@${usernameDraft} ব্যবহারযোগ্য` : `@${usernameDraft} is available`}
                  </p>
                )}
                {!usernameChecking && usernameStatus.available === false && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {usernameStatus.error ||
                      (locale === 'bn' ? 'এই ইউজারনেমটি নেওয়া হয়ে গেছে।' : 'Username is unavailable.')}
                  </p>
                )}
              </form>

              {/* Login Email & Phone Number Editor */}
              <form
                onSubmit={(e) => void handleSaveLoginContact(e)}
                className="pt-4 border-t border-slate-100 dark:border-[#243B53] space-y-3"
              >
                <div>
                  <h3 className="text-sm font-semibold text-[#102A43] dark:text-white">
                    {locale === 'bn'
                      ? 'লগইন ইমেইল ও ফোন নাম্বার'
                      : 'Login Email & Phone Number'}
                  </h3>
                  <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn'
                      ? 'ইমেইল, ফোন নাম্বার ও @ইউজারনেম — সবগুলোতে আপনার একই অ্যাকাউন্ট পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।'
                      : 'Sign in with any of your email, phone number, or @username using the same account password.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                      {locale === 'bn' ? 'লগইন ইমেইল' : 'Login Email'}
                    </span>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#526077] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        value={loginEmailDraft}
                        onChange={(e) => setLoginEmailDraft(e.target.value)}
                        placeholder="name@example.com"
                        className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </div>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                      {locale === 'bn' ? 'লগইন ফোন নাম্বার' : 'Login Phone Number'}
                    </span>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-[#526077] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        value={loginPhoneDraft}
                        onChange={(e) => setLoginPhoneDraft(e.target.value)}
                        placeholder="01XXXXXXXXX / +8801XXXXXXXXX"
                        className="w-full pl-9 pr-3 py-2.5 text-sm font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </div>
                  </label>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={
                      savingContact ||
                      (loginEmailDraft.trim().toLowerCase() === (data.account.user.email ?? '').toLowerCase() &&
                        loginPhoneDraft.trim() === (data.account.user.phone ?? ''))
                    }
                    className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingContact
                      ? locale === 'bn'
                        ? 'আপডেট হচ্ছে...'
                        : 'Saving...'
                      : locale === 'bn'
                      ? 'ইমেইল ও ফোন সেভ করুন'
                      : 'Save Email & Phone'}
                  </button>
                </div>
              </form>

              {/* Language */}
              <div className="pt-4 border-t border-slate-100 dark:border-[#243B53] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-[#102A43] dark:text-white flex items-center gap-1.5">
                    <Globe2 className="w-4 h-4 text-[#2563EB]" />
                    <span>{locale === 'bn' ? 'অ্যাপের ভাষা' : 'Interface Language'}</span>
                  </div>
                  <div className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn' ? 'বাংলা অথবা English নির্বাচন করুন' : 'Choose English or বাংলা'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSetLocale('en');
                      void patchSettings({ preferredLocale: 'en' });
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                      locale === 'en'
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'border-slate-200 dark:border-[#243B53]'
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSetLocale('bn');
                      void patchSettings({ preferredLocale: 'bn' });
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                      locale === 'bn'
                        ? 'bg-[#2563EB] text-white border-[#2563EB]'
                        : 'border-slate-200 dark:border-[#243B53]'
                    }`}
                  >
                    বাংলা
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 2. WALLET, ADD MONEY (bKash/Rocket/Nagad/Card/Bank), TRANSFER, WITHDRAW (MIN 500) */}
          {activeTab === 'wallet' && (
            <div className="space-y-5">
              {/* Balance Hero Card */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn' ? 'উপলব্ধ ওয়ালেট ব্যালেন্স' : 'Available Wallet Balance'}
                    </div>
                    <div className="text-3xl sm:text-4xl font-extrabold text-[#102A43] dark:text-white font-mono-tabular mt-1">
                      ৳{currentBalance.toLocaleString()}
                    </div>
                    <p className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-1">
                      {locale === 'bn'
                        ? 'এড রান করতে, পোস্টে গিফট দিতে (৯৯% প্রাপক · ১% চার্জ) ও ফান্ড ট্রান্সফারে ব্যবহার করুন'
                        : 'Use for running ads, sending post gifts (99% to creator · 1% charge), and transfers'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setWalletSubTab('deposit')}
                      aria-pressed={walletSubTab === 'deposit'}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap ${
                        walletSubTab === 'deposit'
                          ? 'bg-[#2563EB] text-white shadow-sm hover:bg-blue-700'
                          : 'border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#0B192C] text-[#102A43] dark:text-white hover:border-[#2563EB]'
                      }`}
                    >
                      <Plus className={`w-3.5 h-3.5 ${walletSubTab === 'deposit' ? 'text-white' : 'text-[#2563EB]'}`} />
                      <span>{locale === 'bn' ? 'টাকা যোগ' : 'Add Money'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWalletSubTab('transfer')}
                      aria-pressed={walletSubTab === 'transfer'}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap ${
                        walletSubTab === 'transfer'
                          ? 'bg-[#12B8A6] text-white shadow-sm hover:bg-teal-600'
                          : 'border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#0B192C] text-[#102A43] dark:text-white hover:border-[#12B8A6]'
                      }`}
                    >
                      <Send className={`w-3.5 h-3.5 ${walletSubTab === 'transfer' ? 'text-white' : 'text-[#12B8A6]'}`} />
                      <span>{locale === 'bn' ? 'ট্রান্সফার' : 'Transfer'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWalletSubTab('withdraw')}
                      aria-pressed={walletSubTab === 'withdraw'}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap ${
                        walletSubTab === 'withdraw'
                          ? 'bg-amber-600 text-white shadow-sm hover:bg-amber-700'
                          : 'border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#0B192C] text-[#102A43] dark:text-white hover:border-amber-500'
                      }`}
                    >
                      <ArrowUpRight className={`w-3.5 h-3.5 ${walletSubTab === 'withdraw' ? 'text-white' : 'text-amber-600'}`} />
                      <span>{locale === 'bn' ? 'উইথড্র' : 'Withdraw'}</span>
                    </button>
                  </div>
                </div>

                {/* 4 KPI Summary Cells */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-100 dark:border-[#243B53]">
                  <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C]">
                    <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn' ? 'মোট ডিপোজিট' : 'Total Added'}
                    </div>
                    <div className="text-sm font-bold text-[#102A43] dark:text-white font-mono-tabular mt-0.5">
                      ৳{(wallet?.totalDeposited ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C]">
                    <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn' ? 'গিফট আয় (৯৯%)' : 'Gifts Received (99%)'}
                    </div>
                    <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 font-mono-tabular mt-0.5">
                      +৳{(wallet?.totalGiftsReceived ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C]">
                    <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn' ? 'এড খরচ' : 'Ad Spend'}
                    </div>
                    <div className="text-sm font-bold text-[#102A43] dark:text-white font-mono-tabular mt-0.5">
                      ৳{(wallet?.totalAdSpend ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C]">
                    <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn' ? 'মোট উইথড্র' : 'Withdrawn'}
                    </div>
                    <div className="text-sm font-bold text-[#102A43] dark:text-white font-mono-tabular mt-0.5">
                      ৳{(wallet?.totalWithdrawn ?? 0).toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>

              {/* Wallet Operation Panel */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl overflow-hidden">
                <div className="flex border-b border-slate-200 dark:border-[#243B53] overflow-x-auto">
                  {[
                    {
                      id: 'deposit',
                      en: 'Add Money (Top Up)',
                      bn: 'টাকা যোগ করুন',
                      activeClass: 'border-[#2563EB] text-[#2563EB] dark:text-blue-400 bg-[#2563EB]/5',
                    },
                    {
                      id: 'transfer',
                      en: 'Fund Transfer',
                      bn: 'ফান্ড ট্রান্সফার',
                      activeClass: 'border-[#12B8A6] text-[#12B8A6] dark:text-teal-400 bg-[#12B8A6]/5',
                    },
                    {
                      id: 'withdraw',
                      en: 'Withdraw (Min ৳500)',
                      bn: 'উইথড্র (ন্যূনতম ৳৫০০)',
                      activeClass: 'border-amber-600 text-amber-600 dark:text-amber-400 bg-amber-500/5',
                    },
                    {
                      id: 'methods',
                      en: 'Saved Methods',
                      bn: 'সেভড মেথড',
                      activeClass: 'border-[#2563EB] text-[#2563EB] dark:text-blue-400 bg-[#2563EB]/5',
                    },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setWalletSubTab(tab.id as typeof walletSubTab)}
                      className={`px-4 py-3 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors ${
                        walletSubTab === tab.id
                          ? tab.activeClass
                          : 'border-transparent text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white'
                      }`}
                    >
                      {locale === 'bn' ? tab.bn : tab.en}
                    </button>
                  ))}
                </div>

                <div className="p-5 sm:p-6">
                  {/* ADD MONEY */}
                  {walletSubTab === 'deposit' && (
                    <form onSubmit={(e) => void handleDeposit(e)} className="space-y-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#102A43] dark:text-white mb-2">
                          {locale === 'bn'
                            ? 'পেমেন্ট মাধ্যম নির্বাচন করুন (বিকাশ, রকেট, নগদ, উপায়, কার্ড, ব্যাংক)'
                            : 'Select Payment Method (bKash, Rocket, Nagad, Upay, Card, Bank)'}
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                          {PAYMENT_PROVIDERS.map((p) => {
                            const active = depProvider === p.id;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => setDepProvider(p.id)}
                                className={`p-3 rounded-xl border text-left transition-colors ${
                                  active
                                    ? 'border-[#2563EB] bg-[#2563EB]/5 ring-1 ring-[#2563EB]'
                                    : 'border-slate-200 dark:border-[#243B53] hover:border-slate-300'
                                }`}
                              >
                                <span
                                  className={`inline-flex items-center justify-center w-7 h-7 rounded-lg mb-1.5 ${p.accentClass}`}
                                >
                                  <ProviderIcon provider={p.id} className="w-4 h-4" />
                                </span>
                                <div className="text-xs font-bold text-[#102A43] dark:text-white truncate">
                                  {locale === 'bn' ? p.labelBn : p.labelEn}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {paymentMethods.filter((m) => m.provider === depProvider).length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-[#526077] dark:text-[#9FB3C8]">
                            {locale === 'bn' ? 'সেভ করা অ্যাকাউন্ট:' : 'Saved:'}
                          </span>
                          {paymentMethods
                            .filter((m) => m.provider === depProvider)
                            .map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => setDepAccount(m.accountIdentifier)}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white"
                              >
                                {m.label} ({m.accountIdentifier})
                              </button>
                            ))}
                        </div>
                      )}

                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-[#102A43] dark:text-white">
                          {locale === 'bn' ? 'টাকার পরিমাণ (৳ BDT)' : 'Amount to Add (BDT ৳)'}
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {DEPOSIT_PRESETS.map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => setDepAmount(String(amt))}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border font-mono-tabular ${
                                Number(depAmount) === amt
                                  ? 'bg-[#102A43] text-white border-[#102A43] dark:bg-[#2563EB] dark:border-[#2563EB]'
                                  : 'border-slate-200 dark:border-[#243B53] text-[#526077] dark:text-[#9FB3C8]'
                              }`}
                            >
                              ৳{amt.toLocaleString()}
                            </button>
                          ))}
                        </div>
                        <input
                          type="number"
                          min={10}
                          max={500000}
                          required
                          value={depAmount}
                          onChange={(e) => setDepAmount(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm font-semibold font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                            {depProvider === 'CARD'
                              ? locale === 'bn'
                                ? 'কার্ড নম্বর'
                                : 'Card Number'
                              : depProvider === 'BANK'
                              ? locale === 'bn'
                                ? 'ব্যাংক ও একাউন্ট নম্বর'
                                : 'Bank & Account Number'
                              : locale === 'bn'
                              ? 'মোবাইল ওয়ালেট নম্বর'
                              : 'Mobile Wallet Number'}
                          </span>
                          <input
                            type="text"
                            required
                            value={depAccount}
                            onChange={(e) => setDepAccount(e.target.value)}
                            placeholder={
                              locale === 'bn'
                                ? PAYMENT_PROVIDERS.find((p) => p.id === depProvider)?.placeholderBn
                                : PAYMENT_PROVIDERS.find((p) => p.id === depProvider)?.placeholderEn
                            }
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                            {locale === 'bn' ? 'অ্যাকাউন্ট হোল্ডারের নাম' : 'Account Holder Name'}
                          </span>
                          <input
                            type="text"
                            value={depHolderName}
                            onChange={(e) => setDepHolderName(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                          />
                        </label>
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs text-[#526077] dark:text-[#9FB3C8] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={depSaveMethod}
                          onChange={(e) => setDepSaveMethod(e.target.checked)}
                          className="rounded border-slate-300 text-[#2563EB]"
                        />
                        <span>
                          {locale === 'bn'
                            ? 'ভবিষ্যতের জন্য এই পেমেন্ট মেথড সেভ করে রাখুন'
                            : 'Save this payment method for quick future top-ups'}
                        </span>
                      </label>

                      <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-[#526077] dark:text-[#9FB3C8] flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#12B8A6]" />
                          {paymentConfig?.sslcommerzLive || paymentConfig?.stripeLive
                            ? locale === 'bn'
                              ? 'SSLCommerz / Stripe + MFS লাইভ গেটওয়ে সক্রিয়'
                              : 'SSLCommerz / Stripe + Live MFS Gateway Active'
                            : locale === 'bn'
                            ? 'SOMAJ লাইভ পেমেন্ট গেটওয়ে ও TrxID যাচাই সক্রিয়'
                            : 'Live MFS Merchant Gateway & TrxID Verification Active'}
                        </span>
                        <button
                          type="submit"
                          disabled={depositing}
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                        >
                          {depositing ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <CreditCard className="w-4 h-4" />
                          )}
                          <span>
                            {locale === 'bn'
                              ? `৳${Number(depAmount || 0).toLocaleString()} পেমেন্ট চেকআউট`
                              : `Checkout ৳${Number(depAmount || 0).toLocaleString()} Live`}
                          </span>
                        </button>
                      </div>
                    </form>
                  )}

                  {/* PEER-TO-PEER FUND TRANSFER */}
                  {walletSubTab === 'transfer' && (
                    <form onSubmit={(e) => void handleTransfer(e)} className="space-y-4">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-[#102A43] dark:text-white">
                          {locale === 'bn'
                            ? 'প্রাপকের @ইউজারনেম'
                            : 'Recipient @username'}
                        </label>
                        <div className="relative">
                          <AtSign className="w-4 h-4 text-[#526077] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            required
                            value={transferUsername}
                            onChange={(e) => setTransferUsername(e.target.value)}
                            placeholder="username"
                            className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                          />
                        </div>
                        {transferSuggestions.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                            <span className="text-[#526077] dark:text-[#9FB3C8]">
                              {locale === 'bn' ? 'সদস্য:' : 'Quick pick:'}
                            </span>
                            {transferSuggestions.map((person) => (
                              <button
                                key={person.userId}
                                type="button"
                                onClick={() => setTransferUsername(person.handle)}
                                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white"
                              >
                                @{person.handle}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                            {locale === 'bn' ? 'পরিমাণ (সর্বনিম্ন ৳১০)' : 'Amount (Min ৳10)'}
                          </span>
                          <input
                            type="number"
                            min={10}
                            max={500000}
                            required
                            value={transferAmount}
                            onChange={(e) => setTransferAmount(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm font-semibold font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                            {locale === 'bn' ? 'নোট (ঐচ্ছিক)' : 'Note (Optional)'}
                          </span>
                          <input
                            type="text"
                            value={transferNote}
                            onChange={(e) => setTransferNote(e.target.value)}
                            placeholder={locale === 'bn' ? 'যেমন: প্রজেক্টের জন্য...' : 'e.g. Project support'}
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                          />
                        </label>
                      </div>

                      {(securityOverview?.hasWalletPin || data.account.user.hasWalletPin) && (
                        <label className="block space-y-1 max-w-xs">
                          <span className="text-xs font-semibold text-[#102A43] dark:text-white flex items-center gap-1.5">
                            <Key className="w-3.5 h-3.5 text-[#2563EB]" />
                            {locale === 'bn' ? 'ওয়ালেট নিরাপত্তা পিন *' : 'Wallet Security PIN *'}
                          </span>
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={6}
                            required
                            value={transferWalletPin}
                            onChange={(e) => setTransferWalletPin(e.target.value.replace(/\D/g, ''))}
                            placeholder="••••"
                            className="w-full px-3.5 py-2 text-sm font-mono-tabular tracking-widest rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                          />
                        </label>
                      )}

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={transferring}
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#12B8A6] text-white hover:bg-teal-600 disabled:opacity-50 whitespace-nowrap"
                        >
                          {transferring ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Send className="w-4 h-4" />
                          )}
                          <span>
                            {locale === 'bn' ? 'ফান্ড ট্রান্সফার করুন' : 'Send Funds Now'}
                          </span>
                        </button>
                      </div>
                    </form>
                  )}

                  {/* WITHDRAW MONEY (MIN 500 BDT) */}
                  {walletSubTab === 'withdraw' && (
                    <form onSubmit={(e) => void handleWithdraw(e)} className="space-y-4">
                      <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                        {locale === 'bn'
                          ? 'ন্যূনতম ৫০০ টাকা (৳৫০০) উইথড্র করা যাবে। বিকাশ, রকেট, নগদ, উপায় বা ব্যাংক একাউন্টে সরাসরি টাকা তুলুন।'
                          : 'Minimum withdrawal amount is ৳500. Withdraw directly to bKash, Rocket, Nagad, Upay, Bank, or Card.'}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                        {PAYMENT_PROVIDERS.map((p) => {
                          const active = withdrawProvider === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => setWithdrawProvider(p.id)}
                              className={`p-2.5 rounded-xl border text-left transition-colors ${
                                active
                                  ? 'border-[#2563EB] bg-[#2563EB]/5 ring-1 ring-[#2563EB]'
                                  : 'border-slate-200 dark:border-[#243B53]'
                              }`}
                            >
                              <div className="text-xs font-bold text-[#102A43] dark:text-white truncate">
                                {locale === 'bn' ? p.labelBn : p.labelEn}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                            {locale === 'bn'
                              ? 'উইথড্র পরিমাণ (ন্যূনতম ৳৫০০)'
                              : 'Withdrawal Amount (Min ৳500)'}
                          </span>
                          <input
                            type="number"
                            min={500}
                            max={500000}
                            required
                            value={withdrawAmount}
                            onChange={(e) => setWithdrawAmount(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm font-semibold font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                            {locale === 'bn' ? 'প্রাপক একাউন্ট / নম্বর' : 'Payout Account / Number'}
                          </span>
                          <input
                            type="text"
                            required
                            value={withdrawAccount}
                            onChange={(e) => setWithdrawAccount(e.target.value)}
                            placeholder={
                              locale === 'bn'
                                ? PAYMENT_PROVIDERS.find((p) => p.id === withdrawProvider)?.placeholderBn
                                : PAYMENT_PROVIDERS.find((p) => p.id === withdrawProvider)?.placeholderEn
                            }
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                          />
                        </label>
                      </div>

                      {(securityOverview?.hasWalletPin || data.account.user.hasWalletPin) && (
                        <label className="block space-y-1 max-w-xs">
                          <span className="text-xs font-semibold text-[#102A43] dark:text-white flex items-center gap-1.5">
                            <Key className="w-3.5 h-3.5 text-amber-600" />
                            {locale === 'bn' ? 'ওয়ালেট নিরাপত্তা পিন *' : 'Wallet Security PIN *'}
                          </span>
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={6}
                            required
                            value={withdrawWalletPin}
                            onChange={(e) => setWithdrawWalletPin(e.target.value.replace(/\D/g, ''))}
                            placeholder="••••"
                            className="w-full px-3.5 py-2 text-sm font-mono-tabular tracking-widest rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                          />
                        </label>
                      )}

                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs text-[#526077] dark:text-[#9FB3C8] font-mono-tabular">
                          {locale === 'bn'
                            ? `উপলব্ধ ব্যালেন্স: ৳${currentBalance.toLocaleString()}`
                            : `Available: ৳${currentBalance.toLocaleString()}`}
                        </span>
                        <button
                          type="submit"
                          disabled={withdrawing || Number(withdrawAmount) < 500}
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#102A43] dark:bg-[#2563EB] text-white hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                        >
                          {withdrawing ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <ArrowUpRight className="w-4 h-4" />
                          )}
                          <span>
                            {locale === 'bn'
                              ? `৳${Number(withdrawAmount || 0).toLocaleString()} উইথড্র করুন`
                              : `Withdraw ৳${Number(withdrawAmount || 0).toLocaleString()}`}
                          </span>
                        </button>
                      </div>
                    </form>
                  )}

                  {/* SAVED PAYMENT METHODS */}
                  {walletSubTab === 'methods' && (
                    <div className="space-y-4">
                      <form
                        onSubmit={(e) => void handleSavePaymentMethod(e)}
                        className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53]"
                      >
                        <select
                          aria-label="Provider"
                          value={newMethodProvider}
                          onChange={(e) => setNewMethodProvider(e.target.value as PaymentProvider)}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                        >
                          {PAYMENT_PROVIDERS.map((p) => (
                            <option key={p.id} value={p.id}>
                              {locale === 'bn' ? p.labelBn : p.labelEn}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={newMethodLabel}
                          onChange={(e) => setNewMethodLabel(e.target.value)}
                          placeholder={locale === 'bn' ? 'লেবেল (যেমন: পার্সোনাল)' : 'Label (e.g. Personal)'}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                        />
                        <input
                          type="text"
                          required
                          value={newMethodAccount}
                          onChange={(e) => setNewMethodAccount(e.target.value)}
                          placeholder={locale === 'bn' ? 'নম্বর / কার্ড / একাউন্ট' : 'Account / Card / Mobile'}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                        />
                        <button
                          type="submit"
                          disabled={savingMethod}
                          className="px-3 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white whitespace-nowrap"
                        >
                          {locale === 'bn' ? '+ সেভ করুন' : '+ Save Method'}
                        </button>
                      </form>

                      {paymentMethods.length === 0 ? (
                        <p className="text-xs text-[#526077] dark:text-[#9FB3C8] py-4 text-center">
                          {locale === 'bn'
                            ? 'কোনো পেমেন্ট মেথড এখনো সেভ করা হয়নি।'
                            : 'No saved payment methods yet.'}
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                          {paymentMethods.map((m) => (
                            <div key={m.id} className="py-3 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <span className="w-8 h-8 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] flex items-center justify-center shrink-0">
                                  <ProviderIcon provider={m.provider} className="w-4 h-4 text-[#2563EB]" />
                                </span>
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-[#102A43] dark:text-white truncate">
                                    {m.label}
                                  </div>
                                  <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] font-mono-tabular truncate">
                                    {m.provider} · {m.accountIdentifier}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleDeletePaymentMethod(m.id)}
                                aria-label="Remove payment method"
                                className="p-1.5 rounded-lg text-[#526077] hover:text-red-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Pending Checkout Intents */}
              {paymentIntents.filter((p) => p.status === 'PENDING').length > 0 && (
                <div className="bg-white dark:bg-[#102A43] border border-amber-200 dark:border-amber-800/60 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#102A43] dark:text-white flex items-center gap-2">
                      <Clock className="w-4 h-4 text-amber-500" />
                      <span>
                        {locale === 'bn' ? 'অপেক্ষমাণ পেমেন্ট চেকআউট' : 'Pending Payment Checkouts'}
                      </span>
                    </h3>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                    {paymentIntents
                      .filter((p) => p.status === 'PENDING')
                      .slice(0, 5)
                      .map((pi) => {
                        const prov = paymentConfig?.providers.find((pr) => pr.id === pi.provider) ?? null;
                        return (
                          <div
                            key={pi.intentRef}
                            className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[#102A43] dark:text-white font-mono-tabular">
                                {pi.intentRef} · ৳{pi.totalPayableBdt.toLocaleString()} ({pi.provider})
                              </div>
                              <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                                {locale === 'bn' ? 'প্রাপক নাম্বার:' : 'Send to:'} {pi.merchantAccount}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setActiveCheckout({ intent: pi, providerInfo: prov })}
                                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700"
                              >
                                {locale === 'bn' ? 'চেকআউট ওপেন' : 'Complete Checkout'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleCancelPendingIntent(pi.intentRef)}
                                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] text-[#526077] hover:text-rose-600"
                              >
                                {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* Transaction Ledger */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-base font-bold text-[#102A43] dark:text-white">
                    {locale === 'bn' ? 'ওয়ালেট লেনদেন ইতিহাস' : 'Transaction History'}
                  </h3>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {[
                      { id: 'ALL', label: locale === 'bn' ? 'সব' : 'All' },
                      { id: 'DEPOSIT', label: locale === 'bn' ? 'যোগ' : 'Added' },
                      { id: 'GIFT', label: locale === 'bn' ? 'গিফট' : 'Gifts' },
                      { id: 'TRANSFER', label: locale === 'bn' ? 'ট্রান্সফার' : 'Transfers' },
                      { id: 'WITHDRAWAL', label: locale === 'bn' ? 'উইথড্র' : 'Withdrawals' },
                      { id: 'AD_SPEND', label: locale === 'bn' ? 'এড' : 'Ads' },
                      { id: 'VERIFICATION_FEE', label: locale === 'bn' ? 'ব্যাজ' : 'Badge' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTxFilter(f.id as typeof txFilter)}
                        className={`px-2.5 py-1 rounded-lg font-medium ${
                          txFilter === f.id
                            ? 'bg-[#102A43] text-white dark:bg-[#2563EB]'
                            : 'bg-[#F8FAFC] dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {selectedReceiptTx && (
                  <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-[#2563EB]/40 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#102A43] dark:text-white flex items-center gap-1.5">
                        <Receipt className="w-4 h-4 text-[#2563EB]" />
                        {locale === 'bn' ? 'ডিজিটাল পেমেন্ট রিসিপ্ট' : 'Digital Transaction Receipt'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedReceiptTx(null)}
                        className="text-[#526077] hover:text-[#102A43] dark:hover:text-white font-semibold"
                      >
                        {locale === 'bn' ? 'বন্ধ' : 'Close'}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono-tabular text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                      <div>Ref: {selectedReceiptTx.gatewayRef || `SMJ-TX-${selectedReceiptTx.id}`}</div>
                      {selectedReceiptTx.gatewayTrxId && <div>TrxID: {selectedReceiptTx.gatewayTrxId}</div>}
                      <div>
                        {locale === 'bn' ? 'মাধ্যম' : 'Provider'}: {selectedReceiptTx.provider}
                      </div>
                      <div>
                        {locale === 'bn' ? 'পরিমাণ' : 'Amount'}: ৳{Math.abs(selectedReceiptTx.netAmountBdt).toLocaleString()}
                      </div>
                    </div>
                  </div>
                )}

                {filteredTransactions.length === 0 ? (
                  <p className="text-xs text-[#526077] dark:text-[#9FB3C8] py-6 text-center">
                    {locale === 'bn' ? 'কোনো লেনদেন এখনো হয়নি।' : 'No transactions recorded yet.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                    {filteredTransactions.map((tx) => {
                      const isCredit = tx.netAmountBdt >= 0;
                      return (
                        <div key={tx.id} className="py-3 flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <span
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                                isCredit
                                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                                  : 'bg-slate-100 text-[#526077] dark:bg-[#0B192C] dark:text-[#9FB3C8]'
                              }`}
                            >
                              {isCredit ? (
                                <ArrowDownLeft className="w-4 h-4" />
                              ) : (
                                <ArrowUpRight className="w-4 h-4" />
                              )}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[#102A43] dark:text-white truncate">
                                {tx.counterpartyLabel || tx.txType}
                              </div>
                              <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                                {tx.note}
                              </div>
                              <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] mt-0.5 font-mono-tabular">
                                {formatRelativePostTime(tx.createdAt, locale)} · {tx.provider}
                                {tx.gatewayTrxId ? ` · TrxID: ${tx.gatewayTrxId}` : ''}
                                {tx.serviceChargeBdt > 0
                                  ? ` · ${locale === 'bn' ? 'সার্ভিস চার্জ (১%)' : 'Fee (1%)'}: ৳${tx.serviceChargeBdt}`
                                  : ''}
                                {' · '}
                                <button
                                  type="button"
                                  onClick={() => setSelectedReceiptTx(tx)}
                                  className="text-[#2563EB] dark:text-blue-400 hover:underline font-sans font-semibold"
                                >
                                  {locale === 'bn' ? 'রিসিপ্ট' : 'Receipt'}
                                </button>
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0 font-mono-tabular">
                            <div
                              className={`text-sm font-bold ${
                                isCredit
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-[#102A43] dark:text-white'
                              }`}
                            >
                              {isCredit ? '+' : '-'}৳{Math.abs(tx.netAmountBdt).toLocaleString()}
                            </div>
                            <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                              {locale === 'bn' ? 'ব্যালেন্স' : 'Bal'}: ৳{tx.balanceAfterBdt.toLocaleString()}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 3. GREEN VERIFIED BADGE SYSTEM */}
          {activeTab === 'verification' && (
            <div className="space-y-5">
              {/* Current Status Banner */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center shrink-0">
                      <VerifiedBadge size="lg" locale={locale} />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-[#102A43] dark:text-white">
                          {locale === 'bn' ? 'সবুজ ভেরিফায়েড ব্যাজ সিস্টেম' : 'Green Verified Badge'}
                        </h2>
                        <span
                          className={`px-2.5 py-0.5 text-[11px] font-bold rounded-full ${
                            verification?.verified || myPersonal?.verified
                              ? 'bg-[#16A34A] text-white'
                              : 'bg-slate-100 text-[#526077] dark:bg-[#0B192C] dark:text-[#9FB3C8]'
                          }`}
                        >
                          {verification?.verified || myPersonal?.verified
                            ? locale === 'bn'
                              ? 'সক্রিয় (Verified)'
                              : 'Active'
                            : locale === 'bn'
                            ? 'ভেরিফায়েড নয়'
                            : 'Not Verified'}
                        </span>
                      </div>
                      <p className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-1">
                        {verification?.verified || myPersonal?.verified
                          ? (verification?.verifiedType || myPersonal?.verifiedType) === 'PAID_MONTHLY'
                            ? locale === 'bn'
                              ? `মাসিক পেইড প্ল্যান চালু আছে${verification?.verifiedExpiresAt ? ` · মেয়াদ শেষ: ${new Date(verification.verifiedExpiresAt).toLocaleDateString('bn-BD')}` : ''}।`
                              : `Monthly paid plan active${verification?.verifiedExpiresAt ? ` · Expires ${new Date(verification.verifiedExpiresAt).toLocaleDateString()}` : ''}.`
                            : (verification?.verifiedType || myPersonal?.verifiedType) === 'FREE_CELEBRITY'
                            ? locale === 'bn'
                              ? 'সেলিব্রিটি হিসেবে স্থায়ী ফ্রি সবুজ ভেরিফায়েড ব্যাজ সক্রিয় রয়েছে।'
                              : 'Permanent free Celebrity Green Verified Badge active.'
                            : (verification?.verifiedType || myPersonal?.verifiedType) === 'FREE_ORGANIZATION'
                            ? locale === 'bn'
                              ? 'সংগঠন / প্রতিষ্ঠান হিসেবে স্থায়ী ফ্রি সবুজ ভেরিফায়েড ব্যাজ সক্রিয় রয়েছে।'
                              : 'Permanent free Organization Green Verified Badge active.'
                            : locale === 'bn'
                            ? 'অফিসিয়াল অ্যাডমিন কর্তৃক স্থায়ী সবুজ ভেরিফায়েড ব্যাজ সক্রিয় রয়েছে।'
                            : 'Official permanent Green Verified Badge active.'
                          : locale === 'bn'
                          ? '১ মাসে চার্জ মাত্র ৳১০০ টাকা। তবে বাস্তব সেলিব্রিটি বা ভালো সংগঠন হলে সম্পূর্ণ ফ্রি আবেদন করতে পারবেন।'
                          : 'Monthly charge is ৳100/month. Verified real celebrities and reputable organizations can apply for free verification.'}
                      </p>
                    </div>
                  </div>

                  {myPersonal && (
                    <button
                      type="button"
                      onClick={() => onOpenProfile('PERSONAL', myPersonal.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#16A34A]"
                    >
                      <span>{data.account.user.displayName}</span>
                      {(verification?.verified || myPersonal.verified) && (
                        <VerifiedBadge size="xs" locale={locale} />
                      )}
                    </button>
                  )}
                </div>

                {(verification?.verifiedType === 'PAID_MONTHLY' ||
                  verification?.subscription?.planType === 'MONTHLY_PAID') && (
                  <div className="pt-3 border-t border-slate-100 dark:border-[#243B53] flex flex-wrap items-center justify-between gap-3">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-[#102A43] dark:text-white cursor-pointer">
                      <input
                        type="checkbox"
                        checked={verifAutoRenew}
                        disabled={togglingAutoRenew}
                        onChange={(e) => void handleToggleAutoRenew(e.target.checked)}
                        className="rounded border-slate-300 text-[#16A34A] focus:ring-[#16A34A]"
                      />
                      <span>
                        {locale === 'bn'
                          ? 'মাস শেষে ওয়ালেট থেকে স্বয়ংক্রিয় নবায়ন (৳১০০/মাস)'
                          : 'Auto-renew monthly from Wallet balance (৳100/mo)'}
                      </span>
                    </label>
                    {verification?.verifiedExpiresAt && (
                      <span className="inline-flex items-center gap-1 text-xs font-mono-tabular text-[#526077] dark:text-[#9FB3C8]">
                        <Clock className="w-3.5 h-3.5 text-[#16A34A]" />
                        {locale === 'bn' ? 'পরবর্তী মেয়াদ:' : 'Valid until:'}{' '}
                        {new Date(verification.verifiedExpiresAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Option A & Option B Split */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                {/* Option A: Paid Monthly ৳100 Plan */}
                <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 flex flex-col justify-between space-y-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#16A34A]">
                        <Sparkles className="w-3.5 h-3.5" />
                        {locale === 'bn' ? 'মাসিক প্ল্যান' : 'Monthly Plan'}
                      </span>
                      <span className="text-xl font-extrabold font-mono-tabular text-[#102A43] dark:text-white">
                        ৳100
                        <span className="text-xs font-normal text-[#526077] dark:text-[#9FB3C8]">
                          /{locale === 'bn' ? 'মাস' : 'mo'}
                        </span>
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-[#102A43] dark:text-white">
                      {locale === 'bn'
                        ? 'সরাসরি সবুজ ভেরিফায়েড ব্যাজ চালু করুন'
                        : 'Instant Green Verified Badge Subscription'}
                    </h3>

                    <ul className="space-y-2 text-xs text-[#526077] dark:text-[#9FB3C8]">
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                        <span>
                          {locale === 'bn'
                            ? 'প্রোফাইল, পোস্ট, কমেন্ট ও সার্চে তাৎক্ষণিক সবুজ ব্যাজ'
                            : 'Instant Green Badge across profile, posts, comments & search'}
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                        <span>
                          {locale === 'bn'
                            ? 'প্রতি মাসে ওয়ালেট ব্যালেন্স থেকে ৳১০০ চার্জ হবে (৩০ দিন মেয়াদ)'
                            : '৳100 billed every 30 days directly from your Wallet balance'}
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                        <span>
                          {locale === 'bn'
                            ? 'বিকাশ, রকেট, নগদ, উপায়, কার্ড বা ব্যাংক থেকে টাকা যোগ করে পরিশোধযোগ্য'
                            : 'Payable via wallet funded by bKash, Rocket, Nagad, Upay, Card, or Bank'}
                        </span>
                      </li>
                    </ul>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-[#243B53]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#526077] dark:text-[#9FB3C8]">
                        {locale === 'bn' ? 'আপনার ওয়ালেট ব্যালেন্স:' : 'Wallet Balance:'}
                      </span>
                      <span className="font-bold font-mono-tabular text-[#102A43] dark:text-white">
                        ৳{currentBalance.toLocaleString()}
                      </span>
                    </div>

                    {verification?.verified &&
                    (verification.verifiedType === 'FREE_CELEBRITY' ||
                      verification.verifiedType === 'FREE_ORGANIZATION' ||
                      verification.verifiedType === 'ADMIN_GRANTED') ? (
                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300 text-center">
                        {locale === 'bn'
                          ? 'আপনার অ্যাকাউন্টে স্থায়ী ফ্রি সবুজ ব্যাজ রয়েছে — কোনো মাসিক ফি লাগবে না।'
                          : 'You already hold a permanent free/official Green Verified Badge.'}
                      </div>
                    ) : (
                      <>
                        {!verification?.verified && (
                          <label className="flex items-center gap-2 text-xs text-[#172B4D] dark:text-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={verifAutoRenew}
                              onChange={(e) => setVerifAutoRenew(e.target.checked)}
                              className="rounded border-slate-300 text-[#16A34A]"
                            />
                            <span>
                              {locale === 'bn'
                                ? 'প্রতি মাসে স্বয়ংক্রিয় নবায়ন (Auto-Renew)'
                                : 'Enable monthly auto-renew'}
                            </span>
                          </label>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={subscribingVerif || currentBalance < 100}
                            onClick={() => void handleSubscribeVerification()}
                            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-[#16A34A] text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {subscribingVerif ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <RefreshCw className="w-4 h-4" />
                            )}
                            <span>
                              {verification?.verified && verification?.verifiedType === 'PAID_MONTHLY'
                                ? locale === 'bn'
                                  ? 'মেয়াদ +১ মাস বাড়ান (৳১০০)'
                                  : 'Extend +1 Month (৳100)'
                                : locale === 'bn'
                                ? '৳১০০ দিয়ে ভেরিফায়েড হোন'
                                : 'Activate for ৳100 / Month'}
                            </span>
                          </button>
                          {currentBalance < 100 && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('wallet')}
                              className="px-3.5 py-2.5 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 whitespace-nowrap"
                            >
                              {locale === 'bn' ? 'টাকা যোগ করুন' : 'Add Money'}
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Option B: Free Verification Application for Celebrities & Reputable Organizations */}
                <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-4">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                        <Award className="w-3.5 h-3.5" />
                        {locale === 'bn' ? 'সম্পূর্ণ ফ্রি আবেদন' : 'Free Eligibility'}
                      </span>
                      <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                        ৳0 · {locale === 'bn' ? 'আজীবন ফ্রি' : 'Free Forever'}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-[#102A43] dark:text-white mt-1.5">
                      {locale === 'bn'
                        ? 'বাস্তব সেলিব্রিটি বা ভালো সংগঠনের জন্য ফ্রি আবেদন'
                        : 'Apply Free as Celebrity or Reputable Organization'}
                    </h3>
                    <p className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-0.5">
                      {locale === 'bn'
                        ? 'আপনি প্রকৃত পাবলিক ফিগার/সেলিব্রিটি বা স্বীকৃত সামাজিক/শিক্ষা/সেবা সংগঠন হলে কোনো চার্জ ছাড়াই সবুজ ব্যাজের আবেদন করুন।'
                        : 'Verified public figures, artists, journalists, and reputable civic/non-profit organizations receive a free permanent Green Badge.'}
                    </p>
                  </div>

                  <form onSubmit={(e) => void handleApplyFreeVerification(e)} className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setAppCategory('CELEBRITY')}
                        className={`p-2.5 rounded-xl border text-left transition-colors ${
                          appCategory === 'CELEBRITY'
                            ? 'border-[#16A34A] bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-[#16A34A]'
                            : 'border-slate-200 dark:border-[#243B53]'
                        }`}
                      >
                        <div className="text-xs font-bold text-[#102A43] dark:text-white">
                          {locale === 'bn' ? 'বাস্তব সেলিব্রিটি' : 'Real Celebrity'}
                        </div>
                        <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                          {locale === 'bn' ? 'শিল্পী, খেলোয়াড়, সাংবাদিক' : 'Public figure, creator, athlete'}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAppCategory('ORGANIZATION')}
                        className={`p-2.5 rounded-xl border text-left transition-colors ${
                          appCategory === 'ORGANIZATION'
                            ? 'border-[#16A34A] bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-[#16A34A]'
                            : 'border-slate-200 dark:border-[#243B53]'
                        }`}
                      >
                        <div className="text-xs font-bold text-[#102A43] dark:text-white">
                          {locale === 'bn' ? 'ভালো সংগঠন / প্রতিষ্ঠান' : 'Reputable Organization'}
                        </div>
                        <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                          {locale === 'bn' ? 'এনজিও, ক্লাব, শিক্ষা প্রতিষ্ঠান' : 'NGO, foundation, civic body'}
                        </div>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-[#102A43] dark:text-white">
                          {locale === 'bn' ? 'আপনার / প্রতিষ্ঠানের নাম' : 'Applicant / Entity Name'}
                        </span>
                        <input
                          type="text"
                          required
                          value={appName}
                          onChange={(e) => setAppName(e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-[#102A43] dark:text-white">
                          {appCategory === 'CELEBRITY'
                            ? locale === 'bn'
                              ? 'পরিচিতি / পেশা'
                              : 'Profession / Public Role'
                            : locale === 'bn'
                            ? 'সংগঠনের ধরন / রেজিস্ট্রেশন'
                            : 'Organization Type / Reg No.'}
                        </span>
                        <input
                          type="text"
                          required
                          value={appOrgOrTitle}
                          onChange={(e) => setAppOrgOrTitle(e.target.value)}
                          placeholder={
                            appCategory === 'CELEBRITY'
                              ? locale === 'bn'
                                ? 'যেমন: সংগীতশিল্পী / জাতীয় খেলোয়াড়'
                                : 'e.g. Musician / Journalist'
                              : locale === 'bn'
                              ? 'যেমন: অলাভজনক শিক্ষা ও সেবা সংগঠন'
                              : 'e.g. Registered Non-Profit Charity'
                          }
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                        />
                      </label>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn'
                          ? 'প্রমাণ / অফিসিয়াল লিংক (সংবাদ, ওয়েবসাইট, উইকিপিডিয়া বা সোশ্যাল লিংক)'
                          : 'Reference Links (News, Official Site, Wikipedia, Social)'}
                      </span>
                      <input
                        type="text"
                        required
                        value={appRefLinks}
                        onChange={(e) => setAppRefLinks(e.target.value)}
                        placeholder="https://..."
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn'
                          ? 'কেন ফ্রি সবুজ ব্যাজ প্রাপ্য তার বিবরণ (ন্যূনতম ১৫ অক্ষর)'
                          : 'Verification Details & Public Impact (min 15 chars)'}
                      </span>
                      <textarea
                        rows={3}
                        required
                        minLength={15}
                        value={appJustification}
                        onChange={(e) => setAppJustification(e.target.value)}
                        placeholder={
                          locale === 'bn'
                            ? 'আপনার পরিচিতি বা সংগঠনের সামাজিক কার্যক্রমের সংক্ষিপ্ত বিবরণ লিখুন...'
                            : 'Describe public notability or community impact of your organization...'
                        }
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'যোগাযোগ ইমেইল / ফোন (ঐচ্ছিক)' : 'Contact Email / Phone'}
                      </span>
                      <input
                        type="text"
                        value={appContact}
                        onChange={(e) => setAppContact(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>

                    <button
                      type="submit"
                      disabled={submittingVerifApp}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-[#102A43] dark:bg-[#2563EB] text-white hover:opacity-95 disabled:opacity-50"
                    >
                      {submittingVerifApp ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Building2 className="w-4 h-4" />
                      )}
                      <span>
                        {locale === 'bn'
                          ? 'ফ্রি সবুজ ব্যাজের জন্য আবেদন জমা দিন'
                          : 'Submit Free Verification Application'}
                      </span>
                    </button>
                  </form>
                </div>
              </div>

              {/* Submitted Free Verification Applications History */}
              {(verification?.applications?.length ?? 0) > 0 && (
                <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-3">
                  <h3 className="text-base font-bold text-[#102A43] dark:text-white">
                    {locale === 'bn' ? 'আপনার ফ্রি ভেরিফিকেশন আবেদনসমূহ' : 'Your Free Verification Applications'}
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                    {verification!.applications.map((app) => (
                      <div key={app.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-[#102A43] dark:text-white">
                              {app.applicantName}
                            </span>
                            <span className="text-[11px] font-semibold text-[#526077] dark:text-[#9FB3C8]">
                              · {app.organizationOrTitle}
                            </span>
                          </div>
                          <p className="text-xs text-[#526077] dark:text-[#9FB3C8] line-clamp-2">
                            {app.justification}
                          </p>
                          {app.reviewerNote && (
                            <p className="text-[11px] text-[#2563EB] dark:text-blue-400">
                              {locale === 'bn' ? 'রিভিউ নোট:' : 'Review note:'} {app.reviewerNote}
                            </p>
                          )}
                        </div>
                        <span
                          className={`px-2.5 py-1 text-[11px] font-bold rounded-lg shrink-0 ${
                            app.status === 'APPROVED'
                              ? 'bg-[#16A34A] text-white'
                              : app.status === 'REJECTED'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                          }`}
                        >
                          {app.status === 'APPROVED'
                            ? locale === 'bn'
                              ? 'অনুমোদিত'
                              : 'Approved'
                            : app.status === 'REJECTED'
                            ? locale === 'bn'
                              ? 'প্রত্যাখ্যাত'
                              : 'Rejected'
                            : locale === 'bn'
                            ? 'রিভিউ চলছে'
                            : 'Pending Review'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 4. ADS MANAGER & PREFERENCES */}
          {activeTab === 'ads' && (
            <div className="space-y-5">
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-[#102A43] dark:text-white">
                      {locale === 'bn' ? 'এড ম্যানেজার ও বিজ্ঞাপন' : 'Ads Manager & Preferences'}
                    </h2>
                    <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn'
                        ? 'আপনার ওয়ালেট ব্যালেন্স ব্যবহার করে পোস্ট বুস্ট বা স্পন্সরড এড রান করুন।'
                        : 'Boost your posts or run sponsored campaigns funded directly from your Wallet balance.'}
                    </p>
                  </div>
                  <div className="text-right font-mono-tabular">
                    <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn' ? 'এড ব্যালেন্স' : 'Ad Balance'}
                    </div>
                    <div className="text-base font-bold text-[#102A43] dark:text-white">
                      ৳{currentBalance.toLocaleString()}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('wallet')}
                      className="text-xs font-semibold text-[#2563EB] hover:underline"
                    >
                      {locale === 'bn' ? '+ টাকা যোগ করুন' : '+ Add Funds'}
                    </button>
                  </div>
                </div>

                {settings && (
                  <div className="border-y border-slate-100 dark:border-[#243B53]">
                    <ToggleRow
                      title={locale === 'bn' ? 'পার্সোনালাইজড বিজ্ঞাপন' : 'Ad Personalization'}
                      description={
                        locale === 'bn'
                          ? 'আপনার আগ্রহ ও অ্যাক্টিভিটি অনুযায়ী প্রাসঙ্গিক এড দেখান'
                          : 'Use your interests and ecosystem activity to show relevant ads'
                      }
                      checked={settings.adPersonalization}
                      disabled={savingSetting}
                      onChange={(val) => void patchSettings({ adPersonalization: val })}
                    />
                  </div>
                )}

                <form onSubmit={(e) => void handleLaunchAd(e)} className="space-y-3">
                  <div className="text-sm font-bold text-[#102A43] dark:text-white">
                    {locale === 'bn' ? 'নতুন এড ক্যাম্পেইন চালু করুন' : 'Launch New Ad Campaign'}
                  </div>

                  {myPosts.length > 0 && (
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                        {locale === 'bn'
                          ? 'বিদ্যমান পোস্ট বুস্ট করুন (ঐচ্ছিক)'
                          : 'Boost an existing post (Optional)'}
                      </span>
                      <select
                        value={adPostId}
                        onChange={(e) => {
                          setAdPostId(e.target.value);
                          const chosen = myPosts.find((p) => String(p.id) === e.target.value);
                          if (chosen && !adTitle) {
                            setAdTitle(chosen.title || chosen.body.slice(0, 60));
                            setAdBody(chosen.body.slice(0, 180));
                          }
                        }}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      >
                        <option value="">
                          {locale === 'bn' ? 'কাস্টম বিজ্ঞাপন লিখুন' : 'Custom Sponsored Campaign'}
                        </option>
                        {myPosts.map((p) => (
                          <option key={p.id} value={p.id}>
                            #{p.id} · {(p.title || p.body).slice(0, 65)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'ক্যাম্পেইনের শিরোনাম' : 'Campaign Title'}
                      </span>
                      <input
                        type="text"
                        required
                        value={adTitle}
                        onChange={(e) => setAdTitle(e.target.value)}
                        placeholder={locale === 'bn' ? 'যেমন: আমার উদ্যোগ প্রচার' : 'e.g. Promote Community Craft'}
                        className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'টার্গেট অডিয়েন্স' : 'Target Audience'}
                      </span>
                      <input
                        type="text"
                        value={adAudience}
                        onChange={(e) => setAdAudience(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>
                  </div>

                  <textarea
                    rows={2}
                    value={adBody}
                    onChange={(e) => setAdBody(e.target.value)}
                    placeholder={locale === 'bn' ? 'বিজ্ঞাপনের বিবরণ লিখুন...' : 'Ad copy & description...'}
                    className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                  />

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'বাজেট (৳)' : 'Budget (৳)'}
                      </span>
                      <input
                        type="number"
                        min={50}
                        max={500000}
                        required
                        value={adBudget}
                        onChange={(e) => setAdBudget(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'মেয়াদ (দিন)' : 'Days'}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={90}
                        required
                        value={adDays}
                        onChange={(e) => setAdDays(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'বাটন লেখা' : 'CTA Label'}
                      </span>
                      <input
                        type="text"
                        value={adCtaLabel}
                        onChange={(e) => setAdCtaLabel(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'লিংক (ঐচ্ছিক)' : 'CTA URL'}
                      </span>
                      <input
                        type="text"
                        value={adCtaUrl}
                        onChange={(e) => setAdCtaUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-xs text-[#526077] dark:text-[#9FB3C8] font-mono-tabular">
                      {locale === 'bn'
                        ? `আনুমানিক রিচ: ${Math.max(120, Math.round(Number(adBudget || 0) * 12)).toLocaleString()}+ জন`
                        : `Est. reach: ${Math.max(120, Math.round(Number(adBudget || 0) * 12)).toLocaleString()}+ impressions`}
                    </span>
                    <button
                      type="submit"
                      disabled={launchingAd}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      {launchingAd ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                      <span>{locale === 'bn' ? 'এড রান করুন' : 'Launch Ad Campaign'}</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Active/Paused Campaigns List */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-3">
                <h3 className="text-base font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'আপনার এড ক্যাম্পেইনসমূহ' : 'Your Ad Campaigns'}
                </h3>
                {campaigns.length === 0 ? (
                  <p className="text-xs text-[#526077] dark:text-[#9FB3C8] py-4 text-center">
                    {locale === 'bn' ? 'এখনো কোনো এড ক্যাম্পেইন তৈরি হয়নি।' : 'No ad campaigns launched yet.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                    {campaigns.map((camp) => (
                      <div key={camp.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[#102A43] dark:text-white truncate">
                              {camp.title}
                            </span>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                                camp.status === 'ACTIVE'
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                                  : 'bg-slate-100 text-[#526077] dark:bg-[#0B192C] dark:text-[#9FB3C8]'
                              }`}
                            >
                              {camp.status}
                            </span>
                          </div>
                          <div className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-0.5 font-mono-tabular">
                            {locale === 'bn' ? 'বাজেট' : 'Budget'}: ৳{camp.budgetBdt.toLocaleString()} ·{' '}
                            {camp.durationDays}d · {camp.impressions.toLocaleString()} impressions ·{' '}
                            {camp.clicks.toLocaleString()} clicks
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleToggleCampaignStatus(camp)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] whitespace-nowrap"
                        >
                          {camp.status === 'ACTIVE' ? (
                            <>
                              <Pause className="w-3.5 h-3.5" />
                              <span>{locale === 'bn' ? 'পজ করুন' : 'Pause'}</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5" />
                              <span>{locale === 'bn' ? 'চালু করুন' : 'Resume'}</span>
                            </>
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4. PASSWORD & SECURITY CENTER */}
          {activeTab === 'security' && (
            <div className="space-y-5">
              {/* Password & Login Alerts */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-6">
                <div>
                  <h2 className="text-lg font-bold text-[#102A43] dark:text-white">
                    {locale === 'bn' ? 'পাসওয়ার্ড ও নিরাপত্তা কেন্দ্র' : 'Password & Security Center'}
                  </h2>
                  <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn'
                      ? '২এফএ (2FA), ওয়ালেট পিন, অ্যাক্টিভ ডিভাইস সেশন ও লগইন অ্যালার্ট নিয়ন্ত্রণ করুন।'
                      : 'Configure Two-Factor Authentication (TOTP), Wallet Transaction PIN, active devices, and login alerts.'}
                  </p>
                </div>

                <form onSubmit={(e) => void handleUpdatePassword(e)} className="space-y-3 max-w-md">
                  {data.account.user.hasPassword && (
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'বর্তমান পাসওয়ার্ড' : 'Current Password'}
                      </span>
                      <input
                        type="password"
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>
                  )}
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                      {data.account.user.hasPassword
                        ? locale === 'bn'
                          ? 'নতুন পাসওয়ার্ড'
                          : 'New Password'
                        : locale === 'bn'
                        ? 'ইমেইল, ফোন ও @ইউজারনেম লগইনের জন্য পাসওয়ার্ড সেট করুন'
                        : 'Set a Password for Email, Phone & @username Login'}
                    </span>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                    />
                    <p className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn'
                        ? 'এই একটিই পাসওয়ার্ড আপনার ইমেইল, ফোন নাম্বার ও @ইউজারনেম সবগুলোতে লগইনের জন্য কাজ করবে।'
                        : 'One shared password works across your email, phone number, and @username.'}
                    </p>
                  </label>
                  <button
                    type="submit"
                    disabled={savingPassword}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>
                      {savingPassword
                        ? locale === 'bn'
                          ? 'আপডেট হচ্ছে...'
                          : 'Saving...'
                        : locale === 'bn'
                        ? 'পাসওয়ার্ড সেভ করুন'
                        : 'Save Password'}
                    </span>
                  </button>
                </form>

                {settings && (
                  <div className="pt-4 border-t border-slate-100 dark:border-[#243B53]">
                    <ToggleRow
                      title={locale === 'bn' ? 'অচেনা ডিভাইস লগইন অ্যালার্ট' : 'Unrecognized Device Login Alerts'}
                      description={
                        locale === 'bn'
                          ? 'নতুন ডিভাইস বা আইপি থেকে লগইন হলে সাথে সাথে নোটিফিকেশন পান'
                          : 'Receive an instant alert whenever your account is accessed from a new device or IP'
                      }
                      checked={settings.loginAlerts}
                      disabled={savingSetting}
                      onChange={(val) => void patchSettings({ loginAlerts: val })}
                    />
                  </div>
                )}
              </div>

              {/* Real Two-Factor Authentication (TOTP 2FA) Card */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck
                      className={`w-5 h-5 shrink-0 mt-0.5 ${
                        securityOverview?.twoFactorEnabled || settings?.twoFactorEnabled
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-[#2563EB]'
                      }`}
                    />
                    <div>
                      <h3 className="text-base font-bold text-[#102A43] dark:text-white">
                        {locale === 'bn'
                          ? 'টু-ফ্যাক্টর অথেনটিকেশন (Authenticator 2FA)'
                          : 'Two-Factor Authentication (TOTP 2FA)'}
                      </h3>
                      <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                        {securityOverview?.twoFactorEnabled || settings?.twoFactorEnabled
                          ? locale === 'bn'
                            ? `সক্রিয় · অবশিষ্ট রিকভারি কোড: ${securityOverview?.recoveryCodesRemaining ?? 8}টি`
                            : `Active · Backup recovery codes remaining: ${securityOverview?.recoveryCodesRemaining ?? 8}`
                          : locale === 'bn'
                          ? 'Google Authenticator / Authy অ্যাপ দিয়ে আপনার লগইন ২ স্তরের সুরক্ষায় রাখুন'
                          : 'Protect logins with a 6-digit TOTP Authenticator code & one-time backup recovery codes'}
                      </p>
                    </div>
                  </div>

                  {!(securityOverview?.twoFactorEnabled || settings?.twoFactorEnabled) ? (
                    <button
                      type="button"
                      disabled={twoFaActionLoading}
                      onClick={() => void handleStart2faSetup()}
                      className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {twoFaActionLoading
                        ? locale === 'bn'
                          ? 'প্রস্তুত হচ্ছে...'
                          : 'Preparing...'
                        : locale === 'bn'
                        ? '2FA সেটআপ করুন'
                        : 'Set Up 2FA'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDisable2faOpen((prev) => !prev)}
                      className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      {locale === 'bn' ? '2FA বন্ধ করুন' : 'Disable 2FA'}
                    </button>
                  )}
                </div>

                {setup2faData && (
                  <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] space-y-4">
                    <div className="space-y-2">
                      <div className="text-xs font-bold text-[#102A43] dark:text-white">
                        {locale === 'bn'
                          ? 'ধাপ ১: এই সিক্রেট কী আপনার Authenticator অ্যাপে যোগ করুন'
                          : 'Step 1: Add this Secret Key to your Authenticator App'}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] text-xs font-mono-tabular font-bold text-[#2563EB] select-all">
                          {setup2faData.secret}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copySecurityText(setup2faData.secret, '2FA Secret')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{locale === 'bn' ? 'সিক্রেট কপি' : 'Copy Key'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void copySecurityText(setup2faData.otpauthUri, 'otpauth URI')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{locale === 'bn' ? 'otpauth URI কপি' : 'Copy URI'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#102A43] dark:text-white">
                          {locale === 'bn'
                            ? 'ধাপ ২: জরুরি রিকভারি কোডগুলো সংরক্ষণ করুন (৮টি)'
                            : 'Step 2: Save Your 8 One-Time Backup Recovery Codes'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void copySecurityText(
                              setup2faData.recoveryCodes.join('\n'),
                              'Recovery codes',
                            )
                          }
                          className="text-xs font-semibold text-[#2563EB] hover:underline"
                        >
                          {locale === 'bn' ? 'সবগুলো কপি করুন' : 'Copy All'}
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {setup2faData.recoveryCodes.map((code) => (
                          <div
                            key={code}
                            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] text-xs font-mono-tabular font-bold text-center text-[#102A43] dark:text-white"
                          >
                            {code}
                          </div>
                        ))}
                      </div>
                    </div>

                    <form onSubmit={(e) => void handleEnable2fa(e)} className="flex flex-wrap items-end gap-2 pt-1">
                      <label className="block space-y-1 flex-1 min-w-[200px]">
                        <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                          {locale === 'bn'
                            ? 'ধাপ ৩: অ্যাপ থেকে ৬ ডিজিটের কোড লিখে চালু করুন'
                            : 'Step 3: Enter 6-Digit Authenticator Code'}
                        </span>
                        <input
                          type="text"
                          required
                          maxLength={6}
                          value={setup2faCode}
                          onChange={(e) => setSetup2faCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="123456"
                          className="w-full px-3.5 py-2 text-sm font-mono-tabular font-bold tracking-widest rounded-xl border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={twoFaActionLoading || setup2faCode.length < 6}
                        className="px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {locale === 'bn' ? 'যাচাই ও 2FA চালু করুন' : 'Verify & Activate 2FA'}
                      </button>
                    </form>
                  </div>
                )}

                {disable2faOpen && (
                  <form
                    onSubmit={(e) => void handleDisable2fa(e)}
                    className="p-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800 space-y-3"
                  >
                    <p className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                      {locale === 'bn'
                        ? '2FA বন্ধ করতে আপনার অ্যাকাউন্ট পাসওয়ার্ড অথবা বর্তমান ৬ ডিজিটের কোড দিন।'
                        : 'Confirm your password or enter a current 2FA/recovery code to disable 2FA.'}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="password"
                        value={disable2faPassword}
                        onChange={(e) => setDisable2faPassword(e.target.value)}
                        placeholder={locale === 'bn' ? 'পাসওয়ার্ড (থাকলে)' : 'Account Password'}
                        className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                      />
                      <input
                        type="text"
                        value={disable2faCode}
                        onChange={(e) => setDisable2faCode(e.target.value.toUpperCase())}
                        placeholder={locale === 'bn' ? 'অথবা ৬ ডিজিটের কোড' : 'Or 2FA / Recovery Code'}
                        className="px-3 py-2 text-xs font-mono-tabular rounded-xl border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setDisable2faOpen(false)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53]"
                      >
                        {locale === 'bn' ? 'বাতিল' : 'Cancel'}
                      </button>
                      <button
                        type="submit"
                        disabled={twoFaActionLoading || (!disable2faPassword && !disable2faCode.trim())}
                        className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        {locale === 'bn' ? 'নিশ্চিত করুন' : 'Confirm Disable'}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Wallet Transaction PIN Card */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Key className="w-5 h-5 text-[#12B8A6] shrink-0 mt-0.5" />
                    <div>
                      <h3 className="text-base font-bold text-[#102A43] dark:text-white">
                        {locale === 'bn'
                          ? 'ওয়ালেট ট্রানজেকশন পিন (Wallet PIN)'
                          : 'Wallet Transaction PIN'}
                      </h3>
                      <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                        {securityOverview?.hasWalletPin || data.account.user.hasWalletPin
                          ? locale === 'bn'
                            ? 'সক্রিয় — ফান্ড ট্রান্সফার, উইথড্র ও ওয়ালেট অর্ডারে পিন আবশ্যক।'
                            : 'Active — Required before fund transfers, withdrawals, and wallet checkout.'
                          : locale === 'bn'
                          ? 'উইথড্র ও ফান্ড ট্রান্সফার সুরক্ষিত করতে ৪–৬ সংখ্যার পিন সেট করুন।'
                          : 'Set a 4–6 numeric PIN to protect wallet payouts, transfers, and orders.'}
                      </p>
                    </div>
                  </div>
                </div>

                <form onSubmit={(e) => void handleSaveWalletPin(e)} className="space-y-3 max-w-lg">
                  {(securityOverview?.hasWalletPin || data.account.user.hasWalletPin) && (
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn'
                          ? 'বর্তমান ওয়ালেট পিন (বা অ্যাকাউন্ট পাসওয়ার্ড)'
                          : 'Current Wallet PIN (or Account Password)'}
                      </span>
                      <input
                        type="password"
                        value={walletPinAuth}
                        onChange={(e) => setWalletPinAuth(e.target.value)}
                        placeholder="••••"
                        className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'নতুন পিন (৪–৬ সংখ্যা)' : 'New PIN (4–6 digits)'}
                      </span>
                      <input
                        type="password"
                        inputMode="numeric"
                        minLength={4}
                        maxLength={6}
                        required
                        value={walletPinInput}
                        onChange={(e) => setWalletPinInput(e.target.value.replace(/\D/g, ''))}
                        placeholder="••••"
                        className="w-full px-3.5 py-2 text-sm font-mono-tabular tracking-widest rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'পিন নিশ্চিত করুন' : 'Confirm PIN'}
                      </span>
                      <input
                        type="password"
                        inputMode="numeric"
                        minLength={4}
                        maxLength={6}
                        required
                        value={walletPinConfirm}
                        onChange={(e) => setWalletPinConfirm(e.target.value.replace(/\D/g, ''))}
                        placeholder="••••"
                        className="w-full px-3.5 py-2 text-sm font-mono-tabular tracking-widest rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={savingWalletPin}
                      className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#12B8A6] text-white hover:bg-teal-600 disabled:opacity-50"
                    >
                      {savingWalletPin
                        ? locale === 'bn'
                          ? 'সেভ হচ্ছে...'
                          : 'Saving...'
                        : securityOverview?.hasWalletPin || data.account.user.hasWalletPin
                        ? locale === 'bn'
                          ? 'পিন আপডেট করুন'
                          : 'Update Wallet PIN'
                        : locale === 'bn'
                        ? 'ওয়ালেট পিন সেট করুন'
                        : 'Set Wallet PIN'}
                    </button>
                    {(securityOverview?.hasWalletPin || data.account.user.hasWalletPin) && (
                      <button
                        type="button"
                        disabled={removingWalletPin}
                        onClick={() => void handleRemoveWalletPin()}
                        className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#243B53] text-rose-600 hover:border-rose-400"
                      >
                        {locale === 'bn' ? 'পিন সরিয়ে ফেলুন' : 'Remove PIN'}
                      </button>
                    )}
                  </div>
                </form>
              </div>

              {/* Active Devices & Sessions Card */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#102A43] dark:text-white flex items-center gap-2">
                      <Smartphone className="w-4 h-4 text-[#2563EB]" />
                      <span>
                        {locale === 'bn' ? 'সক্রিয় ডিভাইস ও লগইন সেশন' : 'Active Devices & Sessions'}
                      </span>
                    </h3>
                    <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn'
                        ? 'আপনার অ্যাকাউন্ট কোথায় কোথায় লগইন আছে দেখুন এবং অচেনা সেশন লগআউট করুন'
                        : 'Monitor active devices and remotely revoke unrecognized sessions'}
                    </p>
                  </div>
                  {(securityOverview?.activeSessions?.length ?? 0) > 1 && (
                    <button
                      type="button"
                      disabled={revokingAllSessions}
                      onClick={() => void handleRevokeAllOtherSessions()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>
                        {locale === 'bn' ? 'অন্য সব ডিভাইস লগআউট' : 'Log Out Other Devices'}
                      </span>
                    </button>
                  )}
                </div>

                {(securityOverview?.activeSessions?.length ?? 0) === 0 ? (
                  <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn'
                      ? 'বর্তমান সেশন সক্রিয় রয়েছে।'
                      : 'Your current session is active.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                    {securityOverview!.activeSessions.map((sess) => (
                      <div key={sess.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#102A43] dark:text-white flex flex-wrap items-center gap-2">
                            <span>{sess.deviceLabel}</span>
                            {sess.isCurrent && (
                              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                · {locale === 'bn' ? 'বর্তমান ডিভাইস' : 'Current Device'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] font-mono-tabular">
                            IP: {sess.ipAddress || '—'} ·{' '}
                            {locale === 'bn' ? 'সক্রিয়:' : 'Active:'}{' '}
                            {formatRelativePostTime(sess.lastActiveAt, locale)}
                          </div>
                        </div>
                        {!sess.isCurrent && (
                          <button
                            type="button"
                            disabled={revokingSessionId === sess.id}
                            onClick={() => void handleRevokeSession(sess.id)}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] text-rose-600 hover:border-rose-400"
                          >
                            {revokingSessionId === sess.id
                              ? '...'
                              : locale === 'bn'
                              ? 'লগআউট'
                              : 'Revoke'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent Security Activity Audit Log */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-3">
                <h3 className="text-base font-bold text-[#102A43] dark:text-white flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-[#2563EB]" />
                  <span>{locale === 'bn' ? 'সাম্প্রতিক নিরাপত্তা কার্যক্রম' : 'Recent Security Activity'}</span>
                </h3>
                {(securityOverview?.recentSecurityEvents?.length ?? 0) === 0 ? (
                  <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                    {locale === 'bn' ? 'কোনো নিরাপত্তা ইভেন্ট নেই।' : 'No recent security events recorded.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                    {securityOverview!.recentSecurityEvents.map((ev) => (
                      <div key={ev.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-[#102A43] dark:text-white truncate">
                            {ev.action.replace(/_/g, ' ')}
                          </div>
                          <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] truncate font-mono-tabular">
                            {ev.resourceType}
                            {ev.details && typeof ev.details.ip === 'string' ? ` · IP: ${ev.details.ip}` : ''}
                            {ev.details && typeof ev.details.gatewayTrxId === 'string'
                              ? ` · TrxID: ${ev.details.gatewayTrxId}`
                              : ''}
                          </div>
                        </div>
                        <span className="text-[11px] text-[#526077] dark:text-[#9FB3C8] shrink-0">
                          {formatRelativePostTime(ev.createdAt, locale)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 5. PRIVACY & BLOCKING */}
          {activeTab === 'privacy' && (
            <div className="space-y-5">
              {settings && (
                <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-5">
                  <div>
                    <h2 className="text-lg font-bold text-[#102A43] dark:text-white">
                      {locale === 'bn' ? 'প্রাইভেসি ও অডিয়েন্স সেটিংস' : 'Privacy & Audience Controls'}
                    </h2>
                    <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn'
                        ? 'আপনার পোস্ট, প্রোফাইল এবং মেসেজিং অ্যাক্সেস নিয়ন্ত্রণ করুন।'
                        : 'Control who can see your posts, find your @username, and message you.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'ডিফল্ট পোস্ট অডিয়েন্স' : 'Default Post Audience'}
                      </span>
                      <select
                        value={settings.defaultPostVisibility}
                        onChange={(e) =>
                          void patchSettings({
                            defaultPostVisibility: e.target.value as UserSettings['defaultPostVisibility'],
                          })
                        }
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      >
                        <option value="PUBLIC">{locale === 'bn' ? 'সবার জন্য (Public)' : 'Public (Anyone)'}</option>
                        <option value="CONNECTIONS">
                          {locale === 'bn' ? 'শুধু কানেকশন / বন্ধু' : 'Connections / Friends'}
                        </option>
                        <option value="WORLD_ONLY">
                          {locale === 'bn' ? 'শুধু কমিউনিটি' : 'Community Members Only'}
                        </option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'প্রোফাইল প্রাইভেসি' : 'Profile Visibility'}
                      </span>
                      <select
                        value={myPersonal?.privacyLevel ?? 'PUBLIC'}
                        onChange={(e) =>
                          void patchSettings({
                            profilePrivacyLevel: e.target.value as 'PUBLIC' | 'CONNECTIONS' | 'PRIVATE',
                          })
                        }
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      >
                        <option value="PUBLIC">{locale === 'bn' ? 'পাবলিক (সবাই)' : 'Public'}</option>
                        <option value="CONNECTIONS">{locale === 'bn' ? 'শুধু কানেকশন' : 'Connections'}</option>
                        <option value="PRIVATE">{locale === 'bn' ? 'প্রাইভেট' : 'Private'}</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'কে আপনাকে মেসেজ করতে পারবে' : 'Who Can Message You'}
                      </span>
                      <select
                        value={settings.whoCanMessage}
                        onChange={(e) =>
                          void patchSettings({
                            whoCanMessage: e.target.value as UserSettings['whoCanMessage'],
                          })
                        }
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      >
                        <option value="EVERYONE">{locale === 'bn' ? 'যেকোনো ইউজার' : 'Everyone'}</option>
                        <option value="CONNECTIONS">
                          {locale === 'bn' ? 'শুধু কানেক্টেড বন্ধু' : 'Connections Only'}
                        </option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'কে ফ্রেন্ড/কানেক্ট রিকোয়েস্ট পাঠাতে পারবে' : 'Connection Requests'}
                      </span>
                      <select
                        value={settings.whoCanConnect}
                        onChange={(e) =>
                          void patchSettings({
                            whoCanConnect: e.target.value as UserSettings['whoCanConnect'],
                          })
                        }
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                      >
                        <option value="EVERYONE">{locale === 'bn' ? 'সবাই' : 'Everyone'}</option>
                        <option value="FRIENDS_OF_FRIENDS">
                          {locale === 'bn' ? 'বন্ধুর বন্ধু (Mutual)' : 'Friends of Friends'}
                        </option>
                      </select>
                    </label>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-[#243B53] divide-y divide-slate-100 dark:divide-[#243B53]">
                    <ToggleRow
                      title={
                        locale === 'bn'
                          ? '@ইউজারনেম সার্চে আপনার প্রোফাইল দেখাবে'
                          : 'Allow Search Engines & @Username Lookup'
                      }
                      description={
                        locale === 'bn'
                          ? 'অন্যরা আপনার @username লিখে আপনাকে খুঁজে পাবে'
                          : 'Let people discover your profile when searching by @username'
                      }
                      checked={settings.searchableByUsername}
                      disabled={savingSetting}
                      onChange={(val) => void patchSettings({ searchableByUsername: val })}
                    />
                    <ToggleRow
                      title={locale === 'bn' ? 'অ্যাক্টিভ/অনলাইন স্ট্যাটাস দেখান' : 'Show Active / Online Status'}
                      description={
                        locale === 'bn'
                          ? 'মেসেঞ্জারে আপনার অনলাইন থাকা অন্যরা দেখতে পাবে'
                          : 'Show when you are active in Messenger'
                      }
                      checked={settings.showOnlineStatus}
                      disabled={savingSetting}
                      onChange={(val) => void patchSettings({ showOnlineStatus: val })}
                    />
                  </div>
                </div>
              )}

              {/* Blocked & Muted Users */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-3">
                <div className="flex items-center gap-2">
                  <Ban className="w-4 h-4 text-rose-500" />
                  <h3 className="text-base font-bold text-[#102A43] dark:text-white">
                    {locale === 'bn' ? 'ব্লক ও মিউট করা ইউজার' : 'Blocking & Muted Users'}
                  </h3>
                </div>
                {safetyList.length === 0 ? (
                  <p className="text-xs text-[#526077] dark:text-[#9FB3C8] py-3">
                    {locale === 'bn'
                      ? 'আপনি এখনো কাউকে ব্লক বা মিউট করেননি।'
                      : 'You have not blocked or muted anyone.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                    {safetyList.map((row) => (
                      <div key={row.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#102A43] dark:text-white truncate">
                            {row.displayName}{' '}
                            {row.handle && (
                              <span className="font-normal text-[#526077] dark:text-[#9FB3C8]">
                                @{row.handle}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                            {row.relationType}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRemoveSafetyControl(row)}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] whitespace-nowrap"
                        >
                          {row.relationType === 'BLOCKED'
                            ? locale === 'bn'
                              ? 'আনব্লক'
                              : 'Unblock'
                            : locale === 'bn'
                            ? 'আনমিউট'
                            : 'Unmute'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 6. NOTIFICATIONS */}
          {activeTab === 'notifications' && settings && (
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-3">
              <div>
                <h2 className="text-lg font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'নোটিফিকেশন সেটিংস' : 'Notification Preferences'}
                </h2>
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'কোন ধরনের অ্যালার্ট পাবেন তা নিজের মতো ঠিক করুন।'
                    : 'Choose which real-time alerts you receive across SOMAJ.'}
                </p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                <ToggleRow
                  title={locale === 'bn' ? 'রিয়্যাক্ট ও গিফট অ্যালার্ট' : 'Reactions & Post Gifts'}
                  description={
                    locale === 'bn'
                      ? 'পোস্টে কেউ লাইক, ইমোজি রিয়্যাক্ট বা গিফট পাঠালে জানান'
                      : 'Notify when someone reacts or sends a gift on your post'
                  }
                  checked={settings.notifyReactionsAndGifts}
                  disabled={savingSetting}
                  onChange={(val) => void patchSettings({ notifyReactionsAndGifts: val })}
                />
                <ToggleRow
                  title={locale === 'bn' ? 'মন্তব্য ও রিপ্লাই' : 'Comments & Replies'}
                  description={
                    locale === 'bn'
                      ? 'আপনার পোস্ট বা কমেন্টে রিপ্লাই এলে জানান'
                      : 'Notify on new comments and nested replies'
                  }
                  checked={settings.notifyCommentsAndReplies}
                  disabled={savingSetting}
                  onChange={(val) => void patchSettings({ notifyCommentsAndReplies: val })}
                />
                <ToggleRow
                  title={locale === 'bn' ? 'পোস্ট শেয়ার' : 'Shares'}
                  description={
                    locale === 'bn'
                      ? 'কেউ আপনার পোস্ট শেয়ার করলে জানান'
                      : 'Notify when someone shares your posts'
                  }
                  checked={settings.notifyShares}
                  disabled={savingSetting}
                  onChange={(val) => void patchSettings({ notifyShares: val })}
                />
                <ToggleRow
                  title={locale === 'bn' ? 'মেসেঞ্জার বার্তা' : 'Messenger Alerts'}
                  description={
                    locale === 'bn'
                      ? 'নতুন মেসেজ ও মেসেজ রিকোয়েস্ট অ্যালার্ট'
                      : 'Direct message and group chat alerts'
                  }
                  checked={settings.notifyMessages}
                  disabled={savingSetting}
                  onChange={(val) => void patchSettings({ notifyMessages: val })}
                />
                <ToggleRow
                  title={locale === 'bn' ? 'ওয়ালেট ও এড আপডেট' : 'Wallet, Transfers & Ads'}
                  description={
                    locale === 'bn'
                      ? 'টাকা যোগ, ট্রান্সফার, উইথড্র ও এড ক্যাম্পেইন অ্যালার্ট'
                      : 'Deposits, fund transfers, withdrawals, and ad updates'
                  }
                  checked={settings.notifyWalletAndAds}
                  disabled={savingSetting}
                  onChange={(val) => void patchSettings({ notifyWalletAndAds: val })}
                />
              </div>
            </div>
          )}

          {/* 7. FEED & DISPLAY */}
          {activeTab === 'appearance' && (
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="text-lg font-bold text-[#102A43] dark:text-white">
                  {locale === 'bn' ? 'ডিসপ্লে, থিম ও ফিড' : 'Display, Theme & Feed'}
                </h2>
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'ডার্ক মোড ও ফিড পড়ার অভিজ্ঞতা কাস্টমাইজ করুন।'
                    : 'Customize Dark Mode and how posts appear in your feed.'}
                </p>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-[#243B53]">
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    {darkMode ? (
                      <Moon className="w-4 h-4 text-[#2563EB]" />
                    ) : (
                      <Sun className="w-4 h-4 text-amber-500" />
                    )}
                    <div>
                      <div className="text-sm font-semibold text-[#102A43] dark:text-white">
                        {locale === 'bn' ? 'ডার্ক মোড' : 'Dark Mode'}
                      </div>
                      <div className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                        {locale === 'bn'
                          ? 'রাতের বেলা চোখের আরামের জন্য ডার্ক থিম চালু করুন'
                          : 'Switch between Light and Dark appearance'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleDarkMode}
                    className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                  >
                    {darkMode
                      ? locale === 'bn'
                        ? 'লাইট মোড করুন'
                        : 'Switch to Light'
                      : locale === 'bn'
                      ? 'ডার্ক মোড করুন'
                      : 'Switch to Dark'}
                  </button>
                </div>

                {settings && (
                  <ToggleRow
                    title={locale === 'bn' ? 'বড় পোস্ট স্বয়ংক্রিয়ভাবে পুরো দেখান' : 'Auto-expand long posts'}
                    description={
                      locale === 'bn'
                        ? 'ফিডে See more ছাড়া দীর্ঘ লেখা সরাসরি পড়ুন'
                        : 'Expand long posts automatically without clicking See more'
                    }
                    checked={settings.autoExpandPosts}
                    disabled={savingSetting}
                    onChange={(val) => void patchSettings({ autoExpandPosts: val })}
                  />
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <LiveCheckoutModal
        open={Boolean(activeCheckout)}
        intent={activeCheckout?.intent ?? null}
        providerInfo={activeCheckout?.providerInfo ?? null}
        locale={locale}
        activeActor={activeActor}
        onClose={() => setActiveCheckout(null)}
        onVerified={async (payload) => {
          if (payload.wallet) setWallet(payload.wallet);
          if (payload.transaction) {
            setTransactions((prev) => [payload.transaction!, ...prev]);
          }
          await Promise.all([loadAllSettingsData(), onRefresh()]);
        }}
        onToast={onToast}
      />
    </div>
  );
}
