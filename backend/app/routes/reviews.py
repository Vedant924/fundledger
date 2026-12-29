"""Review submission and history endpoints tied to exact plan versions."""

from __future__ import annotations

from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import PlanVersion, Review
from app.schemas import ReviewRequest, ReviewResponse
from app.services.planning import (
    DomainConflictError,
    DomainValidationError,
    build_plan_response,
)
from app.services.reviews import apply_review_decision

router = APIRouter(prefix="/plans", tags=["reviews"])


def _get_plan_with_details(db: Session, plan_id: int) -> PlanVersion | None:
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


@router.get("/{plan_id}/reviews", response_model=list[ReviewResponse])
def list_reviews(plan_id: int, db: Session = Depends(get_db)):
    plan = db.get(PlanVersion, plan_id)
    if plan is None:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"message": f"Plan version {plan_id} was not found.", "details": []},
        )
    reviews = (
        db.execute(
            select(Review)
            .where(Review.plan_id == plan_id)
            .order_by(Review.created_at.asc(), Review.id.asc())
        )
        .scalars()
        .all()
    )
    return [ReviewResponse.model_validate(r) for r in reviews]


@router.post("/{plan_id}/reviews")
def create_review(
    plan_id: int, payload: ReviewRequest, db: Session = Depends(get_db)
):
    plan = _get_plan_with_details(db, plan_id)
    if plan is None:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"message": f"Plan version {plan_id} was not found.", "details": []},
        )
    try:
        review = apply_review_decision(db, plan, payload)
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
    refreshed = _get_plan_with_details(db, plan_id)
    assert refreshed is not None
    return {
        "plan": build_plan_response(db, refreshed).model_dump(mode="json"),
        "review": ReviewResponse.model_validate(review).model_dump(mode="json"),
    }
