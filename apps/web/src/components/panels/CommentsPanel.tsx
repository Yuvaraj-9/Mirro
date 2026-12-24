import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AtSign,
  CheckCircle2,
  CornerDownRight,
  Crosshair,
  Loader2,
  Lock,
  MessageSquare,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type {
  BoardComment,
  BoardMember,
  BoardObject,
  BoardRole,
  User,
} from '../../types/api';
import { formatRelativeTime } from '../NotificationBell';

export type CommentFilterTab = 'all' | 'selected' | 'unresolved';

interface CommentsPanelProps {
  boardId: string;
  open: boolean;
  comments: BoardComment[];
  members: BoardMember[];
  objectsById: Map<string, BoardObject>;
  selectedObjectId: string | null;
  highlightedCommentId: string | null;
  filterTab: CommentFilterTab;
  onChangeFilterTab: (tab: CommentFilterTab) => void;
  currentUser: User | null;
  myRole: BoardRole;
  onClose: () => void;
  onJumpToObject: (objectId: string) => void;
  onCommentsMutated: () => void;
}

interface MentionComposerProps {
  placeholder: string;
  members: BoardMember[];
  currentUserId?: string;
  submitLabel: string;
  autoFocus?: boolean;
  onSubmit: (content: string, mentionedUserIds: string[]) => Promise<void>;
  onCancel?: () => void;
}

