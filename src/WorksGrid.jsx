import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import dimensions from 'virtual:gallery-dimensions';
import MoreWorksButton from './components/MoreWorksButton.jsx';
import { useSwipe } from './hooks.js';

/**
 * Сетка работ с каруселью в карточке и полноэкранным просмотром.
 *
 * Раньше это жило внутри блока работ на главной и было завязано на его
 * состояние, поэтому на внутренних страницах пришлось ставить простые
 * картинки-ссылки. Теперь блок общий: и главная, и статьи показывают
 * работы одинаково - карточку можно листать и открывать целиком.
 */

/** Падежи пород: автоматическое склонение врёт на ясене и сосне. */
const GENITIVE = {
    'Дуб': 'дуба',
    'Бук': 'бука',
    'Ясень': 'ясеня',
    'Сосна': 'сосны',
    'Лиственница': 'лиственницы',
};

/**
 * Названия типов в разметке - это варианты выбора, а не текст для сайта:
 * «Перила или ограждение отдельно» в подписи читается странно. Здесь они
 * переводятся в человеческие формулировки.
 */
const TYPE_NAME = {
    'Лестница на второй этаж': 'Деревянная лестница на второй этаж',
    'Лестница на бетонном основании': 'Отделка бетонной лестницы деревом',
    'Лестница на металлокаркасе': 'Деревянные ступени на металлокаркасе',
    'Поворотная с забежными ступенями': 'Поворотная лестница с забежными ступенями',
    'Перила или ограждение отдельно': 'Деревянные перила и ограждение',
    'Беседка': 'Беседка из дерева',
    'Терраса или настил': 'Терраса из дерева',
    'Арка или портал': 'Деревянная арка',
    'Мебель из массива': 'Мебель из массива дерева',
};

/**
 * Осмысленная подпись вместо «Работа 3 фото 2» - её читают и люди, и
 * поиск по картинкам. Запасное слово зависит от раздела: в столярных
 * работах лежат не лестницы, и называть колодец лестницей нельзя.
 */
export function describe(pub, fallback = 'Деревянная лестница') {
    const named = TYPE_NAME[pub.type];
    const head = named ?? (pub.type && pub.type !== 'Другое' ? pub.type : fallback);
    const material = GENITIVE[pub.material];
    const parts = [head];
    if (material) parts.push(`из ${material}`);
    parts.push('на заказ в Краснодаре');
    return parts.join(' ');
}

const src = (path) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;

