/**
 * Приём заявок с сайта: Yandex Cloud Functions, точка входа index.handler.
 *
 * Заявка уходит в группу MAX и копией на рабочую почту. Если один путь
 * сломался, второй её доставит, и человек увидит «Заявка принята». Если не
 * сработал ни один, сайт покажет телефон.
 *
 * Ключи только в переменных окружения функции: MAX_BOT_TOKEN, MAX_CHAT_ID,
 * MAIL_USER, MAIL_PASSWORD (пароль приложения Яндекс Почты).
 * Имя, телефон и комментарий в журнал функции не пишутся.
 */
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const https = require('node:https');
const tls = require('node:tls');

const ORIGINS = ['https://lestniza-krr.ru', 'https://www.lestniza-krr.ru'];
const LIMITS = { name: 100, phone: 40, nuzhno: 100, comment: 3000, otkuda: 200, consent: 40 };

/** Почта вместе с MAX (5 с) должна уложиться в ожидание сайта, 25 с. */
const MAIL_DEADLINE_MS = 15000;

/** Не больше пяти заявок с одного адреса за десять минут. Счёт живёт в памяти экземпляра функции. */
const RATE = { count: 5, windowMs: 10 * 60 * 1000 };

class BadRequest extends Error {}

const oneLine = (text) => text.replace(/\s+/g, ' ').trim();

function parseLead(event) {
    const raw = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString('utf8') : (event.body ?? '');
    const params = new URLSearchParams(raw);
    const lead = { robot: params.get('robot') === '1' };
    for (const [key, max] of Object.entries(LIMITS)) {
        const value = (params.get(key) ?? '').replace(/\r\n/g, '\n');
        const clean = key === 'comment' ? value.trim() : oneLine(value);
        // Обрезанный номер бесполезен, поэтому длинный отклоняем, остальное укорачиваем.
        if (key === 'phone' && clean.length > max) throw new BadRequest('слишком длинный телефон');
        lead[key] = clean.slice(0, max).replace(/[\uD800-\uDBFF]$/, ''); // не оставлять половину эмодзи
        if (key === 'comment' && clean.length > max) lead[key] += '\n(комментарий длиннее, конец обрезан)';
    }
    if (!lead.name || lead.phone.replace(/\D/g, '').length < 10) throw new BadRequest('нет имени или полного телефона');
    if (!/^\d{2}\.\d{2}\.\d{4}$/.test(lead.consent)) throw new BadRequest('нет согласия');
    return lead;
}

function leadText(lead) {
    return [
        lead.robot ? 'Похоже на робота. Заявка с сайта' : 'Новая заявка с сайта',
        '',
        `Имя: ${lead.name}`,
        `Телефон: ${lead.phone}`,
        lead.nuzhno && `Нужно: ${lead.nuzhno}`,
        lead.comment && `Комментарий: ${lead.comment}`,
        lead.otkuda && `Страница: ${lead.otkuda}`,
    ].filter((line, i) => line || i === 1).join('\n');
}

/**
 * У MAX сертификат Минцифры, в Node его нет. Доверяем промежуточному центру
 * из файла (действует до 19.07.2029) в придачу к обычным.
 */
let maxAgent;
function getMaxAgent() {
    maxAgent ??= new https.Agent({
        ca: [...tls.rootCertificates, readFileSync(join(__dirname, 'mincifry-sub-ca.pem'), 'utf8')],
        allowPartialTrustChain: true,
    });
    return maxAgent;
}

function sendMax(lead, env, { timeout = 5000 } = {}) {
    const body = JSON.stringify({ text: leadText(lead), notify: !lead.robot });
    return new Promise((ok, fail) => {
        const req = https.request({
            host: 'platform-api2.max.ru',
            path: `/messages?chat_id=${encodeURIComponent(env.MAX_CHAT_ID)}`,
            method: 'POST',
            agent: getMaxAgent(),
            signal: AbortSignal.timeout(timeout),
            headers: {
                Authorization: env.MAX_BOT_TOKEN,
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Length': Buffer.byteLength(body),
            },
        }, (res) => {
            res.resume();
            res.on('error', fail);
            res.on('end', () => (res.statusCode === 200 ? ok() : fail(new Error(`MAX ответил ${res.statusCode}`))));
        });
        req.on('error', fail);
        req.end(body);
    });
}

/**
 * Соединение открываем сами: по истечении времени его можно оборвать, и письмо
 * не уйдёт после того, как сайт уже показал ошибку.
 */
