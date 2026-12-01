export const COMIDA_VISTA_COLORS = {
    amber: {
        label: 'Ámbar',
        topBar: 'bg-amber-500',
        dot: 'bg-amber-500',
        badge: 'bg-amber-100 text-amber-800 border-amber-200',
        softBg: 'bg-amber-50/70',
        ring: 'ring-amber-400',
        tabActive: 'bg-amber-500 text-white border-amber-500 shadow-sm'
    },
    orange: {
        label: 'Naranja',
        topBar: 'bg-orange-500',
        dot: 'bg-orange-500',
        badge: 'bg-orange-100 text-orange-800 border-orange-200',
        softBg: 'bg-orange-50/70',
        ring: 'ring-orange-400',
        tabActive: 'bg-orange-500 text-white border-orange-500 shadow-sm'
    },
    rose: {
        label: 'Rojo / Rosa',
        topBar: 'bg-rose-500',
        dot: 'bg-rose-500',
        badge: 'bg-rose-100 text-rose-800 border-rose-200',
        softBg: 'bg-rose-50/70',
        ring: 'ring-rose-400',
        tabActive: 'bg-rose-500 text-white border-rose-500 shadow-sm'
    },
    emerald: {
        label: 'Verde',
        topBar: 'bg-emerald-500',
        dot: 'bg-emerald-500',
        badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        softBg: 'bg-emerald-50/70',
        ring: 'ring-emerald-400',
        tabActive: 'bg-emerald-500 text-white border-emerald-500 shadow-sm'
    },
    indigo: {
        label: 'Índigo',
        topBar: 'bg-indigo-600',
        dot: 'bg-indigo-600',
        badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
        softBg: 'bg-indigo-50/70',
        ring: 'ring-indigo-500',
        tabActive: 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
    },
    sky: {
        label: 'Celeste',
        topBar: 'bg-sky-500',
        dot: 'bg-sky-500',
        badge: 'bg-sky-100 text-sky-800 border-sky-200',
        softBg: 'bg-sky-50/70',
        ring: 'ring-sky-400',
        tabActive: 'bg-sky-500 text-white border-sky-500 shadow-sm'
    },
    violet: {
        label: 'Violeta',
        topBar: 'bg-violet-500',
        dot: 'bg-violet-500',
        badge: 'bg-violet-100 text-violet-800 border-violet-200',
        softBg: 'bg-violet-50/70',
        ring: 'ring-violet-400',
        tabActive: 'bg-violet-500 text-white border-violet-500 shadow-sm'
    },
    slate: {
        label: 'Pizarra',
        topBar: 'bg-slate-600',
        dot: 'bg-slate-600',
        badge: 'bg-slate-100 text-slate-800 border-slate-300',
        softBg: 'bg-slate-50',
        ring: 'ring-slate-400',
        tabActive: 'bg-slate-800 text-white border-slate-800 shadow-sm'
    }
};

export const getComidaColor = (colorKey) =>
    COMIDA_VISTA_COLORS[colorKey] || COMIDA_VISTA_COLORS.amber;
