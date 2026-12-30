export function getGradeStyle(gradeName = '') {
    const g = String(gradeName || '').toLowerCase();
    if (g.includes('v-power') || g.includes('vpower') || g.includes('super') || g.includes('súper') || g.includes('premium')) {
        return {
            key: 'super',
            shortLabel: 'V-Power',
            badge: 'bg-rose-100 text-rose-800 border-rose-200',
            solidBand: 'bg-rose-600 text-white',
            accentText: 'text-rose-600',
            iconColor: 'text-rose-600',
            ring: 'border-rose-300',
            dot: 'bg-rose-500'
        };
    }
    if (g.includes('regular') || g.includes('fuelsave reg')) {
        return {
            key: 'regular',
            shortLabel: 'Regular',
            badge: 'bg-amber-100 text-amber-900 border-amber-300',
            solidBand: 'bg-amber-400 text-slate-900',
            accentText: 'text-amber-600',
            iconColor: 'text-amber-500',
            ring: 'border-amber-300',
            dot: 'bg-amber-400'
        };
    }
    if (g.includes('diesel') || g.includes('diésel')) {
        return {
            key: 'diesel',
            shortLabel: 'Diésel',
            badge: 'bg-slate-800 text-white border-slate-700',
            solidBand: 'bg-slate-800 text-white',
            accentText: 'text-slate-700',
            iconColor: 'text-slate-800',
            ring: 'border-slate-400',
            dot: 'bg-slate-800'
        };
    }
    return {
        key: 'other',
        shortLabel: gradeName || 'Producto',
        badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
        solidBand: 'bg-indigo-600 text-white',
        accentText: 'text-indigo-600',
        iconColor: 'text-indigo-600',
        ring: 'border-indigo-300',
        dot: 'bg-indigo-500'
    };
}

export function getPumpStatusMeta(status = 'idle') {
    switch (status) {
        case 'fueling':
            return {
                label: 'Dispensando',
                badge: 'bg-emerald-100 text-emerald-800 border-emerald-300',
                dot: 'bg-emerald-500 animate-ping',
                staticDot: 'bg-emerald-500',
                cardBorder: 'border-emerald-400 bg-emerald-50/30',
                animated: true
            };
        case 'calling':
            return {
                label: 'Manguera levantada',
                badge: 'bg-amber-100 text-amber-800 border-amber-300',
                dot: 'bg-amber-500 animate-ping',
                staticDot: 'bg-amber-500',
                cardBorder: 'border-amber-400 bg-amber-50/30',
                animated: true
            };
        case 'authorized':
            return {
                label: 'Autorizada',
                badge: 'bg-sky-100 text-sky-800 border-sky-300',
                dot: 'bg-sky-500 animate-pulse',
                staticDot: 'bg-sky-500',
                cardBorder: 'border-sky-300 bg-sky-50/20',
                animated: true
            };
        case 'recent_sale':
            return {
                label: 'Despacho reciente',
                badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
                dot: 'bg-indigo-500 animate-pulse',
                staticDot: 'bg-indigo-500',
                cardBorder: 'border-indigo-200 bg-indigo-50/20',
                animated: true
            };
        case 'offline':
            return {
                label: 'Sin señal',
                badge: 'bg-rose-100 text-rose-800 border-rose-200',
                dot: 'bg-rose-500',
                staticDot: 'bg-rose-500',
                cardBorder: 'border-rose-200 bg-rose-50/20',
                animated: false
            };
        default:
            return {
                label: 'Disponible',
                badge: 'bg-slate-100 text-slate-600 border-slate-200',
                dot: 'bg-slate-400',
                staticDot: 'bg-slate-400',
                cardBorder: 'border-slate-200 bg-white',
                animated: false
            };
    }
}

export function formatRelativeSeconds(seconds) {
    if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds))) {
        return 'Sin actividad hoy';
    }
    const s = Math.max(0, Math.floor(Number(seconds)));
    if (s < 60) return `hace ${s}s`;
    const mins = Math.floor(s / 60);
    if (mins < 60) return `hace ${mins} min`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `hace ${hrs}h ${remMins}m` : `hace ${hrs}h`;
}

export function fmtGal(val) {
    const n = parseFloat(val);
    return (Number.isFinite(n) ? n : 0).toLocaleString('en-US', {
        minimumFractionDigits: 3,
        maximumFractionDigits: 3
    });
}
