import re
from datetime import date
from typing import Optional

from fastapi import HTTPException


def validate_name(name: str) -> str:
    trimmed = name.strip()
    if not trimmed or not re.fullmatch(r"^[A-Za-zА-Яа-яЁё\s-]+$", trimmed):
        raise HTTPException(
            status_code=400,
            detail="ФИО должно содержать только буквы, пробелы и дефисы",
        )
    return trimmed


def validate_birth_date(value: Optional[str]) -> Optional[str]:
    if value in (None, ""):
        return None
    trimmed = value.strip()
    if re.fullmatch(r"^\d{4}$", trimmed):
        return trimmed
    match = re.fullmatch(r"^(\d{2})\.(\d{2})\.(\d{4})$", trimmed)
    if match:
        day, month, year = map(int, match.groups())
        try:
            date(year, month, day)
        except ValueError:
            pass
        else:
            return trimmed
    raise HTTPException(
        status_code=400,
        detail="Дата рождения должна быть в формате DD.MM.YYYY или YYYY",
    )


def _birth_date_parts(value: Optional[str]) -> tuple[int, int, int] | None:
    if not value:
        return None
    trimmed = value.strip()
    if re.fullmatch(r"\d{4}", trimmed):
        return int(trimmed), 1, 1
    match = re.fullmatch(r"(\d{2})\.(\d{2})\.(\d{4})", trimmed)
    if not match:
        return None
    day, month, year = map(int, match.groups())
    try:
        date(year, month, day)
    except ValueError:
        return None
    return year, month, day


def age_at(older_birth: Optional[str], later_birth: Optional[str]) -> int | None:
    older = _birth_date_parts(older_birth)
    later = _birth_date_parts(later_birth)
    if not older or not later:
        return None
    years = later[0] - older[0]
    if (later[1], later[2]) < (older[1], older[2]):
        years -= 1
    return years


def validate_relationship_ages(
    relationship_type: str,
    parent_birth: Optional[str],
    child_birth: Optional[str],
) -> None:
    if relationship_type == "sibling":
        first_age = age_at(parent_birth, child_birth)
        second_age = age_at(child_birth, parent_birth)
        if first_age is not None and second_age is not None:
            gap = max(first_age, second_age)
            if gap > 30:
                raise HTTPException(
                    status_code=400,
                    detail="Разница в возрасте между братом и сестрой не может превышать 30 лет.",
                )
        return

    age = age_at(parent_birth, child_birth)
    if age is not None and not 16 <= age <= 50:
        raise HTTPException(
            status_code=400,
            detail="Родитель должен быть старше ребёнка от 16 до 50 лет.",
        )


def generation_level(
    member_id: int,
    parent_ids_by_child: dict[int, list[int]],
    path: Optional[set[int]] = None,
) -> int | None:
    current_path = path or set()
    if member_id in current_path:
        return None
    parents = parent_ids_by_child.get(member_id, [])
    if not parents:
        return 0
    next_path = current_path | {member_id}
    levels = [
        generation_level(parent_id, parent_ids_by_child, next_path)
        for parent_id in parents
    ]
    if any(level is None for level in levels):
        return None
    return max(level for level in levels if level is not None) + 1


def validate_death_date(
    death_date: Optional[str], birth_date: Optional[str]
) -> Optional[str]:
    validated = validate_birth_date(death_date)
    if not validated:
        return None
    death = _birth_date_parts(validated)
    birth = _birth_date_parts(birth_date)
    if not death:
        return None
    death_value = date(*death)
    if death_value > date.today():
        raise HTTPException(
            status_code=400, detail="Дата смерти не может быть в будущем."
        )
    if birth and death_value < date(*birth):
        raise HTTPException(
            status_code=400,
            detail="Дата смерти не может быть раньше даты рождения.",
        )
    return validated
