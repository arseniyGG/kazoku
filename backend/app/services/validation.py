import re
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
    if re.fullmatch(r"^\d{4}$", value.strip()):
        return value.strip()
    if re.fullmatch(r"^\d{2}\.\d{2}\.\d{4}$", value.strip()):
        return value.strip()
    raise HTTPException(
        status_code=400,
        detail="Дата рождения должна быть в формате DD.MM.YYYY или YYYY",
    )
