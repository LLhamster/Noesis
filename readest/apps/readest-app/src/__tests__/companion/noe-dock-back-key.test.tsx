import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/utils/supabase', () => ({ supabase: {} }));

const state = vi.hoisted(() => ({
  acquireBackKeyInterception: vi.fn(),
  releaseBackKeyInterception: vi.fn(),
  isAndroidApp: true,
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({
    appService: { isAndroidApp: state.isAndroidApp, isMobile: true },
    envConfig: {},
  }),
}));

vi.mock('@/store/deviceStore', () => ({
  useDeviceControlStore: () => ({
    acquireBackKeyInterception: state.acquireBackKeyInterception,
    releaseBackKeyInterception: state.releaseBackKeyInterception,
  }),
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (select: (s: { settings: { noeCompanionEnabled: boolean } }) => unknown) =>
    select({ settings: { noeCompanionEnabled: true } }),
}));

vi.mock('@/store/themeStore', () => ({
  useThemeStore: (
    select: (s: { safeAreaInsets: { bottom: number }; isIPhoneDuo: boolean }) => unknown,
  ) => select({ safeAreaInsets: { bottom: 0 }, isIPhoneDuo: false }),
}));

vi.mock('@/store/libraryStore', () => ({
  useLibraryStore: (select: (s: { library: unknown[] }) => unknown) => select({ library: [] }),
}));

vi.mock('@/store/bookDataStore', () => ({
  useBookDataStore: (select: (s: { getBookData: () => null }) => unknown) =>
    select({ getBookData: () => null }),
}));

vi.mock('@/store/readerProgressStore', () => ({
  useBookProgress: () => null,
}));

vi.mock('@/helpers/settings', () => ({
  saveSysSettings: vi.fn(),
}));

import { NoeDock } from '@/components/companion/NoeDock';
import { useNoeStore } from '@/components/companion/noeStore';
import { useReaderStore } from '@/store/readerStore';
import { eventDispatcher } from '@/utils/event';

