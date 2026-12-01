import type { Awareness } from 'y-protocols/awareness';
import { usePeers } from '../../lib/sync/presence.ts';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

/**
 * The avatar stack: the other people in this note (M2). Each avatar is labelled; the list as a
 * whole is announced politely when someone arrives or leaves. Nothing renders when alone or
 * local-only.
 */
export function PeopleInNote({ awareness }: { awareness: Awareness | null }) {
  const peers = usePeers(awareness);
  if (peers.length === 0) return null;
  const shown = peers.slice(0, 5);
  const more = peers.length - shown.length;
  return (
    <div className="flex items-center justify-end gap-3" aria-live="polite">
      <p className="text-xs font-medium text-muted">
        {peers.length === 1
          ? `${peers[0]?.name ?? ''} is here`
          : `${String(peers.length)} people here`}
      </p>
      <ul aria-label="People in this note" className="flex -space-x-2">
        {shown.map((peer) => (
          <li key={peer.id} className="kp-enter">
            <span
              role="img"
              aria-label={peer.name}
              title={peer.name}
              className="grid size-8 place-items-center rounded-full text-[11px] font-semibold text-white ring-2 ring-canvas"
              style={{ backgroundColor: peer.color }}
            >
              {initials(peer.name)}
            </span>
          </li>
        ))}
        {more > 0 && (
          <li>
            <span
              role="img"
              aria-label={`${String(more)} more`}
              className="grid size-8 place-items-center rounded-full bg-raised text-[11px] font-semibold text-muted ring-2 ring-canvas"
            >
              +{more}
            </span>
          </li>
        )}
      </ul>
    </div>
  );
}
