import React from 'react';
import { Send } from 'lucide-react';
import { MESSENGERS } from '../content/messengers.js';

function WhatsAppIcon({ size = 20 }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
        </svg>
    );
}

function MaxIcon({ size = 20, white = true }) {
    return (
        <svg width={size} height={size} viewBox="0 0 1000 1000" fill="none" aria-hidden="true">
            {!white && (
                <defs>
                    <linearGradient id="maxGradient" x1="117.847" x2="1000" y1="760.536" y2="500" gradientUnits="userSpaceOnUse">
                        <stop offset="0" stopColor="#4cf" />
                        <stop offset=".662" stopColor="#53e" />
                        <stop offset="1" stopColor="#93d" />
                    </linearGradient>
                </defs>
            )}
            {!white && <rect width="1000" height="1000" fill="url(#maxGradient)" rx="250" />}
            <path
                fill={white ? 'currentColor' : '#fff'}
                fillRule="evenodd"
                d="M508.211 878.328c-75.007 0-109.864-10.95-170.453-54.75-38.325 49.275-159.686 87.783-164.979 21.9 0-49.456-10.95-91.248-23.36-136.873-14.782-56.21-31.572-118.807-31.572-209.508 0-216.626 177.754-379.597 388.357-379.597 210.785 0 375.947 171.001 375.947 381.604.707 207.346-166.595 376.118-373.94 377.224m3.103-571.585c-102.564-5.292-182.499 65.7-200.201 177.024-14.6 92.162 11.315 204.398 33.397 210.238 10.585 2.555 37.23-18.98 53.837-35.587a189.8 189.8 0 0 0 92.71 33.032c106.273 5.112 197.08-75.794 204.215-181.95 4.154-106.382-77.67-196.486-183.958-202.574Z"
            />
        </svg>
    );
}

export function MessengerIcon({ id, size = 20 }) {
    if (id === 'whatsapp') return <WhatsAppIcon size={size} />;
    if (id === 'telegram') return <Send size={size - 1} />;
    return <MaxIcon size={size} white />;
}

/** Ссылки на мессенджеры внутри фразы: «WhatsApp, Telegram или MAX». */
export function MessengerLinks({ className }) {
    return MESSENGERS.map((m, i) => (
        <React.Fragment key={m.id}>
            {i > 0 && (i === MESSENGERS.length - 1 ? ' или ' : ', ')}
            <a href={m.url} target="_blank" rel="noopener noreferrer" className={className}>{m.name}</a>
        </React.Fragment>
    ));
}
