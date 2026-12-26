import { create } from 'zustand';
import type {
  NoeChatTurn,
  NoeMood,
  NoeNudge,
  NoeReaderTimerState,
  NoeRecommendMode,
} from './types';

interface NoeState {
  mood: NoeMood;
  activeNudge: NoeNudge | null;
  lastReaderNudge: NoeNudge | null;
  isPopoverOpen: boolean;
  recommendMode: NoeRecommendMode;
  turns: NoeChatTurn[];
  lastLibraryNudgeAt: number;
  lastReaderNudgeAt: number;
  lastLongSessionAlertAt: number;
  mutedBookKey: string | null;
  readerTimer: NoeReaderTimerState | null;
  pendingReaderAction: 'recap' | 'rescue' | null;
  setMood: (mood: NoeMood) => void;
  showNudge: (nudge: NoeNudge, scope: 'library' | 'reader') => void;
  dismissNudge: () => void;
  setPopoverOpen: (open: boolean) => void;
  setRecommendMode: (mode: NoeRecommendMode) => void;
  appendTurn: (turn: NoeChatTurn) => void;
  clearTurns: () => void;
  setMutedBookKey: (bookKey: string | null) => void;
  setReaderTimer: (timer: NoeReaderTimerState | null) => void;
  setPendingReaderAction: (action: 'recap' | 'rescue' | null) => void;
}

const MAX_IN_MEMORY_TURNS = 8;

export const useNoeStore = create<NoeState>((set) => ({
  mood: 'reading',
  activeNudge: null,
  lastReaderNudge: null,
  isPopoverOpen: false,
  recommendMode: 'SMART',
  turns: [],
  lastLibraryNudgeAt: 0,
  lastReaderNudgeAt: 0,
  lastLongSessionAlertAt: 0,
  mutedBookKey: null,
  readerTimer: null,
  pendingReaderAction: null,

  setMood: (mood) => set({ mood }),

  showNudge: (nudge, scope) =>
    set((state) => ({
      mood: nudge.mood,
      activeNudge: nudge,
      lastReaderNudge: scope === 'reader' ? nudge : state.lastReaderNudge,
      lastLibraryNudgeAt: scope === 'library' ? nudge.createdAt : state.lastLibraryNudgeAt,
      lastReaderNudgeAt: scope === 'reader' ? nudge.createdAt : state.lastReaderNudgeAt,
      lastLongSessionAlertAt:
        nudge.kind === 'long-session' ? nudge.createdAt : state.lastLongSessionAlertAt,
    })),

  dismissNudge: () => set({ activeNudge: null }),

  setPopoverOpen: (open) =>
    set((state) => ({
      isPopoverOpen: open,
      activeNudge: open ? null : state.activeNudge,
    })),

  setRecommendMode: (mode) => set({ recommendMode: mode }),

  appendTurn: (turn) =>
    set((state) => ({
      turns: [...state.turns, turn].slice(-MAX_IN_MEMORY_TURNS),
      mood: turn.mood ?? state.mood,
    })),

  clearTurns: () => set({ turns: [] }),

  setMutedBookKey: (bookKey) => set({ mutedBookKey: bookKey }),

  setReaderTimer: (timer) => set({ readerTimer: timer }),

  setPendingReaderAction: (action) => set({ pendingReaderAction: action }),
}));
