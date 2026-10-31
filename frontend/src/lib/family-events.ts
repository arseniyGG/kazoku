import { RawEdge } from "./family-layout";

export type UpcomingFamilyEvent = {
    kind: "birthday" | "wedding";
    daysUntil: number;
};

function parseDayAndMonth(date: string): { day: number; month: number } | null {
    const match = date.match(/^(\d{2})\.(\d{2})\.(?:\d{4})$/);
    if (!match) return null;

    const day = Number(match[1]);
    const month = Number(match[2]);
    const validationYear = 2000;
    const parsedDate = new Date(Date.UTC(validationYear, month - 1, day));
    if (
        parsedDate.getUTCFullYear() !== validationYear ||
        parsedDate.getUTCMonth() !== month - 1 ||
        parsedDate.getUTCDate() !== day
    ) {
        return null;
    }

    return { day, month };
}

function daysUntilNextOccurrence(
    date: string | null | undefined,
    today: Date,
): number | null {
    if (!date) return null;
    const parts = parseDayAndMonth(date);
    if (!parts) return null;

    const todayUtc = Date.UTC(
        today.getFullYear(),
        today.getMonth(),
        today.getDate(),
    );
    const thisYear = today.getFullYear();

    for (let year = thisYear; year <= thisYear + 4; year += 1) {
        const occurrence = new Date(Date.UTC(year, parts.month - 1, parts.day));
        if (
            occurrence.getUTCFullYear() !== year ||
            occurrence.getUTCMonth() !== parts.month - 1 ||
            occurrence.getUTCDate() !== parts.day
        ) {
            continue;
        }

        const daysUntil = Math.round((occurrence.getTime() - todayUtc) / 86_400_000);
        if (daysUntil >= 0) return daysUntil;
    }

    return null;
}

export function formatDaysUntil(days: number): string {
    if (days === 0) return "сегодня";
    const lastTwoDigits = days % 100;
    const lastDigit = days % 10;
    const unit =
        lastTwoDigits >= 11 && lastTwoDigits <= 14
            ? "дней"
            : lastDigit === 1
                ? "день"
                : lastDigit >= 2 && lastDigit <= 4
                    ? "дня"
                    : "дней";
    return `через ${days} ${unit}`;
}

export function getUpcomingFamilyEvent(
    memberId: string,
    birthDate: string | null | undefined,
    relationships: RawEdge[],
    today = new Date(),
): UpcomingFamilyEvent | null {
    const events: UpcomingFamilyEvent[] = [];
    const birthdayDays = daysUntilNextOccurrence(birthDate, today);
    if (birthdayDays !== null && birthdayDays <= 14) {
        events.push({ kind: "birthday", daysUntil: birthdayDays });
    }

    relationships.forEach((relationship) => {
        if (
            relationship.type !== "spouse" ||
            (relationship.source !== memberId && relationship.target !== memberId)
        ) {
            return;
        }

        const weddingDays = daysUntilNextOccurrence(
            relationship.marriage_date,
            today,
        );
        if (weddingDays !== null && weddingDays <= 14) {
            events.push({ kind: "wedding", daysUntil: weddingDays });
        }
    });

    return events.sort((left, right) => left.daysUntil - right.daysUntil)[0] ?? null;
}
