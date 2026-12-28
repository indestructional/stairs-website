/**
 * Несколько постоянных браузеров, в каждом одна страница за раз.
 * Вкладки одного браузера мешают друг другу: в фоновой стоят прокрутка и анимации.
 * Запускать браузер на каждую проверку тоже нельзя: на Windows запуск иногда зависает.
 */
import puppeteer from 'puppeteer';

const WAIT_MS = 45000;

export async function browserPool(size) {
    const all = [];
    for (let i = 0; i < size; i += 1) all.push(await puppeteer.launch({ headless: true, args: ['--no-sandbox'] }));
    const free = [...all];
    const queue = [];
    const release = (browser) => { const next = queue.shift(); if (next) next(browser); else free.push(browser); };

    return {
        /** Новая страница; page.close() возвращает браузер следующей проверке. */
        async newPage() {
            const browser = free.pop() ?? await new Promise((ok, fail) => {
                const timer = setTimeout(() => {
                    queue.splice(queue.indexOf(take), 1);
                    fail(new Error('нет свободного браузера: другие проверки не закрыли страницу'));
                }, WAIT_MS);
                const take = (b) => { clearTimeout(timer); ok(b); };
                queue.push(take);
            });
            const page = await browser.newPage();
            const close = page.close.bind(page);
            let closed = false;
            page.close = async () => {
                if (closed) return;
                closed = true;
                try { await close(); } finally { release(browser); }
            };
            return page;
        },
        close: () => Promise.all(all.map((b) => b.close())),
    };
}
