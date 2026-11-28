import { createElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import ReadingQuoteReturn from '@/app/reader/components/ReadingQuoteReturn';
import { eventDispatcher } from '@/utils/event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { showDismissibleHighlight } from '@/app/reader/utils/transientHighlight';
import { DocumentLoader } from '@/libs/document';
import type { FoliateView } from '@/types/view';
import {
  navigateReadingPosition,
  getReadingPageKey,
  openReadingQuote,
} from '@/services/readingAssistant/quoteNavigation';

const EPUB_URL = new URL('../../fixtures/data/sample-alice.epub', import.meta.url).href;
let view: FoliateView;
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (text: string) => text }));
vi.mock('@/store/readerStore', () => ({
  useReaderStore: (select: (state: { getView: () => FoliateView }) => unknown) =>
    select({ getView: () => view }),
}));

const openBook = async () => {
  const bytes = await (await fetch(EPUB_URL)).arrayBuffer();
  const { book } = await new DocumentLoader(
    new File([bytes], 'alice.epub', { type: 'application/epub+zip' }),
  ).open();
  await import('foliate-js/view.js');
  view = document.createElement('foliate-view') as FoliateView;
  Object.assign(view.style, { width: '800px', height: '600px', display: 'block' });
  document.body.append(view);
  await view.open(book);
  await navigateReadingPosition(view, 0);
};

const savedQuote = async () => {
  for (let index = 2; index < view.book.sections.length; index++) {
    const doc = await view.book.sections[index]!.createDocument();
    const paragraph = Array.from(doc.querySelectorAll('p')).find(
      (element) => (element.textContent?.trim().length ?? 0) > 40,
    );
    if (!paragraph) continue;
    const range = doc.createRange();
    range.selectNodeContents(paragraph);
    return {
      chapterIndex: index + 1,
      quoteCfi: view.getCFI(index, range),
      selectedText: range.toString().trim(),
      bookFingerprint: 'alice-fixture',
    };
  }
  throw new Error('EPUB fixture has no paragraph to quote');
};

beforeEach(openBook);
afterEach(() => {
  cleanup();
  view?.close();
  view?.remove();
});

it('restores a saved CFI after reopening the EPUB and returns to the original section', async () => {
  const quote = await savedQuote();
  view.close();
  view.remove();
  await openBook();
  await expect.poll(() => view.lastLocation?.cfi).toBeTruthy();
  const origin = view.lastLocation!.cfi!;
  const originPage = getReadingPageKey(view);
  await navigateReadingPosition(view, origin);
  expect(getReadingPageKey(view)).toBe(originPage);

  expect(await openReadingQuote(view, quote, 'alice-fixture')).toBe('exact');
  expect(getReadingPageKey(view)).not.toBe(originPage);
  expect(view.renderer.primaryIndex).toBe(quote.chapterIndex - 1);
  const content = view.renderer
    .getContents()
    .find((item) => item.index === quote.chapterIndex - 1)!;
  const restored = view.resolveCFI(quote.quoteCfi).anchor(content.doc);
  expect(restored.toString().trim()).toBe(quote.selectedText);

  render(
    createElement(ReadingQuoteReturn, {
      bookKey: 'alice',
      gridInsets: { top: 0, bottom: 0, left: 0, right: 0 },
    }),
  );
  await act(async () => {
    await eventDispatcher.dispatch('reading-quote-return:alice', origin);
  });
  await userEvent.click(screen.getByRole('button', { name: 'Return to reading position' }));
  await expect.poll(() => view.renderer.primaryIndex).toBe(0);
  await expect
    .poll(() => screen.queryByRole('button', { name: 'Return to reading position' }))
    .toBeNull();
  expect(getReadingPageKey(view)).toBe(originPage);
});

it('falls back to a chapter for a changed file and stays in place for a missing chapter', async () => {
  const quote = await savedQuote();
  expect(await openReadingQuote(view, quote, 'different-file')).toBe('chapter');
  expect(view.renderer.primaryIndex).toBe(quote.chapterIndex - 1);
  const index = view.renderer.primaryIndex;
  expect(await openReadingQuote(view, { ...quote, quoteCfi: null, chapterIndex: 999 })).toBe(
    'unavailable',
  );
  expect(view.renderer.primaryIndex).toBe(index);
});

it('paints an exact quote and clears it from clicks in the book or outer window', async () => {
  const quote = await savedQuote();
  expect(await openReadingQuote(view, quote, 'alice-fixture')).toBe('exact');
  const content = view.renderer
    .getContents()
    .find((item) => item.index === quote.chapterIndex - 1)!;
  const overlay = content.overlayer as { element: SVGElement };
  const clear = await showDismissibleHighlight(view, quote.quoteCfi);
  expect(overlay.element.querySelector('g[fill="#facc15"] path')).toBeTruthy();
  await page.screenshot({ element: view, path: '../../../../.next/reading-quote-highlight.png' });
  const range = view.resolveCFI(quote.quoteCfi).anchor(content.doc);
  const rect = range.getClientRects()[0]!;
  content.doc.body.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      clientX: rect.left + 1,
      clientY: rect.top + 1,
    }),
  );
  expect(overlay.element.querySelector('g[fill="#facc15"]')).toBeTruthy();
  content.doc.body.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      clientX: 0,
      clientY: range.getBoundingClientRect().bottom + 50,
    }),
  );
  expect(overlay.element.querySelector('g[fill="#facc15"]')).toBeNull();
  clear?.();

  const again = await showDismissibleHighlight(view, quote.quoteCfi);
  expect(overlay.element.querySelector('g[fill="#facc15"]')).toBeTruthy();
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  expect(overlay.element.querySelector('g[fill="#facc15"]')).toBeNull();
  again?.();
});
