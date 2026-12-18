import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ThoughtHarnessView from '@/app/library/components/ThoughtHarnessView';
import * as harnessApi from '@/services/readingAssistant/harness';

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ appService: { isAndroidApp: false } }),
}));

vi.mock('@/store/deviceStore', () => ({
  useDeviceControlStore: () => ({
    acquireBackKeyInterception: vi.fn(),
    releaseBackKeyInterception: vi.fn(),
  }),
}));

vi.mock('@/services/readingAssistant/harness', () => ({
  getHarnessOverview: vi.fn(),
  streamHarnessChat: vi.fn(),
  settleHarnessSession: vi.fn(),
  getHarnessSubjectDetail: vi.fn(),
  getHarnessSessionDetail: vi.fn(),
  createHarnessSubject: vi.fn(),
  deleteHarnessSubject: vi.fn(),
  createHarnessInquiry: vi.fn(),
  updateHarnessInquiry: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.scrollIntoView = vi.fn();
  vi.mocked(harnessApi.getHarnessOverview).mockResolvedValue({
    subjects: [
      {
        id: 1,
        type: 'book',
        title: '置身事内',
        author: '兰小欢',
        tags: ['地方债'],
        summary: '',
        status: 'reading',
        inquiryCount: 1,
        activeInsightCount: 1,
        sessionCount: 1,
        updatedAt: '2026-12-17T12:00:00',
      },
    ],
    activeSessions: [],
    recentDigests: [],
    casualHistory: [],
    evolutionProposals: [],
  });
});

afterEach(() => {
  cleanup();
});

it('immediately renders optimistic user bubble, streams assistant deltas, and settles digest card', async () => {
  const finalResponse = {
    session: {
      id: 10,
      subjectId: 1,
      subjectTitle: '置身事内',
      inquiryId: 2,
      inquiryTitle: '土地财政与激励',
      status: 'active' as const,
      bindingStatus: 'bound' as const,
      userTurnCount: 5,
      messageCount: 10,
      lastMessageAt: '2026-12-17T12:01:00',
      digestCard: null,
    },
    subject: {
      id: 1,
      type: 'book' as const,
      title: '置身事内',
      author: '兰小欢',
      tags: ['地方债'],
      summary: '',
      status: 'reading' as const,
      inquiryCount: 1,
      activeInsightCount: 0,
      sessionCount: 1,
      updatedAt: '2026-12-17T12:01:00',
    },
    inquiry: {
      id: 2,
      subjectId: 1,
      title: '土地财政与激励',
      authorThesis: '土地融资撬动基建',
      readerStance: '担忧债务风险',
      openQuestions: ['软预算约束如何打破？'],
      insights: [],
      updatedAt: '2026-12-17T12:01:00',
    },
    cognitiveSnapshot: {
      subjectLabel: '《置身事内》（作者：兰小欢）',
      inquiryTitle: '土地财政与激励',
      authorThesis: '土地融资撬动基建',
      readerStance: '担忧债务风险',
      openQuestions: ['软预算约束如何打破？'],
      turningPoint: '暂无认知转折记录',
    },
    userMessage: {
      id: 101,
      sessionId: 10,
      role: 'user' as const,
      content: '招商引资难道不是腐败温床吗？',
      createdAt: '2026-12-17T12:01:00',
    },
    assistantMessage: {
      id: 102,
      sessionId: 10,
      role: 'assistant' as const,
      content: '换个角度看，地方官员的考核激励起到了什么作用？',
      createdAt: '2026-12-17T12:01:01',
    },
    routedReason: '语义匹配：书名/主题「置身事内」',
  };

  let resolveStream!: (value: typeof finalResponse) => void;
  vi.mocked(harnessApi.streamHarnessChat).mockImplementation((_input, callbacks) => {
    callbacks?.onMeta?.(finalResponse);
    callbacks?.onDelta?.('换个角度看，');
    return new Promise((resolve) => {
      resolveStream = resolve;
    });
  });

  vi.mocked(harnessApi.settleHarnessSession).mockResolvedValue({
    session: {
      id: 10,
      subjectId: 1,
      subjectTitle: '置身事内',
      inquiryId: 2,
      inquiryTitle: '土地财政与激励',
      status: 'closed',
      bindingStatus: 'bound',
      userTurnCount: 5,
      messageCount: 10,
      lastMessageAt: '2026-12-17T12:02:00',
      digestCard: {
        updatedReaderStance: '从制度激励理解地方招商',
        newInsights: ['财政分权决定投资冲动'],
        supersededInsights: [],
        newOpenQuestions: ['债务风险如何出清？'],
        digestCardMarkdown: '### 思想札记\n- 核心洞见：制度约束优先于道德归因',
        settledAt: '2026-12-17T12:02:00',
      },
    },
    inquiry: null,
    digestCard: {
      updatedReaderStance: '从制度激励理解地方招商',
      newInsights: ['财政分权决定投资冲动'],
      supersededInsights: [],
      newOpenQuestions: ['债务风险如何出清？'],
      digestCardMarkdown: '### 思想札记\n- 核心洞见：制度约束优先于道德归因',
      settledAt: '2026-12-17T12:02:00',
    },
  });

  render(<ThoughtHarnessView />);

  const input = await screen.findByPlaceholderText(/写下你的读书感想/);
  fireEvent.change(input, { target: { value: '招商引资难道不是腐败温床吗？' } });
  fireEvent.click(screen.getByRole('button', { name: '发送思辨消息' }));

  // Optimistic user bubble and streamed delta appear immediately before stream finishes
  expect(screen.getByText('招商引资难道不是腐败温床吗？')).toBeTruthy();
  await waitFor(() => {
    expect(screen.getByText('换个角度看，')).toBeTruthy();
  });

  resolveStream(finalResponse);

  await waitFor(() => {
    expect(screen.getByText('换个角度看，地方官员的考核激励起到了什么作用？')).toBeTruthy();
  });
  expect(screen.getAllByText('语义匹配：书名/主题「置身事内」').length).toBeGreaterThan(0);

  fireEvent.click(screen.getByRole('button', { name: '立即结算札记' }));

  await waitFor(() => {
    expect(screen.getByText('已沉淀 · 思想札记卡片')).toBeTruthy();
  });
  expect(harnessApi.settleHarnessSession).toHaveBeenCalledWith(10);
});
