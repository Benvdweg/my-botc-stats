/**
 * Loading and error state, shared by all pages.
 */

import { isDemoMode } from './supabase.js';
import SITE_CONFIG from './site-config.js';

/** Load the page contents and show them, or show an error. */
export async function showPage(load) {
    const show = id => ['loading', 'error', 'content'].forEach(part => {
        document.getElementById(part).hidden = part !== id;
    });
    document.querySelector('.site-name').textContent = SITE_CONFIG.communityName || 'BotC Stats';

    try {
        document.getElementById('content').hidden = false; // Charts need a visible page
        await load();
        show('content');
        if (isDemoMode()) {
            const note = document.createElement('p');
            note.className = 'demo-note';
            note.textContent = 'This is sample data. Fill in site-config.js to use your own.';
            document.querySelector('main').prepend(note);
        }
    } catch (error) {
        console.error('Could not load the page:', error);
        show('error');
    }
}
