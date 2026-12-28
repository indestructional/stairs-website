/**
 * Проверки сайта в настоящем браузере: node --test tests/
 * Наружу ничего не уходит: Метрика и функция заявок перехватываются.
 */
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { browserPool } from './helpers/browsers.mjs';

let server, browsers, origin;

before(async () => {
    server = await createServer({ cacheDir: 'node_modules/.vite-site', server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
    await server.listen();
    origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    browsers = await browserPool(4);
});
after(async () => {
    await browsers?.close();
    await server?.close();
});

/** Открывает страницу; отправленные заявки складываются в page.leads. */
async function open(path = '/', { width = 1440, height = 900, agree = true } = {}) {
    const page = await browsers.newPage();
    page.leads = [];
    await page.setViewport({ width, height });
    await page.setRequestInterception(true);
    page.on('request', (req) => {
        const url = req.url();
        if (url.startsWith(origin) || url.startsWith('data:')) return req.continue();
        if (url.includes('functions.yandexcloud.net')) {
            page.leads.push(Object.fromEntries(new URLSearchParams(req.postData() ?? '')));
            return req.respond({ status: 200, headers: { 'Access-Control-Allow-Origin': origin }, contentType: 'application/json', body: page.badReply ? '<html></html>' : '{"ok":true}' });
        }
        return req.abort();
    });
    await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#zayavka form');
    if (agree) await page.$eval('#zayavka input[name=agreed]', (el) => el.click());
    return page;
}
const goals = (page) => page.evaluate(() => (window.ym?.a ?? []).map((a) => [...a]).filter((a) => a[1] === 'reachGoal').map((a) => a[2]));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Вставляет текст в поле целиком, как из буфера обмена или подсказки клавиатуры. */
const insert = async (page, field, text) => {
    await page.focus(`#zayavka input[name=${field}]`);
    await page.keyboard.sendCharacter(text);
};

/** Заполняет форму скриптом за мгновение, как это видно в Вебвизоре. */
const botFill = (page, trap) => page.evaluate((trapValue) => {
    const form = document.querySelector('#zayavka form');
    const set = (name, value) => {
        const el = form.elements[name];
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set('name', 'Елена');
    set('phone', '+79990000000');
    if (trapValue) set('extra_info', trapValue);
    if (!form.elements.agreed.checked) form.elements.agreed.click();
    form.requestSubmit();
}, trap);

// Каждая проверка в своей вкладке, поэтому идут одновременно.
describe('сайт', { concurrency: 4 }, () => {
for (const width of [1440, 390]) {
    test(`фото работы открывается по центру экрана после прокрутки, ${width}px`, async () => {
        const page = await open('/', { width });
        await page.waitForSelector('#works article');
        await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
        await pause(200);
        await page.evaluate(() => document.querySelectorAll('#works article')[4].scrollIntoView({ block: 'center', behavior: 'instant' }));
        await page.waitForFunction(() => document.querySelector('#works').classList.contains('is-visible'));
        await pause(900);
        await page.evaluate(() => document.querySelectorAll('#works article')[4].querySelector('button').click());
        await page.waitForSelector('[role=dialog][aria-modal=true]');
        const box = await page.$eval('[role=dialog][aria-modal=true]', (el) => {
            const r = el.getBoundingClientRect();
            return { top: r.top, height: r.height, screen: innerHeight };
        });
        assert.ok(Math.abs(box.top) < 1 && Math.abs(box.height - box.screen) < 1, `окно не совпало с экраном: ${JSON.stringify(box)}`);
        await page.close();
    });
}

test('кнопка галереи показывает все работы', async () => {
    const page = await open();
    await page.waitForSelector('#works article');
    const total = await page.evaluate(async () => (await (await fetch('/gallery.json')).json()).stairs.length);
    const btn = await page.waitForSelector('[data-testid=more-works]');
    assert.equal(await btn.evaluate((b) => b.textContent), 'Показать ещё работы');
    await btn.evaluate((b) => b.click());
    await page.waitForFunction((n) => document.querySelectorAll('#works article').length === n, {}, total);
    assert.equal(await page.$('[data-testid=more-works]'), null);
    await page.close();
});

test('на сайте нет WhatsApp и Telegram, MAX и телефон остались', async () => {
    for (const path of ['/', '/ceny/']) {
        const page = await open(path);
        const found = await page.evaluate(() => ({
            old: [...document.querySelectorAll('a')].filter((a) => /wa\.me|t\.me/.test(a.href)).length,
            text: /whatsapp|telegram/i.test(document.body.innerText + [...document.querySelectorAll('[aria-label]')].map((e) => e.ariaLabel).join(' ')),
            max: document.querySelectorAll('a[href^="https://max.ru/"]').length,
            tel: document.querySelectorAll('a[href^="tel:"]').length,
        }));
        assert.equal(found.old, 0, path);
        assert.equal(found.text, false, path);
        assert.ok(found.max > 0 && found.tel > 0, path);
        await page.close();
    }
});

test('заявка человека уходит и засчитывается целью', async () => {
    const page = await open();
    await page.type('#zayavka input[name=name]', 'Алексей', { delay: 120 });
    await page.type('#zayavka input[name=phone]', '+79180000000', { delay: 200 });
    await page.click('#zayavka button[type=submit]');
    await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
    assert.equal(page.leads.length, 1);
    assert.equal(page.leads[0].name, 'Алексей');
    assert.equal(page.leads[0].robot, '');
    assert.equal(page.leads[0].phone, '+79180000000');
    assert.deepEqual(await goals(page), ['zayavka']);
    await page.close();
});

for (const [path, width, height] of [['/', 390, 844], ['/ceny/', 360, 740], ['/', 1440, 900]]) {
    test(`после отправки человек видит «Заявка принята», не прокручивая: ${path} ${width}px`, async () => {
        const page = await open(path, { width, height });
        await insert(page, 'name', 'Алексей');
        await insert(page, 'phone', '+79180000000');
        await page.$eval('#zayavka button[type=submit]', (b) => { b.scrollIntoView({ block: 'center', behavior: 'instant' }); b.click(); });
        await page.waitForFunction(() => document.querySelector('#zayavka')?.innerText.includes('Заявка принята'));
        await pause(300);
        const box = await page.$eval('#zayavka h2', (el) => ({ top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom, screen: innerHeight }));
        assert.ok(box.top > 80 && box.bottom < box.screen, `сообщение вне экрана: ${JSON.stringify(box)}`);
        await page.close();
    });
}

for (const [hash, width] of [['faq', 390], ['works', 1440], ['zayavka', 390]]) {
    test(`адрес с #${hash} открывает главную на этом разделе, ${width}px`, async () => {
        const page = await open(`/#${hash}`, { width, agree: false });
        await page.waitForSelector('#works article');
        await pause(800);
        const top = await page.$eval(`#${hash}`, (el) => el.getBoundingClientRect().top);
        assert.ok(top > -5 && top < 200, `раздел на ${Math.round(top)} от верха экрана`);
        await page.close();
    });
}

test('«Записаться на замер» в шапке и меню ведёт к форме той же страницы', async () => {
    for (const width of [390, 1440]) {
        const page = await open('/ceny/', { width, agree: false });
        if (width < 768) await page.$$eval('button[aria-label="Открыть меню"]', (l) => l.find((b) => b.checkVisibility()).click());
        const href = await page.evaluate(() => [...document.querySelectorAll('header a, [role=dialog] a')].find((a) => a.innerText.trim() === 'Записаться на замер').getAttribute('href'));
        assert.equal(href, '#zayavka', `${width}px`);
        await page.close();
    }
});

test('меню доступно на планшете и небольшом ноутбуке', async () => {
    for (const width of [390, 768, 1024, 1200]) {
        const page = await open('/', { width, agree: false });
        const button = await page.evaluateHandle(() => [...document.querySelectorAll('button[aria-label="Открыть меню"]')].find((b) => b.checkVisibility()));
        assert.ok(button.asElement(), `нет кнопки меню, ${width}px`);
        await button.evaluate((b) => b.click());
        const box = await page.$eval('[role=dialog][aria-label="Меню"]', (el) => ({ top: el.getBoundingClientRect().top, height: el.getBoundingClientRect().height, screen: innerHeight }));
        assert.ok(Math.abs(box.top) < 1 && Math.abs(box.height - box.screen) < 1, `меню мимо экрана, ${width}px: ${JSON.stringify(box)}`);
        await page.close();
    }
});

for (const path of ['/', '/lestnicy-iz-duba/']) {
    test(`в открытом фото можно листать пальцем: ${path}`, async () => {
        const page = await open(path, { width: 390, height: 844, agree: false });
        const opener = await page.waitForSelector('#works article button, [data-testid=open-work]');
        await opener.evaluate((b) => { b.scrollIntoView({ block: 'center', behavior: 'instant' }); b.click(); });
        await page.waitForSelector('[role=dialog][aria-modal=true] img');
        const photo = () => page.$eval('[role=dialog][aria-modal=true] img', (img) => img.src);
        const swipe = (dx, dy) => page.$eval('[role=dialog][aria-modal=true] img', (img, x, y) => {
            const touch = (cx, cy) => new Touch({ identifier: 1, target: img, clientX: cx, clientY: cy });
            img.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [touch(200, 300)] }));
            img.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [touch(200 + x, 300 + y)] }));
        }, dx, dy);
        const first = await photo();
        await swipe(-120, 10);
        await page.waitForFunction((src) => document.querySelector('[role=dialog][aria-modal=true] img').src !== src, { timeout: 3000 }, first);
        await swipe(120, 10);
        assert.equal(await photo(), first);
        await swipe(-50, 200);
        assert.equal(await photo(), first, 'движение вверх-вниз не должно листать');
        await page.close();
    });
}

