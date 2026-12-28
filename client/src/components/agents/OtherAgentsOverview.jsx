import { Link } from 'react-router-dom';
import { Cpu, Fingerprint, Video, ArrowRight } from 'lucide-react';

const OtherAgentsOverview = () => {
    const cards = [
        {
            title: 'Conector Wayne Fusion FFC',
            desc: 'Puente local para consultar totalizadores y ventas de dispensadores en estaciones de servicio.',
            to: '/configuracion/fusion-ffc',
            icon: Cpu,
            badge: 'Gasolinera'
        },
        {
            title: 'Conector Biométrico ZKTeco',
            desc: 'Sincronización de marcaciones de asistencia desde relojes ZKTeco locales hacia RRHH.',
            to: '/rh/marcador-digital',
            icon: Fingerprint,
            badge: 'Recursos Humanos'
        },
        {
            title: 'Conector Cámaras CCTV (go2rtc)',
            desc: 'Video en vivo y reproducción de grabaciones (Playback) desde DVRs Hikvision/Dahua/XMEye sin IE ni ActiveX.',
            to: '/seguridad/camaras',
            icon: Video,
            badge: 'Seguridad'
        }
    ];

    return (
        <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Otros Agentes y Conectores del Sistema
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {cards.map((card) => {
                    const Icon = card.icon;
                    return (
                        <Link
                            key={card.to}
                            to={card.to}
                            className="bg-white rounded-2xl border border-slate-200 hover:border-indigo-300 p-4 flex items-center justify-between gap-3 transition-all group shadow-xs"
                        >
                            <div className="flex items-start gap-3">
                                <div className="w-9 h-9 rounded-xl bg-slate-100 group-hover:bg-indigo-100 text-slate-600 group-hover:text-indigo-600 flex items-center justify-center shrink-0 transition-colors">
                                    <Icon size={18} />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-bold text-slate-900 group-hover:text-indigo-700">
                                            {card.title}
                                        </span>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                            {card.badge}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        {card.desc}
                                    </p>
                                </div>
                            </div>
                            <ArrowRight size={16} className="text-slate-400 group-hover:text-indigo-600 shrink-0" />
                        </Link>
                    );
                })}
            </div>
        </div>
    );
};

export default OtherAgentsOverview;
