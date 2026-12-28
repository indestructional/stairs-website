/**
 * Обход собранного сайта глазами посетителя: node scripts/obhod.mjs [папка для снимков]
 * Открывает все страницы на пяти ширинах, нажимает каждую кнопку, проходит по
 * якорям и ищет то, что обычный тест не замечает: экран уехал от результата,
 * кнопку что-то перекрыло, картинка не открылась, текст обрезан.
 * Перед запуском нужна сборка (npm run build). Наружу ничего не уходит.
 */
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';
import puppeteer from 'puppeteer';
import { ALL_PAGES } from '../src/content/landings.js';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const PATHS = ['/', ...ALL_PAGES.map((p) => `/${p.slug}/`)];
const SIZES = [[360, 740], [390, 844], [768, 1024], [1024, 768], [1440, 900]];
const TABS = 5;

const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const found = new Map();
const report = (kind, where, what) => {
    const key = `${kind}: ${what}`;
    found.set(key, [...(found.get(key) ?? []), where]);
};

async function open(browser, path, [width, height]) {
    const mobile = width < 1024;
    const page = await browser.newPage();
    const where = `${path} ${width}`;
    await page.setViewport({ width, height, isMobile: mobile, hasTouch: mobile });
    await page.setRequestInterception(true);
    page.on('request', (req) => {
        const url = req.url();
        if (url.startsWith(origin) || url.startsWith('data:')) return req.continue();
        if (url.includes('functions.yandexcloud.net')) return req.respond({ status: page.fail ? 502 : 200, headers: { 'Access-Control-Allow-Origin': origin }, contentType: 'application/json', body: `{"ok":${!page.fail}}` });
        return req.abort();
    });
    page.on('pageerror', (e) => report('ошибка скрипта', where, e.message));
    page.on('response', (r) => { if (r.url().startsWith(origin) && r.status() >= 400) report('не найдено', where, r.url().replace(origin, '')); });
    await page.goto(origin + path, { waitUntil: 'load' });
    await page.waitForSelector('footer');
    await pause(500);
    return page;
}

/** Прокручивает страницу до низа, чтобы загрузились ленивые картинки и появились секции. */
const scrollAll = (page) => page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += innerHeight * 0.8) {
        scrollTo({ top: y, behavior: 'instant' });
        await new Promise((r) => setTimeout(r, 60));
    }
    await new Promise((r) => setTimeout(r, 700));
});

