import type { BoardRole } from '../types/api';

const ROLE_STYLES: Record<BoardRole, string> = {
  owner: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  editor: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  commenter: 'bg-amber-100 text-amber-800 border-amber-200',
  viewer: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function RoleBadge({ role }: { role: BoardRole }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide uppercase ${ROLE_STYLES[role]}`}
    >
      {role.toUpperCase()}
    </span>
  );
}
