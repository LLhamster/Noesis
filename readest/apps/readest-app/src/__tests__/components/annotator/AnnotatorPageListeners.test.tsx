import type { FoliateView } from '@/types/view';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

// On Android, wry injects Tauri's init scripts into every frame, so each book
// page iframe runs its own @sentry/browser. It wraps listeners passed to that
// page's addEventListener and caches the wrapper on the function itself, so a
// function attached to two pages runs through the first page's wrapper on
// both. Once that page unloads, the browser stops calling its wrapper, and the
// listener on every later page goes silent (the image long-press menu on PDF
// pages never opened). Each page must get its own listener.

const h = vi.hoisted(() => ({
  appService: { isAndroidApp: true, isMobile: true },
  config: { booknotes: [], viewSettings: {} },
  viewSettings: {
    annotationToolbarItems: [] as string[],
    noteExportConfig: {},
    copyToNotebook: false,
    rtl: false,
    vertical: false,
  },
  view: null as FoliateView | null,
  realSelection: false,
  refreshView: () => {},
  handleSelectionchange: vi.fn(),
  onLoad: null as null | ((event: Event) => void),
  handleTouchStart: vi.fn(),
  handleMouseDown: vi.fn(),
  handleContextmenu: vi.fn(),
}));

const settings = {
  globalReadSettings: {
    highlightStyle: 'highlight',
    highlightStyles: { highlight: 'yellow', underline: 'green', squiggly: 'blue' },
  },
};

vi.mock('@/hooks/useShortcuts', () => ({ default: () => {} }));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: h.appService }),
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (value: string) => value,
}));

vi.mock('@/hooks/useResponsiveSize', () => ({
  useResponsiveSize: (value: number) => value,
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: Object.assign(
    () => ({
      settings,
      setSettingsDialogBookKey: vi.fn(),
      setSettingsDialogOpen: vi.fn(),
      setActiveSettingsItemId: vi.fn(),
    }),
    { getState: () => ({ settings }) },
  ),
}));

vi.mock('@/store/themeStore', () => ({
  useThemeStore: () => ({ isDarkMode: false }),
}));

vi.mock('@/store/bookDataStore', () => {
  const state = {
    getConfig: () => h.config,
    setConfig: vi.fn(),
    saveConfig: vi.fn(),
    getBookData: () => ({
      book: { title: 'My Book', format: 'EPUB', primaryLanguage: 'en' },
      bookDoc: { metadata: { language: 'en' }, toc: [] },
      isFixedLayout: false,
    }),
    updateBooknotes: vi.fn(),
  };
  return {
    useBookDataStore: (selector?: (value: typeof state) => unknown) =>
      selector ? selector(state) : state,
  };
});

vi.mock('@/store/readerStore', async () => {
  const { create } = await import('zustand');
  const useReaderStore = create(() => ({
    epoch: 0,
    getView: () => h.view,
    getProgress: () => ({ page: 1 }),
    getViewsById: () => [],
    getViewSettings: () => h.viewSettings,
  }));
  h.refreshView = () => useReaderStore.setState((state) => ({ epoch: state.epoch + 1 }));
  return { useReaderStore };
});

vi.mock('@/store/readerProgressStore', () => ({
  getBookProgress: () => ({ page: 1 }),
  useBookProgress: () => ({ page: 1, sectionHref: 'chapter.xhtml' }),
}));

