import { useMemo, useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { ChevronLeft, ChevronRight, RefreshCw, CalendarDays, Loader2 } from 'lucide-react';

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MONTH_NAMES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

function pad2(n) {
    return String(n).padStart(2, '0');
}

const CctvRecordingCalendar = ({ cameraId, selectedDate, onSelectDate }) => {
    const initialParts = String(selectedDate || '').split('-');
    const now = new Date();
    const [year, setYear] = useState(Number(initialParts[0]) || now.getFullYear());
    const [month, setMonth] = useState(Number(initialParts[1]) || (now.getMonth() + 1));

    useEffect(() => {
        if (!selectedDate) return;
        const [y, m] = selectedDate.split('-').map(Number);
        if (y && m) {
            setYear(y);
            setMonth(m);
        }
    }, [selectedDate]);

    const { data, isFetching, refetch } = useQuery({
        queryKey: ['cctv-recording-days', cameraId, year, month],
        queryFn: async () => {
            const res = await axios.get(`/api/cctv/cameras/${cameraId}/recording-days`, {
                params: { year, month }
            });
            return res.data;
        },
        enabled: Boolean(cameraId),
        staleTime: 60 * 1000
    });

    const supported = Boolean(data?.supported);
    const daysSet = useMemo(() => new Set(
        Array.isArray(data?.daysWithRecording) ? data.daysWithRecording.map(Number) : []
    ), [data]);

    const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const firstWeekdayMon = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;

    const cells = [];
    for (let i = 0; i < firstWeekdayMon; i++) cells.push(null);
    for (let d = 1; d <= totalDays; d++) cells.push(d);

    const handlePrevMonth = () => {
        if (month === 1) {
            setYear(y => y - 1);
            setMonth(12);
        } else {
            setMonth(m => m - 1);
        }
    };
    const handleNextMonth = () => {
        if (month === 12) {
            setYear(y => y + 1);
            setMonth(1);
        } else {
            setMonth(m => m + 1);
        }
    };

    const todayStr = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;

    return (
        <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <CalendarDays size={14} className="text-indigo-600" />
                    <span>{MONTH_NAMES[month - 1]} {year}</span>
                </div>
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={handlePrevMonth}
                        className="p-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600"
                        title="Mes anterior"
                    >
                        <ChevronLeft size={13} />
                    </button>
                    <button
                        type="button"
                        onClick={handleNextMonth}
                        className="p-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600"
                        title="Mes siguiente"
                    >
                        <ChevronRight size={13} />
                    </button>
                    <button
                        type="button"
                        onClick={() => refetch()}
                        disabled={isFetching || !cameraId}
                        className="p-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 disabled:opacity-40"
                        title="Actualizar días con grabación"
                    >
                        {isFetching ? <Loader2 size={13} className="animate-spin text-indigo-600" /> : <RefreshCw size={13} />}
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center">
                {WEEKDAYS.map(w => (
                    <div key={w} className="text-[10px] font-bold text-slate-400 uppercase py-0.5">{w}</div>
                ))}
                {cells.map((day, idx) => {
                    if (!day) return <div key={`empty-${idx}`} />;
                    const dateVal = `${year}-${pad2(month)}-${pad2(day)}`;
                    const isSelected = dateVal === selectedDate;
                    const isToday = dateVal === todayStr;
                    const hasRec = supported && daysSet.has(day);
                    const noRec = supported && !daysSet.has(day);

                    let cls = 'relative h-9 sm:h-8 min-w-0 rounded-lg text-[11px] font-bold flex flex-col items-center justify-center transition-colors border ';
                    if (isSelected) {
                        cls += 'bg-indigo-600 text-white border-indigo-600 shadow-xs';
                    } else if (hasRec) {
                        cls += 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100';
                    } else if (noRec) {
                        cls += 'bg-slate-50/70 text-slate-300 border-transparent hover:bg-slate-100 hover:text-slate-500';
                    } else {
                        cls += 'bg-white text-slate-700 border-slate-100 hover:bg-slate-50';
                    }
                    if (isToday && !isSelected) cls += ' ring-1 ring-indigo-300';

                    return (
                        <button
                            key={dateVal}
                            type="button"
                            onClick={() => onSelectDate && onSelectDate(dateVal)}
                            title={supported ? (hasRec ? 'Con grabación' : 'Sin grabación') : 'Seleccionar día'}
                            className={cls}
                        >
                            <span>{day}</span>
                            {hasRec && (
                                <span className={`w-1 h-1 rounded-full ${isSelected ? 'bg-white' : 'bg-emerald-500'}`} />
                            )}
                        </button>
                    );
                })}
            </div>

            <div className="flex items-center justify-between gap-x-3 gap-y-1 text-[10px] font-semibold text-slate-500 pt-1 flex-wrap">
                <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" /> Con grabación
                </span>
                <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-slate-200" /> Sin grabación
                </span>
                <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-indigo-600" /> Seleccionado
                </span>
            </div>

            {cameraId && !isFetching && data && !supported && (
                <p className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-1.5 leading-snug">
                    {data.hint || 'El DVR no expuso disponibilidad mensual ISAPI. Puede elegir cualquier fecha manualmente.'}
                </p>
            )}
        </div>
    );
};

export default CctvRecordingCalendar;
