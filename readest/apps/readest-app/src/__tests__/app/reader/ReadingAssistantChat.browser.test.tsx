import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import ReadingQuoteReturn from '@/app/reader/components/ReadingQuoteReturn';
import { eventDispatcher } from '@/utils/event';
import ReadingAssistantChat from '@/app/reader/components/notebook/ReadingAssistantChat';
import '@/styles/globals.css';

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (text: string) => text }));
vi.mock('@/store/readerProgressStore', () => ({ useBookProgress: () => null }));
vi.mock('@/store/readerStore', () => ({
  useReaderStore: (select: (state: { getView: () => null }) => unknown) =>
    select({ getView: () => null }),
}));
vi.mock('@/store/bookDataStore', () => ({
  useBookDataStore: (select: (state: { getBookData: () => null }) => unknown) =>
    select({ getBookData: () => null }),
}));
vi.mock('@/services/readingAssistant/selection', () => ({
  getReadingAssistantSelection: () => '',
}));
vi.mock('@/services/readingAssistant/client', () => ({
  getReadingAssistantSession: () => null,
  ReadingAssistantError: class extends Error {},
}));
vi.mock('@/services/readingAssistant/userState', () => ({
  fetchReadingAssistantProgress: vi.fn(),
  saveReadingAssistantProgress: vi.fn(),
  listReadingAssistantAnnotations: vi.fn(),
  createReadingAssistantAnnotation: vi.fn(),
  deleteReadingAssistantAnnotation: vi.fn(),
  updateReadingAssistantAnnotation: vi.fn(),
}));
vi.mock('@/services/readingAssistant/ai', () => ({
  getReadingAnswerMode: () => 'deep',
  saveReadingAnswerMode: vi.fn(),
  askReadingAssistant: vi.fn(),
  stopReadingAnswer: vi.fn(),
  createReadingConversation: vi.fn(),
  listReadingConversations: async () => [
    { id: 'session', title: 'Reading session', defaultConversation: true },
  ],
  getReadingConversation: async () => ({
    before: null,
    turns: Array.from({ length: 8 }, (_, index) => ({
      id: index + 1,
      chapterIndex: 1,
      question: `Question ${index + 1}: Why does the author use this example?`,
      answer: `${'The example connects the current paragraph with the argument in the previous chapter.\n'.repeat(4)}https://example.org/${'long-path-'.repeat(30)}`,
      selectedText: null,
      sources: ['Chapter 1'],
      status: 'completed',
    })),
  }),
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

it.each(
  cases,
)('scrolls long conversations and distinguishes speakers at $width px / $theme / eink=$eink / $dir', async ({
  width,
  theme,
  eink,
  dir,
}) => {
  await page.viewport(width, 844);
  document.documentElement.dataset['theme'] = theme;
  document.documentElement.dataset['eink'] = String(eink);
  render(
    <div
      data-testid='notebook-frame'
      dir={dir}
      className='flex flex-col'
      style={{ height: 560, width: Math.min(width - 24, 420), margin: 12 }}
    >
      <header className='shrink-0'>Notebook</header>
      <div className='flex min-h-0 flex-1 flex-col'>
        <ReadingAssistantChat bookKey='local-book' bookId={22} />
      </div>
      <footer className='shrink-0'>Notes / AI</footer>
    </div>,
  );
  await screen.findByText('Question 8: Why does the author use this example?');
  const frame = screen.getByTestId('notebook-frame');
  const panel = screen.getByRole('heading', { name: 'Reading Assistant' }).closest('section')!;
  expect(panel.clientHeight).toBeGreaterThan(0);
  expect(panel.clientHeight).toBeLessThanOrEqual(frame.clientHeight);
  expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
  expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);

  const question = screen.getAllByRole('group', { name: 'Your question' })[0]!;
  const answer = screen.getAllByRole('group', { name: 'Assistant answer' })[0]!;
  expect(question.textContent).toContain('Question 1');
  expect(answer.textContent).toContain('The example connects');
  expect(getComputedStyle(question).borderTopWidth).toBe('1px');
  expect(getComputedStyle(answer).borderTopWidth).toBe('1px');
  if (!eink)
    expect(getComputedStyle(question).backgroundColor).not.toBe(
      getComputedStyle(answer).backgroundColor,
    );
  if (dir === 'ltr')
    expect(question.getBoundingClientRect().left).toBeGreaterThan(
      answer.getBoundingClientRect().left,
    );
  else
    expect(question.getBoundingClientRect().right).toBeLessThan(
      answer.getBoundingClientRect().right,
    );

  if (width === 390 && theme === 'light' && !eink && dir === 'ltr') {
    await page.screenshot({
      element: frame,
      path: '../../../../.next/reading-assistant-chat-light.png',
    });
  }
  panel.focus();
  await userEvent.keyboard('{End}');
  await expect.poll(() => panel.scrollTop).toBeGreaterThan(0);
  await expect
    .poll(() => screen.getByLabelText('Ask about this book').getBoundingClientRect().bottom)
    .toBeLessThanOrEqual(panel.getBoundingClientRect().bottom);
  const input = screen.getByLabelText('Ask about this book').getBoundingClientRect();
  const mode = screen.getByLabelText('Answer mode').getBoundingClientRect();
  const sendButton = screen.getByRole('button', { name: 'Ask Reading Assistant' });
  const send = sendButton.getBoundingClientRect();
  const composer = screen
    .getByLabelText('Ask about this book')
    .closest('form')!
    .getBoundingClientRect();
  expect(send.width).toBe(36);
  expect(send.height).toBe(36);
  expect(mode.top).toBeGreaterThanOrEqual(input.bottom);
  expect(Math.abs(mode.bottom - send.bottom)).toBeLessThanOrEqual(1);
  expect(composer.bottom - send.bottom).toBeLessThan(16);
  expect(sendButton.textContent?.trim()).toBe('');
  expect(sendButton.querySelector('svg')).toBeTruthy();
  if (dir === 'ltr') expect(composer.right - send.right).toBeLessThan(16);
  else expect(send.left - composer.left).toBeLessThan(16);
  if (width === 390 && theme === 'light' && !eink && dir === 'ltr') {
    await userEvent.fill(screen.getByLabelText('Ask about this book'), '请解释这段原文。');
    await page.screenshot({
      element: screen.getByRole('form', { name: 'Reading Assistant message' }),
      path: '../../../../.next/reading-assistant-composer.png',
    });
  }
  expect(input.top).toBeGreaterThanOrEqual(panel.getBoundingClientRect().top);
  expect(input.bottom).toBeLessThanOrEqual(panel.getBoundingClientRect().bottom);
});

it.each(
  cases,
)('places the return prompt at the reading-page bottom at $width px / $theme / eink=$eink / $dir', async ({
  width,
  theme,
  eink,
  dir,
}) => {
  await page.viewport(width, 844);
  document.documentElement.dataset['theme'] = theme;
  document.documentElement.dataset['eink'] = String(eink);
  render(
    <div
      data-testid='reading-frame'
      dir={dir}
      className='relative bg-base-100'
      style={{ height: 600, width: width - 24, margin: 12 }}
    >
      <ReadingQuoteReturn bookKey='book' gridInsets={{ top: 0, bottom: 24, left: 12, right: 12 }} />
    </div>,
  );
  await act(async () => {
    await eventDispatcher.dispatch('reading-quote-return:book', 'original-cfi');
  });
  const button = screen.getByRole('button', { name: 'Return to reading position' });
  const frame = screen.getByTestId('reading-frame').getBoundingClientRect();
  const prompt = button.closest('.eink-bordered')!;
  const rect = prompt.getBoundingClientRect();
  expect(frame.bottom - rect.bottom).toBe(36);
  expect(rect.left).toBeGreaterThanOrEqual(frame.left + 24);
  expect(rect.right).toBeLessThanOrEqual(frame.right - 24);
  if (eink) expect(getComputedStyle(prompt).borderTopWidth).toBe('1px');
  if (width === 390 && theme === 'light' && !eink && dir === 'ltr') {
    await page.screenshot({
      element: screen.getByTestId('reading-frame'),
      path: '../../../../.next/reading-quote-return.png',
    });
  }
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss return to reading position' }));
  expect(screen.queryByRole('button', { name: 'Return to reading position' })).toBeNull();
});
