import { fetchWithReadingAssistantAuth, getReadingAssistantSession } from './client';
import type {
  LibraryBookSnapshot,
  NoeMood,
  NoeRecommendMode,
  NoeRecommendationItem,
  NoeWishlistItem,
} from '@/components/companion/types';

interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export interface NoeRecommendPayload {
  mode: NoeRecommendMode;
  moodTag?: string;
  query?: string;
  recentTurns?: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface NoeRecommendResult {
  reply: string;
  moodState: NoeMood;
  recommendations: NoeRecommendationItem[];
}

const LOCAL_WISHLIST_KEY = 'noesis:noe-wishlist:v1';

const readLocalWishlist = (): NoeWishlistItem[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_WISHLIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeLocalWishlist = (items: NoeWishlistItem[]): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_WISHLIST_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota failures
  }
};

export async function requestNoeRecommendation(
  payload: NoeRecommendPayload,
  localBooks: LibraryBookSnapshot[],
): Promise<NoeRecommendResult> {
  if (!getReadingAssistantSession()) {
    return buildLocalFallbackRecommendation(
      localBooks,
      payload.mode,
      payload.moodTag,
      payload.query,
    );
  }

  try {
    const nowMs = Date.now();
    const localBookInputs = localBooks.map((b) => ({
      hash: b.id,
      title: b.title,
      author: b.author ?? '',
      progressPercent: b.progressPercent ?? 0,
      idleDays: b.updatedAt ? Math.max(0, Math.floor((nowMs - b.updatedAt) / 86_400_000)) : 0,
    }));
    const response = await fetchWithReadingAssistantAuth('/api/client/companion/recommend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        localBooks: localBookInputs,
      }),
    });
    if (!response.ok) {
      return buildLocalFallbackRecommendation(
        localBooks,
        payload.mode,
        payload.moodTag,
        payload.query,
      );
    }
    const json = (await response.json()) as ApiResponse<NoeRecommendResult>;
    if (json?.code === 0 && json.data) {
      return {
        reply: json.data.reply || '来，看看这几本合不合胃口。',
        moodState: normalizeMood(json.data.moodState),
        recommendations: Array.isArray(json.data.recommendations) ? json.data.recommendations : [],
      };
    }
  } catch {
    // Fall back to local bookshelf picker silently
  }

  return buildLocalFallbackRecommendation(localBooks, payload.mode, payload.moodTag, payload.query);
}

export async function listNoeWishlist(): Promise<NoeWishlistItem[]> {
  if (!getReadingAssistantSession()) {
    return readLocalWishlist();
  }
  try {
    const response = await fetchWithReadingAssistantAuth('/api/client/companion/wishlist', {
      method: 'GET',
    });
    if (response.ok) {
      const json = (await response.json()) as ApiResponse<NoeWishlistItem[]>;
      if (json?.code === 0 && Array.isArray(json.data)) {
        writeLocalWishlist(json.data);
        return json.data;
      }
    }
  } catch {
    // fallback below
  }
  return readLocalWishlist();
}

export async function addNoeWishlist(input: {
  title: string;
  author?: string | null;
  reason?: string | null;
}): Promise<NoeWishlistItem> {
  const title = input.title.trim();
  const author = input.author?.trim() || '';
  const reason = input.reason?.trim() || '';

  if (getReadingAssistantSession()) {
    try {
      const response = await fetchWithReadingAssistantAuth('/api/client/companion/wishlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, author, reason }),
      });
      if (response.ok) {
        const json = (await response.json()) as ApiResponse<NoeWishlistItem>;
        if (json?.code === 0 && json.data) {
          const current = readLocalWishlist().filter(
            (i) => i.title.toLowerCase() !== json.data.title.toLowerCase(),
          );
          writeLocalWishlist([json.data, ...current]);
          return json.data;
        }
      }
    } catch {
      // fallback to local storage
    }
  }

  const existing = readLocalWishlist();
  const found = existing.find((i) => i.title.toLowerCase() === title.toLowerCase());
  if (found) return found;
  const created: NoeWishlistItem = {
    id: `local-${Date.now()}`,
    title,
    author,
    reason,
    createdAt: Date.now(),
  };
  writeLocalWishlist([created, ...existing]);
  return created;
}

export async function deleteNoeWishlist(id: string | number): Promise<void> {
  const next = readLocalWishlist().filter((i) => String(i.id) !== String(id));
  writeLocalWishlist(next);

  if (getReadingAssistantSession() && !String(id).startsWith('local-')) {
    try {
      await fetchWithReadingAssistantAuth(`/api/client/companion/wishlist/${id}`, {
        method: 'DELETE',
      });
    } catch {
      // already removed locally
    }
  }
}

export function buildLocalFallbackRecommendation(
  books: LibraryBookSnapshot[],
  mode: NoeRecommendMode,
  moodTag?: string,
  query?: string,
): NoeRecommendResult {
  if (mode === 'DISCOVER_EXTERNAL') {
    return {
      reply:
        '当前处于离线或未登录状态，站外新书推荐需要连上账号后再翻给你看；可以先切到「翻我书架」。',
      moodState: 'rest',
      recommendations: [],
    };
  }

  if (books.length === 0) {
    return {
      reply: '本地书架里暂时空空的，导入几本书后再喊我帮你挑吧。',
      moodState: 'witty',
      recommendations: [],
    };
  }

  const q = (query ?? '').trim().toLowerCase();
  const scored = books
    .map((b) => {
      let score = 0;
      const pct = b.progressPercent ?? 0;
      if (pct >= 5 && pct < 95) score += 3;
      if (pct < 5) score += 2;
      if (moodTag?.includes('搁置') && pct >= 5 && pct < 90) score += 5;
      if (q && (b.title.toLowerCase().includes(q) || (b.author ?? '').toLowerCase().includes(q))) {
        score += 10;
      }
      return { book: b, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);

  const recommendations: NoeRecommendationItem[] = scored.map(({ book }) => {
    const pct = book.progressPercent ?? 0;
    const statusBadge = pct >= 95 ? '已读完' : pct >= 5 ? `在读 ${pct}%` : '未开封';
    return {
      source: 'BOOKSHELF',
      bookId: null,
      bookHash: book.id,
      title: book.title,
      author: book.author ?? '',
      statusBadge,
      reason:
        pct >= 5 && pct < 95
          ? '这本已经开过头了，顺手接着翻两页最省力。'
          : '先从书架里顺手拆封这本，不用纠结太久。',
    };
  });

  return {
    reply: '我先直接从你手头的书架里挑了两本，点一下就能开读：',
    moodState: 'witty',
    recommendations,
  };
}

function normalizeMood(raw: string | undefined): NoeMood {
  if (raw === 'reading' || raw === 'witty' || raw === 'celebrate' || raw === 'rest') {
    return raw;
  }
  return 'witty';
}
