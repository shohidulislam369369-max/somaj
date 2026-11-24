import { auth } from './firebase.ts';
import { ActiveActor, Locale } from '../types/somaj.ts';

const SOMAJ_TOKEN_STORAGE_KEY = 'somaj_auth_token';

export function getStoredAuthToken(): string | null {
  try {
    return localStorage.getItem(SOMAJ_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(SOMAJ_TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(SOMAJ_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export async function getActiveAuthToken(): Promise<string | null> {
  const currentUser = auth.currentUser;
  if (currentUser) {
    return currentUser.getIdToken();
  }
  return getStoredAuthToken();
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    actor?: ActiveActor | null;
    locale?: Locale;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept-Language': options.locale ?? 'en',
  };

  const token = await getActiveAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (options.actor) {
    headers['X-Actor-Type'] = options.actor.actorType;
    headers['X-Actor-Id'] = String(options.actor.actorId);
  }

  const res = await fetch(`/api/v1${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const json = (await res.json()) as { success: boolean; data?: T; error?: string };
  if (!res.ok || !json.success) {
    throw new Error(json.error || `Request failed (${res.status})`);
  }
  return json.data as T;
}

export async function uploadMessengerFile(
  file: Blob,
  metadata: { fileName: string; mimeType: string; durationMs?: number; isVoice?: boolean },
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'X-File-Name': encodeURIComponent(metadata.fileName),
    'X-Mime-Type': metadata.mimeType || 'application/octet-stream',
    'X-Duration-Ms': String(metadata.durationMs ?? 0),
    'X-Is-Voice': metadata.isVoice ? 'true' : 'false',
  };

  const token = await getActiveAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch('/api/v1/messenger/upload', {
    method: 'POST',
    headers,
    body: file,
  });

  const json = (await res.json()) as {
    success: boolean;
    data?: {
      attachmentType: 'IMAGE' | 'VIDEO' | 'FILE' | 'VOICE';
      storageKey: string;
      url: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      durationMs: number;
    };
    error?: string;
  };
  if (!res.ok || !json.success || !json.data) {
    throw new Error(json.error || `Upload failed (${res.status})`);
  }
  return json.data;
}

export async function uploadReelMedia(file: File) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'X-File-Name': encodeURIComponent(file.name),
    'X-Mime-Type': file.type || 'application/octet-stream',
  };

  const token = await getActiveAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch('/api/v1/reels/upload', {
    method: 'POST',
    headers,
    body: file,
  });

  const json = (await res.json()) as {
    success: boolean;
    data?: {
      url: string;
      mediaType: 'VIDEO' | 'PHOTO_REEL';
      mimeType: string;
      sizeBytes: number;
    };
    error?: string;
  };
  if (!res.ok || !json.success || !json.data) {
    throw new Error(json.error || `Upload failed (${res.status})`);
  }
  return json.data;
}

export async function uploadStoryMedia(file: File, durationSec = 0) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'X-File-Name': encodeURIComponent(file.name),
    'X-Mime-Type': file.type || 'application/octet-stream',
    'X-Duration-Sec': String(Math.round(durationSec || 0)),
  };

  const token = await getActiveAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch('/api/v1/stories/upload', {
    method: 'POST',
    headers,
    body: file,
  });

  const json = (await res.json()) as {
    success: boolean;
    data?: {
      mediaType: 'IMAGE' | 'VIDEO';
      storageKey: string;
      url: string;
      mimeType: string;
      sizeBytes: number;
      durationSec: number;
    };
    error?: string;
  };
  if (!res.ok || !json.success || !json.data) {
    throw new Error(json.error || `Story upload failed (${res.status})`);
  }
  return json.data;
}

export async function uploadProblemAttachment(file: File) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'X-File-Name': encodeURIComponent(file.name),
    'X-Mime-Type': file.type || 'application/octet-stream',
  };

  const token = await getActiveAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch('/api/v1/problems/upload', {
    method: 'POST',
    headers,
    body: file,
  });

  const json = (await res.json()) as {
    success: boolean;
    data?: {
      url: string;
      type: 'image' | 'video' | 'document';
      name: string;
      mimeType: string;
      sizeBytes: number;
    };
    error?: string;
  };
  if (!res.ok || !json.success || !json.data) {
    throw new Error(json.error || `Problem attachment upload failed (${res.status})`);
  }
  return json.data;
}

export function withProblemAttachmentToken(
  url: string,
  token: string | null,
  needsAuth: boolean,
): string {
  if (!needsAuth || !token || !url.startsWith('/uploads/problems/')) {
    return url;
  }
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}token=${encodeURIComponent(token)}`;
}
