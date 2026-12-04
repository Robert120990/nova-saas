import { useEffect } from 'react';
import { setDirty } from '../store/dirtyState';
import { useTabActive } from '../context/TabActivityContext';

export function useDirtyTracker(pageKey, isDirty) {
    const { tabId } = useTabActive();

    useEffect(() => {
        setDirty(pageKey, isDirty, tabId);
        return () => setDirty(pageKey, false, tabId);
    }, [pageKey, isDirty, tabId]);
}
