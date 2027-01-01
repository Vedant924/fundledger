const API_BASE = '/api';

export class ApiError extends Error {
  constructor(status, payload) {
    super(payload?.message || payload?.detail || `Request failed with status ${status}`);
    this.status = status;
    this.payload = payload || {};
    this.details = Array.isArray(payload?.details) ? payload.details : [];
  }
}

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!response.ok) {
    throw new ApiError(response.status, data);
  }
  return data;
}

export const api = {
  health: () => request('/health'),
  listEvents: () => request('/events'),
  getEvent: (id) => request(`/events/${id}`),
  createEvent: (body) =>
    request('/events', { method: 'POST', body: JSON.stringify(body) }),
  updateEvent: (id, body) =>
    request(`/events/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteEvent: (id) => request(`/events/${id}`, { method: 'DELETE' }),
  loadDemo: () => request('/events/load-demo', { method: 'POST' }),
  loadShowcase: () => request('/events/load-showcase', { method: 'POST' }),
  getInsights: () => request('/events/insights'),
  getLedger: (id) => request(`/events/${id}/ledger`),
  addMember: (id, body) => request(`/events/${id}/members`, { method: 'POST', body: JSON.stringify(body) }),
  updateMember: (id, memberId, body) => request(`/events/${id}/members/${memberId}`, { method: 'PUT', body: JSON.stringify(body) }),
  addSpending: (id, body) => request(`/events/${id}/spending`, { method: 'POST', body: JSON.stringify(body) }),
  updateSpending: (id, entryId, body) => request(`/events/${id}/spending/${entryId}`, { method: 'PUT', body: JSON.stringify(body) }),
  createPlan: (eventId, body) =>
    request(`/events/${eventId}/plans`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getPlan: (planId) => request(`/plans/${planId}`),
  updatePlan: (planId, body) =>
    request(`/plans/${planId}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  revisePlan: (planId, body) =>
    request(`/plans/${planId}/revisions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  toggleTaskCompletion: (planId, taskId, completed) =>
    request(`/plans/${planId}/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed }),
    }),
  comparePlans: (basePlanId, targetPlanId) =>
    request(`/plans/${basePlanId}/compare/${targetPlanId}`),
  submitReview: (planId, body) =>
    request(`/plans/${planId}/reviews`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listReviews: (planId) => request(`/plans/${planId}/reviews`),
};

function csvEscape(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function exportPlanCsv(plan) {
  const header = ['Item', 'Type', 'Priority', 'Amount (INR)', 'Min (INR)', 'Rationale'];
  const rows = plan.expenses.map((e) => [
    e.name,
    e.essential ? 'Essential' : 'Optional',
    e.priority,
    paiseToRupeeInput(e.amount_paise),
    paiseToRupeeInput(e.min_amount_paise || 0),
    e.reason || '',
  ]);
  rows.push(['', '', '', '', '', '']);
  rows.push(['Budget limit', '', '', paiseToRupeeInput(plan.budget_paise), '', '']);
  rows.push(['Planned total', '', '', paiseToRupeeInput(plan.total_paise), '', '']);
  rows.push(['Remaining', '', '', paiseToRupeeInput(plan.remaining_paise), '', '']);

  const csv = [header, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeTitle = (plan.event_title || 'campusops')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  a.href = url;
  a.download = `${safeTitle || 'plan'}-v${plan.version_number}-budget.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Exact integer paise formatting & parsing (avoids float rounding errors).
const inrWhole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export function formatINR(paise) {
  if (typeof paise !== 'number' || Number.isNaN(paise)) return '₹0';
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  if (rem === 0) return `${sign}₹${inrWhole.format(rupees)}`;
  return `${sign}₹${inrWhole.format(rupees)}.${String(rem).padStart(2, '0')}`;
}

export function paiseToRupeeInput(paise) {
  if (typeof paise !== 'number' || Number.isNaN(paise)) return '0';
  const rupees = Math.floor(paise / 100);
  const rem = paise % 100;
  if (rem === 0) return String(rupees);
  return `${rupees}.${String(rem).padStart(2, '0').replace(/0$/, '')}`;
}

/**
 * Parse a rupee string (e.g. "20000" or "1250.50") strictly into integer paise.
 * Returns null if invalid or negative.
 */
export function parseRupeesToPaise(raw) {
  const cleaned = String(raw ?? '').replaceAll(',', '').trim();
  if (!cleaned) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const paddedFrac = frac.padEnd(2, '0');
  return Number(whole) * 100 + Number(paddedFrac);
}

export function formatDate(isoDate) {
  if (!isoDate) return '—';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTimestamp(isoString) {
  if (!isoString) return '—';
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return isoString;
  return parsed.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function statusLabel(status) {
  switch (status) {
    case 'draft':
      return 'Draft';
    case 'pending':
      return 'Pending review';
    case 'changes_requested':
      return 'Changes requested';
    case 'approved':
      return 'Approved';
    default:
      return 'No plan yet';
  }
}

export function decisionLabel(decision) {
  switch (decision) {
    case 'submitted':
      return 'Submitted for review';
    case 'approved':
      return 'Approved';
    case 'changes_requested':
      return 'Changes requested';
    default:
      return decision;
  }
}

export function modeLabel(mode) {
  switch (mode) {
    case 'ai':
      return 'AI draft';
    case 'demo':
      return 'Fictional demo';
    case 'manual':
      return 'Manual plan';
    default:
      return mode;
  }
}
