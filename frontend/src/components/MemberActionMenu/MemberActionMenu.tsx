"use client";

import { useEffect, useRef } from "react";
import { MemberData } from "../../lib/family-layout";
import Presence from "../shared/Presence";
import presenceStyles from "../shared/Presence.module.css";
import styles from "./MemberActionMenu.module.css";

type RelativeRole = "отец" | "мать" | "брат" | "сестра" | "сын" | "дочь" | "жена" | "муж";

type MemberActionMenuProps = {
    member: MemberData;
    existingParentGenders: MemberData["gender"][];
    position: { x: number; y: number };
    relativeMenuOpen: boolean;
    onToggleRelativeMenu: () => void;
    onOpenRelativeForm: (role: RelativeRole) => void;
    onInfo: () => void;
    onEdit: () => void;
    onDelete: () => void;
    onClose: () => void;
};

const relativeRoles = [
    ["отец", "Отец"],
    ["мать", "Мать"],
    ["брат", "Брат"],
    ["сестра", "Сестра"],
    ["сын", "Сын"],
    ["дочь", "Дочь"],
    ["жена", "Жена"],
    ["муж", "Муж"],
] as const;

export default function MemberActionMenu({
    member,
    existingParentGenders,
    position,
    relativeMenuOpen,
    onToggleRelativeMenu,
    onOpenRelativeForm,
    onInfo,
    onEdit,
    onDelete,
    onClose,
}: MemberActionMenuProps) {
    const menuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const closeOnOutsidePointer = (event: PointerEvent) => {
            if (!menuRef.current?.contains(event.target as Node)) onClose();
        };
        document.addEventListener("pointerdown", closeOnOutsidePointer);
        return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
    }, [onClose]);

    const visibleRoles = relativeRoles.filter(([role]) =>
        (role !== "отец" || !existingParentGenders.includes("male")) &&
        (role !== "мать" || !existingParentGenders.includes("female")) &&
        (role !== "жена" && role !== "муж" ||
            (member.gender === "male" ? role === "жена" : role === "муж")),
    );
    const availableParentRoleCount = visibleRoles.filter(
        ([role]) => role === "отец" || role === "мать",
    ).length;

    return (
        <div
            ref={menuRef}
            className={styles.actionMenu}
            role="menu"
            aria-label={`Действия для ${member.label}`}
            style={{ left: position.x, top: position.y }}
            onClick={(event) => event.stopPropagation()}
        >
            <div className={styles.actionMenuTitle}>{member.label}</div>
            <button className={styles.actionMenuItem} type="button" onClick={onToggleRelativeMenu}>
                Добавить родственника
            </button>
            <Presence
                show={relativeMenuOpen}
                className={presenceStyles.inline}
            >
            {relativeMenuOpen && (
                <div className={styles.actionMenuRoles} role="group" aria-label="Роль родственника">
                    <span className={styles.actionMenuSubmenuTitle}>Роль родственника</span>
                    {visibleRoles.map(([role, label]) => (
                            <button
                                key={role}
                                className={`${styles.actionMenuRole} ${
                                    role === "жена" || role === "муж"
                                        ? styles.actionMenuSpouseRole
                                        : (role === "отец" || role === "мать") && availableParentRoleCount === 1
                                            ? styles.actionMenuSingleParentRole
                                            : ""
                                }`}
                                type="button"
                                onClick={() => onOpenRelativeForm(role)}
                            >
                                {label}
                            </button>
                    ))}
                </div>
            )}
            </Presence>
            <button className={styles.actionMenuItem} type="button" onClick={onInfo}>Информация</button>
            <button className={styles.actionMenuItem} type="button" onClick={onEdit}>Редактировать</button>
            <button className={`${styles.actionMenuItem} ${styles.actionMenuDanger}`} type="button" onClick={onDelete}>Удалить</button>
        </div>
    );
}
