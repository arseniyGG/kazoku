from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db
from ..models import MemberORM, RelationshipORM, UserORM
from ..security import get_current_user, tree_owner_id
from ..services.validation import validate_birth_date

router = APIRouter(prefix="/api/relationships", tags=["relationships"])


@router.post("")
async def create_relationship(
    request: Request,
    parent_id: int = Query(...),
    child_id: int = Query(...),
    type: str = Query("parent-child"),
    marriage_date: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    relationship_type = type.lower().strip()
    if relationship_type not in {"parent-child", "spouse"}:
        raise HTTPException(status_code=400, detail="Unsupported relationship type")
    if marriage_date and relationship_type != "spouse":
        raise HTTPException(
            status_code=400,
            detail="Дата свадьбы допустима только для связи супругов",
        )
    validated_marriage_date = (
        validate_birth_date(marriage_date) if marriage_date else None
    )

    if parent_id == child_id:
        raise HTTPException(
            status_code=400,
            detail="Связь не может указывать на того же человека",
        )

    parent = await db.get(MemberORM, parent_id)
    child = await db.get(MemberORM, child_id)
    owner_id = await tree_owner_id(user, db, request)
    if (
        not parent
        or not child
        or parent.owner_id != owner_id
        or child.owner_id != owner_id
    ):
        raise HTTPException(
            status_code=404,
            detail="One or both members were not found",
        )

    if relationship_type == "spouse" and parent.gender == child.gender:
        raise HTTPException(
            status_code=400,
            detail="Супругами могут быть только мужчина и женщина",
        )

    relationship_filter = (
        (
            (RelationshipORM.parent_id == parent_id)
            & (RelationshipORM.child_id == child_id)
        )
        | (
            (RelationshipORM.parent_id == child_id)
            & (RelationshipORM.child_id == parent_id)
        )
        if relationship_type == "spouse"
        else (
            (RelationshipORM.parent_id == parent_id)
            & (RelationshipORM.child_id == child_id)
        )
    )
    existing = await db.execute(
        select(RelationshipORM).where(
            relationship_filter,
            RelationshipORM.type == relationship_type,
        )
    )
    existing_relationship = existing.scalars().first()
    if existing_relationship:
        if relationship_type == "spouse" and validated_marriage_date:
            existing_relationship.marriage_date = validated_marriage_date
            await db.commit()
        if relationship_type == "parent-child":
            parents_result = await db.execute(
                select(RelationshipORM).where(
                    RelationshipORM.type == "parent-child",
                    RelationshipORM.child_id == child_id,
                )
            )
            for parent_rel in parents_result.scalars().all():
                other_parent_id = parent_rel.parent_id
                if other_parent_id == parent_id:
                    continue
                other_parent = await db.get(MemberORM, other_parent_id)
                if not other_parent or other_parent.gender == parent.gender:
                    continue
                spouse_exists = await db.execute(
                    select(RelationshipORM).where(
                        RelationshipORM.type == "spouse",
                        (
                            (
                                (RelationshipORM.parent_id == parent_id)
                                & (RelationshipORM.child_id == other_parent_id)
                            )
                            | (
                                (RelationshipORM.parent_id == other_parent_id)
                                & (RelationshipORM.child_id == parent_id)
                            )
                        ),
                    )
                )
                if not spouse_exists.scalars().first():
                    db.add(
                        RelationshipORM(
                            parent_id=parent_id,
                            child_id=other_parent_id,
                            type="spouse",
                        )
                    )
            await db.commit()
        return {"status": "exists"}

    if relationship_type == "parent-child":
        parents_result = await db.execute(
            select(RelationshipORM).where(
                RelationshipORM.type == "parent-child",
                RelationshipORM.child_id == child_id,
            )
        )
        for parent_rel in parents_result.scalars().all():
            existing_parent = await db.get(MemberORM, parent_rel.parent_id)
            if existing_parent and existing_parent.gender == parent.gender:
                detail = (
                    "У человека уже указан отец"
                    if parent.gender == "male"
                    else "У человека уже указана мать"
                )
                raise HTTPException(
                    status_code=400,
                    detail=detail,
                )

    rel = RelationshipORM(
        parent_id=parent_id,
        child_id=child_id,
        type=relationship_type,
        marriage_date=validated_marriage_date,
    )
    db.add(rel)
    if relationship_type == "parent-child":
        await db.flush()
        parents_result = await db.execute(
            select(RelationshipORM).where(
                RelationshipORM.type == "parent-child",
                RelationshipORM.child_id == child_id,
            )
        )
        for parent_rel in parents_result.scalars().all():
            other_parent_id = parent_rel.parent_id
            if other_parent_id == parent_id:
                continue
            other_parent = await db.get(MemberORM, other_parent_id)
            if not other_parent or other_parent.gender == parent.gender:
                continue
            spouse_exists = await db.execute(
                select(RelationshipORM).where(
                    RelationshipORM.type == "spouse",
                    (
                        (
                            (RelationshipORM.parent_id == parent_id)
                            & (RelationshipORM.child_id == other_parent_id)
                        )
                        | (
                            (RelationshipORM.parent_id == other_parent_id)
                            & (RelationshipORM.child_id == parent_id)
                        )
                    ),
                )
            )
            if not spouse_exists.scalars().first():
                db.add(
                    RelationshipORM(
                        parent_id=parent_id,
                        child_id=other_parent_id,
                        type="spouse",
                    )
                )
    await db.commit()
    await db.refresh(rel)
    return {"id": rel.id, "status": "success"}


@router.delete("/{rel_id}")
async def delete_relationship(
    rel_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    rel = await db.get(RelationshipORM, rel_id)
    parent = await db.get(MemberORM, rel.parent_id) if rel else None
    owner_id = await tree_owner_id(user, db, request)
    if not rel or not parent or parent.owner_id != owner_id:
        raise HTTPException(status_code=404, detail="Relationship not found")
    await db.delete(rel)
    await db.commit()
    return {"status": "success"}
