"""Datasets and dashboards (persistence for everything the user imports or builds)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, select

from app.api.deps import CurrentUser, DbDep, SettingsDep, owner_scope, require_role
from app.models import Dashboard, Dataset
from app.schemas import DashboardIn, DashboardOut, DatasetIn, DatasetOut, DatasetSummary
from app.services import analytics as an

router = APIRouter(tags=["data"])
editor = Depends(require_role("editor"))


def get_owned_dataset(db, user, dataset_id: str) -> Dataset:
    ds = db.get(Dataset, dataset_id)
    scope = owner_scope(user)
    if not ds or (scope and ds.owner_id not in (scope, None)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Dataset not found")
    return ds


# ---------------- datasets ----------------
@router.get("/datasets", response_model=list[DatasetSummary])
def list_datasets(db: DbDep, user: CurrentUser) -> list[Dataset]:
    q = select(Dataset).order_by(Dataset.created_at.desc())
    if scope := owner_scope(user):
        q = q.where(Dataset.owner_id == scope)
    return list(db.scalars(q))


@router.get("/datasets/{dataset_id}", response_model=DatasetOut)
def get_dataset(dataset_id: str, db: DbDep, user: CurrentUser) -> Dataset:
    return get_owned_dataset(db, user, dataset_id)


@router.put("/datasets", response_model=DatasetSummary, dependencies=[editor])
def upsert_dataset(body: DatasetIn, db: DbDep, user: CurrentUser, settings: SettingsDep) -> Dataset:
    if len(body.rows) > settings.max_dataset_rows:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                            f"Dataset exceeds {settings.max_dataset_rows:,} rows")
    ds = db.get(Dataset, body.id) if body.id else None
    if ds and owner_scope(user) and ds.owner_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your dataset")
    if ds is None:
        ds = Dataset(id=body.id) if body.id else Dataset()
        ds.owner_id = None if user.id == "dev-admin" else user.id
        db.add(ds)
    ds.name, ds.source, ds.columns, ds.types, ds.rows = body.name, body.source, body.columns, body.types, body.rows
    ds.row_count = len(body.rows)
    db.commit()
    return ds


@router.delete("/datasets/{dataset_id}", status_code=204, dependencies=[editor])
def delete_dataset(dataset_id: str, db: DbDep, user: CurrentUser) -> Response:
    ds = get_owned_dataset(db, user, dataset_id)
    db.execute(delete(Dashboard).where(Dashboard.dataset_id == ds.id))
    db.delete(ds)
    db.commit()
    return Response(status_code=204)


@router.get("/datasets/{dataset_id}/profile")
def dataset_profile(dataset_id: str, db: DbDep, user: CurrentUser) -> dict:
    ds = get_owned_dataset(db, user, dataset_id)
    return an.profile(an.Table.of(ds.columns, ds.types, ds.rows))


class CleanRequest(BaseModel):
    columns: list[str] = Field(min_length=1)
    rows: list[list]
    types: dict[str, str] | None = None


@router.post("/datasets/clean")
def clean_dataset(body: CleanRequest, user: CurrentUser, settings: SettingsDep) -> dict:
    """Server-side cleaning pipeline (trim, dedupe, coerce, impute, flag outliers). Stateless."""
    if len(body.rows) > settings.max_dataset_rows:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Dataset too large")
    return an.clean(body.columns, body.rows, body.types)


# ---------------- dashboards ----------------
@router.get("/dashboards", response_model=list[DashboardOut])
def list_dashboards(db: DbDep, user: CurrentUser) -> list[Dashboard]:
    q = select(Dashboard).order_by(Dashboard.created_at.desc())
    if scope := owner_scope(user):
        q = q.where(Dashboard.owner_id == scope)
    return list(db.scalars(q))


@router.put("/dashboards", response_model=DashboardOut, dependencies=[editor])
def upsert_dashboard(body: DashboardIn, db: DbDep, user: CurrentUser) -> Dashboard:
    if body.dataset_id:
        get_owned_dataset(db, user, body.dataset_id)
    db_obj = db.get(Dashboard, body.id) if body.id else None
    if db_obj and owner_scope(user) and db_obj.owner_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not your dashboard")
    if db_obj is None:
        db_obj = Dashboard(id=body.id) if body.id else Dashboard()
        db_obj.owner_id = None if user.id == "dev-admin" else user.id
        db.add(db_obj)
    db_obj.name, db_obj.dataset_id, db_obj.charts = body.name, body.dataset_id, body.charts
    db_obj.mapping, db_obj.rows = body.mapping, body.rows
    db.commit()
    return db_obj


@router.delete("/dashboards/{dashboard_id}", status_code=204, dependencies=[editor])
def delete_dashboard(dashboard_id: str, db: DbDep, user: CurrentUser) -> Response:
    obj = db.get(Dashboard, dashboard_id)
    if not obj or (owner_scope(user) and obj.owner_id != user.id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Dashboard not found")
    db.delete(obj)
    db.commit()
    return Response(status_code=204)


@router.delete("/workspace", status_code=204, dependencies=[editor])
def clear_workspace(db: DbDep, user: CurrentUser) -> Response:
    """Delete all of the caller's dashboards and datasets (admins: everything)."""
    scope = owner_scope(user)
    dq, sq = delete(Dashboard), delete(Dataset)
    if scope:
        dq, sq = dq.where(Dashboard.owner_id == scope), sq.where(Dataset.owner_id == scope)
    db.execute(dq)
    db.execute(sq)
    db.commit()
    return Response(status_code=204)
