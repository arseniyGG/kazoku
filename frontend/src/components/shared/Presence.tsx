"use client";

import { ReactNode, useEffect, useState } from "react";
import styles from "./Presence.module.css";

const TRANSITION_DURATION = 180;

type PresenceProps = {
    show: boolean;
    className: string;
    children: ReactNode;
};

export default function Presence({ show, className, children }: PresenceProps) {
    const [isMounted, setIsMounted] = useState(show);
    const [isVisible, setIsVisible] = useState(false);
    const [wasShown, setWasShown] = useState(show);
    const [retainedChildren, setRetainedChildren] = useState(children);

    if (show && !wasShown) {
        setWasShown(true);
        setIsMounted(true);
        setRetainedChildren(children);
    }

    useEffect(() => {
        let frameId: number | undefined;
        let timeoutId: number | undefined;

        if (show) {
            frameId = window.requestAnimationFrame(() => setIsVisible(true));
        } else {
            frameId = window.requestAnimationFrame(() => setIsVisible(false));
            timeoutId = window.setTimeout(
                () => {
                    setIsMounted(false);
                    setWasShown(false);
                },
                TRANSITION_DURATION,
            );
        }

        return () => {
            if (frameId !== undefined) window.cancelAnimationFrame(frameId);
            if (timeoutId !== undefined) window.clearTimeout(timeoutId);
        };
    }, [show]);

    if (!isMounted) return null;

    return (
        <div
            className={`${styles.presence} ${className} ${isVisible ? styles.visible : ""}`}
            aria-hidden={!isVisible}
            inert={!isVisible}
        >
            {show ? children : retainedChildren}
        </div>
    );
}
