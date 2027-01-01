"""Organization budget allocations and actual spending ledger."""

from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import BudgetMember, Event, SpendingEntry

router = APIRouter(prefix="/events/{event_id}", tags=["spending"])


class MemberInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    allocation_paise: int = Field(ge=0)


class SpendingInput(BaseModel):
    description: str = Field(min_length=1, max_length=200)
    category: str = Field(default="Other", min_length=1, max_length=60)
    amount_paise: int = Field(gt=0)
    spent_on: date
    member_id: int | None = None


def _event(db: Session, event_id: int) -> Event:
    event = db.get(Event, event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Budget workspace not found")
    return event


def _member(db: Session, event_id: int, member_id: int) -> BudgetMember:
    member = db.get(BudgetMember, member_id)
    if member is None or member.event_id != event_id:
        raise HTTPException(status_code=404, detail="Person not found in this budget")
    return member


def _member_json(member: BudgetMember, spent: int) -> dict:
    return {
        "id": member.id,
        "name": member.name,
        "allocation_paise": member.allocation_paise,
        "spent_paise": spent,
        "remaining_paise": member.allocation_paise - spent,
    }


def _entry_json(entry: SpendingEntry) -> dict:
    return {
        "id": entry.id,
        "description": entry.description,
        "category": entry.category,
        "amount_paise": entry.amount_paise,
        "spent_on": entry.spent_on.isoformat(),
        "member_id": entry.member_id,
        "member_name": entry.member.name if entry.member else None,
    }


@router.get("/ledger")
def get_ledger(event_id: int, db: Session = Depends(get_db)) -> dict:
    event = _event(db, event_id)
    members = db.scalars(select(BudgetMember).where(BudgetMember.event_id == event_id).order_by(BudgetMember.id)).all()
    entries = db.scalars(select(SpendingEntry).where(SpendingEntry.event_id == event_id).order_by(SpendingEntry.spent_on.desc(), SpendingEntry.id.desc())).all()
    spent_by_member = {member.id: 0 for member in members}
    by_category: dict[str, int] = {}
    for entry in entries:
        if entry.member_id is not None:
            spent_by_member[entry.member_id] = spent_by_member.get(entry.member_id, 0) + entry.amount_paise
        by_category[entry.category] = by_category.get(entry.category, 0) + entry.amount_paise
    spent = sum(entry.amount_paise for entry in entries)
    allocated = sum(member.allocation_paise for member in members)
    return {
        "budget_paise": event.budget_paise,
        "allocated_paise": allocated,
        "unallocated_paise": event.budget_paise - allocated,
        "spent_paise": spent,
        "remaining_paise": event.budget_paise - spent,
        "members": [_member_json(member, spent_by_member[member.id]) for member in members],
        "entries": [_entry_json(entry) for entry in entries],
        "by_category": [{"name": name, "amount_paise": amount} for name, amount in sorted(by_category.items(), key=lambda pair: -pair[1])],
    }


@router.post("/members", status_code=201)
def add_member(event_id: int, payload: MemberInput, db: Session = Depends(get_db)) -> dict:
    event = _event(db, event_id)
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Enter a person's name")
    allocated = sum(m.allocation_paise for m in db.scalars(select(BudgetMember).where(BudgetMember.event_id == event_id)))
    org_spent = sum(e.amount_paise for e in db.scalars(select(SpendingEntry).where(SpendingEntry.event_id == event_id, SpendingEntry.member_id.is_(None))))
    if allocated + payload.allocation_paise + org_spent > event.budget_paise:
        raise HTTPException(status_code=422, detail="Allocations and organization spending exceed the budget")
    member = BudgetMember(event_id=event_id, name=name, allocation_paise=payload.allocation_paise)
    db.add(member)
    db.commit()
    db.refresh(member)
    return _member_json(member, 0)


@router.put("/members/{member_id}")
def update_member(event_id: int, member_id: int, payload: MemberInput, db: Session = Depends(get_db)) -> dict:
    event = _event(db, event_id)
    member = _member(db, event_id, member_id)
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Enter a person's name")
    others = sum(m.allocation_paise for m in db.scalars(select(BudgetMember).where(BudgetMember.event_id == event_id)) if m.id != member_id)
    spent = sum(e.amount_paise for e in db.scalars(select(SpendingEntry).where(SpendingEntry.member_id == member_id)))
    if payload.allocation_paise < spent:
        raise HTTPException(status_code=422, detail="Allocation cannot be less than this person's spending")
    org_spent = sum(e.amount_paise for e in db.scalars(select(SpendingEntry).where(SpendingEntry.event_id == event_id, SpendingEntry.member_id.is_(None))))
    if others + payload.allocation_paise + org_spent > event.budget_paise:
        raise HTTPException(status_code=422, detail="Allocations and organization spending exceed the budget")
    member.name = name
    member.allocation_paise = payload.allocation_paise
    db.commit()
    return _member_json(member, spent)


@router.post("/spending", status_code=201)
def add_spending(event_id: int, payload: SpendingInput, db: Session = Depends(get_db)) -> dict:
    event = _event(db, event_id)
    member = _member(db, event_id, payload.member_id) if payload.member_id is not None else None
    description = payload.description.strip()
    category = payload.category.strip()
    if not description or not category:
        raise HTTPException(status_code=422, detail="Description and category are required")
    entries = db.scalars(select(SpendingEntry).where(SpendingEntry.event_id == event_id)).all()
    total = sum(entry.amount_paise for entry in entries)
    if total + payload.amount_paise > event.budget_paise:
        raise HTTPException(status_code=422, detail="Spending would exceed the total budget")
    if member is None:
        reserved = sum(m.allocation_paise for m in db.scalars(select(BudgetMember).where(BudgetMember.event_id == event_id)))
        org_spent = sum(entry.amount_paise for entry in entries if entry.member_id is None)
        if org_spent + payload.amount_paise > event.budget_paise - reserved:
            raise HTTPException(status_code=422, detail="Organization spending would use funds allocated to people")
    if member is not None:
        person_spent = sum(entry.amount_paise for entry in entries if entry.member_id == member.id)
        if person_spent + payload.amount_paise > member.allocation_paise:
            raise HTTPException(status_code=422, detail="Spending would exceed this person's allocation")
    entry = SpendingEntry(event_id=event_id, member_id=payload.member_id, description=description, category=category, amount_paise=payload.amount_paise, spent_on=payload.spent_on)
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return _entry_json(entry)


@router.put("/spending/{entry_id}")
def update_spending(event_id: int, entry_id: int, payload: SpendingInput, db: Session = Depends(get_db)) -> dict:
    event = _event(db, event_id)
    entry = db.get(SpendingEntry, entry_id)
    if entry is None or entry.event_id != event_id:
        raise HTTPException(status_code=404, detail="Expense not found")
    member = _member(db, event_id, payload.member_id) if payload.member_id is not None else None
    description = payload.description.strip()
    category = payload.category.strip()
    if not description or not category:
        raise HTTPException(status_code=422, detail="Description and category are required")
    others = db.scalars(select(SpendingEntry).where(SpendingEntry.event_id == event_id, SpendingEntry.id != entry_id)).all()
    if sum(item.amount_paise for item in others) + payload.amount_paise > event.budget_paise:
        raise HTTPException(status_code=422, detail="Spending would exceed the total budget")
    if member is None:
        reserved = sum(m.allocation_paise for m in db.scalars(select(BudgetMember).where(BudgetMember.event_id == event_id)))
        org_spent = sum(item.amount_paise for item in others if item.member_id is None)
        if org_spent + payload.amount_paise > event.budget_paise - reserved:
            raise HTTPException(status_code=422, detail="Organization spending would use funds allocated to people")
    if member is not None and sum(item.amount_paise for item in others if item.member_id == member.id) + payload.amount_paise > member.allocation_paise:
        raise HTTPException(status_code=422, detail="Spending would exceed this person's allocation")
    entry.member_id = payload.member_id
    entry.description = description
    entry.category = category
    entry.amount_paise = payload.amount_paise
    entry.spent_on = payload.spent_on
    db.commit()
    db.refresh(entry)
    return _entry_json(entry)
