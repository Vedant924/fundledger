"""Pydantic v2 schemas for CampusOps AI API and AI structured output."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

PlanStatus = Literal["draft", "pending", "changes_requested", "approved"]
GenerationMode = Literal["ai", "manual", "demo"]
ReviewDecision = Literal["submitted", "approved", "changes_requested"]


def _strip_text(value: str) -> str:
    return value.strip()


class ErrorDetail(BaseModel):
    field: str
    issue: str


class ErrorResponse(BaseModel):
    message: str
    details: list[ErrorDetail] = Field(default_factory=list)


# --- Events ---


class EventBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    event_date: date
    attendance: int = Field(default=1, gt=0, le=100000)
    budget_paise: int = Field(..., ge=500_000, le=1_000_000_000)
    requirements: str = Field(default="", max_length=4000)

    @field_validator("title", "requirements", mode="before")
    @classmethod
    def normalize_strings(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("title")
    @classmethod
    def title_not_empty(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Title cannot be empty.")
        return value.strip()


class EventCreate(EventBase):
    pass


class EventUpdate(EventBase):
    pass


class ExpenseInput(BaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    amount_paise: int = Field(..., ge=0)
    essential: bool = False
    priority: int = Field(default=3, ge=1, le=5)
    reason: str = Field(default="", max_length=1000)
    min_amount_paise: int = Field(default=0, ge=0)

    @field_validator("name", "reason", mode="before")
    @classmethod
    def normalize_strings(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("name")
    @classmethod
    def name_not_empty(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Expense name cannot be empty.")
        return value.strip()

    @model_validator(mode="after")
    def validate_min_amount(self) -> "ExpenseInput":
        if self.min_amount_paise > self.amount_paise:
            raise ValueError(
                "Minimum amount cannot exceed the item's amount."
            )
        return self


class ExpenseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    plan_id: int
    name: str
    amount_paise: int
    essential: bool
    priority: int
    reason: str
    min_amount_paise: int


class TaskInput(BaseModel):
    title: str = Field(..., min_length=1, max_length=250)
    owner_role: str = Field(default="Organizer", max_length=120)
    due_date: date
    completed: bool = False

    @field_validator("title", "owner_role", mode="before")
    @classmethod
    def normalize_strings(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("title")
    @classmethod
    def title_not_empty(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Task title cannot be empty.")
        return value.strip()


class TaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    plan_id: int
    title: str
    owner_role: str
    due_date: date
    completed: bool


class ReviewRequest(BaseModel):
    decision: ReviewDecision
    comment: str = Field(default="", max_length=2000)

    @field_validator("comment", mode="before")
    @classmethod
    def normalize_comment(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value


class ReviewResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    plan_id: int
    decision: ReviewDecision
    comment: str
    created_at: datetime


class PlanVersionSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    event_id: int
    version_number: int
    parent_id: int | None
    budget_paise: int
    status: PlanStatus
    generation_mode: GenerationMode
    summary: str
    created_at: datetime
    total_paise: int
    remaining_paise: int
    feasible: bool


class PlanResponse(BaseModel):
    id: int
    event_id: int
    event_title: str
    event_date: date
    event_attendance: int
    event_requirements: str
    version_number: int
    parent_id: int | None
    budget_paise: int
    status: PlanStatus
    generation_mode: GenerationMode
    summary: str
    created_at: datetime
    is_latest: bool
    total_paise: int
    essential_total_paise: int
    optional_total_paise: int
    remaining_paise: int
    feasible: bool
    warnings: list[str]
    expenses: list[ExpenseResponse]
    tasks: list[TaskResponse]
    reviews: list[ReviewResponse]


class EventSummary(BaseModel):
    id: int
    title: str
    event_date: date
    attendance: int
    budget_paise: int
    requirements: str
    created_at: datetime
    updated_at: datetime
    latest_plan_id: int | None = None
    latest_version_number: int | None = None
    latest_status: PlanStatus | None = None
    latest_budget_paise: int | None = None
    latest_total_paise: int | None = None


class EventDetail(BaseModel):
    id: int
    title: str
    event_date: date
    attendance: int
    budget_paise: int
    requirements: str
    created_at: datetime
    updated_at: datetime
    versions: list[PlanVersionSummary] = Field(default_factory=list)
    latest_plan: PlanResponse | None = None


class PlanCreateRequest(BaseModel):
    mode: GenerationMode = "manual"
    summary: str = Field(default="", max_length=2000)
    budget_paise: int | None = Field(default=None, ge=0)
    expenses: list[ExpenseInput] = Field(default_factory=list)
    tasks: list[TaskInput] = Field(default_factory=list)

    @field_validator("summary", mode="before")
    @classmethod
    def normalize_summary(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value


class PlanUpdateRequest(BaseModel):
    summary: str = Field(default="", max_length=2000)
    budget_paise: int = Field(..., ge=0)
    expenses: list[ExpenseInput] = Field(default_factory=list)
    tasks: list[TaskInput] = Field(default_factory=list)

    @field_validator("summary", mode="before")
    @classmethod
    def normalize_summary(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value


class RevisionRequest(BaseModel):
    budget_paise: int = Field(..., ge=0)
    reason: str = Field(default="", max_length=1000)
    clone_only: bool = False

    @field_validator("reason", mode="before")
    @classmethod
    def normalize_reason(cls, value):
        if isinstance(value, str):
            return value.strip()
        return value


class ExpenseDiffItem(BaseModel):
    name: str
    essential: bool
    priority: int
    old_amount_paise: int
    new_amount_paise: int
    delta_paise: int
    min_amount_paise: int
    reason: str


class RevisionResponse(BaseModel):
    plan: PlanResponse
    source_plan_id: int
    source_version_number: int
    old_budget_paise: int
    new_budget_paise: int
    old_total_paise: int
    new_total_paise: int
    savings_paise: int
    note: str
    diffs: list[ExpenseDiffItem]


class AIStructuredPlan(BaseModel):
    """Strict validation schema reused for external LLM responses."""

    summary: str = Field(..., min_length=1, max_length=2000)
    expenses: list[ExpenseInput] = Field(..., min_length=1)
    tasks: list[TaskInput] = Field(default_factory=list)


class TaskCompletionUpdate(BaseModel):
    completed: bool


class CompareExpenseItem(BaseModel):
    name: str
    essential: bool
    priority: int
    base_amount_paise: int | None
    target_amount_paise: int | None
    delta_paise: int
    status: Literal["added", "removed", "changed", "unchanged"]
    note: str


class CompareTaskItem(BaseModel):
    title: str
    owner_role: str
    base_due_date: date | None
    target_due_date: date | None
    status: Literal["added", "removed", "changed", "unchanged"]


class VersionCompareResponse(BaseModel):
    event_id: int
    base_plan_id: int
    base_version_number: int
    base_status: PlanStatus
    base_budget_paise: int
    base_total_paise: int
    target_plan_id: int
    target_version_number: int
    target_status: PlanStatus
    target_budget_paise: int
    target_total_paise: int
    budget_delta_paise: int
    total_delta_paise: int
    expense_diffs: list[CompareExpenseItem]
    task_diffs: list[CompareTaskItem]


class EventHealthItem(BaseModel):
    event_id: int
    title: str
    event_date: date
    attendance: int
    status: PlanStatus | None
    version_count: int
    latest_plan_id: int | None
    budget_paise: int
    total_paise: int
    essential_paise: int
    optional_paise: int
    saved_paise: int
    tasks_total: int
    tasks_completed: int


class PortfolioInsightsResponse(BaseModel):
    total_events: int
    total_versions: int
    status_counts: dict[str, int]
    total_budget_paise: int
    total_planned_paise: int
    total_essential_paise: int
    total_optional_paise: int
    total_saved_via_revisions_paise: int
    tasks_total: int
    tasks_completed: int
    task_completion_pct: int
    events: list[EventHealthItem]


