export type RoutePoint = { x: number; y: number };

export type RouteCard = {
    id: string;
    left: number;
    right: number;
    top: number;
    bottom: number;
};

export type FamilyConnection = {
    id: string;
    sourceId: string;
    targetId: string;
    start: RoutePoint;
    end: RoutePoint;
    ignoreCardIds: string[];
};

export type FixedRouteSegment = {
    id: string;
    start: RoutePoint;
    end: RoutePoint;
};

type HeapEntry = {
    x: number;
    y: number;
    direction: number;
    cost: number;
    estimate: number;
};

const ROUTING_GRIDS = [
    { size: 16, clearance: 8 },
    { size: 8, clearance: 4 },
    { size: 4, clearance: 0 },
] as const;
const MAX_EXPLORED_STATES = 40_000;
const DIRECTIONS = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
] as const;

function cellKey(x: number, y: number) {
    return `${x},${y}`;
}

function stateKey(x: number, y: number, direction: number) {
    return `${x},${y},${direction}`;
}

function pushHeap(heap: HeapEntry[], entry: HeapEntry) {
    heap.push(entry);
    let index = heap.length - 1;
    while (index > 0) {
        const parent = Math.floor((index - 1) / 2);
        if (heap[parent].estimate <= entry.estimate) break;
        heap[index] = heap[parent];
        index = parent;
    }
    heap[index] = entry;
}

function popHeap(heap: HeapEntry[]): HeapEntry | undefined {
    const first = heap[0];
    const last = heap.pop();
    if (!first || !last || heap.length === 0) return first;
    let index = 0;
    while (true) {
        const left = index * 2 + 1;
        const right = left + 1;
        if (left >= heap.length) break;
        const child =
            right < heap.length && heap[right].estimate < heap[left].estimate
                ? right
                : left;
        if (heap[child].estimate >= last.estimate) break;
        heap[index] = heap[child];
        index = child;
    }
    heap[index] = last;
    return first;
}

function findGridRoute(
    connection: FamilyConnection,
    cards: RouteCard[],
    blocked: Map<string, FamilyConnection[]>,
    bounds: { minX: number; maxX: number; minY: number; maxY: number },
    gridSize: number,
    cardClearance: number,
): RoutePoint[] | null {
    const startX = Math.round(connection.start.x / gridSize);
    const startY = Math.round(connection.start.y / gridSize);
    const endX = Math.round(connection.end.x / gridSize);
    const endY = Math.round(connection.end.y / gridSize);
    const startKey = stateKey(startX, startY, 4);
    const open: HeapEntry[] = [];
    const costs = new Map<string, number>([[startKey, 0]]);
    const previous = new Map<string, string>();
    const heuristic = (x: number, y: number) =>
        Math.abs(x - endX) + Math.abs(y - endY);
    pushHeap(open, {
        x: startX,
        y: startY,
        direction: 4,
        cost: 0,
        estimate: heuristic(startX, startY),
    });
    let finalKey: string | undefined;
    let exploredStates = 0;

    while (open.length > 0 && exploredStates < MAX_EXPLORED_STATES) {
        const current = popHeap(open);
        if (!current) break;
        const currentKey = stateKey(current.x, current.y, current.direction);
        if (current.cost !== costs.get(currentKey)) continue;
        exploredStates += 1;
        if (current.x === endX && current.y === endY) {
            finalKey = currentKey;
            break;
        }

        for (let direction = 0; direction < DIRECTIONS.length; direction += 1) {
            const [dx, dy] = DIRECTIONS[direction];
            const x = current.x + dx;
            const y = current.y + dy;
            if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) {
                continue;
            }

            const worldX = x * gridSize;
            const worldY = y * gridSize;
            const insideCard = cards.some(
                (card) =>
                    !connection.ignoreCardIds.includes(card.id) &&
                    worldX >= card.left - cardClearance &&
                    worldX <= card.right + cardClearance &&
                    worldY >= card.top - cardClearance &&
                    worldY <= card.bottom + cardClearance,
            );
            if (insideCard) continue;

            const isNearStart = Math.abs(x - startX) <= 1 && Math.abs(y - startY) <= 1;
            const isNearEnd = Math.abs(x - endX) <= 1 && Math.abs(y - endY) <= 1;
            const conflicts = blocked.get(cellKey(x, y)) ?? [];
            if (
                conflicts.some(
                    (existing) =>
                        !(
                            (isNearStart && existing.sourceId === connection.sourceId) ||
                            (isNearEnd && existing.targetId === connection.targetId)
                        ),
                )
            ) {
                continue;
            }

            const nextKey = stateKey(x, y, direction);
            const nextCost =
                current.cost +
                1 +
                (current.direction !== 4 && current.direction !== direction ? 0.2 : 0);
            if (nextCost >= (costs.get(nextKey) ?? Number.POSITIVE_INFINITY)) continue;
            costs.set(nextKey, nextCost);
            previous.set(nextKey, currentKey);
            pushHeap(open, {
                x,
                y,
                direction,
                cost: nextCost,
                estimate: nextCost + heuristic(x, y),
            });
        }
    }

    if (!finalKey) return null;
    const cells: RoutePoint[] = [];
    let key: string | undefined = finalKey;
    while (key) {
        const [x, y] = key.split(",").map(Number);
        cells.push({ x: x * gridSize, y: y * gridSize });
        key = previous.get(key);
    }
    cells.reverse();
    const gridStart = cells[0];
    const gridEnd = cells[cells.length - 1];
    return [
        connection.start,
        { x: connection.start.x, y: gridStart.y },
        gridStart,
        ...cells.slice(1, -1),
        gridEnd,
        { x: connection.end.x, y: gridEnd.y },
        connection.end,
    ].filter(
        (point, index, points) =>
            index === 0 ||
            Math.hypot(
                point.x - points[index - 1].x,
                point.y - points[index - 1].y,
            ) > 0.1,
    );
}

