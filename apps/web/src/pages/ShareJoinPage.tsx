import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';

export function ShareJoinPage() {
  const { token } = useParams<{ token: string }>();
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isLoading || !user || !token) return;

    let cancelled = false;
    api.share
      .join(token)
      .then((res) => {
        if (!cancelled) {
          navigate(`/board/${res.boardId}`, { replace: true });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Unable to redeem this share link. It may have expired or been deactivated.'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isLoading, user, token, navigate]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
      </div>
    );
  }

  if (!user && token) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(`/share/${token}`)}`} replace />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        {error ? (
          <>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-lg font-semibold text-slate-900">Cannot Join Board</h1>
            <p className="mt-1.5 text-sm text-slate-600">{error}</p>
            <Link
              to="/"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Dashboard</span>
            </Link>
          </>
        ) : (
          <div className="py-6">
            <Loader2 className="mx-auto h-7 w-7 animate-spin text-indigo-600" />
            <h1 className="mt-3 text-base font-semibold text-slate-900">
              Joining shared board…
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Verifying link permissions and granting board access
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
