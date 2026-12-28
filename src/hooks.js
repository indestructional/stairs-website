import { useEffect, useRef } from 'react';

/** Столько после загрузки страница ещё может сдвинуться сама. */
const SETTLE_MS = 3000;
/** За один кадр человек так далеко не прокручивает. */
const JUMP_PX = 200;

/**
 * Окно поверх страницы: страница под ним не прокручивается, Escape закрывает,
 * Tab ходит внутри окна, после закрытия фокус возвращается на кнопку, которая его открыла.
 * Возвращённый ref ставится на само окно.
 */
export function useDialog(onClose) {
    const box = useRef(null);
    const close = useRef(onClose);
    useEffect(() => { close.current = onClose; });

    useEffect(() => {
        const opener = document.activeElement;
        const items = () => [...box.current.querySelectorAll('a[href], button')].filter((el) => el.offsetParent);
        const onKey = (event) => {
            if (event.key === 'Escape') close.current();
            if (event.key !== 'Tab') return;
            const list = items();
            if (!list.length) return;
            const edge = event.shiftKey ? list[0] : list[list.length - 1];
            if (box.current.contains(document.activeElement) && document.activeElement !== edge) return;
            event.preventDefault();
            (event.shiftKey ? list[list.length - 1] : list[0]).focus();
        };
        items()[0]?.focus({ preventScroll: true });
        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('keydown', onKey);
            document.body.style.overflow = '';
            opener?.focus?.({ preventScroll: true });
        };
    }, []);

    return box;
}

/** Листание пальцем: только явное движение вбок, прокрутка и щипок не считаются. */
export function useSwipe(onSwipe, enabled = true) {
    const start = useRef(null);
    return {
        onTouchStart: (event) => {
            const [touch] = event.touches;
            start.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
        },
        onTouchEnd: (event) => {
            const [touch] = event.changedTouches;
            if (!enabled || !start.current || !touch) return;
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
 * Иногда браузер докручивает к разделу сам уже после нас и промахивается, поэтому
 * первые секунды один раз поправляем резкий скачок. Плавное движение не трогаем:
 * так человек тянет полосу прокрутки.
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
        let last = 0;
        const go = () => {
            if (!touched.current) document.getElementById(id)?.scrollIntoView({ behavior: 'instant' });
            last = window.scrollY;
        };
        const onScroll = () => {
            const jumped = Math.abs(window.scrollY - last) > JUMP_PX;
            last = window.scrollY;
            if (!jumped) return;
            window.removeEventListener('scroll', onScroll);
            go();
        };
        go();
        document.fonts?.ready.then(go);
        window.addEventListener('scroll', onScroll, { passive: true });
        const timer = setTimeout(() => window.removeEventListener('scroll', onScroll), SETTLE_MS);
        return () => {
            clearTimeout(timer);
            window.removeEventListener('scroll', onScroll);
        };
    }, [galleryReady]);
}
