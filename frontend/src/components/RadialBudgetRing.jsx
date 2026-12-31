import { formatINR } from '../api/client';

/**
 * Animated SVG radial budget allocation donut matched to Cinema/Studio color grading.
 */
export default function RadialBudgetRing({
  budgetPaise,
  essentialPaise,
  optionalPaise,
  size = 176,
  stroke = 16,
  label = 'Allocated',
}) {
  const safeBudget = Math.max(0, Number(budgetPaise || 0));
  const safeEss = Math.max(0, Number(essentialPaise || 0));
  const safeOpt = Math.max(0, Number(optionalPaise || 0));
  const total = safeEss + safeOpt;
  const remaining = safeBudget - total;
  const over = remaining < 0;
  const pct = safeBudget > 0 ? Math.round((total / safeBudget) * 100) : 0;

  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const denom = Math.max(safeBudget, total, 1);

  const essLen = (safeEss / denom) * circ;
  const optLen = (safeOpt / denom) * circ;
  const bufLen = !over ? (Math.max(0, remaining) / denom) * circ : 0;

  return (
    <div
      className="radial-ring-wrap"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${pct}% of budget allocated: ${formatINR(safeEss)} essentials, ${formatINR(safeOpt)} optional`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(128,148,180,0.18)"
          strokeWidth={stroke}
        />
        {essLen > 0 && (
          <circle
            className="ring-arc"
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--essential-dot)"
            strokeWidth={stroke}
            strokeDasharray={`${essLen} ${circ}`}
            strokeDashoffset={0}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
        {optLen > 0 && (
          <circle
            className="ring-arc"
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={over ? '#ef4444' : 'var(--optional-dot)'}
            strokeWidth={stroke}
            strokeDasharray={`${optLen} ${circ}`}
            strokeDashoffset={-essLen}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
        {bufLen > 0 && (
          <circle
            className="ring-arc"
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--buffer-dot)"
            strokeWidth={stroke}
            strokeDasharray={`${bufLen} ${circ}`}
            strokeDashoffset={-(essLen + optLen)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </svg>
      <div className="radial-center">
        <div
          className="radial-pct num"
          style={{ color: over ? 'var(--changes-fg)' : 'var(--ink)' }}
        >
          {pct}%
        </div>
        <div className="radial-label">{over ? 'Over budget' : label}</div>
      </div>
    </div>
  );
}
