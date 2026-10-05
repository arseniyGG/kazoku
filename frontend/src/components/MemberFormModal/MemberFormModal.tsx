"use client";

import { useMemo, useState } from "react";
import { AlertCircle, X } from "lucide-react";
import { MemberData } from "../../lib/family-layout";
import styles from "./MemberFormModal.module.css";
import ui from "../shared/Modal.module.css";

type MemberFormModalProps = {
    editingMemberId: string | null;
    relativeRole: string | null;
    relativeTargetId: string;
    members: MemberData[];
    selectedExistingMemberId: string;
    validationError: string;
    newSurname: string;
    newName: string;
    newPatronymic: string;
    newGender: "male" | "female";
    dateType: "exact" | "year";
    exactDate: string;
    yearDate: string;
    biography: string;
    onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
    onSelectExistingMember: (memberId: string) => void;
    onExistingMemberChange: (memberId: string) => void;
    onClose: () => void;
    onSurnameChange: (value: string) => void;
    onNameChange: (value: string) => void;
    onPatronymicChange: (value: string) => void;
    onGenderChange: (value: "male" | "female") => void;
    onDateTypeChange: (value: "exact" | "year") => void;
    onExactDateChange: (value: string) => void;
    onYearDateChange: (value: string) => void;
    onBiographyChange: (value: string) => void;
    onPhotoChange: (file: File | null) => void;
    onOverlayClick: () => void;
};

