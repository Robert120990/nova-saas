import {
    X,
    RotateCw,
    Pin,
    PinOff,
    Keyboard,
    Columns2,
    ArrowLeftRight,
    PanelLeft,
    PanelRight,
} from 'lucide-react';

/**
 * Menús desplegables de WorkspaceTabsBar (botón de opciones generales y clic derecho por pestaña).
 */
export const TabBarOptionsMenu = ({
    splitEnabled,
    onReloadActive,
    onToggleSplit,
    onToggleFocusedPane,
    onCloseOthers,
    onCloseAll,
    onOpenShortcuts,
}) => (
    <div
        onClick={(e) => e.stopPropagation()}
        className="absolute right-0 top-full mt-1.5 w-64 bg-[#0f172a] border border-slate-700/80 rounded-xl shadow-2xl py-1.5 z-50 text-xs text-slate-200"
    >
        <button
            type="button"
            onClick={onReloadActive}
            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center justify-between gap-2"
        >
            <span className="flex items-center gap-2"><RotateCw size={13} className="text-indigo-400" /> Recargar actual</span>
            <span className="text-[10px] text-slate-500 font-mono">Alt+R</span>
        </button>
        <button
            type="button"
            onClick={onToggleSplit}
            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center justify-between gap-2"
        >
            <span className="flex items-center gap-2">
                <Columns2 size={13} className="text-indigo-400" />
                {splitEnabled ? 'Salir de pantalla dividida' : 'Pantalla dividida'}
            </span>
            <span className="text-[10px] text-slate-500 font-mono">Alt+S</span>
        </button>
        {splitEnabled && (
            <button
                type="button"
                onClick={onToggleFocusedPane}
                className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center justify-between gap-2"
            >
                <span className="flex items-center gap-2">
                    <ArrowLeftRight size={13} className="text-emerald-400" />
                    Cambiar foco de panel
                </span>
                <span className="text-[10px] text-slate-500 font-mono">Alt+X</span>
            </button>
        )}
        <div className="my-1 border-t border-slate-800" />
        <button
            type="button"
            onClick={onCloseOthers}
            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center gap-2"
        >
            <X size={13} className="text-slate-400" /> Cerrar otras pestañas
        </button>
        <button
            type="button"
            onClick={onCloseAll}
            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 text-rose-300 flex items-center gap-2"
        >
            <X size={13} className="text-rose-400" /> Cerrar todas
        </button>
        <div className="my-1 border-t border-slate-800" />
        <button
            type="button"
            onClick={onOpenShortcuts}
            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 text-indigo-300 flex items-center gap-2"
        >
            <Keyboard size={13} /> Alt+1..9 · Alt+S · Alt+X · Alt+W
        </button>
    </div>
);

export const TabContextMenu = ({
    contextMenu,
    split,
    onReloadTab,
    onTogglePin,
    onOpenInSplit,
    onExitSplit,
    onCloseTab,
    onCloseOtherTabs,
    onCloseAllTabs,
    onCloseMenu,
}) => {
    if (!contextMenu?.tab) return null;
    const tab = contextMenu.tab;
    const isLeft = split?.enabled && split.leftTabId === tab.id;
    const isRight = split?.enabled && split.rightTabId === tab.id;

    return (
        <div
            onClick={(e) => e.stopPropagation()}
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="fixed w-56 bg-[#0f172a] border border-slate-700/80 rounded-xl shadow-2xl py-1.5 z-50 text-xs text-slate-200"
        >
            <button
                type="button"
                onClick={() => { onReloadTab(tab.id); onCloseMenu(); }}
                className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center gap-2"
            >
                <RotateCw size={13} className="text-indigo-400" /> Recargar pestaña
            </button>
            <button
                type="button"
                onClick={() => { onTogglePin(tab.id); onCloseMenu(); }}
                className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center gap-2"
            >
                {tab.pinned
                    ? <><PinOff size={13} className="text-amber-400" /> Desfijar pestaña</>
                    : <><Pin size={13} className="text-amber-400" /> Fijar pestaña</>}
            </button>

            <div className="my-1 border-t border-slate-800" />
            {!split?.enabled ? (
                <button
                    type="button"
                    onClick={() => { onOpenInSplit(tab.id, 'right'); onCloseMenu(); }}
                    className="w-full px-3.5 py-2 text-left hover:bg-slate-800 text-indigo-300 flex items-center gap-2"
                >
                    <Columns2 size={13} /> Abrir en pantalla dividida
                </button>
            ) : (
                <>
                    {!isLeft && (
                        <button
                            type="button"
                            onClick={() => { onOpenInSplit(tab.id, 'left'); onCloseMenu(); }}
                            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 text-indigo-300 flex items-center gap-2"
                        >
                            <PanelLeft size={13} /> Mostrar en panel izquierdo
                        </button>
                    )}
                    {!isRight && (
                        <button
                            type="button"
                            onClick={() => { onOpenInSplit(tab.id, 'right'); onCloseMenu(); }}
                            className="w-full px-3.5 py-2 text-left hover:bg-slate-800 text-indigo-300 flex items-center gap-2"
                        >
                            <PanelRight size={13} /> Mostrar en panel derecho
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => { onExitSplit(); onCloseMenu(); }}
                        className="w-full px-3.5 py-2 text-left hover:bg-slate-800 text-slate-300 flex items-center gap-2"
                    >
                        <X size={13} /> Salir de pantalla dividida
                    </button>
                </>
            )}

            <div className="my-1 border-t border-slate-800" />
            {!tab.pinned && (
                <button
                    type="button"
                    onClick={() => { onCloseTab(tab.id); onCloseMenu(); }}
                    className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center gap-2"
                >
                    <X size={13} className="text-slate-400" /> Cerrar esta pestaña
                </button>
            )}
            <button
                type="button"
                onClick={() => { onCloseOtherTabs(tab.id); onCloseMenu(); }}
                className="w-full px-3.5 py-2 text-left hover:bg-slate-800 flex items-center gap-2"
            >
                <X size={13} className="text-slate-400" /> Cerrar las demás
            </button>
            <button
                type="button"
                onClick={() => { onCloseAllTabs(); onCloseMenu(); }}
                className="w-full px-3.5 py-2 text-left hover:bg-slate-800 text-rose-300 flex items-center gap-2"
            >
                <X size={13} className="text-rose-400" /> Cerrar todas
            </button>
        </div>
    );
};
