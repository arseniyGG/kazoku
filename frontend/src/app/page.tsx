"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
    Plus,
    X,
} from "lucide-react";
import { API_BASE } from "../lib/api";
import styles from "./page.module.css";
import FamilyGraph from "../components/FamilyGraph/FamilyGraph";
import AppHeader from "../components/AppHeader/AppHeader";
import MemberActionMenu from "../components/MemberActionMenu/MemberActionMenu";
import MemberInfoModal from "../components/MemberInfoModal/MemberInfoModal";
import MemberFormModal from "../components/MemberFormModal/MemberFormModal";
import CollaborationModal from "../components/CollaborationModal/CollaborationModal";
import ui from "../components/shared/Modal.module.css";
import Presence from "../components/shared/Presence";
import presenceStyles from "../components/shared/Presence.module.css";

import {
    MemberData,
    RawEdge,
    RawNode,
} from "../lib/family-layout";
import {
    DEFAULT_LINE_SETTINGS,
    LineSettings,
    readLineSettings,
    saveLineSettings,
} from "../lib/line-settings";
import {
    getAvailableRelativeRoles,
    isEligibleRelativeCandidate,
    RelativeRole,
} from "../lib/relative-eligibility";

export default function Home() {

    const [loading, setLoading] = useState(true);
    const [isDarkTheme, setIsDarkTheme] = useState(true);
    const [authReady, setAuthReady] = useState(false);
    const [authToken, setAuthToken] = useState<string | null>(null);
    const [authMode, setAuthMode] = useState<"login" | "register">("login");
    const [authEmail, setAuthEmail] = useState("");
    const [authPassword, setAuthPassword] = useState("");
    const [authBusy, setAuthBusy] = useState(false);
    const [authUserEmail, setAuthUserEmail] = useState("");
    const [inviteOpen, setInviteOpen] = useState(false);
    const [inviteEmail, setInviteEmail] = useState("");
    const [inviteStatus, setInviteStatus] = useState("");
    const [collaborators, setCollaborators] = useState<Array<{ id: number; email: string; role: "owner" | "editor" }>>([]);
    const [treeOptions, setTreeOptions] = useState<Array<{
        id: number;
        email: string;
        is_owner: boolean;
        is_selected?: boolean;
    }>>([]);
    const [activeTreeOwnerId, setActiveTreeOwnerId] = useState<number | null>(null);
    const [members, setMembers] = useState<MemberData[]>([]);
    const [edgesRaw, setEdgesRaw] = useState<RawEdge[]>([]);
    const [viewMenuOpen, setViewMenuOpen] = useState(false);
    const [spouseLineColor, setSpouseLineColor] = useState(() => readLineSettings().spouseLineColor ?? DEFAULT_LINE_SETTINGS.spouseLineColor);
    const [parentLineColor, setParentLineColor] = useState(() => readLineSettings().parentLineColor ?? DEFAULT_LINE_SETTINGS.parentLineColor);
    const [spouseLineStyle, setSpouseLineStyle] = useState<LineSettings["spouseLineStyle"]>(() => readLineSettings().spouseLineStyle ?? DEFAULT_LINE_SETTINGS.spouseLineStyle);
    const [parentLineStyle, setParentLineStyle] = useState<LineSettings["parentLineStyle"]>(() => readLineSettings().parentLineStyle ?? DEFAULT_LINE_SETTINGS.parentLineStyle);
    const [spouseLineWidth, setSpouseLineWidth] = useState(() => readLineSettings().spouseLineWidth ?? DEFAULT_LINE_SETTINGS.spouseLineWidth);
    const [parentLineWidth, setParentLineWidth] = useState(() => readLineSettings().parentLineWidth ?? DEFAULT_LINE_SETTINGS.parentLineWidth);
    const themeHydratedRef = useRef(false);

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [selectedNodeData, setSelectedNodeData] = useState<MemberData | null>(
        null,
    );
    const [actionMenuPosition, setActionMenuPosition] = useState({ x: 0, y: 0 });
    const [infoMember, setInfoMember] = useState<MemberData | null>(null);
    const [relativeRole, setRelativeRole] = useState<RelativeRole | null>(null);
    const [relativeTargetId, setRelativeTargetId] = useState("");
    const [selectedExistingMemberId, setSelectedExistingMemberId] = useState("");
    const [relativeMenuOpen, setRelativeMenuOpen] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<MemberData | null>(null);
    const [clearTreeConfirmOpen, setClearTreeConfirmOpen] = useState(false);
    const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

    const [newName, setNewName] = useState("");
    const [newSurname, setNewSurname] = useState("");
    const [newPatronymic, setNewPatronymic] = useState("");
    const [newGender, setNewGender] = useState<"male" | "female">("male");
    const [isAlive, setIsAlive] = useState(true);
    const [deathDate, setDeathDate] = useState("");
    const [dateType, setDateType] = useState<"exact" | "year">("exact");
    const [exactDate, setExactDate] = useState("");
    const [yearDate, setYearDate] = useState("");
    const [biography, setBiography] = useState("");
    const [photoFile, setPhotoFile] = useState<File | null>(null);
    const [weddingDate, setWeddingDate] = useState("");
    const [errorToast, setErrorToast] = useState<{
        id: number;
        message: string;
        leaving: boolean;
    } | null>(null);
    const errorToastId = useRef(0);

    const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
    const [existingPhotoUrl, setExistingPhotoUrl] = useState<string | null>(
        null,
    );

    const showError = useCallback((message: string) => {
        errorToastId.current += 1;
        setErrorToast({ id: errorToastId.current, message, leaving: false });
    }, []);
    const clearErrors = useCallback(() => setErrorToast(null), []);

    const activeErrorToastId = errorToast?.id ?? null;
    useEffect(() => {
        if (activeErrorToastId === null) return;
        const toastId = activeErrorToastId;
        const exitTimer = window.setTimeout(() => {
            setErrorToast((current) =>
                current?.id === toastId ? { ...current, leaving: true } : current,
            );
        }, 4600);
        const dismissTimer = window.setTimeout(() => {
            setErrorToast((current) => current?.id === toastId ? null : current);
        }, 5000);
        return () => {
            window.clearTimeout(exitTimer);
            window.clearTimeout(dismissTimer);
        };
    }, [activeErrorToastId]);

    const loadTreeOptions = useCallback(async (): Promise<Array<{
        id: number;
        email: string;
        is_owner: boolean;
        is_selected?: boolean;
    }>> => {
        try {
            const response = await fetch(`${API_BASE}/api/collaboration/trees`, {
                credentials: "include",
            });
            if (!response.ok) {
                throw new Error("Не удалось загрузить список деревьев.");
            }
            const options: Array<{
                id: number;
                email: string;
                is_owner: boolean;
                is_selected?: boolean;
            }> = await response.json();
            setTreeOptions(options);
            setActiveTreeOwnerId(
                options.find((item) => item.is_selected)?.id
                ?? options.find((item) => item.is_owner)?.id
                ?? options[0]?.id
                ?? null,
            );
            return options;
        } catch (error) {
            showError(error instanceof Error ? error.message : "Не удалось загрузить список деревьев.");
            return [];
        }
    }, [showError]);

    useEffect(() => {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 10_000);

        const checkSession = async () => {
            try {
                const response = await fetch(`${API_BASE}/api/auth/me`, {
                    credentials: "include",
                    signal: controller.signal,
                });
                if (response.status === 401) {
                    setAuthToken(null);
                    setAuthMode("login");
                    return;
                }
                if (!response.ok) {
                    throw new Error(`Ошибка проверки сессии: ${response.status}`);
                }
                const user = await response.json();
                setAuthToken("authenticated");
                setAuthUserEmail(user.email);
                void loadTreeOptions();
            } catch (error) {
                setAuthToken(null);
                showError(
                    error instanceof DOMException && error.name === "AbortError"
                        ? "Сервер не ответил вовремя. Проверьте, что backend запущен."
                        : "Не удалось подключиться к серверу. Проверьте подключение и попробуйте снова.",
                );
            } finally {
                window.clearTimeout(timeoutId);
                setAuthReady(true);
            }
        };

        void checkSession();
        return () => {
            window.clearTimeout(timeoutId);
            controller.abort();
        };
    }, [loadTreeOptions, showError]);

    useEffect(() => {
        const savedTheme = window.localStorage.getItem("kazoku-theme");
        const timer = window.setTimeout(() => {
            themeHydratedRef.current = true;
            setIsDarkTheme(savedTheme !== "light");
        }, 0);
        return () => window.clearTimeout(timer);
    }, []);

    useEffect(() => {
        if (!themeHydratedRef.current) return;
        window.localStorage.setItem("kazoku-theme", isDarkTheme ? "dark" : "light");
    }, [isDarkTheme]);

    useEffect(() => {
        saveLineSettings({
            spouseLineColor,
            parentLineColor,
            spouseLineStyle,
            parentLineStyle,
            spouseLineWidth,
            parentLineWidth,
        });
    }, [spouseLineColor, parentLineColor, spouseLineStyle, parentLineStyle, spouseLineWidth, parentLineWidth]);


    // ----- Загрузка -----
    const fetchAndRender = useCallback(async () => {
        if (!authToken) {
            setLoading(false);
            return;
        }
        setLoading(true);
        try {
            const res = await fetch(`${API_BASE}/api/tree`, {
                credentials: "include",
            });
            if (res.status === 401) {
                setAuthToken(null);
                setAuthMode("login");
                setAuthUserEmail("");
                setMembers([]);
                setEdgesRaw([]);
                setTreeOptions([]);
                setActiveTreeOwnerId(null);
                return;
            }
            if (!res.ok) throw new Error("Ошибка сети");
            const data: { nodes: RawNode[]; edges: RawEdge[] } =
                await res.json();

            void loadTreeOptions();
            setMembers(
                data.nodes.map((n) => ({
                    id: n.id,
                    ...n.data,
                })),
            );
            setEdgesRaw(data.edges);
        } catch (err) {
            console.error("Ошибка сети при загрузке графа:", err);
            setMembers([]);
            setEdgesRaw([]);
            showError("Не удалось загрузить семейное дерево. Проверьте подключение.");
        } finally {
            setLoading(false);
        }
    }, [authToken, loadTreeOptions, showError]);

    const switchTree = async (ownerId: number) => {
        try {
            const response = await fetch(`${API_BASE}/api/collaboration/trees/${ownerId}/select`, {
                method: "POST",
                credentials: "include",
            });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                throw new Error(data.detail || "Не удалось переключить дерево.");
            }
            setActiveTreeOwnerId(ownerId);
            setSelectedNodeData(null);
            setInfoMember(null);
            await fetchAndRender();
        } catch (error) {
            showError(error instanceof Error ? error.message : "Не удалось переключить дерево.");
        }
    };

    useEffect(() => {
        if (!authReady || !authToken) return;
        const timer = window.setTimeout(() => void fetchAndRender(), 0);
        return () => window.clearTimeout(timer);
    }, [authReady, authToken, fetchAndRender]);

    useEffect(() => {
        const handler = () => fetchAndRender();
        window.addEventListener("tree:refresh", handler);
        return () => window.removeEventListener("tree:refresh", handler);
    }, [fetchAndRender]);

    const handleAuthSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        setAuthBusy(true);
        clearErrors();
        try {
            const response = await fetch(`${API_BASE}/api/auth/${authMode}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({ email: authEmail, password: authPassword }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.detail || "Не удалось выполнить вход");
            setAuthToken("authenticated");
            setAuthUserEmail(data.user.email);
            setAuthPassword("");
        } catch (error) {
            showError(error instanceof Error ? error.message : "Ошибка авторизации");
        } finally {
            setAuthBusy(false);
        }
    };

    const logout = () => {
        setLogoutConfirmOpen(true);
    };

    const confirmLogout = () => {
        setLogoutConfirmOpen(false);
        clearErrors();
        setInviteStatus("");
        fetch(`${API_BASE}/api/auth/logout`, { method: "POST", credentials: "include" })
            .finally(() => {
                setAuthToken(null);
                setAuthMode("login");
                setAuthUserEmail("");
                setMembers([]);
                setEdgesRaw([]);
                setTreeOptions([]);
                setActiveTreeOwnerId(null);
            });
    };

    const closeTransientUi = () => {
        setSelectedNodeData(null);
        setRelativeMenuOpen(false);
        setViewMenuOpen(false);
        setInfoMember(null);
        setIsModalOpen(false);
        setInviteOpen(false);
        setDeleteTarget(null);
        setClearTreeConfirmOpen(false);
        setLogoutConfirmOpen(false);
    };

    const exportGedcom = async () => {
        clearErrors();
        try {
            const response = await fetch(`${API_BASE}/api/export/gedcom`, {
                credentials: "include",
            });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                throw new Error(data.detail || "Не удалось экспортировать дерево");
            }
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = "kazoku.ged";
            link.style.display = "none";
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (error) {
            showError(error instanceof Error ? error.message : "Не удалось экспортировать дерево");
        }
    };

    const importGedcom = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        clearErrors();
        try {
            const formData = new FormData();
            formData.append("file", file);
            const response = await fetch(`${API_BASE}/api/import/gedcom`, {
                method: "POST",
                credentials: "include",
                body: formData,
            });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                throw new Error(data.detail || "Не удалось импортировать GEDCOM-файл.");
            }
            await fetchAndRender();
        } catch (error) {
            showError(error instanceof Error ? error.message : "Не удалось импортировать GEDCOM-файл.");
        } finally {
            event.target.value = "";
        }
    };

    const clearTree = async () => {
        clearErrors();
        try {
            const response = await fetch(`${API_BASE}/api/tree`, {
                method: "DELETE",
                credentials: "include",
            });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                throw new Error(data.detail || "Не удалось очистить дерево");
            }
            setSelectedNodeData(null);
            setInfoMember(null);
            setDeleteTarget(null);
            setClearTreeConfirmOpen(false);
            await fetchAndRender();
        } catch (error) {
            showError(error instanceof Error ? error.message : "Не удалось очистить дерево");
        }
    };

    const inviteCollaborator = async (event: React.FormEvent) => {
        event.preventDefault();
        clearErrors();
        setInviteStatus("");
        try {
            const response = await fetch(`${API_BASE}/api/collaboration/invite`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                credentials: "include",
                body: JSON.stringify({ email: inviteEmail }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(data.detail || "Не удалось добавить участника");
            }
            setInviteStatus("Пользователь получил доступ к вашему дереву.");
            setInviteEmail("");
            void loadCollaborators();
        } catch (error) {
            showError(error instanceof Error ? error.message : "Не удалось добавить участника");
        }
    };

    const loadCollaborators = async () => {
        try {
            const response = await fetch(`${API_BASE}/api/collaboration/members`, {
                credentials: "include",
            });
            if (!response.ok) {
                throw new Error("Не удалось загрузить список участников.");
            }
            setCollaborators(await response.json());
        } catch (error) {
            showError(error instanceof Error ? error.message : "Не удалось загрузить список участников.");
        }
    };

    const removeCollaborator = async (memberId: number) => {
        try {
            const response = await fetch(`${API_BASE}/api/collaboration/${memberId}`, {
                method: "DELETE",
                credentials: "include",
            });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                throw new Error(data.detail || "Не удалось отключить доступ");
            }
            setInviteStatus("Доступ отключён.");
            void loadCollaborators();
        } catch (error) {
            showError(error instanceof Error ? error.message : "Не удалось отключить доступ");
        }
    };

    const disableCollaboration = async () => {
        if (!window.confirm("Отключить совместную работу и удалить всех редакторов?")) return;
        try {
            const response = await fetch(`${API_BASE}/api/collaboration`, {
                method: "DELETE",
                credentials: "include",
            });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                throw new Error(data.detail || "Не удалось отключить совместную работу");
            }
            setInviteStatus("Совместная работа отключена. Все редакторы удалены.");
            const options = await loadTreeOptions();
            const ownTree = options.find((tree) => tree.is_owner);
            if (ownTree) await switchTree(ownTree.id);
            void loadCollaborators();
        } catch (error) {
            showError(error instanceof Error ? error.message : "Не удалось отключить совместную работу");
        }
    };

    const handleEditMember = (nodeData: MemberData) => {
        setEditingMemberId(nodeData.id);
        const nameParts = nodeData.label.trim().split(/\s+/);
        setNewSurname(nameParts[0] ?? "");
        setNewName(nameParts[1] ?? "");
        setNewPatronymic(nameParts.slice(2).join(" "));
        setNewGender(nodeData.gender);
        setIsAlive(nodeData.is_alive !== false);
        const exactDeath = nodeData.death_date?.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
        setDeathDate(
            exactDeath
                ? `${exactDeath[3]}-${exactDeath[2]}-${exactDeath[1]}`
                : "",
        );
        const exactBirth = nodeData.birth_date?.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
        if (exactBirth) {
            setDateType("exact");
            setExactDate(`${exactBirth[3]}-${exactBirth[2]}-${exactBirth[1]}`);
            setYearDate("");
        } else {
            setDateType("year");
            setYearDate(nodeData.birth_date?.match(/^\d{4}$/)?.[0] ?? "");
            setExactDate("");
        }
        setBiography(nodeData.biography ?? "");
        setExistingPhotoUrl(nodeData.photo_url ?? null);
        setPhotoFile(null);
        clearErrors();
        setSelectedNodeData(null);
        setIsModalOpen(true);
    };

    const getMemberConnections = (memberId: string) => {
        const connections = new Map<string, { role: string; member: MemberData }>();
        const addConnection = (role: string, connectedId: string) => {
            const connectedMember = members.find((member) => member.id === connectedId);
            if (connectedMember) {
                connections.set(`${role}-${connectedMember.id}`, {
                    role,
                    member: connectedMember,
                });
            }
        };
        const parentEdges = edgesRaw.filter((edge) => edge.type === "parent-child");
        const parentIds = new Set(
            parentEdges
                .filter((edge) => edge.target === memberId)
                .map((edge) => edge.source),
        );
        const siblingIds = new Set<string>();

        parentEdges.forEach((edge) => {
            if (edge.target === memberId) {
                const parent = members.find((member) => member.id === edge.source);
                addConnection(
                    parent?.gender === "female" ? "Мать" : "Отец",
                    edge.source,
                );
            } else if (edge.source === memberId) {
                const child = members.find((member) => member.id === edge.target);
                addConnection(
                    child?.gender === "female" ? "Дочь" : "Сын",
                    edge.target,
                );
            } else if (parentIds.has(edge.source) && edge.target !== memberId) {
                siblingIds.add(edge.target);
            }
        });
        siblingIds.forEach((siblingId) => {
            const sibling = members.find((member) => member.id === siblingId);
            addConnection(
                sibling?.gender === "female" ? "Сестра" : "Брат",
                siblingId,
            );
        });
        edgesRaw
            .filter((edge) => edge.type === "spouse")
            .forEach((edge) => {
                if (edge.source !== memberId && edge.target !== memberId) return;
                const spouseId = edge.source === memberId ? edge.target : edge.source;
                const spouse = members.find((member) => member.id === spouseId);
                addConnection(spouse?.gender === "female" ? "Жена" : "Муж", spouseId);
            });
        edgesRaw
            .filter(
                (edge) =>
                    edge.type === "sibling" &&
                    (edge.source === memberId || edge.target === memberId),
            )
            .forEach((edge) => {
                const siblingId = edge.source === memberId ? edge.target : edge.source;
                const sibling = members.find((member) => member.id === siblingId);
                addConnection(
                    sibling?.gender === "female" ? "Сестра" : "Брат",
                    siblingId,
                );
            });

        return Array.from(connections.values());
    };

    const openRelativeForm = (role: RelativeRole) => {
        if (!selectedNodeData) return;
        setRelativeTargetId(selectedNodeData.id);
        setRelativeMenuOpen(false);
        setRelativeRole(role);
        setSelectedExistingMemberId("");
        setSelectedNodeData(null);
        resetForm();
        if (role === "мать" || role === "сестра" || role === "дочь" || role === "жена") {
            setNewGender("female");
        } else {
            setNewGender("male");
        }
        setIsAlive(true);
        setDeathDate("");
        setIsModalOpen(true);
    };

    const createRelativeLinks = async (
        relativeMemberId: string,
        role: RelativeRole,
        targetId: string,
        marriageDate = weddingDate,
        newMemberData?: Pick<MemberData, "gender" | "birth_date">,
        isNewlyCreated = false,
    ) => {
        if (relativeMemberId === targetId) {
            throw new Error("Нельзя добавить человека родственником самому себе.");
        }
        const relativeMember = members.find((member) => member.id === relativeMemberId);
        const targetMember = members.find((member) => member.id === targetId);
        const candidateGender = relativeMember?.gender ?? newMemberData?.gender ??
            (role === "отец" || role === "брат" || role === "сын" || role === "муж"
                ? "male"
                : "female");
        if (
            !isEligibleRelativeCandidate(
                members,
                edgesRaw,
                targetId,
                role,
                relativeMemberId,
                candidateGender,
                relativeMember?.birth_date ?? newMemberData?.birth_date,
            )
        ) {
            throw new Error("Эту связь нельзя создать: выбранный человек уже связан с родственником или это приведёт к противоречию в дереве.");
        }
        if (
            relativeMember &&
            ((role === "отец" || role === "сын" || role === "брат" || role === "муж") &&
                relativeMember.gender !== "male" ||
                (role === "мать" || role === "дочь" || role === "сестра" || role === "жена") &&
                relativeMember.gender !== "female")
        ) {
            throw new Error(`Выбранный человек не подходит по полу для роли «${role}».`);
        }

        const relationships: Array<{ parentId: string; childId: string; type: "parent-child" | "spouse" | "sibling" }> = [];
        if (role === "отец" || role === "мать") {
            relationships.push({ parentId: relativeMemberId, childId: targetId, type: "parent-child" });
        } else if (role === "сын" || role === "дочь") {
            relationships.push({ parentId: targetId, childId: relativeMemberId, type: "parent-child" });
            const partner = edgesRaw.find(
                (edge) =>
                    edge.type === "spouse" &&
                    (edge.source === targetId || edge.target === targetId),
            );
            if (partner) {
                relationships.push({
                    parentId: partner.source === targetId ? partner.target : partner.source,
                    childId: relativeMemberId,
                    type: "parent-child",
                });
            }
        } else if (role === "жена" || role === "муж") {
            if (targetMember && relativeMember && targetMember.gender === relativeMember.gender) {
                throw new Error("Супругами могут быть только мужчина и женщина.");
            }
            relationships.push({ parentId: targetId, childId: relativeMemberId, type: "spouse" });
        } else {
            const parents = edgesRaw.filter((edge) => edge.type === "parent-child" && edge.target === targetId);
            if (isNewlyCreated) {
                if (parents.length === 0) {
                    relationships.push({ parentId: targetId, childId: relativeMemberId, type: "sibling" });
                } else {
                    parents.forEach((parent) => {
                        relationships.push({ parentId: parent.source, childId: relativeMemberId, type: "parent-child" });
                    });
                }
            } else {
                relationships.push({ parentId: targetId, childId: relativeMemberId, type: "sibling" });
            }
        }
        await Promise.all(relationships.map(async ({ parentId, childId, type }) => {
            const query = new URLSearchParams({
                parent_id: parentId,
                child_id: childId,
                type,
            });
            if (type === "spouse" && marriageDate) {
                query.set(
                    "marriage_date",
                    `${marriageDate.slice(8, 10)}.${marriageDate.slice(5, 7)}.${marriageDate.slice(0, 4)}`,
                );
            }
            const response = await fetch(`${API_BASE}/api/relationships?${query}`, {
                method: "POST",
                credentials: "include",
            });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                throw new Error(
                    typeof data.detail === "string"
                        ? data.detail
                        : "Не удалось создать связь с выбранным человеком.",
                );
            }

        }));
    };

    const handleSelectExistingMember = async (memberId: string) => {
        if (!relativeRole || !relativeTargetId) return;
        clearErrors();
        try {
            await createRelativeLinks(memberId, relativeRole, relativeTargetId, weddingDate);
            setIsModalOpen(false);
            setRelativeRole(null);
            setRelativeTargetId("");
            setSelectedExistingMemberId("");
            resetForm();
            void fetchAndRender();
        } catch (error) {
            showError(
                error instanceof Error
                    ? error.message
                    : "Не удалось связать выбранного человека с родственником.",
            );
        }
    };

    const handleDeleteMember = async (id: string) => {
        try {
            const res = await fetch(`${API_BASE}/api/members/${id}`, {
                method: "DELETE",
                credentials: "include",
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.detail || "Не удалось удалить родственника.");
            }
            setDeleteTarget(null);
            setSelectedNodeData(null);
            await fetchAndRender();
        } catch (error) {
            showError(error instanceof Error ? error.message : "Не удалось удалить родственника.");
        }
    };

    const handleCreateMember = async (e: React.FormEvent) => {
        e.preventDefault();
        clearErrors();

        if (editingMemberId !== null) {
            const nameRegex = /^[A-Za-z\u0410-\u042F\u0430-\u044F\u0401\u0451-]+$/;
            const firstName = newName.trim();
            const surname = newSurname.trim();
            const patronymic = newPatronymic.trim();
            if (
                !nameRegex.test(firstName)
                || (surname !== "" && !nameRegex.test(surname))
                || (patronymic !== "" && !nameRegex.test(patronymic))
            ) {
                showError("Имя обязательно. Имя, фамилия и отчество могут содержать только буквы и дефисы.");
                return;
            }
            const formData = new FormData();
            formData.append("label", [surname, firstName, patronymic].filter(Boolean).join(" "));
            const editingBirthDate =
                dateType === "exact" && exactDate
                    ? `${exactDate.slice(8, 10)}.${exactDate.slice(5, 7)}.${exactDate.slice(0, 4)}`
                    : yearDate;
            if (editingBirthDate && dateType === "year" && !/^\d{4}$/.test(editingBirthDate)) {
                showError("Год рождения должен состоять строго из 4 цифр.");
                return;
            }
            formData.append("gender", newGender);
            formData.append("birth_date", editingBirthDate);
            formData.append("is_alive", String(isAlive));
            formData.append(
                "death_date",
                !isAlive && deathDate
                    ? `${deathDate.slice(8, 10)}.${deathDate.slice(5, 7)}.${deathDate.slice(0, 4)}`
                    : "",
            );
            if (biography) formData.append("biography", biography.trim());
            if (photoFile) formData.append("photo", photoFile);
            try {
                const res = await fetch(
                    `${API_BASE}/api/members/${editingMemberId}`,
                    {
                        method: "PUT",
                        body: formData,
                        credentials: "include",
                    },
                );
                if (res.ok) {
                    const createdMember: MemberData = await res.json();
                    if (relativeRole && relativeTargetId) {
                        await createRelativeLinks(
                            createdMember.id,
                            relativeRole,
                            relativeTargetId,
                            weddingDate,
                            {
                                gender: createdMember.gender,
                                birth_date: editingBirthDate || null,
                            },
                        );
                    }
                    resetForm();
                    setIsModalOpen(false);
                    setRelativeRole(null);
                    setRelativeTargetId("");
                    fetchAndRender();
                } else {
                    const data = await res.json().catch(() => ({}));
                    showError(data.detail || "Сервер вернул ошибку. Попробуйте снова.");
                }
            } catch (error) {
                showError(
                    error instanceof Error
                        ? error.message
                        : "Не удалось сохранить. Проверьте соединение.",
                );
            }
            return;
        }

        const nameRegex = /^[A-Za-z\u0410-\u042F\u0430-\u044F\u0401\u0451-]+$/;
        const firstName = newName.trim();
        const surname = newSurname.trim();
        const patronymic = newPatronymic.trim();
        if (
            !nameRegex.test(firstName)
            || (surname !== "" && !nameRegex.test(surname))
            || (patronymic !== "" && !nameRegex.test(patronymic))
        ) {
            showError(
                "Имя обязательно. Имя, фамилия и отчество могут содержать только буквы и дефисы.",
            );
            return;
        }

        if (dateType === "year" && yearDate && !/^\d{4}$/.test(yearDate)) {
            showError("Год рождения должен состоять строго из 4 цифр!");
            return;
        }

        const currentYear = new Date().getFullYear();
        const earliestYear = currentYear - 100;
        if (dateType === "year" && yearDate) {
            const birthYear = Number(yearDate);
            if (birthYear < earliestYear || birthYear > currentYear) {
                showError(`Год рождения должен быть от ${earliestYear} до ${currentYear}.`);
                return;
            }
        }
        if (dateType === "exact" && exactDate) {
            const birthDate = new Date(`${exactDate}T00:00:00`);
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const earliestDate = new Date(earliestYear, 0, 1);
            if (
                Number.isNaN(birthDate.getTime()) ||
                birthDate < earliestDate ||
                birthDate > today
            ) {
                showError(`Дата рождения должна быть не раньше ${earliestYear} года и не позже сегодняшнего дня.`);
                return;
            }
        }

        let finalBirthDate = "";
        if (dateType === "exact" && exactDate) {
            const [year, month, day] = exactDate.split("-");
            finalBirthDate = `${day}.${month}.${year}`;
        } else {
            finalBirthDate = yearDate;
        }

        if (relativeRole && relativeTargetId) {
            const candidateId = "__new_relative_candidate__";
            if (
                !isEligibleRelativeCandidate(
                    members,
                    edgesRaw,
                    relativeTargetId,
                    relativeRole,
                    candidateId,
                    newGender,
                    finalBirthDate,
                )
            ) {
                showError("Дата рождения или пол не подходят для выбранной роли. Проверьте разницу в возрасте и поколения.");
                return;
            }
        }

        const formData = new FormData();
        formData.append("label", [surname, firstName, patronymic].filter(Boolean).join(" "));
        formData.append("gender", newGender);
        formData.append("is_alive", String(isAlive));
        if (!isAlive && deathDate) {
            formData.append(
                "death_date",
                `${deathDate.slice(8, 10)}.${deathDate.slice(5, 7)}.${deathDate.slice(0, 4)}`,
            );
        }
        if (finalBirthDate) formData.append("birth_date", finalBirthDate);
        if (biography) formData.append("biography", biography.trim());
        if (photoFile) formData.append("photo", photoFile);

        try {
            const res = await fetch(`${API_BASE}/api/members`, {
                method: "POST",
                body: formData,
                credentials: "include",
            });
            if (res.ok) {
                const createdMember: MemberData = await res.json();
                if (relativeRole && relativeTargetId) {
                    await createRelativeLinks(
                        createdMember.id,
                        relativeRole,
                        relativeTargetId,
                        weddingDate,
                        {
                            gender: createdMember.gender,
                            birth_date: finalBirthDate || null,
                        },
                        true,
                    );
                }
                resetForm();
                setIsModalOpen(false);
                setRelativeRole(null);
                setRelativeTargetId("");
                fetchAndRender();
            } else {
                const data = await res.json().catch(() => ({}));
                showError(data.detail || "Сервер вернул ошибку. Попробуйте снова.");
            }
        } catch (error) {
            showError(
                error instanceof Error
                    ? error.message
                    : "Не удалось сохранить. Проверьте соединение.",
            );
        }
    };

    const resetForm = () => {
        setNewName("");
        setNewSurname("");
        setNewPatronymic("");
        setExactDate("");
        setYearDate("");
        setDateType("exact");
        setBiography("");
        setPhotoFile(null);
        setWeddingDate("");
        setIsAlive(true);
        setDeathDate("");
        clearErrors();
        setEditingMemberId(null);
        setExistingPhotoUrl(null);
        setSelectedExistingMemberId("");
    };

    // ----- Рендер -----
    if (!authReady) {
        return <main className={`${styles.authPage} ${isDarkTheme ? styles.darkTheme : styles.lightTheme}`}>Загрузка...</main>;
    }

    if (!authToken) {
        return (
            <main className={`${styles.authPage} ${isDarkTheme ? styles.darkTheme : styles.lightTheme}`}>
                {errorToast && (
                    <ErrorToast
                        key={errorToast.id}
                        message={errorToast.message}
                        leaving={errorToast.leaving}
                        onDismiss={clearErrors}
                    />
                )}
                <section className={styles.authCard}>
                    <div className={styles.authBrand}>
                        <span className={styles.logoText}>家族</span>
                    </div>
                    <div className={styles.authHeader}>
                        <h1>{authMode === "login" ? "С возвращением" : "Создать аккаунт"}</h1>
                        <p>{authMode === "login" ? "Войдите, чтобы открыть своё дерево" : "Сохраните семейное дерево в своём аккаунте"}</p>
                    </div>
                    <form className={styles.authForm} onSubmit={handleAuthSubmit}>
                        <label className={styles.field}>
                            <span className={styles.label}>Email</span>
                            <input
                                className={styles.input}
                                type="email"
                                value={authEmail}
                                onChange={(event) => setAuthEmail(event.target.value)}
                                placeholder="you@example.com"
                                autoComplete="email"
                                required
                            />
                        </label>
                        <label className={styles.field}>
                            <span className={styles.label}>Пароль</span>
                            <input
                                className={styles.input}
                                type="password"
                                value={authPassword}
                                onChange={(event) => setAuthPassword(event.target.value)}
                                placeholder="Минимум 8 символов"
                                autoComplete={authMode === "login" ? "current-password" : "new-password"}
                                minLength={8}
                                required
                            />
                        </label>
                        <button className={styles.btnPrimary} type="submit" disabled={authBusy}>
                            {authBusy ? "Проверяем..." : authMode === "login" ? "Войти" : "Зарегистрироваться"}
                        </button>
                    </form>
                    <button
                        className={styles.authSwitch}
                        type="button"
                        onClick={() => {
                            setAuthMode(authMode === "login" ? "register" : "login");
                            clearErrors();
                        }}
                    >
                        {authMode === "login" ? "Нет аккаунта? Зарегистрироваться" : "Уже есть аккаунт? Войти"}
                    </button>
                </section>
            </main>
        );
    }

    return (
        <div data-theme={isDarkTheme ? "dark" : "light"} className={`${styles.page} ${isDarkTheme ? styles.darkTheme : styles.lightTheme}`}>
            <AppHeader
                authUserEmail={authUserEmail}
                treeOptions={treeOptions}
                activeTreeOwnerId={activeTreeOwnerId}
                isDarkTheme={isDarkTheme}
                viewMenuOpen={viewMenuOpen}
                spouseLineColor={spouseLineColor}
                parentLineColor={parentLineColor}
                spouseLineStyle={spouseLineStyle}
                parentLineStyle={parentLineStyle}
                spouseLineWidth={spouseLineWidth}
                parentLineWidth={parentLineWidth}
                onSwitchTree={(ownerId) => void switchTree(ownerId)}
                onExportGedcom={exportGedcom}
                onImportGedcom={importGedcom}
                onClearTree={() => setClearTreeConfirmOpen(true)}
                onOpenCollaboration={() => { setInviteOpen(true); clearErrors(); setInviteStatus(""); void loadCollaborators(); }}
                onToggleViewMenu={() => setViewMenuOpen((current) => !current)}
                onToggleTheme={() => setIsDarkTheme((current) => !current)}
                onLogout={logout}
                onSpouseLineColorChange={setSpouseLineColor}
                onParentLineColorChange={setParentLineColor}
                onSpouseLineStyleChange={setSpouseLineStyle}
                onParentLineStyleChange={setParentLineStyle}
                onSpouseLineWidthChange={setSpouseLineWidth}
                onParentLineWidthChange={setParentLineWidth}
            />
            {errorToast && (
                <ErrorToast
                    key={errorToast.id}
                    message={errorToast.message}
                    leaving={errorToast.leaving}
                    onDismiss={clearErrors}
                />
            )}
            <div className={styles.canvasWrap}>
                <FamilyGraph
                    members={members}
                    edgesRaw={edgesRaw}
                    isDarkTheme={isDarkTheme}
                    enabled={Boolean(authToken)}
                    spouseLineColor={spouseLineColor}
                    parentLineColor={parentLineColor}
                    spouseLineStyle={spouseLineStyle}
                    parentLineStyle={parentLineStyle}
                    spouseLineWidth={spouseLineWidth}
                    parentLineWidth={parentLineWidth}
                    onPhotoChange={async (memberId, file) => {
                        const formData = new FormData();
                        formData.append("photo", file);
                        const response = await fetch(
                            `${API_BASE}/api/members/${memberId}`,
                            {
                                method: "PUT",
                                body: formData,
                                credentials: "include",
                            },
                        );
                        const data = await response.json().catch(() => ({}));
                        if (!response.ok) {
                            throw new Error(data.detail || "Не удалось изменить фотографию.");
                        }
                        await fetchAndRender();
                    }}
                    onSelect={(member, position) => {
                        setInfoMember(null);
                        setRelativeMenuOpen(false);
                        setSelectedNodeData(member);
                        setActionMenuPosition(position);
                    }}
                    onClose={() => {
                        setSelectedNodeData(null);
                        setRelativeMenuOpen(false);
                    }}
                />

                {!loading && (
                    <button
                        className={styles.addMemberButton}
                        type="button"
                        aria-label="Добавить отдельного родственника"
                        title="Добавить отдельного родственника"
                        onClick={() => {
                            resetForm();
                            setRelativeRole(null);
                            setRelativeTargetId("");
                            setRelativeMenuOpen(false);
                            setSelectedNodeData(null);
                            setIsModalOpen(true);
                        }}
                    >
                        <Plus size={26} aria-hidden="true" />
                    </button>
                )}

                {loading && (
                    <div className={styles.loading}>
                        Синхронизация поколений 家族...
                    </div>
                )}

                {!loading && members.length === 0 && (
                    <div className={styles.empty}>
                        <div className={styles.emptyIcon}>
                            <span aria-hidden="true">家族</span>
                        </div>
                        <h3 className={styles.emptyTitle}>Древо пока пусто</h3>
                        <p className={styles.emptyText}>
                            Добавьте родственников, фотографии и настройте связи
                            через панель.
                        </p>
                        <button
                            className={styles.btnPrimary}
                            onClick={() => {
                                resetForm();
                                setIsModalOpen(true);
                            }}
                        >
                            Начать заполнение
                        </button>
                    </div>
                )}
            </div>

            <Presence
                show={Boolean(selectedNodeData)}
                className={presenceStyles.menu}
            >
            {selectedNodeData && (
                <MemberActionMenu
                    member={selectedNodeData}
                    availableRoles={getAvailableRelativeRoles(
                        selectedNodeData,
                        members,
                        edgesRaw,
                    )}
                    position={actionMenuPosition}
                    relativeMenuOpen={relativeMenuOpen}
                    onToggleRelativeMenu={() => {
                        setRelativeTargetId(selectedNodeData.id);
                        setRelativeMenuOpen((current) => !current);
                    }}
                    onOpenRelativeForm={openRelativeForm}
                    onInfo={() => {
                        setInfoMember(selectedNodeData);
                        setSelectedNodeData(null);
                    }}
                    onEdit={() => handleEditMember(selectedNodeData)}
                    onClose={() => {
                        setSelectedNodeData(null);
                        setRelativeMenuOpen(false);
                    }}
                    onDelete={() => {
                        setDeleteTarget(selectedNodeData);
                        setSelectedNodeData(null);
                    }}
                />
            )}
            </Presence>

            <Presence
                show={Boolean(infoMember)}
                className={presenceStyles.modal}
            >
            {infoMember && (
                <MemberInfoModal
                    member={infoMember}
                    connections={getMemberConnections(infoMember.id)}
                    onClose={() => setInfoMember(null)}
                    onOverlayClick={closeTransientUi}
                    onPhotoChange={async (file) => {
                        const formData = new FormData();
                        formData.append("photo", file);
                        const response = await fetch(
                            `${API_BASE}/api/members/${infoMember.id}`,
                            {
                                method: "PUT",
                                body: formData,
                                credentials: "include",
                            },
                        );
                        const data = await response.json().catch(() => ({}));
                        if (!response.ok) {
                            throw new Error(data.detail || "Не удалось изменить фотографию.");
                        }
                        const updatedMember: MemberData = data;
                        setInfoMember(updatedMember);
                        await fetchAndRender();
                    }}
                />
            )}
            </Presence>
            <Presence
                show={isModalOpen}
                className={presenceStyles.modal}
            >
            {isModalOpen && (
                <MemberFormModal
                    editingMemberId={editingMemberId}
                    relativeRole={relativeRole}
                    relativeTargetId={relativeTargetId}
                    members={members}
                    relationships={edgesRaw}
                    selectedExistingMemberId={selectedExistingMemberId}
                    newSurname={newSurname}
                    newName={newName}
                    newPatronymic={newPatronymic}
                    newGender={newGender}
                    isAlive={isAlive}
                    deathDate={deathDate}
                    dateType={dateType}
                    exactDate={exactDate}
                    yearDate={yearDate}
                    biography={biography}
                    photoFile={photoFile}
                    existingPhotoUrl={existingPhotoUrl}
                    weddingDate={weddingDate}
                    onSubmit={handleCreateMember}
                    onSelectExistingMember={handleSelectExistingMember}
                    onExistingMemberChange={setSelectedExistingMemberId}
                    onClose={() => { setIsModalOpen(false); resetForm(); }}
                    onOverlayClick={closeTransientUi}
                    onSurnameChange={setNewSurname}
                    onNameChange={setNewName}
                    onPatronymicChange={setNewPatronymic}
                    onGenderChange={setNewGender}
                    onIsAliveChange={setIsAlive}
                    onDeathDateChange={setDeathDate}
                    onDateTypeChange={setDateType}
                    onExactDateChange={setExactDate}
                    onYearDateChange={setYearDate}
                    onBiographyChange={setBiography}
                    onPhotoChange={setPhotoFile}
                    onWeddingDateChange={setWeddingDate}
                />
            )}
            </Presence>
            <Presence
                show={Boolean(deleteTarget)}
                className={presenceStyles.modal}
            >
            {deleteTarget && (
                <div className={ui.overlay} onClick={closeTransientUi}>
                    <div className={ui.deleteModal} role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
                        <div className={ui.modalHeader}>
                            <h2 className={ui.modalTitle}>Удалить родственника?</h2>
                            <button
                                className={ui.closeBtn}
                                type="button"
                                onClick={() => setDeleteTarget(null)}
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <div className={ui.deleteBody}>
                            <p>
                                Вы собираетесь удалить <strong>{deleteTarget.label}</strong>.
                            </p>
                            <p className={ui.deleteWarning}>
                                Все связи этого родственника также будут удалены. Действие нельзя отменить.
                            </p>
                            <div className={ui.deleteActions}>
                                <button
                                    className={styles.btnSecondary}
                                    type="button"
                                    onClick={() => setDeleteTarget(null)}
                                >
                                    Отмена
                                </button>
                                <button
                                    className={ui.deleteButton}
                                    type="button"
                                    onClick={() => handleDeleteMember(deleteTarget.id)}
                                >
                                    Удалить
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            </Presence>

            <Presence
                show={clearTreeConfirmOpen}
                className={presenceStyles.modal}
            >
            {clearTreeConfirmOpen && (
                <div className={ui.overlay} onClick={() => setClearTreeConfirmOpen(false)}>
                    <div className={ui.deleteModal} role="dialog" aria-modal="true" aria-labelledby="clear-tree-title" onClick={(event) => event.stopPropagation()}>
                        <div className={ui.modalHeader}>
                            <h2 className={ui.modalTitle} id="clear-tree-title">Очистить дерево?</h2>
                            <button className={ui.closeBtn} type="button" onClick={() => setClearTreeConfirmOpen(false)}>
                                <X size={18} />
                            </button>
                        </div>
                        <div className={ui.deleteBody}>
                            <p>Удалить всех родственников и все связи из текущего дерева?</p>
                            <p className={ui.deleteWarning}>Это действие нельзя отменить.</p>
                            <div className={ui.deleteActions}>
                                <button className={styles.btnSecondary} type="button" onClick={() => setClearTreeConfirmOpen(false)}>
                                    Отмена
                                </button>
                                <button className={ui.deleteButton} type="button" onClick={() => void clearTree()}>
                                    Очистить дерево
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            </Presence>

            <Presence
                show={inviteOpen}
                className={presenceStyles.modal}
            >
            {inviteOpen && (
                <CollaborationModal
                    collaborators={collaborators}
                    inviteEmail={inviteEmail}
                    inviteStatus={inviteStatus}
                    isOwner={Boolean(treeOptions.find((tree) => tree.id === activeTreeOwnerId)?.is_owner)}
                    onClose={() => setInviteOpen(false)}
                    onOverlayClick={closeTransientUi}
                    onInviteEmailChange={setInviteEmail}
                    onSubmit={inviteCollaborator}
                    onRemove={(id) => void removeCollaborator(id)}
                    onDisable={() => void disableCollaboration()}
                />
            )}
            </Presence>
            <Presence
                show={logoutConfirmOpen}
                className={presenceStyles.modal}
            >
            {logoutConfirmOpen && (
                <div className={ui.overlay} onClick={() => setLogoutConfirmOpen(false)}>
                    <div className={ui.deleteModal} role="dialog" aria-modal="true" aria-labelledby="logout-title" onClick={(event) => event.stopPropagation()}>
                        <div className={ui.modalHeader}>
                            <h2 className={ui.modalTitle} id="logout-title">Выйти из аккаунта?</h2>
                            <button className={ui.closeBtn} type="button" onClick={() => setLogoutConfirmOpen(false)} aria-label="Закрыть">
                                <X size={18} />
                            </button>
                        </div>
                        <div className={ui.deleteBody}>
                            <p>Вы действительно хотите завершить сеанс?</p>
                            <div className={ui.deleteActions}>
                                <button className={styles.btnSecondary} type="button" onClick={() => setLogoutConfirmOpen(false)}>
                                    Отмена
                                </button>
                                <button className={ui.deleteButton} type="button" onClick={confirmLogout}>
                                    Выйти
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            </Presence>
        </div>
    );
}

function ErrorToast({
    message,
    leaving,
    onDismiss,
}: {
    message: string;
    leaving: boolean;
    onDismiss: () => void;
}) {
    return (
        <div
            className={`${styles.errorToast} ${leaving ? styles.errorToastLeaving : ""}`}
            role="alert"
            aria-live="assertive"
        >
            <span>{message}</span>
            <button
                className={styles.errorToastClose}
                type="button"
                aria-label="Закрыть уведомление"
                onClick={onDismiss}
            >
                <X size={16} />
            </button>
        </div>
    );
}
