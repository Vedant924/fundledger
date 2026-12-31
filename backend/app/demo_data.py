"""Idempotent fictional demo dataset for Campus Innovation Day."""

from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Event, Expense, PlanVersion, Review, Task, utcnow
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


def _ensure_event_with_plan(
    db: Session,
    *,
    title: str,
    event_date: date,
    attendance: int,
    budget_paise: int,
    requirements: str,
    summary: str,
    status: str,
    expenses: list[ExpenseSnapshot],
    tasks: list[TaskSnapshot],
    reviews: list[tuple[str, str]],
) -> bool:
    """Idempotently create a showcase event with one plan version and review history."""
    existing = (
        db.execute(select(Event).where(Event.title == title).limit(1))
        .scalars()
        .first()
    )
    if existing is not None:
        return False

    now = utcnow()
    event = Event(
        title=title,
        event_date=event_date,
        attendance=attendance,
        budget_paise=budget_paise,
        requirements=requirements,
        created_at=now,
        updated_at=now,
    )
    db.add(event)
    db.flush()

    plan = PlanVersion(
        event_id=event.id,
        version_number=1,
        parent_id=None,
        budget_paise=budget_paise,
        status=status,
        generation_mode="demo",
        summary=summary,
        created_at=now,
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
    for decision, comment in reviews:
        db.add(
            Review(
                plan_id=plan.id,
                decision=decision,
                comment=comment,
                created_at=now,
            )
        )

    db.commit()
    return True


def load_showcase_events(db: Session) -> dict:
    """
    Idempotently load a 3-event fictional portfolio so the board feels alive
    for live demonstrations (draft/approved/pending review states).
    """
    created_count = 0
    _, created_demo = load_demo_event(db)
    if created_demo:
        created_count += 1

    # 2. Robotics Buildathon — Pending faculty review (lights up live dock badge)
    if _ensure_event_with_plan(
        db,
        title="Robotics Buildathon",
        event_date=date(2027, 3, 6),
        attendance=80,
        budget_paise=3_500_000,  # ₹35,000
        requirements="Workbench power strips, microcontroller kits, and soldering safety gear are essential.",
        summary="Fictional 24-hour hardware buildathon awaiting faculty approval. Safety gear and kits are locked as essential.",
        status="pending",
        expenses=[
            ExpenseSnapshot("Microcontroller Kits", 1_400_000, True, 1, "Essential starter hardware for 20 teams", 1_400_000, 0),
            ExpenseSnapshot("Power & Safety Gear", 600_000, True, 1, "Essential extension boards, mats, and goggles", 600_000, 1),
            ExpenseSnapshot("Overnight Meals", 900_000, False, 2, "Dinner, coffee, and breakfast boxes", 450_000, 2),
            ExpenseSnapshot("Mentor Mementos", 300_000, False, 4, "Optional printed plaques for guest judges", 50_000, 3),
            ExpenseSnapshot("Event Stickers & Merch", 300_000, False, 5, "Swag packs for participants", 0, 4),
        ],
        tasks=[
            TaskSnapshot("Reserve lab benches and verify power load", "Safety lead", date(2027, 2, 20), True, 0),
            TaskSnapshot("Order 20 microcontroller starter kits", "Procurement lead", date(2027, 2, 22), True, 1),
            TaskSnapshot("Confirm overnight catering vendor", "Hospitality lead", date(2027, 3, 1), False, 2),
            TaskSnapshot("Brief student volunteers on lab safety", "Club president", date(2027, 3, 4), False, 3),
        ],
        reviews=[
            ("submitted", "Submitted ₹35,000 buildathon plan with essential hardware and safety items locked."),
        ],
    ):
        created_count += 1

    # 3. Acoustic Evening Showcase — Approved with partial execution progress
    if _ensure_event_with_plan(
        db,
        title="Acoustic Evening Showcase",
        event_date=date(2027, 2, 26),
        attendance=150,
        budget_paise=1_800_000,  # ₹18,000
        requirements="Outdoor sound PA rig and stage lighting are essential.",
        summary="Fictional open-air student music evening approved after trimming lighting rentals and print posters.",
        status="approved",
        expenses=[
            ExpenseSnapshot("PA Sound Rig", 750_000, True, 1, "Essential microphones, mixer, and speakers", 750_000, 0),
            ExpenseSnapshot("Stage Lighting", 350_000, True, 1, "Essential warm stage wash lights", 350_000, 1),
            ExpenseSnapshot("Seating & Mats", 300_000, False, 3, "Amphitheater cushions and aisle markers", 150_000, 2),
            ExpenseSnapshot("Chai & Snacks Bar", 250_000, False, 4, "Light evening refreshments for audience", 100_000, 3),
            ExpenseSnapshot("Digital Teaser Posters", 150_000, False, 5, "Social reels and campus QR banners", 0, 4),
        ],
        tasks=[
            TaskSnapshot("Submit amphitheater sound permit", "Logistics lead", date(2027, 2, 10), True, 0),
            TaskSnapshot("Finalize acoustic performer lineup", "Program lead", date(2027, 2, 14), True, 1),
            TaskSnapshot("Run PA soundcheck before sunset", "Audio engineer", date(2027, 2, 26), False, 2),
            TaskSnapshot("Coordinate entry QR scan desk", "Volunteer lead", date(2027, 2, 25), False, 3),
        ],
        reviews=[
            ("submitted", "Submitted streamlined ₹18,000 acoustic showcase budget."),
            ("approved", "Clean breakdown with essential sound and lighting protected. Approved for execution."),
        ],
    ):
        created_count += 1

    return {"created": created_count}

