"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { Calendar, Camera, FileText, Link2, User, X } from "lucide-react";
import { normalizeUrl } from "../../lib/api";
import { MemberData } from "../../lib/family-layout";
import styles from "./MemberInfoModal.module.css";
import ui from "../shared/Modal.module.css";

type MemberInfoModalProps = {
    member: MemberData;
    connections: Array<{ role: string; member: MemberData }>;
    onClose: () => void;
    onOverlayClick: () => void;
    onPhotoChange: (file: File) => Promise<void>;
};

export default function MemberInfoModal({
    member,
    connections,
    onClose,
    onOverlayClick,
    onPhotoChange,
}: MemberInfoModalProps) {
    const photoSrc = normalizeUrl(member.photo_url);
    const isMale = member.gender === "male";
    const photoInputRef = useRef<HTMLInputElement | null>(null);
    const [photoBusy, setPhotoBusy] = useState(false);
    const [photoError, setPhotoError] = useState("");

    const handlePhotoChange = async (file: File | undefined) => {
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            setPhotoError("Выберите файл изображения.");
            return;
        }

        setPhotoBusy(true);
        setPhotoError("");
        try {
            await onPhotoChange(file);
        } catch (error) {
            setPhotoError(
                error instanceof Error
                    ? error.message
                    : "Не удалось изменить фотографию.",
            );
        } finally {
            setPhotoBusy(false);
            if (photoInputRef.current) photoInputRef.current.value = "";
        }
    };

    return (
        <div className={ui.overlay} onClick={onOverlayClick}>
            <div className={ui.modal} onClick={(event) => event.stopPropagation()}>
                <div className={ui.modalHeader}>
                    <h2 className={ui.modalTitle}>Карточка родственника</h2>
                    <button className={ui.closeBtn} onClick={onClose}>
                        <X size={18} />
                    </button>
                </div>
                <div className={styles.viewCardBody}>
                    <div className={styles.viewRow}>
                        <div className={styles.photoControl}>
                            <input
                                ref={photoInputRef}
                                type="file"
                                accept="image/*"
                                className={styles.hiddenPhotoInput}
                                aria-label="Выбрать новую фотографию"
                                onChange={(event) => void handlePhotoChange(event.target.files?.[0])}
                            />
                            <button
                                className={styles.photoButton}
                                type="button"
                                disabled={photoBusy}
                                onClick={() => photoInputRef.current?.click()}
                                aria-label={photoBusy ? "Загрузка фотографии" : "Изменить фотографию"}
                                title="Нажмите, чтобы изменить фотографию"
                            >
                                {photoSrc ? (
                                    <Image
                                        src={photoSrc}
                                        alt=""
                                        width={80}
                                        height={80}
                                        unoptimized
                                        className={styles.viewPhoto}
                                        onError={(event) => { event.currentTarget.style.display = "none"; }}
                                    />
                                ) : (
                                    <span className={`${styles.viewAvatar} ${isMale ? styles.viewAvatarMale : styles.viewAvatarFemale}`}>
                                        <User size={36} />
                                    </span>
                                )}
                                <span className={styles.photoOverlay} aria-hidden="true">
                                    <Camera size={19} />
                                </span>
                            </button>
                        </div>
                        <div>
                            <h3 className={styles.viewName}>{member.label}</h3>
                            <div className={styles.viewMeta}>
                                <Calendar size={14} />
                                <span>Дата рождения: {member.birth_date || "Не указана"}</span>
                            </div>
                            <div className={styles.viewMeta}>
                                <span>
                                    Статус: {member.is_alive === false ? "умер(ла)" : "жив(а)"}
                                </span>
                            </div>
                            {member.is_alive === false && (
                                <div className={styles.viewMeta}>
                                    <span>Дата смерти: {member.death_date || "не указана"}</span>
                                </div>
                            )}
                        </div>
                    </div>
                    {photoError && (
                        <p className={styles.photoError} role="alert">{photoError}</p>
                    )}
                    <div>
                        <div className={ui.viewSectionTitle}>
                            <FileText size={14} />
                            <span>Биография / Описание</span>
                        </div>
                        <p className={styles.viewBio}>{member.biography || "Описание отсутствует."}</p>
                    </div>
                    <div>
                        <div className={ui.viewSectionTitle}>
                            <Link2 size={14} />
                            <span>Связи</span>
                        </div>
                        {connections.length ? (
                            <ul className={styles.viewConnections}>
                                {connections.map(({ role, member: connectedMember }) => (
                                    <li key={`${role}-${connectedMember.id}`}>
                                        <span>{role}:</span> {connectedMember.label}
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className={styles.viewBio}>Связи не указаны.</p>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
