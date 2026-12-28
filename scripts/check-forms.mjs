/** Не даёт собрать и опубликовать сайт, пока не вписан адрес функции приёма заявок. */
import { LEADS_FUNCTION_ID } from '../src/content/forms.js';

if (!/^[a-z0-9]{20}$/.test(LEADS_FUNCTION_ID)) {
    console.error('В src/content/forms.js нет LEADS_FUNCTION_ID: заявки с сайта не дойдут.');
    process.exit(1);
}
