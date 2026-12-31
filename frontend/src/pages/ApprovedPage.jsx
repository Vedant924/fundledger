import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  api,
  decisionLabel,
  exportPlanCsv,
  formatDate,
  formatINR,
  formatTimestamp,
} from '../api/client';
import Notice from '../components/Notice';
import BudgetBar from '../components/BudgetBar';
import { ModeBadge, StatusBadge } from '../components/StatusBadge';

export default function ApprovedPage() {
  const { id } = useParams();
  const [plan, setPlan] = useState(null);
  const [event, setEvent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const planData = await api.getPlan(id);
        const eventData = await api.getEvent(planData.event_id);
        if (!active) return;
        setPlan(planData);
        setEvent(eventData);
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Could not load approved plan.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [id]);

  async function handleToggleTask(task) {
    if (!plan) return;
    const nextVal = !task.completed;
    setPlan((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === task.id ? { ...t, completed: nextVal } : t
      ),
    }));
    try {
      await api.toggleTaskCompletion(plan.id, task.id, nextVal);
    } catch (err) {
      setPlan((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === task.id ? { ...t, completed: !nextVal } : t
        ),
      }));
      setError(err.message || 'Could not update task progress.');
    }
  }

  const taskProgress = useMemo(() => {
    if (!plan) return { total: 0, completed: 0, pct: 0 };
    const total = plan.tasks.length;
    const completed = plan.tasks.filter((t) => t.completed).length;
    return {
      total,
      completed,
      pct: total > 0 ? Math.round((completed / total) * 100) : 0,
    };
  }, [plan]);

  if (loading) {
    return <div className="panel muted">Loading approved plan...</div>;
  }

  if (!plan) {
    return (
      <div>
        <Link to="/" className="breadcrumb">
          Back to events
        </Link>
        <Notice tone="error" title="Plan not found">
          {error || 'Could not load this version.'}
        </Notice>
      </div>
    );
  }

  const approvalEntry = [...plan.reviews]
    .reverse()
    .find((r) => r.decision === 'approved');

  return (
    <div>
      <Link to={`/events/${plan.event_id}`} className="breadcrumb no-print">
        Back to {plan.event_title}
      </Link>

      <div className="page-head">
        <div>
          <h1 className="page-title">
            Approved plan — {plan.event_title} (v{plan.version_number})
          </h1>
          <p className="page-subtitle">
            {formatDate(plan.event_date)} · {plan.event_attendance} attendees
            {approvalEntry
              ? ` · Approved ${formatTimestamp(approvalEntry.created_at)}`
              : ''}
          </p>
        </div>
        <div className="action-row no-print">
          <ModeBadge mode={plan.generation_mode} />
          <StatusBadge status={plan.status} />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => exportPlanCsv(plan)}
          >
            Export CSV
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => window.print()}
          >
            Print / PDF memo
          </button>
        </div>
      </div>

      {error && (
        <Notice tone="error" title="Action failed">
          {error}
        </Notice>
      )}

      <Notice tone="success" title="Demo approval recorded">
        Version v{plan.version_number} budget is locked in this fictional demo.
        Task completion checkboxes remain interactive for execution tracking.
        This does not represent a real institutional faculty approval.
      </Notice>

      <div className="ledger-strip">
        <div className="ledger-cell">
          <div className="ledger-label">Approved budget</div>
          <div className="ledger-value num">{formatINR(plan.budget_paise)}</div>
        </div>
        <div className="ledger-cell">
          <div className="ledger-label">Final planned total</div>
          <div className="ledger-value num">{formatINR(plan.total_paise)}</div>
        </div>
        <div className="ledger-cell">
          <div className="ledger-label">Protected essentials</div>
          <div className="ledger-value num">
            {formatINR(plan.essential_total_paise)}
          </div>
        </div>
        <div className="ledger-cell">
          <div className="ledger-label">Remaining balance</div>
          <div className="ledger-value num good">
            {formatINR(plan.remaining_paise)}
          </div>
        </div>
      </div>

      <BudgetBar
        budgetPaise={plan.budget_paise}
        essentialPaise={plan.essential_total_paise}
        totalPaise={plan.total_paise}
      />

      <div className="panel">
        <h2 className="panel-title">Summary</h2>
        <p className="muted" style={{ marginBottom: 0 }}>
          {plan.summary || 'No summary provided.'}
        </p>
      </div>

      <div className="panel">
        <h2 className="panel-title" style={{ marginBottom: 12 }}>
          Approved expenses
        </h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="center">Type</th>
                <th className="right">Amount</th>
                <th>Rationale</th>
              </tr>
            </thead>
            <tbody>
              {plan.expenses.map((e) => (
                <tr key={e.id}>
                  <td>
                    <strong>{e.name}</strong>
                  </td>
                  <td className="center">
                    {e.essential ? (
                      <span className="badge badge-essential">Essential</span>
                    ) : (
                      <span className="small muted">Optional</span>
                    )}
                  </td>
                  <td className="right num">{formatINR(e.amount_paise)}</td>
                  <td className="small">{e.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Preparation tasks</h2>
          {taskProgress.total > 0 && (
            <span className="small num muted">
              {taskProgress.completed}/{taskProgress.total} completed ({taskProgress.pct}%)
            </span>
          )}
        </div>
        {taskProgress.total > 0 && (
          <div className="progress-row">
            <div className="progress-track" aria-hidden="true">
              <div
                className="progress-fill"
                style={{ width: `${taskProgress.pct}%` }}
              />
            </div>
          </div>
        )}
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th className="center">Done</th>
                <th>Task</th>
                <th>Owner role</th>
                <th>Due date</th>
              </tr>
            </thead>
            <tbody>
              {plan.tasks.length === 0 ? (
                <tr>
                  <td colSpan={4} className="muted">
                    No tasks scheduled.
                  </td>
                </tr>
              ) : (
                plan.tasks.map((t) => (
                  <tr key={t.id}>
                    <td className="center">
                      <input
                        type="checkbox"
                        aria-label={`Mark ${t.title} completed`}
                        checked={t.completed}
                        onChange={() => handleToggleTask(t)}
                      />
                    </td>
                    <td className={t.completed ? 'task-done' : ''}>{t.title}</td>
                    <td>{t.owner_role}</td>
                    <td className="num">{formatDate(t.due_date)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {plan.reviews.length > 0 && (
        <div className="panel">
          <h2 className="panel-title" style={{ marginBottom: 12 }}>
            Decision history (v{plan.version_number})
          </h2>
          <div className="review-list">
            {plan.reviews.map((r) => (
              <div key={r.id} className={`review-entry ${r.decision}`}>
                <div className="review-meta">
                  <strong>{decisionLabel(r.decision)}</strong>
                  <span className="muted">{formatTimestamp(r.created_at)}</span>
                </div>
                {r.comment && <div className="small">{r.comment}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {event && event.versions.length > 1 && (
        <div className="panel no-print">
          <div className="panel-head">
            <h2 className="panel-title">All versions</h2>
            <Link
              to={`/events/${event.id}/compare`}
              className="btn btn-secondary btn-sm"
            >
              Compare versions
            </Link>
          </div>
          <div className="action-row">
            {event.versions.map((v) => (
              <Link
                key={v.id}
                to={`/events/${event.id}?plan=${v.id}`}
                className="btn btn-secondary btn-sm num"
              >
                v{v.version_number} ({formatINR(v.budget_paise)}) —{' '}
                {v.status.replace('_', ' ')}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
