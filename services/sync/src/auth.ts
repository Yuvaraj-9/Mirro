import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import type { BoardRole } from './schema.js';
import type { ClientMetadata } from './boardManager.js';

interface JwtPayload {
  sub?: string;
  email?: string;
  name?: string;
}

interface InternalAccessResult {
  allowed: boolean;
  role: BoardRole | null;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function verifyInternalSecret(provided: string | undefined): boolean {
  if (!provided) return false;
  const expectedBuf = Buffer.from(config.INTERNAL_API_SECRET, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function verifyJwtToken(token: string): {
  userId: string;
  email: string;
  name: string;
} | null {
  try {
    const decoded = jwt.verify(token, config.JWT_SECRET, {
      algorithms: ['HS256'],
    }) as JwtPayload;

    if (!decoded || typeof decoded.sub !== 'string' || !isValidUuid(decoded.sub)) {
      return null;
    }

    return {
      userId: decoded.sub,
      email: typeof decoded.email === 'string' ? decoded.email : '',
      name: typeof decoded.name === 'string' ? decoded.name : 'Collaborator',
    };
  } catch {
    return null;
  }
}

export async function verifyBoardAccessWithCoreApi(
  boardId: string,
  userId: string
): Promise<InternalAccessResult> {
  const url = `${config.CORE_API_URL}/api/internal/boards/${encodeURIComponent(
    boardId
  )}/access?userId=${encodeURIComponent(userId)}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'X-Internal-Secret': config.INTERNAL_API_SECRET,
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    console.warn(
      `[Auth] Core API internal access check returned HTTP ${response.status} for board=${boardId} user=${userId}`
    );
    return { allowed: false, role: null };
  }

  const body = (await response.json()) as InternalAccessResult;
  return {
    allowed: Boolean(body.allowed && body.role),
    role: body.role ?? null,
  };
}

export async function authenticateUpgrade(
  boardId: string,
  token: string | null
): Promise<
  | { ok: true; client: ClientMetadata }
  | { ok: false; statusCode: 400 | 401 | 403; reason: string }
> {
  if (!boardId || !isValidUuid(boardId)) {
    return { ok: false, statusCode: 400, reason: 'Invalid board ID' };
  }
  if (!token) {
    return { ok: false, statusCode: 401, reason: 'Missing JWT token' };
  }

  const user = verifyJwtToken(token);
  if (!user) {
    return { ok: false, statusCode: 401, reason: 'Invalid or expired JWT token' };
  }

  try {
    const access = await verifyBoardAccessWithCoreApi(boardId, user.userId);
    if (!access.allowed || !access.role) {
      return { ok: false, statusCode: 403, reason: 'Forbidden board access' };
    }

    return {
      ok: true,
      client: {
        userId: user.userId,
        email: user.email,
        name: user.name,
        role: access.role,
      },
    };
  } catch (err) {
    console.error('[Auth] Failed calling Core API internal access check:', err);
    return { ok: false, statusCode: 403, reason: 'Access check unavailable' };
  }
}
