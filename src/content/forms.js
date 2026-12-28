/**
 * Приём заявок: функция в Yandex Cloud, код в cloud/zayavka/. Она шлёт заявку
 * в группу MAX и на рабочую почту. Адрес открытый, ключи лежат внутри функции.
 */
export const LEADS_FUNCTION_ID = 'd4ekhh4tpsgnaqgtficn';
export const LEADS_URL = `https://functions.yandexcloud.net/${LEADS_FUNCTION_ID}`;

/** Редакция текста согласия (/soglasie/). Поменялся текст - поменять дату. */
export const CONSENT_VERSION = '28.12.2026';
