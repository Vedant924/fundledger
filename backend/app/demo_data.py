"""Idempotent fictional demo dataset for Campus Innovation Day."""

from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Event, Expense, PlanVersion, Task, utcnow
from app.services.budgeting import ExpenseSnapshot, TaskSnapshot

DEMO_EVENT_TITLE = "Campus Innovation Day"
DEMO_EVENT_DATE = date(2027, 2, 12)
DEMO_EVENT_ATTENDANCE = 100
DEMO_INITIAL_BUDGET_PAISE = 2_000_000  # ₹20,000
DEMO_REQUIREMENTS = (
    "Auditorium venue and presentation AV equipment are essential for student demos."
)


def build_demo_plan_payload(
    event_date: date,
) -> tuple[str, list[ExpenseSnapshot], list[TaskSnapshot]]:
    """
    Return explicitly labeled fictional demo expenses and tasks.

    With these priorities and minimums, reducing ₹20,000 -> ₹12,000 via the
    deterministic priority algorithm preserves Venue (₹5,000) and Equipment
    (₹3,000), and reduces Decorations to ₹500, Promotion to ₹1,000, and
    Refreshments to ₹2,500.
    """
    summary = (
        "Fictional demo plan for Campus Innovation Day (₹20,000 initial budget). "
        "Venue and AV equipment are essential; optional items include minimum bounds "
        "to demonstrate a deterministic cut down to ₹12,000."
    )
    expenses = [
        ExpenseSnapshot(
            name="Venue",
            amount_paise=500_000,  # ₹5,000
            essential=True,
            priority=1,
            reason="Essential auditorium booking for 100 attendees",
            min_amount_paise=500_000,
            sort_order=0,
        ),
        ExpenseSnapshot(
            name="Equipment",
            amount_paise=300_000,  # ₹3,000
            essential=True,
            priority=1,
            reason="Essential projector, mic, and AV setup",
            min_amount_paise=300_000,
            sort_order=1,
        ),
        ExpenseSnapshot(
            name="Refreshments",
            amount_paise=600_000,  # ₹6,000
            essential=False,
            priority=3,
            reason="Reduce catering menu or move to tea/snacks only",
            min_amount_paise=250_000,  # ₹2,500
            sort_order=2,
        ),
        ExpenseSnapshot(
            name="Decorations",
            amount_paise=300_000,  # ₹3,000
            essential=False,
            priority=5,
            reason="Simplify stage banner and table signage",
            min_amount_paise=50_000,  # ₹500
            sort_order=3,
        ),
        ExpenseSnapshot(
            name="Promotion",
            amount_paise=300_000,  # ₹3,000
            essential=False,
            priority=4,
            reason="Move posters and flyers to online channels",
            min_amount_paise=100_000,  # ₹1,000
            sort_order=4,
        ),
    ]
    tasks = [
        TaskSnapshot(
            title="Confirm auditorium booking and seating plan",
            owner_role="Logistics lead",
            due_date=event_date - timedelta(days=14),
            completed=False,
            sort_order=0,
        ),
        TaskSnapshot(
            title="Test projector, microphones, and stage HDMI",
            owner_role="Tech coordinator",
            due_date=event_date - timedelta(days=3),
            completed=False,
            sort_order=1,
        ),
        TaskSnapshot(
            title="Finalize catering headcount and vendor quote",
            owner_role="Hospitality lead",
            due_date=event_date - timedelta(days=5),
            completed=False,
            sort_order=2,
        ),
        TaskSnapshot(
            title="Publish digital event schedule and registration link",
            owner_role="Outreach lead",
            due_date=event_date - timedelta(days=10),
            completed=False,
            sort_order=3,
        ),
    ]
    return summary, expenses, tasks


def load_demo_event(db: Session) -> tuple[Event, bool]:
    """
    Idempotently create the fictional Campus Innovation Day event + v1 demo draft.

    Returns (event, created_flag). Repeated clicks return the existing record.
    """
    existing = (
        db.execute(
            select(Event)
            .where(Event.title == DEMO_EVENT_TITLE)
            .order_by(Event.id.asc())
            .limit(1)
        )
        .scalars()
        .first()
    )
    if existing is not None:
        return existing, False

    now = utcnow()
    event = Event(
        title=DEMO_EVENT_TITLE,
        event_date=DEMO_EVENT_DATE,
        attendance=DEMO_EVENT_ATTENDANCE,
        budget_paise=DEMO_INITIAL_BUDGET_PAISE,
        requirements=DEMO_REQUIREMENTS,
        created_at=now,
        updated_at=now,
    )
    db.add(event)
    db.flush()

    summary, exp_snaps, task_snaps = build_demo_plan_payload(DEMO_EVENT_DATE)
    plan = PlanVersion(
        event_id=event.id,
        version_number=1,
        parent_id=None,
        budget_paise=DEMO_INITIAL_BUDGET_PAISE,
        status="draft",
        generation_mode="demo",
        summary=summary,
        created_at=now,
    )
    db.add(plan)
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

    db.commit()
    db.refresh(event)
    return event, True
