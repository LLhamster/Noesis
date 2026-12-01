import { useEffect, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { ArrowUpIcon, SquareIcon } from 'lucide-react';
import { showDismissibleHighlight } from '@/app/reader/utils/transientHighlight';
import { useTranslation } from '@/hooks/useTranslation';
import { eventDispatcher } from '@/utils/event';
import { useNotebookStore } from '@/store/notebookStore';
import { useBookProgress } from '@/store/readerProgressStore';
import { useReaderStore } from '@/store/readerStore';
import { useBookDataStore } from '@/store/bookDataStore';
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
  deleteReadingAssistantAnnotation,
  fetchReadingAssistantProgress,
  listReadingAssistantAnnotations,
  saveReadingAssistantProgress,
  updateReadingAssistantAnnotation,
  type AccountReadingAnnotation,
} from '@/services/readingAssistant/userState';

const ReadingMessage = ({
  speaker,
  children,
}: {
  speaker: 'user' | 'assistant';
  children: ReactNode;
}) => {
  const _ = useTranslation();
  const label = speaker === 'user' ? _('Your question') : _('Assistant answer');
  return (
    <div
      role='group'
      aria-label={label}
      className={clsx(
        'eink-bordered border-base-300 min-w-0 space-y-2 rounded-xl border p-3 text-sm leading-relaxed whitespace-pre-wrap break-words',
        speaker === 'user' ? 'bg-base-200 ms-6' : 'bg-base-100 me-6',
      )}
    >
      <p className='text-base-content/70 text-xs font-semibold'>{label}</p>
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
  const [selectedText, setSelectedText] = useState(() => getReadingAssistantSelection(bookKey));
  const [noteDraft, setNoteDraft] = useState('');
  const [editingNote, setEditingNote] = useState<{ id: number; text: string } | null>(null);
  const [annotations, setAnnotations] = useState<AccountReadingAnnotation[]>([]);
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
  const [savingNote, setSavingNote] = useState(false);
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
    setAnnotations([]);
    setEditingNote(null);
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
    void listReadingAssistantAnnotations(bookId)
      .then((items) => {
        if (active) setAnnotations(items);
      })
      .catch(() => {
        // Ignore initial annotation list errors.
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

  const handleSaveAnnotation = async () => {
    const passage = getLiveSelection().trim();
    if (!passage) return;
    setSavingNote(true);
    setError('');
    try {
      const created = await createReadingAssistantAnnotation({
        bookId,
        chapterIndex: Math.max(1, (progress?.index ?? 0) + 1),
        selectedText: passage,
        noteContent: noteDraft.trim() || undefined,
        cfi: progress?.location ?? undefined,
      });
      setAnnotations((current) => [created, ...current]);
      setNoteDraft('');
    } catch (cause) {
      setError(
        cause instanceof ReadingAssistantError
          ? _(cause.message)
          : _('Could not save annotation to your account.'),
      );
    } finally {
      setSavingNote(false);
    }
  };

  const handleUpdateAnnotation = async () => {
    if (!editingNote || savingNote) return;
    setSavingNote(true);
    setError('');
    try {
      const updated = await updateReadingAssistantAnnotation(editingNote.id, editingNote.text);
      setAnnotations((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setEditingNote(null);
    } catch (cause) {
      setError(
        cause instanceof ReadingAssistantError
          ? _(cause.message)
          : _('Could not save annotation to your account.'),
      );
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteAnnotation = async (annotationId: number) => {
    try {
      await deleteReadingAssistantAnnotation(annotationId);
      setAnnotations((current) => current.filter((item) => item.id !== annotationId));
    } catch (cause) {
      setError(
        cause instanceof ReadingAssistantError
          ? _(cause.message)
          : _('Could not delete annotation.'),
      );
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
      className='eink-bordered border-base-200 bg-base-100 min-h-0 min-w-0 flex-1 touch-pan-y space-y-4 overflow-y-auto overscroll-contain rounded-lg border px-4 pt-4 select-text'
    >
      <h3 className='font-semibold'>{_('Reading Assistant')}</h3>
      <div className='flex gap-2'>
        <select
          aria-label={_('Conversation')}
          className='select select-sm min-w-0 flex-1'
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
        <button
          type='button'
          className='btn btn-sm'
          disabled={loadingHistory}
          onClick={() => void openConversation()}
        >
          {_('New conversation')}
        </button>
      </div>
      {history.before && (
        <button
          type='button'
          className='btn btn-ghost btn-sm'
          disabled={loadingHistory}
          onClick={() => void loadEarlierTurns()}
        >
          {_('Load earlier messages')}
        </button>
      )}
      {quoteNotice && (
        <p role='status' className='text-sm'>
          {quoteNotice}
        </p>
      )}
      {history.turns.map((turn) => (
        <article key={turn.id} className='min-w-0 space-y-3'>
          <ReadingMessage speaker='user'>
            <p className='font-medium'>{turn.question}</p>
            {turn.selectedText && (
              <blockquote className='border-base-300 border-s-2 ps-3'>
                <p>{turn.selectedText}</p>
                <button
                  type='button'
                  className='btn btn-sm eink-bordered mt-2'
                  disabled={quoteNavigationBusy}
                  onClick={() => void openQuote(turn)}
                >
                  {_('Open quoted passage')}
                </button>
              </blockquote>
            )}
          </ReadingMessage>
          <ReadingMessage speaker='assistant'>
            {turn.mode === 'quick' && <p className='text-base-content/70'>{_('Quick')}</p>}
            <p>{turn.answer}</p>
            {terminalLabels[turn.status] && <p>{_(terminalLabels[turn.status]!)}</p>}
            {turn.status === 'generating' &&
              turn.requestId &&
              turn.requestId !== currentGeneration?.requestId && (
                <button
                  type='button'
                  className='btn btn-sm'
                  disabled={stopping}
                  onClick={() => void stopGeneration(turn.requestId!)}
                >
                  {_('Stop generating')}
                </button>
              )}
            {turn.sources.length > 0 && (
              <ul aria-label={_('Sources')} className='list-inside list-disc'>
                {turn.sources.map((source, index) => (
                  <li key={`${index}-${source}`}>{source}</li>
                ))}
              </ul>
            )}
          </ReadingMessage>
        </article>
      ))}
      {currentGeneration && (
        <div className='min-w-0 space-y-3'>
          <ReadingMessage speaker='user'>
            <p className='font-medium'>{currentGeneration.question}</p>
          </ReadingMessage>
          <ReadingMessage speaker='assistant'>
            <p role='status'>
              {_(stageLabels[currentGeneration.stage] ?? 'Writing the answer...')}
            </p>
            {currentGeneration.answer && <p>{currentGeneration.answer}</p>}
          </ReadingMessage>
        </div>
      )}
      {annotations.length > 0 && (
        <div className='border-base-200 space-y-2 border-t pt-2 text-sm'>
          <h4 className='font-medium'>{_('My account notes')}</h4>
          <ul className='space-y-1.5'>
            {annotations.map((item) => (
              <li
                key={item.id}
                className='border-base-200 flex items-start justify-between gap-2 rounded border p-2'
              >
                {editingNote?.id === item.id ? (
                  <div className='min-w-0 flex-1 space-y-2'>
                    <textarea
                      aria-label={_('Edit personal note')}
                      className='textarea textarea-bordered w-full'
                      value={editingNote.text}
                      maxLength={10000}
                      disabled={savingNote}
                      onChange={(event) =>
                        setEditingNote({ id: item.id, text: event.target.value })
                      }
                    />
                    <button
                      type='button'
                      className='btn btn-sm'
                      disabled={savingNote}
                      onClick={() => void handleUpdateAnnotation()}
                    >
                      {_('Save changes')}
                    </button>
                    <button
                      type='button'
                      className='btn btn-ghost btn-sm'
                      disabled={savingNote}
                      onClick={() => setEditingNote(null)}
                    >
                      {_('Cancel')}
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type='button'
                      className='flex-1 text-left'
                      onClick={() => {
                        if (item.cfi) getView(bookKey)?.goTo?.(item.cfi);
                      }}
                    >
                      <p className='line-clamp-2 font-medium'>{item.selectedText}</p>
                      {item.noteContent && (
                        <p className='text-base-content/70 mt-0.5 text-xs'>{item.noteContent}</p>
                      )}
                    </button>
                    <button
                      type='button'
                      className='btn btn-ghost btn-xs'
                      disabled={savingNote || editingNote !== null}
                      onClick={() => setEditingNote({ id: item.id, text: item.noteContent ?? '' })}
                    >
                      {_('Edit note')}
                    </button>
                  </>
                )}
                <button
                  type='button'
                  className='btn btn-ghost btn-xs text-error'
                  aria-label={_('Delete note')}
                  disabled={savingNote || editingNote?.id === item.id}
                  onClick={() => void handleDeleteAnnotation(item.id)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className='bg-base-100 border-base-200 sticky bottom-0 z-10 -mx-4 space-y-3 border-t px-4 pt-3 pb-4'>
        {questionContext ? (
          <div className='border-base-300 space-y-1 border-s-2 ps-3 text-sm'>
            <div className='flex items-center justify-between gap-2'>
              <span>
                {_('Quoted passage · Chapter {{chapter}}', { chapter: questionContext.chapterIndex })}
              </span>
              <button className='btn btn-ghost btn-xs' type='button' onClick={clearQuestionContext}>
                {_('Clear quotation')}
              </button>
            </div>
            <blockquote className='text-base-content/70 line-clamp-3'>
              {questionContext.text}
            </blockquote>
          </div>
        ) : (
          !isNotebookPinned &&
          selectedText && (
            <blockquote className='border-base-300 text-base-content/70 line-clamp-3 border-s-2 ps-3 text-sm'>
              {selectedText}
            </blockquote>
          )
        )}
        {selectedText && !questionContext && (
          <div className='flex gap-2'>
            <input
              type='text'
              aria-label={_('Personal note')}
              className='input input-sm eink-bordered flex-1 text-sm'
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              placeholder={_('Add personal note (optional)')}
            />
            <button
              type='button'
              className='btn btn-outline btn-sm eink-bordered shrink-0'
              disabled={savingNote}
              onClick={() => void handleSaveAnnotation()}
            >
              {savingNote ? _('Saving...') : _('Save to account')}
            </button>
          </div>
        )}
        <form
          aria-label={_('Reading Assistant message')}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className='eink-bordered border-base-300 bg-base-100 focus-within:ring-base-content/15 rounded-2xl border p-2 focus-within:ring-2'
        >
          <label className='sr-only' htmlFor='reading-assistant-question'>
            {_('Ask about this book')}
          </label>
          <textarea
            id='reading-assistant-question'
            rows={3}
            className='textarea block max-h-60 min-h-20 w-full resize-y border-0 bg-transparent px-2 py-1 shadow-none focus:outline-none'
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={_('Ask about this book')}
          />
          <div className='mt-1 flex items-center justify-end gap-2'>
            <select
              aria-label={_('Answer mode')}
              className='select select-sm h-9 w-auto max-w-32 border-0 bg-transparent focus:outline-none'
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
                className='btn btn-circle btn-contrast size-9 min-h-9 shrink-0'
                disabled={stopping || currentGeneration.stage === 'connecting'}
                onClick={() => void stopGeneration(currentGeneration.requestId)}
              >
                <SquareIcon className='size-4' fill='currentColor' aria-hidden='true' />
              </button>
            ) : (
              <button
                type='submit'
                aria-label={_('Ask Reading Assistant')}
                title={_('Ask Reading Assistant')}
                className='btn btn-circle btn-contrast size-9 min-h-9 shrink-0'
                disabled={busy || loadingHistory || !conversationId || !question.trim()}
              >
                <ArrowUpIcon className='size-4' aria-hidden='true' />
              </button>
            )}
          </div>
        </form>
        {error && (
          <p role='alert' className='text-error text-sm'>
            {error}
          </p>
        )}
      </div>
    </section>
  );
};

export default ReadingAssistantChat;
