import {
  fetchWithReadingAssistantAuth,
  getReadingAssistantSession,
  ReadingAssistantError,
} from './client';

export interface PersonalShelfFolder {
  id: number;
  name: string;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface PersonalShelfItem {
  id: number;
  itemKey: string;
  bookId: number | null;
  sourceHash: string | null;
  cloudDrivePath: string | null;
  title: string;
  author: string | null;
  format: 'epub' | 'pdf';
  folderId: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface PersonalShelfSnapshot {
  folders: PersonalShelfFolder[];
  items: PersonalShelfItem[];
}

export interface AddCloudBookToPersonalShelfInput {
  bookId?: number | null;
  sourceHash?: string | null;
  cloudDrivePath?: string | null;
  title?: string | null;
  author?: string | null;
  format?: 'epub' | 'pdf' | string | null;
  folderId?: number | null;
}

interface CommonApiResponse<T> {
  code?: number;
  message?: string;
  data?: T;
}

const requestPersonalShelf = async <T>(
  path: string,
  options: {
    method: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: object;
    signal?: AbortSignal;
  },
): Promise<T> => {
  const response = await fetchWithReadingAssistantAuth(path, {
    method: options.method,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  let payload: CommonApiResponse<T> | null = null;
  try {
    payload = (await response.json()) as CommonApiResponse<T>;
  } catch {
    payload = null;
  }
  if (!response.ok || (payload?.code !== undefined && payload.code !== 0 && payload.code !== 200)) {
    throw new ReadingAssistantError(
      payload?.message || '个人书架请求失败，请稍后重试',
      response.status,
    );
  }
  return payload?.data as T;
};

export const hasPersonalShelfSyncSession = (): boolean => Boolean(getReadingAssistantSession());

export const fetchPersonalShelf = async (
  signal?: AbortSignal,
): Promise<PersonalShelfSnapshot> => {
  const data = await requestPersonalShelf<Partial<PersonalShelfSnapshot>>(
    '/api/client/personal-shelf',
    { method: 'GET', signal },
  );
  return {
    folders: Array.isArray(data?.folders) ? data.folders : [],
    items: Array.isArray(data?.items) ? data.items : [],
  };
};

export const createPersonalShelfFolder = async (name: string): Promise<PersonalShelfFolder> => {
  return requestPersonalShelf<PersonalShelfFolder>('/api/client/personal-shelf/folders', {
    method: 'POST',
    body: { name },
  });
};

export const renamePersonalShelfFolder = async (
  folderId: number,
  name: string,
): Promise<PersonalShelfFolder> => {
  return requestPersonalShelf<PersonalShelfFolder>(
    `/api/client/personal-shelf/folders/${folderId}`,
    {
      method: 'PUT',
      body: { name },
    },
  );
};

export const deletePersonalShelfFolder = async (folderId: number): Promise<void> => {
  await requestPersonalShelf<null>(`/api/client/personal-shelf/folders/${folderId}`, {
    method: 'DELETE',
  });
};

export const addCloudBookToPersonalShelf = async (
  input: AddCloudBookToPersonalShelfInput,
): Promise<PersonalShelfItem> => {
  return requestPersonalShelf<PersonalShelfItem>('/api/client/personal-shelf/items', {
    method: 'POST',
    body: {
      bookId: input.bookId ?? null,
      sourceHash: input.sourceHash ?? null,
      cloudDrivePath: input.cloudDrivePath ?? null,
      title: input.title ?? null,
      author: input.author ?? null,
      format: input.format ?? 'epub',
      folderId: input.folderId ?? null,
    },
  });
};

export const movePersonalShelfItem = async (
  itemId: number,
  folderId: number | null,
): Promise<PersonalShelfItem> => {
  return requestPersonalShelf<PersonalShelfItem>(
    `/api/client/personal-shelf/items/${itemId}/folder`,
    {
      method: 'PUT',
      body: { folderId },
    },
  );
};

export const removePersonalShelfItem = async (itemId: number): Promise<void> => {
  await requestPersonalShelf<null>(`/api/client/personal-shelf/items/${itemId}`, {
    method: 'DELETE',
  });
};
