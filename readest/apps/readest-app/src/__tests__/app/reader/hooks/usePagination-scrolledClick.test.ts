import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type React from 'react';

const h = vi.hoisted(() => ({
  viewSettings: { scrolled: true, disableClick: false } as Record<string, unknown>,
  bookData: {} as Record<string, unknown>,
  hoveredBookKey: null as string | null,
  setHoveredBookKey: vi.fn(),
}));

vi.mock('@/utils/bridge', () => ({
  interceptKeys: vi.fn(),
  getScreenBrightness: vi.fn(),
  setScreenBrightness: vi.fn(),
  getCachedEinkRefreshSupported: () => false,
  refreshEinkScreen: vi.fn(),
}));
vi.mock('@/services/environment', () => ({
  isTauriAppPlatform: () => false,
}));
vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ appService: { isMobileApp: false } }),
}));
vi.mock('@/store/readerStore', () => ({
  useReaderStore: Object.assign(
    () => ({
      getViewSettings: () => h.viewSettings,
      getViewState: () => ({ inited: true }),
      hoveredBookKey: h.hoveredBookKey,
      setHoveredBookKey: h.setHoveredBookKey,
    }),
    { getState: () => ({ hoveredBookKey: h.hoveredBookKey }) },
  ),
}));
vi.mock('@/store/bookDataStore', () => ({
  useBookDataStore: () => ({ getBookData: () => h.bookData }),
}));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: Object.assign(
    (selector?: (s: { settings: Record<string, unknown> }) => unknown) => {
      const state = { settings: {} };
      return selector ? selector(state) : state;
    },
    { getState: () => ({ settings: {} }) },
  ),
}));
vi.mock('@/store/sidebarStore', () => ({
  useSidebarStore: Object.assign(() => ({}), { getState: () => ({ sideBarBookKey: 'book-1' }) }),
}));

import { usePagination } from '@/app/reader/hooks/usePagination';
import type { FoliateView } from '@/types/view';

const BOOK_KEY = 'book-1';

const setup = () => {
  const view = {
    renderer: {
      scrolled: Boolean(h.viewSettings['scrolled']),
      size: 800,
      columnCount: 1,
      scrollHeight: 800,
      clientHeight: 800,
      getAttribute: () => null,
      getContents: () => [],
    },
    book: { dir: 'ltr' as const, rendition: {} },
    next: vi.fn(() => Promise.resolve()),
    prev: vi.fn(() => Promise.resolve()),
  };
  const container = document.createElement('div');
  container.getBoundingClientRect = () => ({ left: 0, width: 1000 }) as DOMRect;
  const { result } = renderHook(() =>
    usePagination(BOOK_KEY, { current: view as unknown as FoliateView }, { current: container }),
  );
  return { view, handlePageFlip: result.current.handlePageFlip };
};

beforeEach(() => {
  h.viewSettings = { scrolled: true, disableClick: false };
  h.bookData = {};
  h.hoveredBookKey = null;
  h.setHoveredBookKey.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('usePagination in scrolled mode (Plan A)', () => {
  test('tapping left or right inside iframe toggles toolbar instead of jumping', async () => {
    const { view, handlePageFlip } = setup();

    await act(async () => {
      await handlePageFlip(
        new MessageEvent('message', {
          data: { bookKey: BOOK_KEY, type: 'iframe-single-click', screenX: 100 },
          source: window,
        }),
      );
      await handlePageFlip(
        new MessageEvent('message', {
          data: { bookKey: BOOK_KEY, type: 'iframe-single-click', screenX: 900 },
          source: window,
        }),
      );
    });

    expect(view.prev).not.toHaveBeenCalled();
    expect(view.next).not.toHaveBeenCalled();
    expect(h.setHoveredBookKey).toHaveBeenCalledTimes(2);
    expect(h.setHoveredBookKey).toHaveBeenCalledWith(BOOK_KEY);
  });

  test('clicking outer bottom/margin padding toggles toolbar instead of jumping', async () => {
    const { view, handlePageFlip } = setup();

    await act(async () => {
      await handlePageFlip({
        type: 'click',
        clientX: 900,
        clientY: 780,
      } as unknown as React.MouseEvent<HTMLDivElement, MouseEvent>);
    });

    expect(view.prev).not.toHaveBeenCalled();
    expect(view.next).not.toHaveBeenCalled();
    expect(h.setHoveredBookKey).toHaveBeenCalledWith(BOOK_KEY);
  });

  test('paginated mode still turns pages on outer margin click', async () => {
    h.viewSettings = { scrolled: false, disableClick: false };
    const { view, handlePageFlip } = setup();

    await act(async () => {
      await handlePageFlip({
        type: 'click',
        clientX: 900,
        clientY: 780,
      } as unknown as React.MouseEvent<HTMLDivElement, MouseEvent>);
    });

    expect(view.next).toHaveBeenCalledTimes(1);
    expect(h.setHoveredBookKey).not.toHaveBeenCalled();
  });
});