const connectMail = () => tls.connect({ host: 'smtp.yandex.ru', port: 465, servername: 'smtp.yandex.ru' });

async function sendMail(lead, env, { maxFailed, connect = connectMail, deadline = MAIL_DEADLINE_MS }) {
    const nodemailer = require('nodemailer');
    const socket = connect();
    const transport = nodemailer.createTransport({
        host: 'smtp.yandex.ru',
        port: 465,
        secure: true,
        auth: { user: env.MAIL_USER, pass: env.MAIL_PASSWORD },
        getSocket: (options, done) => {
            socket.once('error', done);
            socket.once(socket.encrypted ? 'secureConnect' : 'connect', () => {
                socket.off('error', done);
                done(null, { connection: socket, secured: true });
            });
        },
    });
    const sending = transport.sendMail({
        from: { name: 'Сайт лестниц', address: env.MAIL_USER },
        to: env.MAIL_USER,
        subject: `${lead.robot ? 'Похоже на робота. ' : ''}Заявка с сайта: ${lead.name}${maxFailed ? ' (в MAX не дошла)' : ''}`,
        text: `${leadText(lead)}\n\nСогласие на обработку данных: редакция ${lead.consent}, отправлено ${new Date().toISOString()}`,
    });
    try {
        await withDeadline(sending, deadline);
    } finally {
        socket.destroy();
    }
}

async function withDeadline(promise, ms) {
    let timer;
    const late = new Promise((_, fail) => {
        timer = setTimeout(() => fail(Object.assign(new Error('вышло время'), { code: 'DEADLINE' })), ms);
    });
    try {
        return await Promise.race([promise, late]);
    } finally {
        clearTimeout(timer);
    }
}

function createLimiter({ count, windowMs }, now = Date.now) {
    const seen = new Map();
    return (key) => {
        const since = now() - windowMs;
        for (const [k, times] of seen) if (times.at(-1) <= since) seen.delete(k);
        const times = (seen.get(key) ?? []).filter((t) => t > since);
        if (times.length >= count) return false;
        seen.set(key, [...times, now()]);
        return true;
    };
}

const page = (statusCode, ok) => ({
    statusCode,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
    body: `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Заявка</title><body style="font:18px/1.5 sans-serif;margin:40px 20px"><h1>${ok ? 'Заявка принята' : 'Не получилось отправить'}</h1><p>${ok ? 'Перезвоним с 09:00 до 20:00.' : 'Позвоните нам: <a href="tel:+79892145276">+7 (989) 214-52-76</a>.'}</p><p><a href="https://lestniza-krr.ru/">Вернуться на сайт</a></p>`,
});

function createHandler({ max = sendMax, mail = sendMail, env = process.env, log = console.error, now } = {}) {
    const allow = createLimiter(RATE, now);
    return async function handler(event) {
        const headers = Object.fromEntries(Object.entries(event.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
        const allowed = ORIGINS.includes(headers.origin);
        // Форма без JavaScript открывает ответ как страницу.
        const asPage = headers['sec-fetch-mode'] === 'navigate';
        const reply = (statusCode, data) => (asPage ? page(statusCode, data.ok) : {
            statusCode,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                Vary: 'Origin',
                ...(allowed && { 'Access-Control-Allow-Origin': headers.origin }),
            },
            body: JSON.stringify(data),
        });

        if (!allowed) return reply(403, { ok: false });
        if (event.httpMethod !== 'POST') return reply(405, { ok: false });

        let lead;
        try {
            lead = parseLead(event);
        } catch (error) {
            if (error instanceof BadRequest) return reply(400, { ok: false, error: error.message });
            throw error;
        }
        const ip = event.requestContext?.identity?.sourceIp ?? headers['x-forwarded-for']?.split(',').at(-1).trim();
        if (ip && !allow(ip)) return reply(429, { ok: false });

        const attempt = async (name, send) => {
            try {
                await send();
                return true;
            } catch (error) {
                // Только код или короткое описание: в тексте ошибки почты бывает адресат и содержимое.
                log(`${name}: не отправлено, ${error.code ?? error.name}${name === 'MAX' ? `, ${error.message}` : ''}`);
                return false;
            }
        };
        const maxSent = await attempt('MAX', () => max(lead, env));
        const mailSent = await attempt('Почта', () => mail(lead, env, { maxFailed: !maxSent }));
        return maxSent || mailSent ? reply(200, { ok: true }) : reply(502, { ok: false });
    };
}

module.exports = { handler: createHandler(), createHandler, sendMax, sendMail, leadText, withDeadline };
