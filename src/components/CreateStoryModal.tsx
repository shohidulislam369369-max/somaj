import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Check,
  Clock,
  Globe,
  ImagePlus,
  Lock,
  Music,
  Plus,
  Send,
  Shield,
  Smile,
  Sparkles,
  Trash2,
  Type,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiRequest, uploadStoryMedia } from '../lib/api.ts';
import {
  Locale,
  StoryAudienceType,
  StoryConnectionCandidate,
  StoryItem,
  StorySticker,
  StoryType,
} from '../types/somaj.ts';

interface CreateStoryModalProps {
  locale: Locale;
  authorName: string;
  authorAvatarUrl: string;
  onClose: () => void;
  onCreated: (story: StoryItem) => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}

const STORY_BACKGROUNDS = [
  {
    id: 'somaj-brand',
    label: 'SOMAJ',
    style: 'linear-gradient(135deg, #102A43 0%, #2563EB 55%, #12B8A6 100%)',
  },
  {
    id: 'teal-dawn',
    label: 'Teal',
    style: 'linear-gradient(135deg, #0F766E 0%, #14B8A6 55%, #38BDF8 100%)',
  },
  {
    id: 'sunset-dhaka',
    label: 'Sunset',
    style: 'linear-gradient(135deg, #9A3412 0%, #EA580C 55%, #F59E0B 100%)',
  },
  {
    id: 'indigo-night',
    label: 'Night',
    style: 'linear-gradient(135deg, #0F172A 0%, #312E81 60%, #4F46E5 100%)',
  },
  {
    id: 'emerald-delta',
    label: 'Delta',
    style: 'linear-gradient(135deg, #064E3B 0%, #059669 60%, #10B981 100%)',
  },
  {
    id: 'rose-bloom',
    label: 'Rose',
    style: 'linear-gradient(135deg, #831843 0%, #DB2777 55%, #F43F5E 100%)',
  },
];

const TEXT_COLORS = ['#FFFFFF', '#102A43', '#FDE047', '#38BDF8', '#A7F3D0', '#FBCFE8'];

const STICKER_PALETTE = ['✨', '❤️', '🔥', '🎉', '🌿', '☕', '📸', '🇧🇩', '🚀', '🙌', '🌊', '🎵'];

const AUDIO_SUGGESTIONS = [
  'Original Audio',
  'Dhaka Evening Lo-Fi',
  'Padma Golden Hour · Acoustic',
  'Sylhet Morning Breeze',
  'Bangla Folk Strings',
];

function readVideoDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) ? Math.round(video.duration) : 15;
      URL.revokeObjectURL(url);
      resolve(Math.min(60, Math.max(3, dur)));
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(15);
    };
    video.src = url;
  });
}

