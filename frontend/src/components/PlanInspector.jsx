import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatINR, formatTimestamp, decisionLabel } from '../api/client';
import { StatusBadge } from './StatusBadge';

/**
 * Mirrors backend deterministic priority-based cut logic for instant slider preview.
 * Final persisted revision is ALWAYS recomputed authoritatively on the server.
 */
function simulateCuts(expenses, targetPaise) {
  const working = expenses.map((e, idx) => ({
    name: e.name,
    amount_paise: e.amount_paise,
    original: e.amount_paise,
    essential: Boolean(e.essential),
    priority: Number(e.priority || 3),
    min_amount_paise: Number(e.min_amount_paise || 0),
    idx,
  }));

  const oldTotal = working.reduce((s, x) => s + x.original, 0);
  const essentialTotal = working
    .filter((x) => x.essential)
    .reduce((s, x) => s + x.original, 0);

  if (essentialTotal > targetPaise) {
    return {
      feasible: false,
      reason: 'essentials',
      shortfallPaise: essentialTotal - targetPaise,
      essentialTotal,
      oldTotal,
      newTotal: oldTotal,
      items: working,
    };
  }

  let excess = Math.max(0, oldTotal - targetPaise);
  if (excess > 0) {
    const optionalIdx = working
      .map((_, i) => i)
      .filter((i) => !working[i].essential)
      .sort((a, b) => {
        if (working[b].priority !== working[a].priority) {
          return working[b].priority - working[a].priority;
        }
        const redA = Math.max(0, working[a].amount_paise - working[a].min_amount_paise);
        const redB = Math.max(0, working[b].amount_paise - working[b].min_amount_paise);
        if (redB !== redA) return redB - redA;
        return a - b;
      });

    for (const i of optionalIdx) {
      if (excess <= 0) break;
      const item = working[i];
      const reducible = Math.max(0, item.amount_paise - item.min_amount_paise);
      if (reducible <= 0) continue;
      const cut = Math.min(excess, reducible);
      item.amount_paise -= cut;
      excess -= cut;
    }
  }

  if (excess > 0) {
    return {
      feasible: false,
      reason: 'minimums',
      shortfallPaise: excess,
      essentialTotal,
      oldTotal,
      newTotal: working.reduce((s, x) => s + x.amount_paise, 0),
      items: working,
    };
  }

  return {
    feasible: true,
    shortfallPaise: 0,
    essentialTotal,
    oldTotal,
    newTotal: working.reduce((s, x) => s + x.amount_paise, 0),
    items: working,
  };
}