describe('NoeDock mobile Back key navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.isAndroidApp = true;
    useNoeStore.setState({
      isPopoverOpen: false,
      activeNudge: null,
      lastLibraryNudgeAt: Date.now(),
      lastReaderNudgeAt: Date.now(),
      mutedBookKey: null,
      readerTimer: null,
      pendingReaderAction: null,
    });
    useReaderStore.setState({
      hoveredBookKey: '',
      bottomBarTab: '',
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('in library: acquires back interception when Noe opens, closes Noe on Back, then releases interception so next Back exits app', () => {
    render(<NoeDock variant='library' popoverContent={<div>Library Noe Content</div>} />);

    // Closed initially: does not intercept Back (Android root Back exits app)
    expect(state.acquireBackKeyInterception).not.toHaveBeenCalled();

    // Open Noe popover
    fireEvent.click(screen.getByRole('button', { name: '打开阅读伴侣 Noe' }));
    expect(useNoeStore.getState().isPopoverOpen).toBe(true);
    expect(screen.getByText('Library Noe Content')).toBeTruthy();
    expect(state.acquireBackKeyInterception).toHaveBeenCalledTimes(1);

    // First Back closes Noe and is consumed
    let consumed = false;
    act(() => {
      consumed = eventDispatcher.dispatchSync('native-key-down', { keyName: 'Back', keyCode: 4 });
    });
    expect(consumed).toBe(true);
    expect(useNoeStore.getState().isPopoverOpen).toBe(false);
    expect(state.releaseBackKeyInterception).toHaveBeenCalledTimes(1);

    // Second Back is not consumed by Noe (passes through to OS to exit app)
    act(() => {
      consumed = eventDispatcher.dispatchSync('native-key-down', { keyName: 'Back', keyCode: 4 });
    });
    expect(consumed).toBe(false);
  });

  it('in reader: closes Noe first, then closes reader menu on next Back, then falls through to exit reader', () => {
    const bookKey = 'book-1';
    useReaderStore.setState({ hoveredBookKey: bookKey });

    // Simulate Reader.tsx & FooterBar.tsx native-key-down listeners registered before Noe opens
    const onExitReader = vi.fn();
    const readerBackListener = (event: CustomEvent) => {
      if (event.detail.keyName === 'Back') {
        if (useNoeStore.getState().isPopoverOpen) return false;
        const { hoveredBookKey, setHoveredBookKey } = useReaderStore.getState();
        if (hoveredBookKey) {
          setHoveredBookKey('');
        } else {
          onExitReader();
        }
        return true;
      }
      return false;
    };
    const footerBackListener = (event: CustomEvent) => {
      if (event.detail.keyName === 'Back') {
        if (useNoeStore.getState().isPopoverOpen) return false;
        useReaderStore.getState().setHoveredBookKey('');
        return true;
      }
      return false;
    };

    eventDispatcher.onSync('native-key-down', readerBackListener);
    eventDispatcher.onSync('native-key-down', footerBackListener);

    try {
      render(
        <NoeDock
          variant='reader'
          bookKey={bookKey}
          popoverContent={<div>Reader Noe Content</div>}
        />,
      );

      // Open Noe while reader menu is visible
      fireEvent.click(screen.getByRole('button', { name: '打开陪读管家 Noe' }));
      expect(useNoeStore.getState().isPopoverOpen).toBe(true);
      expect(useReaderStore.getState().hoveredBookKey).toBe(bookKey);

      // Even if FooterBar re-registers after Noe opened, Noe still closes first
      eventDispatcher.offSync('native-key-down', footerBackListener);
      eventDispatcher.onSync('native-key-down', footerBackListener);

      // Back #1: closes Noe only; reader menu stays open
      act(() => {
        eventDispatcher.dispatchSync('native-key-down', { keyName: 'Back', keyCode: 4 });
      });
      expect(useNoeStore.getState().isPopoverOpen).toBe(false);
      expect(useReaderStore.getState().hoveredBookKey).toBe(bookKey);
      expect(onExitReader).not.toHaveBeenCalled();

      // Back #2: closes reader menu; stays in reader
      act(() => {
        eventDispatcher.dispatchSync('native-key-down', { keyName: 'Back', keyCode: 4 });
      });
      expect(useReaderStore.getState().hoveredBookKey).toBe('');
      expect(onExitReader).not.toHaveBeenCalled();

      // Unsubscribe FooterBar (as FooterBar does when hoveredBookKey becomes '')
      eventDispatcher.offSync('native-key-down', footerBackListener);

      // Back #3: exits reader
      act(() => {
        eventDispatcher.dispatchSync('native-key-down', { keyName: 'Back', keyCode: 4 });
      });
      expect(onExitReader).toHaveBeenCalledTimes(1);
    } finally {
      eventDispatcher.offSync('native-key-down', footerBackListener);
      eventDispatcher.offSync('native-key-down', readerBackListener);
    }
  });

  it('closes Noe popover on Escape key and resets popover state on unmount', () => {
    const { unmount } = render(
      <NoeDock variant='library' popoverContent={<div>Library Noe Content</div>} />,
    );

    fireEvent.click(screen.getByRole('button', { name: '打开阅读伴侣 Noe' }));
    expect(useNoeStore.getState().isPopoverOpen).toBe(true);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useNoeStore.getState().isPopoverOpen).toBe(false);

    // Re-open and unmount: should cleanly reset isPopoverOpen and release back interception
    fireEvent.click(screen.getByRole('button', { name: '打开阅读伴侣 Noe' }));
    expect(useNoeStore.getState().isPopoverOpen).toBe(true);
    unmount();
    expect(useNoeStore.getState().isPopoverOpen).toBe(false);
    expect(state.releaseBackKeyInterception).toHaveBeenCalledTimes(2);
  });
});