function WorkCarousel({ pub, onOpen, fallback }) {
    const [idx, setIdx] = useState(0);
    const photo = pub.images[idx];
    const move = (delta) => setIdx((prev) => (prev + delta + pub.images.length) % pub.images.length);
    const swipe = useSwipe(move);

    return (
        <div
            {...swipe}
            className="group relative aspect-[3/4] bg-primary/5 rounded-2xl md:rounded-3xl overflow-hidden border border-primary/5 shadow-sm hover:shadow-md transition-all duration-500"
        >
            <img
                src={src(photo)}
                {...dimensions[photo]}
                alt={describe(pub, fallback)}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
            />
            <button
                type="button"
                data-testid="open-work"
                aria-label={`Открыть во весь экран: ${describe(pub, fallback)}`}
                onClick={onOpen}
                className="absolute inset-0 w-full h-full cursor-pointer bg-black/0 group-hover:bg-black/10 transition-colors"
            />

            {pub.images.length > 1 && (
                <>
                    <div className="absolute top-4 right-4 bg-black/40 p-2 rounded-full text-white opacity-0 group-hover:opacity-100 transition-opacity backdrop-blur-sm pointer-events-none z-10">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>
                    </div>

                    <div className="absolute inset-x-0 bottom-4 flex justify-center gap-1.5 z-10 pointer-events-none">
                        {pub.images.slice(0, 7).map((_, i) => (
                            <div key={i} className={`w-1.5 h-1.5 rounded-full transition-all duration-300 ${i === Math.min(idx, 6) ? 'bg-white scale-125' : 'bg-white/40 shadow-sm'}`} />
                        ))}
                    </div>

                    <button
                        type="button"
                        aria-label="Предыдущее фото"
                        onClick={() => move(-1)}
                        className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/10 backdrop-blur-md text-white hidden [@media(hover:hover)]:flex opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity items-center justify-center hover:bg-white/20"
                    >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
                    </button>
                    <button
                        type="button"
                        aria-label="Следующее фото"
                        onClick={() => move(1)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/10 backdrop-blur-md text-white hidden [@media(hover:hover)]:flex opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity items-center justify-center hover:bg-white/20"
                    >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6" /></svg>
                    </button>
                </>
            )}
        </div>
    );
}

function Lightbox({ pub, onClose, fallback }) {
    const [idx, setIdx] = useState(0);
    const photo = pub.images[idx];
    const move = (delta) => setIdx((prev) => (prev + delta + pub.images.length) % pub.images.length);

    const swipe = useSwipe(move);

    useEffect(() => {
        const onKey = (event) => {
            if (event.key === 'Escape') onClose();
            if (event.key === 'ArrowRight') move(1);
            if (event.key === 'ArrowLeft') move(-1);
        };
        window.addEventListener('keydown', onKey);
        document.body.style.overflow = 'hidden';
        return () => {
            window.removeEventListener('keydown', onKey);
            document.body.style.overflow = '';
        };
    });

    return createPortal(
        <div
            className="fixed inset-0 z-[1000] bg-black/95 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={describe(pub, fallback)}
            onClick={onClose}
            {...swipe}
        >
            <button
                type="button"
                aria-label="Закрыть"
                className="absolute top-4 right-4 text-white p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors z-20"
                onClick={onClose}
            >
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
            </button>

            <div className="relative w-full h-full max-w-6xl max-h-[90vh] flex flex-col items-center justify-center gap-4" onClick={(e) => e.stopPropagation()}>
                <img
                    src={src(photo)}
                    {...dimensions[photo]}
                    alt={describe(pub, fallback)}
                    className="w-auto h-auto max-w-full max-h-[80vh] object-contain rounded-lg shadow-lg select-none"
                />

                <div className="text-center text-white/80 text-sm px-4">
                    <span>{describe(pub, fallback)}</span>
                    {pub.note && <span className="block text-white/60 mt-1">{pub.note}</span>}
                    {pub.images.length > 1 && <span className="block text-white/40 mt-1">{idx + 1} из {pub.images.length}</span>}
                </div>

                {pub.images.length > 1 && (
                    <>
                        <button
                            type="button"
                            aria-label="Предыдущее фото"
                            className="absolute left-4 top-1/2 -translate-y-1/2 text-white p-3 rounded-full bg-white/10 hover:bg-white/20 transition-colors"
                            onClick={() => move(-1)}
                        >
                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
                        </button>
                        <button
                            type="button"
                            aria-label="Следующее фото"
                            className="absolute right-4 top-1/2 -translate-y-1/2 text-white p-3 rounded-full bg-white/10 hover:bg-white/20 transition-colors"
                            onClick={() => move(1)}
                        >
                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6" /></svg>
                        </button>
                    </>
                )}
            </div>
        </div>,
        document.body,
    );
}

export default function WorksGrid({ items, title, subtitle, initial = 12, id, moreHref, fallback = 'Деревянная лестница' }) {
    const [visible, setVisible] = useState(initial);
    const [openIdx, setOpenIdx] = useState(null);

    if (!items?.length) return null;

    return (
        <section id={id} className="w-full py-16 md:py-24 px-6 md:px-16 bg-background scroll-mt-24">
            <div className="max-w-7xl mx-auto flex flex-col gap-8">
                {(title || subtitle) && (
                    <div className="flex flex-col gap-3">
                        {title && <h2 className="font-heading font-bold text-3xl md:text-4xl text-primary">{title}</h2>}
                        {subtitle && <p className="text-textMain/60 max-w-2xl">{subtitle}</p>}
                    </div>
                )}

                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 md:gap-6">
                    {items.slice(0, visible).map((pub, idx) => (
                        <WorkCarousel key={pub.id} pub={pub} fallback={fallback} onOpen={() => setOpenIdx(idx)} />
                    ))}
                </div>

                {visible < items.length && (
                    <MoreWorksButton onClick={() => setVisible(items.length)} />
                )}

                {moreHref && visible >= items.length && (
                    <a href={moreHref} className="text-accent font-medium link-hover self-start">
                        Смотреть все работы
                    </a>
                )}
            </div>

            {openIdx !== null && <Lightbox pub={items[openIdx]} fallback={fallback} onClose={() => setOpenIdx(null)} />}
        </section>
    );
}
