import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MdAdd,
  MdChatBubbleOutline,
  MdCheck,
  MdCheckCircleOutline,
  MdClose,
  MdContentCopy,
  MdExpandLess,
  MdExpandMore,
  MdHistory,
  MdHistoryEdu,
  MdInfoOutline,
  MdMenuBook,
  MdRefresh,
  MdSend,
  MdViewSidebar,
} from 'react-icons/md';
import { useEnv } from '@/context/EnvContext';
import { useKeyDownActions } from '@/hooks/useKeyDownActions';
import ModalPortal from '@/components/ModalPortal';
import ReadingAnswerMarkdown from '@/app/reader/components/notebook/ReadingAnswerMarkdown';
import {
  getHarnessOverview,
  getHarnessSessionDetail,
  getHarnessSubjectDetail,
  settleHarnessSession,
  streamHarnessChat,
  type HarnessCognitiveSnapshot,
  type HarnessDigestCard,
  type HarnessInquiryDetail,
  type HarnessMessageItem,
  type HarnessOverview,
  type HarnessSessionSummary,
  type HarnessSubjectDetail,
  type HarnessSubjectSummary,
} from '@/services/readingAssistant/harness';
import ThoughtSubjectsView from './ThoughtSubjectsView';

type ThoughtTab = 'dialogue' | 'subjects' | 'digests';
const TAB_ORDER: ThoughtTab[] = ['dialogue', 'subjects', 'digests'];

const STARTER_PROMPTS = [
  '刚读完《置身事内》，感觉把招商引资说得太合理了，这难道不是腐败温床吗？',
  '最近有个困惑：一个观点逻辑自洽，是否就意味着它在现实中站得住脚？',
  '想把之前读过的几本书里关于「制度与人性」的看法放在一起梳理一下',
];

