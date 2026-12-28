/**
 * Dialogs: open, close, Escape, click outside, and keyboard focus.
 */

import { updateScrollLock } from './utils.js';

const settings = new Map(); // overlay element -> { canClose, onClose, focus }

const openDialogs = () => [...document.querySelectorAll('.modal-overlay.active')];

/**
 * Prepare an overlay element with a .modal-close button.
 * canClose() may return false to keep it open.
 */
export function setUpDialog(overlay, { canClose = () => true, onClose = () => {} } = {}) {
    settings.set(overlay, { canClose, onClose, focus: null });
    overlay.querySelector('.modal-close').addEventListener('click', () => closeDialog(overlay));
    // mousedown: selecting text and letting go outside must not close it
    overlay.addEventListener('mousedown', e => {
        if (e.target === overlay) closeDialog(overlay);
    });
}

export function openDialog(overlay) {
    if (!overlay.classList.contains('active')) settings.get(overlay).focus = document.activeElement;
    document.body.append(overlay); // The last one is on top
    overlay.classList.add('active');
    overlay.querySelector('.modal-close').focus();
    updateScrollLock();
}

export function closeDialog(overlay) {
    const { canClose, onClose, focus } = settings.get(overlay);
    if (!overlay.classList.contains('active') || !canClose()) return;
    overlay.classList.remove('active');
    updateScrollLock();
    if (focus?.isConnected) focus.focus();
    onClose();
}

document.addEventListener('keydown', e => {
    const top = openDialogs().at(-1);
    if (e.key === 'Escape' && top) closeDialog(top);
});
