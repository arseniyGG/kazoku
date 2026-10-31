"use client";

import { ChangeEvent, useEffect, useRef, useState } from "react";
import cytoscape, { Core, ElementDefinition } from "cytoscape";
import { normalizeUrl } from "../../lib/api";
import {
    DEFAULT_AVATAR,
    GHOST_SIZE,
    MemberData,
    NODE_H,
    NODE_W,
    RawEdge,
    computeChildrenByCouple,
    computeLayout,
    findCouples,
} from "../../lib/family-layout";
import {
    formatDaysUntil,
    getUpcomingFamilyEvent,
} from "../../lib/family-events";
import styles from "./FamilyGraph.module.css";

type LineSettings = {
    spouseLineColor: string;
    parentLineColor: string;
    spouseLineStyle: "solid" | "dashed";
    parentLineStyle: "solid" | "dashed";
    spouseLineWidth: number;
    parentLineWidth: number;
};

type GraphPosition = { x: number; y: number };
type SpouseSegment = {
    id: string;
    memberIds: [string, string];
    start: GraphPosition;
    end: GraphPosition;
};

type FamilyGraphProps = LineSettings & {
    members: MemberData[];
    edgesRaw: RawEdge[];
    isDarkTheme: boolean;
    enabled: boolean;
    onPhotoChange: (memberId: string, file: File) => Promise<void>;
    onSelect: (member: MemberData, position: GraphPosition) => void;
    onClose: () => void;
};

