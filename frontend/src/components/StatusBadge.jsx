import { modeLabel, statusLabel } from '../api/client';

export function StatusBadge({ status }) {
  const cls = status ? `badge badge-${status}` : 'badge badge-draft';
  return <span className={cls}>{statusLabel(status)}</span>;
}

export function ModeBadge({ mode }) {
  if (!mode) return null;
  return <span className="badge badge-mode">{modeLabel(mode)}</span>;
}
