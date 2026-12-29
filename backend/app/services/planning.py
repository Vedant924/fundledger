"""Planning, copy-on-write versioning, and revision orchestration service."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.demo_data import build_demo_plan_payload
from app.models import Event, Expense, PlanVersion, Review, Task, utcnow
from app.schemas import (
    ExpenseDiffItem,
    ExpenseInput,
    ExpenseResponse,
    PlanCreateRequest,
    PlanResponse,
    PlanUpdateRequest,
    PlanVersionSummary,
    ReviewResponse,
    RevisionRequest,
    RevisionResponse,
    TaskInput,
    TaskResponse,
)
from app.services.ai_provider import generate_plan_suggestion
from app.services.budgeting import (
    ExpenseSnapshot,
    TaskSnapshot,
    compute_budget_metrics,
    compute_deterministic_revision,
    validate_task_dates_within_event,
)


class DomainConflictError(Exception):
    """Raised on invalid state transitions or edits to frozen versions (HTTP 409)."""


class DomainValidationError(Exception):
    """Raised on domain-level validation failures (HTTP 422)."""

    def __init__(self, message: str, details: list[dict[str, str]] | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details or []


def get_latest_version_number(db: Session, event_id: int) -> int:
    value = db.execute(
        select(func.max(PlanVersion.version_number)).where(
            PlanVersion.event_id == event_id
        )
    ).scalar_one_or_none()
    return int(value or 0)


def _expenses_to_snapshots(expenses: list[Expense]) -> list[ExpenseSnapshot]:
    return [
        ExpenseSnapshot(
            name=e.name,
            amount_paise=e.amount_paise,
            essential=e.essential,
            priority=e.priority,
            reason=e.reason,
            min_amount_paise=e.min_amount_paise,
            sort_order=e.sort_order,
        )
        for e in expenses
    ]


def _tasks_to_snapshots(tasks: list[Task]) -> list[TaskSnapshot]:
    return [
        TaskSnapshot(
            title=t.title,
            owner_role=t.owner_role,
            due_date=t.due_date,
            completed=t.completed,
            sort_order=t.sort_order,
        )
        for t in tasks
    ]


def build_plan_summary(plan: PlanVersion, event: Event) -> PlanVersionSummary:
    metrics = compute_budget_metrics(
        budget_paise=plan.budget_paise,
        expenses=_expenses_to_snapshots(list(plan.expenses)),
        tasks=_tasks_to_snapshots(list(plan.tasks)),
        event_date=event.event_date,
        requirements=event.requirements,
    )
    return PlanVersionSummary(
        id=plan.id,
        event_id=plan.event_id,
        version_number=plan.version_number,
        parent_id=plan.parent_id,
        budget_paise=plan.budget_paise,
        status=plan.status,  # type: ignore[arg-type]
        generation_mode=plan.generation_mode,  # type: ignore[arg-type]
        summary=plan.summary,
        created_at=plan.created_at,
        total_paise=metrics.total_paise,
        remaining_paise=metrics.remaining_paise,
        feasible=metrics.feasible,
    )


def build_plan_response(db: Session, plan: PlanVersion) -> PlanResponse:
    event = plan.event
    latest_version = get_latest_version_number(db, plan.event_id)
    metrics = compute_budget_metrics(
        budget_paise=plan.budget_paise,
        expenses=_expenses_to_snapshots(list(plan.expenses)),
        tasks=_tasks_to_snapshots(list(plan.tasks)),
        event_date=event.event_date,
        requirements=event.requirements,
    )
    return PlanResponse(
        id=plan.id,
        event_id=plan.event_id,
        event_title=event.title,
        event_date=event.event_date,
        event_attendance=event.attendance,
        event_requirements=event.requirements,
        version_number=plan.version_number,
        parent_id=plan.parent_id,
        budget_paise=plan.budget_paise,
        status=plan.status,  # type: ignore[arg-type]
        generation_mode=plan.generation_mode,  # type: ignore[arg-type]
        summary=plan.summary,
        created_at=plan.created_at,
        is_latest=(plan.version_number == latest_version),
        total_paise=metrics.total_paise,
        essential_total_paise=metrics.essential_total_paise,
        optional_total_paise=metrics.optional_total_paise,
        remaining_paise=metrics.remaining_paise,
        feasible=metrics.feasible,
        warnings=metrics.warnings,
        expenses=[ExpenseResponse.model_validate(e) for e in plan.expenses],
        tasks=[TaskResponse.model_validate(t) for t in plan.tasks],
        reviews=[ReviewResponse.model_validate(r) for r in plan.reviews],
    )


def _persist_plan_version(
    db: Session,
    *,
    event: Event,
    parent_id: int | None,
    budget_paise: int,
    generation_mode: str,
    summary: str,
    expenses: list[ExpenseSnapshot],
    tasks: list[TaskSnapshot],
) -> PlanVersion:
    next_version = get_latest_version_number(db, event.id) + 1
    plan = PlanVersion(
        event_id=event.id,
        version_number=next_version,
        parent_id=parent_id,
        budget_paise=budget_paise,
        status="draft",
        generation_mode=generation_mode,
        summary=summary,
        created_at=utcnow(),
    )
    db.add(plan)
    db.flush()

    for idx, exp in enumerate(expenses):
        db.add(
            Expense(
                plan_id=plan.id,
                name=exp.name,
                amount_paise=exp.amount_paise,
                essential=exp.essential,
                priority=exp.priority,
                reason=exp.reason,
                min_amount_paise=exp.min_amount_paise,
                sort_order=idx,
            )
        )

    for idx, task in enumerate(tasks):
        db.add(
            Task(
                plan_id=plan.id,
                title=task.title,
                owner_role=task.owner_role,
                due_date=task.due_date,
                completed=task.completed,
                sort_order=idx,
            )
        )

    event.updated_at = utcnow()
    db.commit()
    db.refresh(plan)
    return plan


def _inputs_to_snapshots(
    expenses: list[ExpenseInput], tasks: list[TaskInput]
) -> tuple[list[ExpenseSnapshot], list[TaskSnapshot]]:
    exp_snaps = [
        ExpenseSnapshot(
            name=e.name,
            amount_paise=e.amount_paise,
            essential=e.essential,
            priority=e.priority,
            reason=e.reason,
            min_amount_paise=e.min_amount_paise,
            sort_order=idx,
        )
        for idx, e in enumerate(expenses)
    ]
    task_snaps = [
        TaskSnapshot(
            title=t.title,
            owner_role=t.owner_role or "Organizer",
            due_date=t.due_date,
            completed=t.completed,
            sort_order=idx,
        )
        for idx, t in enumerate(tasks)
    ]
    return exp_snaps, task_snaps


def create_plan_for_event(
    db: Session, event: Event, payload: PlanCreateRequest
) -> PlanVersion:
    budget_paise = (
        payload.budget_paise if payload.budget_paise is not None else event.budget_paise
    )
    latest = (
        db.execute(
            select(PlanVersion)
            .where(PlanVersion.event_id == event.id)
            .order_by(PlanVersion.version_number.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )
    parent_id = latest.id if latest else None

    if payload.mode == "ai":
        ai_plan = generate_plan_suggestion(
            title=event.title,
            event_date=event.event_date,
            attendance=event.attendance,
            budget_paise=budget_paise,
            requirements=event.requirements,
        )
        exp_snaps, task_snaps = _inputs_to_snapshots(ai_plan.expenses, ai_plan.tasks)
        return _persist_plan_version(
            db,
            event=event,
            parent_id=parent_id,
            budget_paise=budget_paise,
            generation_mode="ai",
            summary=ai_plan.summary,
            expenses=exp_snaps,
            tasks=task_snaps,
        )

    if payload.mode == "demo":
        summary, exp_snaps, task_snaps = build_demo_plan_payload(event.event_date)
        return _persist_plan_version(
            db,
            event=event,
            parent_id=parent_id,
            budget_paise=budget_paise,
            generation_mode="demo",
            summary=summary,
            expenses=exp_snaps,
            tasks=task_snaps,
        )

    # Manual mode
    exp_snaps, task_snaps = _inputs_to_snapshots(payload.expenses, payload.tasks)
    date_issues = validate_task_dates_within_event(task_snaps, event.event_date)
    if date_issues:
        raise DomainValidationError(
            "One or more task due dates are after the event date.",
            details=[{"field": "tasks", "issue": issue} for issue in date_issues],
        )

    return _persist_plan_version(
        db,
        event=event,
        parent_id=parent_id,
        budget_paise=budget_paise,
        generation_mode="manual",
        summary=payload.summary or f"Initial manual plan for {event.title}.",
        expenses=exp_snaps,
        tasks=task_snaps,
    )


def update_draft_plan(
    db: Session, plan: PlanVersion, payload: PlanUpdateRequest
) -> PlanVersion:
    if plan.status != "draft":
        raise DomainConflictError(
            f"Plan version v{plan.version_number} is {plan.status} and frozen. "
            "Create a new draft via revision instead of overwriting it."
        )
    latest_version = get_latest_version_number(db, plan.event_id)
    if plan.version_number < latest_version:
        raise DomainConflictError(
            f"Plan version v{plan.version_number} is superseded by v{latest_version}. "
            "Edit the latest draft instead."
        )

    exp_snaps, task_snaps = _inputs_to_snapshots(payload.expenses, payload.tasks)
    date_issues = validate_task_dates_within_event(task_snaps, plan.event.event_date)
    if date_issues:
        raise DomainValidationError(
            "One or more task due dates are after the event date.",
            details=[{"field": "tasks", "issue": issue} for issue in date_issues],
        )

    plan.summary = payload.summary
    plan.budget_paise = payload.budget_paise

    # Replace child items atomically within the same transaction.
    for old_exp in list(plan.expenses):
        db.delete(old_exp)
    for old_task in list(plan.tasks):
        db.delete(old_task)
    db.flush()

    for idx, exp in enumerate(exp_snaps):
        db.add(
            Expense(
                plan_id=plan.id,
                name=exp.name,
                amount_paise=exp.amount_paise,
                essential=exp.essential,
                priority=exp.priority,
                reason=exp.reason,
                min_amount_paise=exp.min_amount_paise,
                sort_order=idx,
            )
        )
    for idx, task in enumerate(task_snaps):
        db.add(
            Task(
                plan_id=plan.id,
                title=task.title,
                owner_role=task.owner_role,
                due_date=task.due_date,
                completed=task.completed,
                sort_order=idx,
            )
        )

    plan.event.updated_at = utcnow()
    db.commit()
    db.refresh(plan)
    return plan


def create_revision_draft(
    db: Session, source_plan: PlanVersion, payload: RevisionRequest
) -> RevisionResponse:
    event = source_plan.event
    source_expenses = _expenses_to_snapshots(list(source_plan.expenses))
    source_tasks = _tasks_to_snapshots(list(source_plan.tasks))
    old_total = sum(e.amount_paise for e in source_expenses)

    if payload.clone_only:
        summary_note = (
            payload.reason
            if payload.reason
            else f"New editable draft based on v{source_plan.version_number}."
        )
        new_plan = _persist_plan_version(
            db,
            event=event,
            parent_id=source_plan.id,
            budget_paise=payload.budget_paise,
            generation_mode=source_plan.generation_mode,
            summary=summary_note,
            expenses=source_expenses,
            tasks=source_tasks,
        )
        diffs = [
            ExpenseDiffItem(
                name=e.name,
                essential=e.essential,
                priority=e.priority,
                old_amount_paise=e.amount_paise,
                new_amount_paise=e.amount_paise,
                delta_paise=0,
                min_amount_paise=e.min_amount_paise,
                reason="Copied from prior version",
            )
            for e in source_expenses
        ]
        return RevisionResponse(
            plan=build_plan_response(db, new_plan),
            source_plan_id=source_plan.id,
            source_version_number=source_plan.version_number,
            old_budget_paise=source_plan.budget_paise,
            new_budget_paise=payload.budget_paise,
            old_total_paise=old_total,
            new_total_paise=old_total,
            savings_paise=0,
            note=summary_note,
            diffs=diffs,
        )

    result = compute_deterministic_revision(
        source_expenses=source_expenses,
        new_budget_paise=payload.budget_paise,
        revision_reason=payload.reason,
    )

    new_summary = (
        f"Revised from v{source_plan.version_number} "
        f"({payload.reason or 'budget updated'}). {result.note}"
    ).strip()

    new_plan = _persist_plan_version(
        db,
        event=event,
        parent_id=source_plan.id,
        budget_paise=payload.budget_paise,
        generation_mode=source_plan.generation_mode,
        summary=new_summary,
        expenses=result.revised_expenses,
        tasks=source_tasks,
    )

    return RevisionResponse(
        plan=build_plan_response(db, new_plan),
        source_plan_id=source_plan.id,
        source_version_number=source_plan.version_number,
        old_budget_paise=source_plan.budget_paise,
        new_budget_paise=payload.budget_paise,
        old_total_paise=result.old_total_paise,
        new_total_paise=result.new_total_paise,
        savings_paise=result.savings_paise,
        note=result.note,
        diffs=[
            ExpenseDiffItem(
                name=d.name,
                essential=d.essential,
                priority=d.priority,
                old_amount_paise=d.old_amount_paise,
                new_amount_paise=d.new_amount_paise,
                delta_paise=d.delta_paise,
                min_amount_paise=d.min_amount_paise,
                reason=d.reason,
            )
            for d in result.diffs
        ],
    )


def clone_plan_for_event_update(db: Session, event: Event) -> PlanVersion | None:
    """When event details change on an event with plans, spawn a visible new draft."""
    latest = (
        db.execute(
            select(PlanVersion)
            .where(PlanVersion.event_id == event.id)
            .order_by(PlanVersion.version_number.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )
    if latest is None:
        return None

    return _persist_plan_version(
        db,
        event=event,
        parent_id=latest.id,
        budget_paise=event.budget_paise,
        generation_mode=latest.generation_mode,
        summary=(
            f"Updated from event details change (based on v{latest.version_number}). "
            "Review expenses and task due dates before submitting."
        ),
        expenses=_expenses_to_snapshots(list(latest.expenses)),
        tasks=_tasks_to_snapshots(list(latest.tasks)),
    )
