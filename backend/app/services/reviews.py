"""Review workflow state machine tied strictly to exact plan versions."""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.models import PlanVersion, Review, utcnow
from app.schemas import ReviewRequest
from app.services.budgeting import ExpenseSnapshot, TaskSnapshot, compute_budget_metrics
from app.services.planning import (
    DomainConflictError,
    DomainValidationError,
    get_latest_version_number,
)


def apply_review_decision(
    db: Session, plan: PlanVersion, payload: ReviewRequest
) -> Review:
    """
    Validate and record a review transition on `plan`.

    Allowed transitions on the latest version only:
      - draft   -> pending   (submitted; requires feasible plan)
      - pending -> approved  (approved; requires feasible plan)
      - pending -> changes_requested (requires non-empty comment)
    """
    latest_version = get_latest_version_number(db, plan.event_id)
    if plan.version_number < latest_version:
        raise DomainConflictError(
            f"Cannot review superseded version v{plan.version_number}; "
            f"latest version is v{latest_version}."
        )

    decision = payload.decision
    comment = payload.comment.strip()

    if decision == "submitted":
        if plan.status != "draft":
            raise DomainConflictError(
                f"Only a draft plan can be submitted (current status: {plan.status})."
            )
        metrics = _compute_plan_metrics(plan)
        if not metrics.feasible:
            raise DomainConflictError(
                "Plan is not feasible and cannot be submitted. "
                + (" ".join(metrics.warnings) if metrics.warnings else "")
            )
        plan.status = "pending"

    elif decision == "approved":
        if plan.status != "pending":
            raise DomainConflictError(
                f"Only a pending plan can be approved (current status: {plan.status})."
            )
        metrics = _compute_plan_metrics(plan)
        if not metrics.feasible:
            raise DomainConflictError(
                "Cannot approve an infeasible plan. "
                + (" ".join(metrics.warnings) if metrics.warnings else "")
            )
        plan.status = "approved"

    elif decision == "changes_requested":
        if plan.status != "pending":
            raise DomainConflictError(
                "Changes can only be requested on a pending plan "
                f"(current status: {plan.status})."
            )
        if not comment:
            raise DomainValidationError(
                "A comment is required when requesting changes.",
                details=[
                    {
                        "field": "comment",
                        "issue": "Explain what the organizer should adjust.",
                    }
                ],
            )
        plan.status = "changes_requested"

    review = Review(
        plan_id=plan.id,
        decision=decision,
        comment=comment,
        created_at=utcnow(),
    )
    db.add(review)
    plan.event.updated_at = utcnow()
    db.commit()
    db.refresh(plan)
    db.refresh(review)
    return review


def _compute_plan_metrics(plan: PlanVersion):
    expenses = [
        ExpenseSnapshot(
            name=e.name,
            amount_paise=e.amount_paise,
            essential=e.essential,
            priority=e.priority,
            reason=e.reason,
            min_amount_paise=e.min_amount_paise,
            sort_order=e.sort_order,
        )
        for e in plan.expenses
    ]
    tasks = [
        TaskSnapshot(
            title=t.title,
            owner_role=t.owner_role,
            due_date=t.due_date,
            completed=t.completed,
            sort_order=t.sort_order,
        )
        for t in plan.tasks
    ]
    return compute_budget_metrics(
        budget_paise=plan.budget_paise,
        expenses=expenses,
        tasks=tasks,
        event_date=plan.event.event_date,
        requirements=plan.event.requirements,
    )