/** Вид страницы: ширина, картинки, обрезанный текст, перекрытые и мелкие кнопки. */
async function look(browser, path, size) {
    const page = await open(browser, path, size);
    const where = `${path} ${size[0]}`;
    await scrollAll(page);
    const problems = await page.evaluate(async () => {
        const out = [];
        const name = (el) => `${el.tagName.toLowerCase()} «${(el.getAttribute('aria-label') || el.innerText || el.name || '').trim().replace(/\s+/g, ' ').slice(0, 50)}»`;
        if (document.documentElement.scrollWidth > innerWidth + 1) out.push(['горизонтальная прокрутка', `${document.documentElement.scrollWidth}`]);
        for (const img of document.images) if (img.complete && !img.naturalWidth) out.push(['картинка не открылась', img.src]);
        const visible = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().width > 1;
        for (const el of document.querySelectorAll('h1,h2,h3,p,a,button,label,td,th,li,pre')) {
            if (!visible(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.right > innerWidth + 1 || r.left < -1) out.push(['выходит за экран', name(el)]);
            const st = getComputedStyle(el);
            if (el.scrollWidth > el.clientWidth + 2 && st.overflowX !== 'visible' && st.display !== 'inline') out.push(['текст обрезан', name(el)]);
        }
        for (const el of document.querySelectorAll('a,button,input,select,textarea')) {
            if (!visible(el) || el.closest('[aria-hidden=true]') || el.type === 'hidden') continue;
            if (getComputedStyle(el).position !== 'fixed') el.scrollIntoView({ block: 'center', behavior: 'instant' });
            const r = el.getClientRects()[0];
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (top && top !== el && !el.contains(top) && !top.contains(el)) out.push(['кнопку перекрывает другой элемент', `${name(el)} под ${name(top)}`]);
            if (innerWidth < 1024 && getComputedStyle(el).display !== 'inline' && !el.closest('label') && el.innerText.trim().length < 3 && Math.min(r.width, r.height) < 30) out.push(['мелко для пальца', `${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`]);
            if (innerWidth < 1024 && /INPUT|SELECT|TEXTAREA/.test(el.tagName) && el.type !== 'checkbox' && el.type !== 'range' && parseFloat(getComputedStyle(el).fontSize) < 16) out.push(['iPhone приблизит страницу: шрифт поля меньше 16', name(el)]);
        }
        const menu = [...document.querySelectorAll('header a[href*="#prices"], button[aria-label="Открыть меню"]')].some(visible);
        if (!menu) out.push(['нет ни меню, ни кнопки меню', '']);
        return out;
    });
    problems.forEach(([kind, what]) => report(kind, where, what));
    if (shots) {
        await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
        await page.screenshot({ path: `${shots}/${size[0]}${path.replace(/\//g, '_')}.jpg`, type: 'jpeg', quality: 60, fullPage: true });
    }
    await page.close();
}

/** Нажимает каждую кнопку страницы: нажатое место не должно уехать с экрана. */
async function clickAll(browser, path, size) {
    const page = await open(browser, path, size);
    const where = `${path} ${size[0]}`;
    await scrollAll(page);
    const count = await page.$$eval('button', (l) => l.length);
    for (let i = 0; i < count; i += 1) {
        const before = await page.evaluate((n) => {
            const el = document.querySelectorAll('button')[n];
            if (!el || el.type === 'submit' || !el.checkVisibility({ visibilityProperty: true })) return null;
            window.scrolledFrom = 0;
            el.scrollIntoView({ block: 'center', behavior: 'instant' });
            window.pressed = el;
            const y = scrollY;
            const label = (el.getAttribute('aria-label') || el.innerText).trim().replace(/\s+/g, ' ').slice(0, 50);
            el.click();
            return { y, label };
        }, i);
        if (!before) continue;
        await pause(120);
        const after = await page.evaluate(() => {
            const el = window.pressed;
            const r = el.getBoundingClientRect();
            const dialog = document.querySelector('[role=dialog][aria-modal=true], .fixed.inset-0');
            let box = null;
            if (dialog) { const d = dialog.getBoundingClientRect(); box = Math.abs(d.top) < 2 && Math.abs(d.height - innerHeight) < 2; }
            return { y: scrollY, gone: el.isConnected && (r.bottom < 0 || r.top > innerHeight), box };
        });
        if (after.gone) report('нажатая кнопка уехала с экрана', where, `«${before.label}»`);
        if (after.box === false) report('окно открылось мимо экрана', where, `«${before.label}»`);
        if (after.box !== null) {
            await page.keyboard.press('Escape');
            await pause(80);
            const left = await page.evaluate(() => ({ open: Boolean(document.querySelector('.fixed.inset-0')), lock: document.body.style.overflow, y: scrollY }));
            if (left.open) { report('окно не закрылось по Escape', where, `«${before.label}»`); await page.evaluate(() => document.querySelector('.fixed.inset-0 button[aria-label^="Закрыть"]')?.click()); }
            if (left.lock) report('прокрутка осталась заблокированной', where, `«${before.label}»`);
            if (Math.abs(left.y - after.y) > 5) report('после окна страница прыгнула', where, `«${before.label}»`);
        }
    }
    await page.close();
}

/** Переход к разделу: заголовок раздела должен оказаться под шапкой и на экране. */
async function anchors(browser, from, size) {
    const page = await open(browser, from, size);
    const list = await page.$$eval('a[href*="#"]', (l) => [...new Set(l.map((a) => a.getAttribute('href')))]);
    await page.close();
    for (const href of list) {
        const p = await open(browser, from, size);
        const where = `${from} ${size[0]}`;
        const inMenu = size[0] < 768 && href.startsWith('/#');
        if (inMenu) { await p.$$eval('button[aria-label="Открыть меню"]', (l) => l.find((b) => b.checkVisibility()).click()); await pause(150); }
        const moved = href.startsWith('/#') && from !== '/' ? p.waitForNavigation({ waitUntil: 'load' }).catch(() => {}) : null;
        await p.evaluate((h) => { const all = [...document.querySelectorAll(`a[href="${h}"]`)]; (all.find((a) => a.closest('[role=dialog]')) ?? all[0]).click(); }, href);
        await moved;
        await pause(2200);
        const at = await p.evaluate((id) => {
            const el = document.getElementById(id);
            if (!el) return 'нет такого раздела';
            const h = el.querySelector('h2,h1') ?? el;
            const r = h.getBoundingClientRect();
            const shut = getComputedStyle(el).opacity;
            const cover = document.elementFromPoint(innerWidth / 2, Math.max(1, r.top + 4));
            if (r.top < 0 || r.top > innerHeight * 0.75) return `заголовок не на экране (${Math.round(r.top)} из ${innerHeight})`;
            if (cover?.closest('header')) return 'заголовок под шапкой';
            return shut < 1 ? `раздел прозрачный (${shut})` : null;
        }, href.split('#')[1]);
        if (at) report('переход к разделу', where, `${href}: ${at}`);
        await p.close();
    }
}

/** Заявка: после ответа человек видит результат, не прокручивая. */
async function lead(browser, path, size, fail) {
    const page = await open(browser, path, size);
    page.fail = fail;
    await page.evaluate(() => {
        const form = document.querySelector('#zayavka form');
        for (const [k, v] of [['name', 'Тест'], ['phone', '+79180000000']]) {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(form.elements[k], v);
            form.elements[k].dispatchEvent(new Event('input', { bubbles: true }));
        }
        form.elements.agreed.click();
        form.querySelector('[type=submit]').scrollIntoView({ block: 'center', behavior: 'instant' });
        form.querySelector('[type=submit]').click();
    });
    await pause(1500);
    const seen = await page.evaluate((text) => {
        const el = [...document.querySelectorAll('#zayavka h2, #zayavka p')].find((e) => e.innerText.includes(text));
        if (!el) return 'сообщения нет';
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= innerHeight ? null : `сообщение вне экрана (${Math.round(r.top)} из ${innerHeight})`;
    }, fail ? 'Не получилось' : 'Заявка принята');
    if (seen) report(fail ? 'ошибка отправки' : 'заявка принята', `${path} ${size[0]}`, seen);
    await page.close();
}

/** Папка замера: после «Подставить в форму» форма на экране, прокрутка свободна. */
async function folder(browser, size) {
    const page = await open(browser, '/', size);
    const press = (text) => page.evaluate((t) => { const b = [...document.querySelectorAll('button')].find((el) => el.innerText.includes(t)); b.scrollIntoView({ block: 'center', behavior: 'instant' }); b.click(); }, text);
    await page.waitForSelector('#works article');
    await press('Сохранить как ориентир');
    await pause(500);
    await press('Открыть');
    await pause(300);
    await press('Подставить в форму');
    await pause(2500);
    const bad = await page.evaluate(() => {
        const r = document.querySelector('#zayavka').getBoundingClientRect();
        if (document.body.style.overflow) return 'прокрутка заблокирована';
        return r.top > -20 && r.top < innerHeight * 0.5 ? null : `форма не на экране (${Math.round(r.top)} из ${innerHeight})`;
    });
    if (bad) report('папка замера', `/ ${size[0]}`, bad);
    await page.close();
}

const jobs = [];
for (const size of [SIZES[1], SIZES[4]]) jobs.push((browser) => folder(browser, size));
for (const size of SIZES) for (const path of PATHS) jobs.push((browser) => look(browser, path, size));
for (const size of [SIZES[1], SIZES[4]]) for (const path of ['/', '/ceny/', '/lestnicy-iz-duba/', '/besedki-terrasy-izdeliya-iz-dereva/']) jobs.unshift((browser) => clickAll(browser, path, size));
for (const size of [SIZES[1], SIZES[4]]) for (const path of ['/', '/lestnicy-iz-duba/']) jobs.unshift((browser) => anchors(browser, path, size));
for (const size of [SIZES[0], SIZES[1], SIZES[4]]) for (const path of ['/', '/ceny/']) for (const fail of [false, true]) jobs.push((browser) => lead(browser, path, size, fail));

await Promise.all(Array.from({ length: TABS }, async () => {
    // Своя программа браузера на поток: в фоновой вкладке плавная прокрутка не доигрывает.
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
    for (let job = jobs.shift(); job; job = jobs.shift()) await job(browser).catch((e) => report('обход сорвался', '', `${e.message.slice(0, 200)} ${e.stack.split('\n').find((l) => l.includes('obhod')) ?? ''}`));
    await browser.close();
}));
await server.close();

for (const [what, where] of [...found].sort()) console.log(`${what}\n    ${where.length} раз: ${[...new Set(where)].slice(0, 6).join('; ')}`);
console.log(found.size ? `Находок: ${found.size}` : 'Замечаний нет');
process.exit(found.size ? 1 : 0);