export default function FamilyGraph({
    members,
    edgesRaw,
    isDarkTheme,
    enabled,
    spouseLineColor,
    parentLineColor,
    spouseLineStyle,
    parentLineStyle,
    spouseLineWidth,
    parentLineWidth,
    onPhotoChange,
    onSelect,
    onClose,
}: FamilyGraphProps) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const cyRef = useRef<Core | null>(null);
    const membersRef = useRef<MemberData[]>([]);
    const hasGraphViewRef = useRef(false);
    const onSelectRef = useRef(onSelect);
    const onCloseRef = useRef(onClose);
    const isDarkThemeRef = useRef(isDarkTheme);
    const onPhotoChangeRef = useRef(onPhotoChange);
    const photoInputRef = useRef<HTMLInputElement | null>(null);
    const selectedPhotoMemberIdRef = useRef<string | null>(null);
    const [photoUploadError, setPhotoUploadError] = useState("");

    useEffect(() => {
        membersRef.current = members;
        onSelectRef.current = onSelect;
        onCloseRef.current = onClose;
        isDarkThemeRef.current = isDarkTheme;
        onPhotoChangeRef.current = onPhotoChange;
    }, [members, onSelect, onClose, onPhotoChange, isDarkTheme]);

    const handlePhotoInputChange = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        const memberId = selectedPhotoMemberIdRef.current;
        event.target.value = "";
        selectedPhotoMemberIdRef.current = null;
        if (!file || !memberId) return;
        setPhotoUploadError("");
        void onPhotoChangeRef.current(memberId, file).catch((error: unknown) => {
            setPhotoUploadError(
                error instanceof Error
                    ? error.message
                    : "Не удалось изменить фотографию.",
            );
        });
    };
    useEffect(() => {
        if (!enabled) return;
        if (!containerRef.current) return;
        if (cyRef.current) return;

        const cy = cytoscape({
            container: containerRef.current,
            style: [
                {
                    selector: "node.person",
                    style: {
                        "background-color": "#172338",
                        "border-width": 2,
                        "border-color": "#60a5fa",
                        shape: "round-rectangle",
                        width: NODE_W,
                        height: NODE_H,
                        label: "",
                        "underlay-opacity": 0,
                        "text-valign": "center",
                        "text-halign": "center",
                        "font-size": 14,
                        "font-family":
                            "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
                        color: "#1e293b",
                    },
                },
                {
                    selector: "node.person.male",
                    style: { "border-color": "#60a5fa" },
                },
                {
                    selector: "node.person.female",
                    style: { "border-color": "#f472b6" },
                },
                {
                    selector: "node.person.branch-focus",
                    style: {
                        "border-color": "#f59e0b",
                        "border-width": 4,
                    },
                },
                {
                    selector: "node.ghost",
                    style: {
                        width: GHOST_SIZE,
                        height: GHOST_SIZE,
                        "background-color": "rgba(0,0,0,0)",
                        "border-width": 0,
                        label: "",
                        events: "no",
                    },
                },
                {
                    selector: "edge.spouse",
                    style: {
                        "line-color": "#a855f7",
                        "line-style": "dashed",
                        "line-dash-pattern": [6, 4],
                        width: 2,
                        "curve-style": "straight",
                        "target-arrow-shape": "none",
                        "line-opacity": 0,
                    },
                },
                {
                    selector: "edge.parent-child",
                    style: {
                        "line-color": "rgba(0,0,0,0)",
                        width: 0.1,
                        "curve-style": "straight",
                        "target-arrow-shape": "none",
                        "line-opacity": 0,
                    },
                },
                {
                    selector: "edge.sibling",
                    style: {
                        "line-color": "rgba(0,0,0,0)",
                        width: 0.1,
                        "curve-style": "straight",
                        "target-arrow-shape": "none",
                        "line-opacity": 0,
                    },
                },
            ],
            layout: { name: "preset" },
            wheelSensitivity: 0.8,
            minZoom: 0.1,
            maxZoom: 2,
            autoungrabify: true,
        });

        cy.on("tap", "node", (evt) => {
            const id = evt.target.id();
            if (id.startsWith("ghost-")) return;
            const m = membersRef.current.find((x) => x.id === id);
            if (m) {
                const position = evt.target.renderedPosition();
                onSelectRef.current(m, {
                    x: Math.min(position.x + 18, Math.max(12, (containerRef.current?.clientWidth ?? 400) - 290)),
                    y: Math.min(position.y - 20, Math.max(12, (containerRef.current?.clientHeight ?? 300) - 250)),
                });
            }
        });

        cy.on("tap", (evt) => {
            if (evt.target === cy) {
                cy.elements().unselect();
                containerRef.current?.blur();
                onCloseRef.current();
            }
        });

        cy.on("mouseover", "node.person", (evt) => {
            evt.target.addClass("hover");
            const card = Array.from(
                svgRef.current?.querySelectorAll<SVGRectElement>("[data-member-id]") ?? [],
            ).find((element) => element.dataset.memberId === evt.target.id());
            if (card) {
                card.style.filter = isDarkThemeRef.current
                    ? "drop-shadow(0 5px 9px rgba(255, 255, 255, 0.72))"
                    : "drop-shadow(0 5px 9px rgba(15, 23, 42, 0.4))";
            }
        });

        cy.on("mouseout", "node.person", (evt) => {
            evt.target.removeClass("hover");
            const card = Array.from(
                svgRef.current?.querySelectorAll<SVGRectElement>("[data-member-id]") ?? [],
            ).find((element) => element.dataset.memberId === evt.target.id());
            if (card) card.style.filter = "none";
        });

        cyRef.current = cy;

        return () => {
            cy.destroy();
            cyRef.current = null;
        };
    }, [enabled]);

    useEffect(() => {
        const cy = cyRef.current;
        if (!cy) return;
        cy.style()
            .selector("node.person")
            .style("background-color", isDarkTheme ? "#172338" : "#f8fafc")
            .update();
        cy.style()
            .selector("edge.spouse")
            .style({
                "line-color": spouseLineColor,
                "line-style": spouseLineStyle,
                width: spouseLineWidth,
                "line-opacity": 0,
            })
            .update();
    }, [isDarkTheme, spouseLineColor, spouseLineStyle, spouseLineWidth]);

    // ----- Обновление данных -----
    useEffect(() => {
        const cy = cyRef.current;
        if (!cy) return;

        const couples = findCouples(members, edgesRaw);
        const childrenByCouple = computeChildrenByCouple(couples, edgesRaw);
        const layout = computeLayout(members, edgesRaw, couples, childrenByCouple);

        const elements: ElementDefinition[] = [];

        layout.nodes.forEach((n) => {
            if (n.isGhost) {
                elements.push({
                    data: { id: n.id },
                    position: { x: n.x, y: n.y },
                    classes: "ghost",
                    selectable: false,
                    grabbable: false,
                });
            } else {
                const m = members.find((x) => x.id === n.id);
                if (!m) {
                    console.warn("Нет member для узла:", n.id);
                    return;
                }
                elements.push({
                    data: {
                        id: m.id,
                        label: [
                            m.label,
                            m.birth_date?.match(/\d{4}$/)?.[0]
                                ? `род. ${m.birth_date.match(/\d{4}$/)?.[0]}`
                                : "",
                        ].filter(Boolean).join("\n"),
                        photo: normalizeUrl(m.photo_url) ?? DEFAULT_AVATAR,
                    },
                    position: { x: n.x, y: n.y },
                    classes: `person ${m.gender}`,
                    grabbable: false,
                });
            }
        });

        layout.edges.forEach((e) => {
            elements.push({
                data: {
                    id: e.id,
                    source: e.source,
                    target: e.target,
                },
                classes: e.kind,
            });
        });

        const previousPan = cy.pan();
        const previousZoom = cy.zoom();
        cy.elements().remove();
        cy.add(elements);
        if (members.length === 0) {
            hasGraphViewRef.current = false;
        } else if (hasGraphViewRef.current) {
            cy.pan(previousPan);
            cy.zoom(previousZoom);
        } else {
            cy.fit(undefined, 60);
            hasGraphViewRef.current = true;
        }
    }, [members, edgesRaw]);

    // ----- SVG-оверлей -----
    useEffect(() => {
        const svg = svgRef.current;
        const cy = cyRef.current;
        if (!svg || !cy) return;

        const draw = () => {
            const membersLocal = membersRef.current;
            if (membersLocal.length === 0) {
                svg.innerHTML = "";
                return;
            }

            const svgNS = "http://www.w3.org/2000/svg";
            const zoom = cy.zoom();
            const pan = cy.pan();

            const g = document.createElementNS(svgNS, "g");
            g.setAttribute(
                "transform",
                `translate(${pan.x}, ${pan.y}) scale(${zoom})`,
            );

            const defs = document.createElementNS(svgNS, "defs");
            g.appendChild(defs);
            let activeRoute: SVGGElement | null = null;
            let activeRoutePaths: string[] = [];
            const beginConnectionRoute = (highlightOnlyOnHover = false) => {
                activeRoute = document.createElementNS(svgNS, "g");
                activeRoute.classList.add(styles.relationshipRoute);
                if (highlightOnlyOnHover) {
                    activeRoute.classList.add(styles.relationshipRouteHighlight);
                }
                activeRoutePaths = [];
                g.appendChild(activeRoute);
            };
            const finishConnectionRoute = (hitPathData?: string) => {
                if (!activeRoute || activeRoutePaths.length === 0) {
                    activeRoute = null;
                    activeRoutePaths = [];
                    return;
                }
                const routeGroup = activeRoute;
                const hitArea = document.createElementNS(svgNS, "path");
                hitArea.setAttribute("d", hitPathData ?? activeRoutePaths.join(" "));
                hitArea.setAttribute("fill", "none");
                hitArea.setAttribute("stroke", "transparent");
                hitArea.setAttribute(
                    "stroke-width",
                    String(Math.max(parentLineWidth + 12, 16)),
                );
                hitArea.setAttribute("stroke-linecap", "round");
                hitArea.setAttribute("stroke-linejoin", "round");
                hitArea.style.pointerEvents = "stroke";
                hitArea.style.cursor = "pointer";
                hitArea.addEventListener("mouseenter", () => {
                    routeGroup.classList.add(styles.relationshipRouteHovered);
                });
                hitArea.addEventListener("mouseleave", () => {
                    routeGroup.classList.remove(styles.relationshipRouteHovered);
                });
                routeGroup.appendChild(hitArea);
                activeRoute = null;
                activeRoutePaths = [];
            };
            const appendLinePath = (
                pathData: string,
                color: string,
                width: number,
                style: "solid" | "dashed",
            ) => {
                const path = document.createElementNS(svgNS, "path");
                path.setAttribute("d", pathData);
                path.setAttribute("fill", "none");
                path.setAttribute("stroke", color);
                path.setAttribute("stroke-width", String(width));
                if (style === "dashed") {
                    path.setAttribute("stroke-dasharray", "6 4");
                }
                path.setAttribute("stroke-linecap", "round");
                path.setAttribute("stroke-linejoin", "miter");
                path.classList.add(styles.relationshipPath);
                (activeRoute ?? g).appendChild(path);
                if (activeRoute) activeRoutePaths.push(pathData);
            };

            const orthogonalPath = (points: GraphPosition[]) => {
                const distinctPoints = points.filter(
                    (point, index) =>
                        index === 0 ||
                        Math.hypot(
                            point.x - points[index - 1].x,
                            point.y - points[index - 1].y,
                        ) >= 0.1,
                );
                if (distinctPoints.length < 2) return "";
                return distinctPoints
                    .map((point, index) =>
                        `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`,
                    )
                    .join(" ");
            };


            const edgesByGhost = new Map<string, any[]>();
            cy.edges(".parent-child").forEach((edge) => {
                const srcId = edge.source().id();
                if (!edgesByGhost.has(srcId)) edgesByGhost.set(srcId, []);
                const ghostEdges = edgesByGhost.get(srcId)!;
                if (!ghostEdges.some((existing) => existing.target().id() === edge.target().id())) {
                    ghostEdges.push(edge);
                }
            });

            const parentGroups = Array.from(edgesByGhost.entries()).sort(
                ([leftId], [rightId]) =>
                    cy.getElementById(leftId).position().x -
                    cy.getElementById(rightId).position().x,
            );
            const cardsForRouting = cy.nodes(".person").map((node) => {
                const position = node.position();
                return {
                    id: node.id(),
                    left: position.x - NODE_W / 2,
                    right: position.x + NODE_W / 2,
                    top: position.y - NODE_H / 2,
                    bottom: position.y + NODE_H / 2,
                };
            });

            const spouseSegments: SpouseSegment[] = cy
                .edges(".spouse")
                .map((edge) => {
                    const source = edge.source().position();
                    const target = edge.target().position();
                    const left = source.x <= target.x ? source : target;
                    const right = source.x <= target.x ? target : source;
                    const y = (source.y + target.y) / 2;
                    return {
                        id: edge.id(),
                        memberIds: [edge.source().id(), edge.target().id()] as [string, string],
                        start: { x: left.x + NODE_W / 2, y },
                        end: { x: right.x - NODE_W / 2, y },
                    };
                });
            spouseSegments.forEach((segment) => {
                beginConnectionRoute();
                appendLinePath(
                    `M ${segment.start.x} ${segment.start.y} L ${segment.end.x} ${segment.end.y}`,
                    spouseLineColor,
                    spouseLineWidth,
                    spouseLineStyle,
                );
                finishConnectionRoute();
            });
            edgesRaw
                .filter((edge) => edge.type === "sibling")
                .forEach((edge) => {
                    const first = cy.getElementById(edge.source);
                    const second = cy.getElementById(edge.target);
                    if (first.empty() || second.empty()) return;
                    const firstPosition = first.position();
                    const secondPosition = second.position();
                    const siblingY =
                        Math.max(firstPosition.y, secondPosition.y) + NODE_H / 2 + 18;
                    appendLinePath(
                        orthogonalPath([
                            {
                                x: firstPosition.x,
                                y: firstPosition.y + NODE_H / 2,
                            },
                            { x: firstPosition.x, y: siblingY },
                            { x: secondPosition.x, y: siblingY },
                            {
                                x: secondPosition.x,
                                y: secondPosition.y + NODE_H / 2,
                            },
                        ]),
                        parentLineColor,
                        parentLineWidth,
                        parentLineStyle,
                    );
                });

            const familyConnections = parentGroups.flatMap(([ghostId, edges]) => {
                const ghostNode = cy.getElementById(ghostId);
                if (ghostNode.length === 0 || edges.length === 0) return [];

                const familyKey = ghostId.replace("ghost-", "");
                const parentIds = familyKey.startsWith("single__")
                    ? [familyKey.slice("single__".length)]
                    : familyKey.split("__");
                const parents = parentIds
                    .map((id) => cy.getElementById(id))
                    .filter((node) => node.length > 0);
                const children = Array.from(
                    new Set(edges.map((edge) => edge.target().id())),
                )
                    .map((id) => cy.getElementById(id))
                    .filter((node) => node.length > 0)
                    .map((node) => {
                        const position = node.position();
                        return {
                            id: node.id(),
                            x: position.x,
                            top: position.y - NODE_H / 2,
                        };
                    });
                if (parents.length === 0 || children.length === 0) return [];

                const parentPositions = parents.map((node) => node.position());
                const parentX =
                    parentPositions.reduce((sum, position) => sum + position.x, 0) /
                    parentPositions.length;
                const parentBottom = Math.max(
                    ...parentPositions.map((position) => position.y + NODE_H / 2),
                );
                return [{
                    id: ghostId,
                    parentIds,
                    childIds: children.map((child) => child.id),
                    parentX,
                    parentBottom,
                    ghostX: ghostNode.position().x,
                    ghostY: ghostNode.position().y,
                    children,
                    trunkX: ghostNode.position().x,
                    busY: ghostNode.position().y,
                }];
            });
            familyConnections.forEach((family) => {
                if (family.parentIds.length !== 2) return;
                const parentIds = [...family.parentIds].sort();
                const spouseSegment = spouseSegments.find(
                    (segment) =>
                        [...segment.memberIds].sort().every(
                            (memberId, index) => memberId === parentIds[index],
                        ),
                );
                if (!spouseSegment || family.parentBottom <= spouseSegment.start.y) return;
                appendLinePath(
                    `M ${family.parentX} ${spouseSegment.start.y} L ${family.parentX} ${family.parentBottom}`,
                    parentLineColor,
                    parentLineWidth,
                    parentLineStyle,
                );
            });
            const routingLaneXs = Array.from(
                new Set([
                    ...cardsForRouting.flatMap((card) => [
                        card.left - 16,
                        card.right + 16,
                    ]),
                ]),
            );
            const getLaneCandidates = (
                origin: number,
                minX: number,
                maxX: number,
            ) =>
                Array.from(
                    new Set([
                        origin,
                        ...routingLaneXs.filter(
                            (laneX) => laneX >= minX && laneX <= maxX,
                        ),
                    ]),
                ).sort(
                    (left, right) =>
                        Math.abs(left - origin) - Math.abs(right - origin),
                );
            const laneOffsets = [
                0,
                ...Array.from({ length: 24 }, (_, index) =>
                    [-(index + 1) * 8, (index + 1) * 8],
                ).flat(),
            ];
            const routedBranches = new Map<
                string,
                Array<{ childId: string; laneX: number; childX: number; top: number }>
            >();
            const routedFamilyPaths: Array<{
                id: string;
                busY: number;
                left: number;
                right: number;
                parentBottom: number;
                trunkX: number;
                branches: Array<{ laneX: number; childX: number; top: number }>;
            }> = [];
            const intersects = (
                a: GraphPosition,
                b: GraphPosition,
                rect: (typeof cardsForRouting)[number],
                padding = Math.max(8, parentLineWidth / 2 + 3),
            ) => {
                if (Math.abs(a.x - b.x) < 0.1) {
                    return (
                        a.x > rect.left - padding &&
                        a.x < rect.right + padding &&
                        Math.max(Math.min(a.y, b.y), rect.top - padding) <
                        Math.min(Math.max(a.y, b.y), rect.bottom + padding)
                    );
                }
                if (Math.abs(a.y - b.y) < 0.1) {
                    return (
                        a.y > rect.top - padding &&
                        a.y < rect.bottom + padding &&
                        Math.max(Math.min(a.x, b.x), rect.left - padding) <
                        Math.min(Math.max(a.x, b.x), rect.right + padding)
                    );
                }
                return true;
            };
            const crossesCard = (
                a: GraphPosition,
                b: GraphPosition,
                ignoredIds: Set<string>,
            ) =>
                cardsForRouting.some(
                    (card) =>
                        !ignoredIds.has(card.id) && intersects(a, b, card),
                );

            const allocatedTracks: Array<{
                y: number;
                left: number;
                right: number;
            }> = [];
            [...familyConnections]
                .sort((left, right) => left.parentBottom - right.parentBottom || left.ghostX - right.ghostX)
                .forEach((family) => {
                    const left = Math.min(
                        family.ghostX,
                        ...family.children.map((child) => child.x),
                    );
                    const right = Math.max(
                        family.ghostX,
                        ...family.children.map((child) => child.x),
                    );
                    const lowestChildTop = Math.min(
                        ...family.children.map((child) => child.top),
                    );
                    const minBusY = family.parentBottom + 28;
                    const maxBusY = lowestChildTop - 24;
                    const preferredBusY = (minBusY + maxBusY) / 2;
                    const candidates: number[] = [];
                    for (
                        let y = minBusY;
                        y <= maxBusY;
                        y += Math.max(12, parentLineWidth + 6)
                    ) {
                        candidates.push(y);
                    }
                    candidates.sort(
                        (left, right) =>
                            Math.abs(left - preferredBusY) -
                            Math.abs(right - preferredBusY),
                    );
                    const ignoredIds = new Set([
                        ...family.parentIds,
                        ...family.childIds,
                    ]);
                    family.busY =
                        candidates.find(
                            (y) =>
                                cardsForRouting.every(
                                    (card) =>
                                        ignoredIds.has(card.id) ||
                                        y <= card.top - 8 ||
                                        y >= card.bottom + 8 ||
                                        right <= card.left - 8 ||
                                        left >= card.right + 8,
                                ) &&
                                allocatedTracks.every(
                                    (track) =>
                                        Math.min(right, track.right) <=
                                        Math.max(left, track.left) ||
                                        Math.abs(y - track.y) >=
                                        Math.max(
                                            24,
                                            parentLineWidth +
                                            spouseLineWidth +
                                            8,
                                        ),
                                ),
                        ) ?? family.ghostY;
                    allocatedTracks.push({ y: family.busY, left, right });
                });

            [...familyConnections]
                .sort((left, right) => left.busY - right.busY || left.ghostX - right.ghostX)
                .forEach((family) => {
                    const ignoredIds = new Set([
                        ...family.parentIds,
                        ...family.childIds,
                    ]);
                    const laneMin =
                        Math.min(
                            family.parentX,
                            family.ghostX,
                            ...family.children.map((child) => child.x),
                        ) - NODE_W;
                    const laneMax =
                        Math.max(
                            family.parentX,
                            family.ghostX,
                            ...family.children.map((child) => child.x),
                        ) + NODE_W;
                    const trunkCandidates = getLaneCandidates(
                        family.ghostX,
                        laneMin,
                        laneMax,
                    ).sort(
                        (left, right) =>
                            Math.abs(left - family.parentX) -
                            Math.abs(right - family.parentX),
                    );
                    family.trunkX =
                        trunkCandidates.find((x) =>
                            !crossesCard(
                                { x, y: family.parentBottom },
                                { x, y: family.busY },
                                ignoredIds,
                            ) &&
                            familyConnections.every((otherFamily) => {
                                if (otherFamily.id === family.id) return true;
                                const otherBranches =
                                    routedBranches.get(otherFamily.id);
                                const otherXs = otherBranches
                                    ? otherBranches.map((branch) => branch.laneX)
                                    : otherFamily.children.map((child) => child.x);
                                const otherLeft = Math.min(
                                    otherFamily.trunkX,
                                    ...otherXs,
                                );
                                const otherRight = Math.max(
                                    otherFamily.trunkX,
                                    ...otherXs,
                                );
                                const crossesBus =
                                    otherFamily.busY >
                                    Math.min(family.parentBottom, family.busY) &&
                                    otherFamily.busY <
                                    Math.max(family.parentBottom, family.busY) &&
                                    x > otherLeft &&
                                    x < otherRight;
                                const crossesDrop = otherFamily.children.some(
                                    (child) => {
                                        const branch = otherBranches?.find(
                                            (candidate) =>
                                                candidate.childId === child.id,
                                        );
                                        const laneX = branch?.laneX ?? child.x;
                                        const top = branch?.top ?? child.top - 16;
                                        return (
                                            Math.abs(x - laneX) < 0.1 &&
                                            Math.max(
                                                Math.min(
                                                    family.parentBottom,
                                                    family.busY,
                                                ),
                                                Math.min(
                                                    otherFamily.busY,
                                                    top,
                                                ),
                                            ) <
                                            Math.min(
                                                Math.max(
                                                    family.parentBottom,
                                                    family.busY,
                                                ),
                                                Math.max(
                                                    otherFamily.busY,
                                                    top,
                                                ),
                                            )
                                        );
                                    },
                                );
                                return !crossesBus && !crossesDrop;
                            }),
                        ) ?? family.ghostX;

                    const branches = family.children.map((child) => {
                        const top = child.top - 16;
                        const laneCandidates = getLaneCandidates(
                            child.x,
                            laneMin,
                            laneMax,
                        );
                        const laneX =
                            laneCandidates.find((x) => {
                                const branchIgnoredIds = new Set([
                                    ...family.parentIds,
                                    child.id,
                                ]);
                                return (
                                    !crossesCard(
                                        { x, y: family.busY },
                                        { x, y: top },
                                        branchIgnoredIds,
                                    ) &&
                                    !crossesCard(
                                        { x, y: top },
                                        { x: child.x, y: top },
                                        branchIgnoredIds,
                                    ) &&
                                    spouseSegments.every((segment) => {
                                        const y = segment.start.y;
                                        return !(
                                            y > Math.min(family.busY, top) &&
                                            y < Math.max(family.busY, top) &&
                                            x > segment.start.x &&
                                            x < segment.end.x
                                        );
                                    }) &&
                                    familyConnections.every(
                                        (otherFamily) => {
                                            if (otherFamily.id === family.id) {
                                                return true;
                                            }
                                            const otherBranches =
                                                routedBranches.get(
                                                    otherFamily.id,
                                                );
                                            const otherXs = otherBranches
                                                ? otherBranches.map(
                                                    (branch) => branch.laneX,
                                                )
                                                : otherFamily.children.map(
                                                    (otherChild) =>
                                                        otherChild.x,
                                                );
                                            const otherLeft = Math.min(
                                                otherFamily.trunkX,
                                                ...otherXs,
                                            );
                                            const otherRight = Math.max(
                                                otherFamily.trunkX,
                                                ...otherXs,
                                            );
                                            const crossesBus =
                                                otherFamily.busY >
                                                Math.min(
                                                    family.busY,
                                                    top,
                                                ) &&
                                                otherFamily.busY <
                                                Math.max(
                                                    family.busY,
                                                    top,
                                                ) &&
                                                x > otherLeft &&
                                                x < otherRight;
                                            const crossesTrunk =
                                                Math.abs(
                                                    x - otherFamily.trunkX,
                                                ) < 0.1 &&
                                                Math.max(
                                                    Math.min(
                                                        family.busY,
                                                        top,
                                                    ),
                                                    Math.min(
                                                        otherFamily.parentBottom,
                                                        otherFamily.busY,
                                                    ),
                                                ) <
                                                Math.min(
                                                    Math.max(
                                                        family.busY,
                                                        top,
                                                    ),
                                                    Math.max(
                                                        otherFamily.parentBottom,
                                                        otherFamily.busY,
                                                    ),
                                                );
                                            const crossesDrop =
                                                otherFamily.children.some(
                                                    (otherChild) => {
                                                        const branch =
                                                            otherBranches?.find(
                                                                (candidate) =>
                                                                    candidate.childId ===
                                                                    otherChild.id,
                                                            );
                                                        const laneX =
                                                            branch?.laneX ??
                                                            otherChild.x;
                                                        const branchTop =
                                                            branch?.top ??
                                                            otherChild.top - 16;
                                                        return (
                                                            Math.abs(
                                                                x - laneX,
                                                            ) < 0.1 &&
                                                            Math.max(
                                                                Math.min(
                                                                    family.busY,
                                                                    top,
                                                                ),
                                                                Math.min(
                                                                    otherFamily.busY,
                                                                    branchTop,
                                                                ),
                                                            ) <
                                                            Math.min(
                                                                Math.max(
                                                                    family.busY,
                                                                    top,
                                                                ),
                                                                Math.max(
                                                                    otherFamily.busY,
                                                                    branchTop,
                                                                ),
                                                            )
                                                        );
                                                    },
                                                );
                                            return (
                                                !crossesBus &&
                                                !crossesTrunk &&
                                                !crossesDrop
                                            );
                                        },
                                    )
                                );
                            }) ?? child.x;
                        return {
                            childId: child.id,
                            laneX,
                            childX: child.x,
                            top,
                        };
                    });
                    routedBranches.set(family.id, branches);
                    routedFamilyPaths.push({
                        id: family.id,
                        busY: family.busY,
                        left: Math.min(
                            family.trunkX,
                            ...branches.map((branch) => branch.laneX),
                        ),
                        right: Math.max(
                            family.trunkX,
                            ...branches.map((branch) => branch.laneX),
                        ),
                        parentBottom: family.parentBottom,
                        trunkX: family.trunkX,
                        branches: branches.map(({ laneX, childX, top }) => ({
                            laneX,
                            childX,
                            top,
                        })),
                    });
                });

            const segmentsIntersect = (
                start: GraphPosition,
                end: GraphPosition,
                otherStart: GraphPosition,
                otherEnd: GraphPosition,
            ) => {
                const startIsVertical = Math.abs(start.x - end.x) < 0.1;
                const otherIsVertical =
                    Math.abs(otherStart.x - otherEnd.x) < 0.1;
                const overlaps = (
                    firstStart: number,
                    firstEnd: number,
                    secondStart: number,
                    secondEnd: number,
                ) =>
                    Math.max(firstStart, secondStart) <
                    Math.min(firstEnd, secondEnd) - 0.1;
                if (startIsVertical && otherIsVertical) {
                    return (
                        Math.abs(start.x - otherStart.x) < 0.1 &&
                        overlaps(
                            Math.min(start.y, end.y),
                            Math.max(start.y, end.y),
                            Math.min(otherStart.y, otherEnd.y),
                            Math.max(otherStart.y, otherEnd.y),
                        )
                    );
                }
                if (!startIsVertical && !otherIsVertical) {
                    return (
                        Math.abs(start.y - otherStart.y) < 0.1 &&
                        overlaps(
                            Math.min(start.x, end.x),
                            Math.max(start.x, end.x),
                            Math.min(otherStart.x, otherEnd.x),
                            Math.max(otherStart.x, otherEnd.x),
                        )
                    );
                }
                const verticalStart = startIsVertical ? start : otherStart;
                const verticalEnd = startIsVertical ? end : otherEnd;
                const horizontalStart = startIsVertical ? otherStart : start;
                const horizontalEnd = startIsVertical ? otherEnd : end;
                return (
                    verticalStart.x >
                    Math.min(horizontalStart.x, horizontalEnd.x) + 0.1 &&
                    verticalStart.x <
                    Math.max(horizontalStart.x, horizontalEnd.x) - 0.1 &&
                    horizontalStart.y >
                    Math.min(verticalStart.y, verticalEnd.y) + 0.1 &&
                    horizontalStart.y <
                    Math.max(verticalStart.y, verticalEnd.y) - 0.1
                );
            };

            familyConnections.forEach((family) => {
                const branches = routedBranches.get(family.id) ?? [];
                const detouredBranch =
                    family.children.length > 1
                        ? branches
                            .filter(
                                (branch) =>
                                    Math.abs(branch.laneX - branch.childX) >
                                    NODE_W / 2,
                            )
                            .sort(
                                (left, right) =>
                                    Math.abs(right.laneX - right.childX) -
                                    Math.abs(left.laneX - left.childX),
                            )[0]
                        : undefined;
                const remainingBranches = detouredBranch
                    ? branches.filter(
                        (branch) => branch.childId !== detouredBranch.childId,
                    )
                    : branches;
                const busLeft = Math.min(
                    family.trunkX,
                    ...remainingBranches.map((branch) => Math.min(branch.laneX, branch.childX)),
                );
                const busRight = Math.max(
                    family.trunkX,
                    ...remainingBranches.map((branch) => Math.max(branch.laneX, branch.childX)),
                );
                const oldBusLeft = Math.min(
                    family.trunkX,
                    ...branches.map((branch) => Math.min(branch.laneX, branch.childX)),
                );
                const oldBusRight = Math.max(
                    family.trunkX,
                    ...branches.map((branch) => Math.max(branch.laneX, branch.childX)),
                );
                const directBusY = detouredBranch
                    ? detouredBranch.top - 40
                    : Number.NaN;
                const directSegments: GraphPosition[][] = detouredBranch
                    ? [
                        [
                            { x: family.trunkX, y: family.busY },
                            { x: family.trunkX, y: directBusY },
                        ],
                        [
                            { x: family.trunkX, y: directBusY },
                            { x: detouredBranch.childX, y: directBusY },
                        ],
                        [
                            { x: detouredBranch.childX, y: directBusY },
                            { x: detouredBranch.childX, y: detouredBranch.top },
                        ],
                    ]
                    : [];
                const directRouteIsClear =
                    detouredBranch !== undefined &&
                    directBusY > family.busY + 20 &&
                    oldBusRight -
                    oldBusLeft -
                    (busRight - busLeft) +
                    Math.abs(detouredBranch.laneX - detouredBranch.childX) -
                    Math.abs(family.trunkX - detouredBranch.childX) >
                    0 &&
                    directSegments.every(([start, end]) => {
                        const ignoredIds = new Set([
                            ...family.parentIds,
                            detouredBranch.childId,
                        ]);
                        const crossesOtherFamily = routedFamilyPaths
                            .filter((path) => path.id !== family.id)
                            .some((path) => {
                                const otherSegments: GraphPosition[][] = [
                                    [
                                        { x: path.trunkX, y: path.parentBottom },
                                        { x: path.trunkX, y: path.busY },
                                    ],
                                    [
                                        { x: path.left, y: path.busY },
                                        { x: path.right, y: path.busY },
                                    ],
                                    ...path.branches.flatMap((branch) => [
                                        [
                                            { x: branch.laneX, y: path.busY },
                                            { x: branch.laneX, y: branch.top },
                                        ],
                                        [
                                            { x: branch.laneX, y: branch.top },
                                            { x: branch.childX, y: branch.top },
                                        ],
                                    ]),
                                ];
                                return otherSegments.some(([otherStart, otherEnd]) =>
                                    segmentsIntersect(
                                        start,
                                        end,
                                        otherStart,
                                        otherEnd,
                                    ),
                                );
                            });
                        const crossesSpouse = spouseSegments.some((segment) =>
                            segmentsIntersect(
                                start,
                                end,
                                segment.start,
                                segment.end,
                            ),
                        );
                        return (
                            !crossesCard(start, end, ignoredIds) &&
                            !crossesOtherFamily &&
                            !crossesSpouse
                        );
                    });
                const directBranch = directRouteIsClear
                    ? detouredBranch
                    : undefined;
                const parentPoints =
                    Math.abs(family.parentX - family.trunkX) > 0.1
                        ? [
                            { x: family.parentX, y: family.parentBottom },
                            { x: family.trunkX, y: family.parentBottom },
                            { x: family.trunkX, y: family.busY },
                        ]
                        : [
                            { x: family.parentX, y: family.parentBottom },
                            { x: family.trunkX, y: family.busY },
                        ];
                appendLinePath(
                    orthogonalPath(parentPoints),
                    parentLineColor,
                    parentLineWidth,
                    parentLineStyle,
                );
                const parentSpouseSegment =
                    family.parentIds.length === 2
                        ? spouseSegments.find((segment) =>
                            [...segment.memberIds].sort().every(
                                (memberId, index) =>
                                    memberId === [...family.parentIds].sort()[index],
                            ),
                        )
                        : undefined;
                const parentConnectorPoints =
                    parentSpouseSegment &&
                    family.parentBottom > parentSpouseSegment.start.y
                        ? `M ${family.parentX} ${parentSpouseSegment.start.y} L ${family.parentX} ${family.parentBottom}`
                        : "";

                appendLinePath(
                    `M ${busLeft} ${family.busY} L ${busRight} ${family.busY}`,
                    parentLineColor,
                    parentLineWidth,
                    parentLineStyle,
                );

                const renderedBranches = directBranch ? remainingBranches : branches;
                renderedBranches.forEach((branch) => {
                    // Дотягиваем линию до самой карточки (branch.childX, child.top)
                    const targetY = branch.top + 16; // 16px — это высота стрелки
                    const branchPoints: GraphPosition[] = [
                        { x: branch.laneX, y: family.busY },
                        { x: branch.laneX, y: branch.top },
                        ...(Math.abs(branch.laneX - branch.childX) > 0.1
                            ? [
                                { x: branch.childX, y: branch.top },
                                { x: branch.childX, y: targetY },
                            ]
                            : [{ x: branch.childX, y: targetY }]),
                    ];
                    appendLinePath(
                        orthogonalPath(branchPoints),
                        parentLineColor,
                        parentLineWidth,
                        parentLineStyle,
                    );

                    const arrowHeight = 16;
                    const arrowHalfWidth = 6;
                    const polygon = document.createElementNS(svgNS, "polygon");
                    polygon.setAttribute(
                        "points",
                        `${branch.childX},${branch.top + arrowHeight} ` +
                        `${branch.childX + arrowHalfWidth},${branch.top} ` +
                        `${branch.childX - arrowHalfWidth},${branch.top}`,
                    );
                    polygon.setAttribute("fill", parentLineColor);
                    g.appendChild(polygon);
                });
                if (directBranch) {
                    const directPoints = directSegments.flatMap((points, index) =>
                        index === 0 ? points : points.slice(1),
                    );
                    // Добавляем продление до карточки
                    directPoints.push({
                        x: directBranch.childX,
                        y: directBranch.top + 16,
                    });
                    appendLinePath(
                        orthogonalPath(directPoints),
                        parentLineColor,
                        parentLineWidth,
                        parentLineStyle,
                    );

                    const arrowHeight = 16;
                    const arrowHalfWidth = 6;
                    const polygon = document.createElementNS(svgNS, "polygon");
                    polygon.setAttribute(
                        "points",
                        `${directBranch.childX},${directBranch.top + arrowHeight} ` +
                        `${directBranch.childX + arrowHalfWidth},${directBranch.top} ` +
                        `${directBranch.childX - arrowHalfWidth},${directBranch.top}`,
                    );
                    polygon.setAttribute("fill", parentLineColor);
                    g.appendChild(polygon);
                }

                branches.forEach((branch) => {
                    beginConnectionRoute(true);
                    if (parentConnectorPoints) {
                        appendLinePath(
                            parentConnectorPoints,
                            parentLineColor,
                            parentLineWidth,
                            parentLineStyle,
                        );
                    }
                    appendLinePath(
                        orthogonalPath(parentPoints),
                        parentLineColor,
                        parentLineWidth,
                        parentLineStyle,
                    );

                    if (directBranch?.childId === branch.childId) {
                        const directPoints = directSegments.flatMap((points, index) =>
                            index === 0 ? points : points.slice(1),
                        );
                        directPoints.push({
                            x: branch.childX,
                            y: branch.top + 16,
                        });
                        appendLinePath(
                            orthogonalPath(directPoints),
                            parentLineColor,
                            parentLineWidth,
                            parentLineStyle,
                        );
                    } else {
                        if (Math.abs(family.trunkX - branch.laneX) > 0.1) {
                            appendLinePath(
                                `M ${family.trunkX} ${family.busY} L ${branch.laneX} ${family.busY}`,
                                parentLineColor,
                                parentLineWidth,
                                parentLineStyle,
                            );
                        }
                        if (Math.abs(family.trunkX - branch.laneX) > 0.1) {
                            appendLinePath(
                                `M ${family.trunkX} ${family.busY} L ${branch.laneX} ${family.busY}`,
                                parentLineColor,
                                parentLineWidth,
                                parentLineStyle,
                            );
                        }
                        const targetY = branch.top + 16;
                        const branchPoints: GraphPosition[] = [
                            { x: branch.laneX, y: family.busY },
                            { x: branch.laneX, y: branch.top },
                            ...(Math.abs(branch.laneX - branch.childX) > 0.1
                                ? [
                                    { x: branch.childX, y: branch.top },
                                    { x: branch.childX, y: targetY },
                                ]
                                : [{ x: branch.childX, y: targetY }]),
                        ];
                        appendLinePath(
                            orthogonalPath(branchPoints),
                            parentLineColor,
                            parentLineWidth,
                            parentLineStyle,
                        );
                    }

                    const arrow = document.createElementNS(svgNS, "polygon");
                    arrow.setAttribute(
                        "points",
                        `${branch.childX},${branch.top + 16} ` +
                        `${branch.childX + 6},${branch.top} ` +
                        `${branch.childX - 6},${branch.top}`,
                    );
                    arrow.setAttribute("fill", parentLineColor);
                    activeRoute?.appendChild(arrow);
                    const branchHitPoints: GraphPosition[] =
                        directBranch?.childId === branch.childId
                            ? [
                                { x: branch.childX, y: directBusY },
                                { x: branch.childX, y: branch.top + 16 },
                            ]
                            : [
                                { x: branch.laneX, y: family.busY },
                                { x: branch.laneX, y: branch.top },
                                ...(Math.abs(branch.laneX - branch.childX) > 0.1
                                    ? [
                                        { x: branch.childX, y: branch.top },
                                        { x: branch.childX, y: branch.top + 16 },
                                    ]
                                    : [{ x: branch.childX, y: branch.top + 16 }]),
                            ];
                    finishConnectionRoute(orthogonalPath(branchHitPoints));
                });
            });
            membersLocal.forEach((member) => {
                const node = cy.getElementById(member.id);
                if (node.length === 0) return;

                const position = node.position();
                const left = position.x - NODE_W / 2;
                const top = position.y - NODE_H / 2;
                const cardBackground = document.createElementNS(svgNS, "rect");
                cardBackground.setAttribute("x", String(left + 2));
                cardBackground.setAttribute("y", String(top + 2));
                cardBackground.setAttribute("width", String(NODE_W - 4));
                cardBackground.setAttribute("height", String(NODE_H - 4));
                cardBackground.setAttribute("rx", "10");
                cardBackground.setAttribute("fill", isDarkTheme ? "#172338" : "#f8fafc");
                cardBackground.dataset.memberId = member.id;
                cardBackground.style.transition = "filter 180ms ease";
                if (node.hasClass("hover")) {
                    cardBackground.style.filter =
                        isDarkTheme
                            ? "drop-shadow(0 5px 9px rgba(255, 255, 255, 0.72))"
                            : "drop-shadow(0 5px 9px rgba(15, 23, 42, 0.4))";
                }
                g.appendChild(cardBackground);

                const image = document.createElementNS(svgNS, "image");
                const clipId = `person-photo-${member.id}`;
                const clipPath = document.createElementNS(svgNS, "clipPath");
                clipPath.setAttribute("id", clipId);
                const clipRect = document.createElementNS(svgNS, "rect");
                clipRect.setAttribute("x", String(left + 10));
                clipRect.setAttribute("y", String(top + 20));
                clipRect.setAttribute("width", "52");
                clipRect.setAttribute("height", "52");
                clipRect.setAttribute("rx", "8");
                clipRect.setAttribute("ry", "8");
                clipPath.appendChild(clipRect);
                defs.appendChild(clipPath);
                image.setAttribute("x", String(left + 10));
                image.setAttribute("y", String(top + 20));
                image.setAttribute("width", "52");
                image.setAttribute("height", "52");
                image.setAttribute("preserveAspectRatio", "xMidYMid slice");
                image.setAttribute("clip-path", `url(#${clipId})`);
                image.setAttribute("href", normalizeUrl(member.photo_url) ?? DEFAULT_AVATAR);
                g.appendChild(image);

                const photoPicker = document.createElementNS(svgNS, "rect");
                photoPicker.setAttribute("x", String(left + 10));
                photoPicker.setAttribute("y", String(top + 20));
                photoPicker.setAttribute("width", "52");
                photoPicker.setAttribute("height", "52");
                photoPicker.setAttribute("rx", "8");
                photoPicker.setAttribute("fill", "transparent");
                photoPicker.style.pointerEvents = "all";
                photoPicker.style.cursor = "pointer";
                photoPicker.addEventListener("click", (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    selectedPhotoMemberIdRef.current = member.id;
                    photoInputRef.current?.click();
                });
                const photoPickerTitle = document.createElementNS(svgNS, "title");
                photoPickerTitle.textContent = "Нажмите, чтобы изменить фотографию";
                photoPicker.appendChild(photoPickerTitle);
                g.appendChild(photoPicker);

                const name = document.createElementNS(svgNS, "text");
                name.setAttribute("x", String(left + 72));
                name.setAttribute("y", String(top + 40));
                name.setAttribute("fill", isDarkTheme ? "#e2e8f0" : "#1e293b");
                name.setAttribute("font-size", "12");
                name.setAttribute("font-weight", "600");
                name.setAttribute("font-family", "Segoe UI, sans-serif");
                const nameParts = member.label.trim().split(/\s+/).slice(0, 3);
                nameParts.forEach((part, index) => {
                    const nameLine = document.createElementNS(svgNS, "text");
                    nameLine.setAttribute("x", String(left + 72));
                    nameLine.setAttribute("y", String(top + 34 + index * 14));
                    nameLine.setAttribute("fill", isDarkTheme ? "#e2e8f0" : "#1e293b");
                    nameLine.setAttribute("font-size", "11");
                    nameLine.setAttribute("font-weight", "600");
                    nameLine.setAttribute("font-family", "Segoe UI, sans-serif");
                    nameLine.textContent = part;
                    g.appendChild(nameLine);
                });

                if (member.birth_date) {
                    const birth = document.createElementNS(svgNS, "text");
                    birth.setAttribute("x", String(left + 72));
                    birth.setAttribute("y", String(top + 78));
                    birth.setAttribute("fill", isDarkTheme ? "#94a3b8" : "#64748b");
                    birth.setAttribute("font-size", "10");
                    birth.setAttribute("font-family", "Segoe UI, sans-serif");
                    birth.textContent = member.birth_date;
                    g.appendChild(birth);
                }

                const upcomingEvent = getUpcomingFamilyEvent(
                    member.id,
                    member.birth_date,
                    edgesRaw,
                );
                if (upcomingEvent) {
                    const eventBadge = document.createElementNS(svgNS, "g");
                    eventBadge.setAttribute(
                        "transform",
                        `translate(${left + NODE_W - 19}, ${top + 19})`,
                    );
                    eventBadge.style.pointerEvents = "none";

                    const title = document.createElementNS(svgNS, "title");
                    const eventName =
                        upcomingEvent.kind === "birthday"
                            ? "День рождения"
                            : "Годовщина свадьбы";
                    title.textContent = `${eventName}: ${formatDaysUntil(upcomingEvent.daysUntil)}`;
                    eventBadge.appendChild(title);

                    const badgeBackground = document.createElementNS(svgNS, "circle");
                    badgeBackground.setAttribute("r", "11");
                    badgeBackground.setAttribute(
                        "fill",
                        upcomingEvent.kind === "birthday" ? "#be185d" : "#7c3aed",
                    );
                    badgeBackground.setAttribute("stroke", isDarkTheme ? "#172338" : "#f8fafc");
                    badgeBackground.setAttribute("stroke-width", "2");
                    eventBadge.appendChild(badgeBackground);

                    const icon = document.createElementNS(svgNS, "text");
                    icon.setAttribute("text-anchor", "middle");
                    icon.setAttribute("dominant-baseline", "central");
                    icon.setAttribute("font-size", "12");
                    icon.setAttribute("font-family", "Segoe UI Emoji, sans-serif");
                    icon.textContent =
                        upcomingEvent.kind === "birthday" ? "🎂" : "💍";
                    eventBadge.appendChild(icon);
                    g.appendChild(eventBadge);
                }
            });

            svg.innerHTML = "";
            svg.appendChild(g);

        };

        draw();

        let rafId: number | null = null;
        const scheduleDraw = () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(() => {
                rafId = null;
                draw();
            });
        };

        cy.on("viewport", scheduleDraw);
        cy.on("position", "node", scheduleDraw);
        cy.on("add remove", scheduleDraw);
        cy.on("resize", scheduleDraw);
        return () => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            cy.off("viewport", scheduleDraw);
            cy.off("position", "node", scheduleDraw);
            cy.off("add remove", scheduleDraw);
            cy.off("resize", scheduleDraw);
        };
    }, [
        members,
        edgesRaw,
        isDarkTheme,
        spouseLineColor,
        spouseLineStyle,
        spouseLineWidth,
        parentLineColor,
        parentLineStyle,
        parentLineWidth,
    ]);

    return (
        <>
            <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                aria-label="Выбрать новое фото родственника"
                className={styles.photoInput}
                onChange={handlePhotoInputChange}
            />
            {photoUploadError && (
                <div className={styles.photoUploadError} role="alert">
                    {photoUploadError}
                    <button
                        type="button"
                        aria-label="Закрыть сообщение"
                        onClick={() => setPhotoUploadError("")}
                    >
                        ×
                    </button>
                </div>
            )}
            <div
                ref={containerRef}
                className={styles.graph}
                style={{ width: "100%", height: "100%", position: "relative", zIndex: 2 }}
            />
            <svg
                ref={svgRef}
                style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: "100%",
                    pointerEvents: "none",
                    zIndex: 3,
                }}
            />
        </>
    );
}