"""Plan creation, retrieval, draft updates, and deterministic revision endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import Event, PlanVersion
from app.schemas import (
    PlanCreateRequest,
    PlanResponse,
    PlanUpdateRequest,
    RevisionRequest,
    RevisionResponse,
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
