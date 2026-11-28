import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { eventDispatcher } from '@/utils/event';
import ReadingQuoteReturn from '@/app/reader/components/ReadingQuoteReturn';

const navigate = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (text: string) => text }));
vi.mock('@/store/readerStore', () => ({
  useReaderStore: (select: (state: unknown) => unknown) => select({ getView: () => ({}) }),
}));
vi.mock('@/services/readingAssistant/quoteNavigation', () => ({
  navigateReadingPosition: navigate,
}));
const show = async (bookKey = 'book', cfi: string | null = 'original-cfi') => {
  await act(async () => {
    await eventDispatcher.dispatch(`reading-quote-return:${bookKey}`, cfi);
  });
};
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('offers a precise return in the reading page, then removes the prompt', async () => {
  render(
    <ReadingQuoteReturn bookKey='book' gridInsets={{ top: 0, bottom: 24, left: 0, right: 0 }} />,
  );
  await show('other-book');
  expect(screen.queryByRole('button', { name: 'Return to reading position' })).toBeNull();
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Return to reading position' }));
  await act(async () => {});
  expect(navigate).toHaveBeenCalledWith({}, 'original-cfi');
  expect(screen.queryByRole('button', { name: 'Return to reading position' })).toBeNull();
});

it('expires after 20 seconds, resets for a new jump, and can be closed without navigation', async () => {
  vi.useFakeTimers();
  render(
    <ReadingQuoteReturn bookKey='book' gridInsets={{ top: 0, bottom: 0, left: 0, right: 0 }} />,
  );
  await show();
  act(() => {
    vi.advanceTimersByTime(19999);
  });
  expect(screen.getByRole('button', { name: 'Return to reading position' })).toBeTruthy();
  await show();
  act(() => {
    vi.advanceTimersByTime(19999);
  });
  expect(screen.getByRole('button', { name: 'Return to reading position' })).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(screen.queryByRole('button', { name: 'Return to reading position' })).toBeNull();
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss return to reading position' }));
  expect(screen.queryByRole('button', { name: 'Return to reading position' })).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
});
