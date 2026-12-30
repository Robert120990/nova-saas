import { useMemo } from 'react';

const TICKS = [0, 3, 6, 9, 12, 15, 18, 21, 24];
const SECONDS_IN_DAY = 24 * 60 * 60;

function parseSecondsOfDay(dateTimeStr) {
    const m = String(dateTimeStr || '').match(/T(\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return null;
    const h = Number(m[1]);
    const mi = Number(m[2]);
    const s = Number(m[3] || 0);
    return Math.max(0, Math.min(SECONDS_IN_DAY, h * 3600 + mi * 60 + s));
}

function secondsToHhMmSs(totalSec) {
    const clamped = Math.max(0, Math.min(SECONDS_IN_DAY - 1, Math.floor(totalSec)));
    const h = Math.floor(clamped / 3600);
    const m = Math.floor((clamped % 3600) / 60);
    const s = clamped % 60;
    const pad = n => String(n).padStart(2, '0');
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

const CctvPlaybackTimeline = ({ segments = [], activeStart = null, activeEnd = null, onSelectTime }) => {
    const bars = useMemo(() => {
        return (Array.isArray(segments) ? segments : []).map((seg, idx) => {
            const s = parseSecondsOfDay(seg.startTime);
            const e = parseSecondsOfDay(seg.endTime);
            if (s === null || e === null || e <= s) return null;
            return {
                key: `${seg.startTime}-${idx}`,
                left: (s / SECONDS_IN_DAY) * 100,
                width: Math.max(0.35, ((e - s) / SECONDS_IN_DAY) * 100),
                title: `${secondsToHhMmSs(s)} → ${secondsToHhMmSs(e)}`
            };
        }).filter(Boolean);
    }, [segments]);

    const activeWindow = useMemo(() => {
        const s = parseSecondsOfDay(activeStart);
        const e = parseSecondsOfDay(activeEnd);
        if (s === null || e === null || e <= s) return null;
        return {
            left: (s / SECONDS_IN_DAY) * 100,
            width: Math.max(0.4, ((e - s) / SECONDS_IN_DAY) * 100)
        };
    }, [activeStart, activeEnd]);

    const handleClick = (e) => {
        if (!onSelectTime) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        onSelectTime(secondsToHhMmSs(ratio * SECONDS_IN_DAY));
    };

    return (
        <div className="bg-slate-950 px-3.5 py-2.5 border-t border-slate-800 space-y-1.5 select-none">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-400 font-semibold">
                <span>Línea de tiempo 24h (clic para ir a hora exacta)</span>
                <span className="inline-flex items-center gap-2">
                    <span className="inline-flex items-center gap-1">
                        <span className="w-2.5 h-2 rounded-xs bg-emerald-500/90" /> Grabado
                    </span>
                    <span className="inline-flex items-center gap-1">
                        <span className="w-2.5 h-2 rounded-xs bg-indigo-500" /> Rango activo
                    </span>
                </span>
            </div>

            <div
                onClick={handleClick}
                role="slider"
                tabIndex={0}
                aria-label="Línea de tiempo de grabación de 24 horas"
                aria-valuemin={0}
                aria-valuemax={24}
                aria-valuenow={0}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') e.preventDefault();
                }}
                className="relative h-9 sm:h-7 touch-manipulation rounded-lg bg-slate-800 border border-slate-700 cursor-pointer overflow-hidden"
            >
                {bars.map(b => (
                    <div
                        key={b.key}
                        title={b.title}
                        style={{ left: `${b.left}%`, width: `${b.width}%` }}
                        className="absolute top-1 bottom-1 bg-emerald-500/80 rounded-xs"
                    />
                ))}
                {activeWindow && (
                    <div
                        style={{ left: `${activeWindow.left}%`, width: `${activeWindow.width}%` }}
                        className="absolute top-0 bottom-0 bg-indigo-500/35 border-x-2 border-indigo-400 pointer-events-none"
                    />
                )}
            </div>

            <div className="flex items-center justify-between text-[9px] font-mono text-slate-500">
                {TICKS.map((h, idx) => (
                    <span key={h} className={idx % 2 === 1 ? 'hidden sm:inline' : ''}>
                        {String(h).padStart(2, '0')}:00
                    </span>
                ))}
            </div>
        </div>
    );
};

export default CctvPlaybackTimeline;