export default function MemberFormModal(props: MemberFormModalProps) {
    const {
        editingMemberId, relativeRole, validationError, newSurname, newName, newPatronymic,
        relativeTargetId, members, selectedExistingMemberId, newGender, dateType, exactDate, yearDate, biography,
        onSubmit, onSelectExistingMember, onExistingMemberChange, onClose,
        onSurnameChange, onNameChange, onPatronymicChange, onGenderChange, onDateTypeChange,
        onExactDateChange, onYearDateChange, onBiographyChange, onPhotoChange, onOverlayClick,
    } = props;
    const [activeTab, setActiveTab] = useState<"create" | "list">("create");
    const [search, setSearch] = useState("");
    const spouseGender =
        relativeRole === "жена" ? "female" :
        relativeRole === "муж" ? "male" :
        null;
    const eligibleMembers = useMemo(
        () =>
            members.filter(
                (member) =>
                    member.id !== relativeTargetId &&
                    (!spouseGender || member.gender === spouseGender),
            ),
        [members, relativeTargetId, spouseGender],
    );
    const availableMembers = useMemo(
        () =>
            eligibleMembers
                .filter((member) =>
                    member.label.toLocaleLowerCase("ru").includes(search.trim().toLocaleLowerCase("ru")),
                )
                .sort((left, right) =>
                    left.label.localeCompare(right.label, "ru"),
                ),
        [eligibleMembers, search],
    );
    return (
        <div className={ui.overlay} onClick={onOverlayClick}>
            <div className={ui.modal} onClick={(event) => event.stopPropagation()}>
                <div className={ui.modalHeader}>
                    <h2 className={ui.modalTitle}>{editingMemberId ? "Редактирование родственника" : relativeRole ? "Добавление родственника" : "Добавление родственника"}</h2>
                    <button className={ui.closeBtn} onClick={onClose}><X size={18} /></button>
                </div>
                <div className={ui.modalBody}>
                    {validationError && <div className={ui.error}><AlertCircle size={16} style={{ flexShrink: 0 }} /><span>{validationError}</span></div>}
                    {!editingMemberId && relativeRole && (
                        <div className={styles.tabs} role="tablist" aria-label="Способ добавления родственника">
                            <button
                                type="button"
                                role="tab"
                                aria-selected={activeTab === "create"}
                                className={activeTab === "create" ? styles.tabActive : styles.tab}
                                onClick={() => setActiveTab("create")}
                            >
                                Новый человек
                            </button>
                            <button
                                type="button"
                                role="tab"
                                aria-selected={activeTab === "list"}
                                className={activeTab === "list" ? styles.tabActive : styles.tab}
                                onClick={() => setActiveTab("list")}
                            >
                                Список родственников
                            </button>
                        </div>
                    )}
                    {!editingMemberId && relativeRole && activeTab === "list" ? (
                        <div className={styles.memberPicker}>
                            <div className={ui.field}>
                                <label className={ui.label} htmlFor="relative-member-search">Найти человека в дереве</label>
                                <input
                                    id="relative-member-search"
                                    type="search"
                                    value={search}
                                    onChange={(event) => setSearch(event.target.value)}
                                    placeholder="Введите имя или фамилию"
                                    className={ui.input}
                                />
                            </div>
                            <div className={styles.memberPickerList} role="listbox" aria-label="Список родственников">
                                {availableMembers.length > 0 ? availableMembers.map((member) => (
                                    <button
                                        key={member.id}
                                        type="button"
                                        role="option"
                                        aria-selected={selectedExistingMemberId === member.id}
                                        className={`${styles.memberPickerItem} ${selectedExistingMemberId === member.id ? styles.memberPickerItemActive : ""}`}
                                        onClick={() => onExistingMemberChange(member.id)}
                                    >
                                        <span>{member.label}</span>
                                        <span className={styles.memberPickerMeta}>
                                            {member.birth_date || "Дата рождения не указана"}
                                        </span>
                                    </button>
                                )) : (
                                    <p className={styles.memberPickerEmpty}>
                                        {spouseGender
                                            ? "В дереве пока нет других людей подходящего пола."
                                            : members.length <= 1
                                            ? "В дереве пока нет других людей."
                                            : "Ничего не найдено."}
                                    </p>
                                )}
                            </div>
                            <button
                                type="button"
                                className={styles.submitBtn}
                                disabled={!selectedExistingMemberId}
                                onClick={() => selectedExistingMemberId && onSelectExistingMember(selectedExistingMemberId)}
                            >
                                Добавить выбранного родственника
                            </button>
                        </div>
                    ) : (
                    <form onSubmit={onSubmit}>
                            <div className={ui.field}><label className={ui.label}>Фамилия (необязательно)</label><input type="text" placeholder="Иванов" value={newSurname} onChange={(event) => onSurnameChange(event.target.value)} className={ui.input} /></div>
                            <div className={ui.field}><label className={ui.label}>Имя</label><input type="text" required placeholder="Иван" value={newName} onChange={(event) => onNameChange(event.target.value)} className={ui.input} /></div>
                            <div className={ui.field}><label className={ui.label}>Отчество (необязательно)</label><input type="text" placeholder="Иванович" value={newPatronymic} onChange={(event) => onPatronymicChange(event.target.value)} className={ui.input} /></div>
                        {!editingMemberId && <>
                            <div className={ui.field}><label className={ui.label}>Биологический пол</label><div className={styles.genderGrid}>
                                <button type="button" disabled={spouseGender === "female"} onClick={() => onGenderChange("male")} className={newGender === "male" ? styles.genderBtnMaleActive : styles.genderBtnMale}>Мужской</button>
                                <button type="button" disabled={spouseGender === "male"} onClick={() => onGenderChange("female")} className={newGender === "female" ? styles.genderBtnFemaleActive : styles.genderBtnFemale}>Женский</button>
                            </div></div>
                            <div className={ui.field}><label className={ui.label}>Формат даты рождения (необязательно)</label><div className={styles.radioRow}>
                                <label className={styles.radioLabel}><input type="radio" checked={dateType === "exact"} onChange={() => onDateTypeChange("exact")} /> Точная дата</label>
                                <label className={styles.radioLabel}><input type="radio" checked={dateType === "year"} onChange={() => onDateTypeChange("year")} /> Только год</label>
                            </div>{dateType === "exact" ? <input type="date" value={exactDate} onChange={(event) => onExactDateChange(event.target.value)} className={ui.input} /> : <input type="text" placeholder="Пример: 1945" value={yearDate} onChange={(event) => onYearDateChange(event.target.value.replace(/\D/g, ""))} className={ui.input} />}</div>
                        </>}
                        <div className={ui.field}><label className={ui.label}>Краткое описание / Биография</label><textarea rows={3} placeholder="Любые важные факты, профессия, место рождения (до 500 символов)..." value={biography} onChange={(event) => onBiographyChange(event.target.value)} maxLength={500} className={ui.textarea} /></div>
                        <div className={ui.field}><label className={ui.label}>Фотография профиля</label><input type="file" accept="image/*" onChange={(event) => onPhotoChange(event.target.files?.[0] || null)} className={styles.fileInput} /></div>
                        <button type="submit" className={styles.submitBtn}>{editingMemberId ? "Сохранить изменения" : "Сохранить родственника"}</button>
                    </form>
                    )}
                </div>
            </div>
        </div>
    );
}
