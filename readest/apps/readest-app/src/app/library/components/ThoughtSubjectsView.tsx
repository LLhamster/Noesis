import { useCallback, useMemo, useState } from 'react';
import {
  MdAdd,
  MdArrowBack,
  MdAutoFixHigh,
  MdChevronRight,
  MdDeleteOutline,
  MdExpandLess,
  MdExpandMore,
  MdLightbulbOutline,
  MdMenuBook,
} from 'react-icons/md';
import {
  acceptHarnessEvolutionProposal,
  analyzeHarnessEvolution,
  createHarnessInquiry,
  createHarnessSubject,
  deleteHarnessSubject,
  dismissHarnessEvolutionProposal,
  getHarnessSubjectDetail,
  updateHarnessInquiry,
  type HarnessEvolutionProposal,
  type HarnessInquiryDetail,
  type HarnessSubjectDetail,
  type HarnessSubjectSummary,
  type HarnessSubjectType,
} from '@/services/readingAssistant/harness';

type SubjectFilter = 'all' | HarnessSubjectType;

const EVOLUTION_LABELS: Record<HarnessEvolutionProposal['type'], string> = {
  MERGE: '合并',
  SPLIT: '分裂',
  UPGRADE_TITLE: '标题升格',
};

interface ThoughtSubjectsViewProps {
  subjects: HarnessSubjectSummary[];
  evolutionProposals: HarnessEvolutionProposal[];
  selectedDetail: HarnessSubjectDetail | null;
  onSelectDetail: (detail: HarnessSubjectDetail | null) => void;
  onRefreshOverview: () => Promise<void>;
  onStartDialogueForInquiry: (
    subject: HarnessSubjectSummary,
    inquiry: HarnessInquiryDetail,
  ) => void;
  onSubjectDeleted: (subjectId: number) => void;
  onError: (message: string) => void;
}

