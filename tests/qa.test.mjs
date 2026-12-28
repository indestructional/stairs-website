/**
 * Независимые проверки сайта в настоящем браузере: node --test tests/qa.test.mjs
 * Наружу ничего не уходит: Метрика и функции заявок перехватываются.
 */
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';

let server, browser, origin;

before(async () => {
    server = await createServer({ cacheDir: 'node_modules/.vite-qa', server: { port: 0, host: '127.0.0.1', watch: { ignored: ['**/.tmp/**'] } }, logLevel: 'error' });
    await server.listen();
    origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
});
after(async () => {
    await browser?.close();
    await server?.close();
});

const PHONE = '+7 (989) 214-52-76';

/** Открывает страницу; отправленные заявки складываются в page.leads. */
async function open(path = '/', { width = 1440, height = 900, fastTimer = false, leadsMode = 'ok' } = {}) {
    const page = await browser.newPage();
    page.leads = [];
    page.leadsMode = leadsMode;
    await page.setViewport({ width, height });
    if (fastTimer) {
        await page.evaluateOnNewDocument(() => {
            const origTimeout = AbortSignal.timeout.bind(AbortSignal);
            AbortSignal.timeout = (ms) => origTimeout(ms === 25000 ? 700 : ms);
        });
    }
    await page.setRequestInterception(true);
    page.on('request', (req) => {
        const url = req.url();
        if (url.startsWith(origin) || url.startsWith('data:')) return req.continue();
        if (url.includes('functions.yandexcloud.net')) {
            page.leads.push(Object.fromEntries(new URLSearchParams(req.postData() ?? '')));
            if (page.leadsMode === 'error') {
                return req.respond({ status: 502, headers: { 'Access-Control-Allow-Origin': origin }, contentType: 'application/json', body: '{"ok":false}' });
            }
            if (page.leadsMode === 'abort') {
                return undefined; // запрос висит, оборвать его должна сама форма
            }
            return req.respond({ status: 200, headers: { 'Access-Control-Allow-Origin': origin }, contentType: 'application/json', body: '{"ok":true}' });
        }
        return req.abort();
    });
    await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#zayavka form');
    return page;
}

const goals = (page) => page.evaluate(() => (window.ym?.a ?? []).map((a) => [...a]).filter((a) => a[1] === 'reachGoal').map((a) => a[2]));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Заполняет имя и телефон в человеческом темпе. */
async function fillHuman(page, name = 'Алексей', phone = '+79180000000') {
    await page.$eval('#zayavka input[name=agreed]', (el) => el.click());
    await page.type('#zayavka input[name=name]', name, { delay: 120 });
    await page.type('#zayavka input[name=phone]', phone, { delay: 150 });
}

