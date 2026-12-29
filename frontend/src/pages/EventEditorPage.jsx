import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  api,
  paiseToRupeeInput,
  parseRupeesToPaise,
} from '../api/client';
import Notice from '../components/Notice';

function defaultFutureDate() {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

export default function EventEditorPage() {
  const { id } = useParams();
  const isEditing = Boolean(id);
  const navigate = useNavigate();

  const [form, setForm] = useState({
    title: '',
    event_date: defaultFutureDate(),
    attendance: '100',
    budget_rupees: '20000',
    requirements: '',
  });
  const [hasExistingPlan, setHasExistingPlan] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [loading, setLoading] = useState(isEditing);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isEditing) return;
    let active = true;
    async function load() {
      setLoading(true);
      setServerError('');
      try {
        const ev = await api.getEvent(id);
        if (!active) return;
        setForm({
          title: ev.title,
          event_date: ev.event_date,
          attendance: String(ev.attendance),
          budget_rupees: paiseToRupeeInput(ev.budget_paise),
          requirements: ev.requirements || '',
        });
        setHasExistingPlan(ev.versions.length > 0);
      } catch (err) {
        if (!active) return;
        setServerError(err.message || 'Could not load event details.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [id, isEditing]);

  function updateField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => ({ ...prev, [name]: '' }));
  }

  function validate() {
    const errors = {};
    if (!form.title.trim()) {
      errors.title = 'Enter a short event title.';
    }
    if (!form.event_date || !/^\d{4}-\d{2}-\d{2}$/.test(form.event_date)) {
      errors.event_date = 'Choose a valid event date (YYYY-MM-DD).';
    }
    const att = Number(form.attendance);
    if (!Number.isInteger(att) || att <= 0) {
      errors.attendance = 'Attendance must be a whole number greater than 0.';
    }
    const paise = parseRupeesToPaise(form.budget_rupees);
    if (paise === null || paise < 0) {
      errors.budget_rupees =
        'Enter a valid non-negative rupee amount (up to 2 decimal places).';
    }
    return { errors, att, paise };
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setServerError('');
    const { errors, att, paise } = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        event_date: form.event_date,
        attendance: att,
        budget_paise: paise,
        requirements: form.requirements.trim(),
      };
      const saved = isEditing
        ? await api.updateEvent(id, payload)
        : await api.createEvent(payload);
      navigate(`/events/${saved.id}`);
    } catch (err) {
      setServerError(err.message || 'Could not save event.');
      if (err.details?.length) {
        const mapped = {};
        for (const d of err.details) {
          if (d.field === 'budget_paise') mapped.budget_rupees = d.issue;
          else mapped[d.field] = d.issue;
        }
        setFieldErrors((prev) => ({ ...prev, ...mapped }));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <Link to={isEditing ? `/events/${id}` : '/'} className="breadcrumb">
        {isEditing ? 'Back to event plan' : 'Back to events'}
      </Link>

      <div className="page-head">
        <div>
          <h1 className="page-title">
            {isEditing ? 'Edit event details' : 'Create event'}
          </h1>
          <p className="page-subtitle">
            Enter event constraints once. Budgets are entered in rupees and
            stored as exact integer paise on the server.
          </p>
        </div>
      </div>

      {isEditing && hasExistingPlan && (
        <Notice tone="info" title="Version safety">
          Changing the date, attendance, budget, or requirements on an event
          with an existing plan creates a new editable draft while preserving
          all earlier versions.
        </Notice>
      )}

      {serverError && (
        <Notice tone="error" title="Could not save event">
          {serverError}
        </Notice>
      )}

      {loading ? (
        <div className="panel muted">Loading event details...</div>
      ) : (
        <form className="panel" onSubmit={handleSubmit} noValidate>
          <div className="form-grid">
            <div className="field field-full">
              <label htmlFor="title">Event title</label>
              <input
                id="title"
                className={`input${fieldErrors.title ? ' input-error' : ''}`}
                value={form.title}
                onChange={(e) => updateField('title', e.target.value)}
                placeholder="e.g. Campus Innovation Day"
                required
              />
              {fieldErrors.title && (
                <span className="field-error">{fieldErrors.title}</span>
              )}
            </div>

            <div className="field">
              <label htmlFor="event_date">Event date</label>
              <input
                id="event_date"
                type="date"
                className={`input${fieldErrors.event_date ? ' input-error' : ''}`}
                value={form.event_date}
                onChange={(e) => updateField('event_date', e.target.value)}
                required
              />
              <span className="field-hint">
                All preparation tasks must be due on or before this date.
              </span>
              {fieldErrors.event_date && (
                <span className="field-error">{fieldErrors.event_date}</span>
              )}
            </div>

            <div className="field">
              <label htmlFor="attendance">Expected attendance</label>
              <input
                id="attendance"
                type="number"
                min="1"
                step="1"
                className={`input num${fieldErrors.attendance ? ' input-error' : ''}`}
                value={form.attendance}
                onChange={(e) => updateField('attendance', e.target.value)}
                required
              />
              {fieldErrors.attendance && (
                <span className="field-error">{fieldErrors.attendance}</span>
              )}
            </div>

            <div className="field">
              <label htmlFor="budget_rupees">Budget limit (₹ INR)</label>
              <input
                id="budget_rupees"
                type="text"
                inputMode="decimal"
                className={`input num${fieldErrors.budget_rupees ? ' input-error' : ''}`}
                value={form.budget_rupees}
                onChange={(e) => updateField('budget_rupees', e.target.value)}
                placeholder="20000"
                required
              />
              <span className="field-hint">
                Example: 20000 for ₹20,000. Stored exactly in paise.
              </span>
              {fieldErrors.budget_rupees && (
                <span className="field-error">{fieldErrors.budget_rupees}</span>
              )}
            </div>

            <div className="field field-full">
              <label htmlFor="requirements">Essential requirements</label>
              <textarea
                id="requirements"
                className="textarea"
                value={form.requirements}
                onChange={(e) => updateField('requirements', e.target.value)}
                placeholder="Describe must-have items that must stay protected during funding cuts (e.g., auditorium venue and projector)."
              />
            </div>
          </div>

          <div className="action-row" style={{ marginTop: 20 }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving
                ? 'Saving...'
                : isEditing
                  ? 'Save event changes'
                  : 'Create event'}
            </button>
            <Link
              to={isEditing ? `/events/${id}` : '/'}
              className="btn btn-secondary"
            >
              Cancel
            </Link>
          </div>
        </form>
      )}
    </div>
  );
}
