import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatDate, formatINR } from '../api/client';
import RadialBudgetRing from '../components/RadialBudgetRing';
import { StatusBadge } from '../components/StatusBadge';
import Notice from '../components/Notice';
import { useToast } from '../components/ToastProvider';

const STATUS_META = [
  { key: 'approved', label: 'Approved', color: 'var(--approved-glow)' },
  { key: 'pending', label: 'Pending review', color: 'var(--pending-glow)' },
  { key: 'draft', label: 'Draft', color: 'var(--draft-glow)' },
  { key: 'changes_requested', label: 'Changes requested', color: 'var(--changes-glow)' },
  { key: 'unplanned', label: 'No plan yet', color: 'rgba(128,148,180,0.45)' },
];

export default function InsightsPage({ onEventsChanged }) {
  const { pushToast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingShowcase, setLoadingShowcase] = useState(false);
  const [error, setError] = useState('');

  async function loadInsights() {
    setLoading(true);
    setError('');
    try {
      const res = await api.getInsights();
      setData(res);
      if (onEventsChanged) onEventsChanged();
    } catch (err) {
      setError(err.message || 'Could not load portfolio insights.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInsights();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLoadShowcase() {
    setLoadingShowcase(true);
    try {
      const res = await api.loadShowcase();
      pushToast(
        res.created_count > 0
          ? `Loaded ${res.created_count} showcase event(s)`
          : 'Showcase portfolio already loaded',
        'success'
      );
      await loadInsights();
    } catch (err) {
      setError(err.message || 'Could not load showcase portfolio.');
    } finally {
      setLoadingShowcase(false);
    }
  }

  if (loading) {
    return <div className="panel muted">Computing portfolio analytics...</div>;
  }

  if (!data) {
    return (
      <Notice tone="error" title="Insights unavailable">
        {error || 'Could not load portfolio metrics.'}
      </Notice>
    );
  }

  const maxEventBudget = Math.max(
    1,
    ...data.events.map((e) => Math.max(e.budget_paise, e.total_paise))
  );

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">Portfolio insights</h1>
          <p className="page-subtitle">
            Live cross-event budget health, savings unlocked by deterministic
            revisions, and execution readiness pulled directly from SQLite.
          </p>
        </div>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-amber btn-sm"
            onClick={handleLoadShowcase}
            disabled={loadingShowcase}
          >
            {loadingShowcase ? 'Loading...' : 'Load 3-event showcase'}
          </button>
          <Link to="/" className="btn btn-secondary btn-sm">
            Back to events
          </Link>
        </div>
      </div>

      {error && (
        <Notice tone="error" title="Action failed">
          {error}
        </Notice>
      )}

      <div className="hero-metrics" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', marginBottom: 20 }}>
        <div className="metric-tile blue">
          <span className="metric-label">Total planned spend</span>
          <span className="metric-value num">{formatINR(data.total_planned_paise)}</span>
          <span className="small muted">Budget cap {formatINR(data.total_budget_paise)}</span>
        </div>
        <div className="metric-tile green">
          <span className="metric-label">Saved via revisions</span>
          <span className="metric-value num">{formatINR(data.total_saved_via_revisions_paise)}</span>
          <span className="small muted">Across {data.total_versions} version(s)</span>
        </div>
        <div className="metric-tile amber">
          <span className="metric-label">Task execution</span>
          <span className="metric-value num">{data.task_completion_pct}%</span>
          <span className="small muted">{data.tasks_completed} / {data.tasks_total} tasks done</span>
        </div>
        <div className="metric-tile pink">
          <span className="metric-label">Protected essentials</span>
          <span className="metric-value num">{formatINR(data.total_essential_paise)}</span>
          <span className="small muted">Never auto-reduced</span>
        </div>
      </div>

      <div className="insights-grid">
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
          <div style={{ width: '100%' }}>
            <h2 className="panel-title">Allocation split</h2>
            <p className="panel-note">Essentials vs optional vs buffer across latest versions</p>
          </div>
          <RadialBudgetRing
            budgetPaise={data.total_budget_paise}
            essentialPaise={data.total_essential_paise}
            optionalPaise={data.total_optional_paise}
            size={200}
            stroke={18}
            label="Portfolio used"
          />
          <div className="alloc-legend num" style={{ justifyContent: 'center' }}>
            <span>
              <span className="alloc-dot" style={{ background: 'var(--essential-dot)' }} />
              Essentials {formatINR(data.total_essential_paise)}
            </span>
            <span>
              <span className="alloc-dot" style={{ background: 'var(--optional-dot)' }} />
              Optional {formatINR(data.total_optional_paise)}
            </span>
          </div>
        </div>

        <div className="panel">
          <h2 className="panel-title">Workflow status distribution</h2>
          <p className="panel-note" style={{ marginBottom: 18 }}>
            Breakdown of {data.total_events} campus event(s) by latest version state
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {STATUS_META.map((s) => {
              const count = data.status_counts[s.key] || 0;
              const pct = data.total_events > 0 ? Math.round((count / data.total_events) * 100) : 0;
              return (
                <div key={s.key}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 5 }}>
                    <span>{s.label}</span>
                    <span className="num muted">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${pct}%`, background: s.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="panel">
        <h2 className="panel-title" style={{ marginBottom: 4 }}>
          Event budget &amp; savings comparison
        </h2>
        <p className="panel-note" style={{ marginBottom: 16 }}>
          Click any event row to jump straight into its Spatial Cockpit.
        </p>
        {data.events.length === 0 ? (
          <p className="muted small">No events yet. Load the 3-event showcase above to explore live analytics.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {data.events.map((ev) => {
              const essW = (ev.essential_paise / maxEventBudget) * 100;
              const optW = (ev.optional_paise / maxEventBudget) * 100;
              return (
                <Link
                  key={ev.event_id}
                  to={`/events/${ev.event_id}`}
                  className="health-row"
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <strong>{ev.title}</strong>
                      <StatusBadge status={ev.status} />
                      <span className="small muted mono">{ev.version_count}v</span>
                    </div>
                    <div className="small num" style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                      <span>Planned: <strong>{formatINR(ev.total_paise)}</strong></span>
                      {ev.saved_paise > 0 && (
                        <span style={{ color: 'var(--approved-fg)', fontWeight: 600 }}>
                          Saved {formatINR(ev.saved_paise)}
                        </span>
                      )}
                      <span className="muted">{formatDate(ev.event_date)}</span>
                    </div>
                  </div>
                  <div className="alloc-track" style={{ margin: 0, height: 10 }}>
                    <div className="alloc-seg essential" style={{ width: `${essW}%` }} />
                    <div className="alloc-seg optional" style={{ width: `${optW}%` }} />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <div className="panel">
        <h2 className="panel-title" style={{ marginBottom: 4 }}>
          How CampusOps enforces trust
        </h2>
        <p className="panel-note" style={{ marginBottom: 16 }}>
          Deterministic architecture built for real club-to-faculty sign-off
        </p>
        <div className="pipeline-grid">
          <div className="pipeline-step">
            <span className="mono small muted">01</span>
            <strong>Structured request</strong>
            <span className="small muted">Event constraints stored as exact integer paise &amp; ISO dates.</span>
          </div>
          <div className="pipeline-step">
            <span className="mono small muted">02</span>
            <strong>Honest plan draft</strong>
            <span className="small muted">AI suggestions strictly validated or explicit manual/demo fallback.</span>
          </div>
          <div className="pipeline-step">
            <span className="mono small muted">03</span>
            <strong>Priority revision</strong>
            <span className="small muted">Optional cuts follow priority 5→1 &amp; min bounds; essentials locked.</span>
          </div>
          <div className="pipeline-step">
            <span className="mono small muted">04</span>
            <strong>Frozen audit review</strong>
            <span className="small muted">Submitted versions lock forever; edits spawn a new draft version.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