export default function ThoughtSubjectsView({
  subjects,
  evolutionProposals,
  selectedDetail,
  onSelectDetail,
  onRefreshOverview,
  onStartDialogueForInquiry,
  onSubjectDeleted,
  onError,
}: ThoughtSubjectsViewProps) {
  const [filter, setFilter] = useState<SubjectFilter>('all');
  const [detailLoading, setDetailLoading] = useState(false);
  const [analyzingEvolution, setAnalyzingEvolution] = useState(false);
  const [processingProposalId, setProcessingProposalId] = useState<number | null>(null);
  const [evolutionHint, setEvolutionHint] = useState('');

  // Create subject form
  const [showNewSubjectForm, setShowNewSubjectForm] = useState(false);
  const [newSubjectType, setNewSubjectType] = useState<HarnessSubjectType>('book');
  const [newSubjectTitle, setNewSubjectTitle] = useState('');
  const [newSubjectAuthor, setNewSubjectAuthor] = useState('');
  const [newSubjectTags, setNewSubjectTags] = useState('');

  // Create inquiry form
  const [showNewInquiryForm, setShowNewInquiryForm] = useState(false);
  const [newInquiryTitle, setNewInquiryTitle] = useState('');
  const [newInquiryAuthorThesis, setNewInquiryAuthorThesis] = useState('');
  const [newInquiryStance, setNewInquiryStance] = useState('');

  // Edit inquiry form
  const [editingInquiryId, setEditingInquiryId] = useState<number | null>(null);
  const [editAuthorThesis, setEditAuthorThesis] = useState('');
  const [editReaderStance, setEditReaderStance] = useState('');
  const [editOpenQuestions, setEditOpenQuestions] = useState('');

  // Collapsible superseded thinking-ring history per inquiry
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<number, boolean>>({});

  const filteredSubjects = useMemo(() => {
    if (filter === 'all') return subjects;
    return subjects.filter((item) => item.type === filter);
  }, [subjects, filter]);

  const openSubjectDetail = useCallback(
    async (subjectId: number) => {
      setDetailLoading(true);
      onError('');
      try {
        const detail = await getHarnessSubjectDetail(subjectId);
        onSelectDetail(detail);
        setEditingInquiryId(null);
        setShowNewInquiryForm(false);
      } catch (err: unknown) {
        onError(err instanceof Error ? err.message : '加载书目详情失败');
      } finally {
        setDetailLoading(false);
      }
    },
    [onError, onSelectDetail],
  );

  const handleCreateSubject = useCallback(async () => {
    if (!newSubjectTitle.trim()) return;
    onError('');
    try {
      const tags = newSubjectTags
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const created = await createHarnessSubject({
        type: newSubjectType,
        title: newSubjectTitle.trim(),
        author: newSubjectAuthor.trim() || undefined,
        tags,
      });
      setNewSubjectTitle('');
      setNewSubjectAuthor('');
      setNewSubjectTags('');
      setShowNewSubjectForm(false);
      await onRefreshOverview();
      await openSubjectDetail(created.id);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : '创建主体失败');
    }
  }, [
    newSubjectType,
    newSubjectTitle,
    newSubjectAuthor,
    newSubjectTags,
    onError,
    onRefreshOverview,
    openSubjectDetail,
  ]);

  const handleDeleteSubject = useCallback(
    async (subjectId: number) => {
      onError('');
      try {
        await deleteHarnessSubject(subjectId);
        onSelectDetail(null);
        onSubjectDeleted(subjectId);
        await onRefreshOverview();
      } catch (err: unknown) {
        onError(err instanceof Error ? err.message : '删除主体失败');
      }
    },
    [onError, onSelectDetail, onSubjectDeleted, onRefreshOverview],
  );

  const handleCreateInquiry = useCallback(async () => {
    if (!selectedDetail || !newInquiryTitle.trim()) return;
    onError('');
    try {
      await createHarnessInquiry(selectedDetail.subject.id, {
        title: newInquiryTitle.trim(),
        authorThesis: newInquiryAuthorThesis.trim(),
        readerStance: newInquiryStance.trim(),
      });
      setNewInquiryTitle('');
      setNewInquiryAuthorThesis('');
      setNewInquiryStance('');
      setShowNewInquiryForm(false);
      await openSubjectDetail(selectedDetail.subject.id);
      await onRefreshOverview();
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : '创建命题失败');
    }
  }, [
    selectedDetail,
    newInquiryTitle,
    newInquiryAuthorThesis,
    newInquiryStance,
    onError,
    openSubjectDetail,
    onRefreshOverview,
  ]);

  const startEditInquiry = useCallback((inquiry: HarnessInquiryDetail) => {
    setEditingInquiryId(inquiry.id);
    setEditAuthorThesis(inquiry.authorThesis);
    setEditReaderStance(inquiry.readerStance);
    setEditOpenQuestions(inquiry.openQuestions.join('\n'));
  }, []);

  const handleSaveInquiry = useCallback(
    async (inquiryId: number) => {
      if (!selectedDetail) return;
      onError('');
      try {
        const questions = editOpenQuestions
          .split('\n')
          .map((q) => q.trim())
          .filter(Boolean);
        await updateHarnessInquiry(inquiryId, {
          authorThesis: editAuthorThesis.trim(),
          readerStance: editReaderStance.trim(),
          openQuestions: questions,
        });
        setEditingInquiryId(null);
        await openSubjectDetail(selectedDetail.subject.id);
      } catch (err: unknown) {
        onError(err instanceof Error ? err.message : '保存命题失败');
      }
    },
    [
      selectedDetail,
      editAuthorThesis,
      editReaderStance,
      editOpenQuestions,
      onError,
      openSubjectDetail,
    ],
  );

  const handleAnalyzeEvolution = useCallback(async () => {
    if (analyzingEvolution) return;
    setAnalyzingEvolution(true);
    setEvolutionHint('');
    onError('');
    try {
      const proposals = await analyzeHarnessEvolution();
      await onRefreshOverview();
      if (proposals.length === 0) {
        setEvolutionHint('当前跨书主题结构清晰，暂无需要合并、分裂或升格的建议。');
      }
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : '检测主题演进失败');
    } finally {
      setAnalyzingEvolution(false);
    }
  }, [analyzingEvolution, onError, onRefreshOverview]);

  const handleAcceptProposal = useCallback(
    async (proposalId: number) => {
      if (processingProposalId !== null) return;
      setProcessingProposalId(proposalId);
      setEvolutionHint('');
      onError('');
      try {
        await acceptHarnessEvolutionProposal(proposalId);
        await onRefreshOverview();
      } catch (err: unknown) {
        onError(err instanceof Error ? err.message : '执行主题演进失败');
      } finally {
        setProcessingProposalId(null);
      }
    },
    [processingProposalId, onError, onRefreshOverview],
  );

  const handleDismissProposal = useCallback(
    async (proposalId: number) => {
      if (processingProposalId !== null) return;
      setProcessingProposalId(proposalId);
      onError('');
      try {
        await dismissHarnessEvolutionProposal(proposalId);
        await onRefreshOverview();
      } catch (err: unknown) {
        onError(err instanceof Error ? err.message : '忽略建议失败');
      } finally {
        setProcessingProposalId(null);
      }
    },
    [processingProposalId, onError, onRefreshOverview],
  );

  if (selectedDetail) {
    const { subject, inquiries } = selectedDetail;
    const displayTitle = subject.type === 'book' ? `《${subject.title}》` : subject.title;

    return (
      <div
        key={`subject-detail-${subject.id}`}
        className='thought-push-forward mx-auto w-full max-w-3xl space-y-5 pb-6'
      >
        {/* Breadcrumb header */}
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <div className='flex min-w-0 items-center gap-2'>
            <button
              type='button'
              onClick={() => onSelectDetail(null)}
              aria-label='返回书目与年轮'
              className='eink-bordered hover:bg-base-300/70 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-base-content/15'
            >
              <MdArrowBack className='h-4 w-4' aria-hidden='true' />
            </button>
            <div className='min-w-0'>
              <h2 className='truncate text-lg font-semibold tracking-tight'>{displayTitle}</h2>
              <p className='text-base-content/65 text-xs'>
                {subject.author ? `${subject.author} · ` : ''}
                {subject.type === 'book' ? '书目' : '跨书主题'}
                {subject.tags.length > 0 ? ` · ${subject.tags.map((t) => `#${t}`).join(' ')}` : ''}
              </p>
            </div>
          </div>

          <div className='flex items-center gap-2'>
            <button
              type='button'
              onClick={() => setShowNewInquiryForm((v) => !v)}
              className='btn btn-sm btn-contrast gap-1 rounded-lg text-xs'
            >
              <MdAdd className='h-4 w-4' aria-hidden='true' />
              新建命题
            </button>
            <button
              type='button'
              aria-label='删除主体'
              title='删除主体'
              onClick={() => void handleDeleteSubject(subject.id)}
              className='btn btn-ghost btn-sm eink-bordered text-error rounded-lg px-2.5'
            >
              <MdDeleteOutline className='h-4 w-4' aria-hidden='true' />
            </button>
          </div>
        </div>

        {/* Auto-updated macro summary */}
        {subject.summary && (
          <div className='eink-bordered border-base-300/70 bg-base-100/75 rounded-lg border px-4 py-3'>
            <p className='text-base-content/55 mb-1 text-[11px] font-medium'>宏观认知综述</p>
            <p className='text-base-content/90 text-xs leading-relaxed'>{subject.summary}</p>
          </div>
        )}

        {/* Inline create inquiry panel */}
        {showNewInquiryForm && (
          <div className='eink-bordered border-base-300/70 bg-base-100 space-y-3 rounded-lg border p-4'>
            <h3 className='text-sm font-semibold'>新建探究命题</h3>
            <input
              type='text'
              value={newInquiryTitle}
              onChange={(e) => setNewInquiryTitle(e.target.value)}
              placeholder='命题标题（如：土地财政拉动经济的机制与副作用）'
              className='input input-sm eink-bordered border-base-300 bg-base-100 w-full rounded-md'
            />
            <textarea
              rows={2}
              value={newInquiryAuthorThesis}
              onChange={(e) => setNewInquiryAuthorThesis(e.target.value)}
              placeholder='作者论点底色（选填）'
              className='textarea textarea-sm eink-bordered border-base-300 bg-base-100 w-full rounded-md'
            />
            <textarea
              rows={2}
              value={newInquiryStance}
              onChange={(e) => setNewInquiryStance(e.target.value)}
              placeholder='读者当前立场（选填）'
              className='textarea textarea-sm eink-bordered border-base-300 bg-base-100 w-full rounded-md'
            />
            <div className='flex justify-end gap-2'>
              <button
                type='button'
                onClick={() => setShowNewInquiryForm(false)}
                className='btn btn-ghost btn-sm eink-bordered rounded-lg text-xs'
              >
                取消
              </button>
              <button
                type='button'
                disabled={!newInquiryTitle.trim()}
                onClick={() => void handleCreateInquiry()}
                className='btn btn-sm btn-contrast rounded-lg text-xs'
              >
                创建命题
              </button>
            </div>
          </div>
        )}

        {/* Inquiries & Thinking Rings */}
        {detailLoading ? (
          <div className='space-y-3'>
            {[0, 1].map((i) => (
              <div
                key={i}
                className='eink-bordered border-base-300/70 bg-base-100 h-36 animate-pulse rounded-lg border eink:animate-none'
              />
            ))}
          </div>
        ) : inquiries.length === 0 ? (
          <div className='eink-bordered border-base-300/70 bg-base-100 rounded-lg border px-6 py-10 text-center'>
            <p className='text-sm font-medium'>暂无探究命题</p>
            <p className='text-base-content/65 mt-1 text-xs'>
              点击右上角「新建命题」预设研究焦点，或在「漫谈」满 5 轮后由 AI 自动归入
            </p>
          </div>
        ) : (
          <div className='space-y-4'>
            {inquiries.map((inquiry) => {
              const activeInsights = inquiry.insights.filter((i) => i.status === 'active');
              const supersededInsights = inquiry.insights.filter((i) => i.status === 'superseded');
              const historyOpen = Boolean(expandedHistoryIds[inquiry.id]);

              return (
                <article
                  key={inquiry.id}
                  className='eink-bordered border-base-300/70 bg-base-100 overflow-hidden rounded-lg border'
                >
                  {/* Inquiry header */}
                  <div className='border-base-200 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3'>
                    <h3 className='text-sm font-semibold tracking-tight'>{inquiry.title}</h3>
                    <div className='flex items-center gap-1.5'>
                      <button
                        type='button'
                        onClick={() => startEditInquiry(inquiry)}
                        className='btn btn-ghost btn-xs eink-bordered rounded-md text-xs'
                      >
                        编辑底色
                      </button>
                      <button
                        type='button'
                        onClick={() => onStartDialogueForInquiry(subject, inquiry)}
                        className='btn btn-xs btn-contrast rounded-md text-xs'
                      >
                        围绕此命题漫谈
                      </button>
                    </div>
                  </div>

                  {/* Cognitive context definition list or editor */}
                  <div className='px-4 py-3.5'>
                    {editingInquiryId === inquiry.id ? (
                      <div className='space-y-2.5 text-xs'>
                        <div>
                          <label className='text-base-content/70 mb-1 block font-medium'>
                            作者论点底色
                          </label>
                          <textarea
                            rows={2}
                            value={editAuthorThesis}
                            onChange={(e) => setEditAuthorThesis(e.target.value)}
                            className='textarea textarea-sm eink-bordered border-base-300 bg-base-100 w-full rounded-md'
                          />
                        </div>
                        <div>
                          <label className='text-base-content/70 mb-1 block font-medium'>
                            读者核心立场
                          </label>
                          <textarea
                            rows={2}
                            value={editReaderStance}
                            onChange={(e) => setEditReaderStance(e.target.value)}
                            className='textarea textarea-sm eink-bordered border-base-300 bg-base-100 w-full rounded-md'
                          />
                        </div>
                        <div>
                          <label className='text-base-content/70 mb-1 block font-medium'>
                            待解困惑（每行一条）
                          </label>
                          <textarea
                            rows={2}
                            value={editOpenQuestions}
                            onChange={(e) => setEditOpenQuestions(e.target.value)}
                            className='textarea textarea-sm eink-bordered border-base-300 bg-base-100 w-full rounded-md'
                          />
                        </div>
                        <div className='flex justify-end gap-2 pt-1'>
                          <button
                            type='button'
                            onClick={() => setEditingInquiryId(null)}
                            className='btn btn-ghost btn-xs eink-bordered rounded-md'
                          >
                            取消
                          </button>
                          <button
                            type='button'
                            onClick={() => void handleSaveInquiry(inquiry.id)}
                            className='btn btn-xs btn-contrast rounded-md'
                          >
                            保存
                          </button>
                        </div>
                      </div>
                    ) : (
                      <dl className='grid gap-x-6 gap-y-2.5 text-xs sm:grid-cols-2'>
                        <div>
                          <dt className='text-base-content/55 font-medium'>作者论点底色</dt>
                          <dd className='text-base-content/90 mt-0.5 leading-relaxed'>
                            {inquiry.authorThesis || '尚未记录'}
                          </dd>
                        </div>
                        <div>
                          <dt className='text-base-content/55 font-medium'>读者核心立场</dt>
                          <dd className='text-base-content/90 mt-0.5 leading-relaxed'>
                            {inquiry.readerStance || '尚未形成明确立场'}
                          </dd>
                        </div>
                        {inquiry.openQuestions.length > 0 && (
                          <div className='sm:col-span-2'>
                            <dt className='text-base-content/55 font-medium'>待解困惑</dt>
                            <dd className='mt-1'>
                              <ul className='text-base-content/90 list-disc space-y-0.5 ps-4 leading-relaxed'>
                                {inquiry.openQuestions.map((q) => (
                                  <li key={q}>{q}</li>
                                ))}
                              </ul>
                            </dd>
                          </div>
                        )}
                      </dl>
                    )}
                  </div>

                  {/* Thinking Rings (Active vs Collapsible Superseded History) */}
                  <div className='border-base-200 bg-base-200/35 border-t px-4 py-3.5'>
                    <div className='mb-2 flex items-center justify-between'>
                      <span className='text-base-content/75 text-xs font-semibold'>思维年轮</span>
                      <span className='text-base-content/55 text-[11px] tabular-nums'>
                        当前有效 {activeInsights.length}/10
                      </span>
                    </div>

                    {activeInsights.length === 0 ? (
                      <p className='text-base-content/55 text-xs'>
                        完成对谈并结算后，这里会沉淀你的核心见解；超过 10 条时每日凌晨 3
                        点自动精炼合并
                      </p>
                    ) : (
                      <ul className='space-y-1.5 text-xs leading-relaxed'>
                        {activeInsights.map((insight) => (
                          <li key={insight.id} className='flex items-start gap-2'>
                            <span
                              aria-hidden='true'
                              className='bg-base-content/70 mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full'
                            />
                            <span className='text-base-content/95'>{insight.content}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {supersededInsights.length > 0 && (
                      <div className='border-base-300/60 mt-3 border-t pt-2.5'>
                        <button
                          type='button'
                          onClick={() =>
                            setExpandedHistoryIds((prev) => ({
                              ...prev,
                              [inquiry.id]: !prev[inquiry.id],
                            }))
                          }
                          className='text-base-content/65 hover:text-base-content flex items-center gap-1 text-xs transition-colors duration-150'
                        >
                          {historyOpen ? (
                            <MdExpandLess className='h-4 w-4' aria-hidden='true' />
                          ) : (
                            <MdExpandMore className='h-4 w-4' aria-hidden='true' />
                          )}
                          <span>
                            {historyOpen
                              ? '收起演进历史'
                              : `查看思维演进历史 (${supersededInsights.length})`}
                          </span>
                        </button>

                        <div className='apple-accordion' data-open={historyOpen}>
                          <div>
                            <ul className='mt-2 space-y-2 ps-1 text-xs'>
                              {supersededInsights.map((insight) => (
                                <li
                                  key={insight.id}
                                  className='border-base-300 border-s ps-3 text-base-content/65'
                                >
                                  <p className='line-through'>{insight.content}</p>
                                  {insight.supersededReason && (
                                    <p className='text-base-content/80 mt-0.5 text-[11px]'>
                                      转折契机：{insight.supersededReason}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Root subjects list (Adwaita boxed-list)
  return (
    <div key='subjects-root' className='thought-push-back mx-auto w-full max-w-3xl space-y-5 pb-6'>
      <div className='flex flex-wrap items-end justify-between gap-3'>
        <div>
          <h2 className='text-lg font-semibold tracking-tight'>书目与年轮</h2>
          <p className='text-base-content/70 mt-0.5 text-sm leading-relaxed'>
            独立沉淀的书目与跨书思考主题，记录每个命题的立场与认知演进轨迹
          </p>
        </div>
        <div className='flex items-center gap-2'>
          {subjects.some((s) => s.type === 'theme') && (
            <button
              type='button'
              disabled={analyzingEvolution}
              onClick={() => void handleAnalyzeEvolution()}
              className='btn btn-ghost btn-sm eink-bordered gap-1 rounded-lg text-xs'
            >
              <MdAutoFixHigh className='h-4 w-4' aria-hidden='true' />
              {analyzingEvolution ? '检测中...' : '检测主题演进'}
            </button>
          )}
          <button
            type='button'
            onClick={() => setShowNewSubjectForm((v) => !v)}
            className='btn btn-sm btn-contrast gap-1 rounded-lg text-xs'
          >
            <MdAdd className='h-4 w-4' aria-hidden='true' />
            新建书目 / 主题
          </button>
        </div>
      </div>

      {evolutionHint && <p className='text-base-content/65 text-xs'>{evolutionHint}</p>}

      {/* Pending evolution proposals (one-click confirm or dismiss) */}
      {evolutionProposals.length > 0 && (
        <section
          aria-label='主题演进建议'
          className='eink-bordered border-base-300/80 bg-base-100 overflow-hidden rounded-lg border'
        >
          <div className='border-base-200 flex items-center justify-between border-b px-4 py-2.5'>
            <h3 className='text-xs font-semibold'>主题演进建议 ({evolutionProposals.length})</h3>
            <span className='text-base-content/55 text-[11px]'>确认后才会修改主题结构</span>
          </div>
          <div className='divide-base-200 divide-y'>
            {evolutionProposals.map((proposal) => {
              const busy = processingProposalId === proposal.id;
              return (
                <div key={proposal.id} className='space-y-2 px-4 py-3 text-xs'>
                  <div className='flex flex-wrap items-start justify-between gap-2'>
                    <div className='min-w-0 space-y-1'>
                      <div className='flex flex-wrap items-center gap-2'>
                        <span className='eink-bordered bg-base-200 rounded-full px-2 py-0.5 text-[11px] font-medium'>
                          {EVOLUTION_LABELS[proposal.type]}
                        </span>
                        {proposal.type === 'MERGE' && (
                          <span className='font-semibold'>
                            「{proposal.sourceSubjectTitle}」 → 并入 「
                            {proposal.proposedTitle || proposal.targetSubjectTitle}」
                          </span>
                        )}
                        {proposal.type === 'UPGRADE_TITLE' && (
                          <span className='font-semibold'>
                            「{proposal.sourceSubjectTitle}」 → 升格为 「{proposal.proposedTitle}」
                          </span>
                        )}
                        {proposal.type === 'SPLIT' && (
                          <span className='font-semibold'>
                            拆分 「{proposal.sourceSubjectTitle}」 为{' '}
                            {proposal.splitClusters.map((c) => `「${c.title}」`).join(' / ')}
                          </span>
                        )}
                      </div>
                      <p className='text-base-content/70 leading-relaxed'>{proposal.reason}</p>
                      {proposal.type === 'SPLIT' && proposal.splitClusters.length > 0 && (
                        <ul className='text-base-content/65 space-y-0.5 ps-3 text-[11px]'>
                          {proposal.splitClusters.map((cluster) => (
                            <li key={cluster.title}>
                              · {cluster.title}：{cluster.inquiryTitles.join('、')}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className='flex shrink-0 items-center gap-1.5'>
                      <button
                        type='button'
                        disabled={busy}
                        onClick={() => void handleDismissProposal(proposal.id)}
                        className='btn btn-ghost btn-xs eink-bordered rounded-md text-xs'
                      >
                        忽略
                      </button>
                      <button
                        type='button'
                        disabled={busy}
                        onClick={() => void handleAcceptProposal(proposal.id)}
                        className='btn btn-xs btn-contrast rounded-md text-xs'
                      >
                        {busy ? '处理中...' : '一键确认'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Filter pills */}
      {subjects.length > 0 && (
        <div className='flex items-center gap-1.5 overflow-x-auto pb-0.5'>
          {(
            [
              ['all', `全部 (${subjects.length})`],
              ['book', `书目 (${subjects.filter((s) => s.type === 'book').length})`],
              ['theme', `主题 (${subjects.filter((s) => s.type === 'theme').length})`],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type='button'
              onClick={() => setFilter(value)}
              className={`eink-bordered shrink-0 rounded-full px-3 py-1 text-xs whitespace-nowrap transition-colors duration-150 ${
                filter === value
                  ? 'bg-base-content text-base-100 font-medium'
                  : 'bg-base-100 hover:bg-base-300/60 text-base-content/75'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Inline create subject form */}
      {showNewSubjectForm && (
        <div className='eink-bordered border-base-300/70 bg-base-100 space-y-3 rounded-lg border p-4'>
          <div className='flex items-center gap-2 text-xs'>
            <button
              type='button'
              onClick={() => setNewSubjectType('book')}
              className={`eink-bordered rounded-full px-3 py-1 transition-colors duration-150 ${
                newSubjectType === 'book'
                  ? 'bg-base-content text-base-100 font-medium'
                  : 'bg-base-200/70 text-base-content/75'
              }`}
            >
              书籍
            </button>
            <button
              type='button'
              onClick={() => setNewSubjectType('theme')}
              className={`eink-bordered rounded-full px-3 py-1 transition-colors duration-150 ${
                newSubjectType === 'theme'
                  ? 'bg-base-content text-base-100 font-medium'
                  : 'bg-base-200/70 text-base-content/75'
              }`}
            >
              跨书主题
            </button>
          </div>
          <input
            type='text'
            value={newSubjectTitle}
            onChange={(e) => setNewSubjectTitle(e.target.value)}
            placeholder={
              newSubjectType === 'book'
                ? '书名（如：置身事内）'
                : '思考主题（如：自由意志与道德审判）'
            }
            className='input input-sm eink-bordered border-base-300 bg-base-100 w-full rounded-md'
          />
          {newSubjectType === 'book' && (
            <input
              type='text'
              value={newSubjectAuthor}
              onChange={(e) => setNewSubjectAuthor(e.target.value)}
              placeholder='作者（选填）'
              className='input input-sm eink-bordered border-base-300 bg-base-100 w-full rounded-md'
            />
          )}
          <input
            type='text'
            value={newSubjectTags}
            onChange={(e) => setNewSubjectTags(e.target.value)}
            placeholder='关键词标签，用逗号分隔（选填）'
            className='input input-sm eink-bordered border-base-300 bg-base-100 w-full rounded-md'
          />
          <div className='flex justify-end gap-2'>
            <button
              type='button'
              onClick={() => setShowNewSubjectForm(false)}
              className='btn btn-ghost btn-sm eink-bordered rounded-lg text-xs'
            >
              取消
            </button>
            <button
              type='button'
              disabled={!newSubjectTitle.trim()}
              onClick={() => void handleCreateSubject()}
              className='btn btn-sm btn-contrast rounded-lg text-xs'
            >
              保存
            </button>
          </div>
        </div>
      )}

      {/* Boxed list of subjects */}
      {filteredSubjects.length === 0 ? (
        <div className='eink-bordered border-base-300/70 bg-base-100 rounded-lg border px-6 py-12 text-center'>
          <p className='text-sm font-medium'>暂无思辨书目或主题</p>
          <p className='text-base-content/65 mt-1 text-xs'>
            可以直接在「漫谈」里自由聊满 5 轮由 AI 自动归纳生成，或点击右上角手动新建
          </p>
        </div>
      ) : (
        <div className='eink-bordered border-base-300/70 bg-base-100 divide-base-200 divide-y overflow-hidden rounded-lg border'>
          {filteredSubjects.map((subj) => (
            <button
              key={subj.id}
              type='button'
              onClick={() => void openSubjectDetail(subj.id)}
              className='hover:bg-base-200/60 flex w-full items-center justify-between gap-4 px-4 py-3.5 text-start transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-base-content/15'
            >
              <div className='flex min-w-0 items-start gap-3'>
                <span className='bg-base-200 text-base-content/75 mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg'>
                  {subj.type === 'book' ? (
                    <MdMenuBook className='h-4 w-4' aria-hidden='true' />
                  ) : (
                    <MdLightbulbOutline className='h-4 w-4' aria-hidden='true' />
                  )}
                </span>
                <div className='min-w-0'>
                  <div className='flex flex-wrap items-baseline gap-2'>
                    <span className='text-sm font-semibold'>
                      {subj.type === 'book' ? `《${subj.title}》` : subj.title}
                    </span>
                    {subj.author && (
                      <span className='text-base-content/60 text-xs'>{subj.author}</span>
                    )}
                  </div>
                  {subj.summary && (
                    <p className='text-base-content/65 mt-1 line-clamp-1 text-xs'>{subj.summary}</p>
                  )}
                  {subj.tags.length > 0 && (
                    <p className='text-base-content/55 mt-0.5 truncate text-xs'>
                      {subj.tags.map((t) => `#${t}`).join('  ')}
                    </p>
                  )}
                  <p className='text-base-content/55 mt-1 text-[11px] tabular-nums sm:hidden'>
                    {subj.inquiryCount} 命题 · {subj.activeInsightCount} 见解 · {subj.sessionCount}{' '}
                    对谈
                  </p>
                </div>
              </div>

              <div className='flex shrink-0 items-center gap-2 sm:gap-3'>
                <span className='text-base-content/60 hidden text-xs tabular-nums sm:inline'>
                  {subj.inquiryCount} 命题 · {subj.activeInsightCount} 见解 · {subj.sessionCount}{' '}
                  对谈
                </span>
                <MdChevronRight className='text-base-content/45 h-5 w-5' aria-hidden='true' />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
