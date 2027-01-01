import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, formatDate, formatINR } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import Notice from '../components/Notice';
import ConfirmModal from '../components/ConfirmModal';
import EventQuickPeek from '../components/EventQuickPeek';
import { useToast } from '../components/ToastProvider';

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Draft' },
  { key: 'pending', label: 'Pending' },
  { key: 'changes_requested', label: 'Changes requested' },
  { key: 'approved', label: 'Approved' },
];

function handleSpotlightMove(e) {
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
}

export default function EventsPage({ role, onEventsChanged }) {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadingDemo, setLoadingDemo] = useState(false);

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [peekEventId, setPeekEventId] = useState(null);

  async function loadEvents() {
    setLoading(true);
    setError('');
    try {
      const data = await api.listEvents();
      setEvents(data);
      if (onEventsChanged) onEventsChanged();
    } catch (err) {
      setError(err.message || 'Could not load events.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLoadDemo() {
    setLoadingDemo(true);
    setError('');
    try {
      const demo = await api.loadDemo();
      if (onEventsChanged) onEventsChanged();
      pushToast('Opened sample budget', 'success');
      navigate(`/events/${demo.id}/spending`);
    } catch (err) {
      setError(err.message || 'Could not load the example event.');
    } finally {
      setLoadingDemo(false);
    }
  }

  async function handleLoadShowcase() {
    setLoadingDemo(true);
    setError('');
    try {
      const res = await api.loadShowcase();
      await loadEvents();
      pushToast(
        res.created_count > 0
          ? `Added ${res.created_count} fictional showcase event(s)`
          : 'All 3 showcase events are already loaded',
        'success'
      );
    } catch (err) {
      setError(err.message || 'Could not load showcase events.');
    } finally {
      setLoadingDemo(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      const deletedName = deleteTarget.title;
      await api.deleteEvent(deleteTarget.id);
      setDeleteTarget(null);
      pushToast(`Deleted "${deletedName}"`, 'info');
      await loadEvents();
    } catch (err) {
      setError(err.message || 'Could not delete event.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  const counts = useMemo(() => {
    const pending = events.filter((e) => e.latest_status === 'pending').length;
    const approved = events.filter((e) => e.latest_status === 'approved').length;
    const totalBudget = events.reduce((sum, e) => sum + e.budget_paise, 0);
    return { total: events.length, pending, approved, totalBudget };
  }, [events]);

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((ev) => {
      if (statusFilter !== 'all') {
        const s = ev.latest_status || 'draft';
        if (s !== statusFilter) return false;
      }
      if (q) {
        const hay = `${ev.title} ${ev.requirements || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [events, query, statusFilter]);

  return (
    <div>
      <section className="hero-split">
        <div className="hero-main">
          <div>
            <div className="hero-kicker">
              <span className="kicker-dot" aria-hidden="true" />
              Budgets and spending, together
            </div>
            <h1 className="hero-title" style={{ marginTop: 14 }}>
              Every rupee, in its place.
            </h1>
            <p className="hero-sub" style={{ marginTop: 12 }}>
              Create a budget for any team or organization. Assign funds to people
              when you need to, record spending, and see where the money goes.
            </p>
          </div>
          <div className="action-row">
            <Link to="/events/new" className="btn btn-primary">
              Create budget
            </Link>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleLoadDemo}
              disabled={loadingDemo}
            >
              {loadingDemo ? 'Loading...' : 'Open sample budget'}
            </button>
          </div>
        </div>

        <div className="hero-metrics">
          <div className="metric-tile blue">
            <span className="metric-label">Budgets</span>
            <span className="metric-value num">{counts.total}</span>
            <span className="small muted">Active workspaces</span>
          </div>
          <div className="metric-tile pink">
            <span className="metric-label">Total budgeted</span>
            <span className="metric-value num">
              {formatINR(counts.totalBudget)}
            </span>
            <span className="small muted">Across all workspaces</span>
          </div>
        </div>
      </section>

      {error && (
        <Notice tone="error" title="Could not complete action">
          {error}{' '}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={loadEvents}
          >
            Retry
          </button>
        </Notice>
      )}

      {!loading && events.length > 0 && (
        <div className="filter-capsule">
          <input
            type="search"
            className="search-input"
            aria-label="Search budgets"
            placeholder="Search budgets or notes..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}

      {loading ? (
        <div className="panel muted">Loading budgets...</div>
      ) : events.length === 0 ? (
        <div className="empty-state">
          <h2>No budgets yet</h2>
          <p>
            Create a budget for your team, group, or organization. You can add
            people later or track spending on your own. A sample budget is also available.
          </p>
          <div className="action-row" style={{ justifyContent: 'center' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleLoadDemo}
              disabled={loadingDemo}
            >
              {loadingDemo ? 'Loading example...' : 'Load example'}
            </button>
            <Link to="/events/new" className="btn btn-primary">
              Create budget
            </Link>
          </div>
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="empty-state">
          <h2>No matching budgets</h2>
          <p>Clear your search query or switch the status filter pill.</p>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setQuery('');
              setStatusFilter('all');
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="event-grid">
          {filteredEvents.map((ev) => {
            const targetPath = `/events/${ev.id}/spending`;
            const actionLabel = 'Open budget';
            const displayBudget = ev.budget_paise;
            const statusKey = ev.latest_status || 'draft';

            return (
              <article
                key={ev.id}
                className={`event-card status-${statusKey}`}
                onPointerMove={handleSpotlightMove}
              >
                <div className="event-card-head">
                  <div>
                    <h2 className="event-card-title">{ev.title}</h2>
                  </div>
                </div>

                {ev.requirements && (
                  <p className="small muted" style={{ margin: 0 }}>
                    {ev.requirements}
                  </p>
                )}

                <div className="event-meta">
                  <div>
                    <span className="meta-label">Review date</span>
                    <span className="meta-value">
                      {formatDate(ev.event_date)}
                    </span>
                  </div>
                  <div>
                    <span className="meta-label">Budget</span>
                    <span className="meta-value num">
                      {formatINR(displayBudget)}
                    </span>
                  </div>
                </div>

                <div className="action-row" style={{ marginTop: 'auto' }}>
                  <Link to={targetPath} className="btn btn-primary btn-sm">
                    {actionLabel}
                  </Link>
                  <Link
                    to={`/events/${ev.id}/edit`}
                    className="btn btn-ghost btn-sm"
                  >
                    Edit
                  </Link>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ marginLeft: 'auto', color: 'var(--changes-fg)' }}
                    onClick={() => setDeleteTarget(ev)}
                  >
                    Delete
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <EventQuickPeek
        eventId={peekEventId}
        onClose={() => setPeekEventId(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete event?"
        message={
          deleteTarget
            ? `This permanently deletes "${deleteTarget.title}" along with all its plan versions, expenses, tasks, and review history.`
            : ''
        }
        confirmLabel="Delete event"
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
