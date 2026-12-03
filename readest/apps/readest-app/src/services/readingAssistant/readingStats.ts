import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { isTauriAppPlatform } from '@/services/environment';
import { StatisticsDb } from '@/services/statistics/statisticsDb';
import {
  clearReadingAssistantSession,
  getReadingAssistantSession,
  ReadingAssistantError,
} from './client';
import { getReadingAssistantBookId } from './library';

const DEVICE_ID_STORAGE_KEY = 'reading_assistant_stats_device_id';

export type ReportRange = 'week' | 'month' | 'year' | 'all';

import type {
  ChapterBehaviorSnapshot,
  ViewportKind,
} from '@/services/statistics/readingBehaviorAccumulator';

export interface ReadingStatsBucketInput {
  bookId?: number;
  bookHash: string;
  date: string;
  hour: number;
  durationSeconds: number;
  pagesRead: number;
}

export interface ReadingChapterBehaviorInput {
  bookId?: number;
  bookHash: string;
  chapterIndex: number;
  date: string;
  effectiveDurationSeconds: number;
  charactersRead: number;
  backtrackCount: number;
  repeatDwellCount: number;
  tocJumpCount: number;
  lookupCount: number;
  longestFocusSeconds: number;
  viewportKind?: ViewportKind;
}

export interface ReadingReportOverview {
  totalSeconds: number;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  booksCount: number;
  pagesRead: number;
  aiQuestionsCount: number;
  annotationsCount: number;
}

export interface ReadingReportDomainStat {
  domain: string;
  durationSeconds: number;
  percentage: number;
  bookCount: number;
}

export interface ReadingReportBookStat {
  bookId: number;
  title: string;
  author: string;
  coverUrl: string | null;
  domain: string;
  domainSource: 'AI' | 'USER' | string;
  durationSeconds: number;
  pagesRead: number;
  lastReadDate: string | null;
}

export interface ReadingReportHourlyStat {
  hour: number;
  durationSeconds: number;
}

export interface ReadingReportWeekdayStat {
  weekday: number;
  durationSeconds: number;
}

export interface ReadingReportDailyStat {
  date: string;
  durationSeconds: number;
}

export interface ReadingReportHighlights {
  topBook: ReadingReportBookStat | null;
  peakDay: ReadingReportDailyStat | null;
  favoriteSlot: 'morning' | 'afternoon' | 'evening' | 'late_night' | string | null;
}

