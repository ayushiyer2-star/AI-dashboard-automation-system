"""Pydantic request/response schemas (API contract)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Email = Annotated[
    str, StringConstraints(strip_whitespace=True, to_lower=True, pattern=r"^[^@\s]+@[^@\s]+$", max_length=255)
]
Role = Literal["admin", "editor", "analyst", "viewer"]


# ---------------- auth / users ----------------
class LoginRequest(BaseModel):
    email: Email
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    email: str
    name: str
    role: Role
    is_active: bool


class UserCreate(BaseModel):
    email: Email
    name: str = Field(min_length=1, max_length=120)
    role: Role = "viewer"
    password: str | None = Field(default=None, min_length=8)


class UserUpdate(BaseModel):
    name: str | None = None
    role: Role | None = None
    is_active: bool | None = None


# ---------------- datasets ----------------
ColType = Literal["num", "text", "date", "bool", "cat"]


class DatasetIn(BaseModel):
    id: str | None = Field(default=None, max_length=40)
    name: str = Field(min_length=1, max_length=255)
    source: str | None = None
    columns: list[str] = Field(min_length=1)
    types: dict[str, str]
    rows: list[list[Any]]


class DatasetSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    source: str | None
    columns: list[str]
    types: dict[str, str]
    row_count: int
    created_at: datetime


class DatasetOut(DatasetSummary):
    rows: list[list[Any]]


# ---------------- dashboards ----------------
class DashboardIn(BaseModel):
    id: str | None = Field(default=None, max_length=40)
    name: str = Field(min_length=1, max_length=255)
    dataset_id: str | None = None
    charts: list[str] = Field(default_factory=list)
    mapping: dict[str, Any] = Field(default_factory=dict)
    rows: int = 0


class DashboardOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    dataset_id: str | None
    charts: list[str]
    mapping: dict[str, Any]
    rows: int
    created_at: datetime


# ---------------- AI ----------------
Section = Literal["home", "dashboard", "cfo", "insights", "predictive", "comparison", "whatif", "jira", "chart", "general"]


class AIOptions(BaseModel):
    model: str | None = None
    effort: Literal["low", "medium", "high", "xhigh", "max"] | None = None


class AskRequest(AIOptions):
    question: str = Field(min_length=1, max_length=4000)
    dataset_id: str | None = None
    section: Section = "general"
    context: str | None = Field(default=None, max_length=60_000, description="Facts already computed on the page")
    focus: dict[str, Any] | None = Field(default=None, description="e.g. {'metric': 'revenue', 'dimension': 'region'}")


class ToolTrace(BaseModel):
    tool: str
    input: dict[str, Any]
    summary: str


class AskResponse(BaseModel):
    answer: str  # markdown
    model: str
    tool_calls: list[ToolTrace] = Field(default_factory=list)
    usage: dict[str, int] = Field(default_factory=dict)


class DashboardSpecRequest(AIOptions):
    prompt: str = Field(min_length=1, max_length=2000)
    dataset_id: str


class DashboardSpec(BaseModel):
    name: str
    charts: list[str]
    x: str
    y: str
    group: str | None = None
    rationale: str
    model: str = ""


class InsightsRequest(AIOptions):
    dataset_id: str
    metric: str | None = None
    time_column: str | None = None
    segment_column: str | None = None
    context: str | None = Field(default=None, max_length=60_000)


class InsightsResponse(BaseModel):
    headline: str
    trend: str
    correlation: str
    root_cause: str
    recommendations: list[str]
    model: str = ""


class ReportRequest(AIOptions):
    dataset_id: str
    report_type: Literal["board", "investor", "quarterly", "annual", "presentation"] = "board"
    title: str | None = None
    context: str | None = Field(default=None, max_length=60_000)


class ReportResponse(BaseModel):
    title: str
    executive_summary: str
    key_findings: list[str]
    outlook: str
    risks: list[str]
    recommendations: list[str]
    model: str = ""


class AIStatus(BaseModel):
    provider: str = "anthropic"
    configured: bool
    reachable: bool | None = None
    default_model: str
    allowed_models: list[str]
    default_effort: str
    detail: str | None = None


TokenResponse.model_rebuild()
