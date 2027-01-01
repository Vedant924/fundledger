"""SQLAlchemy ORM models for CampusOps AI."""

from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Event(Base):
    __tablename__ = "events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    event_date: Mapped[date] = mapped_column(Date, nullable=False)
    attendance: Mapped[int] = mapped_column(Integer, nullable=False)
    budget_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    requirements: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    plan_versions: Mapped[list["PlanVersion"]] = relationship(
        back_populates="event",
        cascade="all, delete-orphan",
        order_by="PlanVersion.version_number.asc()",
    )
    members: Mapped[list["BudgetMember"]] = relationship(
        back_populates="event", cascade="all, delete-orphan"
    )
    spending: Mapped[list["SpendingEntry"]] = relationship(
        back_populates="event", cascade="all, delete-orphan"
    )

    __table_args__ = (
        CheckConstraint("attendance > 0", name="ck_event_attendance_positive"),
        CheckConstraint("budget_paise >= 0", name="ck_event_budget_nonnegative"),
    )


class PlanVersion(Base):
    __tablename__ = "plan_versions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[int] = mapped_column(
        ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    parent_id: Mapped[int | None] = mapped_column(
        ForeignKey("plan_versions.id", ondelete="SET NULL"), nullable=True
    )
    budget_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="draft")
    generation_mode: Mapped[str] = mapped_column(
        String(16), nullable=False, default="manual"
    )
    summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    event: Mapped["Event"] = relationship(back_populates="plan_versions")
    expenses: Mapped[list["Expense"]] = relationship(
        back_populates="plan",
        cascade="all, delete-orphan",
        order_by="Expense.sort_order.asc(), Expense.id.asc()",
    )
    tasks: Mapped[list["Task"]] = relationship(
        back_populates="plan",
        cascade="all, delete-orphan",
        order_by="Task.sort_order.asc(), Task.id.asc()",
    )
    reviews: Mapped[list["Review"]] = relationship(
        back_populates="plan",
        cascade="all, delete-orphan",
        order_by="Review.created_at.asc(), Review.id.asc()",
    )

    __table_args__ = (
        UniqueConstraint("event_id", "version_number", name="uq_event_version"),
        CheckConstraint("version_number >= 1", name="ck_plan_version_positive"),
        CheckConstraint("budget_paise >= 0", name="ck_plan_budget_nonnegative"),
        CheckConstraint(
            "status IN ('draft', 'pending', 'changes_requested', 'approved')",
            name="ck_plan_status",
        ),
        CheckConstraint(
            "generation_mode IN ('ai', 'manual', 'demo')",
            name="ck_plan_generation_mode",
        ),
    )


class Expense(Base):
    __tablename__ = "expenses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    plan_id: Mapped[int] = mapped_column(
        ForeignKey("plan_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    essential: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    min_amount_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    plan: Mapped["PlanVersion"] = relationship(back_populates="expenses")

    __table_args__ = (
        CheckConstraint("amount_paise >= 0", name="ck_expense_amount_nonnegative"),
        CheckConstraint(
            "min_amount_paise >= 0", name="ck_expense_min_amount_nonnegative"
        ),
        CheckConstraint(
            "priority >= 1 AND priority <= 5", name="ck_expense_priority_range"
        ),
    )


class Task(Base):
    __tablename__ = "tasks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    plan_id: Mapped[int] = mapped_column(
        ForeignKey("plan_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(250), nullable=False)
    owner_role: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    plan: Mapped["PlanVersion"] = relationship(back_populates="tasks")


class Review(Base):
    __tablename__ = "reviews"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    plan_id: Mapped[int] = mapped_column(
        ForeignKey("plan_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    decision: Mapped[str] = mapped_column(String(32), nullable=False)
    comment: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    plan: Mapped["PlanVersion"] = relationship(back_populates="reviews")

    __table_args__ = (
        CheckConstraint(
            "decision IN ('submitted', 'approved', 'changes_requested')",
            name="ck_review_decision",
        ),
    )


class BudgetMember(Base):
    __tablename__ = "budget_members"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    allocation_paise: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    event: Mapped["Event"] = relationship(back_populates="members")
    __table_args__ = (CheckConstraint("allocation_paise >= 0", name="ck_member_allocation_nonnegative"),)


class SpendingEntry(Base):
    __tablename__ = "spending_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), nullable=False, index=True)
    member_id: Mapped[int | None] = mapped_column(ForeignKey("budget_members.id", ondelete="RESTRICT"), nullable=True)
    description: Mapped[str] = mapped_column(String(200), nullable=False)
    category: Mapped[str] = mapped_column(String(60), nullable=False, default="Other")
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    spent_on: Mapped[date] = mapped_column(Date, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    event: Mapped["Event"] = relationship(back_populates="spending")
    member: Mapped["BudgetMember | None"] = relationship()
    __table_args__ = (CheckConstraint("amount_paise > 0", name="ck_spending_positive"),)
