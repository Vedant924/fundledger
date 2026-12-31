import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  api,
  decisionLabel,
  formatDate,
  formatINR,
  formatTimestamp,
} from '../api/client';
import Notice from '../components/Notice';
import BudgetBar from '../components/BudgetBar';
import { ModeBadge, StatusBadge } from '../components/StatusBadge';

export default function ReviewPage({ role, onRoleChange }) {
  const { id } = useParams();
  const navigate = useNavigate();

  const [plan, setPlan] = useState(null);
  const [comment, setComment] = useState('');
  const [commentError, setCommentError] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function loadPlan() {
    setLoading(true);
    setError('');
    try {
      const data = await api.getPlan(id);
      setPlan(data);
    } catch (err) {
      setError(err.message || 'Could not load plan version for review.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPlan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function handleDecision(decision) {
    setError('');
    setCommentError('');
    setSuccess('');
    if (decision === 'changes_requested' && !comment.trim()) {
      const msg = 'Add a short comment explaining what needs to change.';
      setCommentError(msg);
      setError(msg);
      return;
    }
    setSubmitting(decision);
    try {
      const res = await api.submitReview(plan.id, {
        decision,
        comment: comment.trim(),
      });
      setPlan(res.plan);
      setComment('');
      if (decision === 'approved') {
        navigate(`/plans/${plan.id}/approved`);
      } else {
        setSuccess(
          `Recorded decision: ${decisionLabel(decision)} on v${plan.version_number}.`
        );
      }
    } catch (err) {
      setError(err.message || 'Could not record review decision.');
    } finally {
      setSubmitting('');
    }
  }

  async function handleCreateNewDraft() {
    setError('');
    setSubmitting('draft');
    try {
      const rev = await api.revisePlan(plan.id, {
        budget_paise: plan.budget_paise,
        reason: `Addressing review feedback from v${plan.version_number}`,
        clone_only: true,
      });
      navigate(`/events/${plan.event_id}?plan=${rev.plan.id}`);
    } catch (err) {
      setError(err.message || 'Could not create a new draft.');
    } finally {
      setSubmitting('');
    }
  }

  if (loading) {
    return <div className="panel muted">Loading review snapshot...</div>;
  }

  if (!plan) {
    return (
      <div>
        <Link to="/" className="breadcrumb">
          Back to events
        </Link>
        <Notice tone="error" title="Plan version not found">
          {error || 'Could not load this version.'}
        </Notice>
      </div>
    );
  }

  const canReview = plan.status === 'pending' && plan.is_latest;

  return (
    <div>
      <Link
        to={`/events/${plan.event_id}?plan=${plan.id}`}
        className="breadcrumb"
      >
        Back to {plan.event_title}
      </Link>

      <div className="page-head">
        <div>
          <h1 className="page-title">
            Faculty review — {plan.event_title} (v{plan.version_number})
          </h1>
          <p className="page-subtitle">
            Reviewing exact frozen snapshot for {formatDate(plan.event_date)} ·{' '}
            {plan.event_attendance} attendees. Decisions apply only to v
            {plan.version_number}.
          </p>
        </div>
        <div className="action-row">
          <ModeBadge mode={plan.generation_mode} />
          <StatusBadge status={plan.status} />
        </div>
      </div>

      {error && (
        <Notice tone="error" title="Review action blocked">
          {error}
        </Notice>
      )}
      {success && (
        <Notice tone="success" title="Decision recorded">
          {success}
        </Notice>
      )}

      {!plan.is_latest && (
        <Notice tone="info" title="Superseded version">
          A newer version exists for this event. This review view is read-only
          history.
        </Notice>
      )}

      <div className="ledger-strip">
        <div className="ledger-cell">
          <div className="ledger-label">Version budget</div>
          <div className="ledger-value num">{formatINR(plan.budget_paise)}</div>
        </div>
        <div className="ledger-cell">
          <div className="ledger-label">Planned total</div>
          <div className="ledger-value num">{formatINR(plan.total_paise)}</div>
        </div>
        <div className="ledger-cell">
          <div className="ledger-label">Essentials</div>
          <div className="ledger-value num">
            {formatINR(plan.essential_total_paise)}
          </div>
        </div>
        <div className="ledger-cell">
          <div className="ledger-label">Remaining</div>
          <div
            className={`ledger-value num${
              plan.remaining_paise < 0 ? ' over' : ' good'
            }`}
          >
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
        <h2 className="panel-title">Plan summary</h2>
        <p className="muted" style={{ marginBottom: 0 }}>
          {plan.summary || 'No summary provided.'}
        </p>
      </div>

      <div className="panel">
        <h2 className="panel-title" style={{ marginBottom: 12 }}>
          Expenses (v{plan.version_number})
        </h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="center">Type</th>
                <th className="center">Priority</th>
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
                  <td className="center num">{e.priority}</td>
                  <td className="right num">{formatINR(e.amount_paise)}</td>
                  <td className="small">{e.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <h2 className="panel-title" style={{ marginBottom: 12 }}>
          Preparation tasks
        </h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Task</th>
                <th>Owner role</th>
                <th>Due date</th>
              </tr>
            </thead>
            <tbody>
              {plan.tasks.length === 0 ? (
                <tr>
                  <td colSpan={3} className="muted">
                    No tasks listed.
                  </td>
                </tr>
              ) : (
                plan.tasks.map((t) => (
                  <tr key={t.id}>
                    <td>{t.title}</td>
                    <td>{t.owner_role}</td>
                    <td className="num">{formatDate(t.due_date)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {canReview && (
        <div className="panel">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Faculty decision (demo role)</h2>
              <p className="panel-note">
                Approval is allowed only for feasible plans. Requesting changes
                requires a comment.
              </p>
            </div>
            {role !== 'faculty' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onRoleChange('faculty')}
              >
                Switch to faculty reviewer role
              </button>
            )}
          </div>

          <div className="field">
            <label htmlFor="review_comment">Review comment</label>
            <textarea
              id="review_comment"
              className={`textarea${commentError ? ' input-error' : ''}`}
              value={comment}
              onChange={(e) => {
                setComment(e.target.value);
                if (commentError) setCommentError('');
              }}
              placeholder="Required when requesting changes. Optional when approving."
            />
            {commentError && <span className="field-error">{commentError}</span>}
          </div>

          <div className="action-row" style={{ marginTop: 14 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleDecision('approved')}
              disabled={Boolean(submitting) || !plan.feasible}
            >
              {submitting === 'approved' ? 'Approving...' : 'Approve plan'}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => handleDecision('changes_requested')}
              disabled={Boolean(submitting)}
            >
              {submitting === 'changes_requested'
                ? 'Sending...'
                : 'Request changes'}
            </button>
          </div>
        </div>
      )}

      {plan.status === 'changes_requested' && plan.is_latest && (
        <div className="panel">
          <h2 className="panel-title">Next step for student organizer</h2>
          <p className="panel-note" style={{ marginBottom: 12 }}>
            Revise this version to a lower budget or create a new editable draft
            addressing the feedback above.
          </p>
          <div className="action-row">
            <Link
              to={`/plans/${plan.id}/revise`}
              className="btn btn-primary btn-sm"
            >
              Propose budget revision
            </Link>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleCreateNewDraft}
              disabled={Boolean(submitting)}
            >
              {submitting === 'draft' ? 'Creating draft...' : 'Create new draft'}
            </button>
          </div>
        </div>
      )}

      {plan.status === 'approved' && (
        <div className="action-row" style={{ marginBottom: 18 }}>
          <Link
            to={`/plans/${plan.id}/approved`}
            className="btn btn-primary btn-sm"
          >
            Open approved view
          </Link>
        </div>
      )}

      <div className="panel">
        <h2 className="panel-title" style={{ marginBottom: 12 }}>
          Review history for v{plan.version_number}
        </h2>
        {plan.reviews.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>
            No review actions recorded on this version yet.
          </p>
        ) : (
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
        )}
      </div>
    </div>
  );
}