test('без галочки согласия заявка не уходит, с галочкой уходит с редакцией согласия', async () => {
    const page = await open('/', { agree: false });
    assert.equal(await page.$eval('#zayavka input[name=agreed]', (el) => el.checked), false);
    await page.type('#zayavka input[name=name]', 'Алексей', { delay: 120 });
    await page.type('#zayavka input[name=phone]', '+79180000000', { delay: 150 });
    await page.click('#zayavka button[type=submit]');
    await pause(500);
    assert.equal(page.leads.length, 0);
    await page.$eval('#zayavka input[name=agreed]', (el) => el.click());
    await page.click('#zayavka button[type=submit]');
    await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
    assert.match(page.leads[0].consent, /^\d{2}\.\d{2}\.\d{4}$/);
    await page.close();
});

test('страница согласия открывается по ссылке у галочки и называет редакцию', async () => {
    const page = await open('/', { agree: false });
    assert.equal(await page.$eval('#zayavka form a[href="/soglasie/"]', (a) => a.target), '_blank');
    await page.close();
    const consent = await open('/soglasie/', { agree: false });
    const text = await consent.$eval('main', (el) => el.innerText);
    for (const word of ['Оператор', 'Перечень данных', 'Цели обработки', 'Отозвать']) assert.ok(text.includes(word), word);
    const version = await consent.$eval('#zayavka input[name=consent]', (el) => el.value);
    assert.ok(text.includes(`Редакция от ${version}`), version);
    await consent.close();
});