const formatTime = (iso?: string | null): string => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export default function ThoughtHarnessView() {
  const { appService } = useEnv();
  const [activeTab, setActiveTab] = useState<ThoughtTab>('dialogue');
  const [tabDirection, setTabDirection] = useState<'forward' | 'back' | 'none'>('none');

  const switchTab = useCallback(
    (nextTab: ThoughtTab) => {
      if (nextTab === activeTab) return;
      const prevIdx = TAB_ORDER.indexOf(activeTab);
      const nextIdx = TAB_ORDER.indexOf(nextTab);
      setTabDirection(nextIdx > prevIdx ? 'forward' : 'back');
      setMobileRailOpen(false);
      setActiveTab(nextTab);
    },
    [activeTab],
  );
  const [overview, setOverview] = useState<HarnessOverview>({
    subjects: [],
    activeSessions: [],
    recentDigests: [],
    casualHistory: [],
    evolutionProposals: [],
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Left rail & archive toggles
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [casualOpen, setCasualOpen] = useState(false);

  // Dialogue state
  const [currentSession, setCurrentSession] = useState<HarnessSessionSummary | null>(null);
  const [targetSubject, setTargetSubject] = useState<HarnessSubjectSummary | null>(null);
  const [targetInquiry, setTargetInquiry] = useState<HarnessInquiryDetail | null>(null);
  const [snapshot, setSnapshot] = useState<HarnessCognitiveSnapshot | null>(null);
  const [messages, setMessages] = useState<HarnessMessageItem[]>([]);
  const [routedReason, setRoutedReason] = useState('');
  const [snapshotExpanded, setSnapshotExpanded] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamStage, setStreamStage] = useState('');
  const [settling, setSettling] = useState(false);
  const [justSettledCard, setJustSettledCard] = useState<HarnessDigestCard | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<number | null>(null);

  // Subject detail & digest filter
  const [selectedSubjectDetail, setSelectedSubjectDetail] = useState<HarnessSubjectDetail | null>(
    null,
  );
  const [digestSubjectFilter, setDigestSubjectFilter] = useState<string>('all');

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getHarnessOverview();
      setOverview(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '加载思辨空间失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const el = messagesContainerRef.current;
    if (!el || (messages.length === 0 && !sending && !justSettledCard)) return;
    if (typeof el.scrollTo === 'function') {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, streamingText, sending, justSettledCard]);

  useEffect(() => () => streamAbortRef.current?.abort(), []);

  const handleBackKey = useCallback(() => {
    if (mobileRailOpen) {
      setMobileRailOpen(false);
    } else if (activeTab === 'subjects' && selectedSubjectDetail) {
      setSelectedSubjectDetail(null);
    }
  }, [mobileRailOpen, activeTab, selectedSubjectDetail]);

  useKeyDownActions({
    onCancel: handleBackKey,
    enabled:
      !!appService?.isAndroidApp &&
      (mobileRailOpen || (activeTab === 'subjects' && selectedSubjectDetail !== null)),
  });

  const openSession = useCallback(async (sessionId: number) => {
    setError('');
    setJustSettledCard(null);
    setMobileRailOpen(false);
    try {
      const detail = await getHarnessSessionDetail(sessionId);
      setCurrentSession(detail.session);
      setTargetSubject(detail.subject);
      setTargetInquiry(detail.inquiry);
      setSnapshot(detail.cognitiveSnapshot);
      setMessages(detail.messages);
      setRoutedReason('');
      setTabDirection('back');
      setActiveTab('dialogue');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '加载会话详情失败');
    }
  }, []);

  const startFreshEntryB = useCallback(() => {
    streamAbortRef.current?.abort();
    setCurrentSession(null);
    setTargetSubject(null);
    setTargetInquiry(null);
    setSnapshot(null);
    setMessages([]);
    setRoutedReason('');
    setJustSettledCard(null);
    setSnapshotExpanded(false);
    setMobileRailOpen(false);
    setError('');
    setTabDirection('back');
    setActiveTab('dialogue');
    setTimeout(() => composerRef.current?.focus({ preventScroll: true }), 0);
  }, []);

  const startDialogueForInquiry = useCallback(
    (subject: HarnessSubjectSummary, inquiry: HarnessInquiryDetail) => {
      streamAbortRef.current?.abort();
      setCurrentSession(null);
      setTargetSubject(subject);
      setTargetInquiry(inquiry);
      setSnapshot({
        subjectLabel: subject.type === 'book' ? `《${subject.title}》` : subject.title,
        inquiryTitle: inquiry.title,
        authorThesis: inquiry.authorThesis || '尚未记录作者论点底色',
        readerStance: inquiry.readerStance || '尚未形成明确立场',
        openQuestions: inquiry.openQuestions,
        turningPoint:
          inquiry.insights.find((item) => item.status === 'superseded')?.supersededReason ??
          '暂无认知转折记录',
      });
      setMessages([]);
      setRoutedReason(`定向命题：${inquiry.title}`);
      setJustSettledCard(null);
      setError('');
      setTabDirection('back');
      setActiveTab('dialogue');
      setTimeout(() => composerRef.current?.focus({ preventScroll: true }), 0);
    },
    [],
  );

  const handleSend = useCallback(async () => {
    const trimmed = composerText.trim();
    if (!trimmed || sending || settling) return;

    const optimisticUserId = -Date.now();
    const optimisticUserMsg: HarnessMessageItem = {
      id: optimisticUserId,
      sessionId: currentSession?.id ?? 0,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    const controller = new AbortController();
    streamAbortRef.current = controller;

    setComposerText('');
    setMessages((prev) => [...prev, optimisticUserMsg]);
    setSending(true);
    setStreamingText('');
    setStreamStage('正在整理语境并思考...');
    setError('');
    setJustSettledCard(null);

    let persistedUserId: number | null = null;
    try {
      const res = await streamHarnessChat(
        {
          message: trimmed,
          sessionId: currentSession?.status === 'active' ? currentSession.id : undefined,
          subjectId: !currentSession && targetSubject ? targetSubject.id : undefined,
          inquiryId: !currentSession && targetInquiry ? targetInquiry.id : undefined,
        },
        {
          signal: controller.signal,
          onMeta: (meta) => {
            persistedUserId = meta.userMessage.id;
            setCurrentSession(meta.session);
            setTargetSubject(meta.subject);
            setTargetInquiry(meta.inquiry);
            setSnapshot(meta.cognitiveSnapshot);
            setRoutedReason(meta.routedReason);
            setStreamStage('书友正在思考...');
            setMessages((prev) =>
              prev.map((m) => (m.id === optimisticUserId ? meta.userMessage : m)),
            );
          },
          onDelta: (delta) => {
            setStreamStage('');
            setStreamingText((prev) => prev + delta);
          },
        },
      );
      setCurrentSession(res.session);
      setTargetSubject(res.subject);
      setTargetInquiry(res.inquiry);
      setSnapshot(res.cognitiveSnapshot);
      setRoutedReason(res.routedReason);
      setMessages((prev) => {
        const replaced = prev.map((m) =>
          m.id === optimisticUserId || m.id === persistedUserId ? res.userMessage : m,
        );
        const hasUser = replaced.some((m) => m.id === res.userMessage.id);
        const next = hasUser ? [...replaced] : [...replaced, res.userMessage];
        if (!next.some((m) => m.id === res.assistantMessage.id)) {
          next.push(res.assistantMessage);
        }
        return next;
      });
      void loadOverview();
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      if (persistedUserId === null) {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticUserId));
        setComposerText(trimmed);
      }
      setError(err instanceof Error ? err.message : '发送失败');
    } finally {
      if (streamAbortRef.current === controller) {
        streamAbortRef.current = null;
      }
      setSending(false);
      setStreamingText('');
      setStreamStage('');
    }
  }, [composerText, sending, settling, currentSession, targetSubject, targetInquiry, loadOverview]);

  const handleSettle = useCallback(async () => {
    if (!currentSession || currentSession.status !== 'active' || settling) return;
    setSettling(true);
    setError('');
    try {
      const res = await settleHarnessSession(currentSession.id);
      setCurrentSession(res.session);
      if (res.inquiry) setTargetInquiry(res.inquiry);
      setJustSettledCard(res.digestCard);
      await loadOverview();
      if (
        res.session.subjectId !== null &&
        selectedSubjectDetail &&
        selectedSubjectDetail.subject.id === res.session.subjectId
      ) {
        const refreshed = await getHarnessSubjectDetail(res.session.subjectId);
        setSelectedSubjectDetail(refreshed);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '结算札记失败');
    } finally {
      setSettling(false);
    }
  }, [currentSession, settling, loadOverview, selectedSubjectDetail]);

  const handleCopyMessage = useCallback(async (msg: HarnessMessageItem) => {
    try {
      await navigator.clipboard?.writeText(msg.content);
      setCopiedMessageId(msg.id);
      setTimeout(() => {
        setCopiedMessageId((prev) => (prev === msg.id ? null : prev));
      }, 1800);
    } catch {
      // Clipboard may be unavailable in non-secure contexts
    }
  }, []);

  const digestSubjectNames = useMemo(() => {
    const names = new Set<string>();
    for (const item of overview.recentDigests) {
      if (item.subjectTitle) names.add(item.subjectTitle);
    }
    return Array.from(names);
  }, [overview.recentDigests]);

  const filteredDigests = useMemo(() => {
    if (digestSubjectFilter === 'all') return overview.recentDigests;
    return overview.recentDigests.filter((item) => item.subjectTitle === digestSubjectFilter);
  }, [overview.recentDigests, digestSubjectFilter]);

  const remainingTurnsForAutoClassify =
    currentSession &&
    currentSession.subjectId === null &&
    currentSession.bindingStatus === 'pending'
      ? Math.max(0, 5 - currentSession.userTurnCount)
      : null;

  const isSessionClosed = currentSession?.status === 'closed';

  return (
    <section
      aria-label='思辨空间'
      className='relative mx-auto flex min-h-0 w-full max-w-6xl flex-1 select-text flex-col px-3 pt-1.5 pb-2 sm:px-6 sm:pt-2 sm:pb-3'
    >
      {/* Single unified top bar */}
      <header className='border-base-300/80 mb-2.5 flex shrink-0 items-center justify-between gap-1.5 border-b pb-2 sm:mb-3 sm:gap-2 sm:pb-2.5'>
        <div className='flex min-w-0 items-center gap-1.5 sm:gap-2'>
          {activeTab === 'dialogue' && (
            <button
              type='button'
              aria-label='展开或收起对谈目录'
              onClick={() => setMobileRailOpen((v) => !v)}
              className='eink-bordered hover:bg-base-300/70 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 md:hidden'
            >
              <MdViewSidebar className='h-4 w-4' aria-hidden='true' />
            </button>
          )}
          <div
            role='tablist'
            aria-label='思辨视图'
            className='eink-bordered bg-base-300/45 relative inline-grid min-w-0 grid-cols-3 items-center rounded-lg p-0.5'
          >
            <span
              aria-hidden='true'
              className='apple-ease eink-bordered bg-base-100 pointer-events-none absolute inset-y-0.5 start-0.5 rounded-md shadow-xs transition-transform duration-300 eink:shadow-none eink:transition-none'
              style={{
                width: 'calc((100% - 0.25rem) / 3)',
                transform: `translate3d(${TAB_ORDER.indexOf(activeTab) * 100}%, 0, 0)`,
              }}
            />
            {(
              [
                ['dialogue', '漫谈', MdChatBubbleOutline, null],
                ['subjects', '书目与年轮', MdMenuBook, overview.subjects.length],
                ['digests', '思想札记', MdHistoryEdu, overview.recentDigests.length],
              ] as const
            ).map(([id, label, Icon, count]) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type='button'
                  role='tab'
                  aria-selected={active}
                  onClick={() => switchTab(id)}
                  className={`relative z-10 flex shrink-0 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs whitespace-nowrap transition-colors duration-200 active:scale-[0.97] eink:transition-none eink:active:scale-100 sm:gap-1.5 sm:px-3 ${
                    active
                      ? 'text-base-content font-semibold'
                      : 'text-base-content/65 hover:text-base-content'
                  }`}
                >
                  <Icon className='hidden h-3.5 w-3.5 sm:inline' aria-hidden='true' />
                  <span>{label}</span>
                  {count !== null && count > 0 && (
                    <span className='text-base-content/50 tabular-nums'>{count}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type='button'
          aria-label='刷新思辨空间'
          title='刷新思辨空间'
          disabled={loading}
          onClick={() => void loadOverview()}
          className='eink-bordered hover:bg-base-300/70 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors duration-150 disabled:opacity-40'
        >
          <MdRefresh
            className={`h-4 w-4 ${loading ? 'animate-spin eink:animate-none' : ''}`}
            aria-hidden='true'
          />
        </button>
      </header>

      {error && (
        <div
          role='alert'
          className='eink-bordered border-error/40 bg-error/10 text-error mb-3 shrink-0 rounded-lg border px-3.5 py-2 text-xs'
        >
          {error}
        </div>
      )}

      {/* TAB 1: SPLIT-PANE DIALOGUE STUDIO */}
      {activeTab === 'dialogue' && (
        <div
          key='tab-dialogue'
          className={`${
            tabDirection === 'forward'
              ? 'thought-push-forward'
              : tabDirection === 'back'
                ? 'thought-push-back'
                : 'thought-view-enter'
          } relative flex min-h-0 flex-1 gap-4`}
        >
          {/* Desktop static left rail (md+ only; mobile uses bottom sheet outside transformed container) */}
          <aside
            aria-label='对谈目录'
            className='eink-bordered border-base-300/70 bg-base-100/70 hidden w-64 shrink-0 flex-col overflow-hidden rounded-lg border md:flex'
          >
            <div className='border-base-200 border-b p-2.5'>
              <button
                type='button'
                onClick={startFreshEntryB}
                className='btn btn-sm btn-contrast w-full justify-center gap-1.5 rounded-lg text-xs'
              >
                <MdAdd className='h-4 w-4' aria-hidden='true' />
                新建自由漫谈
              </button>
            </div>

            <div className='min-h-0 flex-1 overflow-y-auto p-2'>
              <div className='mb-1.5 px-2 pt-1 text-[11px] font-medium text-base-content/55'>
                进行中 ({overview.activeSessions.length})
              </div>
              {overview.activeSessions.length === 0 ? (
                <p className='text-base-content/50 px-2 py-3 text-xs'>暂无进行中的对谈</p>
              ) : (
                <ul className='space-y-1'>
                  {overview.activeSessions.map((sess) => {
                    const selected = currentSession?.id === sess.id;
                    return (
                      <li key={sess.id}>
                        <button
                          type='button'
                          onClick={() => void openSession(sess.id)}
                          className={`flex w-full flex-col rounded-md px-2.5 py-2 text-start transition-colors duration-150 ${
                            selected
                              ? 'bg-base-content text-base-100'
                              : 'hover:bg-base-200/80 text-base-content'
                          }`}
                        >
                          <span className='truncate text-xs font-medium'>{sess.subjectTitle}</span>
                          <span
                            className={`mt-0.5 flex items-center justify-between gap-2 text-[11px] tabular-nums ${
                              selected ? 'text-base-100/75' : 'text-base-content/55'
                            }`}
                          >
                            <span className='truncate'>
                              {sess.inquiryTitle
                                ? sess.inquiryTitle
                                : sess.subjectId === null
                                  ? `${sess.userTurnCount}/5 轮`
                                  : '自由漫谈'}
                            </span>
                            <span className='shrink-0'>{formatTime(sess.lastMessageAt)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* Casual archive collapsible section */}
              {overview.casualHistory.length > 0 && (
                <div className='border-base-200 mt-3 border-t pt-2.5'>
                  <button
                    type='button'
                    onClick={() => setCasualOpen((v) => !v)}
                    className='text-base-content/65 hover:text-base-content flex w-full items-center justify-between px-2 py-1 text-[11px] font-medium transition-colors duration-150'
                  >
                    <span className='flex items-center gap-1'>
                      <MdHistory className='h-3.5 w-3.5' aria-hidden='true' />
                      闲聊归档 ({overview.casualHistory.length})
                    </span>
                    {casualOpen ? (
                      <MdExpandLess className='h-4 w-4' aria-hidden='true' />
                    ) : (
                      <MdExpandMore className='h-4 w-4' aria-hidden='true' />
                    )}
                  </button>
                  {casualOpen && (
                    <ul className='mt-1 space-y-1'>
                      {overview.casualHistory.slice(0, 15).map((sess) => {
                        const selected = currentSession?.id === sess.id;
                        return (
                          <li key={sess.id}>
                            <button
                              type='button'
                              onClick={() => void openSession(sess.id)}
                              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-start text-[11px] tabular-nums transition-colors duration-150 ${
                                selected
                                  ? 'bg-base-content text-base-100'
                                  : 'hover:bg-base-200/80 text-base-content/75'
                              }`}
                            >
                              <span>
                                #{sess.id} · {sess.userTurnCount} 轮
                              </span>
                              <span className='opacity-70'>{formatTime(sess.lastMessageAt)}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </aside>

          {/* Main Dialogue Stage */}
          <div className='flex min-h-0 min-w-0 flex-1 flex-col'>
            {/* Slim context bar (only when snapshot or session exists) */}
            {(snapshot || currentSession) && (
              <div className='eink-bordered border-base-300/70 bg-base-100 mb-2 shrink-0 overflow-hidden rounded-lg border sm:mb-3'>
                <div className='flex items-center justify-between gap-2 px-3 py-2 sm:px-3.5'>
                  <div className='flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2'>
                    <span className='truncate text-xs font-semibold sm:text-sm'>
                      {snapshot?.subjectLabel ?? currentSession?.subjectTitle ?? '自由漫谈'}
                    </span>
                    {snapshot?.inquiryTitle && (
                      <span className='text-base-content/60 hidden truncate text-xs sm:inline'>
                        · {snapshot.inquiryTitle}
                      </span>
                    )}
                    {routedReason && (
                      <span className='bg-base-200 text-base-content/70 hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] lg:inline'>
                        {routedReason}
                      </span>
                    )}
                  </div>

                  <div className='flex shrink-0 items-center gap-1 sm:gap-1.5'>
                    {snapshot && (
                      <button
                        type='button'
                        onClick={() => setSnapshotExpanded((v) => !v)}
                        className='btn btn-ghost btn-xs eink-bordered gap-0.5 rounded-md px-2 text-xs sm:gap-1'
                      >
                        <MdInfoOutline className='h-3.5 w-3.5' aria-hidden='true' />
                        <span>底色</span>
                        {snapshotExpanded ? (
                          <MdExpandLess className='h-3.5 w-3.5' aria-hidden='true' />
                        ) : (
                          <MdExpandMore className='h-3.5 w-3.5' aria-hidden='true' />
                        )}
                      </button>
                    )}

                    {currentSession?.status === 'active' && messages.length > 0 && (
                      <button
                        type='button'
                        disabled={settling || sending}
                        onClick={() => void handleSettle()}
                        className='btn btn-xs btn-contrast gap-1 rounded-md px-2 text-xs sm:px-2.5'
                      >
                        <MdCheckCircleOutline className='h-3.5 w-3.5' aria-hidden='true' />
                        <span>
                          {settling
                            ? '沉淀中...'
                            : currentSession.subjectId === null
                              ? '归档'
                              : '立即结算札记'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {snapshot && (
                  <div className='apple-accordion' data-open={snapshotExpanded}>
                    <div>
                      <dl className='border-base-200 bg-base-200/35 grid gap-x-6 gap-y-2 border-t px-3 py-2.5 text-xs sm:grid-cols-2 sm:gap-y-2.5 sm:px-3.5 sm:py-3'>
                        {routedReason && (
                          <div className='sm:col-span-2 lg:hidden'>
                            <dt className='text-base-content/55 font-medium'>当前状态</dt>
                            <dd className='text-base-content/85 mt-0.5'>{routedReason}</dd>
                          </div>
                        )}
                        <div>
                          <dt className='text-base-content/55 font-medium'>读者核心立场</dt>
                          <dd className='text-base-content/90 mt-0.5 leading-relaxed'>
                            {snapshot.readerStance}
                          </dd>
                        </div>
                        <div>
                          <dt className='text-base-content/55 font-medium'>待解核心困惑</dt>
                          <dd className='text-base-content/90 mt-0.5 leading-relaxed'>
                            {snapshot.openQuestions.length > 0
                              ? snapshot.openQuestions.join('；')
                              : '暂无未决困惑'}
                          </dd>
                        </div>
                        <div>
                          <dt className='text-base-content/55 font-medium'>作者论点底色</dt>
                          <dd className='text-base-content/90 mt-0.5 leading-relaxed'>
                            {snapshot.authorThesis}
                          </dd>
                        </div>
                        <div>
                          <dt className='text-base-content/55 font-medium'>近期认知转折</dt>
                          <dd className='text-base-content/90 mt-0.5 leading-relaxed'>
                            {snapshot.turningPoint}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Editorial dialogue stream */}
            <div ref={messagesContainerRef} className='min-h-0 flex-1 overflow-y-auto pe-1'>
              <div className='mx-auto flex w-full max-w-[68ch] flex-col gap-5 py-2'>
                {messages.length === 0 && !sending ? (
                  <div className='py-3 sm:py-10'>
                    <h2 className='text-lg font-semibold tracking-tight sm:text-xl'>
                      合上书，接着往下想
                    </h2>
                    <p className='text-base-content/70 mt-1.5 text-xs leading-relaxed sm:mt-2 sm:text-sm'>
                      无需预先挑选书目，直接抛出你的阅读感想或困惑。聊满 5 轮后由 AI
                      结合完整对话判断归属书目、新建主题或归为闲聊；静默 20 分钟自动结算沉淀。
                    </p>
                    <div className='mt-4 space-y-2 sm:mt-6'>
                      <p className='text-base-content/55 text-xs font-medium'>试着这样开场</p>
                      <div className='flex flex-col gap-2'>
                        {STARTER_PROMPTS.map((prompt) => (
                          <button
                            key={prompt}
                            type='button'
                            onClick={() => {
                              setComposerText(prompt);
                              composerRef.current?.focus();
                            }}
                            className='eink-bordered border-base-300/70 bg-base-100 hover:bg-base-200/70 rounded-lg border px-3 py-2 text-start text-xs leading-relaxed transition-colors duration-150 sm:px-3.5 sm:py-2.5'
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {messages.map((msg) =>
                      msg.role === 'user' ? (
                        <div key={msg.id} className='flex justify-end'>
                          <div className='eink-bordered border-base-300/80 bg-base-100 max-w-[85%] rounded-lg border px-4 py-2.5 text-sm leading-relaxed'>
                            <p className='whitespace-pre-wrap'>{msg.content}</p>
                          </div>
                        </div>
                      ) : (
                        <article key={msg.id} className='group space-y-1.5'>
                          <div className='flex items-center justify-between text-[11px] text-base-content/55'>
                            <span className='font-medium'>书友</span>
                            <div className='flex items-center gap-2'>
                              <span className='tabular-nums'>{formatTime(msg.createdAt)}</span>
                              <button
                                type='button'
                                aria-label='复制回复'
                                onClick={() => void handleCopyMessage(msg)}
                                className='hover:text-base-content inline-flex items-center gap-1 rounded px-1.5 py-0.5 opacity-70 transition-colors duration-150 hover:opacity-100'
                              >
                                {copiedMessageId === msg.id ? (
                                  <>
                                    <MdCheck className='h-3.5 w-3.5' aria-hidden='true' />
                                    <span>已复制</span>
                                  </>
                                ) : (
                                  <>
                                    <MdContentCopy className='h-3.5 w-3.5' aria-hidden='true' />
                                    <span>复制</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                          <div className='text-base-content/95 text-sm leading-7'>
                            <ReadingAnswerMarkdown content={msg.content} />
                          </div>
                        </article>
                      ),
                    )}

                    {sending && (
                      <article className='space-y-1.5'>
                        <div className='text-[11px] font-medium text-base-content/55'>书友</div>
                        {streamingText ? (
                          <div className='text-base-content/95 text-sm leading-7'>
                            <ReadingAnswerMarkdown content={streamingText} isStreaming />
                          </div>
                        ) : (
                          <p className='text-base-content/60 inline-flex items-center gap-2 text-xs'>
                            <span className='bg-base-content/60 inline-block h-1.5 w-1.5 animate-pulse rounded-full eink:animate-none' />
                            {streamStage || '正在思考...'}
                          </p>
                        )}
                      </article>
                    )}
                  </>
                )}

                {justSettledCard && (
                  <div className='eink-bordered border-base-300/80 bg-base-100 rounded-lg border p-4'>
                    <div className='border-base-200 mb-2.5 flex items-center justify-between border-b pb-2'>
                      <span className='text-xs font-semibold'>已沉淀 · 思想札记卡片</span>
                      <span className='text-base-content/50 text-[11px] tabular-nums'>
                        {formatTime(justSettledCard.settledAt)}
                      </span>
                    </div>
                    <ReadingAnswerMarkdown content={justSettledCard.digestCardMarkdown} />
                  </div>
                )}

                {isSessionClosed && currentSession.subjectId === null && !justSettledCard && (
                  <div className='eink-bordered border-base-300/70 bg-base-100/70 text-base-content/70 rounded-lg border px-4 py-2.5 text-xs'>
                    该会话已轻量归档为闲聊记录，未创建书目主题或思维年轮。
                  </div>
                )}
              </div>
            </div>

            {/* Grounded composer */}
            <div className='mx-auto mt-1.5 w-full max-w-[68ch] shrink-0 sm:mt-2'>
              <div className='eink-bordered border-base-300 bg-base-100 rounded-lg border p-2 focus-within:ring-2 focus-within:ring-base-content/15 sm:p-2.5'>
                <textarea
                  ref={composerRef}
                  rows={1}
                  value={composerText}
                  disabled={sending || settling || isSessionClosed}
                  onChange={(e) => setComposerText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={
                    isSessionClosed
                      ? '该会话已关闭，打开目录新建自由漫谈'
                      : '写下你的读书感想、反驳或困惑...'
                  }
                  className='textarea textarea-ghost max-h-32 min-h-[36px] w-full resize-none border-0 bg-transparent px-1 py-0.5 text-sm leading-relaxed focus:outline-none sm:min-h-[48px]'
                />
                <div className='mt-1 flex items-center justify-between gap-2 px-1 sm:mt-1.5'>
                  <span className='text-base-content/50 truncate text-[11px]'>
                    {remainingTurnsForAutoClassify !== null && remainingTurnsForAutoClassify > 0 ? (
                      `再聊 ${remainingTurnsForAutoClassify} 轮由 AI 自动归类`
                    ) : (
                      <span className='hidden sm:inline'>Enter 发送 · Shift+Enter 换行</span>
                    )}
                  </span>
                  <button
                    type='button'
                    aria-label='发送思辨消息'
                    disabled={!composerText.trim() || sending || settling || isSessionClosed}
                    onClick={() => void handleSend()}
                    className='btn btn-sm btn-contrast h-8 shrink-0 gap-1 rounded-md px-3 text-xs'
                  >
                    <MdSend className='h-3.5 w-3.5' aria-hidden='true' />
                    发送
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SUBJECTS & THINKING RINGS */}
      {activeTab === 'subjects' && (
        <div
          key='tab-subjects'
          className={`${
            tabDirection === 'forward'
              ? 'thought-push-forward'
              : tabDirection === 'back'
                ? 'thought-push-back'
                : 'thought-view-enter'
          } min-h-0 flex-1 overflow-y-auto pe-1`}
        >
          <ThoughtSubjectsView
            subjects={overview.subjects}
            evolutionProposals={overview.evolutionProposals}
            selectedDetail={selectedSubjectDetail}
            onSelectDetail={setSelectedSubjectDetail}
            onRefreshOverview={loadOverview}
            onStartDialogueForInquiry={startDialogueForInquiry}
            onSubjectDeleted={(subjectId) => {
              if (targetSubject?.id === subjectId) startFreshEntryB();
            }}
            onError={setError}
          />
        </div>
      )}

      {/* TAB 3: EDITORIAL DIGEST ARCHIVE */}
      {activeTab === 'digests' && (
        <div
          key='tab-digests'
          className={`${
            tabDirection === 'forward'
              ? 'thought-push-forward'
              : tabDirection === 'back'
                ? 'thought-push-back'
                : 'thought-view-enter'
          } min-h-0 flex-1 overflow-y-auto pe-1`}
        >
          <div className='mx-auto w-full max-w-3xl space-y-5 pb-6'>
            <div>
              <h2 className='text-lg font-semibold tracking-tight'>思想札记</h2>
              <p className='text-base-content/70 mt-0.5 text-sm leading-relaxed'>
                每次深度对谈结算后沉淀的观点卡片，可随时回溯完整原对话
              </p>
            </div>

            {digestSubjectNames.length > 1 && (
              <div className='flex flex-wrap items-center gap-1.5'>
                <button
                  type='button'
                  onClick={() => setDigestSubjectFilter('all')}
                  className={`eink-bordered rounded-full px-3 py-1 text-xs transition-colors duration-150 ${
                    digestSubjectFilter === 'all'
                      ? 'bg-base-content text-base-100 font-medium'
                      : 'bg-base-100 hover:bg-base-300/60 text-base-content/75'
                  }`}
                >
                  全部 ({overview.recentDigests.length})
                </button>
                {digestSubjectNames.map((name) => (
                  <button
                    key={name}
                    type='button'
                    onClick={() => setDigestSubjectFilter(name)}
                    className={`eink-bordered rounded-full px-3 py-1 text-xs transition-colors duration-150 ${
                      digestSubjectFilter === name
                        ? 'bg-base-content text-base-100 font-medium'
                        : 'bg-base-100 hover:bg-base-300/60 text-base-content/75'
                    }`}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}

            {filteredDigests.length === 0 ? (
              <div className='eink-bordered border-base-300/70 bg-base-100 rounded-lg border px-6 py-12 text-center'>
                <p className='text-sm font-medium'>暂无已结算的思想札记</p>
                <p className='text-base-content/65 mt-1 text-xs'>
                  已归类对谈静默 20 分钟后会自动沉淀，或在漫谈顶部点击「立即结算札记」
                </p>
              </div>
            ) : (
              <div className='space-y-4'>
                {filteredDigests.map((sess) => (
                  <article
                    key={sess.id}
                    className='eink-bordered border-base-300/70 bg-base-100 overflow-hidden rounded-lg border'
                  >
                    <div className='border-base-200 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3'>
                      <div className='flex min-w-0 flex-wrap items-baseline gap-2'>
                        <h3 className='text-sm font-semibold'>{sess.subjectTitle}</h3>
                        {sess.inquiryTitle && (
                          <span className='text-base-content/60 text-xs'>{sess.inquiryTitle}</span>
                        )}
                      </div>
                      <div className='flex shrink-0 items-center gap-3'>
                        <span className='text-base-content/50 text-[11px] tabular-nums'>
                          {formatTime(sess.digestCard?.settledAt ?? sess.lastMessageAt)}
                        </span>
                        <button
                          type='button'
                          onClick={() => void openSession(sess.id)}
                          className='btn btn-ghost btn-xs eink-bordered rounded-md text-xs'
                        >
                          查看原对话
                        </button>
                      </div>
                    </div>
                    {sess.digestCard?.digestCardMarkdown && (
                      <div className='px-4 py-3.5 text-sm leading-relaxed'>
                        <ReadingAnswerMarkdown content={sess.digestCard.digestCardMarkdown} />
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile iOS-style bottom sheet mounted only when open */}
      {mobileRailOpen && (
        <ModalPortal showOverlay={false}>
          <div className='fixed inset-0 z-50 md:hidden'>
            <button
              type='button'
              aria-label='关闭对谈目录'
              onClick={() => setMobileRailOpen(false)}
              className='thought-backdrop-in bg-base-content/30 absolute inset-0 backdrop-blur-[2px] eink:backdrop-blur-none'
            />
            <div
              role='dialog'
              aria-label='对谈目录'
              className='thought-sheet-up eink-bordered border-base-300 bg-base-100 absolute inset-x-0 bottom-0 flex max-h-[72vh] flex-col overflow-hidden rounded-t-2xl border-t shadow-2xl eink:shadow-none'
            >
              <div className='flex justify-center pt-2 pb-1'>
                <span className='bg-base-content/20 h-1 w-9 rounded-full' aria-hidden='true' />
              </div>
              <div className='border-base-200 flex items-center justify-between gap-2 border-b px-4 py-2'>
                <span className='text-sm font-semibold'>对谈目录</span>
                <button
                  type='button'
                  aria-label='收起对谈目录'
                  onClick={() => setMobileRailOpen(false)}
                  className='eink-bordered hover:bg-base-200 flex h-8 w-8 items-center justify-center rounded-full'
                >
                  <MdClose className='h-4 w-4' aria-hidden='true' />
                </button>
              </div>
              <div className='border-base-200 border-b px-4 py-2.5'>
                <button
                  type='button'
                  onClick={startFreshEntryB}
                  className='btn btn-sm btn-contrast w-full justify-center gap-1.5 rounded-lg text-xs'
                >
                  <MdAdd className='h-4 w-4' aria-hidden='true' />
                  新建自由漫谈
                </button>
              </div>
              <div className='min-h-0 flex-1 overflow-y-auto px-3 py-2.5 pb-6'>
                <div className='mb-1.5 px-2 text-[11px] font-medium text-base-content/55'>
                  进行中 ({overview.activeSessions.length})
                </div>
                {overview.activeSessions.length === 0 ? (
                  <p className='text-base-content/50 px-2 py-3 text-xs'>暂无进行中的对谈</p>
                ) : (
                  <ul className='space-y-1'>
                    {overview.activeSessions.map((sess) => {
                      const selected = currentSession?.id === sess.id;
                      return (
                        <li key={sess.id}>
                          <button
                            type='button'
                            onClick={() => void openSession(sess.id)}
                            className={`flex w-full flex-col rounded-lg px-3 py-2.5 text-start transition-colors duration-150 ${
                              selected
                                ? 'bg-base-content text-base-100'
                                : 'hover:bg-base-200/80 text-base-content'
                            }`}
                          >
                            <span className='truncate text-xs font-medium'>
                              {sess.subjectTitle}
                            </span>
                            <span
                              className={`mt-0.5 flex items-center justify-between gap-2 text-[11px] tabular-nums ${
                                selected ? 'text-base-100/75' : 'text-base-content/55'
                              }`}
                            >
                              <span className='truncate'>
                                {sess.inquiryTitle
                                  ? sess.inquiryTitle
                                  : sess.subjectId === null
                                    ? `${sess.userTurnCount}/5 轮`
                                    : '自由漫谈'}
                              </span>
                              <span className='shrink-0'>{formatTime(sess.lastMessageAt)}</span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {overview.casualHistory.length > 0 && (
                  <div className='border-base-200 mt-3 border-t pt-2.5'>
                    <button
                      type='button'
                      onClick={() => setCasualOpen((v) => !v)}
                      className='text-base-content/65 hover:text-base-content flex w-full items-center justify-between px-2 py-1 text-[11px] font-medium transition-colors duration-150'
                    >
                      <span className='flex items-center gap-1'>
                        <MdHistory className='h-3.5 w-3.5' aria-hidden='true' />
                        闲聊归档 ({overview.casualHistory.length})
                      </span>
                      {casualOpen ? (
                        <MdExpandLess className='h-4 w-4' aria-hidden='true' />
                      ) : (
                        <MdExpandMore className='h-4 w-4' aria-hidden='true' />
                      )}
                    </button>
                    {casualOpen && (
                      <ul className='mt-1 space-y-1'>
                        {overview.casualHistory.slice(0, 15).map((sess) => {
                          const selected = currentSession?.id === sess.id;
                          return (
                            <li key={sess.id}>
                              <button
                                type='button'
                                onClick={() => void openSession(sess.id)}
                                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-start text-[11px] tabular-nums transition-colors duration-150 ${
                                  selected
                                    ? 'bg-base-content text-base-100'
                                    : 'hover:bg-base-200/80 text-base-content/75'
                                }`}
                              >
                                <span>
                                  #{sess.id} · {sess.userTurnCount} 轮
                                </span>
                                <span className='opacity-70'>{formatTime(sess.lastMessageAt)}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </section>
  );
}
