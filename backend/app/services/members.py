from ..models import MemberORM


def serialize_member(member: MemberORM) -> dict:
    photo_url = member.photo_url
    if photo_url and not photo_url.startswith("http"):
        photo_url = f"http://127.0.0.1:8000{photo_url}"
    return {
        "id": str(member.id),
        "label": member.name,
        "gender": member.gender,
        "birth_date": member.birth_date,
        "is_alive": member.is_alive,
        "death_date": member.death_date,
        "biography": member.biography,
        "photo_url": photo_url,
    }
