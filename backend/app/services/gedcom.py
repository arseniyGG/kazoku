import re
from typing import Optional


def gedcom_date(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    parts = value.strip().split()
    months = {
        "JAN": "01", "FEB": "02", "MAR": "03", "APR": "04",
        "MAY": "05", "JUN": "06", "JUL": "07", "AUG": "08",
        "SEP": "09", "OCT": "10", "NOV": "11", "DEC": "12",
    }
    if len(parts) >= 3 and parts[1].upper() in months and parts[2].isdigit():
        return f"{parts[0].zfill(2)}.{months[parts[1].upper()]}.{parts[2]}"
    return parts[-1] if parts[-1].isdigit() and len(parts[-1]) == 4 else None


def to_gedcom_date(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    match = re.fullmatch(r"(\d{2})\.(\d{2})\.(\d{4})", value.strip())
    if not match:
        return None
    months = {
        "01": "JAN", "02": "FEB", "03": "MAR", "04": "APR",
        "05": "MAY", "06": "JUN", "07": "JUL", "08": "AUG",
        "09": "SEP", "10": "OCT", "11": "NOV", "12": "DEC",
    }
    month = months.get(match[2])
    return f"{int(match[1])} {month} {match[3]}" if month else None


def parse_gedcom(content: str) -> tuple[dict[str, dict], dict[str, dict]]:
    individuals: dict[str, dict] = {}
    families: dict[str, dict] = {}
    current = None
    current_type = None
    last_tag = None
    for raw_line in content.splitlines():
        parts = raw_line.strip().split(" ", 2)
        if len(parts) < 2:
            continue
        level = parts[0]
        if level == "0":
            current = parts[1]
            current_type = parts[2] if len(parts) > 2 else ""
            if "INDI" in current_type:
                individuals[current] = {
                    "name": "Unknown",
                    "gender": "male",
                    "birth_date": None,
                    "death_date": None,
                    "is_alive": True,
                    "siblings": [],
                }
            elif "FAM" in current_type:
                families[current] = {
                    "husb": None,
                    "wife": None,
                    "chil": [],
                    "marriage_date": None,
                }
            last_tag = None
            continue
        if not current or not parts[1].strip():
            continue
        tag = parts[1]
        value = parts[2] if len(parts) > 2 else ""
        if current in individuals:
            person = individuals[current]
            if tag == "NAME":
                person["name"] = re.sub(
                    r"\s+", " ", value.replace("/", "")
                ).strip()
            elif tag == "SEX":
                person["gender"] = "female" if value.upper() == "F" else "male"
            elif tag == "DATE" and last_tag == "BIRT":
                person["birth_date"] = gedcom_date(value)
            elif tag == "DATE" and last_tag == "DEAT":
                person["death_date"] = gedcom_date(value)
                person["is_alive"] = False
            elif tag == "DEAT":
                person["is_alive"] = True if value.upper() == "N" else False
            elif tag == "_SIBL":
                person["siblings"].append(value)
        elif current in families:
            family = families[current]
            if tag == "HUSB":
                family["husb"] = value
            elif tag == "WIFE":
                family["wife"] = value
            elif tag == "CHIL":
                family["chil"].append(value)
            elif tag == "DATE" and last_tag == "MARR":
                family["marriage_date"] = gedcom_date(value)
        last_tag = tag
    return individuals, families
