import os
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import UPLOAD_DIR
from ..database import get_db
from ..models import MemberORM, RelationshipORM, UserORM
from ..security import get_current_user, tree_owner_id
from ..services.members import serialize_member
from ..services.validation import (
    validate_birth_date,
    validate_death_date,
    validate_name,
    validate_relationship_ages,
)

router = APIRouter(prefix="/api", tags=["members"])


@router.post("/members")
async def create_member(
    request: Request,
    label: str = Form(...),
    gender: str = Form(...),
    birth_date: Optional[str] = Form(None),
    is_alive: bool = Form(True),
    death_date: Optional[str] = Form(None),
    biography: Optional[str] = Form(None),
    photo: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    validated_name = validate_name(label)
    normalized_gender = gender.strip().lower()
    if normalized_gender not in {"male", "female"}:
        raise HTTPException(status_code=400, detail="Пол должен быть male или female")
    validated_birth_date = validate_birth_date(birth_date)
    validated_death_date = (
        validate_death_date(death_date, validated_birth_date) if not is_alive else None
    )

    photo_url = None
    if photo and photo.filename:
        if not photo.content_type or not photo.content_type.startswith("image/"):
            raise HTTPException(status_code=400, detail="Файл должен быть изображением")
        ext = os.path.splitext(photo.filename)[1] or ".jpg"
        unique_name = f"{uuid.uuid4()}{ext}"
        file_path = os.path.join(UPLOAD_DIR, unique_name)
        with open(file_path, "wb") as file:
            file.write(await photo.read())
        photo_url = f"/static/uploads/{unique_name}"

    member = MemberORM(
        name=validated_name,
        gender=normalized_gender,
        birth_date=validated_birth_date,
        is_alive=is_alive,
        death_date=validated_death_date,
        biography=(biography.strip()[:500] if biography else None),
        photo_url=photo_url,
        owner_id=await tree_owner_id(user, db, request),
    )
    db.add(member)
    await db.commit()
    await db.refresh(member)
    return serialize_member(member)


@router.put("/members/{member_id}")
async def update_member(
    member_id: int,
    request: Request,
    label: Optional[str] = Form(None),
    gender: Optional[str] = Form(None),
    birth_date: Optional[str] = Form(None),
    is_alive: Optional[bool] = Form(None),
    death_date: Optional[str] = Form(None),
    biography: Optional[str] = Form(None),
    photo: Optional[UploadFile] = File(None),
    remove_photo: bool = Form(False),
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    member = await db.get(MemberORM, member_id)
    if not member or member.owner_id != await tree_owner_id(user, db, request):
        raise HTTPException(status_code=404, detail="Member not found")

    if biography is not None:
        member.biography = biography.strip()[:500] if biography.strip() else None
    if label is not None:
        member.name = validate_name(label)
    if gender is not None:
        normalized_gender = gender.strip().lower()
        if normalized_gender not in {"male", "female"}:
            raise HTTPException(
                status_code=400, detail="Пол должен быть male или female"
            )
        member.gender = normalized_gender
    if birth_date is not None:
        validated_birth_date = validate_birth_date(birth_date)
        relationships = (
            await db.execute(
                select(RelationshipORM).where(
                    (
                        (RelationshipORM.parent_id == member_id)
                        | (RelationshipORM.child_id == member_id)
                    )
                )
            )
        ).scalars().all()
        for relationship in relationships:
            if relationship.type == "parent-child":
                other = await db.get(
                    MemberORM,
                    relationship.child_id
                    if relationship.parent_id == member_id
                    else relationship.parent_id,
                )
                if not other:
                    continue
                parent_birth = (
                    validated_birth_date
                    if relationship.parent_id == member_id
                    else other.birth_date
                )
                child_birth = (
                    other.birth_date
                    if relationship.parent_id == member_id
                    else validated_birth_date
                )
                validate_relationship_ages(
                    "parent-child", parent_birth, child_birth
                )
            elif relationship.type == "sibling":
                other = await db.get(
                    MemberORM,
                    relationship.child_id
                    if relationship.parent_id == member_id
                    else relationship.parent_id,
                )
                if other:
                    validate_relationship_ages(
                        "sibling", validated_birth_date, other.birth_date
                    )
        member.birth_date = validated_birth_date
    if is_alive is not None:
        member.is_alive = is_alive
        member.death_date = (
            validate_death_date(death_date, member.birth_date)
            if not is_alive and death_date
            else None
        )
    elif death_date is not None:
        if member.is_alive:
            raise HTTPException(
                status_code=400,
                detail="Дата смерти допустима только для умершего человека",
            )
        member.death_date = validate_death_date(death_date, member.birth_date)

    if remove_photo and member.photo_url:
        file_path = os.path.join(os.getcwd(), member.photo_url.lstrip("/"))
        if os.path.exists(file_path):
            os.remove(file_path)
        member.photo_url = None

    if photo is not None and photo.filename:
        if not photo.content_type or not photo.content_type.startswith("image/"):
            raise HTTPException(status_code=400, detail="Файл должен быть изображением")
        if member.photo_url:
            old_file = os.path.join(os.getcwd(), member.photo_url.lstrip("/"))
            if os.path.exists(old_file):
                os.remove(old_file)

        ext = os.path.splitext(photo.filename)[1] or ".jpg"
        unique_name = f"{uuid.uuid4()}{ext}"
        file_path = os.path.join(UPLOAD_DIR, unique_name)
        with open(file_path, "wb") as file:
            file.write(await photo.read())
        member.photo_url = f"/static/uploads/{unique_name}"

    await db.commit()
    await db.refresh(member)
    return serialize_member(member)


@router.delete("/members/{member_id}")
async def delete_member(
    member_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    member = await db.get(MemberORM, member_id)
    if not member or member.owner_id != await tree_owner_id(user, db, request):
        raise HTTPException(status_code=404, detail="Member not found")

    if member.photo_url:
        file_path = os.path.join(os.getcwd(), member.photo_url.lstrip("/"))
        if os.path.exists(file_path):
            os.remove(file_path)

    await db.execute(
        delete(RelationshipORM).where(
            (RelationshipORM.parent_id == member_id)
            | (RelationshipORM.child_id == member_id)
        )
    )
    await db.delete(member)
    await db.commit()
    return {"status": "success"}


@router.delete("/tree")
async def clear_tree(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    members = (
        await db.execute(select(MemberORM).where(MemberORM.owner_id == owner_id))
    ).scalars().all()
    member_ids = [member.id for member in members]

    if member_ids:
        await db.execute(
            delete(RelationshipORM).where(
                (RelationshipORM.parent_id.in_(member_ids))
                | (RelationshipORM.child_id.in_(member_ids))
            )
        )
        for member in members:
            if member.photo_url:
                file_path = os.path.join(os.getcwd(), member.photo_url.lstrip("/"))
                if os.path.exists(file_path):
                    os.remove(file_path)
        await db.execute(delete(MemberORM).where(MemberORM.owner_id == owner_id))

    await db.commit()
    return {"status": "success", "deleted_members": len(member_ids)}
