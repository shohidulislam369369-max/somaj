import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  Crown,
  Edit3,
  FileText,
  Forward,
  Globe2,
  ImagePlus,
  Info,
  LogOut,
  MessageSquarePlus,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pin,
  Reply,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Smile,
  Square,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Video as VideoIcon,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiRequest, uploadMessengerFile } from '../lib/api.ts';
import {
  ActiveActor,
  ActorType,
  BootstrapPayload,
  Locale,
  MessengerAttachment,
  MessengerConversation,
  MessengerInboxPayload,
  MessengerMessage,
  MessengerPrivacySettings,
  MessengerRealtimeEvent,
  MessengerUserSearchResult,
} from '../types/somaj.ts';

interface MessengerViewProps {
  data: BootstrapPayload;
  locale: Locale;
  activeActor: ActiveActor | null;
  currentUserId: number | null;
  isSignedIn: boolean;
  initialConversationId: number | null;
  realtimeEvent: MessengerRealtimeEvent | null;
  onClearInitialConversation: () => void;
  onSendWsFrame: (frame: Record<string, unknown>) => void;
  onOpenProfile: (actorType: ActorType, actorId: number) => void;
  onUnreadCountChange: (count: number) => void;
  onRequireSignIn: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const COMPOSER_EMOJIS = ['😀', '😂', '❤️', '👍', '🎉', '🙏', '🔥', '💡', '🌱', '🤝', '👏', '✨'];

function formatMsgTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatConversationTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatLastActive(iso: string | null, isOnline: boolean): string {
  if (isOnline) return 'Active now';
  if (!iso) return 'Offline';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Offline';
  const diffMin = Math.max(1, Math.floor((Date.now() - d.getTime()) / 60_000));
  if (diffMin < 60) return `Active ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Active ${diffHr}h ago`;
  return `Active ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function AvatarCircle({
  name,
  src,
  isOnline,
  isGroup,
  size = 'md',
}: {
  name: string;
  src?: string;
  isOnline?: boolean;
  isGroup?: boolean;
  size?: 'sm' | 'md' | 'lg';
}) {
  const sizeCls =
    size === 'sm' ? 'w-9 h-9 text-xs' : size === 'lg' ? 'w-14 h-14 text-lg' : 'w-11 h-11 text-sm';
  const initials = (name || 'S')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className={`relative shrink-0 ${sizeCls}`}>
      {src ? (
        <img
          src={src}
          alt={name}
          className="w-full h-full rounded-full object-cover border border-slate-200 dark:border-[#243B53]"
        />
      ) : (
        <div className="w-full h-full rounded-full bg-[#102A43] dark:bg-[#2563EB] text-white font-bold flex items-center justify-center">
          {isGroup ? <Users className="w-4 h-4" /> : initials || 'S'}
        </div>
      )}
      {isOnline && (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#102A43]"
        />
      )}
    </div>
  );
}

export function MessengerView({
  locale,
  activeActor,
  currentUserId,
  isSignedIn,
  initialConversationId,
  realtimeEvent,
  onClearInitialConversation,
  onSendWsFrame,
  onOpenProfile,
  onUnreadCountChange,
  onRequireSignIn,
  onToast,
}: MessengerViewProps) {
  const [inbox, setInbox] = useState<MessengerInboxPayload | null>(null);
  const [loadingInbox, setLoadingInbox] = useState(true);
  const [tab, setTab] = useState<'all' | 'unread' | 'requests' | 'archived'>('all');
  const [sidebarQuery, setSidebarQuery] = useState('');
  const [selectedConvId, setSelectedConvId] = useState<number>(0);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);
  const [showInfoPanel, setShowInfoPanel] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [convMenuId, setConvMenuId] = useState<number | null>(null);

  useEffect(() => {
    if (convMenuId === null) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (!el?.closest('[data-dropdown-menu="messenger-conv"]')) {
        setConvMenuId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConvMenuId(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [convMenuId]);

  // Active thread state
  const [msgs, setMsgs] = useState<MessengerMessage[]>([]);
  const [hasMoreMsgs, setHasMoreMsgs] = useState(false);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [sharedMedia, setSharedMedia] = useState<
    Array<{
      id: number;
      messageId: number;
      attachmentType: string;
      url: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
    }>
  >([]);
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadSearchQuery, setThreadSearchQuery] = useState('');

  // Composer state
  const [draft, setDraft] = useState('');
  const [stagedAttachments, setStagedAttachments] = useState<MessengerAttachment[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyTarget, setReplyTarget] = useState<MessengerMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<MessengerMessage | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<number | null>(null);
  const [translatedMsgs, setTranslatedMsgs] = useState<Record<number, string>>({});
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingMs, setRecordingMs] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Typing indicators per conversationId -> Set<userId>
  const [typingByConv, setTypingByConv] = useState<Record<number, number[]>>({});
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Modals
  const [newChatModalOpen, setNewChatModalOpen] = useState(false);
  const [newGroupModalOpen, setNewGroupModalOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [forwardMsg, setForwardMsg] = useState<MessengerMessage | null>(null);
  const [addMemberModalOpen, setAddMemberModalOpen] = useState(false);
  const [editingGroupName, setEditingGroupName] = useState(false);
  const [groupTitleDraft, setGroupTitleDraft] = useState('');

  // User search in modals
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userSearchResults, setUserSearchResults] = useState<MessengerUserSearchResult[]>([]);
  const [groupTitleInput, setGroupTitleInput] = useState('');
  const [groupAvatarInput, setGroupAvatarInput] = useState('');
  const [selectedGroupMemberIds, setSelectedGroupMemberIds] = useState<number[]>([]);

  // Privacy modal draft
  const [privacyDraft, setPrivacyDraft] = useState<MessengerPrivacySettings>({
    messagingPrivacy: 'EVERYONE',
    muteAllPush: false,
    showReadReceipts: true,
  });

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadInbox = useCallback(async () => {
    if (!isSignedIn) {
      setLoadingInbox(false);
      return;
    }
    try {
      const params = new URLSearchParams();
      params.set('tab', tab);
      if (sidebarQuery.trim()) params.set('q', sidebarQuery.trim());
      const res = await apiRequest<MessengerInboxPayload>(
        `/messenger/inbox?${params.toString()}`,
        { actor: activeActor, locale },
      );
      setInbox(res);
      setPrivacyDraft(res.myPrivacy);
      onUnreadCountChange(res.unreadTotal + res.pendingRequestsCount);

      if (initialConversationId) {
        setSelectedConvId(initialConversationId);
        setMobileThreadOpen(true);
        onClearInitialConversation();
      } else if (!selectedConvId && res.conversations.length > 0) {
        setSelectedConvId(res.conversations[0].id);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load Messenger inbox', 'error');
    } finally {
      setLoadingInbox(false);
    }
  }, [
    isSignedIn,
    tab,
    sidebarQuery,
    activeActor,
    locale,
    initialConversationId,
    selectedConvId,
    onClearInitialConversation,
    onUnreadCountChange,
    onToast,
  ]);

  useEffect(() => {
    void loadInbox();
  }, [isSignedIn, tab, sidebarQuery, initialConversationId]);

  const activeConv = useMemo<MessengerConversation | null>(() => {
    if (!inbox) return null;
    return inbox.conversations.find((c) => c.id === selectedConvId) ?? null;
  }, [inbox, selectedConvId]);

  const loadMessages = useCallback(
    async (convId: number, opts?: { beforeId?: number; searchQ?: string }) => {
      if (!convId || !isSignedIn) return;
      setLoadingMsgs(true);
      try {
        const params = new URLSearchParams({ limit: '35' });
        if (opts?.beforeId) params.set('beforeId', String(opts.beforeId));
        if (opts?.searchQ?.trim()) params.set('q', opts.searchQ.trim());

        const res = await apiRequest<{
          messages: MessengerMessage[];
          hasMore: boolean;
          sharedMedia: typeof sharedMedia;
        }>(`/messenger/conversations/${convId}/messages?${params.toString()}`, {
          actor: activeActor,
          locale,
        });

        if (opts?.beforeId) {
          setMsgs((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            return [...res.messages.filter((m) => !seen.has(m.id)), ...prev];
          });
        } else {
          setMsgs(res.messages);
          setSharedMedia(res.sharedMedia);
          setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        }
        setHasMoreMsgs(res.hasMore);

        // Mark seen cleanly
        if (!opts?.beforeId && !opts?.searchQ) {
          void apiRequest(`/messenger/conversations/${convId}/read`, {
            method: 'POST',
            actor: activeActor,
            locale,
          }).then(() => {
            setInbox((prev) =>
              prev
                ? {
                    ...prev,
                    conversations: prev.conversations.map((c) =>
                      c.id === convId ? { ...c, unreadCount: 0 } : c,
                    ),
                  }
                : prev,
            );
          });
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to load conversation', 'error');
      } finally {
        setLoadingMsgs(false);
      }
    },
    [isSignedIn, activeActor, locale, onToast],
  );

  useEffect(() => {
    if (selectedConvId && isSignedIn) {
      onSendWsFrame({ type: 'room:join', conversationId: selectedConvId });
      setReplyTarget(null);
      setEditingMsg(null);
      setThreadSearchQuery('');
      void loadMessages(selectedConvId);
    }
  }, [selectedConvId, isSignedIn]);

  // Handle real-time WebSocket events
  useEffect(() => {
    if (!realtimeEvent) return;
    const { type, data, conversationId } = realtimeEvent;

    if (type === 'message:created') {
      const msg = data as MessengerMessage;
      if (msg.conversationId === selectedConvId) {
        setMsgs((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
        if (msg.senderUserId !== currentUserId) {
          void apiRequest(`/messenger/conversations/${selectedConvId}/read`, {
            method: 'POST',
            actor: activeActor,
            locale,
          });
        }
      }
      void loadInbox();
    } else if (type === 'message:updated') {
      const patch = data as {
        id: number;
        conversationId: number;
        body?: string;
        editedAt?: string;
        isDeleted?: boolean;
      };
      if (patch.conversationId === selectedConvId) {
        setMsgs((prev) =>
          prev.map((m) =>
            m.id === patch.id
              ? {
                  ...m,
                  body: patch.body ?? m.body,
                  editedAt: patch.editedAt ?? m.editedAt,
                  isDeleted: patch.isDeleted ?? m.isDeleted,
                  attachments: patch.isDeleted ? [] : m.attachments,
                }
              : m,
          ),
        );
      }
    } else if (type === 'message:reaction') {
      const payload = data as {
        messageId: number;
        conversationId: number;
        reactions: Array<{ emoji: string; count: number; userIds: number[] }>;
      };
      if (payload.conversationId === selectedConvId) {
        setMsgs((prev) =>
          prev.map((m) =>
            m.id === payload.messageId
              ? {
                  ...m,
                  reactions: payload.reactions.map((r) => ({
                    ...r,
                    reactedByMe: currentUserId ? r.userIds.includes(currentUserId) : false,
                  })),
                }
              : m,
          ),
        );
      }
    } else if (type === 'message:receipt') {
      const rec = data as {
        conversationId: number;
        userId: number;
        status: 'DELIVERED' | 'SEEN';
        upToMessageId: number;
      };
      if (rec.conversationId === selectedConvId && rec.userId !== currentUserId) {
        setMsgs((prev) =>
          prev.map((m) =>
            m.senderUserId === currentUserId && m.id <= rec.upToMessageId
              ? {
                  ...m,
                  deliveryStatus: 'SEEN',
                  seenByUserIds: m.seenByUserIds.includes(rec.userId)
                    ? m.seenByUserIds
                    : [...m.seenByUserIds, rec.userId],
                }
              : m,
          ),
        );
      }
    } else if (type === 'typing:update') {
      const tp = data as { conversationId: number; userId: number; isTyping: boolean };
      setTypingByConv((prev) => {
        const current = new Set(prev[tp.conversationId] ?? []);
        if (tp.isTyping) current.add(tp.userId);
        else current.delete(tp.userId);
        return { ...prev, [tp.conversationId]: Array.from(current) };
      });
    } else if (type === 'presence:update') {
      const pr = data as { userId: number; isOnline: boolean; lastActiveAt: string };
      setInbox((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          activeNow: prev.activeNow.map((u) =>
            u.userId === pr.userId ? { ...u, isOnline: pr.isOnline, lastActiveAt: pr.lastActiveAt } : u,
          ),
          conversations: prev.conversations.map((c) => ({
            ...c,
            isOnline:
              !c.isGroup && c.peerUserId === pr.userId
                ? pr.isOnline
                : c.members.some((m) =>
                    m.userId === pr.userId ? pr.isOnline : m.userId !== currentUserId && m.isOnline,
                  ),
            lastActiveAt: !c.isGroup && c.peerUserId === pr.userId ? pr.lastActiveAt : c.lastActiveAt,
            members: c.members.map((m) =>
              m.userId === pr.userId
                ? { ...m, isOnline: pr.isOnline, lastActiveAt: pr.lastActiveAt }
                : m,
            ),
          })),
        };
      });
    } else if (type === 'conversation:updated' || conversationId) {
      void loadInbox();
      if (conversationId && conversationId === selectedConvId) {
        void loadMessages(conversationId);
      }
    }
  }, [realtimeEvent]);

  // Search users inside New Message / New Group / Add Member modals
  useEffect(() => {
    if (!newChatModalOpen && !newGroupModalOpen && !addMemberModalOpen) return;
    let active = true;
    void apiRequest<MessengerUserSearchResult[]>(
      `/messenger/users/search?q=${encodeURIComponent(userSearchQuery)}`,
      { actor: activeActor, locale },
    )
      .then((rows) => {
        if (active) setUserSearchResults(rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [newChatModalOpen, newGroupModalOpen, addMemberModalOpen, userSearchQuery]);

  const handleOpenDirectChat = async (targetUserId: number) => {
    if (!isSignedIn) return onRequireSignIn();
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
      setNewChatModalOpen(false);
      setTab('all');
      setSelectedConvId(res.conversationId);
      setMobileThreadOpen(true);
      await loadInbox();
      if (res.routing === 'MESSAGE_REQUEST') {
        onToast('Started chat as a Message Request (awaiting recipient acceptance).');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to start chat', 'error');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    if (!groupTitleInput.trim() || selectedGroupMemberIds.length === 0) {
      onToast('Enter a group name and select at least one member.', 'error');
      return;
    }
    try {
      const res = await apiRequest<{ conversationId: number }>('/messenger/conversations/group', {
        method: 'POST',
        body: {
          title: groupTitleInput.trim(),
          avatarUrl: groupAvatarInput,
          memberUserIds: selectedGroupMemberIds,
        },
        actor: activeActor,
        locale,
      });
      setNewGroupModalOpen(false);
      setGroupTitleInput('');
      setGroupAvatarInput('');
      setSelectedGroupMemberIds([]);
      setTab('all');
      setSelectedConvId(res.conversationId);
      setMobileThreadOpen(true);
      await loadInbox();
      onToast('Group created.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Group creation failed', 'error');
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingFiles(true);
    try {
      const uploaded: MessengerAttachment[] = [];
      for (const f of Array.from(files).slice(0, 4)) {
        const res = await uploadMessengerFile(f, {
          fileName: f.name,
          mimeType: f.type,
        });
        uploaded.push(res);
      }
      setStagedAttachments((prev) => [...prev, ...uploaded].slice(0, 6));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const startVoiceRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onToast('Voice recording is not supported in this browser.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/ogg';
      const recorder = new MediaRecorder(stream, { mimeType });
      recordChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        const durationMs = Math.max(500, Date.now() - recordStartRef.current);
        const blob = new Blob(recordChunksRef.current, { type: mimeType });
        if (blob.size > 0) {
          setUploadingFiles(true);
          try {
            const uploaded = await uploadMessengerFile(blob, {
              fileName: `voice-${Date.now()}.${mimeType.includes('ogg') ? 'ogg' : 'webm'}`,
              mimeType,
              durationMs,
              isVoice: true,
            });
            setStagedAttachments((prev) => [...prev, uploaded]);
          } catch (err) {
            onToast(err instanceof Error ? err.message : 'Voice upload failed', 'error');
          } finally {
            setUploadingFiles(false);
          }
        }
        setIsRecording(false);
        setRecordingMs(0);
      };
      recordStartRef.current = Date.now();
      recorder.start();
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      recordTimerRef.current = setInterval(() => {
        setRecordingMs(Date.now() - recordStartRef.current);
      }, 250);
    } catch {
      onToast('Microphone permission denied or unavailable.', 'error');
    }
  };

  const stopVoiceRecording = () => {
    mediaRecorderRef.current?.stop();
  };

  const emitTyping = (isTyping: boolean) => {
    if (!selectedConvId) return;
    onSendWsFrame({
      type: isTyping ? 'typing:start' : 'typing:stop',
      conversationId: selectedConvId,
    });
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    emitTyping(true);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => emitTyping(false), 1800);
  };

  const handleSendOrSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) return onRequireSignIn();
    if (!selectedConvId) return;

    if (editingMsg) {
      if (!draft.trim()) return;
      try {
        await apiRequest(`/messenger/messages/${editingMsg.id}`, {
          method: 'PATCH',
          body: { body: draft.trim() },
          actor: activeActor,
          locale,
        });
        setEditingMsg(null);
        setDraft('');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to edit message', 'error');
      }
      return;
    }

    if (!draft.trim() && stagedAttachments.length === 0) return;
    setSending(true);
    emitTyping(false);
    try {
      const created = await apiRequest<MessengerMessage>(
        `/messenger/conversations/${selectedConvId}/messages`,
        {
          method: 'POST',
          body: {
            body: draft.trim(),
            sourceLocale: locale,
            messageType: stagedAttachments[0]?.attachmentType ?? 'TEXT',
            replyToMessageId: replyTarget?.id ?? null,
            attachments: stagedAttachments,
          },
          actor: activeActor,
          locale,
        },
      );
      setMsgs((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      setDraft('');
      setStagedAttachments([]);
      setReplyTarget(null);
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
      void loadInbox();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Message send failed', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleReact = async (messageId: number, emoji: string) => {
    setActiveReactionMsgId(null);
    try {
      await apiRequest(`/messenger/messages/${messageId}/react`, {
        method: 'POST',
        body: { emoji },
        actor: activeActor,
        locale,
      });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reaction failed', 'error');
    }
  };

  const handleDeleteMessage = async (messageId: number, scope: 'everyone' | 'me') => {
    try {
      await apiRequest(`/messenger/messages/${messageId}?scope=${scope}`, {
        method: 'DELETE',
        actor: activeActor,
        locale,
      });
      if (scope === 'me') {
        setMsgs((prev) => prev.filter((m) => m.id !== messageId));
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  const handleForwardTo = async (targetConversationId: number) => {
    if (!forwardMsg || !selectedConvId) return;
    try {
      await apiRequest(`/messenger/conversations/${selectedConvId}/forward`, {
        method: 'POST',
        body: { messageId: forwardMsg.id, targetConversationId },
        actor: activeActor,
        locale,
      });
      setForwardMsg(null);
      onToast('Message forwarded.');
      void loadInbox();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Forward failed', 'error');
    }
  };

  const handleConvFlag = async (
    convId: number,
    patch: { isPinned?: boolean; isMuted?: boolean; isArchived?: boolean },
  ) => {
    setConvMenuId(null);
    try {
      await apiRequest(`/messenger/conversations/${convId}`, {
        method: 'PATCH',
        body: patch,
        actor: activeActor,
        locale,
      });
      await loadInbox();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed', 'error');
    }
  };

  const handleDeleteConv = async (convId: number) => {
    setConvMenuId(null);
    try {
      await apiRequest(`/messenger/conversations/${convId}`, {
        method: 'DELETE',
        actor: activeActor,
        locale,
      });
      if (selectedConvId === convId) {
        setSelectedConvId(0);
        setMsgs([]);
        setMobileThreadOpen(false);
      }
      await loadInbox();
      onToast('Conversation deleted from your inbox.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete conversation failed', 'error');
    }
  };

  const handleRespondRequest = async (
    requestId: number,
    action: 'ACCEPT' | 'DECLINE' | 'BLOCK',
  ) => {
    try {
      await apiRequest(`/messenger/requests/${requestId}/respond`, {
        method: 'POST',
        body: { action },
        actor: activeActor,
        locale,
      });
      if (action === 'ACCEPT') {
        setTab('all');
        onToast('Message request accepted.');
      } else {
        setSelectedConvId(0);
        setMobileThreadOpen(false);
        onToast(action === 'BLOCK' ? 'Sender blocked.' : 'Message request declined.');
      }
      await loadInbox();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Request action failed', 'error');
    }
  };

  const handleTranslateMsg = async (msg: MessengerMessage) => {
    if (translatedMsgs[msg.id]) {
      setTranslatedMsgs((prev) => {
        const copy = { ...prev };
        delete copy[msg.id];
        return copy;
      });
      return;
    }
    try {
      const target = msg.sourceLocale === 'bn' ? 'en' : 'bn';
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

  const handleSavePrivacy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/messenger/privacy', {
        method: 'PATCH',
        body: privacyDraft,
        actor: activeActor,
        locale,
      });
      setPrivacyModalOpen(false);
      await loadInbox();
      onToast('Messaging privacy & notification preferences saved.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const handleSaveGroupTitle = async () => {
    if (!activeConv || !groupTitleDraft.trim()) return;
    try {
      await apiRequest(`/messenger/conversations/${activeConv.id}`, {
        method: 'PATCH',
        body: { title: groupTitleDraft.trim() },
        actor: activeActor,
        locale,
      });
      setEditingGroupName(false);
      await loadInbox();
      onToast('Group name updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Rename failed', 'error');
    }
  };

  const handleGroupPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeConv) return;
    try {
      const uploaded = await uploadMessengerFile(file, {
        fileName: file.name,
        mimeType: file.type,
      });
      await apiRequest(`/messenger/conversations/${activeConv.id}`, {
        method: 'PATCH',
        body: { avatarUrl: uploaded.url },
        actor: activeActor,
        locale,
      });
      await loadInbox();
      onToast('Group photo updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Group photo update failed', 'error');
    }
  };

  const handleReportTarget = async (targetType: 'MESSAGE' | 'USER', targetId: number) => {
    try {
      await apiRequest('/messenger/report', {
        method: 'POST',
        body: { targetType, targetId, reason: 'Reported via SOMAJ Messenger safety control' },
        actor: activeActor,
        locale,
      });
      onToast('Submitted to SOMAJ Trust & Safety team.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Report failed', 'error');
    }
  };

  const handleBlockUser = async (targetUserId: number) => {
    try {
      await apiRequest(`/profiles/safety/${targetUserId}`, {
        method: 'POST',
        body: { relationType: 'BLOCKED' },
        actor: activeActor,
        locale,
      });
      setSelectedConvId(0);
      setMobileThreadOpen(false);
      await loadInbox();
      onToast('User blocked.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Block failed', 'error');
    }
  };

  if (!isSignedIn) {
    return (
      <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl p-10 text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-full bg-[#2563EB]/10 text-[#2563EB] flex items-center justify-center">
          <MessageSquarePlus className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-bold text-[#102A43] dark:text-white">
          {locale === 'bn' ? 'সমাজ মেসেঞ্জার' : 'SOMAJ Messenger'}
        </h1>
        <p className="text-sm text-[#526077] dark:text-[#9FB3C8] max-w-md mx-auto">
          Sign in to send real-time direct messages, create community groups, share media & voice notes, and manage message requests.
        </p>
        <button
          type="button"
          onClick={onRequireSignIn}
          className="px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700"
        >
          {locale === 'bn' ? 'সাইন ইন করুন' : 'Sign In to Open Messenger'}
        </button>
      </div>
    );
  }

  const typingUserIds = selectedConvId ? typingByConv[selectedConvId] ?? [] : [];
  const typingNames =
    activeConv?.members
      .filter((m) => typingUserIds.includes(m.userId) && m.userId !== currentUserId)
      .map((m) => m.displayName) ?? [];

  return (
    <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl overflow-hidden flex h-[calc(100vh-8.5rem)] min-h-[560px]">
      {/* COLUMN 1: CONVERSATIONS SIDEBAR */}
      <aside
        className={`${
          mobileThreadOpen ? 'hidden lg:flex' : 'flex'
        } flex-col w-full lg:w-80 shrink-0 border-r border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]`}
      >
        {/* Sidebar Header */}
        <div className="p-4 border-b border-slate-100 dark:border-[#243B53] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-xl font-bold text-[#102A43] dark:text-white">
              {locale === 'bn' ? 'মেসেঞ্জার' : 'Chats'}
            </h1>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(true)}
                title="Messaging privacy & notifications"
                aria-label="Messaging privacy settings"
                className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-[#163452] text-[#526077] dark:text-[#9FB3C8]"
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserSearchQuery('');
                  setNewGroupModalOpen(true);
                }}
                title="Create group"
                aria-label="Create group chat"
                className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-[#163452] text-[#526077] dark:text-[#9FB3C8]"
              >
                <Users className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserSearchQuery('');
                  setNewChatModalOpen(true);
                }}
                title="New message"
                aria-label="New message"
                className="p-2 rounded-full bg-[#2563EB]/10 text-[#2563EB] hover:bg-[#2563EB]/20"
              >
                <MessageSquarePlus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Search conversations */}
          <div className="relative">
            <Search className="w-4 h-4 text-[#526077] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={sidebarQuery}
              onChange={(e) => setSidebarQuery(e.target.value)}
              placeholder={locale === 'bn' ? 'মেসেজ বা মানুষ খুঁজুন...' : 'Search Messenger...'}
              className="w-full pl-9 pr-3 py-2 text-sm rounded-full bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          {/* Inbox Filter Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto text-xs font-semibold">
            {(
              [
                { id: 'all', label: 'All' },
                {
                  id: 'unread',
                  label:
                    inbox && inbox.unreadTotal > 0 ? `Unread (${inbox.unreadTotal})` : 'Unread',
                },
                {
                  id: 'requests',
                  label:
                    inbox && inbox.pendingRequestsCount > 0
                      ? `Requests (${inbox.pendingRequestsCount})`
                      : 'Requests',
                },
                { id: 'archived', label: 'Archived' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-2.5 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  tab === t.id
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Active Now Strip */}
        {inbox && inbox.activeNow.length > 0 && (
          <div className="px-4 py-3 border-b border-slate-100 dark:border-[#243B53]">
            <div className="text-[11px] font-semibold text-[#526077] dark:text-[#9FB3C8] mb-2">
              {locale === 'bn' ? 'এখন সক্রিয়' : 'Active Now'}
            </div>
            <div className="flex items-center gap-3 overflow-x-auto pb-1">
              {inbox.activeNow.map((person) => (
                <button
                  key={person.userId}
                  type="button"
                  onClick={() => void handleOpenDirectChat(person.userId)}
                  className="flex flex-col items-center gap-1 w-14 shrink-0 group"
                >
                  <AvatarCircle
                    name={person.displayName}
                    src={person.avatarUrl}
                    isOnline={person.isOnline}
                    size="md"
                  />
                  <span className="text-[11px] text-[#172B4D] dark:text-slate-200 truncate w-full text-center group-hover:text-[#2563EB]">
                    {person.displayName.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Conversations List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-[#243B53]/60">
          {loadingInbox ? (
            <div className="p-6 text-sm text-[#526077]">Loading conversations...</div>
          ) : !inbox || inbox.conversations.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-medium text-[#102A43] dark:text-white">
                No conversations in {tab}
              </p>
              <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">
                Tap a contact above or click New Message to start chatting.
              </p>
            </div>
          ) : (
            inbox.conversations.map((conv) => {
              const selected = conv.id === selectedConvId;
              return (
                <div
                  key={conv.id}
                  className={`relative group flex items-center gap-3 px-3.5 py-3 transition-colors ${
                    selected
                      ? 'bg-[#2563EB]/10 dark:bg-[#2563EB]/20'
                      : 'hover:bg-slate-50 dark:hover:bg-[#163452]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedConvId(conv.id);
                      setMobileThreadOpen(true);
                    }}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left"
                  >
                    <AvatarCircle
                      name={conv.title}
                      src={conv.avatarUrl}
                      isOnline={conv.isOnline}
                      isGroup={conv.isGroup}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-sm truncate ${
                            conv.unreadCount > 0
                              ? 'font-bold text-[#102A43] dark:text-white'
                              : 'font-semibold text-[#172B4D] dark:text-slate-100'
                          }`}
                        >
                          {conv.title}
                        </span>
                        <span className="text-[11px] font-mono-tabular text-[#526077] dark:text-[#9FB3C8] shrink-0">
                          {formatConversationTime(conv.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span
                          className={`text-xs truncate ${
                            conv.unreadCount > 0
                              ? 'font-semibold text-[#102A43] dark:text-white'
                              : 'text-[#526077] dark:text-[#9FB3C8]'
                          }`}
                        >
                          {conv.lastMessagePreview}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          {conv.isPinned && <Pin className="w-3 h-3 text-[#2563EB]" />}
                          {conv.isMuted && <VolumeX className="w-3 h-3 text-[#526077]" />}
                          {conv.unreadCount > 0 && (
                            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#2563EB] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                              {conv.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>

                  {/* Quick conversation actions menu */}
                  <button
                    type="button"
                    data-dropdown-menu="messenger-conv"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConvMenuId((cur) => (cur === conv.id ? null : conv.id));
                    }}
                    aria-label="Conversation options"
                    className="p-1.5 rounded-full text-[#526077] hover:bg-slate-200 dark:hover:bg-[#243B53] opacity-70 group-hover:opacity-100 shrink-0"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>

                  {convMenuId === conv.id && (
                    <div
                      data-dropdown-menu="messenger-conv"
                      className="absolute right-3 top-11 z-30 w-44 bg-white dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] rounded-xl shadow-lg py-1 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => void handleConvFlag(conv.id, { isPinned: !conv.isPinned })}
                        className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                      >
                        <Pin className="w-3.5 h-3.5" />
                        {conv.isPinned ? 'Unpin chat' : 'Pin to top'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleConvFlag(conv.id, { isMuted: !conv.isMuted })}
                        className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                      >
                        {conv.isMuted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                        {conv.isMuted ? 'Unmute notifications' : 'Mute notifications'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleConvFlag(conv.id, { isArchived: !conv.isArchived })}
                        className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#163452]"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        {conv.isArchived ? 'Unarchive chat' : 'Archive chat'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteConv(conv.id)}
                        className="w-full px-3 py-2 text-left flex items-center gap-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete chat
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* COLUMN 2: ACTIVE CONVERSATION */}
      <section
        className={`${
          mobileThreadOpen ? 'flex' : 'hidden lg:flex'
        } flex-1 min-w-0 flex-col bg-[#F8FAFC] dark:bg-[#0B192C]`}
      >
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <MessageSquarePlus className="w-10 h-10 text-[#2563EB]" />
            <h2 className="text-lg font-bold text-[#102A43] dark:text-white">
              Select a conversation
            </h2>
            <p className="text-sm text-[#526077] dark:text-[#9FB3C8] max-w-sm">
              Pick an existing thread or click New Message to message anyone on SOMAJ.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <header className="px-4 py-3 bg-white dark:bg-[#102A43] border-b border-slate-200 dark:border-[#243B53] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileThreadOpen(false)}
                  aria-label="Back to conversations"
                  className="lg:hidden p-2 -ml-2 rounded-full hover:bg-slate-100 dark:hover:bg-[#163452]"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <AvatarCircle
                  name={activeConv.title}
                  src={activeConv.avatarUrl}
                  isOnline={activeConv.isOnline}
                  isGroup={activeConv.isGroup}
                />
                <div className="min-w-0">
                  <div className="font-bold text-sm text-[#102A43] dark:text-white truncate">
                    {activeConv.title}
                  </div>
                  <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                    {activeConv.isGroup
                      ? `${activeConv.members.length} members · ${
                          activeConv.members.filter((m) => m.isOnline).length
                        } online`
                      : formatLastActive(activeConv.lastActiveAt, activeConv.isOnline)}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setThreadSearchOpen((v) => !v);
                    if (threadSearchOpen) {
                      setThreadSearchQuery('');
                      void loadMessages(activeConv.id);
                    }
                  }}
                  title="Search in conversation"
                  aria-label="Search in conversation"
                  className={`p-2 rounded-full transition-colors ${
                    threadSearchOpen
                      ? 'bg-[#2563EB]/10 text-[#2563EB]'
                      : 'text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452]'
                  }`}
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowInfoPanel((v) => !v)}
                  title="Conversation information"
                  aria-label="Toggle conversation details"
                  className={`p-2 rounded-full transition-colors ${
                    showInfoPanel
                      ? 'bg-[#2563EB]/10 text-[#2563EB]'
                      : 'text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452]'
                  }`}
                >
                  <Info className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* In-conversation Search Bar */}
            {threadSearchOpen && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadMessages(activeConv.id, { searchQ: threadSearchQuery });
                }}
                className="px-4 py-2 bg-white dark:bg-[#102A43] border-b border-slate-200 dark:border-[#243B53] flex items-center gap-2"
              >
                <input
                  value={threadSearchQuery}
                  onChange={(e) => setThreadSearchQuery(e.target.value)}
                  placeholder="Search messages in this chat..."
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                >
                  Find
                </button>
                {threadSearchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setThreadSearchQuery('');
                      void loadMessages(activeConv.id);
                    }}
                    className="px-2 py-1.5 text-xs text-[#526077]"
                  >
                    Clear
                  </button>
                )}
              </form>
            )}

            {/* Message Request Banner */}
            {activeConv.messageRequest?.status === 'PENDING' && (
              <div className="px-4 py-3 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[#102A43] dark:text-amber-100">
                  {activeConv.messageRequest.isIncoming ? (
                    <>
                      <span className="font-bold">{activeConv.title}</span> isn&apos;t in your accepted connections yet. Accept to move this chat to your inbox.
                    </>
                  ) : (
                    <>Message request pending acceptance by {activeConv.title}.</>
                  )}
                </div>
                {activeConv.messageRequest.isIncoming && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRespondRequest(activeConv.messageRequest!.id, 'ACCEPT')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRespondRequest(activeConv.messageRequest!.id, 'DECLINE')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-[#243B53]"
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRespondRequest(activeConv.messageRequest!.id, 'BLOCK')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg text-red-600 border border-red-200"
                    >
                      Block
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Messages Scroll Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {hasMoreMsgs && (
                <div className="text-center">
                  <button
                    type="button"
                    disabled={loadingMsgs}
                    onClick={() =>
                      msgs[0] && void loadMessages(activeConv.id, { beforeId: msgs[0].id })
                    }
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                  >
                    {loadingMsgs ? 'Loading...' : 'Load older messages'}
                  </button>
                </div>
              )}

              {msgs.length === 0 && !loadingMsgs ? (
                <div className="py-16 text-center text-xs text-[#526077] dark:text-[#9FB3C8]">
                  No messages yet. Say hello to start the conversation.
                </div>
              ) : (
                msgs.map((m, idx) => {
                  if (m.messageType === 'SYSTEM') {
                    return (
                      <div
                        key={m.id}
                        className="text-center text-[11px] text-[#526077] dark:text-[#9FB3C8] py-1"
                      >
                        {m.body}
                      </div>
                    );
                  }

                  const isMine = m.senderUserId === currentUserId;
                  const isLatestMine =
                    isMine &&
                    msgs.slice(idx + 1).every((next) => next.senderUserId !== currentUserId);
                  const translated = translatedMsgs[m.id];

                  return (
                    <div
                      key={m.id}
                      className={`group flex items-end gap-2 ${
                        isMine ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {!isMine && (
                        <AvatarCircle
                          name={m.senderName}
                          src={m.senderAvatarUrl}
                          size="sm"
                        />
                      )}

                      <div className={`max-w-[78%] sm:max-w-[68%] flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                        {!isMine && activeConv.isGroup && (
                          <span className="text-[11px] font-medium text-[#526077] dark:text-[#9FB3C8] ml-1 mb-0.5">
                            {m.senderName}
                          </span>
                        )}

                        <div className="flex items-center gap-1.5">
                          {/* Actions on left for outgoing */}
                          {isMine && !m.isDeleted && (
                            <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveReactionMsgId((cur) => (cur === m.id ? null : m.id))
                                }
                                title="React"
                                className="p-1 rounded-full hover:bg-slate-200 dark:hover:bg-[#163452] text-[#526077]"
                              >
                                <Smile className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setReplyTarget(m)}
                                title="Reply"
                                className="p-1 rounded-full hover:bg-slate-200 dark:hover:bg-[#163452] text-[#526077]"
                              >
                                <Reply className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setForwardMsg(m)}
                                title="Forward"
                                className="p-1 rounded-full hover:bg-slate-200 dark:hover:bg-[#163452] text-[#526077]"
                              >
                                <Forward className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsg(m);
                                  setDraft(m.body);
                                }}
                                title="Edit"
                                className="p-1 rounded-full hover:bg-slate-200 dark:hover:bg-[#163452] text-[#526077]"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteMessage(m.id, 'everyone')}
                                title="Delete for everyone"
                                className="p-1 rounded-full hover:bg-red-100 text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}

                          {/* Bubble */}
                          <div
                            className={`relative rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                              m.isDeleted
                                ? 'bg-slate-200/70 dark:bg-[#163452] text-[#526077] italic'
                                : isMine
                                ? 'bg-[#2563EB] text-white rounded-br-sm'
                                : 'bg-white dark:bg-[#102A43] text-[#172B4D] dark:text-slate-100 border border-slate-200 dark:border-[#243B53] rounded-bl-sm'
                            }`}
                          >
                            {m.forwardedFromSenderName && !m.isDeleted && (
                              <div
                                className={`text-[10px] mb-1 flex items-center gap-1 ${
                                  isMine ? 'text-blue-100' : 'text-[#526077] dark:text-[#9FB3C8]'
                                }`}
                              >
                                <Forward className="w-3 h-3" />
                                Forwarded from {m.forwardedFromSenderName}
                              </div>
                            )}

                            {m.replyTo && !m.isDeleted && (
                              <div
                                className={`mb-2 px-2.5 py-1.5 rounded-lg text-xs border-l-2 ${
                                  isMine
                                    ? 'bg-blue-700/60 border-blue-200 text-blue-50'
                                    : 'bg-[#F8FAFC] dark:bg-[#0B192C] border-[#12B8A6] text-[#526077] dark:text-[#9FB3C8]'
                                }`}
                              >
                                <div className="font-semibold">{m.replyTo.senderName}</div>
                                <div className="truncate">{m.replyTo.body || m.replyTo.messageType}</div>
                              </div>
                            )}

                            {m.isDeleted ? (
                              <span>Message deleted</span>
                            ) : (
                              <>
                                {/* Attachments */}
                                {m.attachments.length > 0 && (
                                  <div className="space-y-2 mb-1.5">
                                    {m.attachments.map((att, aIdx) =>
                                      att.attachmentType === 'IMAGE' ? (
                                        <button
                                          key={att.storageKey || aIdx}
                                          type="button"
                                          onClick={() => setLightboxUrl(att.url)}
                                          className="block rounded-xl overflow-hidden max-w-[260px]"
                                        >
                                          <img
                                            src={att.url}
                                            alt={att.fileName}
                                            className="w-full max-h-60 object-cover"
                                          />
                                        </button>
                                      ) : att.attachmentType === 'VIDEO' ? (
                                        <video
                                          key={att.storageKey || aIdx}
                                          src={att.url}
                                          controls
                                          className="rounded-xl max-w-[260px] max-h-52 bg-black"
                                        />
                                      ) : att.attachmentType === 'VOICE' ? (
                                        <div
                                          key={att.storageKey || aIdx}
                                          className="flex items-center gap-2 min-w-[210px]"
                                        >
                                          <audio src={att.url} controls className="h-8 max-w-[220px]" />
                                        </div>
                                      ) : (
                                        <a
                                          key={att.storageKey || aIdx}
                                          href={att.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border ${
                                            isMine
                                              ? 'bg-blue-700/50 border-blue-400/50 text-white'
                                              : 'bg-[#F8FAFC] dark:bg-[#0B192C] border-slate-200 dark:border-[#243B53]'
                                          }`}
                                        >
                                          <FileText className="w-4 h-4 shrink-0" />
                                          <div className="min-w-0 text-xs">
                                            <div className="font-semibold truncate">{att.fileName}</div>
                                            <div className="opacity-80">{formatFileSize(att.sizeBytes)}</div>
                                          </div>
                                        </a>
                                      ),
                                    )}
                                  </div>
                                )}

                                {(translated || m.body) && (
                                  <p className="whitespace-pre-wrap break-words">
                                    {translated ?? m.body}
                                  </p>
                                )}

                                <div
                                  className={`mt-1 flex items-center gap-1.5 text-[10px] ${
                                    isMine ? 'text-blue-100 justify-end' : 'text-[#526077] dark:text-[#9FB3C8]'
                                  }`}
                                >
                                  <span className="font-mono-tabular">{formatMsgTime(m.createdAt)}</span>
                                  {m.editedAt && <span>· edited</span>}
                                  {translated && <span>· translated</span>}
                                </div>
                              </>
                            )}
                          </div>

                          {/* Actions on right for incoming */}
                          {!isMine && !m.isDeleted && (
                            <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveReactionMsgId((cur) => (cur === m.id ? null : m.id))
                                }
                                title="React"
                                className="p-1 rounded-full hover:bg-slate-200 dark:hover:bg-[#163452] text-[#526077]"
                              >
                                <Smile className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setReplyTarget(m)}
                                title="Reply"
                                className="p-1 rounded-full hover:bg-slate-200 dark:hover:bg-[#163452] text-[#526077]"
                              >
                                <Reply className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setForwardMsg(m)}
                                title="Forward"
                                className="p-1 rounded-full hover:bg-slate-200 dark:hover:bg-[#163452] text-[#526077]"
                              >
                                <Forward className="w-3.5 h-3.5" />
                              </button>
                              {m.body && (
                                <button
                                  type="button"
                                  onClick={() => void handleTranslateMsg(m)}
                                  title="Translate with Global Language Bridge"
                                  className="p-1 rounded-full hover:bg-slate-200 dark:hover:bg-[#163452] text-[#12B8A6]"
                                >
                                  <Globe2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleDeleteMessage(m.id, 'me')}
                                title="Hide for me"
                                className="p-1 rounded-full hover:bg-slate-200 text-[#526077]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleReportTarget('MESSAGE', m.id)}
                                title="Report message"
                                className="p-1 rounded-full hover:bg-amber-100 text-amber-600"
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Quick Emoji Reaction Bar */}
                        {activeReactionMsgId === m.id && (
                          <div className="mt-1 flex items-center gap-1 bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-full px-2 py-1 shadow-md">
                            {QUICK_REACTIONS.map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => void handleReact(m.id, em)}
                                className="text-base hover:scale-125 transition-transform px-0.5"
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Existing Reactions */}
                        {m.reactions.length > 0 && !m.isDeleted && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {m.reactions.map((r) => (
                              <button
                                key={r.emoji}
                                type="button"
                                onClick={() => void handleReact(m.id, r.emoji)}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border ${
                                  r.reactedByMe
                                    ? 'bg-[#2563EB]/10 border-[#2563EB] text-[#2563EB] font-semibold'
                                    : 'bg-white dark:bg-[#102A43] border-slate-200 dark:border-[#243B53]'
                                }`}
                              >
                                <span>{r.emoji}</span>
                                <span className="tabular-nums">{r.count}</span>
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Read Receipt Indicator */}
                        {isLatestMine && !m.isDeleted && (
                          <div className="mt-1 flex items-center gap-1 text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                            {m.deliveryStatus === 'SEEN' ? (
                              <>
                                <CheckCheck className="w-3.5 h-3.5 text-[#2563EB]" />
                                <span>Seen</span>
                              </>
                            ) : m.deliveryStatus === 'DELIVERED' ? (
                              <>
                                <CheckCheck className="w-3.5 h-3.5" />
                                <span>Delivered</span>
                              </>
                            ) : (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Sent</span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              {/* Typing Indicator */}
              {typingNames.length > 0 && (
                <div className="flex items-center gap-2 text-xs text-[#526077] dark:text-[#9FB3C8] px-2">
                  <span className="inline-flex gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-bounce" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-bounce [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-bounce [animation-delay:300ms]" />
                  </span>
                  <span>{typingNames.join(', ')} is typing...</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Reply / Edit / Staged Attachments Banners */}
            {(replyTarget || editingMsg || stagedAttachments.length > 0) && (
              <div className="px-4 py-2 bg-white dark:bg-[#102A43] border-t border-slate-200 dark:border-[#243B53] space-y-2">
                {replyTarget && (
                  <div className="flex items-center justify-between gap-2 text-xs bg-[#F8FAFC] dark:bg-[#0B192C] px-3 py-2 rounded-lg border-l-2 border-[#2563EB]">
                    <div className="min-w-0">
                      <span className="font-semibold">Replying to {replyTarget.senderName}: </span>
                      <span className="text-[#526077] dark:text-[#9FB3C8] truncate">
                        {replyTarget.body || replyTarget.messageType}
                      </span>
                    </div>
                    <button type="button" onClick={() => setReplyTarget(null)}>
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {editingMsg && (
                  <div className="flex items-center justify-between gap-2 text-xs bg-amber-50 dark:bg-amber-950/30 px-3 py-2 rounded-lg border-l-2 border-amber-500">
                    <span>Editing your message</span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMsg(null);
                        setDraft('');
                      }}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {stagedAttachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {stagedAttachments.map((att) => (
                      <div
                        key={att.storageKey}
                        className="relative flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-xs"
                      >
                        {att.attachmentType === 'IMAGE' ? (
                          <img src={att.url} alt="" className="w-8 h-8 rounded object-cover" />
                        ) : att.attachmentType === 'VIDEO' ? (
                          <VideoIcon className="w-4 h-4 text-[#2563EB]" />
                        ) : att.attachmentType === 'VOICE' ? (
                          <Mic className="w-4 h-4 text-[#12B8A6]" />
                        ) : (
                          <FileText className="w-4 h-4 text-[#2563EB]" />
                        )}
                        <span className="max-w-[140px] truncate">{att.fileName}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setStagedAttachments((prev) =>
                              prev.filter((a) => a.storageKey !== att.storageKey),
                            )
                          }
                          className="text-red-500"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Message Composer */}
            <form
              onSubmit={handleSendOrSaveEdit}
              className="relative px-3 py-2.5 bg-white dark:bg-[#102A43] border-t border-slate-200 dark:border-[#243B53] flex items-center gap-2"
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*,video/mp4,video/webm,audio/*,.pdf,.doc,.docx,.txt,.csv,.zip"
                onChange={(e) => void handleUploadFiles(e.target.files)}
                className="hidden"
              />

              <button
                type="button"
                disabled={uploadingFiles}
                onClick={() => fileInputRef.current?.click()}
                title="Attach photo, video, or file"
                aria-label="Attach photo, video, or document"
                className="p-2 rounded-full text-[#2563EB] hover:bg-slate-100 dark:hover:bg-[#163452] shrink-0"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              {isRecording ? (
                <button
                  type="button"
                  onClick={stopVoiceRecording}
                  title="Stop & attach voice message"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-red-600 text-white text-xs font-semibold shrink-0"
                >
                  <Square className="w-3 h-3" />
                  <span className="tabular-nums">{Math.ceil(recordingMs / 1000)}s</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={uploadingFiles}
                  onClick={() => void startVoiceRecording()}
                  title="Record voice message"
                  aria-label="Record voice message"
                  className="p-2 rounded-full text-[#12B8A6] hover:bg-slate-100 dark:hover:bg-[#163452] shrink-0"
                >
                  <Mic className="w-4 h-4" />
                </button>
              )}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setEmojiPickerOpen((v) => !v)}
                  title="Insert emoji"
                  aria-label="Emoji picker"
                  className="p-2 rounded-full text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#163452] shrink-0"
                >
                  <Smile className="w-4 h-4" />
                </button>
                {emojiPickerOpen && (
                  <div className="absolute bottom-12 left-0 z-30 bg-white dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] rounded-xl p-2 shadow-lg grid grid-cols-6 gap-1 w-56">
                    {COMPOSER_EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          setDraft((d) => `${d}${em}`);
                          setEmojiPickerOpen(false);
                        }}
                        className="text-lg p-1 rounded hover:bg-slate-100 dark:hover:bg-[#163452]"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <input
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                placeholder={
                  uploadingFiles
                    ? 'Uploading attachment...'
                    : locale === 'bn'
                    ? 'একটি মেসেজ লিখুন...'
                    : 'Aa'
                }
                className="flex-1 min-w-0 px-4 py-2 text-sm rounded-full bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] focus:outline-none focus:border-[#2563EB]"
              />

              <button
                type="submit"
                disabled={sending || uploadingFiles}
                aria-label="Send message"
                className="p-2.5 rounded-full bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-50 shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}
      </section>

      {/* COLUMN 3: CONVERSATION INFO PANEL (Desktop Panel / Mobile Drawer) */}
      {activeConv && showInfoPanel && (
        <aside className="fixed inset-0 z-40 lg:static flex flex-col w-full lg:w-72 shrink-0 border-l border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] overflow-y-auto p-4 space-y-5">
          <div className="flex lg:hidden items-center justify-between pb-2 border-b border-slate-100 dark:border-[#243B53]">
            <span className="text-sm font-bold">Conversation Info</span>
            <button
              type="button"
              onClick={() => setShowInfoPanel(false)}
              className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-[#163452]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {/* Header summary */}
          <div className="flex flex-col items-center text-center space-y-2 pt-2">
            <AvatarCircle
              name={activeConv.title}
              src={activeConv.avatarUrl}
              isOnline={activeConv.isOnline}
              isGroup={activeConv.isGroup}
              size="lg"
            />
            {editingGroupName ? (
              <div className="flex items-center gap-1.5 w-full">
                <input
                  value={groupTitleDraft}
                  onChange={(e) => setGroupTitleDraft(e.target.value)}
                  className="flex-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveGroupTitle()}
                  className="px-2 py-1 text-xs font-semibold rounded-lg bg-[#2563EB] text-white"
                >
                  Save
                </button>
              </div>
            ) : (
              <div className="font-bold text-base text-[#102A43] dark:text-white">
                {activeConv.title}
              </div>
            )}
            <div className="text-xs text-[#526077] dark:text-[#9FB3C8]">
              {activeConv.isGroup
                ? `${activeConv.members.length} group members`
                : formatLastActive(activeConv.lastActiveAt, activeConv.isOnline)}
            </div>

            {!activeConv.isGroup && activeConv.peerUserId && (
              <button
                type="button"
                onClick={() => onOpenProfile('PERSONAL', activeConv.peerUserId!)}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
              >
                View Profile
              </button>
            )}
          </div>

          {/* Quick Actions */}
          <div className="grid grid-cols-3 gap-2 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => void handleConvFlag(activeConv.id, { isPinned: !activeConv.isPinned })}
              className="flex flex-col items-center gap-1 p-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] hover:bg-slate-100"
            >
              <Pin className="w-4 h-4 text-[#2563EB]" />
              <span>{activeConv.isPinned ? 'Unpin' : 'Pin'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleConvFlag(activeConv.id, { isMuted: !activeConv.isMuted })}
              className="flex flex-col items-center gap-1 p-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] hover:bg-slate-100"
            >
              {activeConv.isMuted ? (
                <Volume2 className="w-4 h-4 text-[#12B8A6]" />
              ) : (
                <VolumeX className="w-4 h-4 text-[#526077]" />
              )}
              <span>{activeConv.isMuted ? 'Unmute' : 'Mute'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleConvFlag(activeConv.id, { isArchived: !activeConv.isArchived })}
              className="flex flex-col items-center gap-1 p-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] hover:bg-slate-100"
            >
              <Archive className="w-4 h-4 text-[#526077]" />
              <span>{activeConv.isArchived ? 'Unarchive' : 'Archive'}</span>
            </button>
          </div>

          {/* Group Admin Controls & Members */}
          {activeConv.isGroup && (
            <div className="space-y-3 border-t border-slate-100 dark:border-[#243B53] pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  Group Members ({activeConv.members.length})
                </span>
                {activeConv.myRole === 'ADMIN' && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserSearchQuery('');
                      setAddMemberModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Add
                  </button>
                )}
              </div>

              {activeConv.myRole === 'ADMIN' && (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setGroupTitleDraft(activeConv.title);
                      setEditingGroupName((v) => !v);
                    }}
                    className="flex-1 py-1.5 px-2 rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB]"
                  >
                    Rename Group
                  </button>
                  <label className="flex-1 py-1.5 px-2 rounded-lg border border-slate-200 dark:border-[#243B53] hover:border-[#2563EB] text-center cursor-pointer">
                    Group Photo
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleGroupPhotoUpload(e)}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              <div className="space-y-2 max-h-52 overflow-y-auto">
                {activeConv.members.map((mem) => (
                  <div key={mem.userId} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <AvatarCircle
                        name={mem.displayName}
                        src={mem.avatarUrl}
                        isOnline={mem.isOnline}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold truncate flex items-center gap-1">
                          <span>{mem.displayName}</span>
                          {mem.role === 'ADMIN' && (
                            <Crown className="w-3 h-3 text-amber-500 shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8] truncate">
                          @{mem.handle}
                        </div>
                      </div>
                    </div>

                    {activeConv.myRole === 'ADMIN' && mem.userId !== currentUserId && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title={mem.role === 'ADMIN' ? 'Demote to member' : 'Make admin'}
                          onClick={async () => {
                            await apiRequest(
                              `/messenger/conversations/${activeConv.id}/members/${mem.userId}`,
                              {
                                method: 'PATCH',
                                body: { role: mem.role === 'ADMIN' ? 'MEMBER' : 'ADMIN' },
                                actor: activeActor,
                                locale,
                              },
                            );
                            await loadInbox();
                          }}
                          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#163452]"
                        >
                          <Crown className="w-3.5 h-3.5 text-amber-600" />
                        </button>
                        <button
                          type="button"
                          title="Remove from group"
                          onClick={async () => {
                            await apiRequest(
                              `/messenger/conversations/${activeConv.id}/members/${mem.userId}`,
                              { method: 'DELETE', actor: activeActor, locale },
                            );
                            await loadInbox();
                          }}
                          className="p-1 rounded hover:bg-red-50 text-red-600"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Shared Media & Files */}
          <div className="space-y-2 border-t border-slate-100 dark:border-[#243B53] pt-4">
            <div className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
              Shared Media & Files ({sharedMedia.length})
            </div>
            {sharedMedia.length === 0 ? (
              <p className="text-xs text-[#526077] dark:text-[#9FB3C8]">No media shared yet.</p>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {sharedMedia.slice(0, 9).map((item) =>
                  item.attachmentType === 'IMAGE' ? (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setLightboxUrl(item.url)}
                      className="aspect-square rounded-lg overflow-hidden border border-slate-200 dark:border-[#243B53]"
                    >
                      <img src={item.url} alt={item.fileName} className="w-full h-full object-cover" />
                    </button>
                  ) : (
                    <a
                      key={item.id}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={item.fileName}
                      className="aspect-square rounded-lg border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] flex flex-col items-center justify-center p-1 text-[10px] text-center"
                    >
                      <FileText className="w-4 h-4 text-[#2563EB] mb-1" />
                      <span className="truncate w-full">{item.fileName}</span>
                    </a>
                  ),
                )}
              </div>
            )}
          </div>

          {/* Safety & Danger Zone */}
          <div className="space-y-1.5 border-t border-slate-100 dark:border-[#243B53] pt-4 text-xs">
            {!activeConv.isGroup && activeConv.peerUserId && (
              <>
                <button
                  type="button"
                  onClick={() => void handleBlockUser(activeConv.peerUserId!)}
                  className="w-full py-2 px-3 rounded-lg text-left flex items-center gap-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <Ban className="w-3.5 h-3.5" />
                  Block {activeConv.title}
                </button>
                <button
                  type="button"
                  onClick={() => void handleReportTarget('USER', activeConv.peerUserId!)}
                  className="w-full py-2 px-3 rounded-lg text-left flex items-center gap-2 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Report User
                </button>
              </>
            )}
            {activeConv.isGroup && (
              <button
                type="button"
                onClick={async () => {
                  await apiRequest(`/messenger/conversations/${activeConv.id}/leave`, {
                    method: 'POST',
                    actor: activeActor,
                    locale,
                  });
                  setSelectedConvId(0);
                  setMobileThreadOpen(false);
                  await loadInbox();
                  onToast('Left group.');
                }}
                className="w-full py-2 px-3 rounded-lg text-left flex items-center gap-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                <LogOut className="w-3.5 h-3.5" />
                Leave Group
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleDeleteConv(activeConv.id)}
              className="w-full py-2 px-3 rounded-lg text-left flex items-center gap-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Chat from Inbox
            </button>
          </div>
        </aside>
      )}

      {/* MODAL: NEW MESSAGE */}
      {newChatModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#102A43] rounded-2xl border border-slate-200 dark:border-[#243B53] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">New Message</h3>
              <button type="button" onClick={() => setNewChatModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              value={userSearchQuery}
              onChange={(e) => setUserSearchQuery(e.target.value)}
              placeholder="Search SOMAJ members by name or @handle..."
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
            />
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-[#243B53]">
              {userSearchResults.map((u) => (
                <button
                  key={u.userId}
                  type="button"
                  onClick={() => void handleOpenDirectChat(u.userId)}
                  className="w-full py-2.5 px-2 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#163452] rounded-lg"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <AvatarCircle
                      name={u.displayName}
                      src={u.avatarUrl}
                      isOnline={u.isOnline}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">{u.displayName}</div>
                      <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                        @{u.handle} {u.isConnected ? '· Connected' : '· Message Request'}
                      </div>
                    </div>
                  </div>
                  {u.isConnected && <UserCheck className="w-4 h-4 text-[#12B8A6] shrink-0" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CREATE GROUP */}
      {newGroupModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateGroup}
            className="w-full max-w-md bg-white dark:bg-[#102A43] rounded-2xl border border-slate-200 dark:border-[#243B53] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Create Group Chat</h3>
              <button type="button" onClick={() => setNewGroupModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#526077]">Group Name</label>
              <input
                value={groupTitleInput}
                onChange={(e) => setGroupTitleInput(e.target.value)}
                required
                placeholder="e.g. Dhaka Civic Flood Volunteers"
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              />
            </div>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#243B53] cursor-pointer">
                <ImagePlus className="w-4 h-4 text-[#2563EB]" />
                {groupAvatarInput ? 'Change Group Photo' : 'Optional Group Photo'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const up = await uploadMessengerFile(f, { fileName: f.name, mimeType: f.type });
                    setGroupAvatarInput(up.url);
                  }}
                />
              </label>
              {groupAvatarInput && (
                <img src={groupAvatarInput} alt="" className="w-9 h-9 rounded-full object-cover" />
              )}
            </div>
            <div className="space-y-2">
              <input
                value={userSearchQuery}
                onChange={(e) => setUserSearchQuery(e.target.value)}
                placeholder="Search members to add..."
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              />
              <div className="max-h-48 overflow-y-auto space-y-1">
                {userSearchResults.map((u) => {
                  const checked = selectedGroupMemberIds.includes(u.userId);
                  return (
                    <label
                      key={u.userId}
                      className="flex items-center justify-between p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-[#163452] cursor-pointer text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <AvatarCircle name={u.displayName} src={u.avatarUrl} size="sm" />
                        <div>
                          <div className="font-semibold">{u.displayName}</div>
                          <div className="text-[#526077]">@{u.handle}</div>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedGroupMemberIds((prev) =>
                            checked ? prev.filter((id) => id !== u.userId) : [...prev, u.userId],
                          )
                        }
                      />
                    </label>
                  );
                })}
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700"
            >
              Create Group ({selectedGroupMemberIds.length} selected)
            </button>
          </form>
        </div>
      )}

      {/* MODAL: ADD MEMBER TO GROUP */}
      {addMemberModalOpen && activeConv && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#102A43] rounded-2xl border border-slate-200 dark:border-[#243B53] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Add Member to {activeConv.title}</h3>
              <button type="button" onClick={() => setAddMemberModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <input
              value={userSearchQuery}
              onChange={(e) => setUserSearchQuery(e.target.value)}
              placeholder="Search members..."
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
            />
            <div className="max-h-64 overflow-y-auto space-y-1">
              {userSearchResults
                .filter((u) => !activeConv.members.some((m) => m.userId === u.userId))
                .map((u) => (
                  <button
                    key={u.userId}
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/messenger/conversations/${activeConv.id}/members`, {
                        method: 'POST',
                        body: { userId: u.userId },
                        actor: activeActor,
                        locale,
                      });
                      setAddMemberModalOpen(false);
                      await loadInbox();
                      onToast(`Added ${u.displayName}.`);
                    }}
                    className="w-full p-2 flex items-center justify-between rounded-lg hover:bg-slate-50 dark:hover:bg-[#163452] text-left text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <AvatarCircle name={u.displayName} src={u.avatarUrl} size="sm" />
                      <div>
                        <div className="font-semibold">{u.displayName}</div>
                        <div className="text-[#526077]">@{u.handle}</div>
                      </div>
                    </div>
                    <UserPlus className="w-4 h-4 text-[#2563EB]" />
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: FORWARD MESSAGE */}
      {forwardMsg && inbox && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-[#102A43] rounded-2xl border border-slate-200 dark:border-[#243B53] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Forward Message</h3>
              <button type="button" onClick={() => setForwardMsg(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto space-y-1">
              {inbox.conversations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => void handleForwardTo(c.id)}
                  className="w-full p-2.5 flex items-center justify-between rounded-xl hover:bg-slate-50 dark:hover:bg-[#163452] text-left text-sm"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AvatarCircle name={c.title} src={c.avatarUrl} isGroup={c.isGroup} size="sm" />
                    <span className="font-medium truncate">{c.title}</span>
                  </div>
                  <Send className="w-4 h-4 text-[#2563EB] shrink-0" />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PRIVACY & NOTIFICATION SETTINGS */}
      {privacyModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePrivacy}
            className="w-full max-w-md bg-white dark:bg-[#102A43] rounded-2xl border border-slate-200 dark:border-[#243B53] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base">Messenger Privacy & Notifications</h3>
              <button type="button" onClick={() => setPrivacyModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#526077] dark:text-[#9FB3C8]">
                Who can message you?
              </label>
              <select
                value={privacyDraft.messagingPrivacy}
                onChange={(e) =>
                  setPrivacyDraft((p) => ({
                    ...p,
                    messagingPrivacy: e.target.value as MessengerPrivacySettings['messagingPrivacy'],
                  }))
                }
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C]"
              >
                <option value="EVERYONE">Everyone (Non-connections arrive as Message Requests)</option>
                <option value="CONNECTIONS">Accepted Connections Only</option>
                <option value="NOBODY">Nobody (Disable New Incoming Chats)</option>
              </select>
            </div>

            <label className="flex items-center justify-between text-sm py-1">
              <span>Show Read Receipts (Seen status)</span>
              <input
                type="checkbox"
                checked={privacyDraft.showReadReceipts}
                onChange={(e) =>
                  setPrivacyDraft((p) => ({ ...p, showReadReceipts: e.target.checked }))
                }
              />
            </label>

            <label className="flex items-center justify-between text-sm py-1">
              <span>Mute all message notifications</span>
              <input
                type="checkbox"
                checked={privacyDraft.muteAllPush}
                onChange={(e) =>
                  setPrivacyDraft((p) => ({ ...p, muteAllPush: e.target.checked }))
                }
              />
            </label>

            {'Notification' in window && Notification.permission !== 'granted' && (
              <button
                type="button"
                onClick={async () => {
                  const perm = await Notification.requestPermission();
                  onToast(
                    perm === 'granted'
                      ? 'Browser message notifications enabled.'
                      : 'Browser notifications remain disabled.',
                  );
                }}
                className="w-full py-2 text-xs font-semibold rounded-xl border border-[#2563EB] text-[#2563EB]"
              >
                Enable Browser Push Notifications
              </button>
            )}

            <button
              type="submit"
              className="w-full py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-blue-700"
            >
              Save Settings
            </button>
          </form>
        </div>
      )}

      {/* LIGHTBOX FOR SHARED IMAGES */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
        >
          <img src={lightboxUrl} alt="Shared media" className="max-w-full max-h-[88vh] rounded-xl" />
        </div>
      )}
    </div>
  );
}
