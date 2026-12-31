"""Event CRUD and idempotent demo loading endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.demo_data import load_demo_event
from app.models import Event, PlanVersion, utcnow
from app.schemas import EventCreate, EventDetail, EventSummary, EventUpdate
from app.services.planning import (
    build_plan_response,
    build_plan_summary,
    clone_plan_for_event_update,
)

router = APIRouter(prefix="/events", tags=["events"])


def _get_event_or_404(db: Session, event_id: int) -> Event | None:
    return (
        db.execute(
            select(Event)
            .where(Event.id == event_id)
            .options(
                selectinload(Event.plan_versions).selectinload(PlanVersion.expenses),
                selectinload(Event.plan_versions).selectinload(PlanVersion.tasks),
                selectinload(Event.plan_versions).selectinload(PlanVersion.reviews),
            )
        )
        .scalars()
        .first()
    )


def _to_event_summary(event: Event) -> EventSummary:
    latest = event.plan_versions[-1] if event.plan_versions else None
    latest_total = sum(e.amount_paise for e in latest.expenses) if latest else None
    return EventSummary(
        id=event.id,
        title=event.title,
        event_date=event.event_date,
        attendance=event.attendance,
        budget_paise=event.budget_paise,
        requirements=event.requirements,
        created_at=event.created_at,
        updated_at=event.updated_at,
        latest_plan_id=latest.id if latest else None,
        latest_version_number=latest.version_number if latest else None,
        latest_status=latest.status if latest else None,  # type: ignore[arg-type]
        latest_budget_paise=latest.budget_paise if latest else None,
        latest_total_paise=latest_total,
    )


def _to_event_detail(db: Session, event: Event) -> EventDetail:
    versions = [build_plan_summary(plan, event) for plan in event.plan_versions]
    latest = event.plan_versions[-1] if event.plan_versions else None
    return EventDetail(
        id=event.id,
        title=event.title,
        event_date=event.event_date,
        attendance=event.attendance,
        budget_paise=event.budget_paise,
        requirements=event.requirements,
        created_at=event.created_at,
        updated_at=event.updated_at,
        versions=versions,
        latest_plan=build_plan_response(db, latest) if latest else None,
    )


@router.get("", response_model=list[EventSummary])
def list_events(db: Session = Depends(get_db)) -> list[EventSummary]:
    events = (
        db.execute(
            select(Event)
            .options(
                selectinload(Event.plan_versions).selectinload(PlanVersion.expenses)
            )
            .order_by(Event.updated_at.desc(), Event.id.desc())
        )
        .scalars()
        .all()
    )
    return [_to_event_summary(e) for e in events]


@router.post("", response_model=EventDetail, status_code=status.HTTP_201_CREATED)
def create_event(
    payload: EventCreate, db: Session = Depends(get_db)
) -> EventDetail:
    now = utcnow()
    event = Event(
        title=payload.title,
        event_date=payload.event_date,
        attendance=payload.attendance,
        budget_paise=payload.budget_paise,
        requirements=payload.requirements,
        created_at=now,
        updated_at=now,
    )
    db.add(event)
    db.commit()
    loaded = _get_event_or_404(db, event.id)
    assert loaded is not None
    return _to_event_detail(db, loaded)


@router.post("/load-demo", response_model=EventDetail)
def load_demo(response: Response, db: Session = Depends(get_db)) -> EventDetail:
    event, created = load_demo_event(db)
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    loaded = _get_event_or_404(db, event.id)
    assert loaded is not None
    return _to_event_detail(db, loaded)


@router.get("/{event_id}", response_model=EventDetail)
def get_event(event_id: int, db: Session = Depends(get_db)):
    event = _get_event_or_404(db, event_id)
    if event is None:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"message": f"Event {event_id} was not found.", "details": []},
        )
    return _to_event_detail(db, event)


@router.put("/{event_id}", response_model=EventDetail)
def update_event(
    event_id: int, payload: EventUpdate, db: Session = Depends(get_db)
):
    event = _get_event_or_404(db, event_id)
    if event is None:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"message": f"Event {event_id} was not found.", "details": []},
        )

    plan_relevant_change = (
        event.budget_paise != payload.budget_paise
        or event.event_date != payload.event_date
        or event.attendance != payload.attendance
        or event.requirements != payload.requirements
    )

    event.title = payload.title
    event.event_date = payload.event_date
    event.attendance = payload.attendance
    event.budget_paise = payload.budget_paise
    event.requirements = payload.requirements
    event.updated_at = utcnow()
    db.commit()

    if plan_relevant_change and event.plan_versions:
        clone_plan_for_event_update(db, event)

    db.expire_all()
    refreshed = _get_event_or_404(db, event_id)
    assert refreshed is not None
    return _to_event_detail(db, refreshed)


@router.delete("/{event_id}")
def delete_event(event_id: int, db: Session = Depends(get_db)):
    event = db.get(Event, event_id)
    if event is None:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"message": f"Event {event_id} was not found.", "details": []},
        )
    deleted_title = event.title
    db.delete(event)
    db.commit()
    return {"deleted": True, "id": event_id, "title": deleted_title}

