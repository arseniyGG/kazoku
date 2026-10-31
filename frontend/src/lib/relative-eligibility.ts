import { MemberData, RawEdge } from "./family-layout";

export type RelativeRole =
    | "отец"
    | "мать"
    | "брат"
    | "сестра"
    | "сын"
    | "дочь"
    | "жена"
    | "муж";

const parentChildEdges = (edges: RawEdge[]) =>
    edges.filter(
        (edge) => edge.type === "parent-child" && edge.source !== edge.target,
    );

function getAncestors(memberId: string, edges: RawEdge[]) {
    const parentsByChild = new Map<string, string[]>();
    parentChildEdges(edges).forEach(({ source, target }) => {
        const parents = parentsByChild.get(target) ?? [];
        parents.push(source);
        parentsByChild.set(target, parents);
    });

    const ancestors = new Set<string>();
    const pending = [...(parentsByChild.get(memberId) ?? [])];
    while (pending.length > 0) {
        const current = pending.pop()!;
        if (ancestors.has(current)) continue;
        ancestors.add(current);
        pending.push(...(parentsByChild.get(current) ?? []));
    }
    return ancestors;
}

function getGenerationLevel(
    memberId: string,
    edges: RawEdge[],
    path = new Set<string>(),
): number | null {
    if (path.has(memberId)) return null;
    const parents = getParents(memberId, edges);
    if (parents.size === 0) return 0;
    const nextPath = new Set(path).add(memberId);
    const parentLevels = Array.from(parents, (parentId) =>
        getGenerationLevel(parentId, edges, nextPath),
    );
    if (parentLevels.some((level) => level === null)) return null;
    const knownParentLevels = parentLevels.filter(
        (level): level is number => level !== null,
    );
    return Math.max(...knownParentLevels) + 1;
}

function getDescendants(memberId: string, edges: RawEdge[]) {
    const childrenByParent = new Map<string, string[]>();
    parentChildEdges(edges).forEach(({ source, target }) => {
        const children = childrenByParent.get(source) ?? [];
        children.push(target);
        childrenByParent.set(source, children);
    });

    const descendants = new Set<string>();
    const pending = [...(childrenByParent.get(memberId) ?? [])];
    while (pending.length > 0) {
        const current = pending.pop()!;
        if (descendants.has(current)) continue;
        descendants.add(current);
        pending.push(...(childrenByParent.get(current) ?? []));
    }
    return descendants;
}

function getParents(memberId: string, edges: RawEdge[]) {
    return new Set(
        parentChildEdges(edges)
            .filter((edge) => edge.target === memberId)
            .map((edge) => edge.source),
    );
}

function hasSpouse(memberId: string, edges: RawEdge[]) {
    return edges.some(
        (edge) =>
            edge.type === "spouse" &&
            (edge.source === memberId || edge.target === memberId),
    );
}

function getBirthDate(value?: string | null) {
    if (!value) return null;
    const exact = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (exact) {
        return {
            year: Number(exact[3]),
            month: Number(exact[2]),
            day: Number(exact[1]),
        };
    }
    const year = value.match(/^(\d{4})$/)?.[1];
    return year ? { year: Number(year), month: 1, day: 1 } : null;
}

function ageAt(olderBirthDate: string, laterBirthDate: string) {
    const older = getBirthDate(olderBirthDate);
    const later = getBirthDate(laterBirthDate);
    if (!older || !later) return null;
    let age = later.year - older.year;
    if (
        later.month < older.month ||
        (later.month === older.month && later.day < older.day)
    ) {
        age -= 1;
    }
    return age;
}

function isAgeCompatible(
    role: RelativeRole,
    target: MemberData,
    candidateBirthDate?: string | null,
) {
    if (role === "отец" || role === "мать") {
        if (!target.birth_date || !candidateBirthDate) return true;
        const age = ageAt(candidateBirthDate, target.birth_date);
        return age === null || (age >= 16 && age <= 50);
    }
    if (role === "сын" || role === "дочь") {
        if (!target.birth_date || !candidateBirthDate) return true;
        const age = ageAt(target.birth_date, candidateBirthDate);
        return age === null || (age >= 16 && age <= 50);
    }
    if (role === "брат" || role === "сестра") {
        if (target.birth_date && candidateBirthDate) {
            const age = ageAt(target.birth_date, candidateBirthDate);
            const reverseAge = ageAt(candidateBirthDate, target.birth_date);
            if (Math.max(age ?? 0, reverseAge ?? 0) > 30) return false;
        }
        return true;
    }
    return true;
}

export function getAvailableRelativeRoles(
    target: MemberData,
    members: MemberData[],
    edges: RawEdge[],
): RelativeRole[] {
    const parents = getParents(target.id, edges);
    const parentIds = Array.from(parents);
    const parentGenderSet = new Set(
        members
            .filter((member) => parentIds.includes(member.id))
            .map((member) => member.gender),
    );
    const roleList: RelativeRole[] = [];
    if (!parentGenderSet.has("male")) roleList.push("отец");
    if (!parentGenderSet.has("female")) roleList.push("мать");
    roleList.push("брат", "сестра");
    roleList.push("сын", "дочь");
    if (!hasSpouse(target.id, edges)) {
        roleList.push(target.gender === "male" ? "жена" : "муж");
    }
    return roleList;
}