export function CreateStoryModal({
  locale,
  authorName,
  authorAvatarUrl,
  onClose,
  onCreated,
  onToast,
}: CreateStoryModalProps) {
  const bn = locale === 'bn';
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const [storyType, setStoryType] = useState<StoryType>('PHOTO');
  const [textOverlay, setTextOverlay] = useState('');
  const [caption, setCaption] = useState('');
  const [textColor, setTextColor] = useState('#FFFFFF');
  const [backgroundStyle, setBackgroundStyle] = useState(STORY_BACKGROUNDS[0].style);
  const [stickers, setStickers] = useState<StorySticker[]>([]);
  const [audioTrack, setAudioTrack] = useState('');
  const [durationSec, setDurationSec] = useState(5);
  const [audienceType, setAudienceType] = useState<StoryAudienceType>('PUBLIC');
  const [allowedUserIds, setAllowedUserIds] = useState<number[]>([]);
  const [excludedUserIds, setExcludedUserIds] = useState<number[]>([]);
  const [archiveEnabled, setArchiveEnabled] = useState(true);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState('');
  const [videoDurationSec, setVideoDurationSec] = useState(15);
  const [candidates, setCandidates] = useState<StoryConnectionCandidate[]>([]);
  const [audienceSearch, setAudienceSearch] = useState('');
  const [showHidePicker, setShowHidePicker] = useState(false);
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    let active = true;
    void apiRequest<StoryConnectionCandidate[]>('/stories/connections', { locale })
      .then((rows) => {
        if (active) setCandidates(rows);
      })
      .catch(() => {
        // optional audience picker candidates
      });
    return () => {
      active = false;
    };
  }, [locale]);

  useEffect(() => {
    return () => {
      if (localPreviewUrl && localPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);

  const handleSelectPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      onToast(bn ? 'JPG, PNG বা WEBP ছবি নির্বাচন করুন।' : 'Please choose a JPG, PNG, or WEBP image.', 'error');
      return;
    }
    if (file.size > 24 * 1024 * 1024) {
      onToast(bn ? 'ছবিটি ২৪ MB-এর বেশি হতে পারবে না।' : 'Image cannot exceed 24 MB.', 'error');
      return;
    }
    if (localPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(localPreviewUrl);
    setStoryType('PHOTO');
    setSelectedFile(file);
    setLocalPreviewUrl(URL.createObjectURL(file));
  };

  const handleSelectVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'].includes(file.type)) {
      onToast(bn ? 'MP4, WebM বা MOV ভিডিও নির্বাচন করুন।' : 'Please choose an MP4, WebM, or MOV video.', 'error');
      return;
    }
    if (file.size > 24 * 1024 * 1024) {
      onToast(bn ? 'ভিডিওটি ২৪ MB-এর বেশি হতে পারবে না।' : 'Video cannot exceed 24 MB.', 'error');
      return;
    }
    const dur = await readVideoDuration(file);
    if (localPreviewUrl.startsWith('blob:')) URL.revokeObjectURL(localPreviewUrl);
    setStoryType('VIDEO');
    setSelectedFile(file);
    setVideoDurationSec(dur);
    setLocalPreviewUrl(URL.createObjectURL(file));
  };

  const handleAddSticker = (emoji: string) => {
    if (stickers.length >= 8) {
      onToast(bn ? 'সর্বোচ্চ ৮টি স্টিকার যোগ করা যাবে।' : 'Maximum 8 stickers allowed.', 'error');
      return;
    }
    const idx = stickers.length;
    setStickers((prev) => [
      ...prev,
      {
        id: `stk-${Date.now()}-${idx}`,
        emoji,
        x: 20 + ((idx * 17) % 60),
        y: 22 + ((idx * 15) % 52),
      },
    ]);
  };

  const toggleAllowedUser = (userId: number) => {
    setAllowedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const toggleExcludedUser = (userId: number) => {
    setExcludedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const handlePublish = async () => {
    if (storyType === 'PHOTO' && !selectedFile) {
      onToast(bn ? 'প্রথমে একটি ছবি আপলোড করুন।' : 'Please upload a photo first.', 'error');
      return;
    }
    if (storyType === 'VIDEO' && !selectedFile) {
      onToast(bn ? 'প্রথমে একটি ছোট ভিডিও আপলোড করুন।' : 'Please upload a short video first.', 'error');
      return;
    }
    if (storyType === 'TEXT' && !textOverlay.trim() && !caption.trim()) {
      onToast(bn ? 'টেক্সট স্টোরির জন্য কিছু লিখুন।' : 'Write text for your Text Story.', 'error');
      return;
    }
    if (audienceType === 'CUSTOM' && allowedUserIds.length === 0) {
      onToast(bn ? 'কাস্টম অডিয়েন্সের জন্য কমপক্ষে ১ জন নির্বাচন করুন।' : 'Select at least one person for Custom audience.', 'error');
      return;
    }

    setPublishing(true);
    try {
      let mediaPayload: {
        mediaType: 'IMAGE' | 'VIDEO';
        storageKey: string;
        url: string;
        thumbnailUrl?: string;
        mimeType: string;
        sizeBytes: number;
        durationSec: number;
      } | null = null;

      if ((storyType === 'PHOTO' || storyType === 'VIDEO') && selectedFile) {
        const uploaded = await uploadStoryMedia(
          selectedFile,
          storyType === 'VIDEO' ? videoDurationSec : 0,
        );
        mediaPayload = {
          mediaType: uploaded.mediaType,
          storageKey: uploaded.storageKey,
          url: uploaded.url,
          thumbnailUrl: uploaded.mediaType === 'IMAGE' ? uploaded.url : '',
          mimeType: uploaded.mimeType,
          sizeBytes: uploaded.sizeBytes,
          durationSec: uploaded.durationSec,
        };
      }

      const created = await apiRequest<StoryItem>('/stories', {
        method: 'POST',
        body: {
          storyType,
          caption: caption.trim(),
          textOverlay: textOverlay.trim(),
          textColor,
          backgroundStyle,
          stickers,
          audioTrack: audioTrack.trim(),
          durationSec: storyType === 'VIDEO' ? videoDurationSec : durationSec,
          audienceType,
          allowedUserIds,
          excludedUserIds,
          archiveEnabled,
          media: mediaPayload,
        },
        locale,
      });

      onToast(bn ? 'আপনার স্টোরি ২৪ ঘণ্টার জন্য প্রকাশিত হয়েছে।' : 'Story published for 24 hours!');
      onCreated(created);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish story', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const filteredCandidates = candidates.filter((c) => {
    const q = audienceSearch.trim().toLowerCase();
    if (!q) return true;
    return c.displayName.toLowerCase().includes(q) || c.handle.toLowerCase().includes(q);
  });

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !publishing) onClose();
      }}
    >
      <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-[#243B53] rounded-2xl w-full max-w-4xl max-h-[94dvh] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-[#243B53]">
          <div className="flex items-center gap-2.5">
            {authorAvatarUrl ? (
              <img
                src={authorAvatarUrl}
                alt={authorName}
                className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-[#334E68]"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-[#102A43] text-white flex items-center justify-center text-sm font-bold">
                {authorName.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#102A43] dark:text-white">
                {bn ? 'নতুন স্টোরি তৈরি করুন' : 'Create Story'}
              </h2>
              <p className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
                {authorName} · {bn ? '২৪ ঘণ্টা সক্রিয় থাকবে' : 'Active for 24 hours'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={publishing}
            aria-label="Close"
            className="w-9 h-9 rounded-full bg-slate-100 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] hover:text-[#102A43] dark:hover:text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Hidden File Inputs */}
        <input
          ref={photoInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleSelectPhoto}
          className="hidden"
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/mp4,video/webm,video/quicktime"
          onChange={handleSelectVideo}
          className="hidden"
        />

        {/* Body: Responsive Studio + Live Preview */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-12">
          {/* Left: Controls */}
          <div className="md:col-span-7 p-4 space-y-4 border-b md:border-b-0 md:border-r border-slate-200 dark:border-[#243B53]">
            {/* Mode Switcher */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setStoryType('PHOTO');
                  if (!selectedFile || !selectedFile.type.startsWith('image/')) {
                    photoInputRef.current?.click();
                  }
                }}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold border transition ${
                  storyType === 'PHOTO'
                    ? 'bg-[#2563EB] text-white border-[#2563EB]'
                    : 'bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-slate-200 border-slate-200 dark:border-[#243B53]'
                }`}
              >
                <ImagePlus className="w-4 h-4" />
                <span>{bn ? 'ছবি' : 'Photo'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStoryType('VIDEO');
                  if (!selectedFile || !selectedFile.type.startsWith('video/')) {
                    videoInputRef.current?.click();
                  }
                }}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold border transition ${
                  storyType === 'VIDEO'
                    ? 'bg-[#12B8A6] text-white border-[#12B8A6]'
                    : 'bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-slate-200 border-slate-200 dark:border-[#243B53]'
                }`}
              >
                <Video className="w-4 h-4" />
                <span>{bn ? 'ভিডিও' : 'Video'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStoryType('TEXT');
                  setSelectedFile(null);
                  setLocalPreviewUrl('');
                }}
                className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold border transition ${
                  storyType === 'TEXT'
                    ? 'bg-[#102A43] text-white border-[#102A43]'
                    : 'bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-slate-200 border-slate-200 dark:border-[#243B53]'
                }`}
              >
                <Type className="w-4 h-4" />
                <span>{bn ? 'টেক্সট' : 'Text'}</span>
              </button>
            </div>

            {/* Upload Trigger for Photo/Video */}
            {storyType !== 'TEXT' && (
              <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-dashed border-slate-300 dark:border-[#334E68]">
                <div className="text-xs text-[#526077] dark:text-[#9FB3C8] truncate">
                  {selectedFile
                    ? `${selectedFile.name} (${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB)`
                    : storyType === 'PHOTO'
                      ? bn
                        ? 'JPG, PNG বা WEBP ছবি আপলোড করুন'
                        : 'Select a JPG, PNG, or WEBP photo'
                      : bn
                        ? 'সর্বোচ্চ ৬০ সেকেন্ডের MP4/WebM ভিডিও আপলোড করুন'
                        : 'Select an MP4/WebM/MOV short video (up to 60s)'}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    storyType === 'PHOTO'
                      ? photoInputRef.current?.click()
                      : videoInputRef.current?.click()
                  }
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-blue-700"
                >
                  {selectedFile ? (bn ? 'পরিবর্তন' : 'Change') : bn ? 'ফাইল বাছুন' : 'Choose File'}
                </button>
              </div>
            )}

            {/* Text Overlay / Main Text */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#102A43] dark:text-slate-200">
                {storyType === 'TEXT'
                  ? bn
                    ? 'স্টোরির মূল লেখা'
                    : 'Story Text'
                  : bn
                    ? 'ছবির/ভিডিওর ওপর টেক্সট ওভারলে (ঐচ্ছিক)'
                    : 'Text Overlay (Optional)'}
              </label>
              <textarea
                rows={storyType === 'TEXT' ? 3 : 2}
                value={textOverlay}
                onChange={(e) => setTextOverlay(e.target.value.slice(0, 260))}
                placeholder={
                  storyType === 'TEXT'
                    ? bn
                      ? 'আপনার মনের কথা লিখুন...'
                      : 'Start typing your Story...'
                    : bn
                      ? 'স্টোরির ওপর কোনো শিরোনাম বা লেখা যোগ করুন...'
                      : 'Add text overlay on your Story...'
                }
                className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>

            {/* Background Palette (especially Text Story) & Text Color */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {storyType === 'TEXT' && (
                <div>
                  <div className="text-[11px] font-semibold text-[#526077] dark:text-[#9FB3C8] mb-1.5">
                    {bn ? 'ব্যাকগ্রাউন্ড থিম' : 'Background Style'}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {STORY_BACKGROUNDS.map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        onClick={() => setBackgroundStyle(bg.style)}
                        title={bg.label}
                        className={`w-7 h-7 rounded-full border-2 transition ${
                          backgroundStyle === bg.style
                            ? 'border-[#102A43] dark:border-white scale-110'
                            : 'border-transparent'
                        }`}
                        style={{ background: bg.style }}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="text-[11px] font-semibold text-[#526077] dark:text-[#9FB3C8] mb-1.5">
                  {bn ? 'টেক্সটের রঙ' : 'Text Color'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {TEXT_COLORS.map((clr) => (
                    <button
                      key={clr}
                      type="button"
                      onClick={() => setTextColor(clr)}
                      className={`w-7 h-7 rounded-full border-2 transition ${
                        textColor === clr
                          ? 'border-[#2563EB] scale-110'
                          : 'border-slate-300 dark:border-[#334E68]'
                      }`}
                      style={{ backgroundColor: clr }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Stickers & Emoji Picker */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#526077] dark:text-[#9FB3C8]">
                  <Smile className="w-3.5 h-3.5" />
                  {bn ? 'ইমোজি ও স্টিকার যোগ করুন' : 'Add Stickers & Emoji'}
                </span>
                {stickers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStickers([])}
                    className="text-[11px] text-rose-600 hover:underline"
                  >
                    {bn ? 'সব মুছুন' : 'Clear'}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {STICKER_PALETTE.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => handleAddSticker(emoji)}
                    className="w-8 h-8 rounded-lg bg-[#F8FAFC] dark:bg-[#0B192C] hover:bg-blue-50 dark:hover:bg-[#1E3A5F] border border-slate-200 dark:border-[#243B53] text-base flex items-center justify-center transition"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>

            {/* Audio / Music + Duration */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#526077] dark:text-[#9FB3C8] mb-1">
                  <Music className="w-3.5 h-3.5" />
                  {bn ? 'মিউজিক / অডিও লেবেল' : 'Music / Audio Track'}
                </label>
                <input
                  value={audioTrack}
                  onChange={(e) => setAudioTrack(e.target.value.slice(0, 120))}
                  placeholder={bn ? 'যেমন: Dhaka Evening Lo-Fi' : 'e.g. Dhaka Evening Lo-Fi'}
                  list="somaj-story-audio-presets"
                  className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                />
                <datalist id="somaj-story-audio-presets">
                  {AUDIO_SUGGESTIONS.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#526077] dark:text-[#9FB3C8] mb-1">
                  <Clock className="w-3.5 h-3.5" />
                  {bn ? 'প্রদর্শনের সময়কাল' : 'Display Duration'}
                </label>
                {storyType === 'VIDEO' ? (
                  <div className="px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-slate-50 dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8]">
                    {bn ? `ভিডিওর দৈর্ঘ্য (${videoDurationSec} সেকেন্ড)` : `Video length (${videoDurationSec}s)`}
                  </div>
                ) : (
                  <select
                    value={durationSec}
                    onChange={(e) => setDurationSec(Number(e.target.value))}
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#243B53] bg-[#F8FAFC] dark:bg-[#0B192C] text-[#102A43] dark:text-white"
                  >
                    <option value={5}>{bn ? '৫ সেকেন্ড (ডিফল্ট)' : '5 seconds (Default)'}</option>
                    <option value={7}>{bn ? '৭ সেকেন্ড' : '7 seconds'}</option>
                    <option value={10}>{bn ? '১০ সেকেন্ড' : '10 seconds'}</option>
                    <option value={12}>{bn ? '১২ সেকেন্ড' : '12 seconds'}</option>
                  </select>
                )}
              </div>
            </div>

            {/* Audience / Privacy Controls */}
            <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-[#243B53]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#102A43] dark:text-slate-200">
                  <Shield className="w-4 h-4 text-[#2563EB]" />
                  {bn ? 'কারা দেখতে পারবে (প্রাইভেসি)' : 'Story Audience & Privacy'}
                </span>
                {audienceType !== 'ONLY_ME' && candidates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowHidePicker((v) => !v)}
                    className="text-[11px] font-medium text-[#2563EB] hover:underline"
                  >
                    {excludedUserIds.length > 0
                      ? bn
                        ? `${excludedUserIds.length} জন থেকে লুকানো`
                        : `Hidden from ${excludedUserIds.length}`
                      : bn
                        ? 'নির্দিষ্ট কারো থেকে লুকান'
                        : 'Hide from someone'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {[
                  { id: 'PUBLIC' as const, icon: Globe, en: 'Public', bn: 'পাবলিক' },
                  { id: 'CONNECTIONS' as const, icon: Users, en: 'Friends', bn: 'বন্ধু' },
                  { id: 'CUSTOM' as const, icon: Sparkles, en: 'Custom', bn: 'কাস্টম' },
                  { id: 'ONLY_ME' as const, icon: Lock, en: 'Only Me', bn: 'শুধু আমি' },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = audienceType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAudienceType(opt.id)}
                      className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-semibold border transition ${
                        active
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-[#2563EB] dark:text-blue-300 border-[#2563EB]'
                          : 'bg-[#F8FAFC] dark:bg-[#0B192C] text-[#526077] dark:text-[#9FB3C8] border-slate-200 dark:border-[#243B53]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{bn ? opt.bn : opt.en}</span>
                    </button>
                  );
                })}
              </div>

              {(audienceType === 'CUSTOM' || showHidePicker) && candidates.length > 0 && (
                <div className="p-2.5 rounded-xl bg-[#F8FAFC] dark:bg-[#0B192C] border border-slate-200 dark:border-[#243B53] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#102A43] dark:text-slate-200">
                      {audienceType === 'CUSTOM'
                        ? bn
                          ? 'যারা এই স্টোরি দেখতে পারবে:'
                          : 'Allow these members to view:'
                        : bn
                          ? 'যাদের থেকে স্টোরি লুকানো থাকবে:'
                          : 'Hide story from selected users:'}
                    </span>
                    <input
                      value={audienceSearch}
                      onChange={(e) => setAudienceSearch(e.target.value)}
                      placeholder={bn ? 'খুঁজুন...' : 'Search...'}
                      className="px-2 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43]"
                    />
                  </div>
                  <div className="max-h-28 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {filteredCandidates.map((c) => {
                      const selected =
                        audienceType === 'CUSTOM'
                          ? allowedUserIds.includes(c.userId)
                          : excludedUserIds.includes(c.userId);
                      return (
                        <button
                          key={c.userId}
                          type="button"
                          onClick={() =>
                            audienceType === 'CUSTOM'
                              ? toggleAllowedUser(c.userId)
                              : toggleExcludedUser(c.userId)
                          }
                          className={`flex items-center justify-between px-2 py-1.5 rounded-lg text-left text-xs border ${
                            selected
                              ? 'border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/40 text-[#102A43] dark:text-white'
                              : 'border-slate-200 dark:border-[#243B53] bg-white dark:bg-[#102A43] text-[#526077] dark:text-[#9FB3C8]'
                          }`}
                        >
                          <span className="truncate">{c.displayName}</span>
                          {selected && <Check className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
                <span className="inline-flex items-center gap-1.5 text-xs text-[#526077] dark:text-[#9FB3C8]">
                  <Archive className="w-3.5 h-3.5 text-[#12B8A6]" />
                  {bn
                    ? '২৪ ঘণ্টা পর ব্যক্তিগত স্টোরি আর্কাইভে সংরক্ষণ করুন'
                    : 'Save to private Story Archive after 24 hours'}
                </span>
                <input
                  type="checkbox"
                  checked={archiveEnabled}
                  onChange={(e) => setArchiveEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
              </label>
            </div>
          </div>

          {/* Right: Live 9:16 Mobile Story Preview */}
          <div className="md:col-span-5 p-4 bg-slate-100 dark:bg-[#0B192C] flex flex-col items-center justify-center">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#526077] dark:text-[#9FB3C8] mb-2">
              {bn ? 'লাইভ প্রিভিউ' : 'Live Story Preview'}
            </div>

            <div
              className="relative w-full max-w-[240px] aspect-[9/16] rounded-2xl overflow-hidden shadow-xl border border-slate-300/60 dark:border-[#243B53] flex items-center justify-center"
              style={{ background: backgroundStyle }}
            >
              {/* Media layer */}
              {storyType === 'PHOTO' && localPreviewUrl && (
                <img
                  src={localPreviewUrl}
                  alt="Story preview"
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}
              {storyType === 'VIDEO' && localPreviewUrl && (
                <video
                  src={localPreviewUrl}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="absolute inset-0 w-full h-full object-cover"
                />
              )}

              {/* Subtle gradient scrim */}
              <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/55 pointer-events-none" />

              {/* Top mock progress + author */}
              <div className="absolute top-2.5 inset-x-2.5 space-y-2 z-10">
                <div className="h-[3px] w-full rounded-full bg-white/35 overflow-hidden">
                  <div className="h-full w-2/3 bg-white rounded-full" />
                </div>
                <div className="flex items-center gap-2">
                  {authorAvatarUrl ? (
                    <img
                      src={authorAvatarUrl}
                      alt={authorName}
                      className="w-7 h-7 rounded-full object-cover border border-white/70"
                    />
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-[#2563EB] text-white text-xs font-bold flex items-center justify-center">
                      {authorName.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{authorName}</div>
                    {audioTrack && (
                      <div className="text-[10px] text-white/80 truncate flex items-center gap-1">
                        <Music className="w-2.5 h-2.5" />
                        {audioTrack}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Stickers Layer */}
              {stickers.map((stk) => (
                <button
                  key={stk.id}
                  type="button"
                  onClick={() => setStickers((prev) => prev.filter((s) => s.id !== stk.id))}
                  title={bn ? 'সরাতে ক্লিক করুন' : 'Tap to remove sticker'}
                  className="absolute z-10 text-3xl drop-shadow-md -translate-x-1/2 -translate-y-1/2 hover:scale-125 transition"
                  style={{ left: `${stk.x}%`, top: `${stk.y}%` }}
                >
                  {stk.emoji}
                </button>
              ))}

              {/* Text Overlay */}
              {textOverlay.trim() ? (
                <div
                  className={`relative z-10 px-4 text-center font-bold leading-snug drop-shadow-md break-words ${
                    storyType === 'TEXT'
                      ? 'text-lg sm:text-xl'
                      : 'mt-auto mb-10 text-sm bg-black/45 px-3 py-2 rounded-xl backdrop-blur-xs'
                  }`}
                  style={{ color: textColor }}
                >
                  {textOverlay}
                </div>
              ) : storyType !== 'TEXT' && !localPreviewUrl ? (
                <div className="relative z-10 text-center px-4 text-white/80 text-xs">
                  {bn ? 'প্রিভিউ দেখতে ছবি বা ভিডিও বাছুন' : 'Choose a photo or video to preview'}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-[#243B53] flex items-center justify-between gap-3 bg-white dark:bg-[#102A43]">
          <div className="text-[11px] text-[#526077] dark:text-[#9FB3C8]">
            {bn ? 'প্রকাশের ২৪ ঘণ্টা পর স্বয়ংক্রিয়ভাবে মেয়াদ শেষ হবে।' : 'Expires automatically 24 hours after publishing.'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={publishing}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-[#526077] dark:text-[#9FB3C8] hover:bg-slate-100 dark:hover:bg-[#0B192C]"
            >
              {bn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handlePublish}
              disabled={publishing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold shadow-sm"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {publishing
                  ? bn
                    ? 'প্রকাশ হচ্ছে...'
                    : 'Publishing...'
                  : bn
                    ? 'স্টোরি শেয়ার করুন'
                    : 'Share to Story'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
