export type AiAction = 'cluster' | 'diagram' | 'summarize' | 'critique';

export type AiJobStatus =
  | 'queued'
  | 'analyzing'
  | 'generating'
  | 'applying'
  | 'completed'
  | 'failed';

export interface BoardObjectRecord {
  id: string;
  type: 'sticky' | 'rect' | 'ellipse' | 'text' | 'connector' | 'frame';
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

export interface CanvasBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AiJobData {
  boardId: string;
  userId: string;
  userName: string;
  action: AiAction;
  payload: Record<string, unknown>;
}

export interface AiJobProgressPayload {
  status: AiJobStatus;
  progress: number;
  message: string;
}

export class AiUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiUserError';
  }
}
