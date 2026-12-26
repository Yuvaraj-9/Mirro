import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Plus, Sparkles, X } from 'lucide-react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function splitTranscriptIntoIdeas(raw: string): string[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];

  // Split on sentence boundaries, explicit "next" / "and also", bullet markers, or newlines
  const parts = cleaned
    .split(/(?:[.!?]+|\n+|\s+\b(?:next|and also|also|then add)\b[,:]?\s+|;\s*|[•\-*]\s+)/i)
    .map((p) => p.replace(/^[,;:\s]+|[,;:\s]+$/g, '').trim())
    .filter((p) => p.length >= 2);

  if (parts.length === 0) return [cleaned];
  return parts.slice(0, 12);
}

interface VoiceStickyButtonProps {
  canEdit: boolean;
  onCreateStickiesFromIdeas: (ideas: string[]) => void;
}

export function VoiceStickyButton({
  canEdit,
  onCreateStickiesFromIdeas,
}: VoiceStickyButtonProps) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const hasSpeechApi = Boolean(getSpeechRecognitionCtor());

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
    };
  }, []);

  if (!canEdit) return null;

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore
    }
    recognitionRef.current = null;
    setIsListening(false);
    setInterimText('');
  };

  const startListening = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMsg(
        'Speech recognition is unavailable in this browser — type or paste ideas below.'
      );
      return;
    }

    setErrorMsg(null);
    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onresult = (event) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalChunk += `${text} `;
        } else {
          interimChunk += text;
        }
      }
      if (finalChunk.trim()) {
        setTranscript(finalChunk.trim());
      }
      setInterimText(interimChunk.trim());
    };

    recognition.onerror = (event) => {
      setErrorMsg(
        event.error === 'not-allowed'
          ? 'Microphone permission denied. You can still type ideas below.'
          : `Voice capture issue (${event.error || 'unknown'}). You can edit text below.`
      );
      stopListening();
    };

    recognition.onend = () => {
      setIsListening(false);
      setInterimText('');
    };

    recognitionRef.current = recognition;
    setIsListening(true);
    try {
      recognition.start();
    } catch {
      setErrorMsg('Unable to start microphone. Type ideas below instead.');
      stopListening();
    }
  };

  const handleToggleOpen = () => {
    if (popoverOpen) {
      stopListening();
      setPopoverOpen(false);
    } else {
      setPopoverOpen(true);
      setErrorMsg(null);
      if (hasSpeechApi && !isListening) {
        startListening();
      }
    }
  };

  const handleCommit = () => {
    const combined = [transcript, interimText].filter(Boolean).join(' ').trim();
    const ideas = splitTranscriptIntoIdeas(combined);
    if (ideas.length === 0) return;
    stopListening();
    onCreateStickiesFromIdeas(ideas);
    setTranscript('');
    setInterimText('');
    setPopoverOpen(false);
  };

  const previewIdeas = splitTranscriptIntoIdeas(
    [transcript, interimText].filter(Boolean).join(' ')
  );

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleToggleOpen}
        title="Voice to Sticky Notes"
        aria-label="Voice to Sticky Notes"
        aria-pressed={popoverOpen}
        className={`relative flex min-h-10 min-w-10 items-center justify-center rounded-xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 ${
          isListening
            ? 'bg-rose-600 text-white shadow-md ring-2 ring-rose-400/50'
            : popoverOpen
            ? 'bg-indigo-600 text-white shadow-sm'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
        }`}
      >
        {isListening ? (
          <Mic className="h-4 w-4 animate-pulse" />
        ) : (
          <Mic className="h-4 w-4" />
        )}
      </button>

      {popoverOpen && (
        <div
          role="dialog"
          aria-label="Voice to Sticky Notes"
          className="absolute left-12 top-1/2 z-40 w-80 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div
                className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                  isListening
                    ? 'bg-rose-100 text-rose-600'
                    : 'bg-indigo-100 text-indigo-600'
                }`}
              >
                <Mic className="h-3.5 w-3.5" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  Voice to Sticky Notes
                </h3>
                <p className="text-[10px] text-slate-500">
                  {isListening
                    ? 'Listening… say "next" between ideas'
                    : 'Creates a neat grid in 1 undoable step'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                stopListening();
                setPopoverOpen(false);
              }}
              aria-label="Close voice panel"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {errorMsg && (
            <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
              {errorMsg}
            </p>
          )}

          {/* Live interim transcript pill */}
          {interimText && (
            <div className="mt-2.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] italic text-indigo-700">
              “{interimText}…”
            </div>
          )}

          <textarea
            rows={3}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder='Speak or type ideas separated by sentences or "next"… e.g. Fix login bug. Next Add Redis caching. Next Improve mobile layout'
            className="mt-2.5 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />

          {previewIdeas.length > 0 && (
            <div className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-indigo-700">
              <Sparkles className="h-3 w-3" />
              <span>
                Will create {previewIdeas.length} sticky note
                {previewIdeas.length === 1 ? '' : 's'}
              </span>
            </div>
          )}

          <div className="mt-3 flex items-center justify-between gap-2">
            {hasSpeechApi && (
              <button
                type="button"
                onClick={isListening ? stopListening : startListening}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  isListening
                    ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {isListening ? (
                  <>
                    <MicOff className="h-3.5 w-3.5" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    <span>Listen</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              disabled={previewIdeas.length === 0}
              onClick={handleCommit}
              className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create Stickies</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
