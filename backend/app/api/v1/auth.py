from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select

from app.api.deps import CurrentUser, DbDep, SettingsDep, require_role
from app.core.security import create_access_token, hash_password, verify_password
from app.models import User
from app.schemas import LoginRequest, TokenResponse, UserCreate, UserOut, UserUpdate

router = APIRouter(tags=["auth"])


@router.get("/auth/config")
def auth_config(settings: SettingsDep) -> dict:
    """Public: tells the frontend whether it must show the login screen."""
    return {"auth_enabled": settings.auth_enabled}


@router.post("/auth/login", response_model=TokenResponse)
def login(body: LoginRequest, db: DbDep) -> TokenResponse:
    user = db.scalar(select(User).where(User.email == body.email))
    if not user or not user.password_hash or not verify_password(body.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    if not user.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Account disabled")
    return TokenResponse(access_token=create_access_token(user.id, user.role), user=UserOut.model_validate(user))


@router.get("/auth/me", response_model=UserOut)
def me(user: CurrentUser) -> User:
    return user


# ---------------- user administration (admin only) ----------------
admin = Depends(require_role("admin"))


@router.get("/users", response_model=list[UserOut], dependencies=[admin])
def list_users(db: DbDep) -> list[User]:
    return list(db.scalars(select(User).order_by(User.created_at)))


@router.post("/users", response_model=UserOut, status_code=201, dependencies=[admin])
def create_user(body: UserCreate, db: DbDep) -> User:
    if db.scalar(select(User).where(User.email == body.email)):
        raise HTTPException(status.HTTP_409_CONFLICT, "A user with this email already exists")
    user = User(email=body.email, name=body.name, role=body.role,
                password_hash=hash_password(body.password) if body.password else None)
    db.add(user)
    db.commit()
    return user


@router.patch("/users/{user_id}", response_model=UserOut, dependencies=[admin])
def update_user(user_id: str, body: UserUpdate, db: DbDep) -> User:
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(user, k, v)
    db.commit()
    return user
