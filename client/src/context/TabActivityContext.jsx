import { createContext, useContext, useMemo } from 'react';

const defaultValue = {
    isActive: true,
    isVisible: true,
    isSplitView: false,
    pane: 'single',
    tabId: null,
    activationCount: 0,
    isInsideWorkspaceTabs: false,
    portalContainer: null,
};

const TabActivityContext = createContext(defaultValue);

export const TabActivityProvider = ({
    tabId,
    isActive,
    isVisible,
    isSplitView = false,
    pane = 'single',
    activationCount = 0,
    portalContainer = null,
    children,
}) => {
    const resolvedActive = Boolean(isActive);
    const resolvedVisible = isVisible !== undefined ? Boolean(isVisible) : resolvedActive;

    const value = useMemo(() => ({
        isActive: resolvedActive,
        isVisible: resolvedVisible,
        isSplitView: Boolean(isSplitView),
        pane: pane || 'single',
        tabId: tabId || null,
        activationCount,
        isInsideWorkspaceTabs: true,
        portalContainer: portalContainer || null,
    }), [tabId, resolvedActive, resolvedVisible, isSplitView, pane, activationCount, portalContainer]);

    return (
        <TabActivityContext.Provider value={value}>
            {children}
        </TabActivityContext.Provider>
    );
};

export const useTabActive = () => useContext(TabActivityContext);
