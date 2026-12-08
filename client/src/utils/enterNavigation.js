const ENTER_NAV_SELECTOR = [
    'input:not([disabled]):not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not([readonly])',
    'select:not([disabled])',
    '[role="button"][tabindex="0"]:not([aria-disabled="true"])',
    'button[data-enter-target="true"]:not([disabled])',
].join(', ');

/**
 * Focuses an input/control and selects its text when appropriate so numeric or text defaults
 * are replaced cleanly on immediate typing.
 * @param {HTMLElement | null} element
 */
export function focusFieldElement(element) {
    if (!element || typeof element.focus !== 'function') return;
    element.focus();
    if (element.tagName === 'INPUT' && element.type !== 'date' && typeof element.select === 'function') {
        element.select();
    }
}

/**
 * Moves focus to an element or React ref on the next tick (useful after closing a dropdown portal).
 * @param {HTMLElement | { current: HTMLElement | null } | null} elementOrRef
 */
export function focusFieldDeferred(elementOrRef) {
    setTimeout(() => {
        const target = elementOrRef && 'current' in elementOrRef ? elementOrRef.current : elementOrRef;
        focusFieldElement(target);
    }, 0);
}

/**
 * Returns focusable form controls inside a container in DOM order, filtering out hidden,
 * disabled-area, or explicitly skipped elements.
 * @param {HTMLElement | null} container
 * @returns {HTMLElement[]}
 */
export function getFocusableFields(container) {
    if (!container) return [];
    return Array.from(container.querySelectorAll(ENTER_NAV_SELECTOR)).filter((el) => {
        if (el.classList.contains('skip-enter-nav') || el.dataset.enterSkip === 'true') return false;
        if (el.closest('[data-enter-disabled="true"]')) return false;
        if (el.offsetParent === null) return false;
        if (typeof window !== 'undefined' && window.getComputedStyle(el).pointerEvents === 'none') return false;
        return true;
    });
}

/**
 * Handles Enter-key sequential navigation across form controls inside a container.
 * @param {KeyboardEvent | import('react').KeyboardEvent} event
 * @param {HTMLElement | { current: HTMLElement | null } | null} container
 * @param {{ fallbackTarget?: HTMLElement | { current: HTMLElement | null } | null }} [options]
 */
export function handleEnterKeyNavigation(event, container, { fallbackTarget } = {}) {
    if (event.key !== 'Enter') return;
    if (event.defaultPrevented) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.isComposing) return;

    const target = event.target;
    if (!target || target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON') return;
    if (target.closest?.('.searchable-select-panel') || target.getAttribute?.('role') === 'option') return;

    const containerEl = container && 'current' in container ? container.current : container;
    if (!containerEl) return;

    event.preventDefault();

    const focusable = getFocusableFields(containerEl);
    const currentIndex = focusable.indexOf(target);

    if (currentIndex > -1 && currentIndex < focusable.length - 1) {
        focusFieldElement(focusable[currentIndex + 1]);
    } else if (currentIndex === focusable.length - 1 && fallbackTarget) {
        const fallbackEl = fallbackTarget && 'current' in fallbackTarget ? fallbackTarget.current : fallbackTarget;
        focusFieldElement(fallbackEl);
    }
}
