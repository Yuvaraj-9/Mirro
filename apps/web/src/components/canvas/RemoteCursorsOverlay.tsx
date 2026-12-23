import type { RemotePresence } from '../../types/api';
import type { ViewportState } from './types';

interface RemoteCursorsOverlayProps {
  remotePresences: RemotePresence[];
  viewport: ViewportState;
}

export function RemoteCursorsOverlay({
  remotePresences,
  viewport,
}: RemoteCursorsOverlayProps) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden"
    >
      {remotePresences.map((remote) => {
        if (!remote.cursor) return null;
        const screenX = remote.cursor.x * viewport.scale + viewport.x;
        const screenY = remote.cursor.y * viewport.scale + viewport.y;

        return (
          <div
            key={remote.clientId}
            style={{
              transform: `translate3d(${screenX}px, ${screenY}px, 0)`,
              transition: 'transform 60ms linear',
            }}
            className="absolute left-0 top-0 will-change-transform"
          >
            {/* Crisp SVG Cursor Pointer */}
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              className="drop-shadow-sm"
            >
              <path
                d="M4 3L11.5 20.5L14.2 13.8L21 11L4 3Z"
                fill={remote.user.color}
                stroke="#FFFFFF"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
            </svg>

            {/* User Name Badge */}
            <div
              style={{ backgroundColor: remote.user.color }}
              className="ml-3.5 -mt-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-white shadow-md"
            >
              {remote.user.name}
            </div>
          </div>
        );
      })}
    </div>
  );
}