export default function PlanInspector({
  event,
  plan,
  onSelectVersion,
  onApplySimulatedRevision,
  busyApplying,
}) {
  const [tab, setTab] = useState('sim');
  const maxRupees = Math.max(1000, Math.round((plan.total_paise || plan.budget_paise || 2000000) / 100));
  const [simRupees, setSimRupees] = useState(() =>
    Math.min(maxRupees, Math.max(0, Math.round(plan.budget_paise / 100)))
  );

  useEffect(() => {
    const nextMax = Math.max(
      1000,
      Math.round((plan.total_paise || plan.budget_paise || 2000000) / 100)
    );
    setSimRupees(Math.min(nextMax, Math.max(0, Math.round(plan.budget_paise / 100))));
  }, [plan.id, plan.budget_paise, plan.total_paise]);

  const sim = useMemo(
    () => simulateCuts(plan.expenses, simRupees * 100),
    [plan.expenses, simRupees]
  );

  const thumbIndex = tab === 'sim' ? 0 : tab === 'history' ? 1 : 2;

  return (
    <aside className="inspector-panel" aria-label="Interactive plan inspector">
      <div className="inspector-tabs" role="tablist" aria-label="Inspector tabs">
        <div
          className="inspector-thumb"
          style={{ transform: `translateX(${thumbIndex * 100}%)` }}
          aria-hidden="true"
        />
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'sim'}
          className={`inspector-tab${tab === 'sim' ? ' active' : ''}`}
          onClick={() => setTab('sim')}
        >
          Simulator
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          className={`inspector-tab${tab === 'history' ? ' active' : ''}`}
          onClick={() => setTab('history')}
        >
          History
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'checks'}
          className={`inspector-tab${tab === 'checks' ? ' active' : ''}`}
          onClick={() => setTab('checks')}
        >
          Checks
        </button>
      </div>

      {tab === 'sim' && (
        <div className="tab-panel-slide" key="sim">
          <div className="metric-label">Live budget cut simulator</div>
          <p className="small muted" style={{ margin: '4px 0 8px' }}>
            Drag to test a funding cut against <span className="mono">v{plan.version_number}</span>.
          </p>

          <div className="sim-readout">
            <div>
              <div className="metric-label">Simulated limit</div>
              <div
                className="sim-big num"
                style={{
                  color: sim.feasible ? 'var(--approved-fg)' : 'var(--changes-fg)',
                }}
              >
                {formatINR(simRupees * 100)}
              </div>
            </div>
            <span
              className={`badge ${sim.feasible ? 'badge-approved' : 'badge-changes_requested'}`}
            >
              {sim.feasible ? 'Feasible' : `Short ${formatINR(sim.shortfallPaise)}`}
            </span>
          </div>

          <input
            type="range"
            className="sim-slider"
            aria-label="Simulate revised budget limit in rupees"
            min={0}
            max={maxRupees}
            step={500}
            value={simRupees}
            onChange={(e) => setSimRupees(Number(e.target.value))}
          />

          <div
            className="action-row"
            style={{ justifyContent: 'space-between', marginBottom: 12 }}
          >
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSimRupees(Math.round(sim.essentialTotal / 100))}
            >
              Essentials floor ({formatINR(sim.essentialTotal)})
            </button>
            {maxRupees >= 12000 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSimRupees(12000)}
              >
                ₹12k
              </button>
            )}
          </div>

          {!sim.feasible ? (
            <div className="notice notice-error" style={{ fontSize: 12.5 }}>
              <strong>
                {sim.reason === 'essentials'
                  ? 'Essentials exceed limit'
                  : 'Minimum bounds prevent fit'}
              </strong>
              Shortfall of {formatINR(sim.shortfallPaise)}. Raise the slider or
              edit essential flags first.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
              {sim.items.map((item) => {
                const delta = item.amount_paise - item.original;
                return (
                  <div
                    key={item.idx}
                    className={`sim-item${delta < 0 ? ' cut' : ''}`}
                  >
                    <span>
                      <strong>{item.name}</strong>
                      {item.essential && (
                        <span className="small muted"> (locked)</span>
                      )}
                    </span>
                    <span className="num">
                      {formatINR(item.amount_paise)}
                      {delta < 0 && (
                        <span
                          className="small"
                          style={{ color: 'var(--pending-fg)', marginLeft: 5 }}
                        >
                          {formatINR(delta)}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <button
            type="button"
            className="btn btn-amber"
            style={{ width: '100%' }}
            disabled={!sim.feasible || busyApplying || plan.expenses.length === 0}
            onClick={() => onApplySimulatedRevision(simRupees * 100)}
          >
            {busyApplying
              ? 'Creating draft...'
              : `Create draft at ${formatINR(simRupees * 100)}`}
          </button>
        </div>
      )}

      {tab === 'history' && (
        <div className="tab-panel-slide" key="history">
          <div className="metric-label" style={{ marginBottom: 8 }}>
            Version lineage
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginBottom: 16 }}>
            {event.versions.map((ver) => (
              <button
                key={ver.id}
                type="button"
                className={`lineage-item${ver.id === plan.id ? ' active' : ''}`}
                onClick={() => onSelectVersion(ver.id)}
              >
                <div>
                  <span className="mono" style={{ fontWeight: 700 }}>
                    v{ver.version_number}
                  </span>{' '}
                  <span className="num muted">{formatINR(ver.budget_paise)}</span>
                </div>
                <StatusBadge status={ver.status} />
              </button>
            ))}
          </div>

          {event.versions.length >= 2 && (
            <Link
              to={`/events/${event.id}/compare`}
              className="btn btn-secondary btn-sm"
              style={{ width: '100%', marginBottom: 16 }}
            >
              Compare any two versions
            </Link>
          )}

          <div className="metric-label" style={{ marginBottom: 8 }}>
            Reviews on <span className="mono">v{plan.version_number}</span>
          </div>
          {plan.reviews.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>
              No review actions recorded on this version yet.
            </p>
          ) : (
            <div className="review-list">
              {plan.reviews.map((r) => (
                <div key={r.id} className={`review-entry ${r.decision}`}>
                  <div className="review-meta">
                    <strong>{decisionLabel(r.decision)}</strong>
                    <span className="small muted">
                      {formatTimestamp(r.created_at)}
                    </span>
                  </div>
                  {r.comment && <div className="small">{r.comment}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'checks' && (
        <div className="tab-panel-slide" key="checks">
          <div className="metric-label" style={{ marginBottom: 8 }}>
            Readiness checklist
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="sim-item">
              <span>Within budget limit</span>
              <span
                className={`badge ${
                  plan.remaining_paise >= 0
                    ? 'badge-approved'
                    : 'badge-changes_requested'
                }`}
              >
                {plan.remaining_paise >= 0 ? 'Pass' : 'Over'}
              </span>
            </div>
            <div className="sim-item">
              <span>Has expenses</span>
              <span
                className={`badge ${
                  plan.expenses.length > 0 ? 'badge-approved' : 'badge-pending'
                }`}
              >
                {plan.expenses.length}
              </span>
            </div>
            <div className="sim-item">
              <span>Tasks scheduled</span>
              <span
                className={`badge ${
                  plan.tasks.length > 0 ? 'badge-approved' : 'badge-pending'
                }`}
              >
                {plan.tasks.length}
              </span>
            </div>
            <div className="sim-item">
              <span>Submission feasible</span>
              <span
                className={`badge ${
                  plan.feasible ? 'badge-approved' : 'badge-changes_requested'
                }`}
              >
                {plan.feasible ? 'Ready' : 'Blocked'}
              </span>
            </div>
          </div>

          {plan.warnings?.length > 0 && (
            <div className="notice notice-warning" style={{ marginTop: 14, fontSize: 12.5 }}>
              <strong>Warnings</strong>
              <ul>
                {plan.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
