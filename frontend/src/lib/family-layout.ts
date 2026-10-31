// Pure family graph types, constants, and layout helpers.


export type MemberData = {
    id: string;
    label: string;
    gender: "male" | "female";
    birth_date?: string | null;
    is_alive?: boolean;
    death_date?: string | null;
    biography?: string | null;
    photo_url?: string | null;
};
export type RawNode = {
    id: string;
    type: "custom";
    position: { x: number; y: number };
    data: Omit<MemberData, "id">;
};

export type RawEdge = {
    id: string;
    source: string;
    target: string;
    type?: string | null;
    marriage_date?: string | null;
    animated?: boolean;
    style?: Record<string, unknown>;
};
export type Couple = { male: string; female: string };

// ---------- Константы ----------
export const NODE_W = 180;
export const NODE_H = 92;
export const LEVEL_HEIGHT = 240;
export const COUPLE_GAP = 40;
export const SIBLING_GAP = 60;
const SPOUSE_ORDER_SWAP_THRESHOLD = NODE_W;
export const GHOST_SIZE = 1;
export const DEFAULT_AVATAR = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#1e293b"/><circle cx="60" cy="43" r="22" fill="#94a3b8"/><path d="M22 108c4-25 18-38 38-38s34 13 38 38" fill="#64748b"/></svg>',
)}`;
// ---------- Хелперы ----------
// СТАЛО (Замените функцию findCouples целиком)
export function findCouples(members: MemberData[], edges: RawEdge[]): Couple[] {
    const spouseEdges = edges.filter((e) => e.type === "spouse");
    const byId = new Map(members.map((m) => [m.id, m]));

    const visited = new Set<string>();
    const couples: Couple[] = [];

    spouseEdges.forEach((e) => {
        // Если кто-то из этой пары уже состоит в другом браке в интерфейсе, пропускаем, чтобы не дублировать
        if (visited.has(e.source) || visited.has(e.target)) return;

        const a = byId.get(e.source);
        const b = byId.get(e.target);
        if (!a || !b) return;

        visited.add(a.id);
        visited.add(b.id);

        // Жесткая проверка: мужчина всегда идет в поле male, женщина в female
        if (a.gender === "male" && b.gender === "female") {
            couples.push({ male: a.id, female: b.id });
        } else if (a.gender === "female" && b.gender === "male") {
            couples.push({ male: b.id, female: a.id });
        } else {
            // На случай, если пол не указан или совпадает
            couples.push({ male: a.id, female: b.id });
        }
    });

    return couples;
}


export function computeChildrenByCouple(
    couples: Couple[],
    edges: RawEdge[],
): Map<string, Set<string>> {
    const parentChild = edges.filter(
        (e) => e.type === "parent-child" && e.source && e.target && e.source !== e.target,
    );
    const result = new Map<string, Set<string>>();

    couples.forEach((c) => {
        const key = `${c.male}__${c.female}`;
        const children = new Set<string>();

        parentChild.forEach((e) => {
            // Ребенок относится к паре, если родителем указан ХОТЯ БЫ один из супругов
            if (e.source === c.male || e.source === c.female) {
                children.add(e.target);
            }
        });

        if (children.size > 0) result.set(key, children);
    });

    return result;
}

// ---------- Расчёт координат ----------
export type LayoutNode = {
    id: string;
    x: number;
    y: number;
    isGhost?: boolean;
};

export type LayoutResult = {
    nodes: LayoutNode[];
    edges: Array<{
        id: string;
        source: string;
        target: string;
        kind: "spouse" | "parent-child" | "sibling" | "ghost-link";
    }>;
};

function compareIds(left: string, right: string) {
    return Number(left) - Number(right);
}

export function computeRecursiveLayout(
    members: MemberData[],
    edges: RawEdge[],
    couples: Couple[],
    childrenByCouple: Map<string, Set<string>>,
): LayoutResult {
    const byId = new Map(members.map((m) => [m.id, m]));
    const spouseMap = new Map<string, string>();
    couples.forEach((c) => {
        spouseMap.set(c.male, c.female);
        spouseMap.set(c.female, c.male);
    });

    const parentChildEdges = edges.filter(
        (e) => e.type === "parent-child" && e.source && e.target && e.source !== e.target,
    );

    // ============================================================
    // 1. Семьи
    // ============================================================
    type Family = {
        key: string;
        memberIds: string[];
        childrenIds: string[];
    };

    const families = new Map<string, Family>();

    // Семьи для пар
    couples.forEach((c) => {
        const key = `${c.male}__${c.female}`;
        const kids = Array.from(childrenByCouple.get(key) ?? []).sort(compareIds);
        families.set(key, {
            key,
            memberIds: [c.male, c.female],
            childrenIds: kids,
        });
    });

    // Each unpartnered person still needs a family block so that a child with
    // two parents is positioned exactly once, under its selected parent block.
    members.forEach((m) => {
        if (spouseMap.has(m.id)) return;

        const kids = parentChildEdges
            .filter((e) => e.source === m.id)
            .map((e) => e.target);
        const uniqueKids = Array.from(new Set(kids)).sort(compareIds);

        const key = `single__${m.id}`;
        families.set(key, {
            key,
            memberIds: [m.id],
            childrenIds: uniqueKids,
        });
    });

    // Быстрый доступ: id → familyKey
    const familiesOfPerson = new Map<string, string[]>();

    families.forEach((f) => {
        f.memberIds.forEach((id) => {
            const current = familiesOfPerson.get(id) ?? [];
            current.push(f.key);
            familiesOfPerson.set(id, current);
        });
    });

    // ============================================================
    // 2. Дерево семей
    // ============================================================
    const parentFamilyOf = new Map<string, string | null>();
    families.forEach((f) => {
        const candidates = Array.from(families.values())
            .filter((other) => other.key !== f.key)
            .map((other) => ({
                key: other.key,
                matchedChildren: f.memberIds.filter((memberId) =>
                    other.childrenIds.includes(memberId),
                ).length,
            }))
            .filter((candidate) => candidate.matchedChildren > 0)
            .sort((left, right) => right.matchedChildren - left.matchedChildren);
        parentFamilyOf.set(f.key, candidates[0]?.key ?? null);
    });

    function getChildFamilyKey(
        childId: string,
        parentFamilyKey: string,
    ): string | undefined {
        return (familiesOfPerson.get(childId) ?? []).find(
            (familyKey) => parentFamilyOf.get(familyKey) === parentFamilyKey,
        );
    }

    type ChildLayoutItem = {
        familyKey?: string;
        memberIds: string[];
        width: number;
    };

    function getChildLayoutItems(family: Family): ChildLayoutItem[] {
        const items = new Map<string, ChildLayoutItem>();
        family.childrenIds.forEach((childId) => {
            const childFamilyKey = getChildFamilyKey(childId, family.key);
            if (childFamilyKey) {
                const item = items.get(childFamilyKey) ?? {
                    familyKey: childFamilyKey,
                    memberIds: [],
                    width: NODE_W,
                };
                item.memberIds.push(childId);
                items.set(childFamilyKey, item);
                return;
            }
            if (familiesOfPerson.has(childId)) return;
            items.set(`person:${childId}`, {
                memberIds: [childId],
                width: NODE_W,
            });
        });
        return Array.from(items.values()).sort((left, right) => {
            const leftIndex = family.childrenIds.indexOf(left.memberIds[0]);
            const rightIndex = family.childrenIds.indexOf(right.memberIds[0]);
            return leftIndex - rightIndex;
        });
    }

    const childFamiliesOf = new Map<string, string[]>();
    families.forEach((f) => {
        const parentKey = parentFamilyOf.get(f.key);
        if (parentKey) {
            if (!childFamiliesOf.has(parentKey))
                childFamiliesOf.set(parentKey, []);
            childFamiliesOf.get(parentKey)!.push(f.key);
        }
    });

    childFamiliesOf.forEach((childKeys, parentKey) => {
        const parentFamily = families.get(parentKey);
        if (!parentFamily) return;
        childKeys.sort((leftKey, rightKey) => {
            const leftChild = families.get(leftKey)?.memberIds[0] ?? "0";
            const rightChild = families.get(rightKey)?.memberIds[0] ?? "0";
            const leftIndex = parentFamily.childrenIds.indexOf(leftChild);
            const rightIndex = parentFamily.childrenIds.indexOf(rightChild);
            return (leftIndex < 0 ? Number.MAX_SAFE_INTEGER : leftIndex)
                - (rightIndex < 0 ? Number.MAX_SAFE_INTEGER : rightIndex);
        });
    });

    // ============================================================
    // 3. Ширина семей
    // ============================================================
    const familyWidth = new Map<string, number>();
    const widthsInProgress = new Set<string>();

    function computeWidth(familyKey: string): number {
        if (familyWidth.has(familyKey)) return familyWidth.get(familyKey)!;
        const f = families.get(familyKey);
        if (!f) return NODE_W;

        const own =
            f.memberIds.length === 2 ? NODE_W * 2 + COUPLE_GAP : NODE_W;

        if (widthsInProgress.has(familyKey)) return own;
        widthsInProgress.add(familyKey);
        const childItems = getChildLayoutItems(f);
        if (childItems.length === 0) {
            widthsInProgress.delete(familyKey);
            familyWidth.set(familyKey, own);
            return own;
        }

        const totalChildrenWidth = childItems.reduce(
            (total, item) =>
                total +
                (item.familyKey ? computeWidth(item.familyKey) : item.width),
            0,
        ) + (childItems.length - 1) * SIBLING_GAP;

        const width = Math.max(own, totalChildrenWidth);
        widthsInProgress.delete(familyKey);
        familyWidth.set(familyKey, width);
        return width;
    }

    families.forEach((f) => computeWidth(f.key));

    // ============================================================
    // 4. Уровни
    // ============================================================
    const familyLevel = new Map<string, number>();
    const familiesInLevelPath = new Set<string>();

    function computeLevels(familyKey: string, level: number) {
        if (familiesInLevelPath.has(familyKey)) return;
        familiesInLevelPath.add(familyKey);
        familyLevel.set(familyKey, level);
        const childKeys = childFamiliesOf.get(familyKey) ?? [];
        childKeys.forEach((ck) => computeLevels(ck, level + 1));
        familiesInLevelPath.delete(familyKey);
    }

    const rootFamilies = Array.from(families.keys()).filter(
        (k) =>
            parentFamilyOf.get(k) === null ||
            parentFamilyOf.get(k) === undefined,
    );

    rootFamilies.forEach((rk) => computeLevels(rk, 0));

    // ============================================================
    // 5. Раскладка
    // ============================================================
    const placed = new Map<string, LayoutNode>();
    const ghostNodes = new Map<string, LayoutNode>();
    const layoutEdges: LayoutResult["edges"] = [];
    const laidOutFamilies = new Set<string>();

    function layoutFamily(
        familyKey: string,
        xLeft: number,
    ): number {
        const f = families.get(familyKey);
        if (!f) return xLeft;
        if (laidOutFamilies.has(familyKey)) {
            return xLeft + (familyWidth.get(familyKey) ?? NODE_W);
        }
        laidOutFamilies.add(familyKey);

        const level = familyLevel.get(familyKey) ?? 0;
        const y = level * LEVEL_HEIGHT;

        const own =
            f.memberIds.length === 2 ? NODE_W * 2 + COUPLE_GAP : NODE_W;
        const totalWidth = familyWidth.get(familyKey) ?? own;

        // Позиционируем карточку/пару по выделенному ей левому краю
        let currentX = xLeft + (totalWidth - own) / 2;

        // === АБСОЛЮТНАЯ ЗАЩИТА ПАР ОТ НАЕЗДОВ (ИСПРАВЛЕНО) ===
        if (f.memberIds.length === 2) {
            const [id1, id2] = f.memberIds;

            // Нам плевать на пол из базы — просто физически ставим первую карточку слева, а вторую справа
            placed.set(id1, { id: id1, x: currentX + NODE_W / 2, y });
            placed.set(id2, { id: id2, x: currentX + NODE_W / 2 + NODE_W + COUPLE_GAP, y });

            layoutEdges.push({
                id: `sp-${id1}-${id2}`,
                source: id1,
                target: id2,
                kind: "spouse",
            });
        } else {

            const id = f.memberIds[0];
            placed.set(id, { id, x: currentX + NODE_W / 2, y });
        }

        // ghostX = геометрический центр текущей пары
        const ghostX = currentX + own / 2;

        // ---- Рекурсия ----
        const childItems = getChildLayoutItems(f);
        if (f.childrenIds.length > 0) {
            const ghostId = `ghost-${f.key}`;

            ghostNodes.set(ghostId, {
                id: ghostId,
                x: ghostX,
                y: y + LEVEL_HEIGHT / 2,
                isGhost: true,
            });

            f.childrenIds.forEach((childId) => {
                layoutEdges.push({
                    id: `gc-${ghostId}-${childId}`,
                    source: ghostId,
                    target: childId,
                    kind: "parent-child",
                });
            });

            if (childItems.length === 0) return xLeft + totalWidth;

            childItems.forEach((item) => {
                if (item.familyKey) {
                    item.width = familyWidth.get(item.familyKey) ?? NODE_W;
                }
            });
            const childrenTotalWidth =
                childItems.reduce((sum, item) => sum + item.width, 0) +
                (childItems.length - 1) * SIBLING_GAP;

            if (childItems.length === 1) {
                const item = childItems[0];
                if (item.familyKey) {
                    const childFamily = families.get(item.familyKey);
                    if (childFamily) {
                        const childOwn =
                            childFamily.memberIds.length === 2
                                ? NODE_W * 2 + COUPLE_GAP
                                : NODE_W;
                        const localAnchors = item.memberIds
                            .map((id) => childFamily.memberIds.indexOf(id))
                            .filter((index) => index >= 0)
                            .map((index) => index * (NODE_W + COUPLE_GAP) + NODE_W / 2);
                        const anchorOffset = localAnchors.length
                            ? localAnchors.reduce((sum, offset) => sum + offset, 0) / localAnchors.length
                            : NODE_W / 2;
                        const childLeft =
                            ghostX -
                            anchorOffset -
                            (item.width - childOwn) / 2;
                        layoutFamily(
                            item.familyKey,
                            childLeft,
                        );
                    }
                }
                return xLeft + totalWidth;
            }

            let childCursor = ghostX - childrenTotalWidth / 2;
            childItems.forEach((item) => {
                if (item.familyKey) {
                    layoutFamily(item.familyKey, childCursor);
                }
                childCursor += item.width + SIBLING_GAP;
            });
        }

        return xLeft + totalWidth;
    }

    // ============================================================
    // 6. Запуск корневых
    // ============================================================
    let rootCursor = 0;
    rootFamilies.forEach((rk) => {
        const w = familyWidth.get(rk) ?? NODE_W;
        layoutFamily(rk, rootCursor);
        rootCursor += w + SIBLING_GAP * 2;
    });
    families.forEach((family) => {
        if (laidOutFamilies.has(family.key)) return;
        const width = familyWidth.get(family.key) ?? NODE_W;
        familyLevel.set(family.key, 0);
        layoutFamily(family.key, rootCursor);
        rootCursor += width + SIBLING_GAP * 2;
    });

    const familiesByLevel = new Map<number, Family[]>();
    families.forEach((family) => {
        const level = familyLevel.get(family.key) ?? 0;
        const row = familiesByLevel.get(level) ?? [];
        row.push(family);
        familiesByLevel.set(level, row);
    });
    familiesByLevel.forEach((row) => {
        row.sort((left, right) => {
            const leftNode = placed.get(left.memberIds[0]);
            const rightNode = placed.get(right.memberIds[0]);
            return (leftNode?.x ?? 0) - (rightNode?.x ?? 0);
        });
        let rightEdge = Number.NEGATIVE_INFINITY;
        row.forEach((family) => {
            const firstMember = placed.get(family.memberIds[0]);
            if (!firstMember) return;
            const leftEdge = firstMember.x - NODE_W / 2;
            const ownWidth =
                family.memberIds.length === 2
                    ? NODE_W * 2 + COUPLE_GAP
                    : NODE_W;
            const shift = Math.max(0, rightEdge + SIBLING_GAP - leftEdge);
            if (shift > 0) {
                family.memberIds.forEach((memberId) => {
                    const node = placed.get(memberId);
                    if (node) node.x += shift;
                });
                const ghost = ghostNodes.get(`ghost-${family.key}`);
                if (ghost) ghost.x += shift;
            }
            rightEdge = Math.max(leftEdge + shift + ownWidth, leftEdge + ownWidth);
        });
    });

    const uniqueEdges = Array.from(
        new Map(
            layoutEdges.map((edge) => {
                const endpoints =
                    edge.kind === "spouse"
                        ? [edge.source, edge.target].sort().join("|")
                        : `${edge.source}|${edge.target}`;
                return [`${edge.kind}|${endpoints}`, edge] as const;
            }),
        ).values(),
    ).map((edge, index) => ({
        ...edge,
        id: `${edge.kind}-${index}-${edge.source}-${edge.target}`,
    }));

    return {
        nodes: [
            ...Array.from(placed.values()),
            ...Array.from(ghostNodes.values()),
        ],
        edges: uniqueEdges,
    };
}

type FamilyUnit = {
    key: string;
    memberIds: string[];
    childrenIds: string[];
    parentKeys: string[];
    width: number;
    level: number;
    x: number;
};

export function computeFamilyUnitLayout(
    members: MemberData[],
    edges: RawEdge[],
    couples: Couple[],
    childrenByCouple: Map<string, Set<string>>,
): LayoutResult {
    const validMembers = new Set(members.map((member) => member.id));
    const parentChildEdges = edges.filter(
        (edge) =>
            edge.type === "parent-child" &&
            edge.source !== edge.target &&
            validMembers.has(edge.source) &&
            validMembers.has(edge.target),
    );
    const partnerByMember = new Map<string, string>();
    const units = new Map<string, FamilyUnit>();
    const unitByMember = new Map<string, string>();

    for (const couple of couples) {
        const key = `${couple.male}__${couple.female}`;
        const unit: FamilyUnit = {
            key,
            memberIds: [couple.male, couple.female],
            childrenIds: Array.from(childrenByCouple.get(key) ?? [])
                .filter((id) => validMembers.has(id))
                .sort(compareIds),
            parentKeys: [],
            width: NODE_W * 2 + COUPLE_GAP,
            level: 0,
            x: 0,
        };
        units.set(key, unit);
        partnerByMember.set(couple.male, couple.female);
        partnerByMember.set(couple.female, couple.male);
        unitByMember.set(couple.male, key);
        unitByMember.set(couple.female, key);
    }

    for (const member of members) {
        if (unitByMember.has(member.id)) continue;
        const key = `single__${member.id}`;
        const childrenIds = Array.from(
            new Set(
                parentChildEdges
                    .filter((edge) => edge.source === member.id)
                    .map((edge) => edge.target),
            ),
        ).sort(compareIds);
        units.set(key, {
            key,
            memberIds: [member.id],
            childrenIds,
            parentKeys: [],
            width: NODE_W,
            level: 0,
            x: 0,
        });
        unitByMember.set(member.id, key);
    }

    for (const unit of units.values()) {
        const parentKeys = new Set<string>();
        for (const childId of unit.memberIds) {
            for (const edge of parentChildEdges) {
                if (edge.target !== childId) continue;
                const parentKey = unitByMember.get(edge.source);
                if (parentKey && parentKey !== unit.key) parentKeys.add(parentKey);
            }
        }
        unit.parentKeys = Array.from(parentKeys);
    }

    const levelCache = new Map<string, number>();
    const levelPath = new Set<string>();
    const getLevel = (key: string): number => {
        const cached = levelCache.get(key);
        if (cached !== undefined) return cached;
        if (levelPath.has(key)) return 0;
        levelPath.add(key);
        const unit = units.get(key);
        const level = unit?.parentKeys.length
            ? Math.max(...unit.parentKeys.map(getLevel)) + 1
            : 0;
        levelPath.delete(key);
        levelCache.set(key, level);
        return level;
    };
    for (const unit of units.values()) {
        unit.level = getLevel(unit.key);
    }

    const unitsByLevel = new Map<number, FamilyUnit[]>();
    for (const unit of units.values()) {
        const row = unitsByLevel.get(unit.level) ?? [];
        row.push(unit);
        unitsByLevel.set(unit.level, row);
    }

    const spouseClusterKey = (unit: FamilyUnit) => {
        const relatedChildUnitKeys = unit.childrenIds
            .map((childId) => {
                const partnerId = partnerByMember.get(childId);
                return partnerId ? unitByMember.get(partnerId) : undefined;
            })
            .filter((key): key is string => Boolean(key && key !== unit.key))
            .sort();
        return relatedChildUnitKeys[0] ?? unit.key;
    };

    const placed = new Map<string, LayoutNode>();
    const ghostNodes = new Map<string, LayoutNode>();
    const layoutEdges: LayoutResult["edges"] = [];
    const sortedLevels = Array.from(unitsByLevel.keys()).sort((a, b) => a - b);

    for (const level of sortedLevels) {
        const row = unitsByLevel.get(level)!;
        const rootRow = row.every((unit) => unit.parentKeys.length === 0);
        const desiredX = new Map<string, number>();

        for (const unit of row) {
            if (unit.parentKeys.length === 0) {
                desiredX.set(unit.key, 0);
                continue;
            }
            const parentCenters = unit.parentKeys
                .map((parentKey) => {
                    const parent = units.get(parentKey);
                    return parent
                        ? parent.x + parent.width / 2
                        : undefined;
                })
                .filter((x): x is number => x !== undefined);
            desiredX.set(
                unit.key,
                parentCenters.length
                    ? parentCenters.reduce((sum, x) => sum + x, 0) /
                        parentCenters.length -
                        unit.width / 2
                    : 0,
            );
        }

        row.sort((left, right) => {
            if (rootRow) {
                const clusterOrder = spouseClusterKey(left).localeCompare(
                    spouseClusterKey(right),
                    undefined,
                    { numeric: true },
                );
                if (clusterOrder !== 0) return clusterOrder;
            }
            return (
                desiredX.get(left.key)! - desiredX.get(right.key)! ||
                left.key.localeCompare(right.key, undefined, { numeric: true })
            );
        });

        let nextX = Number.NEGATIVE_INFINITY;
        for (const unit of row) {
            const preferredX = desiredX.get(unit.key) ?? 0;
            unit.x = Math.max(preferredX, nextX);
            nextX = unit.x + unit.width + SIBLING_GAP;

            const y = level * LEVEL_HEIGHT;
            unit.memberIds.forEach((memberId, index) => {
                placed.set(memberId, {
                    id: memberId,
                    x: unit.x + NODE_W / 2 + index * (NODE_W + COUPLE_GAP),
                    y,
                });
            });

            if (unit.memberIds.length === 2) {
                layoutEdges.push({
                    id: `sp-${unit.memberIds[0]}-${unit.memberIds[1]}`,
                    source: unit.memberIds[0],
                    target: unit.memberIds[1],
                    kind: "spouse",
                });
            }

            if (unit.childrenIds.length > 0) {
                const ghostId = `ghost-${unit.key}`;
                ghostNodes.set(ghostId, {
                    id: ghostId,
                    x: unit.x + unit.width / 2,
                    y: y + LEVEL_HEIGHT / 2,
                    isGhost: true,
                });
                for (const childId of unit.childrenIds) {
                    layoutEdges.push({
                        id: `gc-${ghostId}-${childId}`,
                        source: ghostId,
                        target: childId,
                        kind: "parent-child",
                    });
                }
            }
        }
    }

    const uniqueEdges = Array.from(
        new Map(
            layoutEdges.map((edge) => {
                const endpoints =
                    edge.kind === "spouse"
                        ? [edge.source, edge.target].sort().join("|")
                        : `${edge.source}|${edge.target}`;
                return [`${edge.kind}|${endpoints}`, edge] as const;
            }),
        ).values(),
    ).map((edge, index) => ({
        ...edge,
        id: `${edge.kind}-${index}-${edge.source}-${edge.target}`,
    }));

    return {
        nodes: [...placed.values(), ...ghostNodes.values()],
        edges: uniqueEdges,
    };
}

function computeSubtreeFamilyLayout(
    members: MemberData[],
    edges: RawEdge[],
    couples: Couple[],
): LayoutResult {
    const memberById = new Map(members.map((member) => [member.id, member]));
    const memberToUnit = new Map<string, string>();
    const units = new Map<
        string,
        { key: string; memberIds: string[]; childIds: Set<string> }
    >();

    for (const couple of couples) {
        if (!memberById.has(couple.male) || !memberById.has(couple.female)) {
            continue;
        }
        const key = `${couple.male}__${couple.female}`;
        units.set(key, {
            key,
            memberIds: [couple.male, couple.female],
            childIds: new Set(),
        });
        memberToUnit.set(couple.male, key);
        memberToUnit.set(couple.female, key);
    }
    for (const member of members) {
        if (memberToUnit.has(member.id)) continue;
        const key = `single__${member.id}`;
        units.set(key, { key, memberIds: [member.id], childIds: new Set() });
        memberToUnit.set(member.id, key);
    }

    const parentChildEdges = edges.filter(
        (edge) =>
            edge.type === "parent-child" &&
            edge.source !== edge.target &&
            memberToUnit.has(edge.source) &&
            memberToUnit.has(edge.target),
    );
    const parentCandidates = new Map<
        string,
        Map<string, { edgeCount: number; linkedChildren: Set<string> }>
    >();
    for (const edge of parentChildEdges) {
        const parentUnit = memberToUnit.get(edge.source)!;
        const childUnit = memberToUnit.get(edge.target)!;
        if (parentUnit === childUnit) continue;
        units.get(parentUnit)!.childIds.add(edge.target);
        const candidates = parentCandidates.get(childUnit) ?? new Map();
        const current = candidates.get(parentUnit) ?? {
            edgeCount: 0,
            linkedChildren: new Set<string>(),
        };
        current.edgeCount += 1;
        current.linkedChildren.add(edge.target);
        candidates.set(parentUnit, current);
        parentCandidates.set(childUnit, candidates);
    }

    const parentOf = new Map<string, string>();
    const orderedUnits = Array.from(units.values()).sort((left, right) => {
        const leftScore = Math.max(
            0,
            ...Array.from(parentCandidates.get(left.key)?.values() ?? []).map(
                (candidate) => candidate.edgeCount,
            ),
        );
        const rightScore = Math.max(
            0,
            ...Array.from(parentCandidates.get(right.key)?.values() ?? []).map(
                (candidate) => candidate.edgeCount,
            ),
        );
        return rightScore - leftScore || compareIds(left.memberIds[0], right.memberIds[0]);
    });

    for (const unit of orderedUnits) {
        const candidates = Array.from(
            parentCandidates.get(unit.key)?.entries() ?? [],
        ).sort(
            ([leftKey, left], [rightKey, right]) =>
                right.edgeCount - left.edgeCount ||
                right.linkedChildren.size - left.linkedChildren.size ||
                compareIds(units.get(leftKey)!.memberIds[0], units.get(rightKey)!.memberIds[0]),
        );
        for (const [candidateKey] of candidates) {
            let ancestor: string | undefined = candidateKey;
            let wouldCycle = false;
            while (ancestor) {
                if (ancestor === unit.key) {
                    wouldCycle = true;
                    break;
                }
                ancestor = parentOf.get(ancestor);
            }
            if (!wouldCycle) {
                parentOf.set(unit.key, candidateKey);
                break;
            }
        }
    }

    const childUnits = new Map<string, string[]>();
    for (const [childKey, parentKey] of parentOf) {
        const children = childUnits.get(parentKey) ?? [];
        children.push(childKey);
        childUnits.set(parentKey, children);
    }
    const spouseClusterKey = (unitKey: string) => {
        const unit = units.get(unitKey)!;
        const childUnitKeys = Array.from(unit.childIds)
            .map((childId) => memberToUnit.get(childId))
            .filter(
                (childUnitKey): childUnitKey is string =>
                    Boolean(childUnitKey && childUnitKey !== unitKey),
            )
            .sort((left, right) =>
                left.localeCompare(right, undefined, { numeric: true }),
            );
        return childUnitKeys[0] ?? unitKey;
    };
    for (const [parentKey, children] of childUnits) {
        const parent = units.get(parentKey)!;
        children.sort((leftKey, rightKey) => {
            const left = units.get(leftKey)!;
            const right = units.get(rightKey)!;
            const leftIndex = Math.min(
                ...left.memberIds.map((id) => {
                    const index = Array.from(parent.childIds).indexOf(id);
                    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
                }),
            );
            const rightIndex = Math.min(
                ...right.memberIds.map((id) => {
                    const index = Array.from(parent.childIds).indexOf(id);
                    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
                }),
            );
            return leftIndex - rightIndex || compareIds(left.memberIds[0], right.memberIds[0]);
        });
    }

    const subtreeWidths = new Map<string, number>();
    const widthPath = new Set<string>();
    const getSubtreeWidth = (key: string): number => {
        const cached = subtreeWidths.get(key);
        if (cached !== undefined) return cached;
        const unit = units.get(key)!;
        const ownWidth =
            unit.memberIds.length === 2 ? NODE_W * 2 + COUPLE_GAP : NODE_W;
        if (widthPath.has(key)) return ownWidth;
        widthPath.add(key);
        const children = childUnits.get(key) ?? [];
        const childrenWidth = children.reduce(
            (sum, childKey) => sum + getSubtreeWidth(childKey),
            0,
        ) + Math.max(0, children.length - 1) * SIBLING_GAP;
        widthPath.delete(key);
        const width = Math.max(ownWidth, childrenWidth);
        subtreeWidths.set(key, width);
        return width;
    };
    for (const key of units.keys()) getSubtreeWidth(key);

    const levelByUnit = new Map<string, number>();
    const levelPath = new Set<string>();
    const getLevel = (key: string): number => {
        const cached = levelByUnit.get(key);
        if (cached !== undefined) return cached;
        if (levelPath.has(key)) return 0;
        levelPath.add(key);
        const parentKeys = Array.from(parentCandidates.get(key)?.keys() ?? []);
        const level = parentKeys.length
            ? Math.max(...parentKeys.map((parentKey) => getLevel(parentKey))) + 1
            : 0;
        levelPath.delete(key);
        levelByUnit.set(key, level);
        return level;
    };
    for (const key of units.keys()) getLevel(key);

    const placed = new Map<string, LayoutNode>();
    const ghosts = new Map<string, LayoutNode>();
    const layoutEdges: LayoutResult["edges"] = [];
    const positioned = new Set<string>();
    const placeUnit = (key: string, left: number) => {
        if (positioned.has(key)) return;
        positioned.add(key);
        const unit = units.get(key)!;
        const width = subtreeWidths.get(key)!;
        const ownWidth =
            unit.memberIds.length === 2 ? NODE_W * 2 + COUPLE_GAP : NODE_W;
        const unitLeft = left + (width - ownWidth) / 2;
        const level = levelByUnit.get(key) ?? 0;
        const y = level * LEVEL_HEIGHT;
        unit.memberIds.forEach((memberId, index) => {
            placed.set(memberId, {
                id: memberId,
                x: unitLeft + NODE_W / 2 + index * (NODE_W + COUPLE_GAP),
                y,
            });
        });

        if (unit.memberIds.length === 2) {
            layoutEdges.push({
                id: `sp-${unit.memberIds[0]}-${unit.memberIds[1]}`,
                source: unit.memberIds[0],
                target: unit.memberIds[1],
                kind: "spouse",
            });
        }

        const children = childUnits.get(key) ?? [];
        const childWidth =
            children.reduce(
                (sum, childKey) => sum + subtreeWidths.get(childKey)!,
                0,
            ) + Math.max(0, children.length - 1) * SIBLING_GAP;
        let childLeft = left + (width - childWidth) / 2;
        for (const childKey of children) {
            placeUnit(childKey, childLeft);
            childLeft += subtreeWidths.get(childKey)! + SIBLING_GAP;
        }

        const linkedChildIds = Array.from(unit.childIds).sort(compareIds);
        if (linkedChildIds.length > 0) {
            const ghostId = `ghost-${key}`;
            const unitCenter =
                unitLeft + ownWidth / 2;
            ghosts.set(ghostId, {
                id: ghostId,
                x: unitCenter,
                y: y + LEVEL_HEIGHT / 2,
                isGhost: true,
            });
            for (const childId of linkedChildIds) {
                layoutEdges.push({
                    id: `gc-${ghostId}-${childId}`,
                    source: ghostId,
                    target: childId,
                    kind: "parent-child",
                });
            }
        }
    };

    const roots = Array.from(units.keys())
        .filter((key) => !parentOf.has(key))
        .sort((left, right) => {
            const clusterOrder = spouseClusterKey(left).localeCompare(
                spouseClusterKey(right),
                undefined,
                { numeric: true },
            );
            return (
                clusterOrder ||
                compareIds(units.get(left)!.memberIds[0], units.get(right)!.memberIds[0])
            );
        });
    let rootLeft = 0;
    for (const root of roots) {
        placeUnit(root, rootLeft);
        rootLeft += subtreeWidths.get(root)! + SIBLING_GAP * 2;
    }
    for (const key of units.keys()) {
        if (!positioned.has(key)) {
            placeUnit(key, rootLeft);
            rootLeft += subtreeWidths.get(key)! + SIBLING_GAP * 2;
        }
    }

    const uniqueEdges = Array.from(
        new Map(
            layoutEdges.map((edge) => {
                const endpoints =
                    edge.kind === "spouse"
                        ? [edge.source, edge.target].sort().join("|")
                        : `${edge.source}|${edge.target}`;
                return [`${edge.kind}|${endpoints}`, edge] as const;
            }),
        ).values(),
    ).map((edge, index) => ({
        ...edge,
        id: `${edge.kind}-${index}-${edge.source}-${edge.target}`,
    }));
    return {
        nodes: [...placed.values(), ...ghosts.values()],
        edges: uniqueEdges,
    };
}

function computeCrossingMinimizedLayout(
    members: MemberData[],
    edges: RawEdge[],
    couples: Couple[],
): LayoutResult {
    type Unit = {
        key: string;
        memberIds: string[];
        childIds: Set<string>;
        parentKeys: Set<string>;
        level: number;
        x: number;
        width: number;
    };
    const validIds = new Set(members.map((member) => member.id));
    const genderById = new Map(
        members.map((member) => [member.id, member.gender]),
    );
    const getDisplayMemberIds = (memberIds: string[]) =>
        memberIds.length === 2
            ? [...memberIds].sort((leftId, rightId) => {
                const leftGender = genderById.get(leftId);
                const rightGender = genderById.get(rightId);
                if (leftGender === "male" && rightGender === "female") return -1;
                if (leftGender === "female" && rightGender === "male") return 1;
                return compareIds(leftId, rightId);
            })
            : memberIds;
    const units = new Map<string, Unit>();
    const unitByMember = new Map<string, string>();
    for (const couple of couples) {
        if (!validIds.has(couple.male) || !validIds.has(couple.female)) continue;
        const key = `${couple.male}__${couple.female}`;
        units.set(key, {
            key,
            memberIds: [couple.male, couple.female],
            childIds: new Set(),
            parentKeys: new Set(),
            level: 0,
            x: 0,
            width: NODE_W * 2 + COUPLE_GAP,
        });
        unitByMember.set(couple.male, key);
        unitByMember.set(couple.female, key);
    }
    for (const member of members) {
        if (unitByMember.has(member.id)) continue;
        const key = `single__${member.id}`;
        units.set(key, {
            key,
            memberIds: [member.id],
            childIds: new Set(),
            parentKeys: new Set(),
            level: 0,
            x: 0,
            width: NODE_W,
        });
        unitByMember.set(member.id, key);
    }

    const parentChildEdges = edges.filter(
        (edge) =>
            edge.type === "parent-child" &&
            edge.source !== edge.target &&
            unitByMember.has(edge.source) &&
            unitByMember.has(edge.target),
    );
    const parentCandidates = new Map<
        string,
        Map<string, { linkedChildren: Set<string>; edgeCount: number }>
    >();
    for (const edge of parentChildEdges) {
        const parentKey = unitByMember.get(edge.source)!;
        const childKey = unitByMember.get(edge.target)!;
        if (parentKey === childKey) continue;
        const candidates = parentCandidates.get(childKey) ?? new Map();
        const candidate = candidates.get(parentKey) ?? {
            linkedChildren: new Set<string>(),
            edgeCount: 0,
        };
        candidate.linkedChildren.add(edge.target);
        candidate.edgeCount += 1;
        candidates.set(parentKey, candidate);
        parentCandidates.set(childKey, candidates);
    }
    const primaryParentByUnit = new Map<string, string>();
    const childUnitsByPriority = Array.from(units.keys()).sort((left, right) => {
        const score = (key: string) =>
            Math.max(
                0,
                ...Array.from(parentCandidates.get(key)?.values() ?? []).map(
                    (candidate) => candidate.edgeCount,
                ),
            );
        return score(right) - score(left);
    });
    for (const childKey of childUnitsByPriority) {
        const femaleLinked = (candidate: {
            linkedChildren: Set<string>;
            edgeCount: number;
        }) =>
            Array.from(candidate.linkedChildren).some(
                (memberId) => genderById.get(memberId) === "female",
            );
        const candidates = Array.from(
            parentCandidates.get(childKey)?.entries() ?? [],
        ).sort(
            ([leftKey, left], [rightKey, right]) =>
                right.linkedChildren.size - left.linkedChildren.size ||
                right.edgeCount - left.edgeCount ||
                Number(femaleLinked(right)) - Number(femaleLinked(left)) ||
                compareIds(
                    units.get(leftKey)!.memberIds[0],
                    units.get(rightKey)!.memberIds[0],
                ),
        );
        for (const [parentKey, candidate] of candidates) {
            let ancestor: string | undefined = parentKey;
            let createsCycle = false;
            while (ancestor) {
                if (ancestor === childKey) {
                    createsCycle = true;
                    break;
                }
                ancestor = primaryParentByUnit.get(ancestor);
            }
            if (createsCycle) continue;
            primaryParentByUnit.set(childKey, parentKey);
            units.get(childKey)!.parentKeys.add(parentKey);
            for (const childId of candidate.linkedChildren) {
                units.get(parentKey)!.childIds.add(childId);
            }
            break;
        }
    }

    const createsParentCycle = (parentKey: string, childKey: string) => {
        const pending = [parentKey];
        const visited = new Set<string>();
        while (pending.length > 0) {
            const current = pending.pop()!;
            if (current === childKey) return true;
            if (visited.has(current)) continue;
            visited.add(current);
            pending.push(...(units.get(current)?.parentKeys ?? []));
        }
        return false;
    };
    for (const [childKey, candidates] of parentCandidates) {
        for (const [parentKey, candidate] of candidates) {
            if (createsParentCycle(parentKey, childKey)) continue;
            units.get(childKey)!.parentKeys.add(parentKey);
            for (const childId of candidate.linkedChildren) {
                units.get(parentKey)!.childIds.add(childId);
            }
        }
    }

    const levelPath = new Set<string>();
    const getLevel = (key: string): number => {
        const unit = units.get(key)!;
        if (unit.level > 0) return unit.level;
        if (levelPath.has(key)) return 0;
        const primaryParent = primaryParentByUnit.get(key);
        if (!primaryParent) return unit.level;
        levelPath.add(key);
        unit.level = getLevel(primaryParent) + 1;
        levelPath.delete(key);
        return unit.level;
    };
    for (const key of units.keys()) getLevel(key);

    const siblingUnitsByParent = new Map<string, Set<string>>();
    for (const [childKey, candidates] of parentCandidates) {
        candidates.forEach((_candidate, parentKey) => {
            const siblings = siblingUnitsByParent.get(parentKey) ?? new Set<string>();
            siblings.add(childKey);
            siblingUnitsByParent.set(parentKey, siblings);
        });
    }
    for (let pass = 0; pass < units.size; pass += 1) {
        let changed = false;
        siblingUnitsByParent.forEach((siblingKeys) => {
            if (siblingKeys.size < 2) return;
            const sharedLevel = Math.max(
                ...Array.from(siblingKeys, (key) => units.get(key)!.level),
            );
            siblingKeys.forEach((key) => {
                const unit = units.get(key)!;
                if (unit.level < sharedLevel) {
                    unit.level = sharedLevel;
                    changed = true;
                }
            });
        });
        primaryParentByUnit.forEach((parentKey, childKey) => {
            const child = units.get(childKey)!;
            const minimumLevel = units.get(parentKey)!.level + 1;
            if (child.level < minimumLevel) {
                child.level = minimumLevel;
                changed = true;
            }
        });
        if (!changed) break;
    }

    const rows = new Map<number, Unit[]>();
    for (const unit of units.values()) {
        const row = rows.get(unit.level) ?? [];
        row.push(unit);
        rows.set(unit.level, row);
    }
    const levels = Array.from(rows.keys()).sort((left, right) => left - right);
    const unitOrder = new Map<string, number>();
    const setRowOrder = (row: Unit[]) =>
        row.forEach((unit, index) => unitOrder.set(unit.key, index));
    const normalizedOrder = (key: string) => {
        const parent = units.get(key)!;
        const row = rows.get(parent.level)!;
        const index = unitOrder.get(key) ?? 0;
        return (index + 0.5) / Math.max(1, row.length);
    };
    const barycenter = (keys: Set<string>) => {
        const values = Array.from(keys)
            .filter((key) => units.has(key))
            .map(normalizedOrder);
        return values.length
            ? values.reduce((sum, value) => sum + value, 0) / values.length
            : Number.POSITIVE_INFINITY;
    };
    for (const level of levels) setRowOrder(rows.get(level)!);

    for (let pass = 0; pass < 8; pass += 1) {
        for (const level of levels.slice(1)) {
            const row = rows.get(level)!;
            row.sort(
                (left, right) =>
                    barycenter(left.parentKeys) -
                        barycenter(right.parentKeys) ||
                    (unitOrder.get(left.key) ?? 0) -
                        (unitOrder.get(right.key) ?? 0),
            );
            setRowOrder(row);
        }
        for (const level of [...levels].reverse().slice(1)) {
            const row = rows.get(level)!;
            row.sort(
                (left, right) =>
                    barycenter(
                        new Set(
                            Array.from(left.childIds)
                                .map((id) => unitByMember.get(id))
                                .filter(
                                    (key): key is string =>
                                        Boolean(key && key !== left.key),
                                ),
                        ),
                    ) -
                        barycenter(
                            new Set(
                                Array.from(right.childIds)
                                    .map((id) => unitByMember.get(id))
                                    .filter(
                                        (key): key is string =>
                                            Boolean(key && key !== right.key),
                                    ),
                            ),
                        ) ||
                    (unitOrder.get(left.key) ?? 0) -
                        (unitOrder.get(right.key) ?? 0),
            );
            setRowOrder(row);
        }
    }

    const childrenByUnit = new Map<string, string[]>();
    for (const [childKey, parentKey] of primaryParentByUnit) {
        const children = childrenByUnit.get(parentKey) ?? [];
        children.push(childKey);
        childrenByUnit.set(parentKey, children);
    }
    childrenByUnit.forEach((childKeys) => {
        childKeys.sort(
            (left, right) =>
                (unitOrder.get(left) ?? 0) - (unitOrder.get(right) ?? 0),
        );
    });

    const subtreeWidths = new Map<string, number>();
    const getSubtreeWidth = (key: string): number => {
        const cached = subtreeWidths.get(key);
        if (cached !== undefined) return cached;
        const unit = units.get(key)!;
        const childKeys = childrenByUnit.get(key) ?? [];
        const childrenWidth =
            childKeys.reduce(
                (total, childKey) => total + getSubtreeWidth(childKey),
                0,
            ) + Math.max(0, childKeys.length - 1) * SIBLING_GAP;
        const width = Math.max(unit.width, childrenWidth);
        subtreeWidths.set(key, width);
        return width;
    };

    const rootKeys = (rows.get(0) ?? []).map((unit) => unit.key);
    rootKeys.forEach(getSubtreeWidth);

    const placed = new Map<string, LayoutNode>();
    const ghosts = new Map<string, LayoutNode>();
    const layoutEdges: LayoutResult["edges"] = [];

    const placeSubtree = (key: string, left: number) => {
        const unit = units.get(key)!;
        const childKeys = childrenByUnit.get(key) ?? [];
        const childrenWidth =
            childKeys.reduce(
                (total, childKey) => total + getSubtreeWidth(childKey),
                0,
            ) + Math.max(0, childKeys.length - 1) * SIBLING_GAP;
        const width = getSubtreeWidth(key);
        const unitX = left + (width - unit.width) / 2;
        unit.x = unitX;

        const y = unit.level * LEVEL_HEIGHT;
        const displayMemberIds = getDisplayMemberIds(unit.memberIds);
        displayMemberIds.forEach((memberId, index) => {
            placed.set(memberId, {
                id: memberId,
                x: unitX + NODE_W / 2 + index * (NODE_W + COUPLE_GAP),
                y,
            });
        });
        if (unit.memberIds.length === 2) {
            layoutEdges.push({
                id: `sp-${displayMemberIds[0]}-${displayMemberIds[1]}`,
                source: displayMemberIds[0],
                target: displayMemberIds[1],
                kind: "spouse",
            });
        }

        const childIds = Array.from(unit.childIds).sort(compareIds);
        if (childIds.length > 0) {
            const ghostId = `ghost-${unit.key}`;
            ghosts.set(ghostId, {
                id: ghostId,
                x: unitX + unit.width / 2,
                y: y + LEVEL_HEIGHT / 2,
                isGhost: true,
            });
            for (const childId of childIds) {
                layoutEdges.push({
                    id: `gc-${ghostId}-${childId}`,
                    source: ghostId,
                    target: childId,
                    kind: "parent-child",
                });
            }
        }

        let childLeft = left + (width - childrenWidth) / 2;
        for (const childKey of childKeys) {
            placeSubtree(childKey, childLeft);
            childLeft += getSubtreeWidth(childKey) + SIBLING_GAP;
        }
    };

    let rootLeft = 0;
    rootKeys.forEach((rootKey) => {
        placeSubtree(rootKey, rootLeft);
        rootLeft += getSubtreeWidth(rootKey) + SIBLING_GAP;
    });

    const getPrimarySubtreeKeys = (rootKey: string) => {
        const result = new Set<string>();
        const pending = [rootKey];
        while (pending.length > 0) {
            const key = pending.pop()!;
            if (result.has(key)) continue;
            result.add(key);
            pending.push(...(childrenByUnit.get(key) ?? []));
        }
        return result;
    };
    const alignedUnits = Array.from(units.values()).sort(
        (left, right) => left.level - right.level,
    );
    alignedUnits.forEach((unit) => {
        const candidates = parentCandidates.get(unit.key);
        if (!candidates || candidates.size < 2) return;

        const memberOffsets = new Map(
            getDisplayMemberIds(unit.memberIds).map((memberId, index) => [
                memberId,
                index * (NODE_W + COUPLE_GAP) + NODE_W / 2,
            ]),
        );
        const alignmentTargets: number[] = [];
        candidates.forEach((candidate, parentKey) => {
            if (!unit.parentKeys.has(parentKey)) return;
            const parent = units.get(parentKey);
            if (!parent) return;
            candidate.linkedChildren.forEach((childId) => {
                const offset = memberOffsets.get(childId);
                if (offset !== undefined) {
                    alignmentTargets.push(
                        parent.x + parent.width / 2 - offset,
                    );
                }
            });
        });
        if (alignmentTargets.length < 2) return;

        const targetX =
            alignmentTargets.reduce((sum, x) => sum + x, 0) /
            alignmentTargets.length;
        const subtreeKeys = getPrimarySubtreeKeys(unit.key);
        let minShift = Number.NEGATIVE_INFINITY;
        let maxShift = Number.POSITIVE_INFINITY;
        for (const movingKey of subtreeKeys) {
            const moving = units.get(movingKey)!;
            for (const other of units.values()) {
                if (
                    subtreeKeys.has(other.key) ||
                    other.level !== moving.level
                ) {
                    continue;
                }
                if (other.x >= moving.x + moving.width) {
                    maxShift = Math.min(
                        maxShift,
                        other.x - SIBLING_GAP - moving.x - moving.width,
                    );
                } else if (other.x + other.width <= moving.x) {
                    minShift = Math.max(
                        minShift,
                        other.x + other.width + SIBLING_GAP - moving.x,
                    );
                }
            }
        }
        if (minShift > maxShift) return;
        const shift = Math.max(
            minShift,
            Math.min(maxShift, targetX - unit.x),
        );
        if (Math.abs(shift) < 0.1) return;
        subtreeKeys.forEach((key) => {
            const moving = units.get(key)!;
            moving.x += shift;
            moving.memberIds.forEach((memberId) => {
                const node = placed.get(memberId);
                if (node) node.x += shift;
            });
            const ghost = ghosts.get(`ghost-${key}`);
            if (ghost) ghost.x += shift;
        });
    });

    for (const unit of units.values()) {
        if (unit.memberIds.length !== 2) continue;
        const maleId = unit.memberIds.find(
            (memberId) => genderById.get(memberId) === "male",
        );
        const femaleId = unit.memberIds.find(
            (memberId) => genderById.get(memberId) === "female",
        );
        if (!maleId || !femaleId) continue;

        let maleLeftCost = 0;
        let femaleLeftCost = 0;
        let linkedParentCount = 0;
        parentCandidates.get(unit.key)?.forEach((candidate, parentKey) => {
            if (!unit.parentKeys.has(parentKey)) return;
            const parentCenter = units.get(parentKey)!.x +
                units.get(parentKey)!.width / 2;
            candidate.linkedChildren.forEach((childId) => {
                const malePosition =
                    unit.x +
                    (childId === maleId
                        ? NODE_W / 2
                        : NODE_W + COUPLE_GAP + NODE_W / 2);
                const femalePosition =
                    unit.x +
                    (childId === femaleId
                        ? NODE_W / 2
                        : NODE_W + COUPLE_GAP + NODE_W / 2);
                maleLeftCost += Math.abs(parentCenter - malePosition);
                femaleLeftCost += Math.abs(parentCenter - femalePosition);
                linkedParentCount += 1;
            });
        });
        if (
            linkedParentCount === 0 ||
            maleLeftCost - femaleLeftCost < SPOUSE_ORDER_SWAP_THRESHOLD
        ) {
            continue;
        }
        const maleNode = placed.get(maleId);
        const femaleNode = placed.get(femaleId);
        if (!maleNode || !femaleNode) continue;
        maleNode.x = unit.x + NODE_W + COUPLE_GAP + NODE_W / 2;
        femaleNode.x = unit.x + NODE_W / 2;
    }

    const uniqueEdges = Array.from(
        new Map(
            layoutEdges.map((edge) => {
                const endpoints =
                    edge.kind === "spouse"
                        ? [edge.source, edge.target].sort().join("|")
                        : `${edge.source}|${edge.target}`;
                return [`${edge.kind}|${endpoints}`, edge] as const;
            }),
        ).values(),
    ).map((edge, index) => ({
        ...edge,
        id: `${edge.kind}-${index}-${edge.source}-${edge.target}`,
    }));
    return {
        nodes: [...placed.values(), ...ghosts.values()],
        edges: uniqueEdges,
    };
}

export function computeLayout(
    members: MemberData[],
    edges: RawEdge[],
    couples: Couple[],
    childrenByCouple: Map<string, Set<string>>,
): LayoutResult {
    void childrenByCouple;
    return computeCrossingMinimizedLayout(members, edges, couples);
}
