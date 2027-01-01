import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, formatINR, parseRupeesToPaise, paiseToRupeeInput } from '../api/client';

const today = () => new Date().toISOString().slice(0, 10);
const blankExpense = () => ({ description: '', category: 'Other', amount: '', spent_on: today(), member_id: '' });
const categories = ['Travel', 'Equipment', 'Food', 'Supplies', 'Services', 'Other'];

export default function SpendingPage() {
  const { id } = useParams();
  const [workspace, setWorkspace] = useState(null);
  const [ledger, setLedger] = useState(null);
  const [person, setPerson] = useState({ name: '', allocation: '' });
  const [editingPerson, setEditingPerson] = useState(null);
  const [expense, setExpense] = useState(blankExpense);
  const [editingExpense, setEditingExpense] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextWorkspace, nextLedger] = await Promise.all([api.getEvent(id), api.getLedger(id)]);
      setWorkspace(nextWorkspace);
      setLedger(nextLedger);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load this budget.');
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const largestCategory = useMemo(() => Math.max(...(ledger?.by_category || []).map((c) => c.amount_paise), 1), [ledger]);

  async function savePerson(event) {
    event.preventDefault();
    const allocation_paise = parseRupeesToPaise(person.allocation);
    if (!person.name.trim() || allocation_paise === null) { setError('Enter a name and a valid allocation.'); return; }
    setBusy(true);
    try {
      const body = { name: person.name.trim(), allocation_paise };
      if (editingPerson) await api.updateMember(id, editingPerson, body);
      else await api.addMember(id, body);
      setPerson({ name: '', allocation: '' });
      setEditingPerson(null);
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function saveExpense(event) {
    event.preventDefault();
    const amount_paise = parseRupeesToPaise(expense.amount);
    if (!expense.description.trim() || amount_paise === null || amount_paise <= 0) { setError('Enter a description and an amount above zero.'); return; }
    setBusy(true);
    try {
      const body = { description: expense.description.trim(), category: expense.category, amount_paise, spent_on: expense.spent_on, member_id: expense.member_id ? Number(expense.member_id) : null };
      if (editingExpense) await api.updateSpending(id, editingExpense, body);
      else await api.addSpending(id, body);
      setExpense(blankExpense());
      setEditingExpense(null);
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  if (!workspace && !error) return <div className="panel">Loading budget...</div>;

  return <div className="spending-page">
    <Link className="breadcrumb" to="/">Back to budgets</Link>
    <div className="page-head">
      <div><span className="hero-kicker">Organization spending</span><h1 className="page-title">{workspace?.title || 'Budget'}</h1>
        <p className="page-subtitle">Track actual expenses. Add people only when you need to assign them funds.</p></div>
      {workspace && <Link className="btn btn-secondary" to={`/events/${id}/edit`}>Edit budget</Link>}
    </div>
    {error && <div className="panel spending-error" role="alert">{error} <button type="button" onClick={load}>Retry</button></div>}
    {ledger && <>
      <div className="spending-summary">
        <div className="panel"><span>Budget</span><strong>{formatINR(ledger.budget_paise)}</strong></div>
        <div className="panel"><span>Spent</span><strong>{formatINR(ledger.spent_paise)}</strong></div>
        <div className="panel"><span>Remaining</span><strong>{formatINR(ledger.remaining_paise)}</strong></div>
        <div className="panel"><span>Assigned to people</span><strong>{formatINR(ledger.allocated_paise)}</strong></div>
      </div>
      <div className="spending-columns">
        <section className="panel"><h2>Expenses by category</h2><p className="muted">Based on recorded spending</p>
          {ledger.by_category.length === 0 ? <p>No expenses yet. Add one below to see the chart.</p> : ledger.by_category.map((item) =>
            <div className="spending-chart-row" key={item.name}><div><span>{item.name}</span><strong>{formatINR(item.amount_paise)}</strong></div>
              <div className="spending-track"><div style={{ width: `${Math.max(3, item.amount_paise / largestCategory * 100)}%` }} /></div></div>)}
        </section>
        <section className="panel"><h2>People and allocations</h2><p className="muted">The budget owner decides how much each person can spend.</p>
          {ledger.members.length === 0 ? <p>No people added. You can manage this budget on your own.</p> : ledger.members.map((member) =>
            <div className="person-row" key={member.id}><div><strong>{member.name}</strong><small>Spent {formatINR(member.spent_paise)} of {formatINR(member.allocation_paise)}</small>
              <div className="spending-track"><div style={{ width: `${member.allocation_paise ? Math.min(100, member.spent_paise / member.allocation_paise * 100) : 0}%` }} /></div></div>
              <button type="button" className="btn btn-secondary" onClick={() => { setEditingPerson(member.id); setPerson({ name: member.name, allocation: paiseToRupeeInput(member.allocation_paise) }); }}>Change</button></div>)}
          <form onSubmit={savePerson} className="spending-form"><h3>{editingPerson ? 'Change allocation' : 'Add a person'}</h3>
            <label>Name<input className="input" value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} placeholder="e.g. Team member" required /></label>
            <label>Amount assigned (₹)<input className="input" inputMode="decimal" value={person.allocation} onChange={(e) => setPerson({ ...person, allocation: e.target.value })} placeholder="5000" required /></label>
            <div className="action-row"><button className="btn btn-primary" disabled={busy}>{editingPerson ? 'Save allocation' : 'Add person'}</button>{editingPerson && <button type="button" className="btn btn-secondary" onClick={() => { setEditingPerson(null); setPerson({ name: '', allocation: '' }); }}>Cancel</button>}</div>
          </form>
        </section>
      </div>
      <div className="spending-columns">
        <section className="panel"><h2>{editingExpense ? 'Edit expense' : 'Record an expense'}</h2>
          <form className="spending-form" onSubmit={saveExpense}>
            <label>Description<input className="input" value={expense.description} onChange={(e) => setExpense({ ...expense, description: e.target.value })} placeholder="What was purchased?" required /></label>
            <label>Amount spent (₹)<input className="input" inputMode="decimal" value={expense.amount} onChange={(e) => setExpense({ ...expense, amount: e.target.value })} placeholder="1200" required /></label>
            <label>Category<select className="input" value={expense.category} onChange={(e) => setExpense({ ...expense, category: e.target.value })}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
            <label>Spent by<select className="input" value={expense.member_id} onChange={(e) => setExpense({ ...expense, member_id: e.target.value })}><option value="">Organization budget</option>{ledger.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
            <label>Date<input className="input" type="date" value={expense.spent_on} onChange={(e) => setExpense({ ...expense, spent_on: e.target.value })} required /></label>
            <div className="action-row"><button className="btn btn-primary" disabled={busy}>{editingExpense ? 'Save changes' : 'Record spending'}</button>{editingExpense && <button type="button" className="btn btn-secondary" onClick={() => { setEditingExpense(null); setExpense(blankExpense()); }}>Cancel</button>}</div>
          </form>
        </section>
        <section className="panel"><h2>Spending history</h2>{ledger.entries.length === 0 ? <p>No spending recorded yet.</p> :
          <div className="spending-history">{ledger.entries.map((entry) => <div className="spending-entry" key={entry.id}><div><strong>{entry.description}</strong><small>{entry.category} · {entry.member_name || 'Organization'} · {entry.spent_on}</small></div><strong>{formatINR(entry.amount_paise)}</strong><button type="button" className="btn btn-secondary" onClick={() => { setEditingExpense(entry.id); setExpense({ description: entry.description, category: entry.category, amount: paiseToRupeeInput(entry.amount_paise), spent_on: entry.spent_on, member_id: entry.member_id || '' }); }}>Edit</button></div>)}</div>}
        </section>
      </div>
    </>}
  </div>;
}
