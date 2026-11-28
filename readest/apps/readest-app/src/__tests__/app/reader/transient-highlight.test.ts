import { afterEach, describe, expect, it, vi } from 'vitest';
import { Overlayer } from 'foliate-js/overlayer.js';

import {
  showDismissibleHighlight,
  showTransientHighlight,
} from '@/app/reader/utils/transientHighlight';

afterEach(() => {
  vi.useRealTimers();
});

describe('showTransientHighlight', () => {
  it('highlights the clicked sentence and clears it after four seconds', async () => {
    vi.useFakeTimers();
    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = '<p>Before. Professor\nQuirrell! After.</p>';
    const text = doc.querySelector('p')!.firstChild!;
    const range = doc.createRange();
    range.setStart(text, 18);
    range.setEnd(text, 26);
    const overlayer = { add: vi.fn(), remove: vi.fn() };

    await showTransientHighlight(
      {
        resolveNavigation: vi.fn(() => ({ index: 0, anchor: () => range })),
        renderer: { getContents: () => [{ index: 0, doc, overlayer }] },
      } as never,
      'epubcfi(/6/2!/4/2:1)',
    );

    expect(overlayer.add).toHaveBeenCalledWith(
      'transient-highlight',
      expect.any(Range),
      Overlayer.highlight,
      { color: '#808080' },
    );
    expect(overlayer.add.mock.calls[0]?.[1].toString()).toBe('Professor\nQuirrell!');

    await vi.advanceTimersByTimeAsync(4000);
    expect(overlayer.remove).toHaveBeenCalledWith('transient-highlight');
  });

  it('highlights the footnote block when the href anchor resolves to an element', async () => {
    vi.useFakeTimers();
    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = '<p id="fn1">1. The footnote text.</p>';
    const overlayer = { add: vi.fn(), remove: vi.fn() };

    await showTransientHighlight(
      {
        resolveNavigation: vi.fn(() => ({ index: 0, anchor: () => doc.getElementById('fn1') })),
        renderer: { getContents: () => [{ index: 0, doc, overlayer }] },
      } as never,
      'chapter.xhtml#fn1',
    );

    expect(overlayer.add).toHaveBeenCalledWith(
      'transient-highlight',
      expect.any(Range),
      Overlayer.highlight,
      { color: '#808080' },
    );
    expect(overlayer.add.mock.calls[0]?.[1].toString()).toBe('1. The footnote text.');

    await vi.advanceTimersByTimeAsync(4000);
    expect(overlayer.remove).toHaveBeenCalledWith('transient-highlight');
  });

  it('highlights the enclosing block when the anchor is an inline marker', async () => {
    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = '<p><a id="fn2"></a>Second footnote.</p>';
    const overlayer = { add: vi.fn(), remove: vi.fn() };

    await showTransientHighlight(
      {
        resolveNavigation: vi.fn(() => ({ index: 0, anchor: () => doc.getElementById('fn2') })),
        renderer: { getContents: () => [{ index: 0, doc, overlayer }] },
      } as never,
      'chapter.xhtml#fn2',
    );

    expect(overlayer.add.mock.calls[0]?.[1].toString()).toBe('Second footnote.');
  });

  it('falls back to the parent when the anchor element has no text', async () => {
    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML =
      '<table><tbody><tr><td><a id="fn3"></a>Note in a cell.</td></tr></tbody></table>';
    const overlayer = { add: vi.fn(), remove: vi.fn() };

    await showTransientHighlight(
      {
        resolveNavigation: vi.fn(() => ({ index: 0, anchor: () => doc.getElementById('fn3') })),
        renderer: { getContents: () => [{ index: 0, doc, overlayer }] },
      } as never,
      'chapter.xhtml#fn3',
    );

    expect(overlayer.add.mock.calls[0]?.[1].toString()).toBe('Note in a cell.');
  });

  // Books converted from MOBI mark every link target with an empty <p> straight
  // under <body>; widening to the parent painted the whole multi-megabyte
  // section and froze the reader.
  it('highlights the next block instead of the whole body for an empty top-level marker', async () => {
    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML =
      '<p>Previous entry.</p><p><span id="filepos1"></span></p><h3>rapha</h3><p>Definition.</p>';
    const overlayer = { add: vi.fn(), remove: vi.fn() };

    await showTransientHighlight(
      {
        resolveNavigation: vi.fn(() => ({
          index: 0,
          anchor: () => doc.getElementById('filepos1'),
        })),
        renderer: { getContents: () => [{ index: 0, doc, overlayer }] },
      } as never,
      'text.html#filepos1',
    );

    expect(overlayer.add.mock.calls[0]?.[1].toString()).toBe('rapha');
  });

  it('does nothing for an empty top-level marker with no text after it', async () => {
    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = '<p>Previous entry.</p><p><span id="end"></span></p>';
    const overlayer = { add: vi.fn(), remove: vi.fn() };

    await showTransientHighlight(
      {
        resolveNavigation: vi.fn(() => ({ index: 0, anchor: () => doc.getElementById('end') })),
        renderer: { getContents: () => [{ index: 0, doc, overlayer }] },
      } as never,
      'text.html#end',
    );

    expect(overlayer.add).not.toHaveBeenCalled();
  });

  it('does nothing for section-only hrefs with no anchor element', async () => {
    const doc = document.implementation.createHTMLDocument();
    const overlayer = { add: vi.fn(), remove: vi.fn() };

    await showTransientHighlight(
      {
        resolveNavigation: vi.fn(() => ({ index: 0, anchor: () => 0 })),
        renderer: { getContents: () => [{ index: 0, doc, overlayer }] },
      } as never,
      'chapter.xhtml',
    );

    expect(overlayer.add).not.toHaveBeenCalled();
  });
});