vi.mock('@/store/customDictionaryStore', () => ({
  useCustomDictionaryStore: () => ({
    loadCustomDictionaries: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('@/store/deviceStore', () => ({
  useDeviceControlStore: () => ({ listenToNativeTouchEvents: vi.fn() }),
}));

vi.mock('@/hooks/useFileSelector', () => ({
  useFileSelector: () => ({ selectFiles: vi.fn() }),
}));

vi.mock('@/app/reader/hooks/useNotesSync', () => ({ useNotesSync: () => {} }));
vi.mock('@/app/reader/hooks/useBookOrbitNotesSync', () => ({ useBookOrbitNotesSync: () => {} }));
vi.mock('@/app/reader/hooks/useReadwiseSync', () => ({ useReadwiseSync: () => {} }));
vi.mock('@/app/reader/hooks/useHardcoverSync', () => ({ useHardcoverSync: () => {} }));
vi.mock('@/app/reader/hooks/usePageboundSync', () => ({ usePageboundSync: () => {} }));
vi.mock('@/app/reader/hooks/useNotionSync', () => ({ useNotionSync: () => {} }));
vi.mock('@/app/reader/hooks/useFoliateEvents', () => ({
  useFoliateEvents: (_view: unknown, handlers: { onLoad: (event: Event) => void }) => {
    h.onLoad = handlers.onLoad;
  },
}));
vi.mock('@/app/reader/hooks/useRendererInputListeners', () => ({
  useRendererInputListeners: () => {},
}));

vi.mock('@/app/reader/hooks/useTextSelector', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/app/reader/hooks/useTextSelector')>();
  return {
    useTextSelector: (...args: Parameters<typeof actual.useTextSelector>) => {
      const selection = actual.useTextSelector(...args);
      return h.realSelection
        ? selection
        : {
            isTextSelected: { current: false },
            isInstantAnnotating: { current: false },
            handleScroll: vi.fn(),
            handleTouchStart: h.handleTouchStart,
            handleTouchMove: vi.fn(),
            handleTouchEnd: vi.fn(),
            handleMouseDown: h.handleMouseDown,
            handlePointerDown: vi.fn(),
            handlePointerMove: vi.fn(),
            handleNativeTouchMove: vi.fn(),
            handlePointerCancel: vi.fn(),
            handlePointerUp: vi.fn(),
            handleDoubleClick: vi.fn(),
            handleSelectionchange: h.handleSelectionchange,
            handleShowPopup: vi.fn(),
            handleUpToPopup: vi.fn(),
            handleContextmenu: h.handleContextmenu,
            dragSelectionTo: vi.fn(),
            suppressNativeSelectionHandles: vi.fn(),
            noteAutoTurnPoint: { current: null },
            cancelAutoTurn: vi.fn(),
            onAutoTurn: vi.fn(),
          };
    },
  };
});

vi.mock('@/services/transformService', () => ({
  transformContent: ({ content }: { content: string }) => Promise.resolve(content),
}));

vi.mock('@/utils/clipboard', () => ({
  writeTextToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock('@/app/reader/components/annotator/AnnotationRangeEditor', () => ({ default: () => null }));
vi.mock('@/app/reader/components/annotator/SelectionRangeEditor', () => ({ default: () => null }));
vi.mock('@/app/reader/components/annotator/AnnotationPopup', () => ({
  default: ({ buttons }: { buttons: Array<{ tooltipText: string }> }) => (
    <div data-testid='annotation-toolbar'>
      {buttons.map((button) => (
        <span key={button.tooltipText}>{button.tooltipText}</span>
      ))}
    </div>
  ),
}));
vi.mock('@/utils/sel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/sel')>();
  return {
    ...actual,
    getPosition: () => ({ point: { x: 120, y: 200 }, dir: 'up' }),
    getPopupPosition: () => ({ point: { x: 120, y: 140 }, dir: 'up' }),
  };
});
vi.mock('@/app/reader/components/annotator/DictionaryPopup', () => ({ default: () => null }));
vi.mock('@/app/reader/components/annotator/DictionarySheet', () => ({ default: () => null }));
vi.mock('@/app/reader/components/annotator/TranslatorPopup', () => ({ default: () => null }));
vi.mock('@/app/reader/components/annotator/ProofreadPopup', () => ({ default: () => null }));
vi.mock('@/app/reader/components/annotator/ExportMarkdownDialog', () => ({ default: () => null }));
vi.mock('@/app/reader/components/annotator/ImportAnnotationsDialog', () => ({
  default: () => null,
}));

import { useNotebookStore } from '@/store/notebookStore';
import { useSidebarStore } from '@/store/sidebarStore';
import { getReadingAssistantSelection } from '@/services/readingAssistant/selection';
import Annotator from '@/app/reader/components/annotator/Annotator';

type Page = { doc: Document; unload: () => void };

// A page document whose addEventListener behaves like Sentry's in that page:
// the wrapper is cached on the listener, and it only runs while its page lives.
const createPage = (): Page => {
  const doc = document.implementation.createHTMLDocument('page');
  let alive = true;
  const native = doc.addEventListener.bind(doc);
  type Wrapped = EventListener & { __wrapped__?: EventListener };
  doc.addEventListener = (type: string, listener: unknown, options?: unknown) => {
    const fn = listener as Wrapped;
    fn.__wrapped__ ??= (event: Event) => {
      if (alive) fn(event);
    };
    native(type, fn.__wrapped__, options as AddEventListenerOptions);
  };
  return { doc, unload: () => (alive = false) };
};

const loadPage = (page: Page, index: number) =>
  act(() => {
    h.onLoad!(new CustomEvent('load', { detail: { doc: page.doc, index } }));
  });

afterEach(() => {
  cleanup();
  h.view = null;
  h.realSelection = false;
  h.viewSettings.annotationToolbarItems = [];
  useNotebookStore.setState({
    isNotebookPinned: false,
    isNotebookVisible: false,
    notebookQuestionContext: null,
  });
  vi.clearAllMocks();
});

describe('Annotator page listeners', () => {
  test('keep firing on a page after the first loaded page unloads', () => {
    render(<Annotator bookKey='book-1' contentInsets={{ top: 0, right: 0, bottom: 0, left: 0 }} />);
    const first = createPage();
    const second = createPage();
    loadPage(first, 0);
    loadPage(second, 1);
    first.unload();

    second.doc.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    second.doc.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    second.doc.dispatchEvent(new Event('touchstart', { bubbles: true }));

    expect(h.handleContextmenu).toHaveBeenCalledTimes(1);
    expect(h.handleMouseDown).toHaveBeenCalledTimes(1);
    expect(h.handleTouchStart).toHaveBeenCalledTimes(1);
  });
});

test('installs selection listeners on pages already loaded before the annotator mounts, only once', () => {
  const doc = document.implementation.createHTMLDocument('already loaded');
  const renderer = Object.assign(new EventTarget(), { getContents: () => [{ doc, index: 0 }] });
  h.view = Object.assign(new EventTarget(), { renderer }) as unknown as FoliateView;
  const mounted = render(
    <Annotator bookKey='book-1' contentInsets={{ top: 0, bottom: 0, left: 0, right: 0 }} />,
  );
  doc.dispatchEvent(new Event('selectionchange'));
  expect(h.handleSelectionchange).toHaveBeenCalledTimes(1);
  loadPage({ doc, unload: () => {} }, 0);
  doc.dispatchEvent(new Event('selectionchange'));
  expect(h.handleSelectionchange).toHaveBeenCalledTimes(2);
  mounted.unmount();
  doc.dispatchEvent(new Event('selectionchange'));
  expect(h.handleSelectionchange).toHaveBeenCalledTimes(2);
  h.view = null;
});

test('starts listening when the view becomes available without requiring a page turn', () => {
  render(<Annotator bookKey='book-1' contentInsets={{ top: 0, bottom: 0, left: 0, right: 0 }} />);
  const doc = document.implementation.createHTMLDocument('late view');
  act(() => {
    h.view = Object.assign(new EventTarget(), {
      renderer: Object.assign(new EventTarget(), { getContents: () => [{ doc, index: 0 }] }),
    }) as unknown as FoliateView;
    h.refreshView();
  });
  doc.dispatchEvent(new Event('selectionchange'));
  expect(h.handleSelectionchange).toHaveBeenCalledTimes(1);
  h.view = null;
});

test('a native selection in an already loaded page opens AI/highlight tools and updates a pinned notebook', async () => {
  h.realSelection = true;
  h.viewSettings.annotationToolbarItems = ['highlight'];
  const frame = document.createElement('div');
  frame.id = 'gridcell-book-1';
  document.body.append(frame);
  const iframe = document.createElement('iframe');
  frame.append(iframe);
  const doc = iframe.contentDocument!;
  doc.body.innerHTML = '<p>Passage in the reading page</p>';
  h.view = Object.assign(new EventTarget(), {
    renderer: Object.assign(new EventTarget(), { getContents: () => [{ doc, index: 2 }] }),
    getCFI: () => 'epubcfi(/6/6!/4/2)',
  }) as unknown as FoliateView;
  useSidebarStore.setState({ sideBarBookKey: 'book-1' });
  useNotebookStore.setState({
    isNotebookPinned: true,
    isNotebookVisible: true,
    notebookActiveTab: 'ai',
  });
  render(<Annotator bookKey='book-1' contentInsets={{ top: 0, bottom: 0, left: 0, right: 0 }} />);
  await act(async () => {
    doc.getSelection()!.selectAllChildren(doc.querySelector('p')!);
    doc.dispatchEvent(new Event('selectionchange'));
  });
  expect(screen.getByTestId('annotation-toolbar').textContent).toContain('Ask Reading Assistant');
  expect(screen.getByTestId('annotation-toolbar').textContent).toContain('Highlight');
  expect(getReadingAssistantSelection('book-1')).toBe('Passage in the reading page');
  expect(useNotebookStore.getState().notebookQuestionContext).toMatchObject({
    bookKey: 'book-1',
    text: 'Passage in the reading page',
    chapterIndex: 3,
    quoteCfi: 'epubcfi(/6/6!/4/2)',
  });
  frame.remove();
});
