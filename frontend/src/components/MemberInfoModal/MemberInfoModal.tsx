"use client";

import Image from "next/image";
import { Calendar, FileText, Link2, User, X } from "lucide-react";
import { normalizeUrl } from "../../lib/api";
import { MemberData } from "../../lib/family-layout";
import styles from "./MemberInfoModal.module.css";
import ui from "../shared/Modal.module.css";

type MemberInfoModalProps = {
    member: MemberData;
    connections: Array<{ role: string; member: MemberData }>;
    onClose: () => void;
    onOverlayClick: () => void;
};

export default function MemberInfoModal({
    member,
    connections,
    onClose,
    onOverlayClick,
}: MemberInfoModalProps) {
    const photoSrc = normalizeUrl(member.photo_url);
    const isMale = member.gender === "male";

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
                        {photoSrc ? (
                            <Image src={photoSrc} alt="" width={80} height={80} unoptimized className={styles.viewPhoto}
                                onError={(event) => { event.currentTarget.style.display = "none"; }} />
                        ) : (
                            <div className={`${styles.viewAvatar} ${isMale ? styles.viewAvatarMale : styles.viewAvatarFemale}`}>
                                <User size={36} />
                            </div>
                        )}
                        <div>
                            <h3 className={styles.viewName}>{member.label}</h3>
                            <div className={styles.viewMeta}>
                                <Calendar size={14} />
                                <span>Дата рождения: {member.birth_date || "Не указана"}</span>
                            </div>
                        </div>
                    </div>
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
