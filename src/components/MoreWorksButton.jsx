import React from 'react';

/** Крупная кнопка под фотографиями: прежнюю бледную не находили ни клиент, ни мастер. */
export default function MoreWorksButton({ onClick }) {
    return (
        <div className="mt-8 flex justify-center">
            <button
                type="button"
                data-testid="more-works"
                onClick={onClick}
                className="btn-magnetic w-full sm:w-auto min-h-[62px] px-9 rounded-full bg-accent hover:bg-[#B44928] text-white text-[19px] font-bold shadow-lg shadow-accent/30"
            >
                Показать ещё работы
            </button>
        </div>
    );
}
