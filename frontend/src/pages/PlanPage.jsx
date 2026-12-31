import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  api,
  exportPlanCsv,
  formatDate,
  formatINR,
  paiseToRupeeInput,
  parseRupeesToPaise,
} from '../api/client';
import { ModeBadge, StatusBadge } from '../components/StatusBadge';
import Notice from '../components/Notice';
import BudgetBar from '../components/BudgetBar';
import RadialBudgetRing from '../components/RadialBudgetRing';
import PlanInspector from '../components/PlanInspector';
import { useToast } from '../components/ToastProvider';

function makeEditableExpense(exp) {
  return {
    name: exp.name,
    amount_rupees: paiseToRupeeInput(exp.amount_paise),
    essential: Boolean(exp.essential),
    priority: Number(exp.priority || 3),
    reason: exp.reason || '',
    min_rupees: paiseToRupeeInput(exp.min_amount_paise || 0),
  };
}

function makeEditableTask(task) {
  return {
    id: task.id,
    title: task.title,
    owner_role: task.owner_role || 'Organizer',
    due_date: task.due_date,
    completed: Boolean(task.completed),
  };
}

export default function PlanPage({ role }) {
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [event, setEvent] = useState(null);
  const [activePlan, setActivePlan] = useState(null);
  const [summary, setSummary] = useState('');
  const [budgetRupees, setBudgetRupees] = useState('0');
  const [expenses, setExpenses] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [dirty, setDirty] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');
  const [aiError, setAiError] = useState('');
  const [success, setSuccess] = useState('');
  const [showInspector, setShowInspector] = useState(true);

  const requestedPlanId = searchParams.get('plan');

  async function loadEventAndPlan(preferredPlanId = null) {
    setLoading(true);
    setError('');
    try {
      const detail = await api.getEvent(id);
      setEvent(detail);

      let chosen = null;
      const targetId = preferredPlanId || requestedPlanId;
      if (targetId && detail.versions.some((v) => String(v.id) === String(targetId))) {
        chosen = await api.getPlan(targetId);
      } else if (detail.latest_plan) {
        chosen = detail.latest_plan;
      }

      setActivePlan(chosen);
      if (chosen) {
        setSummary(chosen.summary || '');
        setBudgetRupees(paiseToRupeeInput(chosen.budget_paise));
        setExpenses(chosen.expenses.map(makeEditableExpense));
        setTasks(chosen.tasks.map(makeEditableTask));
      } else {
        setSummary('');
        setBudgetRupees(paiseToRupeeInput(detail.budget_paise));
        setExpenses([]);
        setTasks([]);
      }
      setDirty(false);
    } catch (err) {
      setError(err.message || 'Could not load event plan.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadEventAndPlan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, requestedPlanId]);

  const isEditable =
    activePlan && activePlan.status === 'draft' && activePlan.is_latest;

  const liveMetrics = useMemo(() => {
    const budgetPaise = parseRupeesToPaise(budgetRupees);
    let total = 0;
    let essential = 0;
    let hasInvalidMoney = false;

    for (const row of expenses) {
      const amt = parseRupeesToPaise(row.amount_rupees);
      const min = parseRupeesToPaise(row.min_rupees || '0');
      if (amt === null || min === null || min > amt) {
        hasInvalidMoney = true;
      } else {
        total += amt;
        if (row.essential) essential += amt;
      }
    }

    const remaining = budgetPaise !== null ? budgetPaise - total : null;
    return { budgetPaise, total, essential, remaining, hasInvalidMoney };
  }, [budgetRupees, expenses]);

  const taskProgress = useMemo(() => {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.completed).length;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, pct };
  }, [tasks]);

  function serializeDraftInputs() {
    const budgetPaise = parseRupeesToPaise(budgetRupees);
    if (budgetPaise === null) {
      throw new Error('Enter a valid non-negative plan budget in rupees.');
    }
    const serializedExpenses = expenses.map((row, idx) => {
      if (!row.name.trim()) {
        throw new Error(`Expense row ${idx + 1} needs a name.`);
      }
      const amt = parseRupeesToPaise(row.amount_rupees);
      if (amt === null) {
        throw new Error(`Expense "${row.name}" has an invalid amount.`);
      }
      const min = parseRupeesToPaise(row.min_rupees || '0');
      if (min === null) {
        throw new Error(`Expense "${row.name}" has an invalid minimum amount.`);
      }
      if (min > amt) {
        throw new Error(
          `Expense "${row.name}" minimum (${formatINR(min)}) cannot exceed its amount (${formatINR(amt)}).`
        );
      }
      return {
        name: row.name.trim(),
        amount_paise: amt,
        essential: Boolean(row.essential),
        priority: Number(row.priority),
        reason: row.reason.trim(),
        min_amount_paise: min,
      };
    });
    const serializedTasks = tasks.map((row, idx) => {
      if (!row.title.trim()) {
        throw new Error(`Task row ${idx + 1} needs a title.`);
      }
      if (!row.due_date) {
        throw new Error(`Task "${row.title}" needs a due date.`);
      }
      return {
        title: row.title.trim(),
        owner_role: row.owner_role.trim() || 'Organizer',
        due_date: row.due_date,
        completed: Boolean(row.completed),
      };
    });
    return {
      summary: summary.trim(),
      budget_paise: budgetPaise,
      expenses: serializedExpenses,
      tasks: serializedTasks,
    };
  }

  async function handleCreatePlan(mode) {
    setBusyAction(`create-${mode}`);
    setError('');
    setAiError('');
    setSuccess('');
    try {
      const payload =
        mode === 'manual'
          ? {
              mode: 'manual',
              summary: `Initial manual plan for ${event.title}.`,
              budget_paise: event.budget_paise,
              expenses: [
                {
                  name: 'Venue',
                  amount_paise: 0,
                  essential: true,
                  priority: 1,
                  reason: 'Essential event location',
                  min_amount_paise: 0,
                },
              ],
              tasks: [
                {
                  title: 'Confirm venue booking',
                  owner_role: 'Logistics lead',
                  due_date: event.event_date,
                },
              ],
            }
          : { mode, budget_paise: event.budget_paise };

      const created = await api.createPlan(event.id, payload);
      setSearchParams({ plan: String(created.id) });
      await loadEventAndPlan(created.id);
      setSuccess(
        mode === 'ai'
          ? `Created AI draft v${created.version_number}. Review all estimates before submitting.`
          : mode === 'demo'
            ? `Created explicitly labeled fictional demo draft v${created.version_number}.`
            : `Created manual draft v${created.version_number}.`
      );
    } catch (err) {
      if (mode === 'ai') {
        setAiError(err.message || 'AI suggestion generation failed.');
      } else {
        setError(err.message || 'Could not create plan.');
      }
    } finally {
      setBusyAction('');
    }
  }

  async function handleSaveDraft() {
    if (!activePlan) return;
    setBusyAction('save');
    setError('');
    setSuccess('');
    try {
      const body = serializeDraftInputs();
      const updated = await api.updatePlan(activePlan.id, body);
      setActivePlan(updated);
      setExpenses(updated.expenses.map(makeEditableExpense));
      setTasks(updated.tasks.map(makeEditableTask));
      setBudgetRupees(paiseToRupeeInput(updated.budget_paise));
      setSummary(updated.summary);
      setDirty(false);
      const detail = await api.getEvent(event.id);
      setEvent(detail);
      setSuccess(`Saved draft v${updated.version_number}. Server totals verified.`);
    } catch (err) {
      setError(err.message || 'Could not save draft changes.');
    } finally {
      setBusyAction('');
    }
  }

  async function handleSubmitForReview() {
    if (!activePlan) return;
    setBusyAction('submit');
    setError('');
    setSuccess('');
    try {
      if (dirty) {
        const body = serializeDraftInputs();
        await api.updatePlan(activePlan.id, body);
        setDirty(false);
      }
      await api.submitReview(activePlan.id, {
        decision: 'submitted',
        comment: 'Submitted from organizer plan view.',
      });
      navigate(`/plans/${activePlan.id}/review`);
    } catch (err) {
      setError(err.message || 'Could not submit plan for review.');
    } finally {
      setBusyAction('');
    }
  }

  async function handleCloneNewDraft() {
    if (!activePlan) return;
    setBusyAction('clone');
    setError('');
    setSuccess('');
    try {
      const rev = await api.revisePlan(activePlan.id, {
        budget_paise: event.budget_paise,
        reason: `New editable draft based on v${activePlan.version_number}`,
        clone_only: true,
      });
      setSearchParams({ plan: String(rev.plan.id) });
      await loadEventAndPlan(rev.plan.id);
      setSuccess(
        `Created editable draft v${rev.plan.version_number} from v${activePlan.version_number}. Prior version preserved.`
      );
    } catch (err) {
      setError(err.message || 'Could not create a new draft.');
    } finally {
      setBusyAction('');
    }
  }

  async function handleFrozenTaskToggle(idx, nextVal) {
    const row = tasks[idx];
    if (!row?.id || !activePlan) return;
    setTasks((prev) =>
      prev.map((t, i) => (i === idx ? { ...t, completed: nextVal } : t))
    );
    try {
      await api.toggleTaskCompletion(activePlan.id, row.id, nextVal);
    } catch (err) {
      setTasks((prev) =>
        prev.map((t, i) => (i === idx ? { ...t, completed: !nextVal } : t))
      );
      setError(err.message || 'Could not update task progress.');
    }
  }

  async function handleApplySimulatedRevision(targetPaise) {
    if (!activePlan) return;
    setBusyAction('sim-revise');
    setError('');
    setSuccess('');
    try {
      const rev = await api.revisePlan(activePlan.id, {
        budget_paise: targetPaise,
        reason: 'Simulated cut applied from Inspector',
      });
      setSearchParams({ plan: String(rev.plan.id) });
      await loadEventAndPlan(rev.plan.id);
      setSuccess(
        `Created draft v${rev.plan.version_number} at ${formatINR(targetPaise)} saving ${formatINR(rev.savings_paise)}. Original v${activePlan.version_number} preserved.`
      );
    } catch (err) {
      setError(err.message || 'Could not apply simulated revision.');
    } finally {
      setBusyAction('');
    }
  }

  function updateExpense(index, patch) {
    setExpenses((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row))
    );
    setDirty(true);
    setSuccess('');
  }

  function updateTask(index, patch) {
    setTasks((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row))
    );
    setDirty(true);
    setSuccess('');
  }

  if (loading) {
    return <div className="panel muted">Loading event and plan...</div>;
  }

  if (!event) {
    return (
      <div>
        <Link to="/" className="breadcrumb">
          Back to events
        </Link>
        <Notice tone="error" title="Event unavailable">
          {error || 'This event could not be found.'}
        </Notice>
      </div>
    );
  }

  return (
    <div>
      <Link to="/" className="breadcrumb">
        Back to events
      </Link>

      <div className="page-head">
        <div>
          <h1 className="page-title">{event.title}</h1>
          <p className="page-subtitle">
            {formatDate(event.event_date)} · {event.attendance} attendees ·
            Event budget limit {formatINR(event.budget_paise)}
          </p>
        </div>
        <div className="action-row">
          <Link to={`/events/${event.id}/edit`} className="btn btn-secondary btn-sm">
            Edit event
          </Link>
          {event.versions.length >= 2 && (
            <Link
              to={`/events/${event.id}/compare`}
              className="btn btn-secondary btn-sm"
            >
              Compare versions
            </Link>
          )}
          {activePlan && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowInspector((prev) => !prev)}
              >
                {showInspector ? 'Hide inspector' : 'Show inspector'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  exportPlanCsv(activePlan);
                  pushToast(`Exported v${activePlan.version_number} budget CSV`, 'success');
                }}
              >
                Export CSV
              </button>
              <Link
                to={`/plans/${activePlan.id}/revise`}
                className="btn btn-secondary btn-sm"
              >
                Revise budget
              </Link>
            </>
          )}
          {activePlan && activePlan.status === 'pending' && (
            <Link
              to={`/plans/${activePlan.id}/review`}
              className="btn btn-primary btn-sm"
            >
              {role === 'faculty' ? 'Open faculty review' : 'View pending review'}
            </Link>
          )}
          {activePlan && activePlan.status === 'approved' && (
            <Link
              to={`/plans/${activePlan.id}/approved`}
              className="btn btn-primary btn-sm"
            >
              View approved plan
            </Link>
          )}
          {activePlan && activePlan.status === 'changes_requested' && (
            <Link
              to={`/plans/${activePlan.id}/review`}
              className="btn btn-secondary btn-sm"
            >
              View review notes
            </Link>
          )}
        </div>
      </div>

      {event.requirements && (
        <div className="panel" style={{ padding: '12px 18px' }}>
          <span className="small muted">Essential requirements: </span>
          <span className="small">{event.requirements}</span>
        </div>
      )}

      {error && (
        <Notice tone="error" title="Action could not be completed">
          {error}
        </Notice>
      )}

      {aiError && (
        <Notice tone="warning" title="AI suggestions unavailable">
          <p style={{ margin: '0 0 10px' }}>{aiError}</p>
          <p className="small" style={{ margin: '0 0 10px' }}>
            No fictional data was silently substituted. Choose how you want to
            continue:
          </p>
          <div className="action-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => handleCreatePlan('ai')}
              disabled={Boolean(busyAction)}
            >
              Retry AI suggestions
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => handleCreatePlan('manual')}
              disabled={Boolean(busyAction)}
            >
              Start manual plan
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => handleCreatePlan('demo')}
              disabled={Boolean(busyAction)}
            >
              Load fictional demo plan
            </button>
          </div>
        </Notice>
      )}

      {success && (
        <Notice tone="success" title="Updated">
          {success}
        </Notice>
      )}

      {event.versions.length > 0 && (
        <div className="version-strip" role="tablist" aria-label="Plan versions">
          {event.versions.map((ver) => {
            const isSelected = activePlan && ver.id === activePlan.id;
            return (
              <button
                key={ver.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                className={`version-pill${isSelected ? ' active' : ''}`}
                onClick={() => setSearchParams({ plan: String(ver.id) })}
              >
                <span className="num">v{ver.version_number}</span>
                <span className="num muted">{formatINR(ver.budget_paise)}</span>
                <StatusBadge status={ver.status} />
              </button>
            );
          })}
        </div>
      )}

      {!activePlan ? (
        <div className="empty-state">
          <h2>Create the first plan version</h2>
          <p>
            Start with AI-generated structured suggestions (when configured),
            build the plan manually, or load an explicitly labeled fictional
            demo plan.
          </p>
          <div className="action-row" style={{ justifyContent: 'center' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleCreatePlan('ai')}
              disabled={Boolean(busyAction)}
            >
              {busyAction === 'create-ai'
                ? 'Requesting AI...'
                : 'Generate suggestions'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => handleCreatePlan('manual')}
              disabled={Boolean(busyAction)}
            >
              Manual plan
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => handleCreatePlan('demo')}
              disabled={Boolean(busyAction)}
            >
              Load demo plan
            </button>
          </div>
        </div>
      ) : (
        <div className={`cockpit-grid${showInspector ? '' : ' inspector-closed'}`}>
          <div>
          <div className="plan-visual-row">
            <div className="panel radial-panel">
              <RadialBudgetRing
                budgetPaise={liveMetrics.budgetPaise ?? activePlan.budget_paise}
                essentialPaise={liveMetrics.essential}
                optionalPaise={Math.max(0, liveMetrics.total - liveMetrics.essential)}
                size={148}
                stroke={14}
              />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="ledger-strip" style={{ marginBottom: 12 }}>
                <div className="ledger-cell">
                  <div className="ledger-label">Version budget limit</div>
                  <div className="ledger-value num">
                    {formatINR(liveMetrics.budgetPaise ?? activePlan.budget_paise)}
                  </div>
                </div>
                <div className="ledger-cell">
                  <div className="ledger-label">Planned total</div>
                  <div
                    className={`ledger-value num${
                      liveMetrics.remaining !== null && liveMetrics.remaining < 0
                        ? ' over'
                        : ''
                    }`}
                  >
                    {formatINR(liveMetrics.total)}
                  </div>
                </div>
                <div className="ledger-cell">
                  <div className="ledger-label">Essential total</div>
                  <div className="ledger-value num">
                    {formatINR(liveMetrics.essential)}
                  </div>
                </div>
                <div className="ledger-cell">
                  <div className="ledger-label">Remaining</div>
                  <div
                    className={`ledger-value num${
                      liveMetrics.remaining !== null && liveMetrics.remaining < 0
                        ? ' over'
                        : liveMetrics.remaining !== null && liveMetrics.remaining >= 0
                          ? ' good'
                          : ''
                    }`}
                  >
                    {liveMetrics.remaining !== null
                      ? formatINR(liveMetrics.remaining)
                      : '—'}
                  </div>
                </div>
              </div>

              <BudgetBar
                budgetPaise={liveMetrics.budgetPaise ?? activePlan.budget_paise}
                essentialPaise={liveMetrics.essential}
                totalPaise={liveMetrics.total}
              />
            </div>
          </div>

          {!isEditable && (
            <Notice tone="info" title={`Version v${activePlan.version_number} is read-only`}>
              <div className="action-row" style={{ marginTop: 6 }}>
                <span>
                  {!activePlan.is_latest
                    ? 'A newer version exists. Earlier versions remain frozen for audit history.'
                    : `This version is ${activePlan.status.replace('_', ' ')} and frozen. Task progress checkboxes remain interactive.`}
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleCloneNewDraft}
                  disabled={Boolean(busyAction)}
                >
                  {busyAction === 'clone' ? 'Creating draft...' : 'Create new draft'}
                </button>
              </div>
            </Notice>
          )}

          {activePlan.warnings?.length > 0 && (
            <Notice tone="warning" title="Validation checks">
              <ul>
                {activePlan.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </Notice>
          )}

          <div className="panel">
            <div className="panel-head">
              <div>
                <h2 className="panel-title">
                  Plan v{activePlan.version_number} overview
                </h2>
                <p className="panel-note">
                  Server-verified totals update every time you save.
                </p>
              </div>
              <div className="action-row">
                <ModeBadge mode={activePlan.generation_mode} />
                <StatusBadge status={activePlan.status} />
              </div>
            </div>

            <div className="form-grid">
              <div className="field">
                <label htmlFor="plan_budget">Version budget limit (₹ INR)</label>
                <input
                  id="plan_budget"
                  className="input num"
                  value={budgetRupees}
                  disabled={!isEditable}
                  onChange={(e) => {
                    setBudgetRupees(e.target.value);
                    setDirty(true);
                  }}
                />
              </div>
              <div className="field field-full">
                <label htmlFor="plan_summary">Plan summary</label>
                <textarea
                  id="plan_summary"
                  className="textarea"
                  value={summary}
                  disabled={!isEditable}
                  onChange={(e) => {
                    setSummary(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="Briefly explain this plan version and any trade-offs."
                />
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <h2 className="panel-title">Expenses</h2>
                <p className="panel-note">
                  Essential items are never reduced automatically. Optional
                  items respect priority (5 cuts first) and minimum bounds.
                </p>
              </div>
              {isEditable && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setExpenses((prev) => [
                      ...prev,
                      {
                        name: '',
                        amount_rupees: '0',
                        essential: false,
                        priority: 3,
                        reason: '',
                        min_rupees: '0',
                      },
                    ]);
                    setDirty(true);
                  }}
                >
                  Add expense
                </button>
              )}
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="right">Amount (₹)</th>
                    <th className="center">Essential</th>
                    <th className="center">Priority</th>
                    <th className="right">Min (₹)</th>
                    <th>Rationale</th>
                    {isEditable && <th className="center">Remove</th>}
                  </tr>
                </thead>
                <tbody>
                  {expenses.length === 0 ? (
                    <tr>
                      <td colSpan={isEditable ? 7 : 6} className="muted">
                        No expenses added yet.
                      </td>
                    </tr>
                  ) : (
                    expenses.map((row, idx) => (
                      <tr key={idx}>
                        <td>
                          <input
                            aria-label={`Expense ${idx + 1} name`}
                            className="cell-input"
                            value={row.name}
                            disabled={!isEditable}
                            onChange={(e) =>
                              updateExpense(idx, { name: e.target.value })
                            }
                          />
                        </td>
                        <td className="right">
                          <input
                            aria-label={`Expense ${idx + 1} amount in rupees`}
                            className="cell-input money"
                            inputMode="decimal"
                            value={row.amount_rupees}
                            disabled={!isEditable}
                            onChange={(e) =>
                              updateExpense(idx, {
                                amount_rupees: e.target.value,
                              })
                            }
                          />
                        </td>
                        <td className="center">
                          <input
                            aria-label={`Expense ${idx + 1} essential`}
                            type="checkbox"
                            checked={row.essential}
                            disabled={!isEditable}
                            onChange={(e) =>
                              updateExpense(idx, {
                                essential: e.target.checked,
                              })
                            }
                          />
                        </td>
                        <td className="center">
                          <select
                            aria-label={`Expense ${idx + 1} priority`}
                            className="cell-input"
                            value={row.priority}
                            disabled={!isEditable}
                            onChange={(e) =>
                              updateExpense(idx, {
                                priority: Number(e.target.value),
                              })
                            }
                          >
                            <option value={1}>1 (Top)</option>
                            <option value={2}>2</option>
                            <option value={3}>3</option>
                            <option value={4}>4</option>
                            <option value={5}>5 (Low)</option>
                          </select>
                        </td>
                        <td className="right">
                          <input
                            aria-label={`Expense ${idx + 1} minimum rupees`}
                            className="cell-input money"
                            inputMode="decimal"
                            value={row.min_rupees}
                            disabled={!isEditable}
                            onChange={(e) =>
                              updateExpense(idx, { min_rupees: e.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`Expense ${idx + 1} rationale`}
                            className="cell-input"
                            value={row.reason}
                            disabled={!isEditable}
                            onChange={(e) =>
                              updateExpense(idx, { reason: e.target.value })
                            }
                            placeholder="Why this cost is needed"
                          />
                        </td>
                        {isEditable && (
                          <td className="center">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              aria-label={`Remove expense ${row.name || idx + 1}`}
                              onClick={() => {
                                setExpenses((prev) =>
                                  prev.filter((_, i) => i !== idx)
                                );
                                setDirty(true);
                              }}
                            >
                              Remove
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <h2 className="panel-title">Preparation tasks</h2>
                <p className="panel-note">
                  Every task must be due on or before{' '}
                  {formatDate(event.event_date)}.
                </p>
              </div>
              {isEditable && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setTasks((prev) => [
                      ...prev,
                      {
                        id: null,
                        title: '',
                        owner_role: 'Organizer',
                        due_date: event.event_date,
                        completed: false,
                      },
                    ]);
                    setDirty(true);
                  }}
                >
                  Add task
                </button>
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
                <span className="small num muted">
                  {taskProgress.completed}/{taskProgress.total} completed ({taskProgress.pct}%)
                </span>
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
                    {isEditable && <th className="center">Remove</th>}
                  </tr>
                </thead>
                <tbody>
                  {tasks.length === 0 ? (
                    <tr>
                      <td colSpan={isEditable ? 5 : 4} className="muted">
                        No tasks scheduled yet.
                      </td>
                    </tr>
                  ) : (
                    tasks.map((row, idx) => (
                      <tr key={row.id ?? `new-${idx}`}>
                        <td className="center">
                          <input
                            aria-label={`Task ${idx + 1} completed`}
                            type="checkbox"
                            checked={row.completed}
                            disabled={!isEditable && !row.id}
                            onChange={(e) =>
                              isEditable
                                ? updateTask(idx, { completed: e.target.checked })
                                : handleFrozenTaskToggle(idx, e.target.checked)
                            }
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`Task ${idx + 1} title`}
                            className={`cell-input${row.completed ? ' task-done' : ''}`}
                            value={row.title}
                            disabled={!isEditable}
                            onChange={(e) =>
                              updateTask(idx, { title: e.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`Task ${idx + 1} owner role`}
                            className="cell-input"
                            value={row.owner_role}
                            disabled={!isEditable}
                            onChange={(e) =>
                              updateTask(idx, { owner_role: e.target.value })
                            }
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`Task ${idx + 1} due date`}
                            type="date"
                            className="cell-input"
                            value={row.due_date}
                            disabled={!isEditable}
                            onChange={(e) =>
                              updateTask(idx, { due_date: e.target.value })
                            }
                          />
                        </td>
                        {isEditable && (
                          <td className="center">
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              aria-label={`Remove task ${row.title || idx + 1}`}
                              onClick={() => {
                                setTasks((prev) =>
                                  prev.filter((_, i) => i !== idx)
                                );
                                setDirty(true);
                              }}
                            >
                              Remove
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {isEditable && (
            <div className="sticky-action-dock">
              <div className="small muted num">
                {dirty ? 'Unsaved changes · ' : ''}
                Total <strong>{formatINR(liveMetrics.total)}</strong> /{' '}
                {formatINR(liveMetrics.budgetPaise ?? activePlan.budget_paise)}
              </div>
              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => handleCreatePlan('ai')}
                  disabled={Boolean(busyAction)}
                >
                  {busyAction === 'create-ai'
                    ? 'Requesting AI...'
                    : 'Generate AI version'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleSaveDraft}
                  disabled={Boolean(busyAction)}
                >
                  {busyAction === 'save' ? 'Saving...' : 'Save draft'}
                </button>
                <Link
                  to={`/plans/${activePlan.id}/revise`}
                  className="btn btn-secondary btn-sm"
                >
                  Propose budget revision
                </Link>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleSubmitForReview}
                  disabled={Boolean(busyAction) || liveMetrics.hasInvalidMoney}
                >
                  {busyAction === 'submit'
                    ? 'Submitting...'
                    : dirty
                      ? 'Save and submit for review'
                      : 'Submit for review'}
                </button>
              </div>
            </div>
          )}
          </div>
          {showInspector && (
            <PlanInspector
              event={event}
              plan={activePlan}
              onSelectVersion={(planId) => setSearchParams({ plan: String(planId) })}
              onApplySimulatedRevision={handleApplySimulatedRevision}
              busyApplying={busyAction === 'sim-revise'}
            />
          )}
        </div>
      )}
    </div>
  );
}
