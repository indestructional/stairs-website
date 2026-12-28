/** Проверки функции приёма заявок: node --test tests/cloud.test.mjs. Наружу ничего не уходит. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import net from 'node:net';

const { createHandler, leadText, sendMail, withDeadline } = createRequire(import.meta.url)('../cloud/zayavka/index.js');
const ORIGIN = 'https://lestniza-krr.ru';
const FIELDS = { name: 'Алексей', phone: '+7 918 000-00-00', nuzhno: 'Перила', comment: 'Высота 2,9 м', otkuda: 'Главная', consent: '28.12.2026', robot: '' };

function setup({ maxError, mailError, now } = {}) {
    const calls = { max: [], mail: [], log: [] };
    const handler = createHandler({
        env: {},
        now,
        max: async (lead) => { calls.max.push(lead); if (maxError) throw maxError; },
        mail: async (lead, env, options) => { calls.mail.push({ lead, ...options }); if (mailError) throw mailError; },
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

test('заявка уходит в MAX и на почту, сайту разрешено прочитать ответ', async () => {
    const { calls, handler } = setup();
    const res = await handler(post());
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['Access-Control-Allow-Origin'], ORIGIN);
    assert.equal(calls.max[0].phone, FIELDS.phone);
    assert.equal(calls.mail[0].maxFailed, false);
});

test('тело в base64 читается так же', async () => {
    const { calls, handler } = setup();
    const event = post();
    const res = await handler({ ...event, body: Buffer.from(event.body).toString('base64'), isBase64Encoded: true });
    assert.equal(res.statusCode, 200);
    assert.equal(calls.max[0].name, 'Алексей');
});

test('MAX не ответил: заявка принята, в письме есть пометка', async () => {
    const { calls, handler } = setup({ maxError: new Error('MAX ответил 403') });
    assert.equal((await handler(post())).statusCode, 200);
    assert.equal(calls.mail[0].maxFailed, true);
});

test('почта не ответила: заявка принята', async () => {
    const { handler } = setup({ mailError: new Error('нет связи') });
    assert.equal((await handler(post())).statusCode, 200);
});

test('не сработало ничего: ошибка, в журнале нет данных клиента', async () => {
    const { calls, handler } = setup({ maxError: new Error('MAX ответил 500'), mailError: new Error(`письмо ${FIELDS.name} ${FIELDS.phone}`) });
    assert.equal((await handler(post())).statusCode, 502);
    assert.equal(calls.log.length, 2);
    assert.doesNotMatch(calls.log.join(), /Алексей|918/);
});

test('без имени, телефона или согласия заявка отклоняется', async () => {
    for (const fields of [{ name: ' ' }, { phone: 'нет' }, { phone: '12345' }, { phone: `1 ${'а'.repeat(60)} 89180000000` }, { consent: '' }, { consent: 'да' }]) {
        const { calls, handler } = setup();
        assert.equal((await handler(post(fields))).statusCode, 400, JSON.stringify(fields));
        assert.equal(calls.max.length + calls.mail.length, 0);
    }
});

test('чужой сайт и другие методы не проходят', async () => {
    const { calls, handler } = setup();
    assert.equal((await handler(post({}, { headers: { Origin: 'https://example.com' } }))).statusCode, 403);
    assert.equal((await handler(post({}, { headers: {} }))).statusCode, 403);
    assert.equal((await handler(post({}, { httpMethod: 'GET' }))).statusCode, 405);
    assert.equal(calls.max.length, 0);
});

test('длинные поля обрезаются, перенос строки в имени не подделывает другие поля', async () => {
    const { calls, handler } = setup();
    await handler(post({ comment: 'а'.repeat(5000), name: 'Иван\nТелефон: 123' }));
    assert.equal(calls.max[0].comment, `${'а'.repeat(3000)}\n(комментарий длиннее, конец обрезан)`);
    assert.equal(calls.max[0].name, 'Иван Телефон: 123');
});

test('текст сообщения: робот помечен, пустые строки полей пропущены', () => {
    const text = leadText({ name: 'Анна', phone: '+79180000000', nuzhno: '', comment: '', otkuda: '', robot: true });
    assert.equal(text, 'Похоже на робота. Заявка с сайта\n\nИмя: Анна\nТелефон: +79180000000');
});

test('шестая заявка с одного адреса за десять минут отклоняется, с другого и позже проходит', async () => {
    let time = 1_000_000;
    const { calls, handler } = setup({ now: () => time });
    const from = (sourceIp) => handler(post({}, { requestContext: { identity: { sourceIp } } })).then((r) => r.statusCode);
    for (let i = 0; i < 5; i += 1) assert.equal(await from('1.1.1.1'), 200);
    assert.equal(await from('1.1.1.1'), 429);
    assert.equal(await from('2.2.2.2'), 200);
    time += 10 * 60 * 1000 + 1;
    assert.equal(await from('1.1.1.1'), 200);
    assert.equal(calls.max.length, 7);
});

test('зависшая отправка прерывается по общему пределу времени', async () => {
    await assert.rejects(withDeadline(new Promise(() => {}), 20), { code: 'DEADLINE' });
    assert.equal(await withDeadline(Promise.resolve('готово'), 20), 'готово');
});

test('форма без JavaScript получает страницу, при ошибке с телефоном', async () => {
    const headers = { Origin: ORIGIN, 'Sec-Fetch-Mode': 'navigate' };
    const good = await setup().handler(post({}, { headers }));
    assert.match(good.headers['Content-Type'], /html/);
    assert.match(good.body, /Заявка принята/);
    const bad = await setup().handler(post({ phone: '1' }, { headers }));
    assert.equal(bad.statusCode, 400);
    assert.match(bad.body, /214-52-76/);
});

/** Почтовый сервер на этом же компьютере. hang: на каком шаге замолчать, 'greeting' или 'data'. */
async function smtp(t, hang) {
    const state = { mail: '', gotMail: false };
    const sockets = new Set();
    let onClose;
    const closed = new Promise((ok) => { onClose = ok; });
    const server = net.createServer((socket) => {
        sockets.add(socket);
        let data = false;
        socket.on('close', onClose);
        socket.on('error', () => {});
        socket.on('data', (chunk) => {
            const text = chunk.toString();
            if (data) {
                state.mail += text;
                if (!state.mail.endsWith('\r\n.\r\n')) return;
                data = false;
                state.gotMail = true;
                if (hang !== 'data') socket.write('250 ok\r\n');
            } else if (/^EHLO/.test(text)) socket.write('250-test\r\n250 AUTH PLAIN\r\n');
            else if (/^AUTH/.test(text)) socket.write('235 ok\r\n');
            else if (/^DATA/.test(text)) { data = true; socket.write('354 go\r\n'); }
            else if (/^QUIT/.test(text)) socket.end('221 bye\r\n');
            else socket.write('250 ok\r\n');
        });
        if (hang !== 'greeting') socket.write('220 test\r\n');
    });
    t.after(async () => {
        for (const socket of sockets) socket.destroy();
        await new Promise((ok) => server.close(ok));
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    return { state, closed, connect: () => net.connect(server.address().port, '127.0.0.1') };
}
const mailEnv = { MAIL_USER: 'test@example.com', MAIL_PASSWORD: 'x' };

test('письмо уходит через настоящий почтовый клиент', async (t) => {
    const { state, connect } = await smtp(t);
    await sendMail({ ...FIELDS, robot: false }, mailEnv, { maxFailed: true, connect, deadline: 5000 });
    assert.match(state.mail, /^To: test@example.com/m);
});

for (const [hang, gotMail] of [['greeting', false], ['data', true]]) {
    test(`почта зависла на шаге ${hang}: ошибка по сроку, соединение оборвано`, { timeout: 10000 }, async (t) => {
        const { state, closed, connect } = await smtp(t, hang);
        await assert.rejects(sendMail({ ...FIELDS, robot: false }, mailEnv, { maxFailed: true, connect, deadline: 1500 }), { code: 'DEADLINE' });
        assert.equal(state.gotMail, gotMail);
        await closed;
    });
}

test('лимит: из цепочки прокси берётся последний адрес, sourceIp важнее, без адреса лимита нет', async () => {
    const send = (handler, forwarded, sourceIp) => handler(post({}, {
        headers: { Origin: ORIGIN, ...(forwarded && { 'X-Forwarded-For': forwarded }) },
        ...(sourceIp && { requestContext: { identity: { sourceIp } } }),
    })).then((res) => res.statusCode);

    const chain = setup().handler;
    for (let i = 0; i < 5; i += 1) assert.equal(await send(chain, `10.0.0.${i}, 5.5.5.5`), 200);
    assert.equal(await send(chain, '10.0.0.9, 5.5.5.5'), 429);
    assert.equal(await send(chain, '10.0.0.9, 6.6.6.6'), 200);

    const source = setup().handler;
    for (let i = 0; i < 5; i += 1) assert.equal(await send(source, `7.7.7.${i}`, '5.5.5.5'), 200);
    assert.equal(await send(source, '8.8.8.8', '5.5.5.5'), 429);

    const unknown = setup().handler;
    for (let i = 0; i < 6; i += 1) assert.equal(await send(unknown), 200);
});
