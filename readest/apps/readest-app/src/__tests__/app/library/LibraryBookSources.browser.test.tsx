import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import LibraryBookSources from '@/app/library/components/LibraryBookSources';
import { DocumentLoader } from '@/libs/document';
import type { Book } from '@/types/book';
import { page, userEvent } from 'vitest/browser';
import '@/styles/globals.css';
import { syncBooksToBackend } from '@/services/readingAssistant/bookSync';
import { openCloudBookOnline, downloadCloudBookToLocal } from '@/services/cloudBooks';

const state = vi.hoisted(() => ({
  cover: null as Blob | null,
  account: 'reader@example.test',
  navigate: vi.fn(),
  load: vi.fn(),
}));
vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({
    appService: { isAndroidApp: false },
    envConfig: {},
  }),
}));
vi.mock('@/store/deviceStore', () => ({
  useDeviceControlStore: () => ({
    acquireBackKeyInterception: vi.fn(),
    releaseBackKeyInterception: vi.fn(),
  }),
}));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/hooks/useAppRouter', () => ({ useAppRouter: () => ({}) }));
vi.mock('@/utils/nav', () => ({ navigateToReader: state.navigate }));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (
    select: (s: { settings: { googleDrive: { accountLabel: string } } }) => unknown,
  ) => select({ settings: { googleDrive: { accountLabel: state.account } } }),
}));
vi.mock('@/services/cloudBooks', () => ({
  loadCloudBookshelf: state.load,
  getCachedCloudBookshelf: () => undefined,
  loadCloudBookCover: async () => state.cover,
  openCloudBookOnline: vi.fn(),
  downloadCloudBookToLocal: vi.fn(),
  uploadLocalBookToCloud: vi.fn(),
}));

vi.mock('@/services/readingAssistant/bookSync', () => ({ syncBooksToBackend: vi.fn() }));
const cloud = {
  sourceHash: 'a',
  path: '/Readest/books/a/Online.epub',
  name: 'Online.epub',
  title: 'Online title ' + 'long-book-title-'.repeat(12),
  author: 'Writer',
};
const local: Book = {
  hash: 'local',
  format: 'EPUB',
  title: 'Local title',
  author: '',
  createdAt: 0,
  updatedAt: 0,
};

beforeAll(async () => {
  const fixture = new URL('../../fixtures/data/sample-alice.epub', import.meta.url).href;
  const file = new File([await (await fetch(fixture)).arrayBuffer()], 'Alice.epub');
  const { book } = await new DocumentLoader(file).open();
  try {
    state.cover = await book.getCover();
  } finally {
    await book.destroy?.();
  }
});
beforeEach(() => {
  vi.clearAllMocks();
  state.account = 'reader@example.test';
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  state.load.mockResolvedValue([cloud]);
  vi.mocked(openCloudBookOnline).mockResolvedValue({ ...local, hash: 'gdrive_a' });
  vi.mocked(syncBooksToBackend).mockResolvedValue({
    imported: 1,
    skipped: 0,
    failures: [],
    cancelled: false,
  });
});
afterEach(() => {
  cleanup();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});
const props = () => ({ onSourceChange: vi.fn() });

const cases = [390, 1100].flatMap((width) =>
  ['light', 'dark'].flatMap((theme) =>
    [false, true].flatMap((eink) => ['ltr', 'rtl'].map((dir) => ({ width, theme, eink, dir }))),
  ),
);
it.each(
  cases,
)('shows independent bookshelf controls at $width / $theme / eink=$eink / $dir', async ({
  width,
  theme,
  eink,
  dir,
}) => {
  await page.viewport(width, 844);
  document.documentElement.dataset['theme'] = theme;
  document.documentElement.dataset['eink'] = String(eink);
  const container = (source: 'local' | 'gdrive') => (
    <div
      data-testid='home'
      dir={dir}
      style={{ width: width - 24, height: 760, display: 'flex', flexDirection: 'column' }}
    >
      <LibraryBookSources source={source} {...props()} />
    </div>
  );
  const view = render(container('local'));
  const home = screen.getByTestId('home');
  expect(home.scrollWidth).toBeLessThanOrEqual(home.clientWidth + 1);
  expect(screen.getByRole('button', { name: 'Sync local books to backend' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Sync cloud books to backend' })).toBeNull();
  view.rerender(container('gdrive'));
  await screen.findByRole('button', { name: cloud.title });
  await waitFor(() =>
    expect(
      screen.getByRole<HTMLImageElement>('img', { name: cloud.title }).naturalWidth,
    ).toBeGreaterThan(0),
  );
  const nav = screen.getByRole('navigation', { name: 'Bookshelf source' });
  const navRect = nav.getBoundingClientRect();
  const homeRect = home.getBoundingClientRect();
  expect(navRect.bottom).toBeGreaterThan(homeRect.bottom - 2);
  const controls = nav.firstElementChild!.getBoundingClientRect();
  expect(
    Math.abs((controls.left + controls.right) / 2 - (homeRect.left + homeRect.right) / 2),
  ).toBeLessThan(2);
  expect(home.scrollWidth).toBeLessThanOrEqual(home.clientWidth + 1);
  if (!eink && dir === 'ltr' && theme === 'light') {
    await page.screenshot({ element: home, path: `../../../../.next/cloud-shelf-${width}.png` });
  }
  await userEvent.click(screen.getByRole('button', { name: cloud.title }));
  expect(openCloudBookOnline).toHaveBeenCalledWith(cloud);
  expect(downloadCloudBookToLocal).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Sync cloud books to backend' }));
  await waitFor(() =>
    expect(syncBooksToBackend).toHaveBeenCalledWith(
      'gdrive',
      expect.any(Function),
      expect.any(AbortSignal),
    ),
  );
  expect(home.scrollWidth).toBeLessThanOrEqual(home.clientWidth + 1);
});

it('allows opening a visible book before the remaining cloud listing completes', async () => {
  let finish: ((books: (typeof cloud)[]) => void) | undefined;
  state.load.mockImplementation(
    (_refresh: boolean, progress: (books: (typeof cloud)[]) => void) => {
      progress([cloud]);
      return new Promise<(typeof cloud)[]>((resolve) => {
        finish = resolve;
      });
    },
  );
  render(
    <div style={{ height: 760, display: 'flex', flexDirection: 'column' }}>
      <LibraryBookSources source='gdrive' {...props()} />
    </div>,
  );
  const card = await screen.findByRole('button', { name: cloud.title });
  expect(screen.getByRole('status', { name: 'Loading more books...' })).toBeTruthy();
  await userEvent.click(card);
  expect(state.navigate).toHaveBeenCalled();
  finish?.([cloud]);
  await waitFor(() =>
    expect(screen.queryByRole('status', { name: 'Loading more books...' })).toBeNull(),
  );
});
