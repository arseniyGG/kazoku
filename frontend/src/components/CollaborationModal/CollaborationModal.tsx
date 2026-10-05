"use client";

import { X } from "lucide-react";
import styles from "./CollaborationModal.module.css";
import ui from "../shared/Modal.module.css";

type Collaborator = { id: number; email: string; role: "owner" | "editor" };
type CollaborationModalProps = {
    collaborators: Collaborator[];
    inviteEmail: string;
    inviteError: string;
    inviteStatus: string;
    isOwner: boolean;
    onClose: () => void;
    onOverlayClick: () => void;
    onInviteEmailChange: (value: string) => void;
    onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
    onRemove: (id: number) => void;
    onDisable: () => void;
};

export default function CollaborationModal({ collaborators, inviteEmail, inviteError, inviteStatus, isOwner, onClose, onOverlayClick, onInviteEmailChange, onSubmit, onRemove, onDisable }: CollaborationModalProps) {
    return <div className={ui.overlay} onClick={onOverlayClick}>
        <div className={ui.modalSmall} role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className={ui.modalHeader}><h2 className={ui.modalTitle}>Совместная работа</h2><button className={ui.closeBtn} type="button" onClick={onClose}><X size={18} /></button></div>
            <form className={ui.modalBody} onSubmit={onSubmit}>
                <p className={ui.profileMeta}>Пригласите уже зарегистрированного пользователя по email. Он сможет редактировать это дерево одновременно с вами.</p>
                {inviteError && <div className={ui.error}>{inviteError}</div>}
                {inviteStatus && <div className={styles.success}>{inviteStatus}</div>}
                <div className={styles.collaboratorList}><div className={ui.viewSectionTitle}>Участники дерева</div>{collaborators.map((collaborator) => <div className={styles.collaboratorRow} key={`${collaborator.role}-${collaborator.id}`}><span>{collaborator.email}<small className={ui.profileMeta}> ({collaborator.role === "owner" ? "владелец" : "редактор"})</small></span>{collaborator.role === "editor" && <button className={ui.deleteButton} type="button" onClick={() => onRemove(collaborator.id)}>Отключить</button>}</div>)}</div>
                <label className={ui.field}><span className={ui.label}>Email участника</span><input className={ui.input} type="email" value={inviteEmail} onChange={(event) => onInviteEmailChange(event.target.value)} required /></label>
                <div className={styles.collaborationActions}>
                    <button className={ui.btnPrimary} type="submit">Предоставить доступ</button>
                    {isOwner && <button className={ui.deleteButton} type="button" onClick={onDisable}>Отключить совместную работу</button>}
                </div>
            </form>
        </div>
    </div>;
}
