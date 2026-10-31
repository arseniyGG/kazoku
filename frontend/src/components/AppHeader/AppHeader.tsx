"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Moon, Sun, Trash2 } from "lucide-react";
import styles from "./AppHeader.module.css";
import { LineSettings } from "../../lib/line-settings";
import Presence from "../shared/Presence";
import presenceStyles from "../shared/Presence.module.css";

type TreeOption = {
    id: number;
    email: string;
    is_owner: boolean;
    is_selected?: boolean;
};

type AppHeaderProps = LineSettings & {
    authUserEmail: string;
    treeOptions: TreeOption[];
    activeTreeOwnerId: number | null;
    isDarkTheme: boolean;
    viewMenuOpen: boolean;
    onSwitchTree: (ownerId: number) => void;
    onExportGedcom: () => void;
    onImportGedcom: (event: React.ChangeEvent<HTMLInputElement>) => void;
    onClearTree: () => void;
    onOpenCollaboration: () => void;
    onToggleViewMenu: () => void;
    onToggleTheme: () => void;
    onLogout: () => void;
    onSpouseLineColorChange: (value: string) => void;
    onParentLineColorChange: (value: string) => void;
    onSpouseLineStyleChange: (value: LineSettings["spouseLineStyle"]) => void;
    onParentLineStyleChange: (value: LineSettings["parentLineStyle"]) => void;
    onSpouseLineWidthChange: (value: number) => void;
    onParentLineWidthChange: (value: number) => void;
};