function MentionComposer({
  placeholder,
  members,
  currentUserId,
  submitLabel,
  autoFocus = false,
  onSubmit,
  onCancel,
}: MentionComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const [mentionedIds, setMentionedIds] = useState<string[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionAnchorIdx, setMentionAnchorIdx] = useState<number>(-1);
  const [activeOptionIdx, setActiveOptionIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const candidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return members
      .filter((m) => m.userId !== currentUserId)
      .filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [mentionQuery, members, currentUserId]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setText(val);

    const caret = e.target.selectionStart ?? val.length;
    const beforeCaret = val.slice(0, caret);
    const match = /(?:^|\s)@([^\s@]*)$/.exec(beforeCaret);
    if (match) {
      const atPos = beforeCaret.lastIndexOf('@');
      setMentionAnchorIdx(atPos);
      setMentionQuery(match[1]);
      setActiveOptionIdx(0);
    } else {
      setMentionQuery(null);
      setMentionAnchorIdx(-1);
    }
  };

  const insertMention = (member: BoardMember) => {
    if (mentionAnchorIdx < 0) return;
    const el = textareaRef.current;
    const caret = el?.selectionStart ?? text.length;
    const prefix = text.slice(0, mentionAnchorIdx);
    const suffix = text.slice(caret);
    const nextText = `${prefix}@${member.name} ${suffix}`;
    setText(nextText);
    setMentionedIds((prev) =>
      prev.includes(member.userId) ? prev : [...prev, member.userId]
    );
    setMentionQuery(null);
    setMentionAnchorIdx(-1);

    requestAnimationFrame(() => {
      el?.focus();
    });
  };

  const triggerSubmit = async () => {
    if (!text.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(text.trim(), mentionedIds);
      setText('');
      setMentionedIds([]);
      setMentionQuery(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionQuery !== null && candidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveOptionIdx((i) => (i + 1) % candidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveOptionIdx((i) => (i - 1 + candidates.length) % candidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(candidates[activeOptionIdx] || candidates[0]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionQuery(null);
        return;
      }
    }

    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void triggerSubmit();
    }
  };

  return (
    <div className="relative">
      {mentionQuery !== null && candidates.length > 0 && (
        <div
          role="listbox"
          aria-label="Mention board member"
          className="absolute bottom-full left-0 right-0 z-40 mb-1.5 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="border-b border-slate-100 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Mention Collaborator
          </div>
          {candidates.map((m, idx) => (
            <button
              key={m.userId}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertMention(m);
              }}
              className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition ${
                idx === activeOptionIdx
                  ? 'bg-indigo-50 text-indigo-900'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="min-w-0">
                <div className="truncate font-semibold">{m.name}</div>
                <div className="truncate text-[11px] text-slate-400">{m.email}</div>
              </div>
              <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 uppercase">
                {m.role}
              </span>
            </button>
          ))}
        </div>
      )}

      <textarea
        ref={textareaRef}
        rows={2}
        autoFocus={autoFocus}
        value={text}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="block w-full resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
      />

      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
          <AtSign className="h-3 w-3" />
          <span>Type @ to mention • Ctrl+Enter</span>
        </span>

        <div className="flex items-center gap-1.5">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            disabled={submitting || !text.trim()}
            onClick={() => void triggerSubmit()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Send className="h-3 w-3" />
            )}
            <span>{submitLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function CommentsPanel({
  boardId,
  open,
  comments,
  members,
  objectsById,
  selectedObjectId,
  highlightedCommentId,
  filterTab,
  onChangeFilterTab,
  currentUser,
  myRole,
  onClose,
  onJumpToObject,
  onCommentsMutated,
}: CommentsPanelProps) {
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [attachToSelected, setAttachToSelected] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canComment =
    myRole === 'owner' || myRole === 'editor' || myRole === 'commenter';
  const canModerateAll = myRole === 'owner' || myRole === 'editor';

  useEffect(() => {
    if (filterTab === 'selected') {
      setAttachToSelected(true);
    }
  }, [filterTab, selectedObjectId]);

  const { threads, repliesMap } = useMemo(() => {
    const roots: BoardComment[] = [];
    const byParent = new Map<string, BoardComment[]>();

    for (const c of comments) {
      if (c.parentId) {
        const list = byParent.get(c.parentId) ?? [];
        list.push(c);
        byParent.set(c.parentId, list);
      } else {
        roots.push(c);
      }
    }

    const filteredRoots = roots.filter((root) => {
      if (filterTab === 'unresolved' && root.resolved) {
        return false;
      }
      if (filterTab === 'selected') {
        if (!selectedObjectId) return false;
        return root.objectId === selectedObjectId;
      }
      return true;
    });

    return { threads: filteredRoots, repliesMap: byParent };
  }, [comments, filterTab, selectedObjectId]);

  if (!open) return null;

  const selectedObj = selectedObjectId
    ? objectsById.get(selectedObjectId) ?? null
    : null;

  const handleCreateRootComment = async (
    content: string,
    mentionedUserIds: string[]
  ) => {
    setError(null);
    const targetObjId =
      selectedObjectId && (filterTab === 'selected' || attachToSelected)
        ? selectedObjectId
        : null;

    try {
      await api.comments.create(boardId, {
        objectId: targetObjId,
        content,
        mentionedUserIds,
      });
      onCommentsMutated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to post comment');
      throw err;
    }
  };

  const handleCreateReply = async (
    parentId: string,
    objectId: string | null,
    content: string,
    mentionedUserIds: string[]
  ) => {
    setError(null);
    try {
      await api.comments.create(boardId, {
        parentId,
        objectId,
        content,
        mentionedUserIds,
      });
      setReplyingToId(null);
      onCommentsMutated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to post reply');
      throw err;
    }
  };

  const handleToggleResolve = async (comment: BoardComment) => {
    setError(null);
    try {
      await api.comments.setResolved(boardId, comment.id, !comment.resolved);
      onCommentsMutated();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to update comment status'
      );
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    setError(null);
    try {
      await api.comments.delete(boardId, commentId);
      onCommentsMutated();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to delete comment'
      );
    }
  };

  return (
    <aside
      aria-label="Board comments"
      className="z-30 flex h-full w-96 shrink-0 flex-col border-l border-slate-200 bg-white shadow-xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-900">Comments</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close comments panel"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-1 border-b border-slate-100 bg-slate-50/70 px-3 py-2">
        {(
          [
            { id: 'all', label: 'All' },
            {
              id: 'selected',
              label: selectedObj
                ? `Selected (${selectedObj.type})`
                : 'Selected Object',
            },
            { id: 'unresolved', label: 'Unresolved' },
          ] as Array<{ id: CommentFilterTab; label: string }>
        ).map((tab) => {
          const active = filterTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeFilterTab(tab.id)}
              className={`flex-1 truncate rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                active
                  ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="mx-4 mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Thread List */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {filterTab === 'selected' && !selectedObjectId ? (
          <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center">
            <Crosshair className="mx-auto h-7 w-7 text-slate-300" />
            <p className="mt-2 text-xs font-medium text-slate-500">
              Select an object on the canvas to view or attach comments to it.
            </p>
          </div>
        ) : threads.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center">
            <MessageSquare className="mx-auto h-8 w-8 text-slate-300" />
            <h3 className="mt-2.5 text-xs font-semibold text-slate-800">
              No comments here yet
            </h3>
            <p className="mt-1 text-[11px] text-slate-500">
              Start a thread or @mention a teammate to collaborate asynchronously.
            </p>
          </div>
        ) : (
          threads.map((root) => {
            const replies = repliesMap.get(root.id) ?? [];
            const attachedObj = root.objectId
              ? objectsById.get(root.objectId) ?? null
              : null;
            const isHighlighted =
              highlightedCommentId === root.id ||
              replies.some((r) => r.id === highlightedCommentId);
            const canDeleteRoot =
              root.authorId === currentUser?.id || canModerateAll;

            return (
              <div
                key={root.id}
                className={`rounded-2xl border p-3.5 transition ${
                  isHighlighted
                    ? 'border-indigo-400 bg-indigo-50/30 ring-2 ring-indigo-500/20'
                    : root.resolved
                    ? 'border-slate-200/80 bg-slate-50/60 opacity-80'
                    : 'border-slate-200 bg-white'
                }`}
              >
                {/* Thread Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[10px] font-bold text-white">
                      {root.authorName.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-slate-900">
                        {root.authorName}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {formatRelativeTime(root.createdAt)}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {canComment && (
                      <button
                        type="button"
                        onClick={() => void handleToggleResolve(root)}
                        title={
                          root.resolved ? 'Reopen thread' : 'Resolve thread'
                        }
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                          root.resolved
                            ? 'bg-slate-200/70 text-slate-700 hover:bg-slate-200'
                            : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        }`}
                      >
                        {root.resolved ? (
                          <>
                            <RotateCcw className="h-3 w-3" />
                            <span>Reopen</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Resolve</span>
                          </>
                        )}
                      </button>
                    )}

                    {canDeleteRoot && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteComment(root.id)}
                        aria-label="Delete comment thread"
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Attached Object Jump Pill */}
                {root.objectId && (
                  <button
                    type="button"
                    onClick={() => onJumpToObject(root.objectId!)}
                    className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-indigo-100 bg-indigo-50/70 px-2 py-0.5 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-100"
                  >
                    <Crosshair className="h-3 w-3 shrink-0" />
                    <span className="truncate">
                      {attachedObj
                        ? `${attachedObj.type.toUpperCase()}${
                            attachedObj.text
                              ? `: "${attachedObj.text.slice(0, 26)}"`
                              : ''
                          }`
                        : `Object #${root.objectId.slice(0, 8)}`}
                    </span>
                  </button>
                )}

                {/* Root Content */}
                <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-800">
                  {root.content}
                </p>

                {/* Nested Replies */}
                {replies.length > 0 && (
                  <div className="mt-3 space-y-2.5 border-l-2 border-slate-100 pl-3">
                    {replies.map((reply) => {
                      const canDeleteReply =
                        reply.authorId === currentUser?.id || canModerateAll;
                      return (
                        <div key={reply.id} className="text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-slate-800">
                                {reply.authorName}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {formatRelativeTime(reply.createdAt)}
                              </span>
                            </div>
                            {canDeleteReply && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleDeleteComment(reply.id)
                                }
                                aria-label="Delete reply"
                                className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          <p className="mt-0.5 whitespace-pre-wrap break-words text-slate-700">
                            {reply.content}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Reply Action / Inline Reply Composer */}
                {canComment && (
                  <div className="mt-2.5 pt-1">
                    {replyingToId === root.id ? (
                      <div className="mt-1">
                        <MentionComposer
                          placeholder="Write a reply… (@ to mention)"
                          members={members}
                          currentUserId={currentUser?.id}
                          submitLabel="Reply"
                          autoFocus
                          onCancel={() => setReplyingToId(null)}
                          onSubmit={(content, mentionedUserIds) =>
                            handleCreateReply(
                              root.id,
                              root.objectId,
                              content,
                              mentionedUserIds
                            )
                          }
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setReplyingToId(root.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-500"
                      >
                        <CornerDownRight className="h-3 w-3" />
                        <span>Reply</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Root Comment Composer */}
      <div className="border-t border-slate-200 bg-slate-50/80 p-3.5">
        {!canComment ? (
          <div className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-800">
            <Lock className="h-3.5 w-3.5 text-amber-600" />
            <span>Viewers cannot post comments</span>
          </div>
        ) : (
          <div className="space-y-2">
            {selectedObj && filterTab !== 'selected' && (
              <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-slate-600">
                <input
                  type="checkbox"
                  checked={attachToSelected}
                  onChange={(e) => setAttachToSelected(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="truncate">
                  Anchor to selected{' '}
                  <strong>{selectedObj.type}</strong>
                </span>
              </label>
            )}
            <MentionComposer
              placeholder={
                selectedObj && (filterTab === 'selected' || attachToSelected)
                  ? `Comment on selected ${selectedObj.type}… (@ to mention)`
                  : 'Add a board comment… (@ to mention)'
              }
              members={members}
              currentUserId={currentUser?.id}
              submitLabel="Comment"
              onSubmit={handleCreateRootComment}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
