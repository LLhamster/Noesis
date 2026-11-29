import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { syncBooksToBackend } from '@/services/readingAssistant/bookSync';
import ReadingAssistantForm from '@/components/settings/integrations/ReadingAssistantForm';
import { setMigrateDataDirDialogVisible } from '@/app/library/components/MigrateDataWindow';
import { importBookToCloud, listReadingAssistantBooks } from '@/services/readingAssistant/library';

const session = vi.hoisted(() => ({
  serverUrl: 'http://localhost:8080',
  token: 'token',
  username: 'reader',
  userId: 1,
  expiresAt: '2099-01-01T00:00:00Z',
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string, values?: Record<string, number>) =>
    key.replace(/{{(\w+)}}/g, (match, name) => String(values?.[name] ?? match)),
}));
vi.mock('@/services/readingAssistant/client', () => ({
  getReadingAssistantSession: () => session,
  validateReadingAssistantSession: async () => session,
  ReadingAssistantError: Error,
}));
vi.mock('@/services/readingAssistant/library', () => ({
  getReadingAssistantStorageTarget: () => 'gdrive',
  setReadingAssistantStorageTarget: vi.fn(),
  listReadingAssistantBooks: vi.fn().mockResolvedValue({ books: [], hasNext: false }),
  importBookToCloud: vi.fn(),
}));

afterEach(cleanup);

it('imports the whole selection, reports failures, and refreshes the catalog once', async () => {
  vi.mocked(importBookToCloud)
    .mockRejectedValueOnce(new Error('Upload failed'))
    .mockResolvedValueOnce('exists')
    .mockResolvedValueOnce('imported');

  render(<ReadingAssistantForm onBack={() => {}} />);
  await waitFor(() => expect(listReadingAssistantBooks).toHaveBeenCalledTimes(1));

  const input = screen.getByLabelText<HTMLInputElement>('Import to cloud');
  expect(input.multiple).toBe(true);
  const files = ['failed.epub', 'existing.epub', 'new.epub'].map(
    (name) => new File(['epub'], name),
  );
  fireEvent.change(input, { target: { files } });

  expect(
    await screen.findByText('Cloud import complete: 1 imported, 1 already in library, 1 failed.'),
  ).toBeTruthy();
  expect(screen.getByText('failed.epub: Upload failed')).toBeTruthy();
  expect(vi.mocked(importBookToCloud).mock.calls.map(([file]) => file)).toEqual(files);
  expect(listReadingAssistantBooks).toHaveBeenCalledTimes(2);
  expect(input.disabled).toBe(false);
});

it('refreshes the remote catalog when every selected book already exists', async () => {
  vi.mocked(importBookToCloud).mockReset().mockResolvedValue('exists');
  vi.mocked(listReadingAssistantBooks).mockClear();
  render(<ReadingAssistantForm onBack={() => {}} />);
  await waitFor(() => expect(listReadingAssistantBooks).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByLabelText('Import to cloud'), {
    target: { files: [new File(['epub'], 'existing.epub')] },
  });
  expect(
    await screen.findByText('Cloud import complete: 0 imported, 1 already in library, 0 failed.'),
  ).toBeTruthy();
  expect(listReadingAssistantBooks).toHaveBeenCalledTimes(2);
});

vi.mock('@/services/environment', () => ({ isWebAppPlatform: () => false }));

vi.mock('@/context/EnvContext', () => {
  const appService = {
    canCustomizeRootDir: true,
    resolveFilePath: async () => '/library/Data/Books',
  };
  return { useEnv: () => ({ appService }) };
});
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: () => ({
    settings: { googleDrive: { accountLabel: 'reader@example.test', enabled: true } },
  }),
}));
vi.mock('@/components/settings/integrations/GoogleDriveForm', () => ({
  default: () => <div>Google account settings</div>,
}));
vi.mock('@/app/library/components/MigrateDataWindow', () => ({
  MigrateDataWindow: () => <div id='migrate_data_dir_window'>Library migration</div>,
  setMigrateDataDirDialogVisible: vi.fn(),
}));

