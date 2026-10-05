from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import COOKIE_SECURE, TREE_COOKIE
from ..database import get_db
from ..models import SharedAccessORM, UserORM
from ..schemas import InviteRequest
from ..security import (
    accessible_owner_ids,
    get_current_user,
    normalize_email,
    tree_owner_id,
)

router = APIRouter(prefix="/api/collaboration", tags=["collaboration"])


@router.post("/invite")
async def invite_collaborator(
    credentials: InviteRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    email = normalize_email(credentials.email)
    if email == user.email:
        raise HTTPException(status_code=400, detail="Нельзя пригласить самого себя")
    owner_id = await tree_owner_id(user, db, request)
    result = await db.execute(select(UserORM).where(UserORM.email == email))
    invited = result.scalar_one_or_none()
    if not invited:
        raise HTTPException(
            status_code=404,
            detail="Пользователь с таким email не найден в текущем аккаунт-сервисе. Зарегистрируйте его на этом же адресе backend и повторите приглашение.",
        )
    existing = await db.execute(
        select(SharedAccessORM).where(
            SharedAccessORM.owner_id == owner_id,
            SharedAccessORM.member_id == invited.id,
        )
    )
    if existing.scalar_one_or_none():
        return {"status": "exists", "email": invited.email}
    db.add(SharedAccessORM(owner_id=owner_id, member_id=invited.id))
    await db.commit()
    return {"status": "success", "email": invited.email}


@router.get("/members")
async def collaboration_members(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    access_rows = (
        await db.execute(
            select(SharedAccessORM).where(SharedAccessORM.owner_id == owner_id)
        )
    ).scalars().all()
    member_ids = [row.member_id for row in access_rows]
    users = (
        await db.execute(select(UserORM).where(UserORM.id.in_(member_ids or [-1])))
    ).scalars().all()
    owner = await db.get(UserORM, owner_id)
    result = [{"id": owner_id, "email": owner.email, "role": "owner"}] if owner else []
    result.extend(
        {"id": item.id, "email": item.email, "role": "editor"}
        for item in users
        if item.id != owner_id
    )
    return result


@router.delete("/{member_id}")
async def remove_collaborator(
    member_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    if member_id == user.id:
        access = await db.execute(
            select(SharedAccessORM).where(
                SharedAccessORM.owner_id == owner_id,
                SharedAccessORM.member_id == user.id,
            )
        )
    elif user.id == owner_id:
        access = await db.execute(
            select(SharedAccessORM).where(
                SharedAccessORM.owner_id == owner_id,
                SharedAccessORM.member_id == member_id,
            )
        )
    else:
        raise HTTPException(
            status_code=403,
            detail="Только владелец может отключать участников",
        )

    relation = access.scalar_one_or_none()
    if not relation:
        raise HTTPException(status_code=404, detail="Доступ к дереву не найден")
    await db.delete(relation)
    await db.commit()
    return {"status": "success"}


@router.delete("")
async def disable_collaboration(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    if user.id != owner_id:
        raise HTTPException(
            status_code=403,
            detail="Только владелец может отключить совместную работу",
        )
    await db.execute(
        delete(SharedAccessORM).where(SharedAccessORM.owner_id == owner_id)
    )
    await db.commit()
    return {"status": "success"}


@router.get("/trees")
async def collaboration_trees(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_ids = await accessible_owner_ids(user, db)
    users = (
        await db.execute(
            select(UserORM)
            .where(UserORM.id.in_(owner_ids))
            .order_by(UserORM.id)
        )
    ).scalars().all()
    selected_owner_id = await tree_owner_id(user, db, request)
    return [
        {
            "id": item.id,
            "email": item.email,
            "is_owner": item.id == user.id,
            "is_selected": item.id == selected_owner_id,
        }
        for item in users
    ]


@router.post("/trees/{owner_id}/select")
async def select_tree(
    owner_id: int,
    response: Response,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    if owner_id not in await accessible_owner_ids(user, db):
        raise HTTPException(status_code=403, detail="У вас нет доступа к этому дереву")
    response.set_cookie(
        TREE_COOKIE,
        str(owner_id),
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        max_age=7 * 24 * 60 * 60,
    )
    return {"status": "success", "owner_id": owner_id}