test('неполный номер не отправляется, исправленный уходит', async () => {
    const page = await open();
    await page.type('#zayavka input[name=name]', 'Алексей', { delay: 120 });
    await page.type('#zayavka input[name=phone]', '+7918', { delay: 150 });
    await page.click('#zayavka button[type=submit]');
    await pause(300);
    assert.equal(page.leads.length, 0);
    assert.match(await page.$eval('#zayavka input[name=phone]', (el) => el.validationMessage), /10 цифр/);
    await page.type('#zayavka input[name=phone]', '0000000', { delay: 120 });
    await page.click('#zayavka button[type=submit]');
    await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
    assert.equal(page.leads[0].phone, '+79180000000');
    await page.close();
});

test('ответ 200 без подтверждения не считается заявкой', async () => {
    const page = await open();
    page.badReply = true;
    await page.type('#zayavka input[name=name]', 'Алексей', { delay: 120 });
    await page.type('#zayavka input[name=phone]', '+79180000000', { delay: 150 });
    await page.click('#zayavka button[type=submit]');
    await page.waitForFunction(() => document.body.innerText.includes('Не получилось отправить'));
    assert.deepEqual(await goals(page), []);
    await page.close();
});

test('форма без JavaScript отправляет данные в теле запроса', async () => {
    const page = await open();
    const form = await page.$eval('#zayavka form', (f) => ({ method: f.method, host: new URL(f.action).host, consent: f.elements.consent.value }));
    assert.equal(form.method, 'post');
    assert.equal(form.host, 'functions.yandexcloud.net');
    assert.ok(form.consent);
    await page.close();
});

