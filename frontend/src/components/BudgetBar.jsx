import { formatINR } from '../api/client';

export default function BudgetBar({ budgetPaise, essentialPaise, totalPaise }) {
  const safeBudget = Math.max(0, Number(budgetPaise || 0));
  const safeEssential = Math.max(0, Number(essentialPaise || 0));
  const safeTotal = Math.max(0, Number(totalPaise || 0));
  const optionalPaise = Math.max(0, safeTotal - safeEssential);
  const remainingPaise = safeBudget - safeTotal;
  const overBudget = remainingPaise < 0;

  const scale = Math.max(safeBudget, safeTotal, 1);
  const essPct = (safeEssential / scale) * 100;
  const optPct = (optionalPaise / scale) * 100;
  const bufPct = !overBudget ? (remainingPaise / scale) * 100 : 0;

  return (
    <div className="alloc-wrap" aria-label="Budget allocation breakdown">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          fontSize: 13,
        }}
      >
        <strong>Budget allocation</strong>
        <span className="num muted">
          {safeBudget > 0
            ? `${Math.round((safeTotal / safeBudget) * 100)}% of limit allocated`
            : 'No budget limit set'}
        </span>
      </div>
      <div className="alloc-track">
        {safeEssential > 0 && (
          <div
            className="alloc-seg essential"
            style={{ width: `${essPct}%` }}
            title={`Protected essentials: ${formatINR(safeEssential)}`}
          />
        )}
        {optionalPaise > 0 && (
          <div
            className={`alloc-seg ${overBudget ? 'over' : 'optional'}`}
            style={{ width: `${optPct}%` }}
            title={`Optional spend: ${formatINR(optionalPaise)}`}
          />
        )}
        {bufPct > 0 && (
          <div
            className="alloc-seg buffer"
            style={{ width: `${bufPct}%` }}
            title={`Remaining buffer: ${formatINR(remainingPaise)}`}
          />
        )}
      </div>
      <div className="alloc-legend num">
        <span>
          <span
            className="alloc-dot"
            style={{ background: 'var(--essential-color)' }}
          />
          Essentials: {formatINR(safeEssential)}
        </span>
        <span>
          <span
            className="alloc-dot"
            style={{ background: overBudget ? '#c13b3b' : 'var(--optional-color)' }}
          />
          Optional: {formatINR(optionalPaise)}
        </span>
        {overBudget ? (
          <span style={{ color: 'var(--changes-fg)', fontWeight: 600 }}>
            Over budget by {formatINR(Math.abs(remainingPaise))}
          </span>
        ) : (
          <span>
            <span
              className="alloc-dot"
              style={{ background: 'var(--buffer-color)' }}
            />
            Remaining: {formatINR(remainingPaise)}
          </span>
        )}
      </div>
    </div>
  );
}
