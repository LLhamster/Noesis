import { afterEach, beforeEach, expect, it } from 'vitest';
import { DocumentLoader } from '@/libs/document';
import type { FoliateView } from '@/types/view';
import {
  navigateReadingPosition,
  openReadingQuote,
} from '@/services/readingAssistant/quoteNavigation';

const EPUB_URL = new URL('../../fixtures/data/sample-alice.epub', import.meta.url).href;
let view: FoliateView;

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

  expect(await openReadingQuote(view, quote, 'alice-fixture')).toBe('exact');
  expect(view.renderer.primaryIndex).toBe(quote.chapterIndex - 1);
  const content = view.renderer
    .getContents()
    .find((item) => item.index === quote.chapterIndex - 1)!;
  const restored = view.resolveCFI(quote.quoteCfi).anchor(content.doc);
  expect(restored.toString().trim()).toBe(quote.selectedText);

  await navigateReadingPosition(view, origin);
  expect(view.renderer.primaryIndex).toBe(0);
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
