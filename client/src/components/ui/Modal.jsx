import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useTabActive } from '../../context/TabActivityContext';

const Modal = ({
    isOpen,
    onClose,
    title,
    children,
    maxWidth = "max-w-2xl",
    maxHeight = "max-h-[92vh] max-h-[92dvh] sm:max-h-[90vh]",
    height = "h-auto sm:h-auto",
    zIndex = "z-50",
    className = "",
    bodyClassName = "px-3.5 sm:px-6 pt-3.5 sm:pt-6 pb-8 sm:pb-6"
}) => {
    const { isActive: isTabActive, isVisible: isTabVisible, isInsideWorkspaceTabs, portalContainer } = useTabActive();
    const visible = isTabVisible !== undefined ? isTabVisible : isTabActive;
    if (!isOpen) return null;

    const modalContent = (
        <div
            aria-hidden={!visible}
            className={`fixed inset-0 ${zIndex} ${visible ? 'flex' : 'hidden'} items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-sm`}
        >
            <div 
                style={{ maxHeight: isInsideWorkspaceTabs ? '100%' : '92vh' }}
                className={`bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full ${maxWidth} ${height} ${isInsideWorkspaceTabs ? 'max-h-full' : maxHeight} overflow-hidden animate-in slide-in-from-bottom-2 sm:zoom-in-95 duration-200 flex flex-col ${className}`}
            >
                <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-100 shrink-0 bg-slate-50/50">
                    <h3 className="text-sm sm:text-lg md:text-xl font-bold text-slate-900 leading-snug line-clamp-2 pr-2">{title}</h3>
                    <button onClick={onClose} className="p-1.5 sm:p-2 hover:bg-slate-200/60 rounded-xl transition-colors shrink-0 text-slate-500 hover:text-slate-700">
                        <X size={20} />
                    </button>
                </div>
                <div className={`${bodyClassName} overflow-y-auto overflow-x-hidden flex-1 min-h-0 touch-pan-y`}>
                    {children}
                </div>
            </div>
        </div>
    );

    const target = (isInsideWorkspaceTabs && portalContainer) || (typeof document !== 'undefined' ? document.body : null);
    return target ? createPortal(modalContent, target) : modalContent;
};

export default Modal;
