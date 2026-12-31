import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api, formatINR } from '../api/client';
import { useToast } from './ToastProvider';

export default function CommandPalette({
  open,
  onClose,
  theme,
  onToggleTheme,
  role,
  onRoleChange,
  onRefreshEvents,
}) {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [query, setQuery] = useState('');
  const [events, setEvents] = useState([]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    api
      .listEvents()
      .then((list) => setEvents(list))
      .catch(() => setEvents([]));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const actions = useMemo(() => {
    const base = [
      {
        id: 'go-events',
        label: 'Go to Events board',
        group: 'Navigate',
        run: () => navigate('/'),
      },
      {
        id: 'go-insights',
        label: 'Open Portfolio Insights & Analytics',
        group: 'Navigate',
        run: () => navigate('/insights'),
      },
      {
        id: 'go-new',
        label: 'Create a new event',
        group: 'Navigate',
        run: () => navigate('/events/new'),
      },
      {
        id: 'toggle-theme',
        label: `Switch color grade to ${theme === 'cinema' ? 'Studio Daylight' : 'Cinema Dark'}`,
        group: 'Preferences',
        run: () => {
          onToggleTheme();
          pushToast(
            `Switched to ${theme === 'cinema' ? 'Studio Daylight' : 'Cinema Dark'}`,
            'info'
          );
        },
      },
      {
        id: 'toggle-role',
        label: `Switch demo role to ${role === 'organizer' ? 'Faculty reviewer' : 'Student organizer'}`,
        group: 'Preferences',
        run: () => {
          const next = role === 'organizer' ? 'faculty' : 'organizer';
          onRoleChange(next);
          pushToast(
            `Viewing as ${next === 'faculty' ? 'Faculty reviewer' : 'Student organizer'}`,
            'info'
          );
        },
      },
      {
        id: 'load-showcase',
        label: 'Load 3-event showcase portfolio',
        group: 'Demo Data',
        run: async () => {
          const res = await api.loadShowcase();
          if (onRefreshEvents) onRefreshEvents();
          pushToast(
            res.created_count > 0
              ? `Added ${res.created_count} fictional showcase event(s)`
              : 'All 3 showcase events are already loaded',
            'success'
          );
          navigate('/');
        },
      },
    ];

    const eventItems = events.map((ev) => ({
      id: `ev-${ev.id}`,
      label: ev.title,
      meta: `${formatINR(ev.latest_budget_paise ?? ev.budget_paise)} · ${(ev.latest_status || 'draft').replace('_', ' ')}`,
      group: 'Events',
      run: () => navigate(`/events/${ev.id}`),
    }));

    const q = query.trim().toLowerCase();
    const all = [...base, ...eventItems];
    if (!q) return all;
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.meta && item.meta.toLowerCase().includes(q))
    );
  }, [events, query, theme, role, navigate, onToggleTheme, onRoleChange, onRefreshEvents, pushToast]);

  if (!open) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cmd-card">
        <input
          type="text"
          className="cmd-input"
          autoFocus
          placeholder="Type a command or jump to an event..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="cmd-list">
          {actions.length === 0 ? (
            <div className="small muted" style={{ padding: '14px 16px' }}>
              No matching commands or events.
            </div>
          ) : (
            actions.map((item) => (
              <button
                key={item.id}
                type="button"
                className="cmd-row"
                onClick={async () => {
                  onClose();
                  await item.run();
                }}
              >
                <div>
                  <div className="cmd-label">{item.label}</div>
                  {item.meta && <div className="small muted num">{item.meta}</div>}
                </div>
                <span className="cmd-group">{item.group}</span>
              </button>
            ))
          )}
        </div>
        <div className="cmd-foot">
          <span>
            Press <kbd className="kbd">Esc</kbd> to close
          </span>
          <span>
            Shortcut <kbd className="kbd">Ctrl+K</kbd>
          </span>
        </div>
      </div>
    </div>,
    document.body
  );
}
