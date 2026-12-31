import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { api, formatDate, formatINR } from '../api/client';
import { ModeBadge, StatusBadge } from './StatusBadge';
import BudgetBar from './BudgetBar';

export default function EventQuickPeek({ eventId, onClose }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!eventId) return;
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [eventId, onClose]);

  useEffect(() => {
    if (!eventId) return;
    let active = true;
    setLoading(true);
    setError('');
    api
      .getEvent(eventId)
      .then((data) => {
        if (active) setDetail(data);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load event preview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId]);

  if (!eventId) return null;

  const plan = detail?.latest_plan || null;

  return createPortal(
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Event quick peek"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-sheet">
        <div className="panel-head" style={{ marginBottom: 0 }}>
          <div>
            <div className="metric-label">Quick peek panel</div>
            <h2 className="page-title" style={{ fontSize: 24, marginTop: 2 }}>
              {detail ? detail.title : 'Loading...'}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
          >
            Close
          </button>
        </div>

        {loading && <div className="muted">Loading live snapshot...</div>}
        {error && <div className="notice notice-error">{error}</div>}

        {detail && !loading && (
          <>
            <div className="action-row">
              {plan && <StatusBadge status={plan.status} />}
              {plan && <ModeBadge mode={plan.generation_mode} />}
              <span className="small muted mono">
                {detail.versions.length} version{detail.versions.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="event-meta">
              <div>
                <span className="meta-label">Date</span>
                <span className="meta-value">{formatDate(detail.event_date)}</span>
              </div>
              <div>
                <span className="meta-label">Attendance</span>
                <span className="meta-value num">{detail.attendance}</span>
              </div>
              <div>
                <span className="meta-label">Budget</span>
                <span className="meta-value num">
                  {formatINR(plan ? plan.budget_paise : detail.budget_paise)}
                </span>
              </div>
            </div>

            {plan ? (
              <>
                <BudgetBar
                  budgetPaise={plan.budget_paise}
                  essentialPaise={plan.essential_total_paise}
                  totalPaise={plan.total_paise}
                />

                <div>
                  <h3 className="panel-title" style={{ marginBottom: 8 }}>
                    Expenses (<span className="mono">v{plan.version_number}</span>)
                  </h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {plan.expenses.map((e) => (
                      <div key={e.id} className="sim-item">
                        <span>
                          <strong>{e.name}</strong>{' '}
                          {e.essential && (
                            <span className="small muted">· Essential</span>
                          )}
                        </span>
                        <span className="num">{formatINR(e.amount_paise)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="panel-title" style={{ marginBottom: 8 }}>
                    Tasks ({plan.tasks.filter((t) => t.completed).length}/
                    {plan.tasks.length} done)
                  </h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {plan.tasks.length === 0 ? (
                      <span className="small muted">No tasks scheduled yet.</span>
                    ) : (
                      plan.tasks.map((t) => (
                        <div key={t.id} className="sim-item">
                          <span className={t.completed ? 'task-done' : ''}>
                            {t.title}
                          </span>
                          <span className="small muted num">
                            {formatDate(t.due_date)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="drawer-footer">
                  <div className="action-row">
                    <Link
                      to={`/events/${detail.id}`}
                      className="btn btn-primary btn-sm"
                      onClick={onClose}
                    >
                      Open full plan
                    </Link>
                    <Link
                      to={`/plans/${plan.id}/revise`}
                      className="btn btn-amber btn-sm"
                      onClick={onClose}
                    >
                      Revise budget
                    </Link>
                    {detail.versions.length >= 2 && (
                      <Link
                        to={`/events/${detail.id}/compare`}
                        className="btn btn-secondary btn-sm"
                        onClick={onClose}
                      >
                        Compare
                      </Link>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="notice notice-info">
                No plan draft created yet for this event.
                <div style={{ marginTop: 10 }}>
                  <Link
                    to={`/events/${detail.id}`}
                    className="btn btn-primary btn-sm"
                    onClick={onClose}
                  >
                    Start planning
                  </Link>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
