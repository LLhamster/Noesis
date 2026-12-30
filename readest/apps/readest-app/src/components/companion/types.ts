export type NoeMood = 'reading' | 'witty' | 'celebrate' | 'rest';

export type NoeNudgeKind =
  | 'library-welcome'
  | 'reader-open'
  | 'reunion'
  | 'chapter-complete'
  | 'halfway'
  | 'long-session'
  | 'timer-done'
  | 'late-night';

export type NoeNudgeAction = 'recap' | 'tts';

export interface NoeNudge {
  id: string;
  kind: NoeNudgeKind;
  mood: NoeMood;
  text: string;
  createdAt: number;
  action?: NoeNudgeAction;
}

export interface LibraryBookSnapshot {
  id: string;
  title: string;
  author?: string;
  progressPercent?: number;
  updatedAt?: number;
}

export type NoeRecommendMode = 'SMART' | 'BOOKSHELF_ONLY' | 'DISCOVER_EXTERNAL';

export interface NoeRecommendationItem {
  source: 'BOOKSHELF' | 'EXTERNAL';
  bookId?: string | number | null;
  bookHash?: string | null;
  cloudDrivePath?: string | null;
  format?: string | null;
  title: string;
  author?: string | null;
  statusBadge?: string | null;
  reason: string;
}

export interface NoeChatTurn {
  role: 'user' | 'assistant';
  content: string;
  recommendations?: NoeRecommendationItem[];
  mood?: NoeMood;
}

export interface NoeWishlistItem {
  id: string | number;
  title: string;
  author?: string | null;
  reason?: string | null;
  createdAt?: string | number;
}

export interface NoeReaderRecapResult {
  reply: string;
  moodState: NoeMood;
  storySoFar: string;
  keyAnchors: string[];
  resumeCue: string;
}

export interface NoeReaderRescueResult {
  reply: string;
  moodState: NoeMood;
  sectionMap: string[];
  pacingAdvice: string;
  suggestTts: boolean;
  ttsReason: string;
}

export type NoeReaderTimerState =
  | {
      mode: 'minutes';
      bookKey: string;
      minutes: number;
      remainingMs: number;
      runningSinceMs: number | null;
      pausedAtMs: number | null;
    }
  | {
      mode: 'chapter';
      bookKey: string;
      armedSectionHref: string | null;
    };
