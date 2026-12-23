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
