from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile, File
from fastapi.responses import PlainTextResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db
from ..models import MemberORM, RelationshipORM, UserORM
from ..security import get_current_user, tree_owner_id
from ..services.gedcom import parse_gedcom, to_gedcom_date
from ..services.validation import validate_birth_date, validate_name

router = APIRouter(tags=["gedcom"])


@router.get("/api/export/gedcom", response_class=PlainTextResponse)
async def export_gedcom(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    members = (
        await db.execute(select(MemberORM).where(MemberORM.owner_id == owner_id))
    ).scalars().all()
    member_ids = [member.id for member in members]
    relationships = (
        await db.execute(
            select(RelationshipORM).where(
                RelationshipORM.parent_id.in_(member_ids or [-1]),
                RelationshipORM.child_id.in_(member_ids or [-1]),
            )
        )
    ).scalars().all()
    members_by_id = {member.id: member for member in members}
    lines = ["0 HEAD", "1 CHAR UTF-8"]
    for member in members:
        ged_id = f"@I{member.id}@"
        lines.extend([f"0 {ged_id} INDI", f"1 NAME {member.name}"])
        lines.append(f"1 SEX {'F' if member.gender == 'female' else 'M'}")
        if member.birth_date:
            lines.extend(["1 BIRT", f"2 DATE {member.birth_date}"])
    spouse_edges = [rel for rel in relationships if rel.type == "spouse"]
    parent_edges = [rel for rel in relationships if rel.type == "parent-child"]
    families: list[tuple[int | None, int | None, list[int], str | None]] = []
    for rel in spouse_edges:
        children = [
            edge.child_id
            for edge in parent_edges
            if edge.parent_id in {rel.parent_id, rel.child_id}
        ]
        families.append(
            (rel.parent_id, rel.child_id, sorted(set(children)), rel.marriage_date)
        )
    for index, rel in enumerate(spouse_edges, start=1):
        children = families[index - 1][2]
        first = members_by_id.get(rel.parent_id)
        second = members_by_id.get(rel.child_id)
        husband, wife = (
            (first, second)
            if first and first.gender == "male"
            else (second, first)
        )
        if not husband or not wife:
            continue
        lines.extend(
            [f"0 @F{index}@ FAM", f"1 HUSB @I{husband.id}@", f"1 WIFE @I{wife.id}@"]
        )
        marriage_date = to_gedcom_date(families[index - 1][3])
        if marriage_date:
            lines.extend(["1 MARR", f"2 DATE {marriage_date}"])
        lines.extend(f"1 CHIL @I{child_id}@" for child_id in children)
    lines.append("0 TRLR")
    return "\n".join(lines) + "\n"


@router.post("/api/import/gedcom")
async def import_gedcom(
    request: Request,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    if not file.filename or not file.filename.lower().endswith((".ged", ".gedcom")):
        raise HTTPException(status_code=400, detail="Загрузите файл .ged или .gedcom")
    content = (await file.read()).decode("utf-8-sig", errors="replace")
    individuals, families = parse_gedcom(content)
    if not individuals:
        raise HTTPException(status_code=400, detail="В GEDCOM не найдены люди")

    owner_id = await tree_owner_id(user, db, request)
    imported: dict[str, MemberORM] = {}
    for ged_id, person in individuals.items():
        member = MemberORM(
            name=validate_name(person["name"]),
            gender=person["gender"],
            birth_date=validate_birth_date(person.get("birth_date")),
            owner_id=owner_id,
        )
        db.add(member)
        imported[ged_id] = member
    await db.flush()
    spouse_pairs: set[tuple[int, int]] = set()
    parent_child_pairs: set[tuple[int, int]] = set()
    for family in families.values():
        husband = imported.get(family.get("husb"))
        wife = imported.get(family.get("wife"))
        if husband and wife:
            pair = tuple(sorted((husband.id, wife.id)))
            if pair not in spouse_pairs:
                spouse_pairs.add(pair)
                db.add(
                    RelationshipORM(
                        parent_id=husband.id,
                        child_id=wife.id,
                        type="spouse",
                        marriage_date=validate_birth_date(family.get("marriage_date")),
                    )
                )
        for child_id in family.get("chil", []):
            child = imported.get(child_id)
            if not child:
                continue
            for parent in (husband, wife):
                if parent:
                    if parent.id == child.id:
                        continue
                    pair = (parent.id, child.id)
                    if pair not in parent_child_pairs:
                        parent_child_pairs.add(pair)
                        db.add(
                            RelationshipORM(
                                parent_id=parent.id,
                                child_id=child.id,
                                type="parent-child",
                            )
                        )
    await db.commit()
    return {
        "status": "success",
        "imported_members": len(imported),
        "imported_families": len(families),
    }
