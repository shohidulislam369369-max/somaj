import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User as FirebaseUser } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Bell,
  ChevronDown,
  Clapperboard,
  Clock,
  Compass,
  Flag,
  FolderKanban,
  Globe2,
  GraduationCap,
  HeartHandshake,
  Home,
  LogIn,
  LogOut,
  Megaphone,
  Menu,
  MessageCircle,
  Moon,
  Newspaper,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  Store,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import { auth } from './lib/firebase.ts';
import { apiRequest, getActiveAuthToken, getStoredAuthToken, setStoredAuthToken } from './lib/api.ts';
import { isReservedSystemPath } from './lib/username.ts';
import { formatRelativePostTime } from './lib/time.ts';
import {
  ActiveActor,
  ActorType,
  BootstrapPayload,
  GlobalSearchResult,
  Locale,
  MessengerInboxPayload,
  MessengerRealtimeEvent,
  NotificationItem,
  PostItem,
  ReactionType,
} from './types/somaj.ts';
import { ProfileView } from './components/ProfileView.tsx';
import { MessengerView } from './components/MessengerView.tsx';
import { CommunitiesView } from './components/CommunitiesView.tsx';
import { PagesView } from './components/PagesView.tsx';
import { PublicHomepage } from './components/PublicHomepage.tsx';
import { DiscoveryRail } from './components/DiscoveryRail.tsx';
import { FeedSection } from './components/FeedSection.tsx';
import { ProblemsSection } from './components/ProblemsSection.tsx';
import { SearchResultsView } from './components/SearchResultsView.tsx';
import { ExpandablePostText } from './components/ExpandablePostText.tsx';
import { PostCommentsSection } from './components/PostCommentsSection.tsx';
import { PostActionBar } from './components/PostReactions.tsx';
import { SharedPostEmbed } from './components/SharedPostEmbed.tsx';
import { SharePostModal } from './components/SharePostModal.tsx';
import { ReportPostModal } from './components/ReportPostModal.tsx';
import { GiftPostModal, PostGiftsListModal } from './components/GiftPostModal.tsx';
import { SettingsTab, SettingsView } from './components/SettingsView.tsx';
import { MarketplaceView } from './components/MarketplaceView.tsx';
import { ReelsView } from './components/ReelsView.tsx';
import { VerifiedBadge } from './components/VerifiedBadge.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import {
  AIAssistantView,
  GovernanceAdminView,
  OpportunitiesView,
  ProjectsAndLedgerView,
} from './components/EcosystemViews.tsx';

