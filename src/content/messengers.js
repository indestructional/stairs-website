/**
 * Мессенджеры сайта в одном месте: ссылки, значки и тексты на всех страницах
 * берутся отсюда. WhatsApp и Telegram выключены 27.12.2026: у мастера они почти
 * не работают. Чтобы вернуть, поставить enabled: true.
 */
const ALL = [
    { id: 'whatsapp', name: 'WhatsApp', url: 'https://wa.me/79892145276', color: '#25D366', takesText: true, enabled: false },
    { id: 'telegram', name: 'Telegram', url: 'https://t.me/+79892145276', color: '#0088cc', takesText: true, enabled: false },
    // MAX не принимает текст в ссылке, поэтому сообщение копируется в буфер.
    { id: 'max', name: 'MAX', url: 'https://max.ru/u/f9LHodD0cOIzDFxgFXUu4MXhGljFSdn3ksgeaCL8ogOH3AwHzQOGU1qDOfo', color: '#534eef', takesText: false, enabled: true },
];

export const MESSENGERS = ALL.filter((m) => m.enabled);
export const MAIN_MESSENGER = MESSENGERS[0];

/** «MAX» или «WhatsApp, Telegram или MAX». */
export const MESSENGER_NAMES = MESSENGERS.map((m) => m.name).join(', ').replace(/, ([^,]+)$/, ' или $1');

export const messengerHref = (m, text) => (text && m.takesText ? `${m.url}?text=${encodeURIComponent(text)}` : m.url);
