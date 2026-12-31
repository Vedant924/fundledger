import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  api,
  formatINR,
  parseRupeesToPaise,
} from '../api/client';
import Notice from '../components/Notice';
import BudgetBar from '../components/BudgetBar';
import { StatusBadge } from '../components/StatusBadge';

export default function RevisionPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [sourcePlan, setSourcePlan] = useState(null);
  const [newBudgetRupees, setNewBudgetRupees] = useState('12000');
  const [reason, setReason] = useState('Funding reduced');
  const [revisionResult, setRevisionResult] = useState(null);
  const [shortfallError, setShortfallError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const plan = await api.getPlan(id);
        if (!active) return;
        setSourcePlan(plan);
        const suggested =
          plan.budget_paise === 2000000
            ? '12000'
            : String(Math.max(0, Math.floor((plan.budget_paise * 0.6) / 100)));
        setNewBudgetRupees(suggested);
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Could not load source plan version.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [id]);

  async function handleProposeRevision(e) {
    e.preventDefault();
    setError('');
    setShortfallError(null);
    setRevisionResult(null);

    const paise = parseRupeesToPaise(newBudgetRupees);
    if (paise === null || paise < 0) {
      setError('Enter a valid non-negative revised budget limit in rupees.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await api.revisePlan(id, {
        budget_paise: paise,
        reason: reason.trim(),
      });
      setRevisionResult(result);
    } catch (err) {
      if (err.payload?.reason_code) {
        setShortfallError(err.payload);
      } else {
        setError(err.message || 'Could not propose budget revision.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="panel muted">Loading version details...</div>;
  }

  if (!sourcePlan) {
    return (
      <div>
        <Link to="/" className="breadcrumb">
          Back to events
        </Link>
        <Notice tone="error" title="Plan not found">
          {error || 'Could not load source plan.'}
        </Notice>
      </div>
    );
  }

  return (
    <div>
      <Link
        to={`/events/${sourcePlan.event_id}?plan=${sourcePlan.id}`}
        className="breadcrumb"
      >
        Back to {sourcePlan.event_title} (v{sourcePlan.version_number})
      </Link>

      <div className="page-head">
        <div>
          <h1 className="page-title">Revise budget</h1>
          <p className="page-subtitle">
            Test a lower funding limit against v{sourcePlan.version_number}.
            Essential items stay preserved; optional items are reduced
            deterministically from lowest priority first while respecting
            minimum bounds.
          </p>
        </div>
        <StatusBadge status={sourcePlan.status} />
      </div>

      <div className="ledger-strip">
        <div className="ledger-cell">
          <div className="ledger-label">Current budget (v{sourcePlan.version_number})</div>
          <div className="ledger-value num">
            {formatINR(sourcePlan.budget_paise)}
          </div>
        </div>
        <div className="ledger-cell">
          <div className="ledger-label">Current total</div>
          <div className="ledger-value num">
            {formatINR(sourcePlan.total_paise)}
          </div>
        </div>
        <div className="ledger-cell">
          <div className="ledger-label">Protected essentials</div>
          <div className="ledger-value num">
            {formatINR(sourcePlan.essential_total_paise)}
          </div>
        </div>
        <div className="ledger-cell">
          <div className="ledger-label">Optional spend</div>
          <div className="ledger-value num">
            {formatINR(sourcePlan.optional_total_paise)}
          </div>
        </div>
      </div>

      <BudgetBar
        budgetPaise={sourcePlan.budget_paise}
        essentialPaise={sourcePlan.essential_total_paise}
        totalPaise={sourcePlan.total_paise}
      />

      <form className="panel" onSubmit={handleProposeRevision}>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="new_budget_rupees">New budget limit (₹ INR)</label>
            <input
              id="new_budget_rupees"
              className="input num"
              inputMode="decimal"
              value={newBudgetRupees}
              onChange={(e) => setNewBudgetRupees(e.target.value)}
              required
            />
            <span className="field-hint">
              Try 12000 on the demo event to see the ₹8,000 reduction, or 7000
              to see the essential shortfall guard.
            </span>
          </div>
          <div className="field">
            <label htmlFor="revision_reason">Reason for revision</label>
            <input
              id="revision_reason"
              className="input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Department funding reduced"
            />
          </div>
        </div>

        <div className="action-row" style={{ marginTop: 16 }}>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting}
          >
            {submitting ? 'Calculating revision...' : 'Propose revision'}
          </button>
          <Link
            to={`/events/${sourcePlan.event_id}?plan=${sourcePlan.id}`}
            className="btn btn-secondary"
          >
            Keep original v{sourcePlan.version_number}
          </Link>
        </div>
      </form>

      {error && (
        <Notice tone="error" title="Revision failed">
          {error}
        </Notice>
      )}

      {shortfallError && (
        <Notice tone="error" title="Revised budget is not feasible">
          <p style={{ margin: '0 0 8px' }}>{shortfallError.message}</p>
          <div className="small num" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px' }}>
            <span>New limit: {formatINR(shortfallError.new_budget_paise)}</span>
            <span>Protected essentials: {formatINR(shortfallError.essential_total_paise)}</span>
            <span>Minimum feasible total: {formatINR(shortfallError.minimum_total_paise)}</span>
            <span style={{ whiteSpace: 'nowrap' }}>
              Shortfall: <strong>{formatINR(shortfallError.shortfall_paise)}</strong>
            </span>
          </div>
          <p className="small" style={{ margin: '8px 0 0' }}>
            Original version v{sourcePlan.version_number} was kept unchanged.
          </p>
        </Notice>
      )}

      {revisionResult && (
        <div className="panel">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">
                Draft v{revisionResult.plan.version_number} created — compare
                changes
              </h2>
              <p className="panel-note">{revisionResult.note}</p>
            </div>
            <span className="badge badge-approved num">
              Saved {formatINR(revisionResult.savings_paise)}
            </span>
          </div>

          <div className="ledger-strip">
            <div className="ledger-cell">
              <div className="ledger-label">Old budget</div>
              <div className="ledger-value num">
                {formatINR(revisionResult.old_budget_paise)}
              </div>
            </div>
            <div className="ledger-cell">
              <div className="ledger-label">New budget</div>
              <div className="ledger-value num">
                {formatINR(revisionResult.new_budget_paise)}
              </div>
            </div>
            <div className="ledger-cell">
              <div className="ledger-label">Total savings</div>
              <div className="ledger-value num good">
                {formatINR(revisionResult.savings_paise)}
              </div>
            </div>
            <div className="ledger-cell">
              <div className="ledger-label">New remaining</div>
              <div className="ledger-value num good">
                {formatINR(revisionResult.plan.remaining_paise)}
              </div>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="center">Type</th>
                  <th className="center">Priority</th>
                  <th className="right">Original</th>
                  <th className="right">Revised</th>
                  <th className="right">Change</th>
                  <th>Explanation</th>
                </tr>
              </thead>
              <tbody>
                {revisionResult.diffs.map((d, idx) => (
                  <tr
                    key={idx}
                    className={d.delta_paise < 0 ? 'row-diff-cut' : undefined}
                  >
                    <td>
                      <strong>{d.name}</strong>
                    </td>
                    <td className="center">
                      {d.essential ? (
                        <span className="badge badge-essential">Essential</span>
                      ) : (
                        <span className="small muted">Optional</span>
                      )}
                    </td>
                    <td className="center num">{d.priority}</td>
                    <td className="right num">
                      {formatINR(d.old_amount_paise)}
                    </td>
                    <td className="right num">
                      <strong>{formatINR(d.new_amount_paise)}</strong>
                    </td>
                    <td
                      className={`right num${d.delta_paise < 0 ? ' delta-neg' : ''}`}
                    >
                      {d.delta_paise === 0 ? '—' : formatINR(d.delta_paise)}
                    </td>
                    <td className="small">{d.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="action-row" style={{ marginTop: 18 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                navigate(
                  `/events/${sourcePlan.event_id}?plan=${revisionResult.plan.id}`
                )
              }
            >
              Accept and open draft v{revisionResult.plan.version_number}
            </button>
            <Link
              to={`/events/${sourcePlan.event_id}?plan=${sourcePlan.id}`}
              className="btn btn-secondary"
            >
              Return to original v{sourcePlan.version_number}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