it('shows the connected Drive account and opens its real connection settings', async () => {
  render(<ReadingAssistantForm onBack={() => {}} />);
  expect(await screen.findByText('reader@example.test')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Manage Google Drive' }));
  expect(screen.getByText('Google account settings')).toBeTruthy();
});

it('shows the resolved local books directory and opens migration from the reader', async () => {
  vi.mocked(setMigrateDataDirDialogVisible).mockClear();
  render(<ReadingAssistantForm onBack={() => {}} />);
  fireEvent.change(screen.getByRole('combobox', { name: 'Storage target' }), {
    target: { value: 'local' },
  });
  expect(await screen.findByText('/library/Data/Books')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Change folder' }));
  expect(await screen.findByText('Library migration')).toBeTruthy();
  expect(setMigrateDataDirDialogVisible).toHaveBeenCalledWith(true);
});

it('reuses the library migration dialog instead of mounting another one', async () => {
  vi.mocked(setMigrateDataDirDialogVisible).mockClear();
  const dialog = document.createElement('div');
  dialog.id = 'migrate_data_dir_window';
  document.body.append(dialog);
  try {
    render(<ReadingAssistantForm onBack={() => {}} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Storage target' }), {
      target: { value: 'local' },
    });
    await screen.findByText('/library/Data/Books');
    fireEvent.click(screen.getByRole('button', { name: 'Change folder' }));
    expect(document.querySelectorAll('#migrate_data_dir_window')).toHaveLength(1);
    expect(screen.queryByText('Library migration')).toBeNull();
    expect(setMigrateDataDirDialogVisible).toHaveBeenCalledWith(true);
  } finally {
    dialog.remove();
  }
});

it('offers a book-only backend sync action beside the chosen source', async () => {
  render(<ReadingAssistantForm onBack={() => {}} />);
  expect(await screen.findByRole('button', { name: 'Sync books to backend' })).toBeTruthy();
});

vi.mock('@/services/readingAssistant/bookSync', () => ({
  syncBooksToBackend: vi
    .fn()
    .mockResolvedValue({ imported: 1, indexed: 1, skipped: 0, failures: [], cancelled: false }),
}));

it('syncs the selected local source and refreshes the backend catalog', async () => {
  vi.mocked(listReadingAssistantBooks).mockClear();
  vi.mocked(syncBooksToBackend).mockClear();
  render(<ReadingAssistantForm onBack={() => {}} />);
  await waitFor(() => expect(listReadingAssistantBooks).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByRole('combobox', { name: 'Storage target' }), {
    target: { value: 'local' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Sync books to backend' }));
  await screen.findByText(
    'Book sync complete: 1 registered, 1 indexed, 0 already ready, 0 failed.',
  );
  expect(syncBooksToBackend).toHaveBeenCalledWith(
    'local',
    expect.any(Function),
    expect.any(AbortSignal),
  );
  await waitFor(() => expect(listReadingAssistantBooks).toHaveBeenCalledTimes(2));
});

it('cancels a running book sync and allows a retry without changing sources mid-run', async () => {
  vi.mocked(syncBooksToBackend).mockImplementationOnce(
    async (_target, _progress, signal) =>
      new Promise((resolve) =>
        signal?.addEventListener(
          'abort',
          () =>
            resolve({
              imported: 0,
              indexed: 0,
              skipped: 0,
              failures: [],
              cancelled: true,
            }),
          { once: true },
        ),
      ),
  );
  render(<ReadingAssistantForm onBack={() => {}} />);
  const source = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Storage target' });
  fireEvent.click(screen.getByRole('button', { name: 'Sync books to backend' }));
  expect(source.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel sync' }));
  await screen.findByText('Book sync cancelled. You can retry to continue.');
  expect(source.disabled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Sync books to backend' }));
  await screen.findByText(
    'Book sync complete: 1 registered, 1 indexed, 0 already ready, 0 failed.',
  );
});
