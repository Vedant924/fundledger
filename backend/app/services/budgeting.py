"""Deterministic integer-paise budget calculations, validation, and revision."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date


class RevisionInfeasibleError(Exception):
    """Raised when a proposed budget limit cannot satisfy essentials or minimums."""

    def __init__(
        self,
        message: str,
        *,
        shortfall_paise: int,
        essential_total_paise: int,
        minimum_total_paise: int,
        new_budget_paise: int,
        reason_code: str,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.shortfall_paise = shortfall_paise
        self.essential_total_paise = essential_total_paise
        self.minimum_total_paise = minimum_total_paise
        self.new_budget_paise = new_budget_paise
        self.reason_code = reason_code


@dataclass(frozen=True)
class ExpenseSnapshot:
    name: str
    amount_paise: int
    essential: bool
    priority: int
    reason: str
    min_amount_paise: int
    sort_order: int


@dataclass(frozen=True)
class TaskSnapshot:
    title: str
    owner_role: str
    due_date: date
    completed: bool
    sort_order: int


@dataclass(frozen=True)
class BudgetMetrics:
    total_paise: int
    essential_total_paise: int
    optional_total_paise: int
    remaining_paise: int
    feasible: bool
    warnings: list[str]


@dataclass(frozen=True)
class ExpenseDiff:
    name: str
    essential: bool
    priority: int
    old_amount_paise: int
    new_amount_paise: int
    delta_paise: int
    min_amount_paise: int
    reason: str


@dataclass(frozen=True)
class RevisionResult:
    revised_expenses: list[ExpenseSnapshot]
    diffs: list[ExpenseDiff]
    old_total_paise: int
    new_total_paise: int
    savings_paise: int
    note: str


def format_inr(paise: int) -> str:
    """Format integer paise as a readable INR string for server messages."""
    sign = "-" if paise < 0 else ""
    abs_paise = abs(paise)
    rupees, rem = divmod(abs_paise, 100)
    if rem == 0:
        return f"{sign}₹{rupees:,}"
    return f"{sign}₹{rupees:,}.{rem:02d}"


def compute_budget_metrics(
    *,
    budget_paise: int,
    expenses: list[ExpenseSnapshot],
    tasks: list[TaskSnapshot],
    event_date: date,
    requirements: str,
) -> BudgetMetrics:
    total_paise = sum(item.amount_paise for item in expenses)
    essential_total_paise = sum(
        item.amount_paise for item in expenses if item.essential
    )
    optional_total_paise = total_paise - essential_total_paise
    remaining_paise = budget_paise - total_paise

    warnings: list[str] = []
    has_invalid_task_date = False

    if not expenses:
        warnings.append("Add at least one expense item before submitting for review.")
    if requirements.strip() and not any(item.essential for item in expenses):
        warnings.append(
            "Event requirements are listed, but no expense items are marked essential."
        )
    if total_paise > budget_paise:
        warnings.append(
            f"Total expenses ({format_inr(total_paise)}) exceed the budget "
            f"({format_inr(budget_paise)}) by {format_inr(total_paise - budget_paise)}."
        )
    if not tasks:
        warnings.append("No preparation tasks are scheduled for this plan yet.")
    for task in tasks:
        if task.due_date > event_date:
            has_invalid_task_date = True
            warnings.append(
                f"Task '{task.title}' is due on {task.due_date.isoformat()}, "
                f"after the event date ({event_date.isoformat()})."
            )
    for item in expenses:
        if item.min_amount_paise > item.amount_paise:
            warnings.append(
                f"Expense '{item.name}' has a minimum ({format_inr(item.min_amount_paise)}) "
                f"above its current amount ({format_inr(item.amount_paise)})."
            )

    feasible = (
        len(expenses) > 0
        and total_paise <= budget_paise
        and not has_invalid_task_date
    )

    return BudgetMetrics(
        total_paise=total_paise,
        essential_total_paise=essential_total_paise,
        optional_total_paise=optional_total_paise,
        remaining_paise=remaining_paise,
        feasible=feasible,
        warnings=warnings,
    )


def validate_task_dates_within_event(
    tasks: list[TaskSnapshot], event_date: date
) -> list[str]:
    issues: list[str] = []
    for task in tasks:
        if task.due_date > event_date:
            issues.append(
                f"Task '{task.title}' due date ({task.due_date.isoformat()}) "
                f"cannot be after event date ({event_date.isoformat()})."
            )
    return issues


def compute_deterministic_revision(
    *,
    source_expenses: list[ExpenseSnapshot],
    new_budget_paise: int,
    revision_reason: str = "",
) -> RevisionResult:
    """
    Deterministically reduce optional expenses to fit `new_budget_paise`.

    Essential items are strictly preserved. Optional items are reduced starting
    from lowest priority (5 -> 1), then largest reducible headroom, then original
    order. Optional items are never reduced below `min_amount_paise`.
    """
    if new_budget_paise < 0:
        raise ValueError("Budget cannot be negative.")

    # Copy into mutable working list without altering caller data.
    working = [
        {
            "name": item.name,
            "amount_paise": item.amount_paise,
            "original_amount_paise": item.amount_paise,
            "essential": item.essential,
            "priority": item.priority,
            "reason": item.reason,
            "min_amount_paise": item.min_amount_paise,
            "sort_order": item.sort_order,
            "diff_reason": (
                "Preserved (essential)" if item.essential else "Unchanged"
            ),
        }
        for item in source_expenses
    ]

    old_total_paise = sum(item["original_amount_paise"] for item in working)
    essential_total_paise = sum(
        item["original_amount_paise"] for item in working if item["essential"]
    )
    minimum_total_paise = sum(
        item["original_amount_paise"]
        if item["essential"]
        else min(item["original_amount_paise"], item["min_amount_paise"])
        for item in working
    )

    if essential_total_paise > new_budget_paise:
        shortfall = essential_total_paise - new_budget_paise
        raise RevisionInfeasibleError(
            f"Essential costs ({format_inr(essential_total_paise)}) exceed the new "
            f"budget limit ({format_inr(new_budget_paise)}) by {format_inr(shortfall)}. "
            "No revision was saved; adjust requirements or raise the budget limit.",
            shortfall_paise=shortfall,
            essential_total_paise=essential_total_paise,
            minimum_total_paise=minimum_total_paise,
            new_budget_paise=new_budget_paise,
            reason_code="essentials_exceed_budget",
        )

    excess = max(0, old_total_paise - new_budget_paise)
    if excess > 0:
        optional_indices = [
            idx for idx, item in enumerate(working) if not item["essential"]
        ]
        # Lowest priority first (5 before 4 ...), largest reducible amount, original order
        optional_indices.sort(
            key=lambda idx: (
                -working[idx]["priority"],
                -max(
                    0,
                    working[idx]["amount_paise"] - working[idx]["min_amount_paise"],
                ),
                working[idx]["sort_order"],
                idx,
            )
        )

        for idx in optional_indices:
            if excess <= 0:
                break
            item = working[idx]
            reducible = max(0, item["amount_paise"] - item["min_amount_paise"])
            if reducible <= 0:
                item["diff_reason"] = "Already at minimum amount"
                continue
            cut = min(excess, reducible)
            item["amount_paise"] -= cut
            excess -= cut
            reason_suffix = (
                f" ({item['reason']})" if item["reason"] else ""
            )
            if item["amount_paise"] == item["min_amount_paise"]:
                item["diff_reason"] = (
                    f"Reduced by {format_inr(cut)} to minimum{reason_suffix}"
                )
            else:
                item["diff_reason"] = f"Reduced by {format_inr(cut)}{reason_suffix}"

    if excess > 0:
        raise RevisionInfeasibleError(
            f"Minimum optional amounts still prevent fitting {format_inr(new_budget_paise)}. "
            f"Minimum feasible total is {format_inr(minimum_total_paise)} "
            f"(shortfall of {format_inr(excess)}). Original version kept unchanged.",
            shortfall_paise=excess,
            essential_total_paise=essential_total_paise,
            minimum_total_paise=minimum_total_paise,
            new_budget_paise=new_budget_paise,
            reason_code="minimums_prevent_fit",
        )

    revised_expenses: list[ExpenseSnapshot] = []
    diffs: list[ExpenseDiff] = []
    for item in working:
        revised_expenses.append(
            ExpenseSnapshot(
                name=item["name"],
                amount_paise=item["amount_paise"],
                essential=item["essential"],
                priority=item["priority"],
                reason=(
                    item["diff_reason"]
                    if item["amount_paise"] != item["original_amount_paise"]
                    else item["reason"]
                ),
                min_amount_paise=item["min_amount_paise"],
                sort_order=item["sort_order"],
            )
        )
        diffs.append(
            ExpenseDiff(
                name=item["name"],
                essential=item["essential"],
                priority=item["priority"],
                old_amount_paise=item["original_amount_paise"],
                new_amount_paise=item["amount_paise"],
                delta_paise=item["amount_paise"] - item["original_amount_paise"],
                min_amount_paise=item["min_amount_paise"],
                reason=item["diff_reason"],
            )
        )

    new_total_paise = sum(item.amount_paise for item in revised_expenses)
    savings_paise = old_total_paise - new_total_paise
    prefix = f"Revision reason: {revision_reason}. " if revision_reason else ""
    if savings_paise > 0:
        note = (
            f"{prefix}Suggested cuts save {format_inr(savings_paise)} while preserving "
            f"all essential items ({format_inr(essential_total_paise)}). "
            "Review quantities and event scope before submitting."
        )
    else:
        note = (
            f"{prefix}Existing expenses already fit within "
            f"{format_inr(new_budget_paise)}. No cuts were needed."
        )

    return RevisionResult(
        revised_expenses=revised_expenses,
        diffs=diffs,
        old_total_paise=old_total_paise,
        new_total_paise=new_total_paise,
        savings_paise=savings_paise,
        note=note,
    )
