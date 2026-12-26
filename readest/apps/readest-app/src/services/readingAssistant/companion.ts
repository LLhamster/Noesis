import { fetchWithReadingAssistantAuth, getReadingAssistantSession } from './client';
import type {
  LibraryBookSnapshot,
  NoeMood,
  NoeReaderRecapResult,
  NoeReaderRescueResult,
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

export interface NoeReaderRecapPayload {
  bookId?: number | null;
  bookTitle: string;
  author?: string;
  chapterIndex?: number;
  sectionLabel?: string;
  progressPercent?: number;
  priorExcerpt?: string;
}

export interface NoeReaderRescuePayload {
  bookId?: number | null;
  bookTitle: string;
  author?: string;
  chapterIndex?: number;
  sectionLabel?: string;
  currentSectionText?: string;
}

export async function requestNoeReaderRecap(
  payload: NoeReaderRecapPayload,
): Promise<NoeReaderRecapResult> {
  if (!getReadingAssistantSession()) {
    return buildLocalFallbackRecap(payload);
  }

  try {
    const response = await fetchWithReadingAssistantAuth('/api/client/companion/reader/recap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      const json = (await response.json()) as ApiResponse<NoeReaderRecapResult>;
      if (json?.code === 0 && json.data) {
        return {
          reply: json.data.reply || '我帮你把前面的线头接上，放心不剧透。',
          moodState: normalizeMood(json.data.moodState),
          storySoFar: json.data.storySoFar || '',
          keyAnchors: Array.isArray(json.data.keyAnchors) ? json.data.keyAnchors : [],
          resumeCue: json.data.resumeCue || '顺着当前这一段接着往下读就好。',
        };
      }
    }
  } catch {
    // fall back to local guidance
  }

  return buildLocalFallbackRecap(payload);
}

export async function requestNoeReaderRescue(
  payload: NoeReaderRescuePayload,
): Promise<NoeReaderRescueResult> {
  if (!getReadingAssistantSession()) {
    return buildLocalFallbackRescue(payload);
  }

  try {
    const response = await fetchWithReadingAssistantAuth('/api/client/companion/reader/rescue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      const json = (await response.json()) as ApiResponse<NoeReaderRescueResult>;
      if (json?.code === 0 && json.data) {
        return {
          reply: json.data.reply || '先别跟这段较劲，我把本节主干给你拎出来了。',
          moodState: normalizeMood(json.data.moodState),
          sectionMap: Array.isArray(json.data.sectionMap) ? json.data.sectionMap : [],
          pacingAdvice: json.data.pacingAdvice || '先顺着主干快速扫完这一节，不必逐字纠结。',
          suggestTts: json.data.suggestTts !== false,
          ttsReason: json.data.ttsReason || '眼睛累的话，切听书闭眼听过这段也很省力。',
        };
      }
    }
  } catch {
    // fall back to local guidance
  }

  return buildLocalFallbackRescue(payload);
}

function buildLocalFallbackRecap(payload: NoeReaderRecapPayload): NoeReaderRecapResult {
  const title = payload.bookTitle?.trim() || '这本书';
  const section = payload.sectionLabel?.trim();
  const pct = Math.max(0, Math.min(100, Math.round(payload.progressPercent ?? 0)));
  return {
    reply: '当前处于离线或未登录状态，云端前情梳理需要连上账号才能帮你想起来。',
    moodState: 'rest',
    storySoFar: `你目前停在《${title}》${section ? `「${section}」` : ''}（约 ${pct}%）。连上账号后再点一次，我可以只按已读章节帮你 30 秒接回剧情，绝不剧透。`,
    keyAnchors: [],
    resumeCue: '先往前轻扫两段找找手感，马上就能接上节奏。',
  };
}

function buildLocalFallbackRescue(payload: NoeReaderRescuePayload): NoeReaderRescueResult {
  const snippet = (payload.currentSectionText ?? '').trim();
  const sentences = snippet
    .split(/[。！？!?\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12)
    .slice(0, 3);
  return {
    reply: '卡壳很正常，先别硬啃这一小节。',
    moodState: 'rest',
    sectionMap:
      sentences.length > 0
        ? sentences.map((s) => (s.length > 48 ? `${s.slice(0, 47)}…` : s))
        : [
            '先扫一眼本节每段的第一句话，抓个大致走向就行。',
            '遇到长篇铺垫不用逐字抠，放快速度过掉。',
          ],
    pacingAdvice: '离线状态下先抓本节段首句，或者直接切听书让耳朵带你过这段。',
    suggestTts: true,
    ttsReason: '点下方「切听书闭眼听」，最容易把走神拉回来。',
  };
}

function normalizeMood(raw: string | undefined): NoeMood {
  if (raw === 'reading' || raw === 'witty' || raw === 'celebrate' || raw === 'rest') {
    return raw;
  }
  return 'witty';
}