test('заявка робота доходит до почты с пометкой, цель не засчитывается', async () => {
    const page = await open();
    await botFill(page);
    await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
    assert.equal(page.leads.length, 1);
    assert.equal(page.leads[0].robot, '1');
    assert.deepEqual(await goals(page), []);
    await page.close();
});

test('быстрая отправка с автозаполнением браузера считается заявкой человека', async () => {
    const page = await open();
    // Настоящее автозаполнение в тесте не вызвать, поэтому подменяется только признак :autofill.
    await page.evaluate(() => {
        const orig = Element.prototype.matches;
        Element.prototype.matches = function (sel) {
            return sel === ':autofill' ? this.name === 'phone' : orig.call(this, sel);
        };
    });
    await insert(page, 'name', 'Анна');
    await insert(page, 'phone', '+79180000001');
    await page.click('#zayavka button[type=submit]');
    await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
    assert.equal(page.leads[0].robot, '');
    assert.deepEqual(await goals(page), ['zayavka']);
    await page.close();
});

test('вставка имени и телефона и отправка за две секунды считаются заявкой человека', async () => {
    const page = await open();
    await insert(page, 'name', 'Анна');
    await pause(1000);
    await insert(page, 'phone', '+79180000001');
    await pause(900);
    await page.click('#zayavka button[type=submit]');
    await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
    assert.equal(page.leads[0].robot, '');
    assert.deepEqual(await goals(page), ['zayavka']);
    await page.close();
});

test('робот, который печатает с нечеловеческой скоростью и ждёт, помечается', async () => {
    const page = await open();
    await page.type('#zayavka input[name=name]', 'Елена');
    await page.type('#zayavka input[name=phone]', '+79990000000');
    await pause(4000);
    await page.click('#zayavka button[type=submit]');
    await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
    assert.equal(page.leads[0].robot, '1');
    assert.deepEqual(await goals(page), []);
    await page.close();
});

test('удержанная клавиша не превращает человека в робота', async () => {
    const page = await open();
    await insert(page, 'name', 'Анна');
    await page.focus('#zayavka input[name=phone]');
    // Повторный down без up браузер считает удержанием: event.repeat === true.
    for (let i = 0; i < 15; i += 1) await page.keyboard.down('8');
    await page.keyboard.up('8');
    await pause(1600);
    await page.click('#zayavka button[type=submit]');
    await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
    assert.equal(page.leads[0].robot, '');
    await page.close();
});

test('заполненное скрытое поле тоже помечает заявку', async () => {
    const page = await open();
    await page.type('#zayavka input[name=name]', 'Елена', { delay: 200 });
    await page.type('#zayavka input[name=phone]', '+79990000000', { delay: 250 });
    await botFill(page, 'https://spam.example');
    await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
    assert.equal(page.leads[0].robot, '1');
    assert.deepEqual(await goals(page), []);
    await page.close();
});