describe('qa', { concurrency: 1 }, () => {
    test('ошибка ответа функции заявок показывает телефон, повторная отправка проходит и засчитывает цель один раз', async () => {
        const page = await open('/', { fastTimer: true, leadsMode: 'error' });
        await fillHuman(page);
        await page.click('#zayavka button[type=submit]');

        await page.waitForFunction(() => document.querySelector('#zayavka')?.innerText.includes('Не получилось отправить'));
        const errText = await page.$eval('#zayavka', (el) => el.innerText);
        assert.ok(errText.includes(PHONE), `в сообщении об ошибке нет телефона: ${errText}`);
        assert.equal(page.leads.length, 1);
        assert.deepEqual(await goals(page), []);

        page.leadsMode = 'ok';
        await page.click('#zayavka button[type=submit]');
        await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
        assert.equal(page.leads.length, 2);
        assert.deepEqual(await goals(page), ['zayavka']);
        await page.close();
    });

    test('отсутствие ответа функции заявок (таймаут) показывает телефон, повторная отправка проходит и засчитывает цель один раз', async () => {
        const page = await open('/', { fastTimer: true, leadsMode: 'abort' });
        await fillHuman(page, 'Мария', '+79180000002');
        await page.click('#zayavka button[type=submit]');

        await page.waitForFunction(() => document.querySelector('#zayavka')?.innerText.includes('Не получилось отправить'));
        const errText = await page.$eval('#zayavka', (el) => el.innerText);
        assert.ok(errText.includes(PHONE), `в сообщении об ошибке нет телефона: ${errText}`);
        assert.equal(page.leads.length, 1);
        assert.deepEqual(await goals(page), []);

        page.leadsMode = 'ok';
        await page.click('#zayavka button[type=submit]');
        await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
        assert.equal(page.leads.length, 2);
        assert.deepEqual(await goals(page), ['zayavka']);
        await page.close();
    });

    test('двойное нажатие кнопки отправляет одну заявку', async () => {
        const page = await open('/', { fastTimer: true });
        await fillHuman(page, 'Дмитрий', '+79180000003');
        await page.evaluate(() => {
            const btn = document.querySelector('#zayavka button[type=submit]');
            btn.click();
            btn.click();
        });
        await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
        await pause(200);
        assert.equal(page.leads.length, 1);
        assert.deepEqual(await goals(page), ['zayavka']);
        await page.close();
    });

    test('форма на внутренней странице /ceny/ отправляет заявку с названием страницы в поле otkuda', async () => {
        const page = await open('/ceny/', { fastTimer: true });
        await fillHuman(page, 'Ольга', '+79180000004');
        await page.click('#zayavka button[type=submit]');
        await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
        assert.equal(page.leads.length, 1);
        assert.equal(page.leads[0].otkuda, 'Сколько стоит лестница');
        assert.deepEqual(await goals(page), ['zayavka']);
        await page.close();
    });

    test('папка замера подставляет сохранённую работу в комментарий и отправляет его в заявке', async () => {
        const page = await open('/', { fastTimer: true });
        await page.waitForSelector('#works article');
        const firstWorkTitle = await page.$eval('#works article h3', (el) => el.textContent.trim());

        await page.evaluate(() => {
            const btn = [...document.querySelectorAll('#works article button')]
                .find((b) => b.textContent.includes('Сохранить как ориентир'));
            if (!btn) throw new Error('кнопка «Сохранить как ориентир» не найдена');
            btn.click();
        });
        await page.waitForFunction(() => document.body.innerText.includes('Папка замера · 1'));

        await page.evaluate(() => {
            const openBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Открыть');
            openBtn.click();
        });
        await page.waitForSelector('[role=dialog][aria-label="Папка замера"]');
        const folderMessage = await page.$eval('[role=dialog][aria-label="Папка замера"] pre', (el) => el.textContent.trim());
        assert.ok(folderMessage.includes(firstWorkTitle), `в тексте папки нет названия работы "${firstWorkTitle}": ${folderMessage}`);

        await page.evaluate(() => {
            const btn = [...document.querySelectorAll('[role=dialog][aria-label="Папка замера"] button')]
                .find((b) => b.textContent.includes('Подставить в форму на странице'));
            btn.click();
        });
        await page.waitForFunction(() => !document.querySelector('[role=dialog][aria-label="Папка замера"]'));

        const commentValue = await page.$eval('#zayavka textarea[name=comment]', (el) => el.value.trim());
        assert.equal(commentValue, folderMessage);

        await fillHuman(page, 'Сергей', '+79180000005');
        await page.click('#zayavka button[type=submit]');
        await page.waitForFunction(() => document.body.innerText.includes('Заявка принята'));
        assert.equal(page.leads.length, 1);
        assert.equal(page.leads[0].comment.replace(/\r\n/g, '\n'), folderMessage);
        assert.deepEqual(await goals(page), ['zayavka']);
        await page.close();
    });

    test('фильтры галереи показывают все работы по кнопке «Показать ещё работы», новая работа 1798329600 в «Готовый металлокаркас» и все 7 фото HTTP 200', async () => {
        const page = await open('/');
        await page.waitForSelector('#works article');

        const filterLabels = [
            'Все варианты',
            'Лестница с нуля',
            'Готовый металлокаркас',
            'Залит бетон',
            'Только ограждение',
        ];

        const gallery = await page.evaluate(async () => (await (await fetch('/gallery.json')).json()).stairs);
        const newWork = gallery.find((w) => String(w.id) === '1798329600');
        assert.ok(newWork, 'работа id 1798329600 не найдена в gallery.json');
        assert.equal(newWork.images.length, 7, `ожидалось 7 фото, получено ${newWork.images.length}`);

        const photoStatuses = await page.evaluate(async (imgs) => {
            const results = [];
            for (const src of imgs) {
                const res = await fetch(src);
                results.push({ src, status: res.status });
            }
            return results;
        }, newWork.images);
        for (const p of photoStatuses) {
            assert.equal(p.status, 200, `фото ${p.src} вернуло HTTP ${p.status}`);
        }

        for (const label of filterLabels) {
            await page.evaluate((text) => {
                const btn = [...document.querySelectorAll('#works button')].find((b) => b.textContent.trim() === text);
                if (!btn) throw new Error(`кнопка фильтра "${text}" не найдена`);
                btn.click();
            }, label);
            await pause(100);

            const beforeCount = await page.$$eval('#works article', (els) => els.length);
            const moreBtn = await page.$('[data-testid=more-works]');
            let afterCount = beforeCount;
            if (moreBtn) {
                await moreBtn.evaluate((b) => b.click());
                await page.waitForFunction(() => !document.querySelector('[data-testid=more-works]'));
                afterCount = await page.$$eval('#works article', (els) => els.length);
                assert.ok(afterCount > beforeCount, `фильтр "${label}": после «Показать ещё работы» число карточек не выросло (${beforeCount} -> ${afterCount})`);
            } else {
                assert.ok(beforeCount > 0 && beforeCount <= 6, `фильтр "${label}": нет кнопки «Показать ещё работы», карточек: ${beforeCount}`);
            }

            if (label === 'Все варианты') {
                assert.equal(afterCount, gallery.length, `фильтр «Все варианты»: показано ${afterCount}, в gallery.json ${gallery.length}`);
            }
            if (label === 'Готовый металлокаркас') {
                const hasNewWork = await page.$$eval('#works article img', (imgs) => imgs.some((img) => img.getAttribute('src')?.includes('1798329600')));
                assert.ok(hasNewWork, 'работа id 1798329600 не найдена в фильтре «Готовый металлокаркас»');
            }
        }

        await page.close();
    });

    test('окно фото закрывается по Escape и по фону, прокрутка страницы возвращается', async () => {
        const page = await open('/');
        await page.waitForSelector('#works article');
        await page.evaluate(() => document.querySelectorAll('#works article')[0].scrollIntoView({ block: 'center', behavior: 'instant' }));
        await pause(200);

        // Открытие и закрытие по Escape
        await page.evaluate(() => document.querySelectorAll('#works article')[0].querySelector('button').click());
        await page.waitForSelector('[role=dialog][aria-modal=true]');
        assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');

        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.querySelector('[role=dialog][aria-modal=true]'));
        assert.equal(await page.evaluate(() => document.body.style.overflow), '');

        // Повторное открытие и закрытие кликом по фону
        await page.evaluate(() => document.querySelectorAll('#works article')[0].querySelector('button').click());
        await page.waitForSelector('[role=dialog][aria-modal=true]');
        assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');

        await page.mouse.click(10, 10);
        await page.waitForFunction(() => !document.querySelector('[role=dialog][aria-modal=true]'));
        assert.equal(await page.evaluate(() => document.body.style.overflow), '');

        await page.close();
    });

    for (const width of [360, 390]) {
        test(`ширина ${width}px: нет горизонтальной прокрутки и кнопка MAX не перекрывает кнопку отправки формы`, async () => {
            const page = await open('/', { width, height: 844 });
            await page.waitForSelector('#works article');
            await pause(200);

            const overflow = await page.evaluate(() => ({
                scrollWidth: document.documentElement.scrollWidth,
                innerWidth: window.innerWidth,
            }));
            assert.ok(
                overflow.scrollWidth <= overflow.innerWidth,
                `горизонтальная прокрутка на ${width}px: scrollWidth=${overflow.scrollWidth}, innerWidth=${overflow.innerWidth}`,
            );

            await page.evaluate(() => {
                document.querySelector('#zayavka button[type=submit]').scrollIntoView({ block: 'center', behavior: 'instant' });
            });
            await pause(200);

            const rects = await page.evaluate(() => {
                const submit = document.querySelector('#zayavka button[type=submit]').getBoundingClientRect();
                const maxEl = [...document.querySelectorAll('a[href^="https://max.ru/"], button[aria-label*="MAX"]')]
                    .find((el) => getComputedStyle(el).position === 'fixed');
                const maxBtn = maxEl?.getBoundingClientRect() ?? null;
                return {
                    submit: { left: submit.left, top: submit.top, right: submit.right, bottom: submit.bottom },
                    maxBtn: maxBtn ? { left: maxBtn.left, top: maxBtn.top, right: maxBtn.right, bottom: maxBtn.bottom } : null,
                };
            });
            assert.ok(rects.maxBtn, 'угловая кнопка MAX не найдена');

            const overlap = rects.submit.left < rects.maxBtn.right
                && rects.submit.right > rects.maxBtn.left
                && rects.submit.top < rects.maxBtn.bottom
                && rects.submit.bottom > rects.maxBtn.top;
            assert.equal(
                overlap,
                false,
                `на ${width}px кнопка MAX (${JSON.stringify(rects.maxBtn)}) перекрывает кнопку отправки (${JSON.stringify(rects.submit)})`,
            );

            await page.close();
        });
    }
});
