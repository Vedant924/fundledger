import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, formatDate, formatINR } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import Notice from '../components/Notice';

export default function EventsPage({ role }) {
  const navigate = useNavigate();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadingDemo, setLoadingDemo] = useState(false);

  async function loadEvents() {
    setLoading(true);
    setError('');
    try {
      const data = await api.listEvents();
      setEvents(data);
    } catch (err) {
      setError(err.message || 'Could not load events.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadEvents();
  }, []);

  async function handleLoadDemo() {
    setLoadingDemo(true);
    setError('');
    try {
      const demo = await api.loadDemo();
      navigate(`/events/${demo.id}`);
    } catch (err) {
      setError(err.message || 'Could not load the example event.');
    } finally {
      setLoadingDemo(false);
    }
  }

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
        <Notice tone="error" title="Could not load events">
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
      ) : (
        <div className="event-grid">
          {events.map((ev) => {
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
                    Edit details
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
