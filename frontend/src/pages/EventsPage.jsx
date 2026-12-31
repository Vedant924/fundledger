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
      pushToast('Opened Campus Innovation Day demo', 'success');
      navigate(`/events/${demo.id}`);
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
    const totalBudget = events.reduce(
      (sum, e) =>
        sum + (e.latest_budget_paise != null ? e.latest_budget_paise : e.budget_paise),
      0
    );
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
              Exact integer-paise budgeting engine
            </div>
            <h1 className="hero-title" style={{ marginTop: 14 }}>
              Event budgets, built to survive cuts.
            </h1>
            <p className="hero-sub" style={{ marginTop: 12 }}>
              Model student club events, simulate funding cuts in real time with
              protected essentials, compare any two versions side by side, and
              record faculty approvals with zero silent edits.
            </p>
          </div>
          <div className="action-row">
            <Link to="/events/new" className="btn btn-primary">
              Create event
            </Link>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleLoadDemo}
              disabled={loadingDemo}
            >
              {loadingDemo ? 'Loading...' : '₹20k → ₹12k demo'}
            </button>
            <button
              type="button"
              className="btn btn-amber"
              onClick={handleLoadShowcase}
              disabled={loadingDemo}
            >
              Load 3-event showcase
            </button>
          </div>
        </div>

        <div className="hero-metrics">
          <div className="metric-tile blue">
            <span className="metric-label">Active events</span>
            <span className="metric-value num">{counts.total}</span>
            <span className="small muted">Tracked in SQLite</span>
          </div>
          <div className="metric-tile amber">
            <span className="metric-label">Awaiting review</span>
            <span className="metric-value num">{counts.pending}</span>
            <span className="small muted">Frozen for faculty</span>
          </div>
          <div className="metric-tile green">
            <span className="metric-label">Approved plans</span>
            <span className="metric-value num">{counts.approved}</span>
            <span className="small muted">Locked snapshots</span>
          </div>
          <div className="metric-tile pink">
            <span className="metric-label">Total planned</span>
            <span className="metric-value num">
              {formatINR(counts.totalBudget)}
            </span>
            <span className="small muted">Across latest drafts</span>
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
            aria-label="Search events"
            placeholder="Search events or requirements..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="pill-filters" role="group" aria-label="Filter by status">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                className={`filter-pill${statusFilter === f.key ? ' active' : ''}`}
                onClick={() => setStatusFilter(f.key)}
                aria-pressed={statusFilter === f.key}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="panel muted">Loading events...</div>
      ) : events.length === 0 ? (
        <div className="empty-state">
          <h2>No events on the board yet</h2>
          <p>
            Create your first campus event or launch the fictional{' '}
            <strong>Campus Innovation Day</strong> walkthrough (₹20,000 ready to
            simulate and revise down to ₹12,000).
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
              Create event
            </Link>
          </div>
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="empty-state">
          <h2>No matching events</h2>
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
            const targetPath =
              role === 'faculty' &&
              ev.latest_plan_id &&
              ev.latest_status === 'pending'
                ? `/plans/${ev.latest_plan_id}/review`
                : `/events/${ev.id}`;
            const actionLabel =
              role === 'faculty' && ev.latest_status === 'pending'
                ? 'Review now'
                : 'Open cockpit';
            const displayBudget =
              ev.latest_budget_paise != null
                ? ev.latest_budget_paise
                : ev.budget_paise;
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
                    {ev.latest_version_number ? (
                      <div className="small muted mono">
                        v{ev.latest_version_number}
                      </div>
                    ) : (
                      <div className="small muted">Draft not started</div>
                    )}
                  </div>
                  <StatusBadge status={ev.latest_status} />
                </div>

                {ev.requirements && (
                  <p className="small muted" style={{ margin: 0 }}>
                    {ev.requirements}
                  </p>
                )}

                <div className="event-meta">
                  <div>
                    <span className="meta-label">Date</span>
                    <span className="meta-value">
                      {formatDate(ev.event_date)}
                    </span>
                  </div>
                  <div>
                    <span className="meta-label">Attendance</span>
                    <span className="meta-value num">{ev.attendance}</span>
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
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setPeekEventId(ev.id)}
                  >
                    Quick peek
                  </button>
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
