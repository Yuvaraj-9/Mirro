import type {
  AiJobDetailResponse,
  AiJobEnqueueResponse,
  AuthResponse,
  Board,
  BoardComment,
  BoardMember,
  BoardRole,
  BoardVersion,
  JoinShareLinkResponse,
  NotificationListResponse,
  RestoreVersionResponse,
  ShareLink,
  ShareRole,
  User,
  Workspace,
} from '../types/api';

const RAW_API_URL = (import.meta.env.VITE_API_URL ?? '').trim();
// In production (Vercel), always use same-origin `/api/...` so requests route through vercel.json rewrites
// even if a stale VITE_API_URL is set. In local dev, default to http://localhost:8080.
const API_BASE_URL = import.meta.env.PROD
  ? ''
  : (RAW_API_URL || 'http://localhost:8080')
      .replace(/\/+$/, '')
      .replace(/\/api$/i, '');
export const TOKEN_STORAGE_KEY = 'mirro_jwt_token';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  const headers = new Headers(options.headers || {});

  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const errMessage =
      typeof data === 'object' && data !== null && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${response.status})`;
    throw new ApiError(errMessage, response.status);
  }

  return data as T;
}

export const api = {
  auth: {
    register(payload: { email: string; name: string; password: string }) {
      return request<AuthResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    login(payload: { email: string; password: string }) {
      return request<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    me() {
      return request<User>('/api/auth/me');
    },
  },

  workspaces: {
    list() {
      return request<Workspace[]>('/api/workspaces');
    },
    create(name: string) {
      return request<Workspace>('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
    },
    listBoards(workspaceId: string) {
      return request<Board[]>(`/api/workspaces/${workspaceId}/boards`);
    },
    createBoard(workspaceId: string, title: string) {
      return request<Board>(`/api/workspaces/${workspaceId}/boards`, {
        method: 'POST',
        body: JSON.stringify({ title }),
      });
    },
  },

  boards: {
    get(boardId: string) {
      return request<Board>(`/api/boards/${boardId}`);
    },
    updateTitle(boardId: string, title: string) {
      return request<Board>(`/api/boards/${boardId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      });
    },
    delete(boardId: string) {
      return request<{ status: string }>(`/api/boards/${boardId}`, {
        method: 'DELETE',
      });
    },
    listMembers(boardId: string) {
      return request<BoardMember[]>(`/api/boards/${boardId}/members`);
    },
    upsertMember(boardId: string, email: string, role: BoardRole) {
      return request<BoardMember>(`/api/boards/${boardId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email, role }),
      });
    },
    removeMember(boardId: string, userId: string) {
      return request<{ status: string }>(`/api/boards/${boardId}/members/${userId}`, {
        method: 'DELETE',
      });
    },
    createShareLink(boardId: string, role: ShareRole) {
      return request<ShareLink>(`/api/boards/${boardId}/share-links`, {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
    },
    listShareLinks(boardId: string) {
      return request<ShareLink[]>(`/api/boards/${boardId}/share-links`);
    },
    deactivateShareLink(boardId: string, linkId: string) {
      return request<{ status: string }>(`/api/boards/${boardId}/share-links/${linkId}`, {
        method: 'DELETE',
      });
    },
  },

  versions: {
    list(boardId: string) {
      return request<BoardVersion[]>(`/api/boards/${boardId}/versions`);
    },
    create(boardId: string, label?: string) {
      return request<BoardVersion>(`/api/boards/${boardId}/versions`, {
        method: 'POST',
        body: JSON.stringify({ label: label?.trim() || undefined }),
      });
    },
    restore(boardId: string, versionId: string) {
      return request<RestoreVersionResponse>(
        `/api/boards/${boardId}/versions/${versionId}/restore`,
        { method: 'POST' }
      );
    },
  },

  comments: {
    list(boardId: string, params?: { objectId?: string; includeResolved?: boolean }) {
      const search = new URLSearchParams();
      if (params?.objectId) search.set('objectId', params.objectId);
      if (params?.includeResolved !== undefined) {
        search.set('includeResolved', String(params.includeResolved));
      }
      const qs = search.toString();
      return request<BoardComment[]>(
        `/api/boards/${boardId}/comments${qs ? `?${qs}` : ''}`
      );
    },
    create(
      boardId: string,
      payload: {
        objectId?: string | null;
        parentId?: string | null;
        content: string;
        mentionedUserIds?: string[];
      }
    ) {
      return request<BoardComment>(`/api/boards/${boardId}/comments`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    setResolved(boardId: string, commentId: string, resolved: boolean) {
      return request<BoardComment>(
        `/api/boards/${boardId}/comments/${commentId}/resolve`,
        {
          method: 'PATCH',
          body: JSON.stringify({ resolved }),
        }
      );
    },
    delete(boardId: string, commentId: string) {
      return request<{ deleted: boolean; id: string }>(
        `/api/boards/${boardId}/comments/${commentId}`,
        { method: 'DELETE' }
      );
    },
  },

  notifications: {
    list() {
      return request<NotificationListResponse>('/api/notifications');
    },
    markRead(id: string) {
      return request<{ id: string; isRead: boolean }>(
        `/api/notifications/${id}/read`,
        { method: 'PATCH' }
      );
    },
    markAllRead() {
      return request<{ updated: number }>('/api/notifications/read-all', {
        method: 'POST',
      });
    },
  },

  ai: {
    cluster(boardId: string, selectedIds?: string[]) {
      return request<AiJobEnqueueResponse>(`/api/boards/${boardId}/ai/cluster`, {
        method: 'POST',
        body: JSON.stringify(
          selectedIds && selectedIds.length > 0 ? { selectedIds } : {}
        ),
      });
    },
    diagram(boardId: string, prompt: string) {
      return request<AiJobEnqueueResponse>(`/api/boards/${boardId}/ai/diagram`, {
        method: 'POST',
        body: JSON.stringify({ prompt }),
      });
    },
    summarize(boardId: string) {
      return request<AiJobEnqueueResponse>(
        `/api/boards/${boardId}/ai/summarize`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
    },
    critique(boardId: string) {
      return request<AiJobEnqueueResponse>(
        `/api/boards/${boardId}/ai/critique`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
    },
    getJob(boardId: string, jobId: string) {
      return request<AiJobDetailResponse>(
        `/api/boards/${boardId}/ai/jobs/${encodeURIComponent(jobId)}`
      );
    },
  },

  share: {
    join(token: string) {
      return request<JoinShareLinkResponse>(`/api/share/${encodeURIComponent(token)}/join`, {
        method: 'POST',
      });
    },
  },
};
