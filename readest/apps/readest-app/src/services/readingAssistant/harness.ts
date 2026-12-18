import { fetchWithReadingAssistantAuth, ReadingAssistantError } from './client';

export type HarnessSubjectType = 'book' | 'theme';
export type HarnessSubjectStatus = 'reading' | 'finished' | 'archived';
export type HarnessSessionStatus = 'active' | 'settling' | 'closed';
export type HarnessBindingStatus = 'pending' | 'bound' | 'chitchat';

export interface HarnessCognitiveSnapshot {
  subjectLabel: string;
  inquiryTitle: string;
  authorThesis: string;
  readerStance: string;
  openQuestions: string[];
  turningPoint: string;
}

export interface HarnessSubjectSummary {
  id: number;
  type: HarnessSubjectType;
  title: string;
  author: string | null;
  tags: string[];
  summary: string;
  status: HarnessSubjectStatus;
  inquiryCount: number;
  activeInsightCount: number;
  sessionCount: number;
  updatedAt: string;
}

export interface HarnessInsightItem {
  id: number;
  inquiryId: number;
  sourceSessionId: number | null;
  content: string;
  status: 'active' | 'superseded';
  supersededBy: number | null;
  supersededReason: string | null;
  createdAt: string;
}

export interface HarnessInquiryDetail {
  id: number;
  subjectId: number;
  title: string;
  authorThesis: string;
  readerStance: string;
  openQuestions: string[];
  insights: HarnessInsightItem[];
  updatedAt: string;
}

export interface HarnessSupersededNote {
  oldConcept: string;
  reason: string;
}

export interface HarnessDigestCard {
  updatedReaderStance: string;
  newInsights: string[];
  supersededInsights: HarnessSupersededNote[];
  newOpenQuestions: string[];
  digestCardMarkdown: string;
  settledAt: string;
}

export interface HarnessSessionSummary {
  id: number;
  subjectId: number | null;
  subjectTitle: string;
  inquiryId: number | null;
  inquiryTitle: string | null;
  status: HarnessSessionStatus;
  bindingStatus: HarnessBindingStatus;
  userTurnCount: number;
  messageCount: number;
  lastMessageAt: string;
  digestCard: HarnessDigestCard | null;
}

export interface HarnessMessageItem {
  id: number;
  sessionId: number;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface HarnessSessionDetail {
  session: HarnessSessionSummary;
  subject: HarnessSubjectSummary | null;
  inquiry: HarnessInquiryDetail | null;
  cognitiveSnapshot: HarnessCognitiveSnapshot;
  messages: HarnessMessageItem[];
}

export interface HarnessSubjectDetail {
  subject: HarnessSubjectSummary;
  inquiries: HarnessInquiryDetail[];
  sessions: HarnessSessionSummary[];
}

export type HarnessEvolutionType = 'MERGE' | 'SPLIT' | 'UPGRADE_TITLE';

export interface HarnessSplitClusterPreview {
  title: string;
  tags: string[];
  inquiryIds: number[];
  inquiryTitles: string[];
}

export interface HarnessEvolutionProposal {
  id: number;
  type: HarnessEvolutionType;
  status: 'pending' | 'accepted' | 'dismissed';
  sourceSubjectId: number;
  sourceSubjectTitle: string;
  targetSubjectId: number | null;
  targetSubjectTitle: string | null;
  proposedTitle: string | null;
  splitClusters: HarnessSplitClusterPreview[];
  reason: string;
  createdAt: string;
}

export interface HarnessOverview {
  subjects: HarnessSubjectSummary[];
  activeSessions: HarnessSessionSummary[];
  recentDigests: HarnessSessionSummary[];
  casualHistory: HarnessSessionSummary[];
  evolutionProposals: HarnessEvolutionProposal[];
}

export interface HarnessChatResponse {
  session: HarnessSessionSummary;
  subject: HarnessSubjectSummary | null;
  inquiry: HarnessInquiryDetail | null;
  cognitiveSnapshot: HarnessCognitiveSnapshot;
  userMessage: HarnessMessageItem;
  assistantMessage: HarnessMessageItem;
  routedReason: string;
}

export interface HarnessSettlementResponse {
  session: HarnessSessionSummary;
  inquiry: HarnessInquiryDetail | null;
  digestCard: HarnessDigestCard | null;
}

interface Envelope<T> {
  code: number;
  message: string;
  data: T;
}

const requestJson = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const response = await fetchWithReadingAssistantAuth(path, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  let payload: Envelope<T>;
  try {
    payload = (await response.json()) as Envelope<T>;
  } catch {
    throw new ReadingAssistantError('服务返回格式无效', response.status);
  }
  if (!response.ok || payload.code !== 0) {
    throw new ReadingAssistantError(payload.message || '请求失败', response.status);
  }
  return payload.data;
};

export const getHarnessOverview = (): Promise<HarnessOverview> =>
  requestJson<HarnessOverview>('/api/client/harness/overview');

export const createHarnessSubject = (input: {
  type: HarnessSubjectType;
  title: string;
  author?: string;
  tags?: string[];
  summary?: string;
  status?: HarnessSubjectStatus;
}): Promise<HarnessSubjectSummary> =>
  requestJson<HarnessSubjectSummary>('/api/client/harness/subjects', {
    method: 'POST',
    body: JSON.stringify(input),
  });

export const updateHarnessSubject = (
  subjectId: number,
  input: {
    type?: HarnessSubjectType;
    title?: string;
    author?: string;
    tags?: string[];
    summary?: string;
    status?: HarnessSubjectStatus;
  },
): Promise<HarnessSubjectSummary> =>
  requestJson<HarnessSubjectSummary>(`/api/client/harness/subjects/${subjectId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });

export const deleteHarnessSubject = (subjectId: number): Promise<void> =>
  requestJson<null>(`/api/client/harness/subjects/${subjectId}`, {
    method: 'DELETE',
  }).then(() => undefined);

export const getHarnessSubjectDetail = (subjectId: number): Promise<HarnessSubjectDetail> =>
  requestJson<HarnessSubjectDetail>(`/api/client/harness/subjects/${subjectId}`);

export const createHarnessInquiry = (
  subjectId: number,
  input: {
    title: string;
    authorThesis?: string;
    readerStance?: string;
    openQuestions?: string[];
  },
): Promise<HarnessInquiryDetail> =>
  requestJson<HarnessInquiryDetail>(`/api/client/harness/subjects/${subjectId}/inquiries`, {
    method: 'POST',
    body: JSON.stringify(input),
  });

export const updateHarnessInquiry = (
  inquiryId: number,
  input: {
    title?: string;
    authorThesis?: string;
    readerStance?: string;
    openQuestions?: string[];
  },
): Promise<HarnessInquiryDetail> =>
  requestJson<HarnessInquiryDetail>(`/api/client/harness/inquiries/${inquiryId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });

export const getHarnessSessionDetail = (sessionId: number): Promise<HarnessSessionDetail> =>
  requestJson<HarnessSessionDetail>(`/api/client/harness/sessions/${sessionId}`);

export const sendHarnessChat = (input: {
  message: string;
  sessionId?: number | null;
  subjectId?: number | null;
  inquiryId?: number | null;
}): Promise<HarnessChatResponse> =>
  requestJson<HarnessChatResponse>('/api/client/harness/chat', {
    method: 'POST',
    body: JSON.stringify({
      message: input.message,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(input.subjectId ? { subjectId: input.subjectId } : {}),
      ...(input.inquiryId ? { inquiryId: input.inquiryId } : {}),
    }),
  });

interface HarnessStreamEvent {
  type: 'meta' | 'delta' | 'done' | 'error';
  delta?: string | null;
  error?: string | null;
  payload?: HarnessChatResponse | null;
}

const parseSseBlock = (block: string): HarnessStreamEvent | null => {
  const data = block
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /, ''))
    .join('\n');
  if (!data) return null;
  return JSON.parse(data) as HarnessStreamEvent;
};

