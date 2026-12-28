import { useEffect, useRef } from 'react';

/** Листание пальцем: только явное движение вбок, прокрутка и щипок не считаются. */
export function useSwipe(onSwipe) {
    const start = useRef(null);
    return {
        onTouchStart: (event) => {
            const [touch] = event.touches;
            start.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
        },
        onTouchEnd: (event) => {
            const [touch] = event.changedTouches;
            if (!start.current || !touch) return;
            const dx = touch.clientX - start.current.x;
            const dy = touch.clientY - start.current.y;
            start.current = null;
            if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) onSwipe(dx < 0 ? 1 : -1);
        },
    };
}

/**
 * Открывает страницу на разделе из адреса (`/#prices`).
 * Сам браузер этого не сделает: React заменяет готовую разметку, и прокрутка
 * сбрасывается, а галерея загружается позже и сдвигает всё, что ниже.
 * Как только человек сам тронул страницу, больше её не двигаем.
 */
export function useHashScroll(galleryReady) {
    const touched = useRef(false);

    useEffect(() => {
        const [entry] = performance.getEntriesByType?.('navigation') ?? [];
        if (entry && entry.type !== 'navigate') touched.current = true; // «назад» и обновление: место помнит браузер
        const stop = () => { touched.current = true; };
        const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
        events.forEach((name) => window.addEventListener(name, stop, { passive: true }));
        return () => events.forEach((name) => window.removeEventListener(name, stop));
    }, []);

    useEffect(() => {
        const id = window.location.hash.slice(1);
        if (!id) return;
        const go = () => {
            if (!touched.current) document.getElementById(id)?.scrollIntoView({ behavior: 'instant' });
        };
        go();
        if (galleryReady) document.fonts?.ready.then(go);
    }, [galleryReady]);
}
