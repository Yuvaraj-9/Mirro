import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Link2,
  Loader2,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { Modal } from './Modal';
import { RoleBadge } from './RoleBadge';
import { api, ApiError } from '../lib/api';
import type { BoardMember, BoardRole, ShareLink, ShareRole } from '../types/api';

interface ShareModalProps {
  boardId: string;
  currentUserId: string;
  open: boolean;
  onClose: () => void;
}

export function ShareModal({ boardId, currentUserId, open, onClose }: ShareModalProps) {
  const [members, setMembers] = useState<BoardMember[]>([]);
  const [shareLinks, setShareLinks] = useState<ShareLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [shareRole, setShareRole] = useState<ShareRole>('editor');
  const [creatingLink, setCreatingLink] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<BoardRole>('editor');
  const [inviting, setInviting] = useState(false);

  const loadShareData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [memberList, linkList] = await Promise.all([
        api.boards.listMembers(boardId),
        api.boards.listShareLinks(boardId),
      ]);
      setMembers(memberList);
      setShareLinks(linkList);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load sharing settings');
    } finally {
      setLoading(false);
    }
  }, [boardId]);

  useEffect(() => {
    if (open) {
      void loadShareData();
    }
  }, [open, loadShareData]);

  const copyShareUrl = async (token: string) => {
    const url = `${window.location.origin}/share/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedToken(token);
      setTimeout(() => {
        setCopiedToken((curr) => (curr === token ? null : curr));
      }, 2000);
    } catch {
      setError('Failed to copy URL to clipboard');
    }
  };

  const handleGenerateLink = async () => {
    setCreatingLink(true);
    setError(null);
    try {
      const created = await api.boards.createShareLink(boardId, shareRole);
      setShareLinks((prev) => [created, ...prev]);
      await copyShareUrl(created.token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create share link');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleDeactivateLink = async (linkId: string) => {
    setError(null);
    try {
      await api.boards.deactivateShareLink(boardId, linkId);
      setShareLinks((prev) => prev.filter((l) => l.id !== linkId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to revoke share link');
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setInviting(true);
    setError(null);
    try {
      const saved = await api.boards.upsertMember(boardId, inviteEmail.trim(), inviteRole);
      setMembers((prev) => {
        const exists = prev.some((m) => m.userId === saved.userId);
        return exists
          ? prev.map((m) => (m.userId === saved.userId ? saved : m))
          : [...prev, saved];
      });
      setInviteEmail('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add board member');
    } finally {
      setInviting(false);
    }
  };

  const handleRemoveMember = async (userId: string) => {
    setError(null);
    try {
      await api.boards.removeMember(boardId, userId);
      setMembers((prev) => prev.filter((m) => m.userId !== userId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to remove board member');
    }
  };

  const ownerCount = members.filter((m) => m.role === 'owner').length;

  return (
    <Modal open={open} onClose={onClose} title="Share Board & Manage Access" maxWidthClass="max-w-xl">
      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Section 1: Generate Share Link */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Link2 className="h-4 w-4 text-indigo-600" />
          <span>Invite via Share Link</span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Anyone with an account who opens this link receives the selected board role.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor="share-link-role" className="sr-only">
            Share link role
          </label>
          <select
            id="share-link-role"
            value={shareRole}
            onChange={(e) => setShareRole(e.target.value as ShareRole)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="editor">Can edit (Editor)</option>
            <option value="commenter">Can comment (Commenter)</option>
            <option value="viewer">View only (Viewer)</option>
          </select>

          <button
            type="button"
            onClick={handleGenerateLink}
            disabled={creatingLink}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:opacity-60"
          >
            {creatingLink ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Link2 className="h-4 w-4" />
            )}
            <span>Generate & Copy Link</span>
          </button>
        </div>

        {shareLinks.length > 0 && (
          <div className="mt-4 space-y-2 border-t border-slate-200 pt-3">
            <div className="text-xs font-semibold text-slate-500">Active Share Links</div>
            {shareLinks.map((link) => {
              const fullUrl = `${window.location.origin}/share/${link.token}`;
              const isCopied = copiedToken === link.token;
              return (
                <div
                  key={link.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <RoleBadge role={link.role} />
                      <span className="truncate font-mono text-slate-600">{fullUrl}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyShareUrl(link.token)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          <span className="text-emerald-700">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy URL</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeactivateLink(link.id)}
                      aria-label="Revoke share link"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 2: Add Member by Email */}
      <form onSubmit={handleAddMember} className="mt-5">
        <label htmlFor="invite-member-email" className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <UserPlus className="h-4 w-4 text-indigo-600" />
          <span>Add Member by Email</span>
        </label>
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            id="invite-member-email"
            type="email"
            required
            spellCheck={false}
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="teammate@company.com"
            className="min-w-[200px] flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
          <select
            aria-label="Member role"
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as BoardRole)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="editor">Editor</option>
            <option value="commenter">Commenter</option>
            <option value="viewer">Viewer</option>
            <option value="owner">Owner</option>
          </select>
          <button
            type="submit"
            disabled={inviting || !inviteEmail.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
          >
            {inviting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Add</span>
          </button>
        </div>
      </form>

      {/* Section 3: Current Members */}
      <div className="mt-5 border-t border-slate-200 pt-4">
        <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase">
          <Users className="h-3.5 w-3.5" />
          <span>Board Members ({members.length})</span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-6 text-sm text-slate-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
            Loading members…
          </div>
        ) : (
          <div className="max-h-52 space-y-2 overflow-y-auto pr-1">
            {members.map((member) => {
              const isLastOwner = member.role === 'owner' && ownerCount <= 1;
              return (
                <div
                  key={member.userId}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-slate-900">
                        {member.name}
                      </span>
                      {member.userId === currentUserId && (
                        <span className="text-[11px] font-medium text-slate-400">(You)</span>
                      )}
                    </div>
                    <div className="truncate text-xs text-slate-500">{member.email}</div>
                  </div>

                  <div className="flex items-center gap-2">
                    <RoleBadge role={member.role} />
                    {!isLastOwner && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(member.userId)}
                        aria-label={`Remove ${member.name}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}
