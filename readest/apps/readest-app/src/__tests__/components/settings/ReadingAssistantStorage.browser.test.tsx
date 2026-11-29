import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import ReadingAssistantBookSync from '@/components/settings/integrations/ReadingAssistantBookSync';
import { page, userEvent } from 'vitest/browser';
import ReadingAssistantStorage from '@/components/settings/integrations/ReadingAssistantStorage';
import '@/styles/globals.css';

const path = `/library/${'long-folder-name/'.repeat(12)}Data/Books`;
const account = `${'long-account-name'.repeat(4)}@example.test`;
vi.mock('@/services/readingAssistant/bookSync', () => ({
  syncBooksToBackend: vi
    .fn()
    .mockResolvedValue({ imported: 1, indexed: 1, skipped: 0, failures: [], cancelled: false }),
}));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/services/environment', () => ({ isWebAppPlatform: () => false }));
vi.mock('@/context/EnvContext', () => {
  const appService = { canCustomizeRootDir: true, resolveFilePath: async () => path };
  return { useEnv: () => ({ appService }) };
});
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({ settings: { googleDrive: { accountLabel: account } } }),
}));
vi.mock('@/app/library/components/MigrateDataWindow', () => ({
  MigrateDataWindow: () => <div id='migrate_data_dir_window' />,
  setMigrateDataDirDialogVisible: vi.fn(),
}));
vi.mock('@/components/settings/integrations/GoogleDriveForm', () => ({
  default: () => <button type='button'>Disconnect Google Drive</button>,
}));

const cases = [390, 1100].flatMap((width) =>
  ['light', 'dark'].flatMap((theme) =>
    [false, true].flatMap((eink) => ['ltr', 'rtl'].map((dir) => ({ width, theme, eink, dir }))),
  ),
);

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-eink');
});

it.each(cases)('shows full storage details at $width / $theme / eink=$eink / $dir', async ({
  width,
  theme,
  eink,
  dir,
}) => {
  await page.viewport(width, 844);
  document.documentElement.dataset['theme'] = theme;
  document.documentElement.dataset['eink'] = String(eink);
  render(
    <div dir={dir} data-testid='storage' style={{ width: Math.min(width - 24, 600), margin: 12 }}>
      <ReadingAssistantStorage target='local' />
      <ReadingAssistantStorage target='gdrive' />
      <ReadingAssistantBookSync
        target='gdrive'
        busy={false}
        onBusyChange={() => {}}
        onComplete={async () => {}}
      />
    </div>,
  );
  const pathText = await screen.findByText(path);
  const accountText = screen.getByText(account);
  const frame = screen.getByTestId('storage');
  expect(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth + 1);
  for (const text of [pathText, accountText]) {
    expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth + 1);
    expect(getComputedStyle(text).webkitLineClamp).not.toBe('1');
  }
  fireEvent.click(screen.getByRole('button', { name: 'Manage Google Drive' }));
  expect(screen.getByRole('button', { name: 'Disconnect Google Drive' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Sync books to backend' }));
  await screen.findByRole('status');
  expect(frame.scrollWidth).toBeLessThanOrEqual(frame.clientWidth + 1);
});
