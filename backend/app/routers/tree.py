from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db
from ..models import MemberORM, RelationshipORM, UserORM
from ..security import get_current_user, tree_owner_id
from ..services.members import serialize_member

router = APIRouter(tags=["tree"])


async def ensure_parent_spouse_links(db: AsyncSession, owner_id: int) -> bool:
    members = (
        await db.execute(select(MemberORM).where(MemberORM.owner_id == owner_id))
    ).scalars().all()
    member_by_id = {member.id: member for member in members}
    member_ids = list(member_by_id) or [-1]
    relationships = (
        await db.execute(
            select(RelationshipORM).where(
                RelationshipORM.parent_id.in_(member_ids),
                RelationshipORM.child_id.in_(member_ids),
            )
        )
    ).scalars().all()
    parent_groups: dict[int, list[int]] = {}
    spouse_pairs: set[frozenset[int]] = set()
    for relationship in relationships:
        if relationship.type == "parent-child":
            parent_groups.setdefault(relationship.child_id, []).append(
                relationship.parent_id
            )
        elif relationship.type == "spouse":
            spouse_pairs.add(
                frozenset((relationship.parent_id, relationship.child_id))
            )

    changed = False
    for parent_ids in parent_groups.values():
        for index, first_id in enumerate(parent_ids):
            first = member_by_id.get(first_id)
            if not first:
                continue
            for second_id in parent_ids[index + 1 :]:
                second = member_by_id.get(second_id)
                if not second or first.gender == second.gender:
                    continue
                pair = frozenset((first_id, second_id))
                if pair in spouse_pairs:
                    continue
                db.add(
                    RelationshipORM(
                        parent_id=first_id,
                        child_id=second_id,
                        type="spouse",
                    )
                )
                spouse_pairs.add(pair)
                changed = True
    if changed:
        await db.commit()
    return changed


@router.get("/api/tree")
async def get_tree(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: UserORM = Depends(get_current_user),
):
    owner_id = await tree_owner_id(user, db, request)
    await ensure_parent_spouse_links(db, owner_id)
    members = (
        await db.execute(select(MemberORM).where(MemberORM.owner_id == owner_id))
    ).scalars().all()
    member_ids = [member.id for member in members]
    relationships = (
        await db.execute(
            select(RelationshipORM).where(
                RelationshipORM.parent_id.in_(member_ids or [-1]),
                RelationshipORM.child_id.in_(member_ids or [-1]),
                RelationshipORM.parent_id != RelationshipORM.child_id,
            )
        )
    ).scalars().all()
    nodes = [
        {
            "id": str(member.id),
            "type": "custom",
            "position": {"x": 0, "y": 0},
            "data": serialize_member(member),
        }
        for member in members
    ]

    seen_edges: set[tuple[int, int, str]] = set()
    edges = []
    for rel in relationships:
        key = (
            min(rel.parent_id, rel.child_id),
            max(rel.parent_id, rel.child_id),
            rel.type,
        )
        if key in seen_edges:
            continue
        seen_edges.add(key)
        edges.append(
            {
                "id": f"e{rel.id}",
                "source": str(rel.parent_id),
                "target": str(rel.child_id),
                "type": rel.type,
                "label": rel.type,
                "marriage_date": rel.marriage_date,
            }
        )

    return {"nodes": nodes, "edges": edges}
