import { Volume2, VolumeX, Gauge, Radio } from 'lucide-react';

const PLAYBACK_SPEEDS = [1, 2, 4, 6, 8, 16];

const CctvPlaybackControlsBar = ({
    mode = 'live',
    status = 'idle',
    streamMode = 'mse',
    playbackRate = 1,
    onChangePlaybackRate,
    muted = true,
    onToggleMute,
    hasAudio = false,
    audioTranscodeAvailable = false,
    audioTranscode = false,
    onToggleAudioTranscode,
    volume = 1,
    onChangeVolume
}) => {
    const canControlAudio = streamMode === 'mse' && status === 'live';

    if (mode !== 'playback') {
        if (!canControlAudio) return null;
        return (
            <div className="bg-slate-900/95 border-t border-slate-800 px-2.5 py-1.5 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 min-w-0">
                    <button
                        type="button"
                        onClick={onToggleMute}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition-colors border ${
                            !muted && hasAudio
                                ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/40'
                                : hasAudio
                                    ? 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                                    : 'bg-slate-800/60 text-slate-500 border-slate-700/60 hover:text-slate-300'
                        }`}
                        title={
                            hasAudio
                                ? (muted ? 'Activar audio' : 'Silenciar audio')
                                : 'Cámara sin pista de audio compatible en MSE'
                        }
                    >
                        {muted || !hasAudio ? <VolumeX size={12} /> : <Volume2 size={12} />}
                        <span>{hasAudio ? (muted ? 'Silencio' : 'Audio') : 'Sin audio'}</span>
                    </button>
                    {!hasAudio && audioTranscodeAvailable && onToggleAudioTranscode && (
                        <button
                            type="button"
                            onClick={onToggleAudioTranscode}
                            className={`px-2 py-1 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 border transition-colors ${
                                audioTranscode
                                    ? 'bg-indigo-600 text-white border-indigo-500'
                                    : 'bg-slate-800 text-indigo-300 border-slate-700 hover:bg-slate-700'
                            }`}
                            title="Intentar transcodificar audio G.711 (PCMA/PCMU) a AAC con ffmpeg"
                        >
                            <Radio size={11} />
                            <span>Audio G.711</span>
                        </button>
                    )}
                </div>
                {hasAudio && !muted && onChangeVolume && (
                    <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={volume}
                        onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
                        aria-label="Volumen"
                        className="w-20 accent-emerald-500 cursor-pointer"
                    />
                )}
            </div>
        );
    }

    return (
        <div className="bg-slate-900/95 border-t border-slate-800 px-2.5 sm:px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            {/* Control de velocidad de reproducción */}
            <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400 mr-0.5">
                    <Gauge size={12} className="text-indigo-400" />
                    <span>Velocidad</span>
                </span>
                <div className="inline-flex items-center gap-1 flex-wrap bg-slate-950/70 p-0.5 rounded-lg border border-slate-800">
                    {PLAYBACK_SPEEDS.map((spd) => {
                        const active = playbackRate === spd;
                        return (
                            <button
                                key={spd}
                                type="button"
                                onClick={() => onChangePlaybackRate?.(spd)}
                                className={`min-w-[34px] px-2 py-1 rounded-md text-[11px] font-extrabold transition-all ${
                                    active
                                        ? 'bg-indigo-600 text-white shadow-xs'
                                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                                }`}
                                title={`Reproducir a ${spd}x`}
                            >
                                x{spd}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Control de audio */}
            <div className="flex items-center gap-2 flex-wrap">
                {streamMode === 'mse' && (
                    <>
                        <button
                            type="button"
                            onClick={onToggleMute}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 border transition-colors ${
                                !muted && hasAudio
                                    ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/40'
                                    : hasAudio
                                        ? 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                                        : 'bg-slate-800/60 text-slate-400 border-slate-700/60 hover:text-slate-200'
                            }`}
                            title={
                                hasAudio
                                    ? (muted ? 'Activar audio' : 'Silenciar audio')
                                    : 'Si la cámara tiene audio G.711 y no se escucha, use Audio G.711'
                            }
                        >
                            {muted || !hasAudio ? <VolumeX size={13} /> : <Volume2 size={13} />}
                            <span>{hasAudio ? (muted ? 'Silenciado' : 'Audio activo') : 'Sin audio'}</span>
                        </button>
                        {!hasAudio && audioTranscodeAvailable && onToggleAudioTranscode && (
                            <button
                                type="button"
                                onClick={onToggleAudioTranscode}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border transition-colors ${
                                    audioTranscode
                                        ? 'bg-indigo-600 text-white border-indigo-500'
                                        : 'bg-slate-800 text-indigo-300 border-slate-700 hover:bg-slate-700'
                                }`}
                                title="Transcodificar audio G.711 (PCMA/PCMU) a AAC con ffmpeg"
                            >
                                <Radio size={12} />
                                <span>Audio G.711</span>
                            </button>
                        )}
                        {hasAudio && !muted && onChangeVolume && (
                            <input
                                type="range"
                                min="0"
                                max="1"
                                step="0.05"
                                value={volume}
                                onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
                                aria-label="Volumen"
                                className="w-20 accent-emerald-500 cursor-pointer"
                            />
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

export default CctvPlaybackControlsBar;
