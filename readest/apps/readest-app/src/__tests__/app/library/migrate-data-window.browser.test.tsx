import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import {
  MigrateDataWindow,
  setMigrateDataDirDialogVisible,
} from '@/app/library/components/MigrateDataWindow';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string, options?: Record<string, string | number>) => {
    if (!options) return key;
    return key.replace(/{{(\w+)}}/g, (_match, name) => String(options[name] ?? ''));
  },
}));

const appService = {
  isAndroidApp: false,
  isDesktopApp: true,
  distChannel: 'github',
  resolveFilePath: vi.fn(async () => '/current/data/dir'),
  readDirectory: vi.fn(async () => []),
};

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ appService, envConfig: {} }),
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: {}, setSettings: vi.fn(), saveSettings: vi.fn() }),
}));

vi.mock('@tauri-apps/api/path', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/path')>()),
  documentDir: vi.fn(async () => '/docs'),
  join: vi.fn(async (...parts: string[]) => parts.join('/')),
}));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: vi.fn() }));
vi.mock('@tauri-apps/plugin-opener', () => ({ revealItemInDir: vi.fn() }));
vi.mock('@/utils/bridge', () => ({
  getExternalSDCardPath: vi.fn(async () => ({ path: '' })),
  selectDirectory: vi.fn(),
}));
vi.mock('@/utils/permission', () => ({ requestStoragePermission: vi.fn(async () => true) }));

vi.mock('@/store/themeStore', () => ({
  useThemeStore: () => ({
    systemUIVisible: false,
    statusBarHeight: 0,
    safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
  }),
}));
vi.mock('@/store/deviceStore', () => ({
  useDeviceControlStore: () => ({
    acquireBackKeyInterception: vi.fn(),
    releaseBackKeyInterception: vi.fn(),
  }),
}));
vi.mock('@tauri-apps/plugin-haptics', () => ({ impactFeedback: vi.fn() }));

import Dialog from '@/components/Dialog';
import { page, userEvent } from 'vitest/browser';
import '@/styles/globals.css';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-eink');
});

const cases = [390, 1100].flatMap((width) =>
  ['light', 'dark'].flatMap((theme) =>
    [false, true].flatMap((eink) =>
      [false, true].map((nested) => ({ width, theme, eink, nested })),
    ),
  ),
);

it.each(
  cases,
)('opens migration above settings at $width / $theme / eink=$eink / nested=$nested', async ({
  width,
  theme,
  eink,
  nested,
}) => {
  await page.viewport(width, 844);
  document.documentElement.dataset['theme'] = theme;
  document.documentElement.dataset['eink'] = String(eink);
  const closeSettings = vi.fn();
  render(
    <>
      <Dialog isOpen title='Settings' className='z-[110]!' onClose={closeSettings}>
        <p>Reading Assistant integration</p>
        {nested && <MigrateDataWindow />}
      </Dialog>
      {!nested && <MigrateDataWindow />}
    </>,
  );
  await act(async () => setMigrateDataDirDialogVisible(true));
  const cancel = await screen.findByRole('button', { name: 'Cancel' });
  const migration = screen.getByRole('dialog', { name: 'Change Data Location' });
  await expect
    .poll(() => {
      const rect = cancel.getBoundingClientRect();
      return migration.contains(
        document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2),
      );
    })
    .toBe(true);
  await userEvent.click(cancel);
  await expect.poll(() => migration.getAttribute('open')).toBeNull();
  expect(closeSettings).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy();
});
