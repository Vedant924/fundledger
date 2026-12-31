import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, formatDate, formatINR } from '../api/client';
import Notice from '../components/Notice';
import { StatusBadge } from '../components/StatusBadge';

export default function ComparePage() {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const [event, setEvent] = useState(null);
  const [baseId, setBaseId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [comparison, setComparison] = useState(null);
  const [loading, setLoading] = useState(true);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const detail = await api.getEvent(id);
        if (!active) return;
        setEvent(detail);
        if (detail.versions.length >= 2) {
          const urlBase = searchParams.get('base');
          const urlTarget = searchParams.get('target');
          const defaultBase =
            urlBase && detail.versions.some((v) => String(v.id) === urlBase)
              ? urlBase
              : String(detail.versions[0].id);
          const defaultTarget =
            urlTarget && detail.versions.some((v) => String(v.id) === urlTarget)
              ? urlTarget
              : String(detail.versions[detail.versions.length - 1].id);
          setBaseId(defaultBase);
          setTargetId(defaultTarget);
        }
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Could not load event versions.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!baseId || !targetId) return;
    let active = true;
    async function runCompare() {
      setComparing(true);
      setError('');
      try {
        const data = await api.comparePlans(baseId, targetId);
        if (!active) return;
        setComparison(data);
        setSearchParams({ base: baseId, target: targetId }, { replace: true });
      } catch (err) {
        if (!active) return;
        setError(err.message || 'Could not compare selected versions.');
      } finally {
        if (active) setComparing(false);
      }
    }
    runCompare();
    return () => {
      active = false;
    };
  }, [baseId, targetId, setSearchParams]);

  if (loading) {
    return <div className="panel muted">Loading version history...</div>;
  }

  if (!event) {
    return (
      <div>
        <Link to="/" className="breadcrumb">
          Back to events
        </Link>
        <Notice tone="error" title="Event unavailable">
          {error || 'Could not load event.'}
        </Notice>
      </div>
    );
  }

  return (
    <div>
      <Link to={`/events/${event.id}`} className="breadcrumb">
        Back to {event.title}
      </Link>

      <div className="page-head">
        <div>
          <h1 className="page-title">Compare versions</h1>
          <p className="page-subtitle">
            Inspect exact expense and task changes between any two saved
            versions of {event.title}.
          </p>
        </div>
      </div>

      {event.versions.length < 2 ? (
        <div className="empty-state">
          <h2>Need at least two versions to compare</h2>
          <p>
            Revise this event&apos;s budget or create a new draft version to see
            side-by-side diffs here.
          </p>
          <Link to={`/events/${event.id}`} className="btn btn-primary">
            Return to plan
          </Link>
        </div>
      ) : (
        <>
          <div className="panel">
            <div className="form-grid">
              <div className="field">
                <label htmlFor="compare_base">Base version</label>
                <select
                  id="compare_base"
                  className="select"
                  value={baseId}
                  onChange={(e) => setBaseId(e.target.value)}
                >
                  {event.versions.map((v) => (
                    <option key={v.id} value={String(v.id)}>
                      v{v.version_number} — {formatINR(v.budget_paise)} ({v.status.replace('_', ' ')})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="compare_target">Target version</label>
                <select
                  id="compare_target"
                  className="select"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                >
                  {event.versions.map((v) => (
                    <option key={v.id} value={String(v.id)}>
                      v{v.version_number} — {formatINR(v.budget_paise)} ({v.status.replace('_', ' ')})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {error && (
            <Notice tone="error" title="Comparison failed">
              {error}
            </Notice>
          )}

          {comparing && <div className="panel muted">Computing version diff...</div>}

          {comparison && !comparing && (
            <>
              <div className="ledger-strip">
                <div className="ledger-cell">
                  <div className="ledger-label">
                    Base (v{comparison.base_version_number})
                  </div>
                  <div className="ledger-value num">
                    {formatINR(comparison.base_total_paise)}
                  </div>
                  <div style={{ marginTop: 6 }}>
                    <StatusBadge status={comparison.base_status} />
                  </div>
                </div>
                <div className="ledger-cell">
                  <div className="ledger-label">
                    Target (v{comparison.target_version_number})
                  </div>
                  <div className="ledger-value num">
                    {formatINR(comparison.target_total_paise)}
                  </div>
                  <div style={{ marginTop: 6 }}>
                    <StatusBadge status={comparison.target_status} />
                  </div>
                </div>
                <div className="ledger-cell">
                  <div className="ledger-label">Budget delta</div>
                  <div
                    className={`ledger-value num${
                      comparison.budget_delta_paise < 0
                        ? ' good'
                        : comparison.budget_delta_paise > 0
                          ? ' over'
                          : ''
                    }`}
                  >
                    {comparison.budget_delta_paise > 0 ? '+' : ''}
                    {formatINR(comparison.budget_delta_paise)}
                  </div>
                </div>
                <div className="ledger-cell">
                  <div className="ledger-label">Planned total delta</div>
                  <div
                    className={`ledger-value num${
                      comparison.total_delta_paise < 0
                        ? ' good'
                        : comparison.total_delta_paise > 0
                          ? ' over'
                          : ''
                    }`}
                  >
                    {comparison.total_delta_paise > 0 ? '+' : ''}
                    {formatINR(comparison.total_delta_paise)}
                  </div>
                </div>
              </div>

              <div className="panel">
                <h2 className="panel-title" style={{ marginBottom: 12 }}>
                  Expense changes
                </h2>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th className="center">Status</th>
                        <th className="center">Type</th>
                        <th className="right">v{comparison.base_version_number}</th>
                        <th className="right">v{comparison.target_version_number}</th>
                        <th className="right">Change</th>
                        <th>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.expense_diffs.map((d, idx) => (
                        <tr
                          key={idx}
                          className={
                            d.status === 'added'
                              ? 'row-diff-added'
                              : d.status === 'removed'
                                ? 'row-diff-removed'
                                : d.status === 'changed'
                                  ? 'row-diff-cut'
                                  : undefined
                          }
                        >
                          <td>
                            <strong>{d.name}</strong>
                          </td>
                          <td className="center">
                            <span
                              className={`badge ${
                                d.status === 'added'
                                  ? 'badge-added'
                                  : d.status === 'removed'
                                    ? 'badge-removed'
                                    : d.status === 'changed'
                                      ? 'badge-changed'
                                      : 'badge-draft'
                              }`}
                            >
                              {d.status}
                            </span>
                          </td>
                          <td className="center">
                            {d.essential ? (
                              <span className="badge badge-essential">Essential</span>
                            ) : (
                              <span className="small muted">Optional</span>
                            )}
                          </td>
                          <td className="right num">
                            {d.base_amount_paise == null
                              ? '—'
                              : formatINR(d.base_amount_paise)}
                          </td>
                          <td className="right num">
                            {d.target_amount_paise == null
                              ? '—'
                              : formatINR(d.target_amount_paise)}
                          </td>
                          <td
                            className={`right num${
                              d.delta_paise < 0
                                ? ' delta-neg'
                                : d.delta_paise > 0
                                  ? ' delta-pos'
                                  : ''
                            }`}
                          >
                            {d.delta_paise === 0
                              ? '—'
                              : `${d.delta_paise > 0 ? '+' : ''}${formatINR(d.delta_paise)}`}
                          </td>
                          <td className="small">{d.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="panel">
                <h2 className="panel-title" style={{ marginBottom: 12 }}>
                  Task changes
                </h2>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Task</th>
                        <th className="center">Status</th>
                        <th>Owner role</th>
                        <th>v{comparison.base_version_number} due</th>
                        <th>v{comparison.target_version_number} due</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.task_diffs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="muted">
                            No tasks in either version.
                          </td>
                        </tr>
                      ) : (
                        comparison.task_diffs.map((t, idx) => (
                          <tr
                            key={idx}
                            className={
                              t.status === 'added'
                                ? 'row-diff-added'
                                : t.status === 'removed'
                                  ? 'row-diff-removed'
                                  : t.status === 'changed'
                                    ? 'row-diff-cut'
                                    : undefined
                            }
                          >
                            <td>{t.title}</td>
                            <td className="center">
                              <span
                                className={`badge ${
                                  t.status === 'added'
                                    ? 'badge-added'
                                    : t.status === 'removed'
                                      ? 'badge-removed'
                                      : t.status === 'changed'
                                        ? 'badge-changed'
                                        : 'badge-draft'
                                }`}
                              >
                                {t.status}
                              </span>
                            </td>
                            <td>{t.owner_role}</td>
                            <td className="num">
                              {t.base_due_date ? formatDate(t.base_due_date) : '—'}
                            </td>
                            <td className="num">
                              {t.target_due_date ? formatDate(t.target_due_date) : '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
