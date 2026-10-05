export type LineStyle = "solid" | "dashed";

export type LineSettings = {
    spouseLineColor: string;
    parentLineColor: string;
    spouseLineStyle: LineStyle;
    parentLineStyle: LineStyle;
    spouseLineWidth: number;
    parentLineWidth: number;
};

export const DEFAULT_LINE_SETTINGS: LineSettings = {
    spouseLineColor: "#a855f7",
    parentLineColor: "#6366f1",
    spouseLineStyle: "dashed",
    parentLineStyle: "solid",
    spouseLineWidth: 2,
    parentLineWidth: 1.5,
};

const STORAGE_KEY = "kazoku-line-settings";

export function readLineSettings(): Partial<LineSettings> {
    if (typeof window === "undefined") return {};
    try {
        return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<LineSettings>;
    } catch {
        return {};
    }
}

export function saveLineSettings(settings: LineSettings): void {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}
