import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CloudBookTransfers from '@/components/settings/integrations/CloudBookTransfers';
import { uploadLocalBookToCloud, downloadCloudBookToLocal } from '@/services/cloudBooks';
const state = vi.hoisted(() => ({
  service: {},
  local: { hash: 'local', format: 'EPUB', title: 'Local book' },
  cloud: { path: '/Readest/books/a/Cloud.epub', title: 'Cloud book' },
}));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (key: string) => key }));
vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ appService: state.service }) }));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (select: (state: unknown) => unknown) =>
    select({ settings: { googleDrive: { accountLabel: 'reader@example.test' } } }),
}));
vi.mock('@/store/libraryStore', () => ({
  useLibraryStore: { getState: () => ({ libraryLoaded: true, library: [state.local] }) },
}));
vi.mock('@/services/cloudBooks', () => ({
  localShelfBooks: async () => [state.local],
  loadCloudBookshelf: async () => [state.cloud],
  uploadLocalBookToCloud: vi.fn(),
  downloadCloudBookToLocal: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);
it('uploads a selected local book only when requested in integrations', async () => {
  render(<CloudBookTransfers target='local' />);
  await screen.findByRole('option', { name: 'Local book' });
  expect(uploadLocalBookToCloud).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'local' } });
  fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
  await waitFor(() => expect(uploadLocalBookToCloud).toHaveBeenCalledWith(state.local));
  expect(downloadCloudBookToLocal).not.toHaveBeenCalled();
});
it('downloads a selected cloud book only when requested in integrations', async () => {
  render(<CloudBookTransfers target='gdrive' />);
  await screen.findByRole('option', { name: 'Cloud book' });
  expect(downloadCloudBookToLocal).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: state.cloud.path } });
  fireEvent.click(screen.getByRole('button', { name: 'Download' }));
  await waitFor(() => expect(downloadCloudBookToLocal).toHaveBeenCalledWith(state.cloud));
  expect(uploadLocalBookToCloud).not.toHaveBeenCalled();
});