type NavView =
  | 'feed'
  | 'reels'
  | 'problems'
  | 'pages'
  | 'communities'
  | 'worlds'
  | 'search'
  | 'projects'
  | 'skills'
  | 'marketplace'
  | 'impact'
  | 'ledger'
  | 'messenger'
  | 'ai'
  | 'notifications'
  | 'profiles'
  | 'settings'
  | 'admin';

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeView, setActiveView] = useState<NavView>('feed');
  const [activeActor, setActiveActor] = useState<ActiveActor | null>(null);
  const [viewingProfile, setViewingProfile] = useState<{
    actorType: ActorType;
    actorId: number;
  } | null>(null);
  const [locale, setLocale] = useState<Locale>('en');
  const [darkMode, setDarkMode] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const openProfile = useCallback((actorType: ActorType, actorId: number) => {
    setViewingProfile({ actorType, actorId });
    setActiveView('profiles');
    setMobileNavOpen(false);
    setAccountMenuOpen(false);
  }, []);

  const openSettings = useCallback((tab: SettingsTab = 'general') => {
    setSettingsTab(tab);
    setActiveView('settings');
    setMobileNavOpen(false);
    setAccountMenuOpen(false);
  }, []);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup'>('login');
  const [focusFeedComposerSignal, setFocusFeedComposerSignal] = useState(0);
  const [openProblemComposerSignal, setOpenProblemComposerSignal] = useState(0);
  const [initialCommunitySlug, setInitialCommunitySlug] = useState<string | null>(null);
  const [initialPageSlug, setInitialPageSlug] = useState<string | null>(null);
  const [initialMarketplaceListingId, setInitialMarketplaceListingId] = useState<number | null>(null);
  const [initialReelId, setInitialReelId] = useState<number | null>(null);
  const [openReelCreateSignal, setOpenReelCreateSignal] = useState(0);
  const [reelsCloseOverlaySignal, setReelsCloseOverlaySignal] = useState(0);
  const originViewRef = useRef<NavView>('feed');
  const originScrollYRef = useRef<number>(0);
  const reelsHasOpenOverlayRef = useRef<boolean>(false);
  const activeViewRef = useRef<NavView>('feed');
  activeViewRef.current = activeView;

  const enterReels = useCallback(
    (options?: { reelId?: number; openCreate?: boolean; skipPushState?: boolean }) => {
      if (activeViewRef.current !== 'reels') {
        originViewRef.current = activeViewRef.current;
        originScrollYRef.current = window.scrollY;
      }
      if (options?.reelId) setInitialReelId(options.reelId);
      if (options?.openCreate) setOpenReelCreateSignal((n) => n + 1);
      setMobileNavOpen(false);
      setAccountMenuOpen(false);
      setActiveView('reels');
      if (!options?.skipPushState) {
        const nextUrl = options?.reelId ? `/?reel=${options.reelId}` : '/reels';
        window.history.pushState({ somajReels: true }, '', nextUrl);
      }
    },
    [],
  );

  const exitReels = useCallback((options?: { fromPopState?: boolean }) => {
    const targetView = originViewRef.current === 'reels' ? 'feed' : originViewRef.current;
    const savedY = originScrollYRef.current;
    setInitialReelId(null);
    setActiveView(targetView);
    if (!options?.fromPopState) {
      if (window.history.state?.somajReels) {
        window.history.replaceState({}, '', '/');
      } else if (
        window.location.pathname.startsWith('/reels') ||
        new URLSearchParams(window.location.search).has('reel')
      ) {
        window.history.replaceState({}, '', '/');
      }
    }
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: savedY, behavior: 'auto' });
      });
    });
  }, []);

  useEffect(() => {
    if (activeView === 'reels') {
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prevOverflow;
      };
    }
    return undefined;
  }, [activeView]);

  useEffect(() => {
    const onPopState = () => {
      if (activeViewRef.current !== 'reels') return;
      if (reelsHasOpenOverlayRef.current) {
        setReelsCloseOverlaySignal((n) => n + 1);
        window.history.pushState({ somajReels: true }, '', window.location.pathname + window.location.search);
      } else {
        exitReels({ fromPopState: true });
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [exitReels]);

  const [focusedSharedPost, setFocusedSharedPost] = useState<PostItem | null>(null);
  const [focusedShareTarget, setFocusedShareTarget] = useState<PostItem | null>(null);
  const [focusedReportTarget, setFocusedReportTarget] = useState<PostItem | null>(null);
  const [focusedGiftTarget, setFocusedGiftTarget] = useState<PostItem | null>(null);
  const [focusedGiftsListPostId, setFocusedGiftsListPostId] = useState<number | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const [headerSearch, setHeaderSearch] = useState('');
  const [submittedSearchQuery, setSubmittedSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [liveSearchData, setLiveSearchData] = useState<GlobalSearchResult | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('somaj_recent_searches');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
    } catch {
      return [];
    }
  });
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchRef = useRef<HTMLDivElement | null>(null);
  const mobileNavRef = useRef<HTMLElement | null>(null);
  const mobileMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  // Quick Language Bridge Box (Right Rail)
  const [bridgeInput, setBridgeInput] = useState('');
  const [bridgeOutput, setBridgeOutput] = useState('');
  const [bridgeLoading, setBridgeLoading] = useState(false);

  // WebSocket Live State & Messenger Integration
  const [messengerRealtimeEvent, setMessengerRealtimeEvent] =
    useState<MessengerRealtimeEvent | null>(null);
  const [messengerInitialConvId, setMessengerInitialConvId] = useState<number | null>(null);
  const [messengerUnreadCount, setMessengerUnreadCount] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);

  // Inline Toast Banner
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    setToast({ text, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  // Theme class sync
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const payload = await apiRequest<BootstrapPayload>('/bootstrap', {
        actor: activeActor,
        locale,
      });
      if (!auth.currentUser && getStoredAuthToken() && !payload.account) {
        setStoredAuthToken(null);
      }
      setData(payload);

      if (payload.account?.personalProfile) {
        setActiveActor({
          actorType: 'PERSONAL',
          actorId: payload.account.personalProfile.id,
          displayName: payload.account.personalProfile.displayName,
          subtitle: `@${payload.account.personalProfile.handle}`,
        });
      } else {
        setActiveActor(null);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to reach SOMAJ backend', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeActor, locale, showToast]);

  const isSignedIn = Boolean(firebaseUser || data?.account);
  const lastPingedUserIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (authReady) {
      void loadBootstrap();
    }
  }, [authReady, firebaseUser]);

  useEffect(() => {
    const uid = data?.account?.user?.id ?? null;
    if (!uid) {
      lastPingedUserIdRef.current = null;
      return;
    }
    if (lastPingedUserIdRef.current === uid) return;
    lastPingedUserIdRef.current = uid;
    void apiRequest('/security/session/ping', {
      method: 'POST',
      actor: activeActor,
      locale,
    }).catch(() => {});
  }, [data?.account?.user?.id, activeActor, locale]);

  // Resolve @username profile URLs (/@username, /username, legacy /u/username), /community/<slug>, /page/<slug> & ?post=<id>
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedPostIdParam = Number(params.get('post'));
    if (Number.isFinite(sharedPostIdParam) && sharedPostIdParam > 0) {
      void apiRequest<PostItem>(`/posts/${sharedPostIdParam}`, { actor: activeActor, locale })
        .then((post) => {
          setFocusedSharedPost(post);
        })
        .catch(() => {
          showToast(
            locale === 'bn'
              ? 'শেয়ার করা পোস্টটি পাওয়া যায়নি বা প্রাইভেট।'
              : 'Shared post is unavailable or private.',
            'error',
          );
        });
    }

    const sharedReelIdParam = Number(params.get('reel'));
    const path = window.location.pathname;
    const reelPathMatch = path.match(/^\/reels?(?:\/(\d+))?\/?$/i);
    if (Number.isFinite(sharedReelIdParam) && sharedReelIdParam > 0) {
      enterReels({ reelId: sharedReelIdParam, skipPushState: true });
      return;
    }
    if (reelPathMatch) {
      const pathReelId = reelPathMatch[1] ? Number(reelPathMatch[1]) : undefined;
      enterReels({ reelId: pathReelId, skipPushState: true });
      return;
    }
    const communityOrPageMatch = path.match(/^\/(community|page)\/([^/]+)\/?$/i);
    if (communityOrPageMatch) {
      const type = communityOrPageMatch[1].toLowerCase();
      const slug = decodeURIComponent(communityOrPageMatch[2]).toLowerCase();
      void apiRequest<{
        type: string;
        slug: string;
      }>(`/permalinks/resolve?type=${type}&slug=${encodeURIComponent(slug)}`, { locale })
        .then((resolved) => {
          if (resolved.type === 'community') {
            setInitialCommunitySlug(resolved.slug);
            setActiveView('communities');
          } else if (resolved.type === 'page') {
            setInitialPageSlug(resolved.slug);
            setActiveView('pages');
          }
        })
        .catch(() => {
          showToast('Requested link was not found.', 'error');
        });
      return;
    }

    const atMatch = path.match(/^\/@([^/]+)\/?$/);
    const legacyProfileMatch = path.match(/^\/u\/([^/]+)\/?$/i);
    const bareUsernameMatch = path.match(/^\/([a-zA-Z0-9._-]+)\/?$/);
    const rawUsername = atMatch?.[1] ?? legacyProfileMatch?.[1] ?? bareUsernameMatch?.[1];
    if (!rawUsername) return;

    const cleanUsername = decodeURIComponent(rawUsername).replace(/^@+/, '').toLowerCase();
    if (!atMatch && !legacyProfileMatch && isReservedSystemPath(cleanUsername)) {
      return;
    }

    void apiRequest<{
      actorType: ActorType;
      actorId: number;
      username: string;
    }>(`/users/by-username/${encodeURIComponent(cleanUsername)}`, { locale })
      .then((resolved) => {
        setViewingProfile({ actorType: resolved.actorType, actorId: resolved.actorId });
        setActiveView('profiles');
      })
      .catch(() => {
        showToast(
          locale === 'bn'
            ? `@${cleanUsername} প্রোফাইলটি পাওয়া যায়নি।`
            : `Profile @${cleanUsername} was not found.`,
          'error',
        );
      });
  }, []);

  useEffect(() => {
    if (!isSignedIn) {
      setMessengerUnreadCount(0);
      return;
    }
    void apiRequest<MessengerInboxPayload>('/messenger/inbox?tab=all', {
      actor: activeActor,
      locale,
    })
      .then((res) => setMessengerUnreadCount(res.unreadTotal + res.pendingRequestsCount))
      .catch(() => {});
  }, [isSignedIn]);

  const sendWsFrame = useCallback((frame: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(frame));
    }
  }, []);

  const handleMessageUser = useCallback(
    async (targetUserId: number) => {
      if (!isSignedIn) return;
      try {
        const res = await apiRequest<{ conversationId: number; routing: string }>(
          '/messenger/conversations/direct',
          {
            method: 'POST',
            body: { targetUserId },
            actor: activeActor,
            locale,
          },
        );
        setMessengerInitialConvId(res.conversationId);
        setActiveView('messenger');
        setMobileNavOpen(false);
        if (res.routing === 'MESSAGE_REQUEST') {
          showToast('Started conversation as a Message Request.');
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Unable to start conversation', 'error');
      }
    },
    [isSignedIn, activeActor, locale, showToast],
  );

  // WebSocket live connection
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout>;

    const bindToken = async (ws: WebSocket) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      try {
        const token = await getActiveAuthToken();
        if (token) {
          ws.send(JSON.stringify({ type: 'auth:bind', token }));
        }
      } catch {
        // ignore token fetch error
      }
    };

    const connect = () => {
      if (!active) return;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        void bindToken(ws);
      };

      ws.onmessage = (event) => {
        try {
          const frame = JSON.parse(event.data) as {
            type: string;
            conversationId?: number;
            data: unknown;
          };
          if (
            frame.type === 'message:created' ||
            frame.type === 'message:updated' ||
            frame.type === 'message:reaction' ||
            frame.type === 'message:receipt' ||
            frame.type === 'typing:update' ||
            frame.type === 'presence:update' ||
            frame.type === 'conversation:updated'
          ) {
            setMessengerRealtimeEvent({
              type: frame.type,
              conversationId: frame.conversationId,
              data: frame.data,
            });
            if (frame.type === 'message:created') {
              const msg = frame.data as { senderUserId?: number };
              if (
                msg.senderUserId !== data?.account?.user.id &&
                activeView !== 'messenger'
              ) {
                setMessengerUnreadCount((c) => c + 1);
              }
            }
          } else if (frame.type === 'notification:created') {
            const notif = frame.data as NotificationItem;
            setData((prev) =>
              prev && prev.account
                ? {
                    ...prev,
                    account: {
                      ...prev.account,
                      notifications: [notif, ...prev.account.notifications],
                    },
                  }
                : prev,
            );
            showToast(notif.title);
            if (
              typeof document !== 'undefined' &&
              document.hidden &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              new Notification(notif.title, { body: notif.body });
            }
          } else if (frame.type === 'post:created') {
            const post = frame.data as PostItem;
            setData((prev) => {
              if (!prev) return prev;
              if (post.postType === 'problem') {
                return {
                  ...prev,
                  problemPosts: prev.problemPosts.some((p) => p.id === post.id)
                    ? prev.problemPosts
                    : [post, ...prev.problemPosts],
                };
              }
              if (post.postType === 'idea') {
                return {
                  ...prev,
                  ideaPosts: prev.ideaPosts.some((p) => p.id === post.id)
                    ? prev.ideaPosts
                    : [post, ...prev.ideaPosts],
                };
              }
              return {
                ...prev,
                feedPosts: prev.feedPosts.some((p) => p.id === post.id)
                  ? prev.feedPosts
                  : [post, ...prev.feedPosts],
              };
            });
          } else if (frame.type === 'post:updated') {
            const updatedPost = frame.data as PostItem;
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    feedPosts: prev.feedPosts.map((p) =>
                      p.id === updatedPost.id ? updatedPost : p,
                    ),
                    problemPosts: prev.problemPosts.map((p) =>
                      p.id === updatedPost.id ? updatedPost : p,
                    ),
                    ideaPosts: prev.ideaPosts.map((p) =>
                      p.id === updatedPost.id ? updatedPost : p,
                    ),
                  }
                : prev,
            );
            setFocusedSharedPost((prev) =>
              prev && prev.id === updatedPost.id ? updatedPost : prev,
            );
          } else if (frame.type === 'post:deleted') {
            const deleted = frame.data as { id: number };
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    feedPosts: prev.feedPosts.filter((p) => p.id !== deleted.id),
                    problemPosts: prev.problemPosts.filter((p) => p.id !== deleted.id),
                    ideaPosts: prev.ideaPosts.filter((p) => p.id !== deleted.id),
                  }
                : prev,
            );
          }
        } catch {
          // ignore malformed ws frames
        }
      };

      ws.onclose = () => {
        if (active) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      };
    };

    connect();
    return () => {
      active = false;
      clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [firebaseUser, isSignedIn, data?.account?.user.id, showToast]);

  const openAuthModal = useCallback((mode: 'login' | 'signup' = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  const handleSignIn = useCallback(() => {
    openAuthModal('login');
  }, [openAuthModal]);

  const handleSignOut = async () => {
    if (auth.currentUser) {
      await signOut(auth);
    }
    setStoredAuthToken(null);
    setActiveActor(null);
    await loadBootstrap();
    showToast(locale === 'bn' ? 'সফলভাবে সাইন আউট হয়েছে।' : 'Signed out cleanly.');
  };

  const handleQuickBridge = async (targetLocale: 'en' | 'bn') => {
    if (!bridgeInput.trim()) return;
    setBridgeLoading(true);
    try {
      const res = await apiRequest<{ translatedText: string }>('/translate', {
        method: 'POST',
        body: { text: bridgeInput, targetLocale },
        locale,
      });
      setBridgeOutput(res.translatedText);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Translation failed', 'error');
    } finally {
      setBridgeLoading(false);
    }
  };

  const unreadNotifs = useMemo(
    () => (data?.account?.notifications ?? []).filter((n) => !n.isRead).length,
    [data?.account?.notifications],
  );

  const navGroups = [
    {
      heading: locale === 'bn' ? 'মূল গন্তব্য' : 'Destinations',
      items: [
        { id: 'feed', label: locale === 'bn' ? 'ফিড (সাধারণ পোস্ট)' : 'Feed', icon: Newspaper },
        { id: 'reels', label: locale === 'bn' ? 'রিলস (Reels)' : 'Reels', icon: Clapperboard },
        { id: 'problems', label: locale === 'bn' ? 'সমস্যা (Problems)' : 'Problems', icon: AlertTriangle },
        { id: 'pages', label: locale === 'bn' ? 'পেজসমূহ (Pages)' : 'Pages', icon: Flag },
        { id: 'communities', label: locale === 'bn' ? 'কমিউনিটিজ (Communities)' : 'Communities', icon: Compass },
        { id: 'projects', label: locale === 'bn' ? 'প্রজেক্টস' : 'Projects', icon: FolderKanban },
      ],
    },
    {
      heading: locale === 'bn' ? 'সুযোগ ও প্রভাব' : 'Opportunity & Impact',
      items: [
        { id: 'skills', label: locale === 'bn' ? 'দক্ষতা ও শিক্ষা' : 'Skills & Learning', icon: GraduationCap },
        { id: 'marketplace', label: locale === 'bn' ? 'মার্কেটপ্লেস' : 'Marketplace', icon: Store },
        { id: 'impact', label: locale === 'bn' ? 'ভলান্টিয়ারিং' : 'Impact & Volunteer', icon: HeartHandshake },
        { id: 'ledger', label: locale === 'bn' ? 'অবদান লেজার' : 'Contribution Ledger', icon: Award },
      ],
    },
    {
      heading: locale === 'bn' ? 'যোগাযোগ ও এআই' : 'Connect & AI',
      items: [
        {
          id: 'messenger',
          label:
            messengerUnreadCount > 0
              ? `${locale === 'bn' ? 'মেসেঞ্জার' : 'Messenger'} (${messengerUnreadCount})`
              : locale === 'bn'
              ? 'মেসেঞ্জার'
              : 'Messenger',
          icon: MessageCircle,
        },
        { id: 'ai', label: locale === 'bn' ? 'সোশ্যাল এআই' : 'Social AI', icon: Sparkles },
        {
          id: 'notifications',
          label:
            unreadNotifs > 0
              ? `${locale === 'bn' ? 'নোটিফিকেশন' : 'Notifications'} (${unreadNotifs})`
              : locale === 'bn'
              ? 'নোটিফিকেশন'
              : 'Notifications',
          icon: Bell,
        },
      ],
    },
    {
      heading: locale === 'bn' ? 'প্রোফাইল ও সেটিংস' : 'Account & Settings',
      items: [
        {
          id: 'settings',
          label: locale === 'bn' ? 'সেটিংস ও প্রাইভেসি' : 'Settings & Privacy',
          icon: Settings,
        },
      ],
    },
  ];

  const primaryTopTabs: Array<{
    id: NavView;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'feed', label: locale === 'bn' ? 'ফিড' : 'Feed', icon: Newspaper },
    { id: 'reels', label: locale === 'bn' ? 'রিলস' : 'Reels', icon: Clapperboard },
    { id: 'problems', label: locale === 'bn' ? 'সমস্যা' : 'Problems', icon: AlertTriangle },
    { id: 'marketplace', label: locale === 'bn' ? 'মার্কেটপ্লেস' : 'Marketplace', icon: Store },
    { id: 'pages', label: locale === 'bn' ? 'পেজ' : 'Pages', icon: Flag },
    { id: 'communities', label: locale === 'bn' ? 'কমিউনিটি' : 'Communities', icon: Compass },
  ];

  const saveRecentSearch = useCallback((term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
      try {
        localStorage.setItem('somaj_recent_searches', JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  }, []);

  const removeRecentSearch = useCallback((term: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((x) => x !== term);
      try {
        localStorage.setItem('somaj_recent_searches', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const clearAllRecentSearches = useCallback(() => {
    setRecentSearches([]);
    try {
      localStorage.removeItem('somaj_recent_searches');
    } catch {
      // ignore
    }
  }, []);

  const submitFacebookSearch = useCallback(
    (rawQuery: string) => {
      const clean = rawQuery.trim();
      if (!clean) return;
      saveRecentSearch(clean);
      setHeaderSearch(clean);
      setSubmittedSearchQuery(clean);
      setSearchFocused(false);
      setMobileSearchOpen(false);
      setMobileNavOpen(false);
      setActiveView('search');
    },
    [saveRecentSearch],
  );

  useEffect(() => {
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (searchContainerRef.current && target && !searchContainerRef.current.contains(target)) {
        setSearchFocused(false);
      }
      if (accountMenuRef.current && target && !accountMenuRef.current.contains(target)) {
        setAccountMenuOpen(false);
      }
      if (mobileSearchRef.current && target && !mobileSearchRef.current.contains(target)) {
        setMobileSearchOpen(false);
      }
      if (
        mobileNavOpen &&
        mobileNavRef.current &&
        target &&
        !mobileNavRef.current.contains(target) &&
        !mobileMenuBtnRef.current?.contains(target)
      ) {
        setMobileNavOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchFocused(false);
        setAccountMenuOpen(false);
        setMobileSearchOpen(false);
        setMobileNavOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileNavOpen]);

  useEffect(() => {
    const q = headerSearch.trim();
    if (!q) {
      setLiveSearchData(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<GlobalSearchResult>(
          `/search?q=${encodeURIComponent(q)}&limit=5`,
          { actor: activeActor, locale },
        );
        setLiveSearchData(res);
      } catch {
        // fallback to client bootstrap searchResults below
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [headerSearch, activeActor, locale]);

  useEffect(() => {
    if (mobileSearchOpen) {
      setTimeout(() => mobileSearchInputRef.current?.focus(), 40);
    }
  }, [mobileSearchOpen]);

  const searchResults = useMemo(() => {
    const q = headerSearch.trim().toLowerCase();
    if (!q || !data) return null;
    if (liveSearchData && liveSearchData.query.toLowerCase() === q) {
      return {
        people: liveSearchData.people.slice(0, 4),
        products: (liveSearchData.products ?? []).slice(0, 3),
        communities: liveSearchData.communities.slice(0, 3),
        pages: liveSearchData.pages.slice(0, 3),
        posts: liveSearchData.posts.slice(0, 3),
      };
    }
    const people = (data.publicPeople ?? [])
      .filter(
        (p) =>
          p.displayName.toLowerCase().includes(q) ||
          p.handle.toLowerCase().includes(q) ||
          p.location.toLowerCase().includes(q) ||
          p.workplace.toLowerCase().includes(q),
      )
      .slice(0, 4);
    const products = (data.marketplaceListings ?? [])
      .filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          m.sellerName.toLowerCase().includes(q),
      )
      .slice(0, 3);
    const communities = data.worlds
      .filter(
        (w) =>
          w.name.toLowerCase().includes(q) ||
          w.nameBn.toLowerCase().includes(q) ||
          w.slug.toLowerCase().includes(q),
      )
      .slice(0, 3);
    const pageMatches = (data.popularPages ?? [])
      .filter(
        (pg) =>
          pg.name.toLowerCase().includes(q) || pg.slug.toLowerCase().includes(q),
      )
      .slice(0, 3);
    const postMatches = data.feedPosts
      .filter(
        (p) =>
          p.postType === 'normal' &&
          (p.body.toLowerCase().includes(q) || p.actorDisplayName.toLowerCase().includes(q)),
      )
      .slice(0, 3);
    return { people, products, communities, pages: pageMatches, posts: postMatches };
  }, [headerSearch, data, liveSearchData]);

  const myPersonal = data?.account?.personalProfile ?? null;

  const renderSearchPopoverBody = () => {
    const q = headerSearch.trim();
    if (!q) {
      return (
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold text-[#102A43] dark:text-white">
              {locale === 'bn' ? 'সাম্প্রতিক সার্চ' : 'Recent searches'}
            </span>
            {recentSearches.length > 0 && (
              <button
                type="button"
                onClick={clearAllRecentSearches}
                className="text-[11px] font-semibold text-[#2563EB] hover:underline"
              >
                {locale === 'bn' ? 'সব মুছুন' : 'Clear all'}
              </button>
            )}
          </div>
          {recentSearches.length === 0 ? (
            <div className="py-4 text-center text-xs text-[#526077] dark:text-[#9FB3C8]">
              {locale === 'bn'
                ? 'মানুষ, পোস্ট, পেজ বা কমিউনিটি খুঁজতে টাইপ করুন'
                : 'Search for people, posts, pages, or communities'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {recentSearches.map((term) => (
                <div
                  key={term}
                  className="flex items-center justify-between gap-2 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452] px-2 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => submitFacebookSearch(term)}
                    className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                  >
                    <span className="w-7 h-7 rounded-full bg-[#F0F2F5] dark:bg-[#0B192C] flex items-center justify-center shrink-0 text-[#526077]">
                      <Clock className="w-3.5 h-3.5" />
                    </span>
                    <span className="text-xs sm:text-sm font-medium text-[#102A43] dark:text-white truncate">
                      {term}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeRecentSearch(term)}
                    aria-label={`Remove ${term}`}
                    className="p-1 rounded-full text-[#526077] hover:bg-slate-200 dark:hover:bg-[#243B53]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    const hasAny =
      searchResults &&
      (searchResults.people.length > 0 ||
        searchResults.products.length > 0 ||
        searchResults.communities.length > 0 ||
        searchResults.pages.length > 0 ||
        searchResults.posts.length > 0);

    return (
      <div className="space-y-3">
        {searchResults && hasAny && (
          <>
            {searchResults.people.length > 0 && (
              <div className="space-y-1">
                <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'মানুষ' : 'People'}
                </div>
                {searchResults.people.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      saveRecentSearch(p.displayName);
                      setHeaderSearch('');
                      setSearchFocused(false);
                      setMobileSearchOpen(false);
                      openProfile('PERSONAL', p.id);
                    }}
                    className="w-full flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452] text-left"
                  >
                    <span className="w-8 h-8 rounded-full overflow-hidden bg-[#102A43] text-white flex items-center justify-center text-xs font-bold shrink-0">
                      {p.avatarUrl ? (
                        <img
                          src={p.avatarUrl}
                          alt={p.displayName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        p.displayName.charAt(0).toUpperCase()
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-[#102A43] dark:text-white truncate">
                        <span className="truncate">{p.displayName}</span>
                        {p.verified && <VerifiedBadge size="xs" locale={locale} />}
                      </div>
                      {(p.workplace || p.location) && (
                        <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] truncate">
                          {p.workplace || p.location}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {searchResults.products.length > 0 && (
              <div className="space-y-1">
                <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'মার্কেটপ্লেস পণ্য' : 'Products'}
                </div>
                {searchResults.products.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => {
                      saveRecentSearch(prod.title);
                      setHeaderSearch('');
                      setSearchFocused(false);
                      setMobileSearchOpen(false);
                      setInitialMarketplaceListingId(prod.id);
                      setActiveView('marketplace');
                    }}
                    className="w-full flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452] text-left"
                  >
                    <span className="w-8 h-8 rounded-lg overflow-hidden bg-slate-100 dark:bg-[#0B192C] flex items-center justify-center shrink-0">
                      {prod.imageUrl ? (
                        <img
                          src={prod.imageUrl}
                          alt={prod.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ShoppingBag className="w-4 h-4 text-[#2563EB]" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-semibold text-[#102A43] dark:text-white truncate">
                        {prod.title}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#526077] dark:text-[#9FB3C8] truncate">
                        ৳{(prod.finalPriceBdt ?? prod.priceBdt).toLocaleString()} · {prod.sellerName}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {searchResults.pages.length > 0 && (
              <div className="space-y-1">
                <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'পেজ' : 'Pages'}
                </div>
                {searchResults.pages.map((pg) => (
                  <button
                    key={pg.id}
                    type="button"
                    onClick={() => {
                      saveRecentSearch(pg.name);
                      setHeaderSearch('');
                      setSearchFocused(false);
                      setMobileSearchOpen(false);
                      setInitialPageSlug(pg.slug);
                      setActiveView('pages');
                    }}
                    className="w-full flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452] text-left"
                  >
                    <span className="w-8 h-8 rounded-full overflow-hidden bg-[#2563EB]/10 text-[#2563EB] flex items-center justify-center text-xs font-bold shrink-0">
                      {pg.avatarUrl ? (
                        <img
                          src={pg.avatarUrl}
                          alt={pg.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Flag className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-semibold text-[#102A43] dark:text-white truncate">
                        {pg.name}
                      </div>
                      <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] truncate">
                        {pg.category} · {pg.followerCount}{' '}
                        {locale === 'bn' ? 'ফলোয়ার' : 'followers'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {searchResults.communities.length > 0 && (
              <div className="space-y-1">
                <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'কমিউনিটি' : 'Communities'}
                </div>
                {searchResults.communities.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      saveRecentSearch(c.name);
                      setHeaderSearch('');
                      setSearchFocused(false);
                      setMobileSearchOpen(false);
                      setInitialCommunitySlug(c.slug);
                      setActiveView('communities');
                    }}
                    className="w-full flex items-center gap-2.5 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452] text-left"
                  >
                    <span className="w-8 h-8 rounded-lg overflow-hidden bg-[#12B8A6]/15 text-[#12B8A6] flex items-center justify-center shrink-0">
                      <Compass className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-semibold text-[#102A43] dark:text-white truncate">
                        {locale === 'bn' && c.nameBn ? c.nameBn : c.name}
                      </div>
                      <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] truncate">
                        {c.category} · {c.memberCount}{' '}
                        {locale === 'bn' ? 'সদস্য' : 'members'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {searchResults.posts.length > 0 && (
              <div className="space-y-1">
                <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn' ? 'পোস্ট' : 'Posts'}
                </div>
                {searchResults.posts.map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => submitFacebookSearch(q)}
                    className="w-full flex items-start gap-2.5 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#163452] text-left"
                  >
                    <span className="w-7 h-7 rounded-full bg-[#F0F2F5] dark:bg-[#0B192C] flex items-center justify-center shrink-0 text-[#526077] mt-0.5">
                      <Newspaper className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#102A43] dark:text-white truncate">
                        {post.actorDisplayName}
                      </div>
                      <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] line-clamp-1">
                        {post.body}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {/* Facebook-style "Search for <query>" action row */}
        <button
          type="button"
          onClick={() => submitFacebookSearch(q)}
          className="w-full flex items-center gap-2.5 p-2 rounded-lg bg-[#2563EB]/5 hover:bg-[#2563EB]/10 text-left transition-colors"
        >
          <span className="w-8 h-8 rounded-full bg-[#2563EB] text-white flex items-center justify-center shrink-0">
            <Search className="w-4 h-4" />
          </span>
          <span className="text-xs sm:text-sm font-semibold text-[#2563EB] dark:text-blue-400 truncate">
            {locale === 'bn' ? `"${q}" লিখে সার্চ করুন` : `Search for "${q}"`}
          </span>
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B192C] text-[#172B4D] dark:text-[#F8FAFC] flex flex-col overflow-x-clip">
      {activeView === 'reels' ? (
        <ReelsView
          locale={locale}
          activeActor={activeActor}
          currentUserId={data?.account?.user.id ?? null}
          isSignedIn={isSignedIn}
          initialReelId={initialReelId}
          openCreateSignal={openReelCreateSignal}
          hasOpenOverlayRef={reelsHasOpenOverlayRef}
          closeOverlaySignal={reelsCloseOverlaySignal}
          onClearInitialReel={() => setInitialReelId(null)}
          onExit={() => exitReels()}
          onRequireSignIn={() => openAuthModal('login')}
          onOpenProfile={openProfile}
          onRefreshBootstrap={loadBootstrap}
          onToast={showToast}
        />
      ) : (
        <>
      {/* Sticky Modern Facebook-Style Social Header */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#102A43]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#243B53] shadow-2xs">
        {mobileSearchOpen ? (
          <div ref={mobileSearchRef} className="sm:hidden relative px-3 h-16 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileSearchOpen(false)}
              aria-label="Close search"
              className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-[#163452] shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitFacebookSearch(headerSearch);
              }}
              className="relative flex-1"
            >
              <Search className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={mobileSearchInputRef}
                type="search"
                value={headerSearch}
                onChange={(e) => setHeaderSearch(e.target.value)}
                placeholder={locale === 'bn' ? 'SOMAJ-এ খুঁজুন...' : 'Search SOMAJ...'}
                aria-label="Search SOMAJ"
                className="w-full pl-9 pr-8 py-2 text-sm rounded-full border border-slate-200 dark:border-[#243B53] bg-[#F0F2F5] dark:bg-[#0B192C] text-[#172B4D] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
              {headerSearch && (
                <button
                  type="button"
                  onClick={() => setHeaderSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-[#526077] hover:bg-slate-200 dark:hover:bg-[#243B53]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>

            <div className="absolute inset-x-0 top-16 z-50 bg-white dark:bg-[#102A43] border-b border-slate-200 dark:border-[#243B53] shadow-xl p-3 max-h-[75vh] overflow-y-auto">
              {renderSearchPopoverBody()}
            </div>
          </div>
        ) : (
          <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
            {/* Left: Menu + Logo + Facebook-style Search Pill */}
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 lg:flex-initial">
              <button
                ref={mobileMenuBtnRef}
                type="button"
                onClick={() => setMobileNavOpen((v) => !v)}
                aria-expanded={mobileNavOpen}
                aria-label="Toggle workspace navigation menu"
                className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-[#243B53] hover:bg-slate-100 dark:hover:bg-[#163452] shrink-0"
              >
                {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>

              <button
                type="button"
                onClick={() => setActiveView('feed')}
                className="font-display text-xl font-extrabold tracking-tight text-[#102A43] dark:text-white whitespace-nowrap shrink-0"
              >
                SOMAJ
              </button>

              {/* Desktop / Tablet Facebook-Style Search */}
              <div ref={searchContainerRef} className="relative flex-1 max-w-[260px] hidden sm:block">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitFacebookSearch(headerSearch);
                  }}
                >
                  <Search className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={headerSearch}
                    onFocus={() => setSearchFocused(true)}
                    onChange={(e) => {
                      setHeaderSearch(e.target.value);
                      setSearchFocused(true);
                    }}
                    placeholder={locale === 'bn' ? 'SOMAJ-এ খুঁজুন...' : 'Search SOMAJ'}
                    aria-label="Search SOMAJ"
                    className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm rounded-full border border-slate-200 dark:border-[#243B53] bg-[#F0F2F5] dark:bg-[#0B192C] text-[#172B4D] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:bg-white dark:focus:bg-[#0B192C]"
                  />
                  {headerSearch && (
                    <button
                      type="button"
                      onClick={() => setHeaderSearch('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-[#526077] hover:bg-slate-200 dark:hover:bg-[#243B53]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </form>

                {searchFocused && (
                  <div className="absolute left-0 top-11 z-50 w-80 sm:w-96 bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl shadow-2xl p-3 max-h-[75vh] overflow-y-auto">
                    {renderSearchPopoverBody()}
                  </div>
                )}
              </div>
            </div>

            {/* Center: Desktop Primary Destinations */}
            <nav
              aria-label="Primary navigation"
              className="hidden lg:flex items-center gap-1 text-sm font-medium text-[#526077] dark:text-[#9FB3C8]"
            >
              {primaryTopTabs.map((tab) => {
                const Icon = tab.icon;
                const isSelected =
                  activeView === tab.id || (tab.id === 'communities' && activeView === 'worlds');
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={isSelected ? 'page' : undefined}
                    onClick={() => {
                      if (tab.id === 'reels') {
                        enterReels();
                      } else {
                        setActiveView(tab.id);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#2563EB] dark:text-white font-semibold'
                        : 'hover:bg-slate-100 dark:hover:bg-[#163452] hover:text-[#102A43] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Right: Mobile Search Trigger, Messenger, Notifications, User Profile/Avatar */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMobileSearchOpen(true)}
                aria-label={locale === 'bn' ? 'সার্চ করুন' : 'Search SOMAJ'}
                className={`sm:hidden p-2 rounded-full border transition-colors ${
                  activeView === 'search'
                    ? 'bg-[#2563EB]/10 border-[#2563EB] text-[#2563EB]'
                    : 'border-slate-200 dark:border-[#243B53] bg-[#F0F2F5] dark:bg-[#0B192C] text-[#102A43] dark:text-white'
                }`}
              >
                <Search className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveView('messenger');
                  setMobileNavOpen(false);
                }}
                aria-label="Messenger"
                className={`relative p-2 rounded-full border transition-colors ${
                  activeView === 'messenger'
                    ? 'bg-[#2563EB]/10 border-[#2563EB] text-[#2563EB]'
                    : 'border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-white hover:bg-slate-100 dark:hover:bg-[#163452]'
                }`}
              >
                <MessageCircle className="w-4 h-4" />
                {messengerUnreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#2563EB] text-white text-[10px] font-bold flex items-center justify-center font-mono-tabular">
                    {messengerUnreadCount > 9 ? '9+' : messengerUnreadCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveView('notifications');
                  setMobileNavOpen(false);
                }}
                aria-label="Notifications"
                className={`relative p-2 rounded-full border transition-colors ${
                  activeView === 'notifications'
                    ? 'bg-[#2563EB]/10 border-[#2563EB] text-[#2563EB]'
                    : 'border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-white hover:bg-slate-100 dark:hover:bg-[#163452]'
                }`}
              >
                <Bell className="w-4 h-4" />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center font-mono-tabular">
                    {unreadNotifs > 9 ? '9+' : unreadNotifs}
                  </span>
                )}
              </button>

              {isSignedIn && activeActor ? (
                <div ref={accountMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setAccountMenuOpen((v) => !v)}
                    aria-expanded={accountMenuOpen}
                    aria-label={locale === 'bn' ? 'অ্যাকাউন্ট ও সেটিংস মেনু' : 'Account & Settings Menu'}
                    title={activeActor.displayName}
                    className="relative w-9 h-9 rounded-full overflow-hidden ring-2 ring-slate-200 dark:ring-[#243B53] hover:ring-[#2563EB] bg-[#102A43] text-white text-xs font-bold flex items-center justify-center shrink-0 transition-all"
                  >
                    {myPersonal?.avatarUrl ? (
                      <img
                        src={myPersonal.avatarUrl}
                        alt={activeActor.displayName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      activeActor.displayName.charAt(0).toUpperCase()
                    )}
                    <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white border border-slate-200 dark:border-[#243B53] flex items-center justify-center">
                      <ChevronDown className="w-2.5 h-2.5" />
                    </span>
                  </button>

                  {accountMenuOpen && (
                    <div className="absolute right-0 top-12 z-50 w-72 bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl shadow-2xl p-2.5 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => openProfile(activeActor.actorType, activeActor.actorId)}
                        className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-[#163452] text-left"
                      >
                        <span className="w-10 h-10 rounded-full overflow-hidden bg-[#102A43] text-white text-xs font-bold flex items-center justify-center shrink-0">
                          {myPersonal?.avatarUrl ? (
                            <img
                              src={myPersonal.avatarUrl}
                              alt={activeActor.displayName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            activeActor.displayName.charAt(0).toUpperCase()
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-sm font-bold text-[#102A43] dark:text-white">
                            <span className="truncate">{activeActor.displayName}</span>
                            {myPersonal?.verified && <VerifiedBadge size="xs" locale={locale} />}
                          </div>
                          <div className="text-xs font-mono-tabular text-[#2563EB] dark:text-blue-400 truncate">
                            {activeActor.subtitle}
                          </div>
                        </div>
                      </button>

                      <div className="border-t border-slate-100 dark:border-[#243B53] my-1" />

                      <button
                        type="button"
                        onClick={() => openSettings('wallet')}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] hover:bg-slate-100 dark:hover:bg-[#163452] text-left"
                      >
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#102A43] dark:text-white">
                          <Wallet className="w-4 h-4 text-[#12B8A6]" />
                          <span>{locale === 'bn' ? 'ওয়ালেট ব্যালেন্স' : 'Wallet Balance'}</span>
                        </span>
                        <span className="text-xs font-bold font-mono-tabular text-[#2563EB] dark:text-blue-400">
                          ৳{(data?.account?.wallet?.balanceBdt ?? 0).toLocaleString()}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openSettings('general')}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-[#163452] text-xs sm:text-sm font-medium text-[#102A43] dark:text-white text-left"
                      >
                        <Settings className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8]" />
                        <span>{locale === 'bn' ? 'সেটিংস ও প্রাইভেসি' : 'Settings & Privacy'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openSettings('ads')}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-[#163452] text-xs sm:text-sm font-medium text-[#102A43] dark:text-white text-left"
                      >
                        <Megaphone className="w-4 h-4 text-[#526077] dark:text-[#9FB3C8]" />
                        <span>{locale === 'bn' ? 'এড ম্যানেজার ও বিজ্ঞাপন' : 'Ads Manager'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openSettings('verification')}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-[#163452] text-xs sm:text-sm font-medium text-[#102A43] dark:text-white text-left"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <VerifiedBadge size="xs" locale={locale} />
                          <span>
                            {locale === 'bn' ? 'সবুজ ভেরিফায়েড ব্যাজ' : 'Green Verified Badge'}
                          </span>
                        </span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            myPersonal?.verified
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-slate-100 text-[#526077] dark:bg-[#0B192C] dark:text-[#9FB3C8]'
                          }`}
                        >
                          {myPersonal?.verified
                            ? locale === 'bn'
                              ? 'সক্রিয়'
                              : 'Active'
                            : locale === 'bn'
                            ? '৳১০০/মাস'
                            : '৳100/mo'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setDarkMode((d) => !d)}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-[#163452] text-xs sm:text-sm font-medium text-[#102A43] dark:text-white text-left"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          {darkMode ? (
                            <Sun className="w-4 h-4 text-amber-500" />
                          ) : (
                            <Moon className="w-4 h-4 text-[#526077]" />
                          )}
                          <span>{locale === 'bn' ? 'ডার্ক মোড' : 'Dark Mode'}</span>
                        </span>
                        <span className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                          {darkMode ? 'ON' : 'OFF'}
                        </span>
                      </button>

                      <div className="border-t border-slate-100 dark:border-[#243B53] my-1" />

                      <button
                        type="button"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          void handleSignOut();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-red-50 dark:hover:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-600 dark:text-red-400 text-left"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>{locale === 'bn' ? 'সাইন আউট' : 'Log Out'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{locale === 'bn' ? 'লগ ইন' : 'Log In'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Inline Notification Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-16 md:bottom-5 right-5 z-50 px-4 py-3 rounded-xl border shadow-lg text-sm font-medium max-w-sm ${
            toast.tone === 'error'
              ? 'bg-red-50 border-red-300 text-red-900 dark:bg-red-950 dark:border-red-800 dark:text-red-100'
              : 'bg-white border-[#12B8A6] text-[#102A43] dark:bg-[#102A43] dark:border-[#14B8A6] dark:text-white'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Main 3-Column Ecosystem Shell */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-6 pb-20 md:pb-6 flex gap-6">
        {mobileNavOpen && (
          <div
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden fixed inset-0 top-16 z-30 bg-slate-950/35 backdrop-blur-[1px]"
          />
        )}

        {/* Left Rail: Living Identity Switcher + 16-Module Nav */}
        <aside
          ref={mobileNavRef}
          className={`${
            mobileNavOpen
              ? 'fixed inset-y-16 left-0 z-40 w-72 bg-white dark:bg-[#102A43] p-4 border-r border-slate-200 dark:border-[#243B53] overflow-y-auto shadow-2xl'
              : 'hidden'
          } lg:block lg:static lg:w-64 lg:shrink-0 space-y-6`}
        >
          {/* Single Profile Account Card */}
          <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                {locale === 'bn' ? 'অ্যাকাউন্ট' : 'Account'}
              </span>
              {isSignedIn && (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="text-xs text-[#526077] dark:text-[#9FB3C8] hover:text-red-600 inline-flex items-center gap-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              )}
            </div>

            {isSignedIn && activeActor ? (
              <div className="space-y-2.5">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-bold text-[#102A43] dark:text-white">
                    <span className="truncate">{activeActor.displayName}</span>
                    {myPersonal?.verified && <VerifiedBadge size="xs" locale={locale} />}
                  </div>
                  <div className="text-xs font-mono-tabular text-[#2563EB] dark:text-blue-400 truncate">
                    {activeActor.subtitle}
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                      {locale === 'bn' ? 'ব্যালেন্স' : 'Balance'}
                    </div>
                    <div className="text-sm font-bold font-mono-tabular text-[#102A43] dark:text-white truncate">
                      ৳{(data?.account?.wallet?.balanceBdt ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openSettings('wallet')}
                    className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
                  >
                    {locale === 'bn' ? '+ টাকা যোগ' : '+ Add Money'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => openProfile(activeActor.actorType, activeActor.actorId)}
                    className="py-1.5 px-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white transition-colors whitespace-nowrap"
                  >
                    {locale === 'bn' ? 'প্রোফাইল' : 'Profile'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openSettings('general')}
                    className="py-1.5 px-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-[#102A43] dark:text-white transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>{locale === 'bn' ? 'সেটিংস' : 'Settings'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                  {locale === 'bn'
                    ? 'পোস্ট, সমস্যা, আইডিয়া এবং প্রজেক্টে অংশ নিতে সাইন ইন করুন।'
                    : 'Sign in with @username or Google to publish posts, report problems, and manage your profile.'}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => openAuthModal('login')}
                    className="py-2 px-2.5 text-xs font-semibold rounded-lg bg-[#102A43] dark:bg-[#2563EB] text-white"
                  >
                    {locale === 'bn' ? 'লগ ইন' : 'Log In'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuthModal('signup')}
                    className="py-2 px-2.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] text-[#102A43] dark:text-white"
                  >
                    {locale === 'bn' ? 'সাইন আপ' : 'Sign Up'}
                  </button>
                </div>
              </div>
            )}

            {/* Theme & Language Controls */}
            <div className="pt-3 border-t border-slate-100 dark:border-[#243B53] flex items-center justify-between gap-2">
              <div className="flex items-center p-0.5 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53]">
                <button
                  type="button"
                  onClick={() => setLocale('en')}
                  className={`px-2 py-1 text-xs font-medium rounded-md ${
                    locale === 'en'
                      ? 'bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white shadow-xs'
                      : 'text-[#526077] dark:text-[#9FB3C8]'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLocale('bn')}
                  className={`px-2 py-1 text-xs font-medium rounded-md ${
                    locale === 'bn'
                      ? 'bg-white dark:bg-[#102A43] text-[#102A43] dark:text-white shadow-xs'
                      : 'text-[#526077] dark:text-[#9FB3C8]'
                  }`}
                >
                  বাংলা
                </button>
              </div>

              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                aria-label="Toggle color theme"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#243B53] hover:bg-slate-50 dark:hover:bg-[#163452]"
              >
                {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                {darkMode ? 'Light' : 'Dark'}
              </button>
            </div>
          </div>

          {/* 16-Module Navigation */}
          <nav aria-label="Ecosystem modules" className="space-y-5">
            {navGroups.map((group) => (
              <div key={group.heading} className="space-y-1">
                <div className="px-2.5 text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  {group.heading}
                </div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id === 'settings') {
                          openSettings('general');
                        } else if (item.id === 'reels') {
                          enterReels();
                        } else {
                          setActiveView(item.id as NavView);
                          setMobileNavOpen(false);
                        }
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-sm rounded-lg transition-colors text-left ${
                        active
                          ? 'bg-[#2563EB]/10 text-[#2563EB] dark:text-white dark:bg-[#2563EB] font-semibold'
                          : 'text-[#172B4D] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#102A43]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </aside>

        {/* Center Main Workspace */}
        <main className="flex-1 min-w-0 space-y-6">
          {loading || !data ? (
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl p-8 space-y-4 animate-pulse">
              <div className="h-6 w-48 bg-slate-200 dark:bg-[#243B53] rounded" />
              <div className="h-24 w-full bg-slate-100 dark:bg-[#0B192C] rounded" />
              <div className="h-24 w-full bg-slate-100 dark:bg-[#0B192C] rounded" />
            </div>
          ) : activeView === 'feed' ? (
            <div className="space-y-5">
              {/* Two Homepage States: Logged-out Public Landing vs Logged-in Facebook-Style Feed */}
              {!isSignedIn && (
                <PublicHomepage
                  data={data}
                  locale={locale}
                  onSignUp={() => openAuthModal('signup')}
                  onLogIn={() => openAuthModal('login')}
                  onExploreProblems={() => setActiveView('problems')}
                  onExploreCommunities={() => setActiveView('communities')}
                />
              )}

              <FeedSection
                data={data}
                locale={locale}
                activeActor={activeActor}
                currentUserId={data.account?.user.id ?? null}
                isSignedIn={isSignedIn}
                focusComposerSignal={focusFeedComposerSignal}
                onRefresh={loadBootstrap}
                onRequireSignIn={() => openAuthModal('login')}
                onOpenProfile={openProfile}
                onOpenWallet={() => openSettings('wallet')}
                onOpenReels={(options) => enterReels(options)}
                onToast={showToast}
              />
            </div>
          ) : activeView === 'problems' ? (
            <ProblemsSection
              data={data}
              locale={locale}
              activeActor={activeActor}
              currentUserId={data.account?.user.id ?? null}
              isSignedIn={isSignedIn}
              openComposerSignal={openProblemComposerSignal}
              unreadNotifs={unreadNotifs}
              onOpenNotifications={() => setActiveView('notifications')}
              onOpenProfile={openProfile}
              onRefresh={loadBootstrap}
              onRequireSignIn={() => openAuthModal('login')}
              onToast={showToast}
            />
          ) : activeView === 'communities' || activeView === 'worlds' ? (
            <CommunitiesView
              data={data}
              locale={locale}
              activeActor={activeActor}
              currentUserId={data.account?.user.id ?? null}
              isSignedIn={isSignedIn}
              initialCommunityIdOrSlug={initialCommunitySlug}
              onClearInitialCommunity={() => setInitialCommunitySlug(null)}
              onRefresh={loadBootstrap}
              onRequireSignIn={() => openAuthModal('login')}
              onOpenProfile={openProfile}
              onOpenWallet={() => openSettings('wallet')}
              onToast={showToast}
            />
          ) : activeView === 'search' ? (
            <SearchResultsView
              query={submittedSearchQuery || headerSearch}
              data={data}
              locale={locale}
              activeActor={activeActor}
              currentUserId={data.account?.user.id ?? null}
              isSignedIn={isSignedIn}
              onRefresh={loadBootstrap}
              onRequireSignIn={() => openAuthModal('login')}
              onOpenProfile={openProfile}
              onOpenCommunity={(slug) => {
                setInitialCommunitySlug(slug);
                setActiveView('communities');
              }}
              onOpenPage={(slug) => {
                setInitialPageSlug(slug);
                setActiveView('pages');
              }}
              onOpenListing={(listing) => {
                setInitialMarketplaceListingId(listing.id);
                setActiveView('marketplace');
              }}
              onOpenWallet={() => openSettings('wallet')}
              onMessageUser={(targetUserId) => void handleMessageUser(targetUserId)}
              onNavigate={(view) => setActiveView(view)}
              onToast={showToast}
            />
          ) : activeView === 'pages' ? (
            <PagesView
              data={data}
              locale={locale}
              activeActor={activeActor}
              isSignedIn={isSignedIn}
              initialPageIdOrSlug={initialPageSlug}
              onClearInitialPage={() => setInitialPageSlug(null)}
              onRefresh={loadBootstrap}
              onRequireSignIn={() => openAuthModal('login')}
              onOpenProfile={openProfile}
              onOpenWallet={() => openSettings('wallet')}
              onToast={showToast}
            />
          ) : activeView === 'projects' || activeView === 'ledger' ? (
            <ProjectsAndLedgerView
              mode={activeView}
              data={data}
              locale={locale}
              activeActor={activeActor}
              isSignedIn={isSignedIn}
              onRefresh={loadBootstrap}
              onRequireSignIn={() => openAuthModal('login')}
              onToast={showToast}
            />
          ) : activeView === 'marketplace' ? (
            <MarketplaceView
              data={data}
              locale={locale}
              activeActor={activeActor}
              currentUserId={data.account?.user.id ?? null}
              isSignedIn={isSignedIn}
              initialListingId={initialMarketplaceListingId}
              onClearInitialListing={() => setInitialMarketplaceListingId(null)}
              onRefresh={loadBootstrap}
              onRequireSignIn={() => openAuthModal('login')}
              onOpenProfile={openProfile}
              onMessageUser={(targetUserId) => void handleMessageUser(targetUserId)}
              onOpenWallet={() => openSettings('wallet')}
              onToast={showToast}
            />
          ) : activeView === 'skills' || activeView === 'impact' ? (
            <OpportunitiesView
              mode={activeView}
              data={data}
              locale={locale}
              activeActor={activeActor}
              isSignedIn={isSignedIn}
              onRefresh={loadBootstrap}
              onRequireSignIn={() => openAuthModal('login')}
              onToast={showToast}
            />
          ) : activeView === 'messenger' ? (
            <MessengerView
              data={data}
              locale={locale}
              activeActor={activeActor}
              currentUserId={data.account?.user.id ?? null}
              isSignedIn={isSignedIn}
              initialConversationId={messengerInitialConvId}
              realtimeEvent={messengerRealtimeEvent}
              onClearInitialConversation={() => setMessengerInitialConvId(null)}
              onSendWsFrame={sendWsFrame}
              onOpenProfile={openProfile}
              onUnreadCountChange={setMessengerUnreadCount}
              onRequireSignIn={() => openAuthModal('login')}
              onToast={showToast}
            />
          ) : activeView === 'ai' ? (
            <AIAssistantView
              data={data}
              locale={locale}
              activeActor={activeActor}
              isSignedIn={isSignedIn}
              onRefresh={loadBootstrap}
              onRequireSignIn={() => openAuthModal('login')}
              onToast={showToast}
            />
          ) : activeView === 'notifications' ? (
            <div className="space-y-4">
              <h1 className="text-2xl font-bold text-[#102A43] dark:text-white">
                Notifications
              </h1>
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-xl divide-y divide-slate-100 dark:divide-[#243B53]">
                {(data.account?.notifications ?? []).length === 0 ? (
                  <p className="p-6 text-sm text-[#526077] dark:text-[#9FB3C8]">
                    No notifications yet. Milestone approvals and ecosystem alerts appear here in real time.
                  </p>
                ) : (
                  data.account!.notifications.map((n) => (
                    <div key={n.id} className="p-4 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-sm font-semibold">{n.title}</div>
                        <div className="text-xs text-[#526077] dark:text-[#9FB3C8] mt-0.5">
                          {n.body}
                        </div>
                      </div>
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/notifications/${n.id}/read`, {
                              method: 'POST',
                              actor: activeActor,
                              locale,
                            });
                            await loadBootstrap();
                          }}
                          className="text-xs font-semibold text-[#2563EB] whitespace-nowrap"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : activeView === 'profiles' ? (
            <ProfileView
              data={data}
              locale={locale}
              activeActor={activeActor}
              currentUserId={data.account?.user.id ?? null}
              isSignedIn={isSignedIn}
              targetProfile={viewingProfile}
              onSelectTargetProfile={(target) => setViewingProfile(target)}
              onNavigate={(view) => setActiveView(view)}
              onMessageUser={(targetUserId) => void handleMessageUser(targetUserId)}
              onOpenWallet={() => openSettings('wallet')}
              onOpenVerification={() => openSettings('verification')}
              onRefreshBootstrap={loadBootstrap}
              onRequireSignIn={() => openAuthModal('login')}
              onToast={showToast}
            />
          ) : activeView === 'settings' ? (
            <SettingsView
              data={data}
              locale={locale}
              darkMode={darkMode}
              activeActor={activeActor}
              isSignedIn={isSignedIn}
              initialTab={settingsTab}
              onSetLocale={setLocale}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
              onRefresh={loadBootstrap}
              onOpenProfile={openProfile}
              onRequireSignIn={() => openAuthModal('login')}
              onToast={showToast}
            />
          ) : (
            <GovernanceAdminView
              data={data}
              locale={locale}
              activeActor={activeActor}
              isSignedIn={isSignedIn}
              onRefresh={loadBootstrap}
              onRequireSignIn={() => openAuthModal('login')}
              onToast={showToast}
            />
          )}
        </main>

        {/* Right Discovery & Contextual Rail (Hidden inside Messenger, Search Results, and Marketplace Grid) */}
        {activeView !== 'messenger' && activeView !== 'search' && activeView !== 'marketplace' && data && (
          <DiscoveryRail
            data={data}
            locale={locale}
            currentUserId={data.account?.user.id ?? null}
            bridgeInput={bridgeInput}
            bridgeOutput={bridgeOutput}
            bridgeLoading={bridgeLoading}
            onBridgeInputChange={setBridgeInput}
            onQuickBridge={(targetLocale) => void handleQuickBridge(targetLocale)}
            onOpenProfile={openProfile}
            onOpenCommunity={(slug) => {
              setInitialCommunitySlug(slug);
              setActiveView('communities');
            }}
            onNavigate={(view) => setActiveView(view)}
          />
        )}
      </div>

      {/* Mobile Bottom Navigation Bar (Icon-only 44px+ accessible touch targets: Feed, Reels, Marketplace, Problems) */}
      <nav
        aria-label="Mobile destination navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white/95 dark:bg-[#102A43]/95 backdrop-blur border-t border-slate-200 dark:border-[#243B53] grid grid-cols-4 items-center px-1"
      >
        <button
          type="button"
          onClick={() => setActiveView('feed')}
          aria-current={activeView === 'feed' ? 'page' : undefined}
          aria-label={locale === 'bn' ? 'হোম ফিড' : 'Feed'}
          title={locale === 'bn' ? 'হোম ফিড' : 'Feed'}
          className={`flex items-center justify-center min-h-[44px] transition-colors ${
            activeView === 'feed'
              ? 'text-[#2563EB] dark:text-white'
              : 'text-[#526077] dark:text-[#9FB3C8]'
          }`}
        >
          <Home className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => enterReels()}
          aria-label={locale === 'bn' ? 'রিলস' : 'Reels'}
          title={locale === 'bn' ? 'রিলস' : 'Reels'}
          className="flex items-center justify-center min-h-[44px] text-[#526077] dark:text-[#9FB3C8] transition-colors"
        >
          <Clapperboard className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => setActiveView('marketplace')}
          aria-current={activeView === 'marketplace' ? 'page' : undefined}
          aria-label={locale === 'bn' ? 'মার্কেটপ্লেস' : 'Marketplace'}
          title={locale === 'bn' ? 'মার্কেটপ্লেস' : 'Marketplace'}
          className={`flex items-center justify-center min-h-[44px] transition-colors ${
            activeView === 'marketplace'
              ? 'text-[#2563EB] dark:text-white'
              : 'text-[#526077] dark:text-[#9FB3C8]'
          }`}
        >
          <Store className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => setActiveView('problems')}
          aria-current={activeView === 'problems' ? 'page' : undefined}
          aria-label={locale === 'bn' ? 'সমস্যা' : 'Problems'}
          title={locale === 'bn' ? 'সমস্যা' : 'Problems'}
          className={`flex items-center justify-center min-h-[44px] transition-colors ${
            activeView === 'problems'
              ? 'text-[#2563EB] dark:text-white'
              : 'text-[#526077] dark:text-[#9FB3C8]'
          }`}
        >
          <AlertTriangle className="w-5 h-5" />
        </button>
      </nav>

      {/* Deep-linked Shared Post Modal (/?post=<id>) */}
      {focusedSharedPost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={locale === 'bn' ? 'শেয়ার করা পোস্ট' : 'Shared Post'}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setFocusedSharedPost(null);
            window.history.replaceState({}, '', window.location.pathname);
          }}
        >
          <div
            className="w-full sm:max-w-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between">
              <div className="text-sm font-bold text-[#102A43] dark:text-white truncate">
                {focusedSharedPost.actorDisplayName}
                <span className="font-normal text-xs text-[#526077] dark:text-[#9FB3C8] ml-2">
                  {formatRelativePostTime(focusedSharedPost.createdAt, locale)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFocusedSharedPost(null);
                  window.history.replaceState({}, '', window.location.pathname);
                }}
                aria-label="Close post view"
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-5 space-y-3.5">
              {focusedSharedPost.title && (
                <h2 className="text-base font-bold text-[#102A43] dark:text-white">
                  {focusedSharedPost.title}
                </h2>
              )}
              {focusedSharedPost.body && (
                <ExpandablePostText text={focusedSharedPost.body} locale={locale} />
              )}
              {focusedSharedPost.sharedPost && (
                <SharedPostEmbed
                  sharedPost={focusedSharedPost.sharedPost}
                  locale={locale}
                  onOpenProfile={(actorType, actorId) => {
                    setFocusedSharedPost(null);
                    openProfile(actorType, actorId);
                  }}
                />
              )}
              {focusedSharedPost.mediaUrls && focusedSharedPost.mediaUrls.length > 0 && (
                <div
                  className={`grid gap-2 ${
                    focusedSharedPost.mediaUrls.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                  }`}
                >
                  {focusedSharedPost.mediaUrls.map((url, idx) => (
                    <img
                      key={idx}
                      src={url}
                      alt={`Attachment ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-72 object-cover rounded-lg border border-slate-200 dark:border-[#243B53]"
                    />
                  ))}
                </div>
              )}

              <PostActionBar
                counts={focusedSharedPost.reactionCounts}
                totalFallback={focusedSharedPost.endorsementCount}
                myReaction={data?.account?.myReactions?.[focusedSharedPost.id]}
                commentCount={focusedSharedPost.commentCount}
                shareCount={focusedSharedPost.shareCount ?? 0}
                giftCount={focusedSharedPost.giftCount ?? 0}
                giftTotalBdt={focusedSharedPost.giftTotalBdt ?? 0}
                locale={locale}
                canGift={focusedSharedPost.authorUserId !== data?.account?.user.id}
                onReact={async (reactionType: ReactionType) => {
                  if (!isSignedIn) return handleSignIn();
                  const res = await apiRequest<{ post: PostItem }>(
                    `/posts/${focusedSharedPost.id}/react`,
                    {
                      method: 'POST',
                      body: { reactionType },
                      actor: activeActor,
                      locale,
                    },
                  );
                  setFocusedSharedPost((prev) =>
                    prev ? { ...res.post, sharedPost: prev.sharedPost } : res.post,
                  );
                  await loadBootstrap();
                }}
                onShare={() => {
                  if (!isSignedIn) return handleSignIn();
                  setFocusedShareTarget(focusedSharedPost);
                }}
                onOpenGift={() => {
                  if (!isSignedIn) return handleSignIn();
                  setFocusedGiftTarget(focusedSharedPost);
                }}
                onViewGifts={() => setFocusedGiftsListPostId(focusedSharedPost.id)}
                extraActions={
                  <button
                    type="button"
                    onClick={() => {
                      if (!isSignedIn) return handleSignIn();
                      setFocusedReportTarget(focusedSharedPost);
                    }}
                    aria-label={locale === 'bn' ? 'রিপোর্ট করুন' : 'Report post'}
                    title={locale === 'bn' ? 'রিপোর্ট করুন' : 'Report'}
                    className="inline-flex items-center px-2 py-1.5 rounded-lg text-amber-600 hover:bg-slate-100 dark:hover:bg-[#163452]"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
                }
              />

              <PostCommentsSection
                postId={focusedSharedPost.id}
                locale={locale}
                activeActor={activeActor}
                viewerAvatarUrl={data?.account?.personalProfile?.avatarUrl}
                isSignedIn={isSignedIn}
                onRequireSignIn={handleSignIn}
                onOpenProfile={(actorType, actorId) => {
                  setFocusedSharedPost(null);
                  openProfile(actorType, actorId);
                }}
                onToast={showToast}
                onRefresh={loadBootstrap}
              />
            </div>
          </div>
        </div>
      )}

      <SharePostModal
        post={focusedShareTarget}
        data={data ?? undefined}
        locale={locale}
        activeActor={activeActor}
        isSignedIn={isSignedIn}
        onClose={() => setFocusedShareTarget(null)}
        onRequireSignIn={handleSignIn}
        onRefresh={loadBootstrap}
        onToast={showToast}
      />

      <ReportPostModal
        post={focusedReportTarget}
        locale={locale}
        activeActor={activeActor}
        currentUserId={data?.account?.user.id ?? null}
        isSignedIn={isSignedIn}
        onClose={() => setFocusedReportTarget(null)}
        onRequireSignIn={handleSignIn}
        onPostHidden={() => setFocusedSharedPost(null)}
        onRefresh={loadBootstrap}
        onToast={showToast}
      />
        </>
      )}

      {/* Global Toast & Auth Modal remain available both inside normal shell and full-screen Reels */}
      {activeView === 'reels' && toast && (
        <div
          role="status"
          className={`fixed bottom-16 md:bottom-5 right-5 z-50 px-4 py-3 rounded-xl border shadow-lg text-sm font-medium max-w-sm ${
            toast.tone === 'error'
              ? 'bg-red-50 border-red-300 text-red-900 dark:bg-red-950 dark:border-red-800 dark:text-red-100'
              : 'bg-white border-[#12B8A6] text-[#102A43] dark:bg-[#102A43] dark:border-[#14B8A6] dark:text-white'
          }`}
        >
          {toast.text}
        </div>
      )}

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        locale={locale}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={loadBootstrap}
        onToast={showToast}
      />

      <GiftPostModal
        post={focusedGiftTarget}
        walletBalance={data?.account?.wallet?.balanceBdt ?? 0}
        currentReaction={focusedGiftTarget ? data?.account?.myReactions?.[focusedGiftTarget.id] : undefined}
        locale={locale}
        activeActor={activeActor}
        isSignedIn={isSignedIn}
        onClose={() => setFocusedGiftTarget(null)}
        onRequireSignIn={handleSignIn}
        onOpenWallet={() => {
          setFocusedSharedPost(null);
          openSettings('wallet');
        }}
        onGifted={async ({ post: updatedPost }) => {
          setFocusedSharedPost((prev) =>
            prev && prev.id === updatedPost.id ? { ...updatedPost, sharedPost: prev.sharedPost } : prev,
          );
          await loadBootstrap();
        }}
        onToast={showToast}
      />

      <PostGiftsListModal
        postId={focusedGiftsListPostId}
        locale={locale}
        onClose={() => setFocusedGiftsListPostId(null)}
      />
    </div>
  );
}