for (const [from, to] of [[390, 1024], [1024, 1440]]) {
    test(`меню закрывается при смене ширины ${from} -> ${to}, страница прокручивается`, async () => {
        const page = await open('/', { width: from });
        const menu = await page.evaluateHandle(() => [...document.querySelectorAll('button[aria-label="Открыть меню"]')].find((b) => b.offsetParent));
        await menu.click();
        await page.waitForSelector('[role=dialog][aria-label="Меню"]');
        await page.setViewport({ width: to, height: 900 });
        await pause(300);
        assert.equal(await page.$('[role=dialog][aria-label="Меню"]'), null);
        assert.equal(await page.evaluate(() => document.body.style.overflow), '');
        await page.close();
    });
}

test('меню и окно фото держат фокус внутри и возвращают его на кнопку', async () => {
    const page = await open('/', { width: 390, height: 844 });
    await page.waitForSelector('#works article');
    for (const selector of ['button[aria-label="Открыть меню"]', '#works article button[aria-label^="Открыть во весь экран"]']) {
        const button = await page.evaluateHandle((sel) => [...document.querySelectorAll(sel)].find((b) => b.offsetParent), selector);
        await button.focus();
        await page.keyboard.press('Enter');
        await page.waitForSelector('[role=dialog][aria-modal=true]');
        const inside = () => page.evaluate(() => Boolean(document.activeElement.closest('[role=dialog][aria-modal=true]')));
        assert.ok(await inside(), `${selector}: фокус при открытии`);
        await page.keyboard.down('Shift');
        await page.keyboard.press('Tab');
        await page.keyboard.up('Shift');
        assert.ok(await inside(), `${selector}: Shift+Tab`);
        await page.keyboard.press('Tab');
        assert.ok(await inside(), `${selector}: Tab`);
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('[role=dialog][aria-modal=true]'));
        assert.ok(await button.evaluate((el) => el === document.activeElement), `${selector}: возврат фокуса`);
    }
    await page.close();
});

test('на низком экране видно заголовок «Заявка принята»', async () => {
    const page = await open('/', { width: 568, height: 320 });
    await insert(page, 'name', 'Анна');
    await insert(page, 'phone', '+79180000001');
    await page.click('#zayavka button[type=submit]');
    await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
    await pause(200);
    const box = await page.$eval('#zayavka h2', (el) => ({ top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom }));
    assert.ok(box.top >= 64 && box.bottom <= 340, JSON.stringify(box));
    await page.close();
});

test('раздел из адреса остаётся на экране, если браузер промахнулся, и не держит человека', async () => {
    let page = await open('/#prices', { agree: false });
    await page.waitForSelector('#works article');
    const top = () => page.$eval('#prices', (el) => Math.round(el.getBoundingClientRect().top));
    // Так ведёт себя браузер: докручивает к разделу сам, по разметке до загрузки галереи.
    await page.evaluate(() => window.scrollBy({ top: 660, behavior: 'instant' }));
    await pause(300);
    assert.ok(Math.abs(await top()) < 150, `промах не исправлен: ${await top()}`);
    await page.mouse.move(700, 450);
    await page.mouse.wheel({ deltaY: 700 });
    await pause(600);
    assert.ok(await top() < -300, `страница вернула человека после колеса: ${await top()}`);
    await page.close();

    // Полосу прокрутки человек тянет плавно, и нажатия на неё страница может не увидеть.
    page = await open('/#prices', { agree: false });
    await page.waitForSelector('#works article');
    await page.evaluate(async () => {
        for (let i = 0; i < 15; i += 1) {
            window.scrollBy({ top: 40, behavior: 'instant' });
            await new Promise((r) => requestAnimationFrame(r));
        }
    });
    await pause(300);
    assert.ok(await top() < -300, `страница вернула человека назад: ${await top()}`);
    await page.close();
});
});
