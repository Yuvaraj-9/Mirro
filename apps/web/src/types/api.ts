export type BoardRole = 'owner' | 'editor' | 'commenter' | 'viewer';
export type ShareRole = 'editor' | 'commenter' | 'viewer';

export type BoardObjectType =
  | 'sticky'
  | 'rect'
  | 'ellipse'
  | 'text'
  | 'connector'
  | 'frame';

export interface BoardObject {
  id: string;
  type: BoardObjectType;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  color: string;
  fromId: string | null;
  toId: string | null;
  points: number[] | null;
  parentId: string | null;
  zIndex: number;
  createdBy: string;
  updatedAt: number;
  [extraKey: string]: unknown;
}

export interface PresenceUserInfo {
  id: string;
  name: string;
  email?: string;
  color: string;
  role: BoardRole;
}

export interface OnlinePresenceUser extends PresenceUserInfo {
  clientId: number;
}

export interface RemotePresence {
  clientId: number;
  user: PresenceUserInfo;
  cursor: { x: number; y: number } | null;
  selectedIds: string[];
}

export interface User {
  id: string;
  email: string;
  name: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface Workspace {
  id: string;
  name: string;
  ownerId: string;
  myRole: BoardRole;
  createdAt: string;
}

export interface Board {
  id: string;
  workspaceId: string;
  title: string;
  myRole: BoardRole;
  createdAt: string;
  updatedAt: string;
}

export interface BoardMember {
  userId: string;
  email: string;
  name: string;
  role: BoardRole;
  addedAt: string;
}

export interface ShareLink {
  id: string;
  token: string;
  role: ShareRole;
  isActive: boolean;
  createdAt: string;
}

export interface JoinShareLinkResponse {
  boardId: string;
  role: BoardRole;
}

// --- Day 4: Version History, Comments, Notifications & Live Board Events ---
export interface BoardVersion {
  id: string;
  boardId: string;
  label: string;
  createdBy: string | null;
  createdByName: string;
  createdAt: string;
}

export interface RestoreVersionResponse {
  restored: boolean;
  versionId: string;
  label: string;
}

export interface BoardComment {
  id: string;
  boardId: string;
  objectId: string | null;
  parentId: string | null;
  authorId: string;
  authorName: string;
  authorEmail: string;
  content: string;
  resolved: boolean;
  createdAt: string;
  mentionedUserIds?: string[];
}

export interface AppNotification {
  id: string;
  boardId: string;
  boardTitle: string;
  commentId: string | null;
  objectId: string | null;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationListResponse {
  notifications: AppNotification[];
  unreadCount: number;
}

// --- Day 5/6: Async AI Facilitator Types ---
export type AiAction = 'cluster' | 'diagram' | 'summarize' | 'critique';

export type AiJobStatus =
  | 'queued'
  | 'analyzing'
  | 'generating'
  | 'applying'
  | 'completed'
  | 'failed';

export interface CanvasBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AiSummaryActionItem {
  task: string;
  owner?: string;
  priority: 'High' | 'Medium' | 'Low';
}

export interface AiBoardSummary {
  title: string;
  overview: string;
  keyThemes: string[];
  decisions: string[];
  actionItems: AiSummaryActionItem[];
}

export interface AiJobEnqueueResponse {
  jobId: string;
  status: AiJobStatus;
  action: AiAction;
}

export interface AiJobResultPayload {
  bounds?: CanvasBounds;
  summary?: AiBoardSummary;
  usedFallback?: boolean;
  createdIds?: string[];
  updatedIds?: string[];
  themeCount?: number;
  clusteredCount?: number;
  title?: string;
  nodeCount?: number;
  edgeCount?: number;
  [extraKey: string]: unknown;
}

export interface AiJobDetailResponse {
  jobId: string;
  boardId: string;
  action: AiAction;
  status: AiJobStatus;
  progress: number;
  message: string;
  result?: AiJobResultPayload | null;
  error?: string | null;
}

export interface BoardEvent {
  type:
    | 'VERSION_CREATED'
    | 'VERSION_RESTORED'
    | 'COMMENT_CREATED'
    | 'COMMENT_UPDATED'
    | 'COMMENT_DELETED'
    | 'AI_JOB_PROGRESS'
    | string;
  boardId?: string;
  versionId?: string;
  label?: string;
  versionLabel?: string | null;
  restoredBy?: string | null;
  comment?: BoardComment;
  commentId?: string;
  resolved?: boolean;
  notifiedUserIds?: string[];
  jobId?: string;
  action?: AiAction;
  status?: AiJobStatus;
  progress?: number;
  message?: string;
  bounds?: CanvasBounds;
  summary?: AiBoardSummary;
  createdIds?: string[];
  updatedIds?: string[];
  usedFallback?: boolean;
  error?: string;
  [extraKey: string]: unknown;
}
