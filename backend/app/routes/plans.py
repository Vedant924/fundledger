"""Plan creation, retrieval, draft updates, and deterministic revision endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import Event, PlanVersion, Task
from app.schemas import (
    CompareExpenseItem,
    CompareTaskItem,
    PlanCreateRequest,
    PlanResponse,
    PlanUpdateRequest,
    RevisionRequest,
    RevisionResponse,
    TaskCompletionUpdate,
    TaskResponse,
    VersionCompareResponse,
)
from app.services.ai_provider import AIProviderError
from app.services.budgeting import RevisionInfeasibleError
from app.services.planning import (
    DomainConflictError,
    DomainValidationError,
    build_plan_response,
    create_plan_for_event,
    create_revision_draft,
    update_draft_plan,
)

router = APIRouter(tags=["plans"])


def _get_plan_or_none(db: Session, plan_id: int) -> PlanVersion | None:
    return (
        db.execute(
            select(PlanVersion)
            .where(PlanVersion.id == plan_id)
            .options(
                selectinload(PlanVersion.event),
                selectinload(PlanVersion.expenses),
                selectinload(PlanVersion.tasks),
                selectinload(PlanVersion.reviews),
            )
        )
        .scalars()
        .first()
    )


@router.post(
    "/events/{event_id}/plans",
    response_model=PlanResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_plan(
    event_id: int, payload: PlanCreateRequest, db: Session = Depends(get_db)
):
    event = db.get(Event, event_id)
    if event is None:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"message": f"Event {event_id} was not found.", "details": []},
        )
    try:
        plan = create_plan_for_event(db, event, payload)
    except AIProviderError as exc:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "message": exc.message,
                "code": exc.code,
                "recoverable": True,
                "details": [{"field": "ai_provider", "issue": exc.code}],
            },
        )
    except DomainValidationError as exc:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"message": exc.message, "details": exc.details},
        )
    loaded = _get_plan_or_none(db, plan.id)
    assert loaded is not None
    return build_plan_response(db, loaded)


@router.get("/plans/{plan_id}", response_model=PlanResponse)
def get_plan(plan_id: int, db: Session = Depends(get_db)):
    plan = _get_plan_or_none(db, plan_id)
    if plan is None:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"message": f"Plan version {plan_id} was not found.", "details": []},
        )
    return build_plan_response(db, plan)


@router.put("/plans/{plan_id}", response_model=PlanResponse)
def update_plan(
    plan_id: int, payload: PlanUpdateRequest, db: Session = Depends(get_db)
):
    plan = _get_plan_or_none(db, plan_id)
    if plan is None:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"message": f"Plan version {plan_id} was not found.", "details": []},
        )
    try:
        updated = update_draft_plan(db, plan, payload)
    except DomainConflictError as exc:
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={"message": str(exc), "details": []},
        )
    except DomainValidationError as exc:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"message": exc.message, "details": exc.details},
        )
    db.expire_all()
    loaded = _get_plan_or_none(db, updated.id)
    assert loaded is not None
    return build_plan_response(db, loaded)


@router.post(
    "/plans/{plan_id}/revisions",
    response_model=RevisionResponse,
    status_code=status.HTTP_201_CREATED,
)
def revise_plan(
    plan_id: int, payload: RevisionRequest, db: Session = Depends(get_db)
):
    plan = _get_plan_or_none(db, plan_id)
    if plan is None:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"message": f"Plan version {plan_id} was not found.", "details": []},
        )
    try:
        return create_revision_draft(db, plan, payload)
    except RevisionInfeasibleError as exc:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={
                "message": exc.message,
                "reason_code": exc.reason_code,
                "shortfall_paise": exc.shortfall_paise,
                "essential_total_paise": exc.essential_total_paise,
                "minimum_total_paise": exc.minimum_total_paise,
                "new_budget_paise": exc.new_budget_paise,
                "details": [
                    {
                        "field": "budget_paise",
                        "issue": exc.message,
                    }
                ],
            },
        )


@router.patch("/plans/{plan_id}/tasks/{task_id}", response_model=TaskResponse)
def toggle_task_completion(
    plan_id: int,
    task_id: int,
    payload: TaskCompletionUpdate,
    db: Session = Depends(get_db),
):
    """Toggle task execution progress without mutating frozen budget/scope."""
    task = (
        db.execute(
            select(Task).where(Task.id == task_id, Task.plan_id == plan_id)
        )
        .scalars()
        .first()
    )
    if task is None:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={
                "message": f"Task {task_id} on plan {plan_id} was not found.",
                "details": [],
            },
        )
    task.completed = payload.completed
    db.commit()
    db.refresh(task)
    return TaskResponse.model_validate(task)


@router.get(
    "/plans/{base_plan_id}/compare/{target_plan_id}",
    response_model=VersionCompareResponse,
)
def compare_plan_versions(
    base_plan_id: int,
    target_plan_id: int,
    db: Session = Depends(get_db),
):
    """Return structured expense and task diffs between any two versions of an event."""
    base_plan = _get_plan_or_none(db, base_plan_id)
    target_plan = _get_plan_or_none(db, target_plan_id)
    if base_plan is None or target_plan is None:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"message": "One or both plan versions were not found.", "details": []},
        )
    if base_plan.event_id != target_plan.event_id:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={
                "message": "Both versions must belong to the same event to compare.",
                "details": [],
            },
        )

    base_exp_map = {e.name.strip().lower(): e for e in base_plan.expenses}
    target_exp_map = {e.name.strip().lower(): e for e in target_plan.expenses}
    ordered_exp_keys: list[str] = []
    for e in base_plan.expenses:
        k = e.name.strip().lower()
        if k not in ordered_exp_keys:
            ordered_exp_keys.append(k)
    for e in target_plan.expenses:
        k = e.name.strip().lower()
        if k not in ordered_exp_keys:
            ordered_exp_keys.append(k)

    expense_diffs: list[CompareExpenseItem] = []
    for key in ordered_exp_keys:
        b = base_exp_map.get(key)
        t = target_exp_map.get(key)
        if b is None and t is not None:
            expense_diffs.append(
                CompareExpenseItem(
                    name=t.name,
                    essential=t.essential,
                    priority=t.priority,
                    base_amount_paise=None,
                    target_amount_paise=t.amount_paise,
                    delta_paise=t.amount_paise,
                    status="added",
                    note=t.reason or "Added in target version",
                )
            )
        elif b is not None and t is None:
            expense_diffs.append(
                CompareExpenseItem(
                    name=b.name,
                    essential=b.essential,
                    priority=b.priority,
                    base_amount_paise=b.amount_paise,
                    target_amount_paise=None,
                    delta_paise=-b.amount_paise,
                    status="removed",
                    note="Removed in target version",
                )
            )
        elif b is not None and t is not None:
            delta = t.amount_paise - b.amount_paise
            changed = delta != 0 or b.essential != t.essential or b.priority != t.priority
            note = (
                "Preserved (essential)"
                if t.essential and not changed
                else t.reason
                if changed
                else "Unchanged"
            )
            expense_diffs.append(
                CompareExpenseItem(
                    name=t.name,
                    essential=t.essential,
                    priority=t.priority,
                    base_amount_paise=b.amount_paise,
                    target_amount_paise=t.amount_paise,
                    delta_paise=delta,
                    status="changed" if changed else "unchanged",
                    note=note,
                )
            )

    base_task_map = {t.title.strip().lower(): t for t in base_plan.tasks}
    target_task_map = {t.title.strip().lower(): t for t in target_plan.tasks}
    ordered_task_keys: list[str] = []
    for t in base_plan.tasks:
        k = t.title.strip().lower()
        if k not in ordered_task_keys:
            ordered_task_keys.append(k)
    for t in target_plan.tasks:
        k = t.title.strip().lower()
        if k not in ordered_task_keys:
            ordered_task_keys.append(k)

    task_diffs: list[CompareTaskItem] = []
    for key in ordered_task_keys:
        b = base_task_map.get(key)
        t = target_task_map.get(key)
        if b is None and t is not None:
            task_diffs.append(
                CompareTaskItem(
                    title=t.title,
                    owner_role=t.owner_role,
                    base_due_date=None,
                    target_due_date=t.due_date,
                    status="added",
                )
            )
        elif b is not None and t is None:
            task_diffs.append(
                CompareTaskItem(
                    title=b.title,
                    owner_role=b.owner_role,
                    base_due_date=b.due_date,
                    target_due_date=None,
                    status="removed",
                )
            )
        elif b is not None and t is not None:
            changed = b.due_date != t.due_date or b.owner_role != t.owner_role
            task_diffs.append(
                CompareTaskItem(
                    title=t.title,
                    owner_role=t.owner_role,
                    base_due_date=b.due_date,
                    target_due_date=t.due_date,
                    status="changed" if changed else "unchanged",
                )
            )

    base_total = sum(e.amount_paise for e in base_plan.expenses)
    target_total = sum(e.amount_paise for e in target_plan.expenses)

    return VersionCompareResponse(
        event_id=base_plan.event_id,
        base_plan_id=base_plan.id,
        base_version_number=base_plan.version_number,
        base_status=base_plan.status,  # type: ignore[arg-type]
        base_budget_paise=base_plan.budget_paise,
        base_total_paise=base_total,
        target_plan_id=target_plan.id,
        target_version_number=target_plan.version_number,
        target_status=target_plan.status,  # type: ignore[arg-type]
        target_budget_paise=target_plan.budget_paise,
        target_total_paise=target_total,
        budget_delta_paise=target_plan.budget_paise - base_plan.budget_paise,
        total_delta_paise=target_total - base_total,
        expense_diffs=expense_diffs,
        task_diffs=task_diffs,
    )

