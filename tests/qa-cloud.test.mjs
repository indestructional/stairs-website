/**
 * QA-проверки функции приёма заявок cloud/zayavka/index.js через createHandler.
 * Запуск: node --test tests/qa-cloud.test.mjs
 * Без браузера и сетевых запросов: каналы MAX и почты подменены.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { createHandler, leadText, withDeadline } = createRequire(import.meta.url)('../cloud/zayavka/index.js');

const ORIGIN = 'https://lestniza-krr.ru';
const ORIGIN_WWW = 'https://www.lestniza-krr.ru';
const WINDOW_MS = 10 * 60 * 1000;
const FIELDS = {
    name: 'Алексей',
    phone: '+7 918 123-45-67',
    nuzhno: 'Лестница на второй этаж',
    comment: 'Высота 2,9 м',
    otkuda: 'Главная',
    consent: '28.12.2026',
    robot: '',
};

function setup({ max, mail, env = { TEST_FLAG: '1' }, maxError, mailError, now } = {}) {
    const calls = { max: [], mail: [], log: [], trace: [] };
    const handler = createHandler({
        env,
        now,
        max: max ?? (async (lead, passedEnv) => {
            calls.trace.push('max:start');
            calls.max.push({ lead, env: passedEnv });
            if (maxError) {
                calls.trace.push('max:error');
                throw maxError;
            }
            calls.trace.push('max:done');
        }),
        mail: mail ?? (async (lead, passedEnv, options) => {
            calls.trace.push('mail:start');
            calls.mail.push({ lead, env: passedEnv, ...options });
            if (mailError) {
                calls.trace.push('mail:error');
                throw mailError;
            }
            calls.trace.push('mail:done');
        }),
        log: (line) => calls.log.push(line),
    });
    return { calls, handler };
}

const post = (fields = {}, extra = {}) => ({
    httpMethod: 'POST',
    headers: { Origin: ORIGIN },
    body: new URLSearchParams({ ...FIELDS, ...fields }).toString(),
    isBase64Encoded: false,
    ...extra,
});

const rawPost = (body, extra = {}) => ({
    httpMethod: 'POST',
    headers: { Origin: ORIGIN },
    body,
    isBase64Encoded: false,
    ...extra,
});

function assertReplyShape(res, expectedStatus, { allowOrigin = ORIGIN, expectError = false } = {}) {
    assert.equal(res.statusCode, expectedStatus);
    assert.equal(res.headers['Content-Type'], 'application/json; charset=utf-8');
    assert.equal(res.headers.Vary, 'Origin');
    if (allowOrigin === null) {
        assert.equal('Access-Control-Allow-Origin' in res.headers, false);
    } else {
        assert.equal(res.headers['Access-Control-Allow-Origin'], allowOrigin);
    }
    const parsed = JSON.parse(res.body);
    if (expectedStatus === 200) {
        assert.deepEqual(parsed, { ok: true });
    } else if (expectError) {
        assert.equal(parsed.ok, false);
        assert.equal(typeof parsed.error, 'string');
        assert.ok(parsed.error.length > 0);
    } else {
        assert.deepEqual(parsed, { ok: false });
    }
    return parsed;
}

describe('тела запросов и граничные значения', () => {
    test('пустое, null и undefined тело отклоняются с 400', async () => {
        for (const body of ['', null, undefined]) {
            const { calls, handler } = setup();
            const res = await handler(rawPost(body));
            assertReplyShape(res, 400, { expectError: true });
            assert.equal(calls.max.length + calls.mail.length, 0);
        }
    });

    test('битый base64 не роняет функцию и возвращает 400', async () => {
        for (const body of ['!!!not-base64!!!', '%%%%', 'abc', null, undefined]) {
            const { calls, handler } = setup();
            const res = await handler(rawPost(body, { isBase64Encoded: true }));
            assertReplyShape(res, 400, { expectError: true });
            assert.equal(calls.max.length + calls.mail.length, 0);
        }
    });

    test('корректный base64 с кириллицей и эмодзи декодируется целиком', async () => {
        const { calls, handler } = setup();
        const encoded = Buffer.from(
            new URLSearchParams({ ...FIELDS, name: 'Алексей 🏠', comment: 'Нужна лестница\nДуб 🌳' }).toString(),
            'utf8',
        ).toString('base64');
        const res = await handler(rawPost(encoded, { isBase64Encoded: true }));
        assertReplyShape(res, 200);
        assert.equal(calls.max[0].lead.name, 'Алексей 🏠');
        assert.equal(calls.max[0].lead.comment, 'Нужна лестница\nДуб 🌳');
    });

    test('повторяющиеся поля: берётся первое значение', async () => {
        const { calls, handler } = setup();
        const body = [
            'name=Первый',
            'name=Второй',
            `phone=${encodeURIComponent('+7 918 111-22-33')}`,
            'phone=000',
            'consent=28.12.2026',
            'consent=bad',
            'robot=1',
            'robot=0',
        ].join('&');
        const res = await handler(rawPost(body));
        assertReplyShape(res, 200);
        assert.equal(calls.max[0].lead.name, 'Первый');
        assert.equal(calls.max[0].lead.phone, '+7 918 111-22-33');
        assert.equal(calls.max[0].lead.consent, '28.12.2026');
        assert.equal(calls.max[0].lead.robot, true);
    });

    test('повторяющееся consent: невалидное первое значение отклоняется', async () => {
        const { calls, handler } = setup();
        const body = 'name=Иван&phone=%2B79181112233&consent=bad&consent=28.12.2026';
        const res = await handler(rawPost(body));
        assertReplyShape(res, 400, { expectError: true });
        assert.equal(calls.max.length, 0);
    });

    test('очень длинные поля: name/nuzhno/otkuda/comment обрезаются, переносы строк схлопываются кроме comment', async () => {
        const { calls, handler } = setup();
        const res = await handler(post({
            name: `Иван\r\nПетров ${'а'.repeat(500)}`,
            nuzhno: `Перила\t${'б'.repeat(500)}`,
            otkuda: `Страница\n${'в'.repeat(500)}`,
            comment: `Строка 1\nСтрока 2\n${'г'.repeat(5000)}`,
        }));
        assertReplyShape(res, 200);
        const { lead } = calls.max[0];
        assert.equal(lead.name.length, 100);
        assert.doesNotMatch(lead.name, /[\r\n\t]/);
        assert.equal(lead.nuzhno.length, 100);
        assert.doesNotMatch(lead.nuzhno, /[\r\n\t]/);
        assert.equal(lead.otkuda.length, 200);
        assert.doesNotMatch(lead.otkuda, /[\r\n\t]/);
        assert.match(lead.comment, /\n\(комментарий длиннее, конец обрезан\)$/);
        assert.equal(lead.comment.lastIndexOf('\n('), 3000);
        assert.ok(lead.comment.startsWith('Строка 1\nСтрока 2\n'));
    });

    test('эмодзи на границе обрезки comment (3000 символов) не оставляет половину суррогатной пары', async () => {
        const { calls, handler } = setup();
        const comment = `${'а'.repeat(2999)}🏠конец`;
        const res = await handler(post({ comment }));
        assertReplyShape(res, 200);
        const saved = calls.max[0].lead.comment;
        // Одинокий старший (D800-DBFF) или младший (DC00-DFFF) суррогат ломает валидный UTF-16/UTF-8.
        assert.doesNotMatch(saved, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    });

    test('формат consent: невозможная дата 99.99.9999 проходит проверку формата', async () => {
        const { calls, handler } = setup();
        const res = await handler(post({ consent: '99.99.9999' }));
        // Текущий контракт проверяет только шаблон дд.мм.гггг.
        assertReplyShape(res, 200);
        assert.equal(calls.max[0].lead.consent, '99.99.9999');
    });

    test('слишком длинный consent (> 40 символов) отклоняется с 400', async () => {
        const { handler } = setup();
        const res = await handler(post({ consent: `28.12.2026${'0'.repeat(40)}` }));
        assertReplyShape(res, 400, { expectError: true });
    });
});

describe('заголовки и origin', () => {
    test('регистр заголовка Origin не влияет на допуск, www-поддомен разрешён', async () => {
        for (const [key, value] of [
            ['origin', ORIGIN],
            ['ORIGIN', ORIGIN],
            ['OrIgIn', ORIGIN],
            ['Origin', ORIGIN_WWW],
            ['oRiGiN', ORIGIN_WWW],
        ]) {
            const { handler } = setup();
            const res = await handler(post({}, { headers: { [key]: value } }));
            assertReplyShape(res, 200, { allowOrigin: value });
        }
    });

    test('поддельные, с завершающим слэшем, http и отсутствующие Origin получают 403 без ACAO', async () => {
        const badHeaders = [
            {},
            null,
            undefined,
            { Origin: 'https://lestniza-krr.ru/' },
            { Origin: 'http://lestniza-krr.ru' },
            { Origin: 'https://evil.lestniza-krr.ru' },
            { Origin: 'https://lestniza-krr.ru.evil.com' },
            { Origin: 'https://LESTNIZA-KRR.RU' },
        ];
        for (const headers of badHeaders) {
            const { calls, handler } = setup();
            const res = await handler(post({}, { headers }));
            assertReplyShape(res, 403, { allowOrigin: null });
            assert.equal(calls.max.length + calls.mail.length, 0);
        }
    });

    test('методы кроме строгого POST получают 405 с заголовками CORS', async () => {
        for (const httpMethod of ['GET', 'PUT', 'DELETE', 'OPTIONS', 'HEAD', 'post']) {
            const { calls, handler } = setup();
            const res = await handler(post({}, { httpMethod }));
            assertReplyShape(res, 405);
            assert.equal(calls.max.length + calls.mail.length, 0);
        }
    });
});

describe('форматы телефонов российских клиентов', () => {
    test('распространённые форматы с 10-11 цифрами и длиной до 40 символов принимаются', async () => {
        const validPhones = [
            '+7 (918) 123-45-67',
            '8 (918) 123-45-67',
            '89181234567',
            '+79181234567',
            '918 123 45 67',
            '+7-918-123-45-67',
            '8\u00a0(918)\u00a0123-45-67',
            '+7 (918) 123-45-67 доб. 123',
            '+7 (918) 123–45–67',
            '8918123456',
            '9'.repeat(40),
        ];
        for (const phone of validPhones) {
            const { calls, handler } = setup();
            const res = await handler(post({ phone }));
            assertReplyShape(res, 200);
            assert.ok(calls.max[0].lead.phone.replace(/\D/g, '').length >= 10, phone);
        }
    });

    test('телефон с 9 цифрами или длиннее 40 символов отклоняется с 400', async () => {
        for (const phone of ['918123456', '+7 918 123-45', '8 (918) 12-34-5', '9'.repeat(41), 'абвгдежзий']) {
            const { calls, handler } = setup();
            const res = await handler(post({ phone }));
            assertReplyShape(res, 400, { expectError: true });
            assert.equal(calls.max.length + calls.mail.length, 0);
        }
    });
});

describe('флаг робота', () => {
    test('только точное значение robot=1 выставляет флаг robot', async () => {
        for (const [value, expected] of [
            ['1', true],
            ['', false],
            ['0', false],
            ['true', false],
            ['yes', false],
            [' 1', false],
        ]) {
            const { calls, handler } = setup();
            const res = await handler(post({ robot: value }));
            assertReplyShape(res, 200);
            assert.equal(calls.max[0].lead.robot, expected, `robot=${JSON.stringify(value)}`);
            assert.equal(calls.mail[0].lead.robot, expected, `robot=${JSON.stringify(value)}`);
        }
        const { calls, handler } = setup();
        assert.equal(calls.max.length, 0);
        const res = await handler(post({ robot: '1' }));
        assertReplyShape(res, 200);
        assert.match(leadText(calls.max[0].lead), /^Похоже на робота\. Заявка с сайта\n\n/);
    });
});

describe('порядок, независимость каналов и журнал', () => {
    test('MAX вызывается раньше почты и завершается до старта отправки письма', async () => {
        let releaseMax;
        const maxGate = new Promise((resolve) => { releaseMax = resolve; });
        const { calls, handler } = setup({
            max: async (lead, env) => {
                calls.trace.push('max:start');
                calls.max.push({ lead, env });
                await maxGate;
                calls.trace.push('max:done');
            },
        });
        const pending = handler(post());
        await new Promise((r) => setTimeout(r, 15));
        assert.deepEqual(calls.trace, ['max:start']);
        assert.equal(calls.mail.length, 0);

        releaseMax();
        const res = await pending;
        assertReplyShape(res, 200);
        assert.deepEqual(calls.trace, ['max:start', 'max:done', 'mail:start', 'mail:done']);
        assert.equal(calls.mail[0].maxFailed, false);
        assert.equal(calls.max[0].env.TEST_FLAG, '1');
        assert.equal(calls.mail[0].env.TEST_FLAG, '1');
    });

    test('сбой MAX не мешает почте, в почту передаётся maxFailed: true', async () => {
        const err = Object.assign(new Error('MAX ответил 503'), { code: 'MAX_503' });
        const { calls, handler } = setup({ maxError: err });
        const res = await handler(post());
        assertReplyShape(res, 200);
        assert.deepEqual(calls.trace, ['max:start', 'max:error', 'mail:start', 'mail:done']);
        assert.equal(calls.mail[0].maxFailed, true);
        assert.equal(calls.log.length, 1);
        assert.match(calls.log[0], /MAX/);
        assert.match(calls.log[0], /MAX_503/);
        assert.match(calls.log[0], /MAX ответил 503/);
    });

    test('сбой почты при успешном MAX возвращает 200, сообщение ошибки почты не попадает в журнал', async () => {
        const err = Object.assign(new Error(`SMTP fail for ${FIELDS.name} ${FIELDS.phone} secret@example.com`), { code: 'ETIMEDOUT' });
        const { calls, handler } = setup({ mailError: err });
        const res = await handler(post());
        assertReplyShape(res, 200);
        assert.equal(calls.log.length, 1);
        assert.equal(calls.log[0], 'Почта: не отправлено, ETIMEDOUT');
        assert.doesNotMatch(calls.log[0], /Алексей|918|secret@example\.com/);
    });

    test('сбой обоих каналов возвращает 502 и пишет по одной записи на каждый канал', async () => {
        const { calls, handler } = setup({
            maxError: new Error('MAX упал'),
            mailError: new Error('SMTP Алексей +7 918 123-45-67'),
        });
        const res = await handler(post());
        assertReplyShape(res, 502);
        assert.equal(calls.log.length, 2);
        assert.doesNotMatch(calls.log.join('\n'), /Алексей|918/);
    });
});

describe('параллельные вызовы и ограничения частоты', () => {
    test('параллельные заявки с разных IP не перемешивают данные между собой', async () => {
        const { calls, handler } = setup({
            max: async (lead) => {
                await new Promise((r) => setTimeout(r, lead.name === 'Первый' ? 20 : 5));
                calls.max.push(lead);
            },
        });
        const names = ['Первый', 'Второй', 'Третий', 'Четвёртый', 'Пятый'];
        const results = await Promise.all(
            names.map((name, i) => handler(post(
                { name, phone: `+7 918 000-00-0${i}` },
                { requestContext: { identity: { sourceIp: `10.0.0.${i}` } } },
            ))),
        );
        for (const res of results) assertReplyShape(res, 200);
        assert.equal(calls.max.length, 5);
        assert.equal(calls.mail.length, 5);
        for (let i = 0; i < names.length; i += 1) {
            const maxLead = calls.max.find((l) => l.name === names[i]);
            const mailLead = calls.mail.find((m) => m.lead.name === names[i]).lead;
            assert.equal(maxLead.phone, `+7 918 000-00-0${i}`);
            assert.equal(mailLead.phone, `+7 918 000-00-0${i}`);
        }
    });

    test('8 одновременных заявок с одного IP: ровно 5 проходят, 3 получают 429', async () => {
        const { calls, handler } = setup({
            max: async (lead) => {
                await new Promise((r) => setTimeout(r, 15));
                calls.max.push(lead);
            },
        });
        const results = await Promise.all(
            Array.from({ length: 8 }, (_, i) => handler(post(
                { name: `Клиент ${i}` },
                { requestContext: { identity: { sourceIp: '192.0.2.1' } } },
            ))),
        );
        const statuses = results.map((r) => r.statusCode);
        assert.equal(statuses.filter((s) => s === 200).length, 5);
        assert.equal(statuses.filter((s) => s === 429).length, 3);
        for (const res of results.filter((r) => r.statusCode === 429)) {
            assertReplyShape(res, 429);
        }
        assert.equal(calls.max.length, 5);
        assert.equal(calls.mail.length, 5);
    });

    test('граница окна лимита: на windowMs - 1 ещё 429, ровно на windowMs уже 200', async () => {
        let time = 1_000_000;
        const { handler } = setup({ now: () => time });
        const send = () => handler(post({}, { requestContext: { identity: { sourceIp: '203.0.113.5' } } }));
        for (let i = 0; i < 5; i += 1) assertReplyShape(await send(), 200);
        assertReplyShape(await send(), 429);

        time += WINDOW_MS - 1;
        assertReplyShape(await send(), 429);

        time += 1;
        assertReplyShape(await send(), 200);
    });

    test('скользящее окно: освобождаются только заявки старше 10 минут', async () => {
        let time = 1_000_000;
        const { handler } = setup({ now: () => time });
        const send = () => handler(post({}, { requestContext: { identity: { sourceIp: '198.51.100.1' } } }));

        for (let i = 0; i < 3; i += 1) assertReplyShape(await send(), 200);
        time += 5 * 60 * 1000;
        for (let i = 0; i < 2; i += 1) assertReplyShape(await send(), 200);
        time += 60 * 1000;
        assertReplyShape(await send(), 429);

        // Через 10 минут от первой волны (t = 1_000_000 + WINDOW_MS) истекают только первые 3.
        time = 1_000_000 + WINDOW_MS;
        for (let i = 0; i < 3; i += 1) assertReplyShape(await send(), 200);
        assertReplyShape(await send(), 429);
    });

    test('ошибочные запросы (403, 405, 400) не расходуют лимит', async () => {
        const { handler } = setup();
        const ctx = { requestContext: { identity: { sourceIp: '198.51.100.9' } } };
        for (let i = 0; i < 3; i += 1) {
            assertReplyShape(await handler(post({}, { ...ctx, headers: { Origin: 'https://bad.example' } })), 403, { allowOrigin: null });
            assertReplyShape(await handler(post({}, { ...ctx, httpMethod: 'GET' })), 405);
            assertReplyShape(await handler(post({ name: '' }, ctx)), 400, { expectError: true });
        }
        for (let i = 0; i < 5; i += 1) assertReplyShape(await handler(post({}, ctx)), 200);
        assertReplyShape(await handler(post({}, ctx)), 429);
    });

    test('лимит читает x-forwarded-for в любом регистре, если sourceIp отсутствует', async () => {
        const { handler } = setup();
        const send = (ip) => handler(post({}, { headers: { Origin: ORIGIN, 'X-Forwarded-For': ip } }));
        for (let i = 0; i < 5; i += 1) assertReplyShape(await send('10.10.10.1'), 200);
        assertReplyShape(await send('10.10.10.1'), 429);
        assertReplyShape(await send('10.10.10.2'), 200);
    });

    test('withDeadline отклоняет по таймауту с кодом DEADLINE', async () => {
        await assert.rejects(withDeadline(new Promise(() => {}), 15), { code: 'DEADLINE' });
    });
});
