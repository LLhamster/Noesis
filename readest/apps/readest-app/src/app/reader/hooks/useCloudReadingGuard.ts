import { useEffect, useRef } from 'react';
import { useReaderStore } from '@/store/readerStore';
import { useSettingsStore } from '@/store/settingsStore';
import { buildGoogleDriveProvider } from '@/services/sync/providers/gdrive/buildGoogleDriveProvider';
import {
  getCloudReadingSession,
  getCloudReadingSessions,
  invalidateCloudReadingSessions,
  isCloudReadingId,
  onCloudReadingInvalidated,
} from '@/services/cloudReadingSession';
import { eventDispatcher } from '@/utils/event';

export function useCloudReadingGuard(onUnavailable: () => void) {
  const lifecycle = useRef(0);
  const callback = useRef(onUnavailable);
  callback.current = onUnavailable;
  useEffect(() => {
    const generation = ++lifecycle.current;
    if (getCloudReadingSessions().length === 0) return;
    let disposed = false;
    let checking = false;
    const closeViews = (ids: string[], notify: boolean) => {
      const state = useReaderStore.getState();
      const keys = state.bookKeys.filter((key) => ids.includes(key.split('-')[0]!));
      for (const key of keys) {
        const view = state.getView(key);
        try {
          view?.close();
          view?.remove();
        } catch {
          /* The document may already be closing. */
        }
        eventDispatcher.dispatch('tts-stop', { bookKey: key });
        state.clearViewState(key);
      }
      if (!keys.length) return;
      const remaining = state.bookKeys.filter((key) => !keys.includes(key));
      state.setBookKeys(remaining);
      if (notify && !remaining.length) callback.current();
    };
    const unsubscribe = onCloudReadingInvalidated((ids) => closeViews(ids, true));
    const offline = () => invalidateCloudReadingSessions();
    window.addEventListener('offline', offline);
    const unsubscribeSettings = useSettingsStore.subscribe((state, previous) => {
      if (state.settings.googleDrive?.accountLabel !== previous.settings.googleDrive?.accountLabel)
        invalidateCloudReadingSessions();
    });
    const check = async () => {
      if (checking || disposed) return;
      const sessions = getCloudReadingSessions();
      if (!sessions.length) return;
      if (navigator.onLine === false) {
        offline();
        return;
      }
      checking = true;
      try {
        const provider = await buildGoogleDriveProvider();
        for (const session of sessions) {
          if (disposed || getCloudReadingSession(session.book.hash) !== session) continue;
          try {
            const account = useSettingsStore.getState().settings.googleDrive?.accountLabel;
            const available =
              account === session.account && provider && (await provider.head(session.cloudPath));
            if (!disposed && !available) invalidateCloudReadingSessions([session.book.hash]);
          } catch {
            if (!disposed) invalidateCloudReadingSessions([session.book.hash]);
          }
        }
      } catch {
        if (!disposed) invalidateCloudReadingSessions(sessions.map((session) => session.book.hash));
      } finally {
        checking = false;
      }
    };
    const timer = setInterval(() => void check(), 30_000);
    void check();
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('offline', offline);
      unsubscribeSettings();
      unsubscribe();
      // StrictMode replays effects without leaving the reader.
      queueMicrotask(() => {
        if (lifecycle.current !== generation) return;
        const ids = useReaderStore
          .getState()
          .bookKeys.map((key) => key.split('-')[0]!)
          .filter(isCloudReadingId);
        closeViews(ids, false);
        invalidateCloudReadingSessions(ids);
      });
    };
  }, []);
}
