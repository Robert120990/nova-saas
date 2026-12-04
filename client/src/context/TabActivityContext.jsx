import { createContext, useContext, useMemo } from 'react';

const defaultValue = {
    isActive: true,
    tabId: null,
    activationCount: 0,
    isInsideWorkspaceTabs: false,
    portalContainer: null,
};

const TabActivityContext = createContext(defaultValue);

export const TabActivityProvider = ({ tabId, isActive, activationCount = 0, portalContainer = null, children }) => {
    const value = useMemo(() => ({
        isActive: Boolean(isActive),
        tabId: tabId || null,
        activationCount,
        isInsideWorkspaceTabs: true,
        portalContainer: portalContainer || null,
    }), [tabId, isActive, activationCount, portalContainer]);

    return (
        <TabActivityContext.Provider value={value}>
            {children}
        </TabActivityContext.Provider>
    );
};

export const useTabActive = () => useContext(TabActivityContext);