const quoteHighlightFixture = () => {
  const doc = document.implementation.createHTMLDocument();
  doc.body.innerHTML = '<p>Before. Quoted words. After.</p>';
  const range = doc.createRange();
  range.setStart(doc.querySelector('p')!.firstChild!, 8);
  range.setEnd(doc.querySelector('p')!.firstChild!, 20);
  Object.defineProperty(range, 'getClientRects', { value: () => [new DOMRect(10, 20, 90, 20)] });
  const marks = new Set(['saved-annotation']);
  const overlayer = {
    add: vi.fn((key: string, _range: Range) => marks.add(key)),
    remove: vi.fn((key: string) => marks.delete(key)),
    hitTest: ({ x, y }: { x: number; y: number }) =>
      x >= 10 && x <= 100 && y >= 20 && y <= 40 ? ['foliate-search:reading-quote'] : [],
  };
  const renderer = Object.assign(document.createElement('div'), {
    getContents: () => [{ index: 0, doc, overlayer }],
  });
  return {
    doc,
    range,
    renderer,
    marks,
    overlayer,
    view: {
      renderer,
      ownerDocument: document,
      resolveNavigation: () => ({ index: 0, anchor: () => range }),
    } as never,
  };
};

describe('showDismissibleHighlight', () => {
  it('marks the exact quote until an outside click without changing saved annotations', async () => {
    vi.useFakeTimers();
    const { view, marks, overlayer, doc } = quoteHighlightFixture();
    const clear = await showDismissibleHighlight(view, 'quote-cfi');
    expect(overlayer.add.mock.calls[0]?.[1].toString()).toBe('Quoted words');
    await vi.advanceTimersByTimeAsync(5000);
    expect(marks.has('foliate-search:reading-quote')).toBe(true);
    doc.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(marks.has('foliate-search:reading-quote')).toBe(false);
    expect(marks.has('saved-annotation')).toBe(true);
    clear?.();
  });

  it('keeps the mark when clicking the quote and clears it from the outer document', async () => {
    const { view, marks, doc } = quoteHighlightFixture();
    const clear = await showDismissibleHighlight(view, 'quote-cfi');
    const inside = new Event('pointerdown', { bubbles: true });
    Object.assign(inside, { clientX: 30, clientY: 30 });
    doc.body.dispatchEvent(inside);
    expect(marks.has('foliate-search:reading-quote')).toBe(true);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(marks.has('foliate-search:reading-quote')).toBe(false);
    clear?.();
  });

  it('uses the painted highlight hit area when text geometry differs after zoom', async () => {
    const { view, marks, doc, overlayer } = quoteHighlightFixture();
    Object.assign(overlayer, { hitTest: () => ['foliate-search:reading-quote'] });
    const clear = await showDismissibleHighlight(view, 'quote-cfi');
    const insidePaintedMark = new Event('pointerdown', { bubbles: true });
    Object.assign(insidePaintedMark, { clientX: 60, clientY: 60 });
    doc.body.dispatchEvent(insidePaintedMark);
    expect(marks.has('foliate-search:reading-quote')).toBe(true);
    clear?.();
  });

  it('clears on clicks in newly loaded sections and releases event listeners', async () => {
    const { view, marks, renderer, overlayer } = quoteHighlightFixture();
    const clear = await showDismissibleHighlight(view, 'quote-cfi');
    const next = document.implementation.createHTMLDocument();
    renderer.dispatchEvent(new CustomEvent('load', { detail: { doc: next } }));
    next.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(marks.has('foliate-search:reading-quote')).toBe(false);
    const removed = overlayer.remove.mock.calls.length;
    clear?.();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(overlayer.remove.mock.calls.length).toBe(removed);
  });
});
