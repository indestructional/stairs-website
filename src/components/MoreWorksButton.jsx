import React from 'react';

/** 1 работу, 2 работы, 5 работ. */
const plural = (n) => {
    if (n % 100 >= 11 && n % 100 <= 14) return 'работ';
    if (n % 10 === 1) return 'работу';
    return n % 10 >= 2 && n % 10 <= 4 ? 'работы' : 'работ';
};

/** Крупная кнопка под фотографиями: прежнюю бледную не находили ни клиент, ни мастер. */
export default function MoreWorksButton({ count, onClick }) {
    return (
        <div className="mt-8 flex justify-center">
            <button
                type="button"
                data-testid="more-works"
                onClick={onClick}
                className="btn-magnetic w-full sm:w-auto min-h-[62px] px-9 rounded-full bg-accent hover:bg-[#B44928] text-white text-[19px] font-bold shadow-lg shadow-accent/30"
            >
                Показать ещё {count} {plural(count)}
            </button>
        </div>
    );
}