export interface ReadingStatsReport {
  range: ReportRange;
  startDate: string | null;
  endDate: string | null;
  overview: ReadingReportOverview;
  domains: ReadingReportDomainStat[];
  books: ReadingReportBookStat[];
  hourlyDistribution: ReadingReportHourlyStat[];
  weekdayDistribution: ReadingReportWeekdayStat[];
  dailyTimeline: ReadingReportDailyStat[];
  highlights: ReadingReportHighlights;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const getFetch = (): typeof globalThis.fetch =>
  (isTauriAppPlatform()
    ? tauriFetch
    : globalThis.fetch.bind(globalThis)) as typeof globalThis.fetch;

const authorizedRequest = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const session = getReadingAssistantSession();
  if (!session) throw new ReadingAssistantError('Please sign in again', 401);
  const response = await getFetch()(`${session.serverUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${session.token}`,
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (response.status === 401) {
    clearReadingAssistantSession();
    throw new ReadingAssistantError('Please sign in again', 401);
  }
  const envelope: unknown = await response.json();
  if (!isRecord(envelope) || typeof envelope['code'] !== 'number') {
    throw new ReadingAssistantError('The server returned an invalid response', response.status);
  }
  if (!response.ok || envelope['code'] !== 0) {
    throw new ReadingAssistantError(
      typeof envelope['message'] === 'string' ? envelope['message'] : 'Request failed',
      response.status,
    );
  }
  return envelope['data'] as T;
};

export const getReadingStatsDeviceId = (): string => {
  if (typeof window === 'undefined' || !window.localStorage) {
    return 'readest-device';
  }
  const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
  if (existing && existing.trim()) return existing;
  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
  return generated;
};

const toLocalDateKey = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const buildReadingStatsBuckets = (
  rows: { bookMd5: string; quarter: number; seconds: number; pages: number }[],
  resolveBookId: (bookMd5: string) => number | null = getReadingAssistantBookId,
): ReadingStatsBucketInput[] => {
  const merged = new Map<string, ReadingStatsBucketInput>();
  for (const row of rows) {
    if (!row.bookMd5 || row.seconds <= 0) continue;
    const localDate = new Date(row.quarter * 900 * 1000);
    const date = toLocalDateKey(localDate);
    const hour = localDate.getHours();
    const key = `${row.bookMd5}|${date}|${hour}`;
    const bookId = resolveBookId(row.bookMd5) ?? undefined;
    const existing = merged.get(key);
    if (existing) {
      existing.durationSeconds += Math.round(row.seconds);
      existing.pagesRead += Math.max(0, Math.round(row.pages));
    } else {
      merged.set(key, {
        ...(bookId ? { bookId } : {}),
        bookHash: row.bookMd5,
        date,
        hour,
        durationSeconds: Math.round(row.seconds),
        pagesRead: Math.max(0, Math.round(row.pages)),
      });
    }
  }
  return [...merged.values()];
};

export const buildChapterBehaviorInputs = (
  bookHash: string,
  snapshots: ChapterBehaviorSnapshot[],
  resolveBookId: (bookMd5: string) => number | null = getReadingAssistantBookId,
): ReadingChapterBehaviorInput[] => {
  if (!bookHash || snapshots.length === 0) return [];
  const bookId = resolveBookId(bookHash) ?? undefined;
  return snapshots
    .filter(
      (s) =>
        s.effectiveDurationSeconds > 0 ||
        s.backtrackCount > 0 ||
        s.tocJumpCount > 0 ||
        s.lookupCount > 0,
    )
    .map((s) => ({
      ...(bookId ? { bookId } : {}),
      bookHash,
      chapterIndex: s.chapterIndex,
      date: s.date,
      effectiveDurationSeconds: s.effectiveDurationSeconds,
      charactersRead: s.charactersRead,
      backtrackCount: s.backtrackCount,
      repeatDwellCount: s.repeatDwellCount,
      tocJumpCount: s.tocJumpCount,
      lookupCount: s.lookupCount,
      longestFocusSeconds: s.longestFocusSeconds,
      ...(s.viewportKind ? { viewportKind: s.viewportKind } : {}),
    }));
};

export const syncReadingAssistantStats = async (
  db: StatisticsDb,
  chapterBehaviors: ReadingChapterBehaviorInput[] = [],
): Promise<{ syncedBuckets: number; resolvedBooks: number; syncedChapterBehaviors?: number } | null> => {
  if (!getReadingAssistantSession()) return null;
  const rows = await db.getBookHourBuckets();
  const buckets = buildReadingStatsBuckets(rows);
  if (buckets.length === 0 && chapterBehaviors.length === 0) {
    return { syncedBuckets: 0, resolvedBooks: 0, syncedChapterBehaviors: 0 };
  }
  return authorizedRequest<{
    syncedBuckets: number;
    resolvedBooks: number;
    syncedChapterBehaviors?: number;
  }>('/api/user/reading-stats/sync', {
    method: 'POST',
    body: JSON.stringify({
      deviceId: getReadingStatsDeviceId(),
      buckets,
      ...(chapterBehaviors.length > 0 ? { chapterBehaviors } : {}),
    }),
  });
};

export const fetchReadingStatsReport = async (params: {
  range: ReportRange;
  year?: number;
  month?: number;
  date?: string;
}): Promise<ReadingStatsReport> => {
  const search = new URLSearchParams({ range: params.range });
  if (params.year) search.set('year', String(params.year));
  if (params.month) search.set('month', String(params.month));
  if (params.date) search.set('date', params.date);
  return authorizedRequest<ReadingStatsReport>(`/api/user/reading-stats/report?${search.toString()}`);
};

export const fetchReadingDomains = async (): Promise<string[]> => {
  return authorizedRequest<string[]>('/api/user/reading-stats/domains');
};

export const updateBookDomain = async (
  bookId: number,
  domain: string,
): Promise<{ bookId: number; domain: string; domainSource: string }> => {
  return authorizedRequest<{ bookId: number; domain: string; domainSource: string }>(
    `/api/user/books/${bookId}/domain`,
    {
      method: 'PUT',
      body: JSON.stringify({ domain }),
    },
  );
};

export const resetBookDomain = async (
  bookId: number,
): Promise<{ bookId: number; domain: string; domainSource: string }> => {
  return authorizedRequest<{ bookId: number; domain: string; domainSource: string }>(
    `/api/user/books/${bookId}/domain`,
    {
      method: 'DELETE',
    },
  );
};

export interface ReadingCoachInsights {
  behaviorTrackingEnabled: boolean;
  sampleStatus: string;
  readingSampleCount: number;
  qaSampleCount: number;
  baselineCharsPerMinute: number;
  focusTier: string | null;
  learnedPreferences: { key: string; label: string; value: string }[];
  recommendations: { code: string; title: string; detail: string }[];
}

export const fetchReadingCoachInsights = async (): Promise<ReadingCoachInsights> =>
  authorizedRequest<ReadingCoachInsights>('/api/user/reading-coach/insights');

export const updateBehaviorTrackingEnabled = async (
  enabled: boolean,
): Promise<ReadingCoachInsights> =>
  authorizedRequest<ReadingCoachInsights>('/api/user/reading-coach/tracking', {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  });

export const resetBehaviorProfile = async (): Promise<void> => {
  await authorizedRequest<null>('/api/user/reading-coach/profile', {
    method: 'DELETE',
  });
};