export const streamHarnessChat = async (
  input: {
    message: string;
    sessionId?: number | null;
    subjectId?: number | null;
    inquiryId?: number | null;
  },
  callbacks: {
    onMeta?: (meta: HarnessChatResponse) => void;
    onDelta?: (delta: string) => void;
    signal?: AbortSignal;
  } = {},
): Promise<HarnessChatResponse> => {
  const response = await fetchWithReadingAssistantAuth('/api/client/harness/chat/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({
      message: input.message,
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      ...(input.subjectId ? { subjectId: input.subjectId } : {}),
      ...(input.inquiryId ? { inquiryId: input.inquiryId } : {}),
    }),
    signal: callbacks.signal,
  });

  if (
    !response.ok ||
    !response.body ||
    !response.headers.get('content-type')?.startsWith('text/event-stream')
  ) {
    await response.body?.cancel().catch(() => {});
    throw new ReadingAssistantError('流式对谈连接失败', response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) {
        throw new ReadingAssistantError('对谈连接意外中断');
      }
      pending += decoder.decode(chunk.value, { stream: true });
      while (true) {
        const boundary = /\r?\n\r?\n/.exec(pending);
        if (!boundary) break;
        const event = parseSseBlock(pending.slice(0, boundary.index));
        pending = pending.slice(boundary.index + boundary[0].length);
        if (!event) continue;
        if (event.type === 'meta' && event.payload) {
          callbacks.onMeta?.(event.payload);
        } else if (event.type === 'delta' && typeof event.delta === 'string') {
          callbacks.onDelta?.(event.delta);
        } else if (event.type === 'error') {
          throw new ReadingAssistantError(event.error || '模型回复失败');
        } else if (event.type === 'done' && event.payload) {
          return event.payload;
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
};

export const settleHarnessSession = (sessionId: number): Promise<HarnessSettlementResponse> =>
  requestJson<HarnessSettlementResponse>(`/api/client/harness/sessions/${sessionId}/settle`, {
    method: 'POST',
  });

export const analyzeHarnessEvolution = (): Promise<HarnessEvolutionProposal[]> =>
  requestJson<HarnessEvolutionProposal[]>('/api/client/harness/evolution/analyze', {
    method: 'POST',
  });

export const acceptHarnessEvolutionProposal = (proposalId: number): Promise<void> =>
  requestJson<null>(`/api/client/harness/evolution/proposals/${proposalId}/accept`, {
    method: 'POST',
  }).then(() => undefined);

export const dismissHarnessEvolutionProposal = (proposalId: number): Promise<void> =>
  requestJson<null>(`/api/client/harness/evolution/proposals/${proposalId}/dismiss`, {
    method: 'POST',
  }).then(() => undefined);