export default function AppHeader({
    authUserEmail,
    treeOptions,
    activeTreeOwnerId,
    isDarkTheme,
    viewMenuOpen,
    spouseLineColor,
    parentLineColor,
    spouseLineStyle,
    parentLineStyle,
    spouseLineWidth,
    parentLineWidth,
    onSwitchTree,
    onExportGedcom,
    onImportGedcom,
    onClearTree,
    onOpenCollaboration,
    onToggleViewMenu,
    onToggleTheme,
    onLogout,
    onSpouseLineColorChange,
    onParentLineColorChange,
    onSpouseLineStyleChange,
    onParentLineStyleChange,
    onSpouseLineWidthChange,
    onParentLineWidthChange,
}: AppHeaderProps) {
    const gedcomInputRef = useRef<HTMLInputElement | null>(null);
    const treeMenuRef = useRef<HTMLDivElement | null>(null);
    const [treeMenuOpen, setTreeMenuOpen] = useState(false);

    useEffect(() => {
        const closeOnOutsideClick = (event: PointerEvent) => {
            if (!treeMenuRef.current?.contains(event.target as Node)) {
                setTreeMenuOpen(false);
                if (viewMenuOpen) onToggleViewMenu();
            }
        };
        document.addEventListener("pointerdown", closeOnOutsideClick);
        return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
    }, [onToggleViewMenu, viewMenuOpen]);

    const toggleTreeMenu = () => {
        setTreeMenuOpen((open) => !open);
        if (treeMenuOpen && viewMenuOpen) onToggleViewMenu();
    };

    return (
        <header className={styles.header} onClick={(event) => event.stopPropagation()}>
            <div className={styles.logo}>
                <span className={styles.logoText}>家族</span>
            </div>
            <div className={styles.headerActions}>
                <span className={styles.userEmail}>{authUserEmail}</span>
                {treeOptions.length > 1 && (
                    <nav className={styles.treeTabs} aria-label="Доступные деревья">
                        {treeOptions.map((tree) => (
                            <button
                                key={tree.id}
                                className={tree.id === activeTreeOwnerId ? styles.treeTabActive : styles.treeTab}
                                type="button"
                                onClick={() => onSwitchTree(tree.id)}
                            >
                                {tree.is_owner ? "Моё дерево" : `Дерево ${tree.email}`}
                            </button>
                        ))}
                    </nav>
                )}
                <div className={styles.viewMenuWrap} ref={treeMenuRef}>
                    <button className={styles.btnSecondary} type="button" onClick={toggleTreeMenu} aria-expanded={treeMenuOpen}>
                        Дерево
                        <ChevronDown size={15} />
                    </button>
                    <Presence
                        show={treeMenuOpen}
                        className={presenceStyles.dropMenu}
                    >
                    {treeMenuOpen && (
                        <div className={styles.treeMenu} role="menu" aria-label="Действия с деревом">
                            <input
                                ref={gedcomInputRef}
                                className={styles.hiddenInput}
                                type="file"
                                accept=".ged,.gedcom"
                                onChange={(event) => {
                                    onImportGedcom(event);
                                    setTreeMenuOpen(false);
                                }}
                            />
                            <button className={styles.treeMenuItem} type="button" onClick={() => { onExportGedcom(); setTreeMenuOpen(false); }}>
                                Экспорт GEDCOM
                            </button>
                            <button className={styles.treeMenuItem} type="button" onClick={() => gedcomInputRef.current?.click()}>
                                Импорт GEDCOM
                            </button>
                            <button className={styles.treeMenuItem} type="button" onClick={() => onToggleViewMenu()} aria-expanded={viewMenuOpen}>
                                Вид и линии
                            </button>
                            <Presence
                                show={viewMenuOpen}
                                className={presenceStyles.inline}
                            >
                            {viewMenuOpen && (
                                <div className={styles.viewMenuSettings}>
                            <strong>Связь супругов</strong>
                            <label className={styles.viewField}>Цвет
                                <input type="color" value={spouseLineColor} onChange={(event) => onSpouseLineColorChange(event.target.value)} />
                            </label>
                            <label className={styles.viewField}>Линия
                                <select value={spouseLineStyle} onChange={(event) => onSpouseLineStyleChange(event.target.value as LineSettings["spouseLineStyle"])}>
                                    <option value="solid">Сплошная</option>
                                    <option value="dashed">Пунктирная</option>
                                </select>
                            </label>
                            <label className={styles.viewField}>Толщина: {spouseLineWidth}px
                                <input type="range" min="1" max="6" step="0.5" value={spouseLineWidth} onChange={(event) => onSpouseLineWidthChange(Number(event.target.value))} />
                            </label>
                            <strong>Связь с детьми</strong>
                            <label className={styles.viewField}>Цвет
                                <input type="color" value={parentLineColor} onChange={(event) => onParentLineColorChange(event.target.value)} />
                            </label>
                            <label className={styles.viewField}>Линия
                                <select value={parentLineStyle} onChange={(event) => onParentLineStyleChange(event.target.value as LineSettings["parentLineStyle"])}>
                                    <option value="solid">Сплошная</option>
                                    <option value="dashed">Пунктирная</option>
                                </select>
                            </label>
                            <label className={styles.viewField}>Толщина: {parentLineWidth}px
                                <input type="range" min="1" max="6" step="0.5" value={parentLineWidth} onChange={(event) => onParentLineWidthChange(Number(event.target.value))} />
                            </label>
                                </div>
                            )}
                            </Presence>
                            <button
                                className={styles.treeMenuItem}
                                type="button"
                                onClick={() => {
                                    onOpenCollaboration();
                                    setTreeMenuOpen(false);
                                }}
                            >
                                Совместная работа
                            </button>
                            <button className={`${styles.treeMenuItem} ${styles.treeMenuDanger}`} type="button" onClick={() => { onClearTree(); setTreeMenuOpen(false); }}>
                                <Trash2 size={15} />
                                Очистить дерево
                            </button>
                        </div>
                    )}
                    </Presence>
                </div>
                <button className={styles.themeToggle} type="button" title={isDarkTheme ? "Включить светлую тему" : "Включить тёмную тему"} aria-label={isDarkTheme ? "Включить светлую тему" : "Включить тёмную тему"} onClick={onToggleTheme}>
                    {isDarkTheme ? <Sun size={17} /> : <Moon size={17} />}
                </button>
                <button className={styles.btnSecondary} type="button" onClick={onLogout}>Выйти</button>
            </div>
        </header>
    );
}
