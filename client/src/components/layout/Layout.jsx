import { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { useLocation, Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import Navbar from './Navbar';
import AIAssistant from '../ui/AIAssistant';
import CommandPalette from '../ui/CommandPalette';
import ErrorBoundary from '../ui/ErrorBoundary';
import { WorkspaceTabsBar, WorkspaceTabViewport } from '../workspace';
import { useAuth } from '../../context/AuthContext';
import { TicketProvider } from '../../context/TicketContext';
import { WorkspaceTabsProvider } from '../../context/WorkspaceTabsContext';

const PageLoader = () => (
    <div className="flex flex-col items-center justify-center min-h-[300px] p-8 space-y-3">
        <div className="w-8 h-8 border-2 border-indigo-600/20 border-t-indigo-600 rounded-full animate-spin" />
        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-widest animate-pulse">
            Cargando sección...
        </span>
    </div>
);

const Layout = () => {
    const location = useLocation();
    const { user } = useAuth();
    const [paletteOpen, setPaletteOpen] = useState(false);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [isDesktop, setIsDesktop] = useState(() => (
        typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
    ));
    const [tabPortalContainer, setTabPortalContainer] = useState(null);
    const mainRef = useRef(null);

    const workspaceTabsEnabled = Boolean(user?.enable_workspace_tabs) && isDesktop;

    const openPalette = useCallback(() => setPaletteOpen(true), []);
    const closePalette = useCallback(() => setPaletteOpen(false), []);
    const toggleMobileMenu = useCallback(() => setMobileMenuOpen(prev => !prev), []);
    const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);

    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const mql = window.matchMedia('(min-width: 768px)');
        const onChange = (e) => setIsDesktop(e.matches);
        setIsDesktop(mql.matches);
        mql.addEventListener('change', onChange);
        return () => mql.removeEventListener('change', onChange);
    }, []);

    // Auto-cerrar menú móvil cuando cambia la ruta y resetear scroll en modo clásico
    useEffect(() => {
        setMobileMenuOpen(false);
        if (!workspaceTabsEnabled && mainRef.current) {
            mainRef.current.scrollTop = 0;
        }
    }, [location.pathname, workspaceTabsEnabled]);

    useEffect(() => {
        const handleKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                setPaletteOpen(prev => !prev);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    return (
        <TicketProvider>
            <WorkspaceTabsProvider
                enabled={workspaceTabsEnabled}
                portalContainer={workspaceTabsEnabled ? tabPortalContainer : null}
            >
                <div className="flex app-layout-viewport bg-slate-50 overflow-hidden text-slate-900">
                    <Sidebar
                        onOpenSearch={openPalette}
                        isMobileOpen={mobileMenuOpen}
                        onCloseMobile={closeMobileMenu}
                    />
                    <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-hidden">
                        <Navbar onToggleMobileMenu={toggleMobileMenu} />
                        {workspaceTabsEnabled && <WorkspaceTabsBar />}
                        <div
                            className={workspaceTabsEnabled
                                ? 'workspace-tab-stage relative z-10 flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden'
                                : 'flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden'}
                            style={workspaceTabsEnabled ? { transform: 'translateZ(0)' } : undefined}
                        >
                            <main
                                ref={mainRef}
                                id="main-scroll-container"
                                className={workspaceTabsEnabled
                                    ? 'flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden'
                                    : 'flex-1 min-h-0 min-w-0 overflow-y-auto p-3 sm:p-6 md:p-8 touch-pan-y'}
                                style={workspaceTabsEnabled ? undefined : { WebkitOverflowScrolling: 'touch' }}
                            >
                                {workspaceTabsEnabled ? (
                                    <WorkspaceTabViewport />
                                ) : (
                                    <div className="max-w-7xl mx-auto min-h-0" key={`${user?.id}:${user?.company_id}:${user?.branch_id}:${location.pathname}`}>
                                        <ErrorBoundary showDetails>
                                            <Suspense fallback={<PageLoader />}>
                                                <Outlet />
                                            </Suspense>
                                        </ErrorBoundary>
                                    </div>
                                )}
                            </main>
                            {workspaceTabsEnabled && (
                                <div ref={setTabPortalContainer} id="workspace-tab-portal-root" />
                            )}
                        </div>
                        <AIAssistant />
                    </div>
                    <CommandPalette isOpen={paletteOpen} onClose={closePalette} />
                </div>
            </WorkspaceTabsProvider>
        </TicketProvider>
    );
};

export default Layout;
