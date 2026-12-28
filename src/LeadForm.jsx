import React, { useEffect, useRef, useState } from 'react';
import { Phone, Check } from 'lucide-react';
import { PHONE, PHONE_HREF, CITY } from './content/landings.js';
import { LEADS_URL, CONSENT_VERSION } from './content/forms.js';
import { MESSENGERS, MESSENGER_NAMES, messengerHref } from './content/messengers.js';
import { MessengerLinks } from './components/Messengers.jsx';

const METRIKA_ID = 108209687;

/** Даже вставить два поля из буфера и нажать кнопку человек быстрее не успеет. */
const MIN_FILL_MS = 1500;
/** Средний промежуток между буквами: у быстрого человека около 80 мс, у робота единицы. */
const MIN_KEY_GAP_MS = 40;
const MIN_TYPED_KEYS = 10;
/** Функция ждёт MAX и почту по очереди, на медленном интернете ответ приходит не сразу. */
const SEND_TIMEOUT_MS = 25000;

/** Автозаполнение браузера: человек с ним отправляет форму быстро, и это нормально. */
const filledByBrowser = (form) => ['name', 'phone'].some((field) => {
    try { return form.elements[field].matches(':autofill'); } catch { return false; } // старый браузер
});

/**
 * Форма заявки.
 * Отправка идёт в функцию Yandex Cloud (content/forms.js), после её ответа
 * засчитывается цель Яндекс.Метрики `zayavka`.
 *
 * Роботы: заявка, похожая на робота, всё равно уходит на почту, но с пометкой
 * в теме и без цели Метрики. Так ошибка проверки не потеряет живого клиента,
 * а реклама не учится на роботах.
 */
