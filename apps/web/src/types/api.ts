export type BoardRole = 'owner' | 'editor' | 'commenter' | 'viewer';
export type ShareRole = 'editor' | 'commenter' | 'viewer';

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
