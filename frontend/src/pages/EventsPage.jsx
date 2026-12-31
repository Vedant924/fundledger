import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, formatDate, formatINR } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import Notice from '../components/Notice';
import ConfirmModal from '../components/ConfirmModal';

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Draft' },
  { key: 'pending', label: 'Pending' },
  { key: 'changes_requested', label: 'Changes requested' },
  { key: 'approved', label: 'Approved' },
];

export default function EventsPage({ role, onEventsChanged }) {
  const navigate = useNavigate();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadingDemo, setLoadingDemo] = useState(false);

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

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
      navigate(`/events/${demo.id}`);
    } catch (err) {
      setError(err.message || 'Could not load the example event.');
    } finally {
      setLoadingDemo(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      await api.deleteEvent(deleteTarget.id);
      setDeleteTarget(null);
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
      <div className="page-head">
        <div>
          <h1 className="page-title">Campus events</h1>
          <p className="page-subtitle">
            Turn an event request into an exact budget and task plan, revise it
            when funding drops, and record a version-specific faculty decision.
          </p>
        </div>
        <div className="action-row">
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
        <>
          <div className="ledger-strip">
            <div className="ledger-cell">
              <div className="ledger-label">Active events</div>
              <div className="ledger-value num">{counts.total}</div>
            </div>
            <div className="ledger-cell">
              <div className="ledger-label">Awaiting review</div>
              <div className="ledger-value num">{counts.pending}</div>
            </div>
            <div className="ledger-cell">
              <div className="ledger-label">Approved plans</div>
              <div className="ledger-value num good">{counts.approved}</div>
            </div>
            <div className="ledger-cell">
              <div className="ledger-label">Total planned budget</div>
              <div className="ledger-value num">
                {formatINR(counts.totalBudget)}
              </div>
            </div>
          </div>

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
        </>
      )}

      {loading ? (
        <div className="panel muted">Loading events...</div>
      ) : events.length === 0 ? (
        <div className="empty-state">
          <h2>No events yet</h2>
          <p>
            Create your first campus event or load the fictional{' '}
            <strong>Campus Innovation Day</strong> example (₹20,000 initial
            budget ready to revise to ₹12,000).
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
          <p>Try clearing the search query or switching the status filter.</p>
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
                ? 'Review version'
                : 'Open plan';
            const displayBudget =
              ev.latest_budget_paise != null
                ? ev.latest_budget_paise
                : ev.budget_paise;

            return (
              <article key={ev.id} className="event-card">
                <div className="event-card-head">
                  <div>
                    <h2 className="event-card-title">{ev.title}</h2>
                    {ev.latest_version_number ? (
                      <div className="small muted num">
                        Version v{ev.latest_version_number}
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
                  <Link
                    to={`/events/${ev.id}/edit`}
                    className="btn btn-secondary btn-sm"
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