export default function LeadForm({
    source = 'сайт',
    variant = 'light',
    prefillComment = '',
    prefillType = '',
}) {
    const [state, setState] = useState('idle');
    const [sent, setSent] = useState({});
    const [copied, setCopied] = useState(false);
    const [agreed, setAgreed] = useState(false);
    const [comment, setComment] = useState(prefillComment);
    const [nuzhno, setNuzhno] = useState(prefillType || 'Лестница на второй этаж');
    const firstTouchRef = useRef(null);
    const sendingRef = useRef(false);
    const doneRef = useRef(null);
    const keysRef = useRef({ count: 0, gaps: 0, last: 0, held: false });

    useEffect(() => {
        if (prefillComment) setComment(prefillComment);
    }, [prefillComment]);

    useEffect(() => {
        if (prefillType) setNuzhno(prefillType);
    }, [prefillType]);

    // Форма сменилась коротким сообщением, и на телефоне оно осталось выше экрана: показываем его.
    useEffect(() => {
        if (state !== 'done') return;
        doneRef.current.scrollIntoView({ block: 'center', behavior: 'instant' });
        doneRef.current.focus({ preventScroll: true });
    }, [state]);

    /** Первое настоящее действие в форме; события из скрипта не считаются. */
    const noteTouch = (event) => {
        if (event.isTrusted && firstTouchRef.current === null) firstTouchRef.current = Date.now();
    };

    /** Удержанная клавиша тоже сыплет буквами чаще 40 мс, но держит её человек. */
    const noteKey = (event) => {
        noteTouch(event);
        keysRef.current.held = event.repeat;
    };

    /** Считает набор по одной букве; вставка и автозаполнение приходят целиком и сюда не попадают. */
    const noteInput = (event) => {
        noteTouch(event);
        const { inputType, data } = event.nativeEvent;
        const keys = keysRef.current;
        if (!event.isTrusted || keys.held || inputType !== 'insertText' || data?.length !== 1) return;
        const now = Date.now();
        if (keys.count > 0) keys.gaps += now - keys.last;
        keys.count += 1;
        keys.last = now;
    };

    const typedTooFast = () => {
        const { count, gaps } = keysRef.current;
        return count >= MIN_TYPED_KEYS && gaps / (count - 1) < MIN_KEY_GAP_MS;
    };

    const looksLikeBot = (form) => Boolean(form.elements.extra_info.value)
        || firstTouchRef.current === null
        || typedTooFast()
        || (Date.now() - firstTouchRef.current < MIN_FILL_MS && !filledByBrowser(form));

    const submit = async (event) => {
        event.preventDefault();
        if (sendingRef.current) return; // state обновится только после перерисовки, двойное нажатие быстрее

        const form = event.currentTarget;
        const name = form.elements.name.value.trim();
        const phone = form.elements.phone.value.trim();
        if (!name || !phone) return;
        if (phone.replace(/\D/g, '').length < 10) {
            const field = form.elements.phone;
            field.setCustomValidity('Проверьте номер: в нём должно быть не меньше 10 цифр');
            field.reportValidity();
            return;
        }

        const suspicious = looksLikeBot(form);
        sendingRef.current = true;
        setState('sending');
        setSent({ name, nuzhno, comment: comment.trim() });

        try {
            const response = await fetch(LEADS_URL, {
                method: 'POST',
                body: new URLSearchParams({
                    name,
                    phone,
                    nuzhno,
                    comment: comment.trim(),
                    otkuda: source,
                    consent: CONSENT_VERSION,
                    robot: suspicious ? '1' : '',
                }),
                signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
            });
            if (!response.ok || (await response.json()).ok !== true) throw new Error(`Ответ ${response.status}`);
        } catch {
            setState('error');
            return;
        } finally {
            sendingRef.current = false;
        }
        setState('done');
        if (!suspicious) window.ym?.(METRIKA_ID, 'reachGoal', 'zayavka');
    };

    const messageText = () => (sent.name
        ? `Здравствуйте! Меня зовут ${sent.name}. Оставил заявку на сайте: ${sent.nuzhno}.${sent.comment ? ' ' + sent.comment : ''}`
        : 'Здравствуйте! Хочу узнать про изготовление лестницы.');

    const copyMessage = async () => {
        try {
            await navigator.clipboard.writeText(messageText());
            setCopied(true);
        } catch {
            // Буфер недоступен - просто открываем чат.
        }
    };

    const isDark = variant === 'dark';

    if (state === 'done') {
        return (
            <section id="zayavka" className={`w-full px-5 md:px-12 py-16 ${isDark ? 'bg-[#1B2620] text-[#FAF8F5]' : 'bg-background'}`}>
                <div ref={doneRef} tabIndex={-1} className="focus:outline-none max-w-3xl mx-auto bg-primary text-[#FAF8F5] border border-white/15 rounded-[2rem] px-7 py-10 flex flex-col gap-5 items-start shadow-2xl">
                    <div className="w-12 h-12 rounded-full bg-accent text-white flex items-center justify-center">
                        <Check size={26} />
                    </div>
                    <h2 className="font-heading font-bold text-3xl text-white">Заявка принята</h2>
                    <p className="text-white/80 max-w-xl m-0">
                        Перезвоним с 09:00 до 20:00 и договоримся о замере. Если удобнее переписка, напишите сразу в {MESSENGER_NAMES}.
                    </p>
                    <div className="flex flex-wrap gap-3">
                        {MESSENGERS.map((m, i) => (
                            <a
                                key={m.id}
                                href={messengerHref(m, messageText())}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={m.takesText ? undefined : copyMessage}
                                className={`btn-magnetic min-h-[46px] px-6 rounded-full text-white font-semibold inline-flex items-center ${i === 0 ? 'bg-accent' : 'border border-white/30'}`}
                            >
                                Продолжить в {m.name}
                            </a>
                        ))}
                        <a
                            href={`tel:${PHONE_HREF}`}
                            className="btn-magnetic min-h-[46px] px-6 rounded-full border border-white/20 text-white/85 inline-flex items-center gap-2"
                        >
                            <Phone size={18} />
                            <span>{PHONE}</span>
                        </a>
                    </div>
                    {copied && (
                        <p className="text-sm text-white/80 m-0">
                            Текст обращения скопирован - вставьте его в чат MAX.
                        </p>
                    )}
                </div>
            </section>
        );
    }

    // На телефоне и планшете не меньше 16 пикселей: иначе iPhone приближает страницу при касании поля.
    const inputCls = isDark
        ? 'w-full rounded-xl border border-white/15 bg-[#23332A] text-white placeholder:text-white/45 px-4 py-3 text-base xl:text-[15px] transition-colors focus:outline-none focus:border-amber'
        : 'w-full rounded-xl border border-primary/20 bg-white text-primary placeholder:text-textMain/45 px-4 py-3 text-base xl:text-[15px] transition-colors focus:outline-none focus:border-accent';

    const labelCls = isDark ? 'text-[13px] text-white/75' : 'text-[13px] text-textMain/70';

    const formBody = (
        // Без JavaScript браузер отправит форму сам: POST в ту же функцию, чтобы имя и телефон не попали в адрес страницы.
        <form
            method="post"
            action={LEADS_URL}
            onSubmit={submit}
            onPointerDownCapture={noteTouch}
            onKeyDownCapture={noteKey}
            onInputCapture={noteInput}
            className="flex flex-col gap-4"
        >
            {/* Ловушка: человек поле не видит, робот заполняет всё подряд. Имя без смысла, чтобы не сработало автозаполнение браузера. */}
            <div aria-hidden="true" className="absolute w-px h-px overflow-hidden opacity-0 pointer-events-none">
                <input name="extra_info" type="text" tabIndex={-1} autoComplete="off" />
            </div>
            <input type="hidden" name="consent" value={CONSENT_VERSION} />
            <input type="hidden" name="otkuda" value={source} />
            <div className="grid sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1.5">
                    <span className={labelCls}>Ваше имя</span>
                    <input
                        name="name"
                        type="text"
                        required
                        autoComplete="name"
                        maxLength={100}
                        placeholder="Например, Алексей"
                        className={`${inputCls} ym-disable-keys`}
                    />
                </label>
                <label className="flex flex-col gap-1.5">
                    <span className={labelCls}>Телефон</span>
                    <input
                        name="phone"
                        type="tel"
                        required
                        autoComplete="tel"
                        maxLength={40}
                        onInput={(e) => e.target.setCustomValidity('')}
                        placeholder="+7 (9__) ___-__-__"
                        className={`${inputCls} ym-disable-keys`}
                    />
                </label>
            </div>

            <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Что нужно</span>
                <select
                    name="nuzhno"
                    value={nuzhno}
                    onChange={(e) => setNuzhno(e.target.value)}
                    className={inputCls}
                >
                    <option>Лестница на второй этаж</option>
                    <option>Отделка бетонной лестницы</option>
                    <option>Ступени на металлокаркас</option>
                    <option>Перила и ограждения</option>
                    <option>Беседка, терраса или столярка</option>
                    <option>Пока не решил</option>
                </select>
            </label>

            <label className="flex flex-col gap-1.5">
                <span className={labelCls}>Комментарий (высота этажа, город, пожелания)</span>
                <textarea
                    name="comment"
                    rows={3}
                    maxLength={1500}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Например: высота от пола до пола 2,9 м, Краснодар, интересует ясень"
                    className={`${inputCls} resize-y ym-disable-keys`}
                />
            </label>

            <label className={`flex items-start gap-2.5 text-[13px] ${isDark ? 'text-white/75' : 'text-textMain/70'}`}>
                <input
                    name="agreed"
                    type="checkbox"
                    checked={agreed}
                    onChange={(e) => setAgreed(e.target.checked)}
                    required
                    className="mt-1 accent-[#CC5833]"
                />
                <span>
                    Даю{' '}
                    <a
                        href="/soglasie/"
                        target="_blank"
                        rel="noopener"
                        className={`underline underline-offset-4 ${isDark ? 'text-amber' : 'text-accent'}`}
                    >
                        согласие на обработку персональных данных
                    </a>
                </span>
            </label>

            <button
                type="submit"
                disabled={state === 'sending'}
                className="btn-magnetic min-h-[48px] px-8 rounded-full font-semibold text-[15px] self-start disabled:opacity-50 bg-accent hover:bg-[#B44928] text-white"
            >
                {state === 'sending' ? 'Отправляем...' : 'Записаться на замер'}
            </button>

            {state === 'error' && (
                <p role="alert" className={`text-sm m-0 ${isDark ? 'text-amber' : 'text-accent'}`}>
                    Не получилось отправить. Позвоните по номеру{' '}
                    <a href={`tel:${PHONE_HREF}`} className="font-semibold underline">{PHONE}</a>{' '}
                    или напишите в {MESSENGER_NAMES} - так точно дойдёт.
                </p>
            )}
        </form>
    );

    if (isDark) {
        return (
            <section id="zayavka" className="reveal-section w-full px-4 md:px-10 py-10 md:py-14 bg-background scroll-mt-24">
                <div className="max-w-7xl mx-auto bg-primary text-[#FAF8F5] border border-white/10 rounded-[2rem] shadow-[0_22px_56px_rgba(46,64,54,0.18)] p-6 sm:p-10 lg:p-14 grid lg:grid-cols-12 gap-8 lg:gap-12 items-start">
                    <div className="lg:col-span-5">
                        <div className="font-mono text-xs uppercase tracking-[0.14em] text-amber mb-3">
                            06 · Замер и расчёт
                        </div>
                        <h2 className="font-heading font-extrabold text-4xl md:text-[44px] text-white leading-[1.08] mb-5 tracking-tight">
                            Записаться на замер или задать вопрос
                        </h2>
                        <p className="text-white/80 text-base leading-relaxed mb-7">
                            Оставьте телефон - перезвоним с 09:00 до 20:00, ответим на вопросы и договоримся о замере.
                            Если удобнее переписка, просто напишите в мессенджер: фото проёма или размеры присылать
                            не обязательно, но по ним сможем сразу прикинуть порядок цены.
                        </p>
                        <div className="font-heading text-3xl sm:text-4xl font-extrabold text-amber tracking-tight">
                            <a href={`tel:${PHONE_HREF}`} className="hover:underline">{PHONE}</a>
                        </div>
                        <div className="font-mono text-xs text-white/70 mt-2 mb-6">
                            Ежедневно с 09:00 до 20:00 · {CITY} и край
                        </div>
                        <div className="flex flex-wrap gap-2.5">
                            {MESSENGERS.map((m) => (
                                <a
                                    key={m.id}
                                    href={m.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn-magnetic min-h-[44px] px-5 rounded-full border border-white/25 hover:border-amber hover:text-amber text-sm font-medium inline-flex items-center"
                                >
                                    Написать в {m.name}
                                </a>
                            ))}
                        </div>
                    </div>

                    <div className="lg:col-span-7 bg-[#24342B] border border-white/10 rounded-3xl p-6 sm:p-8">
                        {formBody}
                    </div>
                </div>
            </section>
        );
    }

    return (
        <section id="zayavka" className="w-full px-5 md:px-12 py-12 scroll-mt-24">
            <div className="max-w-3xl mx-auto bg-surface border border-primary/15 rounded-[2rem] px-6 md:px-10 py-10 shadow-sm">
                <h2 className="font-heading font-semibold text-3xl text-primary mb-3">
                    Записаться на замер или задать вопрос
                </h2>
                <p className="text-textMain/75 mb-7 max-w-xl">
                    Перезвоним с 09:00 до 20:00 и договоримся о времени. Замер бесплатный в черте {CITY}а.
                    Если удобнее написать -{' '}
                    <MessengerLinks className="text-accent font-medium underline underline-offset-4" />.
                </p>
                {formBody}
            </div>
        </section>
    );
}
