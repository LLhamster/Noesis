import { useEffect, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import {
  ArrowUpIcon,
  BookmarkCheckIcon,
  BookmarkPlusIcon,
  BookOpenIcon,
  MessageSquarePlusIcon,
  QuoteIcon,
  SparklesIcon,
  SquareIcon,
  XIcon,
} from 'lucide-react';
import { showDismissibleHighlight } from '@/app/reader/utils/transientHighlight';
import ReadingAnswerMarkdown from './ReadingAnswerMarkdown';
import { useTranslation } from '@/hooks/useTranslation';
import { eventDispatcher } from '@/utils/event';
import { useNotebookStore } from '@/store/notebookStore';
import { useBookProgress } from '@/store/readerProgressStore';
import { useReaderStore } from '@/store/readerStore';
import { useBookDataStore } from '@/store/bookDataStore';
import type { BookNote } from '@/types/book';
import {
  captureReadingQuote,
  navigateReadingPosition,
  getReadingPageKey,
  openReadingQuote,
} from '@/services/readingAssistant/quoteNavigation';
import {
  askReadingAssistant,
  createReadingConversation,
  getReadingAnswerMode,
  getReadingConversation,
  listReadingConversations,
  saveReadingAnswerMode,
  stopReadingAnswer,
  submitTurnFeedback,
  type ReadingConversation,
  type ReadingConversationPage,
  type ReadingConversationTurn,
} from '@/services/readingAssistant/ai';
import {
  getReadingAssistantSession,
  ReadingAssistantError,
} from '@/services/readingAssistant/client';
import { getReadingAssistantSelection } from '@/services/readingAssistant/selection';
import {
  createReadingAssistantAnnotation,
  fetchReadingAssistantProgress,
  polishReadingAssistantNote,
  saveReadingAssistantProgress,
} from '@/services/readingAssistant/userState';
import { registerReadingAssistantAnnotation } from '@/services/readingAssistant/userStateSync';

const ReadingMessage = ({
  speaker,
  badge,
  children,
}: {
  speaker: 'user' | 'assistant';
  badge?: string;
  children: ReactNode;
}) => {
  const _ = useTranslation();
  const label = speaker === 'user' ? _('Your question') : _('Assistant answer');
  return (
    <div
      role='group'
      aria-label={label}
      className={clsx(
        'min-w-0 space-y-2.5 text-sm leading-relaxed break-words',
        speaker === 'user'
          ? 'eink-bordered border-base-300/80 bg-base-200/75 ms-5 rounded-2xl border px-3.5 py-3 whitespace-pre-wrap'
          : 'eink-bordered border-base-200/90 bg-base-100 rounded-2xl border px-3.5 py-3',
      )}
    >
      <div className='flex items-center justify-between gap-2'>
        <span className='text-base-content/60 text-[11px] font-medium tracking-wide'>{label}</span>
        {badge && (
          <span className='eink-bordered bg-base-200/90 text-base-content/70 rounded-full px-2 py-0.5 text-[11px] font-medium'>
            {badge}
          </span>
        )}
      </div>
      {children}
    </div>
  );
};

const ReadingAssistantChat = ({ bookKey, bookId }: { bookKey: string; bookId: number }) => {
  const _ = useTranslation();
  const progress = useBookProgress(bookKey);
  const getView = useReaderStore((state) => state.getView);
  const questionContext = useNotebookStore((state) =>
    state.notebookQuestionContext?.bookKey === bookKey ? state.notebookQuestionContext : null,
  );
  const isNotebookPinned = useNotebookStore((state) => state.isNotebookPinned);
  const clearQuestionContext = useNotebookStore((state) => state.clearNotebookQuestionContext);
  const getBookData = useBookDataStore((state) => state.getBookData);
  const getConfig = useBookDataStore((state) => state.getConfig);
  const updateBooknotes = useBookDataStore((state) => state.updateBooknotes);
  const saveConfig = useBookDataStore((state) => state.saveConfig);
  const [quoteNavigationBusy, setQuoteNavigationBusy] = useState(false);
  const [quoteNotice, setQuoteNotice] = useState('');
  const quoteHighlightCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => quoteHighlightCleanup.current?.(), []);
  const clearQuoteHighlight = () => {
    quoteHighlightCleanup.current?.();
    quoteHighlightCleanup.current = null;
  };
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState(getReadingAnswerMode);
  const [allowUnreadChapters, setAllowUnreadChapters] = useState(false);
  const [selectedText, setSelectedText] = useState(() => getReadingAssistantSelection(bookKey));
  const [savingTurnId, setSavingTurnId] = useState<number | null>(null);
  const [savedTurnIds, setSavedTurnIds] = useState<number[]>([]);
  const [conversations, setConversations] = useState<ReadingConversation[]>([]);
  const [conversationId, setConversationId] = useState('');
  const activeConversation = useRef('');
  const [history, setHistory] = useState<ReadingConversationPage>({ turns: [], before: null });
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [error, setError] = useState('');
  const [generation, setGeneration] = useState<{
    requestId: string;
    conversationId: string;
    question: string;
    stage: string;
    answer: string;
  } | null>(null);
  const [stopping, setStopping] = useState(false);
  const pendingRequest = useRef<string | null>(null);
  const busy = generation !== null;
  const lastSyncedCfiRef = useRef<string | null>(null);
  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const prevConversationIdRef = useRef('');

  useEffect(() => {
    const onSelection = (event: CustomEvent) => {
      if (event.detail?.bookKey === bookKey && typeof event.detail.text === 'string') {
        setSelectedText(event.detail.text);
      }
    };
    window.addEventListener('reading-assistant-selection', onSelection as EventListener);
    return () =>
      window.removeEventListener('reading-assistant-selection', onSelection as EventListener);
  }, [bookKey]);

  useEffect(() => {
    setSavedTurnIds([]);
    if (!getReadingAssistantSession()) return;
    let active = true;
    void fetchReadingAssistantProgress(bookId)
      .then((remoteProgress) => {
        if (active && remoteProgress?.cfi) {
          lastSyncedCfiRef.current = remoteProgress.cfi;
          getView(bookKey)?.goTo?.(remoteProgress.cfi);
        }
      })
      .catch(() => {
        // Ignore initial progress fetch errors so the panel remains usable offline.
      });
    return () => {
      active = false;
    };
  }, [bookId, bookKey]);

  useEffect(() => {
    const cfi = progress?.location ?? null;
    if (!cfi || cfi === lastSyncedCfiRef.current || !getReadingAssistantSession()) return;
    lastSyncedCfiRef.current = cfi;
    const chapterIndex = Math.max(1, (progress?.index ?? 0) + 1);
    void saveReadingAssistantProgress({ bookId, chapterIndex, cfi }).catch(() => {
      // Best-effort background progress sync to the user's account.
    });
  }, [bookId, progress?.index, progress?.location]);

  const getLiveSelection = () =>
    getView(bookKey)
      ?.renderer?.getContents()
      .map((content) => content.doc?.getSelection()?.toString().trim() ?? '')
      .filter(Boolean)
      .join('\n') ||
    selectedText ||
    '';

  const handleSaveTurnToNote = async (turn: ReadingConversationTurn) => {
    if (savingTurnId !== null || savedTurnIds.includes(turn.id) || !turn.answer.trim()) return;
    setSavingTurnId(turn.id);
    setError('');
    try {
      const resolvedChapterIndex = Math.max(1, turn.chapterIndex || (progress?.index ?? 0) + 1);
      const resolvedCfi =
        turn.quoteCfi ?? getView(bookKey)?.lastLocation?.cfi ?? progress?.location ?? undefined;
      const rawAnswer = turn.answer.trim();
      const noteContent =
        typeof polishReadingAssistantNote === 'function'
          ? await polishReadingAssistantNote({
              question: turn.question,
              selectedText: turn.selectedText ?? undefined,
              answer: rawAnswer,
            })
          : rawAnswer;
      const created = await createReadingAssistantAnnotation({
        bookId,
        chapterIndex: resolvedChapterIndex,
        selectedText: (turn.selectedText || turn.question).trim(),
        noteContent,
        cfi: resolvedCfi,
      });
      if (created && typeof created.id === 'number') {
        registerReadingAssistantAnnotation(bookId, created);
        const noteCfi = created.cfi || resolvedCfi;
        if (noteCfi && typeof getConfig === 'function' && typeof updateBooknotes === 'function') {
          const existingConfig = getConfig(bookKey);
          if (existingConfig) {
            const now = created.updatedAt ? Date.parse(created.updatedAt) || Date.now() : Date.now();
            const newNote: BookNote = {
              id: `ra-${created.id}`,
              type: 'annotation',
              cfi: noteCfi,
              text: created.selectedText,
              note: created.noteContent ?? '',
              color: 'yellow',
              style: 'highlight',
              createdAt: now,
              updatedAt: now,
            };
            const existingNotes = existingConfig.booknotes ?? [];
            const updatedConfig = updateBooknotes(bookKey, [newNote, ...existingNotes]);
            if (updatedConfig && typeof saveConfig === 'function') {
              void Promise.all([
                import('@/services/environment'),
                import('@/store/settingsStore'),
              ])
                .then(([{ default: env }, { useSettingsStore }]) => {
                  const currentSettings = useSettingsStore.getState().settings;
                  return saveConfig(env, bookKey, updatedConfig, currentSettings);
                })
                .catch(() => {});
            }
          }
        }
      }
      setSavedTurnIds((current) => (current.includes(turn.id) ? current : [...current, turn.id]));
      if (turn.requestId) {
        void submitTurnFeedback(turn.requestId, { savedToNote: true });
      }
    } catch (cause) {
      setError(
        cause instanceof ReadingAssistantError
          ? _(cause.message)
          : _('Could not save annotation to your account.'),
      );
    } finally {
      setSavingTurnId(null);
    }
  };

  useEffect(() => {
    let active = true;
    void listReadingConversations(bookId)
      .then(async (list) => {
        if (!active) return;
        setConversations(list);
        const id = list[0]?.id;
        if (!id) return;
        const page = await getReadingConversation(bookId, id);
        if (!active) return;
        activeConversation.current = id;
        setConversationId(id);
        setHistory(page);
      })
      .catch(() => {
        if (active) setError(_('Could not load conversations.'));
      })
      .finally(() => {
        if (active) setLoadingHistory(false);
      });
    return () => {
      active = false;
      activeConversation.current = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  const openConversation = async (id?: string) => {
    shouldAutoScrollRef.current = true;
    setLoadingHistory(true);
    setError('');
    try {
      const created = id ? null : await createReadingConversation(bookId);
      const nextId = id ?? created?.id;
      if (!nextId) return;
      const page = await getReadingConversation(bookId, nextId);
      activeConversation.current = nextId;
      setConversationId(nextId);
      if (created) setConversations((items) => [created, ...items]);
      setHistory(page);
      clearQuestionContext();
      setQuestion('');
    } catch {
      setError(_('Could not open the conversation.'));
    } finally {
      setLoadingHistory(false);
    }
  };

  const loadEarlierTurns = async () => {
    if (!history.before) return;
    shouldAutoScrollRef.current = false;
    const id = conversationId;
    setLoadingHistory(true);
    try {
      const page = await getReadingConversation(bookId, id, history.before);
      if (activeConversation.current !== id) return;
      setHistory((previous) => ({
        turns: [...page.turns, ...previous.turns],
        before: page.before,
      }));
    } catch {
      setError(_('Could not load conversations.'));
    } finally {
      setLoadingHistory(false);
    }
  };

  const pendingHistory = history.turns.some((turn) => turn.status === 'generating');
  useEffect(() => {
    if (!conversationId || !pendingHistory || busy) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const page = await getReadingConversation(bookId, conversationId);
        if (!active || activeConversation.current !== conversationId) return;
        setHistory((previous) => {
          const updated = new Map(page.turns.map((turn) => [turn.id, turn]));
          const earlier = previous.turns.filter((turn) => !updated.has(turn.id));
          return {
            turns: [...earlier, ...page.turns].sort((a, b) => a.id - b.id),
            before: previous.before,
          };
        });
        if (!page.turns.some((turn) => turn.status === 'generating')) return;
      } catch {
        if (!active) return;
      }
      timer = setTimeout(refresh, 1500);
    };
    timer = setTimeout(refresh, 1000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [bookId, conversationId, pendingHistory, busy]);

  const stopGeneration = async (requestId: string) => {
    setStopping(true);
    try {
      await stopReadingAnswer(requestId);
    } catch {
      setError(_('Could not stop the answer'));
    } finally {
      setStopping(false);
    }
  };

  const openQuote = async (turn: ReadingConversationTurn) => {
    if (quoteNavigationBusy) return;
    clearQuoteHighlight();
    const id = activeConversation.current;
    const view = getView(bookKey);
    const origin = view?.lastLocation?.cfi ?? progress?.location;
    const originPage = view ? getReadingPageKey(view) : null;
    setQuoteNavigationBusy(true);
    setQuoteNotice('');
    try {
      await eventDispatcher.dispatch(`reading-quote-return:${bookKey}`, null);
      const result = await openReadingQuote(view, turn, getBookData(bookKey)?.book?.hash);
      if (result === 'unavailable') {
        if (view && origin) await navigateReadingPosition(view, origin).catch(() => {});
        setQuoteNotice(_('Could not open the quoted passage. The saved text is still available.'));
        return;
      }
      if (result === 'exact' && view && turn.quoteCfi) {
        const cleanup = await showDismissibleHighlight(view, turn.quoteCfi);
        if (activeConversation.current !== id) {
          cleanup?.();
          return;
        }
        quoteHighlightCleanup.current = cleanup;
      }
      if (
        view &&
        origin &&
        originPage !== getReadingPageKey(view) &&
        activeConversation.current === id
      ) {
        await eventDispatcher.dispatch(`reading-quote-return:${bookKey}`, origin);
      }
      if (result === 'chapter') {
        setQuoteNotice(_('Opened the chapter. The exact passage could not be located.'));
      }
    } finally {
      setQuoteNavigationBusy(false);
    }
  };

  const submit = async () => {
    if (!question.trim() || !conversationId || loadingHistory || pendingRequest.current) return;
    const id = conversationId;
    const submittedQuestion = question.trim();
    const requestId = crypto.randomUUID();
    pendingRequest.current = requestId;
    shouldAutoScrollRef.current = true;
    setGeneration({
      requestId,
      conversationId: id,
      question: submittedQuestion,
      stage: 'connecting',
      answer: '',
    });
    setError('');
    try {
      const liveQuote =
        !questionContext && !isNotebookPinned ? captureReadingQuote(getView(bookKey)) : null;
      const passage =
        questionContext?.text ?? liveQuote?.text ?? (isNotebookPinned ? '' : getLiveSelection());
      const chapterIndex =
        questionContext?.chapterIndex ??
        liveQuote?.chapterIndex ??
        Math.max(1, (progress?.index ?? 0) + 1);
      const quoteCfi = questionContext ? questionContext.quoteCfi : liveQuote?.quoteCfi;
      const bookFingerprint = passage
        ? (questionContext?.bookFingerprint ?? getBookData(bookKey)?.book?.hash)
        : undefined;
      const result = await askReadingAssistant(
        {
          conversationId: id,
          mode,
          bookId,
          chapterIndex,
          question: submittedQuestion,
          selectedText: passage || undefined,
          quoteCfi,
          bookFingerprint,
          ...(allowUnreadChapters ? { allowUnreadChapters: true } : {}),
        },
        {
          id: requestId,
          onStage: (stage) =>
            setGeneration((current) =>
              current?.requestId === requestId ? { ...current, stage } : current,
            ),
          onDelta: (text) =>
            setGeneration((current) =>
              current?.requestId === requestId
                ? { ...current, answer: current.answer + text }
                : current,
            ),
          onReset: () =>
            setGeneration((current) =>
              current?.requestId === requestId ? { ...current, answer: '' } : current,
            ),
        },
      );
      if (activeConversation.current === id) {
        const turnId = result.conversationTurnId;
        if (turnId === undefined)
          throw new ReadingAssistantError('The server returned an invalid answer');
        setHistory((previous) => ({
          ...previous,
          turns: previous.turns.some((turn) => turn.id === turnId)
            ? previous.turns
            : [
                ...previous.turns,
                {
                  id: turnId,
                  chapterIndex,
                  question: submittedQuestion,
                  selectedText: passage || null,
                  quoteCfi,
                  bookFingerprint,
                  answer: result.answer,
                  sources: result.sources,
                  status: result.status ?? 'completed',
                  mode,
                  requestId,
                },
              ],
        }));
        if (!result.status || result.status === 'completed') {
          setQuestion((draft) => (draft.trim() === submittedQuestion ? '' : draft));
        }
      }
      setConversations((items) =>
        items.map((item) =>
          item.id === id && !item.title
            ? { ...item, title: Array.from(submittedQuestion).slice(0, 40).join('') }
            : item,
        ),
      );
    } catch (cause) {
      if (activeConversation.current !== id) return;
      setError(
        cause instanceof ReadingAssistantError ? _(cause.message) : _('Could not get an answer.'),
      );
      void getReadingConversation(bookId, id)
        .then((page) => {
          if (activeConversation.current === id) {
            setHistory((previous) => ({
              ...previous,
              turns: [
                ...new Map(
                  [...previous.turns, ...page.turns].map((turn) => [turn.id, turn]),
                ).values(),
              ].sort((a, b) => a.id - b.id),
            }));
          }
        })
        .catch(() => {});
    } finally {
      pendingRequest.current = null;
      setGeneration(null);
    }
  };

  const currentGeneration = generation?.conversationId === conversationId ? generation : null;
  const lastTurnId = history.turns[history.turns.length - 1]?.id ?? null;

  const handleScroll = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom <= 80;
  };

  useEffect(() => {
    if (loadingHistory) return;
    if (prevConversationIdRef.current !== conversationId) {
      prevConversationIdRef.current = conversationId;
      shouldAutoScrollRef.current = true;
    }
    if (!shouldAutoScrollRef.current) return;
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [
    conversationId,
    loadingHistory,
    lastTurnId,
    currentGeneration?.stage,
    currentGeneration?.answer,
  ]);
  const stageLabels: Record<string, string> = {
    connecting: 'Connecting...',
    queued: 'Preparing the answer...',
    planning: 'Planning the answer...',
    gathering: 'Gathering reading context...',
    answering: 'Writing the answer...',
    repairing: 'Revising the answer...',
  };
  const terminalLabels: Record<string, string> = {
    stopped: 'Generation stopped',
    interrupted: 'Generation interrupted',
    failed: 'Generation failed',
    model_unavailable: 'Generation failed',
    generating: 'Writing the answer...',
  };

  return (
    <section
      ref={scrollContainerRef}
      aria-label={_('Reading conversation')}
      tabIndex={0}
      onScroll={handleScroll}
      className='eink-bordered border-base-200 bg-base-100 flex h-full min-h-0 min-w-0 flex-1 touch-pan-y flex-col overflow-y-auto overscroll-contain rounded-xl border select-text'
    >
      <header className='border-base-200 bg-base-100 sticky top-0 z-10 shrink-0 space-y-2.5 border-b px-3.5 py-3'>
        <div className='flex items-center justify-between gap-2'>
          <div className='flex min-w-0 items-center gap-2'>
            <SparklesIcon className='text-base-content/75 size-4 shrink-0' aria-hidden='true' />
            <h3 className='truncate text-sm font-semibold'>{_('Reading Assistant')}</h3>
          </div>
          <button
            type='button'
            className='btn btn-ghost btn-xs eink-bordered h-7 gap-1 rounded-lg px-2 font-medium'
            disabled={loadingHistory}
            onClick={() => void openConversation()}
          >
            <MessageSquarePlusIcon className='size-3.5' aria-hidden='true' />
            <span>{_('New conversation')}</span>
          </button>
        </div>
        <select
          aria-label={_('Conversation')}
          className='select select-sm eink-bordered border-base-300 bg-base-200/50 h-8 min-h-8 w-full rounded-lg text-xs'
          value={conversationId}
          disabled={loadingHistory}
          onChange={(event) => void openConversation(event.target.value)}
        >
          {!conversationId && <option value=''>{_('Conversation')}</option>}
          {conversations.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title ||
                _(item.defaultConversation ? 'Default conversation' : 'Untitled conversation')}
            </option>
          ))}
        </select>
      </header>

      <div className='flex-1 space-y-4 px-3.5 py-3.5'>
        {history.before && (
          <div className='flex justify-center'>
            <button
              type='button'
              className='btn btn-ghost btn-xs eink-bordered rounded-full px-3 text-xs'
              disabled={loadingHistory}
              onClick={() => void loadEarlierTurns()}
            >
              {_('Load earlier messages')}
            </button>
          </div>
        )}
        {quoteNotice && (
          <p
            role='status'
            className='eink-bordered border-base-300 bg-base-200/70 rounded-xl border px-3 py-2 text-xs leading-relaxed'
          >
            {quoteNotice}
          </p>
        )}
        {!loadingHistory && history.turns.length === 0 && !currentGeneration && (
          <div className='flex flex-col items-center justify-center px-4 py-10 text-center'>
            <div className='eink-bordered border-base-300 bg-base-200/60 mb-3 flex size-10 items-center justify-center rounded-2xl border'>
              <BookOpenIcon className='text-base-content/65 size-5' aria-hidden='true' />
            </div>
            <p className='text-base-content/65 max-w-[26ch] text-xs leading-relaxed'>
              {_('Start a conversation about this book')}
            </p>
          </div>
        )}
        {history.turns.map((turn) => (
          <article key={turn.id} className='min-w-0 space-y-2.5'>
            <ReadingMessage speaker='user'>
              <p className='font-medium'>{turn.question}</p>
              {turn.selectedText && (
                <blockquote className='eink-bordered border-base-300/80 bg-base-100/80 space-y-2 rounded-xl border px-3 py-2 text-xs'>
                  <div className='text-base-content/75 flex items-start gap-1.5 leading-relaxed'>
                    <QuoteIcon className='mt-0.5 size-3 shrink-0 opacity-60' aria-hidden='true' />
                    <p className='min-w-0 flex-1'>{turn.selectedText}</p>
                  </div>
                  <div className='flex justify-end'>
                    <button
                      type='button'
                      className='btn btn-ghost btn-xs eink-bordered h-6 min-h-6 rounded-md px-2 text-[11px]'
                      disabled={quoteNavigationBusy}
                      onClick={() => void openQuote(turn)}
                    >
                      {_('Open quoted passage')}
                    </button>
                  </div>
                </blockquote>
              )}
            </ReadingMessage>
            <ReadingMessage speaker='assistant' badge={turn.mode === 'quick' ? _('Quick') : undefined}>
              {turn.answer && <ReadingAnswerMarkdown content={turn.answer} />}
              {terminalLabels[turn.status] && (
                <p className='text-base-content/65 text-xs'>{_(terminalLabels[turn.status]!)}</p>
              )}
              {turn.status === 'generating' &&
                turn.requestId &&
                turn.requestId !== currentGeneration?.requestId && (
                  <button
                    type='button'
                    className='btn btn-sm eink-bordered'
                    disabled={stopping}
                    onClick={() => void stopGeneration(turn.requestId!)}
                  >
                    {_('Stop generating')}
                  </button>
                )}
              {turn.sources.length > 0 && (
                <div className='border-base-200 space-y-1 border-t pt-2'>
                  <p className='text-base-content/60 text-[11px] font-medium'>{_('Sources')}</p>
                  <ul
                    aria-label={_('Sources')}
                    className='text-base-content/75 list-inside list-disc space-y-0.5 text-xs'
                  >
                    {turn.sources.map((source, index) => (
                      <li key={`${index}-${source}`}>{source}</li>
                    ))}
                  </ul>
                </div>
              )}
              {turn.answer.trim() && turn.status !== 'generating' && (
                <div className='border-base-200/80 flex justify-end border-t pt-2'>
                  <button
                    type='button'
                    className={clsx(
                      'btn btn-xs eink-bordered h-7 min-h-7 gap-1.5 rounded-lg px-2.5 text-xs font-medium',
                      savedTurnIds.includes(turn.id)
                        ? 'btn-ghost text-success'
                        : 'btn-ghost text-base-content/80 hover:bg-base-200',
                    )}
                    disabled={savingTurnId === turn.id || savedTurnIds.includes(turn.id)}
                    onClick={() => void handleSaveTurnToNote(turn)}
                  >
                    {savedTurnIds.includes(turn.id) ? (
                      <>
                        <BookmarkCheckIcon className='size-3.5' aria-hidden='true' />
                        <span>{_('Saved to notes')}</span>
                      </>
                    ) : (
                      <>
                        <BookmarkPlusIcon className='size-3.5' aria-hidden='true' />
                        <span>{savingTurnId === turn.id ? _('Saving...') : _('Save to notes')}</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </ReadingMessage>
          </article>
        ))}
        {currentGeneration && (
          <div className='min-w-0 space-y-2.5'>
            <ReadingMessage speaker='user'>
              <p className='font-medium'>{currentGeneration.question}</p>
            </ReadingMessage>
            <ReadingMessage speaker='assistant'>
              <p role='status' className='text-base-content/65 text-xs'>
                {_(stageLabels[currentGeneration.stage] ?? 'Writing the answer...')}
              </p>
              {currentGeneration.answer && (
                <ReadingAnswerMarkdown content={currentGeneration.answer} isStreaming />
              )}
            </ReadingMessage>
          </div>
        )}
      </div>

      <div className='border-base-200 bg-base-100 sticky bottom-0 z-10 shrink-0 space-y-2.5 border-t px-3.5 py-3'>
        {questionContext ? (
          <div className='eink-bordered border-base-300 bg-base-200/60 space-y-1 rounded-xl border px-3 py-2 text-xs'>
            <div className='flex items-center justify-between gap-2'>
              <span className='text-base-content/75 font-medium'>
                {_('Quoted passage · Chapter {{chapter}}', { chapter: questionContext.chapterIndex })}
              </span>
              <button
                className='btn btn-ghost btn-xs h-6 min-h-6 gap-1 px-1.5 text-[11px]'
                type='button'
                onClick={clearQuestionContext}
              >
                <XIcon className='size-3' aria-hidden='true' />
                <span>{_('Clear quotation')}</span>
              </button>
            </div>
            <blockquote className='text-base-content/70 line-clamp-3 leading-relaxed'>
              {questionContext.text}
            </blockquote>
          </div>
        ) : (
          !isNotebookPinned &&
          selectedText && (
            <blockquote className='eink-bordered border-base-300 bg-base-200/60 text-base-content/75 line-clamp-3 rounded-xl border px-3 py-2 text-xs leading-relaxed'>
              {selectedText}
            </blockquote>
          )
        )}
        <form
          aria-label={_('Reading Assistant message')}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className='eink-bordered border-base-300 bg-base-100 focus-within:border-base-content/35 rounded-2xl border p-2 transition-colors'
        >
          <label className='sr-only' htmlFor='reading-assistant-question'>
            {_('Ask about this book')}
          </label>
          <textarea
            id='reading-assistant-question'
            rows={2}
            className='textarea block max-h-48 min-h-14 w-full resize-y border-0 bg-transparent px-2 py-1 text-sm leading-relaxed shadow-none focus:outline-none'
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void submit();
              }
            }}
            placeholder={_('Ask about this book')}
          />
          <div className='mt-1.5 flex items-center justify-between gap-2 border-t border-base-200/80 pt-1.5'>
            <label className='text-base-content/70 flex cursor-pointer items-center gap-1.5 ps-1 text-xs select-none'>
              <input
                type='checkbox'
                aria-label={_('Include unread')}
                className='checkbox checkbox-xs eink-bordered'
                checked={allowUnreadChapters}
                onChange={(event) => setAllowUnreadChapters(event.target.checked)}
              />
              <span>{_('Include unread')}</span>
            </label>
            <div className='flex items-center gap-1.5'>
              <select
                aria-label={_('Answer mode')}
                className='select select-xs h-8 min-h-8 w-auto max-w-28 rounded-lg border-0 bg-base-200/60 text-xs focus:outline-none'
                value={mode}
                onChange={(event) => {
                  const next = event.target.value === 'quick' ? 'quick' : 'deep';
                  setMode(next);
                  saveReadingAnswerMode(next);
                }}
              >
                <option value='deep'>{_('Deep')}</option>
                <option value='quick'>{_('Quick')}</option>
              </select>
              {currentGeneration ? (
                <button
                  type='button'
                  aria-label={_('Stop generating')}
                  title={_('Stop generating')}
                  className='btn btn-circle btn-contrast size-8 min-h-8 shrink-0'
                  disabled={stopping || currentGeneration.stage === 'connecting'}
                  onClick={() => void stopGeneration(currentGeneration.requestId)}
                >
                  <SquareIcon className='size-3.5' fill='currentColor' aria-hidden='true' />
                </button>
              ) : (
                <button
                  type='submit'
                  aria-label={_('Ask Reading Assistant')}
                  title={_('Ask Reading Assistant')}
                  className='btn btn-circle btn-contrast size-8 min-h-8 shrink-0'
                  disabled={busy || loadingHistory || !conversationId || !question.trim()}
                >
                  <ArrowUpIcon className='size-4' aria-hidden='true' />
                </button>
              )}
            </div>
          </div>
        </form>
        {error && (
          <p role='alert' className='text-error px-1 text-xs leading-relaxed'>
            {error}
          </p>
        )}
      </div>
    </section>
  );
};

export default ReadingAssistantChat;