function reserveRoute(
    route: RoutePoint[],
    connection: FamilyConnection,
    blocked: Map<string, FamilyConnection[]>,
    gridSize: number,
) {
    const cells: Array<{ x: number; y: number }> = [];
    for (let index = 1; index < route.length; index += 1) {
        const start = route[index - 1];
        const end = route[index];
        const distance = Math.hypot(end.x - start.x, end.y - start.y);
        const steps = Math.max(1, Math.ceil(distance / (gridSize / 2)));
        for (let step = 0; step <= steps; step += 1) {
            const ratio = step / steps;
            cells.push({
                x: Math.round((start.x + (end.x - start.x) * ratio) / gridSize),
                y: Math.round((start.y + (end.y - start.y) * ratio) / gridSize),
            });
        }
    }
    cells.forEach((cell) => {
        const key = cellKey(cell.x, cell.y);
        const owners = blocked.get(key) ?? [];
        owners.push(connection);
        blocked.set(key, owners);
    });
}

export function routeFamilyConnections(
    connections: FamilyConnection[],
    cards: RouteCard[],
    fixedSegments: FixedRouteSegment[] = [],
): Map<string, RoutePoint[]> {
    const createBlocked = (gridSize: number) => {
        const blocked = new Map<string, FamilyConnection[]>();
        fixedSegments.forEach((segment) => {
            const distance = Math.hypot(
                segment.end.x - segment.start.x,
                segment.end.y - segment.start.y,
            );
            const steps = Math.max(1, Math.ceil(distance / (gridSize / 2)));
            for (let index = 0; index <= steps; index += 1) {
                const ratio = index / steps;
                const key = cellKey(
                    Math.round(
                        (segment.start.x +
                            (segment.end.x - segment.start.x) * ratio) /
                            gridSize,
                    ),
                    Math.round(
                        (segment.start.y +
                            (segment.end.y - segment.start.y) * ratio) /
                            gridSize,
                    ),
                );
                const owners = blocked.get(key) ?? [];
                owners.push({
                    id: segment.id,
                    sourceId: `fixed:${segment.id}`,
                    targetId: `fixed:${segment.id}`,
                    start: segment.start,
                    end: segment.end,
                    ignoreCardIds: [],
                });
                blocked.set(key, owners);
            }
        });
        return blocked;
    };
    const allX = [
        ...cards.flatMap((card) => [card.left, card.right]),
        ...connections.flatMap((connection) => [
            connection.start.x,
            connection.end.x,
        ]),
    ];
    const allY = [
        ...cards.flatMap((card) => [card.top, card.bottom]),
        ...connections.flatMap((connection) => [
            connection.start.y,
            connection.end.y,
        ]),
    ];
    const byDistance = (left: FamilyConnection, right: FamilyConnection) => {
        const leftDistance =
            Math.abs(left.end.x - left.start.x) +
            Math.abs(left.end.y - left.start.y);
        const rightDistance =
            Math.abs(right.end.x - right.start.x) +
            Math.abs(right.end.y - right.start.y);
        return leftDistance - rightDistance || left.id.localeCompare(right.id);
    };
    const routingOrders = [
        connections,
        [...connections].sort(byDistance),
        [...connections].sort((left, right) => byDistance(right, left)),
        [...connections].reverse(),
        [...connections.slice(Math.floor(connections.length / 2)), ...connections.slice(0, Math.floor(connections.length / 2))],
    ];
    for (let seed = 1; seed <= 12; seed += 1) {
        const order = [...connections];
        let state = seed;
        for (let index = order.length - 1; index > 0; index -= 1) {
            state = (state * 1664525 + 1013904223) >>> 0;
            const swapIndex = state % (index + 1);
            [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
        }
        routingOrders.push(order);
    }
    const minX = Math.min(...allX);
    const maxX = Math.max(...allX);
    const minY = Math.min(...allY);
    const maxY = Math.max(...allY);
    for (const { size: gridSize, clearance } of ROUTING_GRIDS) {
        const seenOrders = new Set<string>();
        for (const routingOrder of routingOrders) {
            const signature = routingOrder.map(({ id }) => id).join("|");
            if (seenOrders.has(signature)) continue;
            seenOrders.add(signature);
            const blocked = createBlocked(gridSize);
            const paths = new Map<string, RoutePoint[]>();

            for (const connection of routingOrder) {
                let route: RoutePoint[] | null = null;
                for (const margin of [240, 480, 960]) {
                    route = findGridRoute(
                        connection,
                        cards,
                        blocked,
                        {
                            minX: Math.floor((minX - margin) / gridSize),
                            maxX: Math.ceil((maxX + margin) / gridSize),
                            minY: Math.floor((minY - margin) / gridSize),
                            maxY: Math.ceil((maxY + margin) / gridSize),
                        },
                        gridSize,
                        clearance,
                    );
                    if (route) break;
                }
                if (!route) break;
                paths.set(connection.id, route);
                reserveRoute(route, connection, blocked, gridSize);
            }

            if (paths.size === routingOrder.length) return paths;
        }
    }

    throw new Error(
        `Unable to route all ${connections.length} family connections without intersecting another route or person card`,
    );
}

export function roundedRoutePath(points: RoutePoint[], radius = 6): string {
    const compactPoints = points.filter(
        (point, index) =>
            index === 0 ||
            Math.hypot(
                point.x - points[index - 1].x,
                point.y - points[index - 1].y,
            ) > 0.1,
    );
    if (compactPoints.length < 2) return "";
    let path = `M ${compactPoints[0].x} ${compactPoints[0].y}`;
    for (let index = 1; index < compactPoints.length - 1; index += 1) {
        const previous = compactPoints[index - 1];
        const corner = compactPoints[index];
        const next = compactPoints[index + 1];
        const incomingLength = Math.hypot(
            corner.x - previous.x,
            corner.y - previous.y,
        );
        const outgoingLength = Math.hypot(
            next.x - corner.x,
            next.y - corner.y,
        );
        const rounding = Math.min(radius, incomingLength / 2, outgoingLength / 2);
        if (rounding <= 0) continue;
        const before = {
            x: corner.x - ((corner.x - previous.x) / incomingLength) * rounding,
            y: corner.y - ((corner.y - previous.y) / incomingLength) * rounding,
        };
        const after = {
            x: corner.x + ((next.x - corner.x) / outgoingLength) * rounding,
            y: corner.y + ((next.y - corner.y) / outgoingLength) * rounding,
        };
        path += ` L ${before.x} ${before.y} Q ${corner.x} ${corner.y} ${after.x} ${after.y}`;
    }
    const end = compactPoints[compactPoints.length - 1];
    path += ` L ${end.x} ${end.y}`;
    return path;
}