export function isEligibleRelativeCandidate(
    members: MemberData[],
    edges: RawEdge[],
    targetId: string,
    role: RelativeRole,
    candidateId: string,
    candidateGender?: MemberData["gender"],
    candidateBirthDate?: string | null,
): boolean {
    if (candidateId === targetId) return false;
    const target = members.find((member) => member.id === targetId);
    if (!target) return false;

    const candidate = members.find((member) => member.id === candidateId);
    const gender = candidate?.gender ?? candidateGender;
    const birthDate = candidate?.birth_date ?? candidateBirthDate;
    if (!gender) return false;

    const parents = getParents(targetId, edges);
    const ancestors = getAncestors(targetId, edges);
    const descendants = getDescendants(targetId, edges);
    const targetMember = members.find((member) => member.id === targetId)!;
    if (!getAvailableRelativeRoles(targetMember, members, edges).includes(role)) {
        return false;
    }
    const targetSpouses = new Set(
        edges
            .filter(
                (edge) =>
                    edge.type === "spouse" &&
                    (edge.source === targetId || edge.target === targetId),
            )
            .map((edge) => (edge.source === targetId ? edge.target : edge.source)),
    );
    const directSibling =
        edges.some(
            (edge) =>
                edge.type === "sibling" &&
                ((edge.source === targetId && edge.target === candidateId) ||
                    (edge.target === targetId && edge.source === candidateId)),
        ) ||
        (parents.size > 0 &&
            Array.from(parents).some((parentId) =>
                getDescendants(parentId, edges).has(candidateId),
            ));
    const expectedGender: MemberData["gender"] =
        role === "отец" || role === "брат" || role === "сын" || role === "муж"
            ? "male"
            : "female";
    if (gender !== expectedGender) return false;
    if (!isAgeCompatible(role, target, birthDate)) return false;
    if (role === "брат" || role === "сестра") {
        const targetLevel = getGenerationLevel(targetId, edges);
        const candidateLevel = candidate
            ? getGenerationLevel(candidateId, edges)
            : targetLevel;
        if (
            targetLevel === null ||
            candidateLevel === null ||
            targetLevel !== candidateLevel
        ) {
            return false;
        }
        if (!candidate && birthDate) {
            for (const parentId of parents) {
                const parentBirthDate = members.find(
                    (member) => member.id === parentId,
                )?.birth_date;
                if (!parentBirthDate) continue;
                const parentAge = ageAt(parentBirthDate, birthDate);
                if (parentAge !== null && (parentAge < 16 || parentAge > 50)) {
                    return false;
                }
            }
        }
    }
    if (
        directSibling &&
        role !== "брат" &&
        role !== "сестра"
    ) {
        return false;
    }

    if (role === "отец" || role === "мать") {
        const candidateParents = getParents(candidateId, edges);
        return (
            !ancestors.has(candidateId) &&
            !descendants.has(candidateId) &&
            !Array.from(candidateParents).some((parentId) =>
                getDescendants(parentId, edges).has(target.id),
            ) &&
            !targetSpouses.has(candidateId) &&
            !Array.from(candidateParents).some((parentId) => parents.has(parentId))
        );
    }
    if (role === "сын" || role === "дочь") {
        const targetPartner = edges.find(
            (edge) =>
                edge.type === "spouse" &&
                (edge.source === targetId || edge.target === targetId),
        );
        const partnerId = targetPartner
            ? targetPartner.source === targetId
                ? targetPartner.target
                : targetPartner.source
            : null;
        return (
            !ancestors.has(candidateId) &&
            !descendants.has(candidateId) &&
            !Array.from(parents).some((parentId) =>
                getDescendants(parentId, edges).has(candidateId),
            ) &&
            !targetSpouses.has(candidateId) &&
            !Array.from(getParents(candidateId, edges)).some((parentId) =>
                getDescendants(parentId, edges).has(target.id),
            ) &&
            (!partnerId ||
                (!getDescendants(partnerId, edges).has(candidateId) &&
                    !getDescendants(candidateId, edges).has(partnerId)))
        );
    }
    if (role === "брат" || role === "сестра") {
        if (
            ancestors.has(candidateId) ||
            descendants.has(candidateId) ||
            targetSpouses.has(candidateId)
        ) {
            return false;
        }
        if (
            edges.some(
                (edge) =>
                    edge.type === "sibling" &&
                    ((edge.source === targetId && edge.target === candidateId) ||
                        (edge.target === targetId && edge.source === candidateId)),
            )
        ) {
            return false;
        }
        if (
            Array.from(parents).some((parentId) =>
                getDescendants(parentId, edges).has(candidateId),
            )
        ) {
            return false;
        }
        return true;
    }

    if (hasSpouse(targetId, edges) || hasSpouse(candidateId, edges)) return false;
    if (
        ancestors.has(candidateId) ||
        descendants.has(candidateId) ||
        targetSpouses.has(candidateId)
    ) {
        return false;
    }
    const candidateParents = getParents(candidateId, edges);
    return (
        !Array.from(candidateParents).some((parentId) => parents.has(parentId)) &&
        !Array.from(candidateParents).some((parentId) =>
            getDescendants(parentId, edges).has(target.id),
        )
    );
}
