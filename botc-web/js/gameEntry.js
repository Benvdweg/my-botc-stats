/**
 * Game Entry Module for Blood on the Clocktower Stats
 * Handles the game submission form and Supabase integration
 */

import {
    validateAccessCode,
    validateAccessCodeWithLevel,
    submitGame,
    updateGame,
    deleteGame,
    getStoredCode,
    storeCode,
    clearStoredCode,
    isInvalidCodeError,
    getStoredPermissionLevel,
    storePermissionLevel,
    searchGames as searchGamesApi,
    getGameById,
    fetchScripts,
    addScript,
    deleteScript
} from './supabase.js';

import { initAutocomplete } from './autocomplete.js';
import { FABLED, LORICS, getCharacterRoleType } from './config.js';

// Cache for scripts
let scriptsCache = null;

// Last real script selection, restored after choosing "+ Add New Script..."
let lastScriptValue = '';

// DOM Elements - Game Entry Modal
let modal, codeStep, formStep, codeInput, verifyBtn, codeError;
let team1Input, team2Input, evilTeamRadios, winnerRadios;
let scriptSelect, storytellerInput, fabledInput, loricsInput, submitBtn, deleteGameBtn, submitError, submitSuccess;
let episodeTitleInput;
let formTitle, formSubtitle;

// DOM Elements - Game Search Modal
let searchModal, editCodeStep, searchStep, editCodeInput, verifyEditCodeBtn, editCodeError;
let gameSearchInput, searchGamesBtn, searchResults;

// DOM Elements - New Script Modal
let newScriptModal, newScriptName, newScriptCategory, saveNewScriptBtn;
let newScriptError, newScriptSuccess;

// Edit mode state
let editMode = false;
let currentEditGameId = null;

// Unsaved input protection
let addDraft = null;        // New-game input set aside while another game is edited
let editSnapshot = null;    // Form state right after loading a game, to detect changes
let isSaving = false;       // A save/delete request is running
let autoCloseTimer = null;  // Closes the modal shortly after a successful save

/**
 * Initialize the game entry module
 */
export function initGameEntry(onGameAdded, playerNames) {
    // Get DOM elements
    modal = document.getElementById('game-entry-modal');
    codeStep = document.getElementById('code-step');
    formStep = document.getElementById('form-step');
    codeInput = document.getElementById('confirmation-code');
    verifyBtn = document.getElementById('verify-code-btn');
    codeError = document.getElementById('code-error');

    team1Input = document.getElementById('team1-input');
    team2Input = document.getElementById('team2-input');
    evilTeamRadios = document.querySelectorAll('input[name="evil-team"]');
    winnerRadios = document.querySelectorAll('input[name="winner"]');
    scriptSelect = document.getElementById('script-select');
    storytellerInput = document.getElementById('storyteller-input');
    fabledInput = document.getElementById('fabled-input');
    loricsInput = document.getElementById('lorics-input');
    episodeTitleInput = document.getElementById('episode-title-input');    
    submitBtn = document.getElementById('submit-game-btn');
    deleteGameBtn = document.getElementById('delete-game-btn');
    submitError = document.getElementById('submit-error');
    submitSuccess = document.getElementById('submit-success');
    formTitle = document.getElementById('form-title');
    formSubtitle = document.getElementById('form-subtitle');

    // Game Search Modal elements
    searchModal = document.getElementById('game-search-modal');
    editCodeStep = document.getElementById('edit-code-step');
    searchStep = document.getElementById('search-step');
    editCodeInput = document.getElementById('edit-confirmation-code');
    verifyEditCodeBtn = document.getElementById('verify-edit-code-btn');
    editCodeError = document.getElementById('edit-code-error');
    gameSearchInput = document.getElementById('game-search-input');
    searchGamesBtn = document.getElementById('search-games-btn');
    searchResults = document.getElementById('search-results');

    // New Script Modal elements
    newScriptModal = document.getElementById('new-script-modal');
    newScriptName = document.getElementById('new-script-name');
    newScriptCategory = document.getElementById('new-script-category');
    saveNewScriptBtn = document.getElementById('save-new-script-btn');
    newScriptError = document.getElementById('new-script-error');
    newScriptSuccess = document.getElementById('new-script-success');

    // Store callback
    window._onGameAdded = onGameAdded;

    // Set up event listeners
    setupEventListeners();

    // Check for stored code
    checkStoredCode();

    // Load scripts from database
    loadScripts();

    // Initialize autocomplete on team textareas and storyteller input
    const names = playerNames || [];
    initAutocomplete(team1Input, { playerNames: names, multiline: true });
    initAutocomplete(team2Input, { playerNames: names, multiline: true });
    initAutocomplete(storytellerInput, { playerNames: names, multiline: false });
    initAutocomplete(fabledInput, { multiline: false, commaSeparated: true, candidates: FABLED });
    initAutocomplete(loricsInput, { multiline: false, commaSeparated: true, candidates: LORICS });
}

// Re-export for app.js to call on refresh
export { updatePlayerNames } from './autocomplete.js';

/**
 * Select a script in the dropdown. A script that is no longer in the list
 * (e.g. deleted) gets a temporary option, so editing never loses it.
 */
function selectScript(name) {
    const value = name || '';
    if (!Array.from(scriptSelect.options).some(o => o.value === value)) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value ? `${value} (not in list)` : '(Unknown)';
        option.dataset.temporary = 'true';
        scriptSelect.prepend(option);
    }
    scriptSelect.value = value;
    lastScriptValue = value;
}

/**
 * Load scripts from the database and populate the dropdown
 */
async function loadScripts() {
    try {
        const scripts = await fetchScripts();
        if (scripts && scripts.length > 0) {
            scriptsCache = scripts;

            const previousValue = scriptSelect.value;

            // Clear existing options and populate with database scripts
            scriptSelect.innerHTML = '';
            scripts.forEach(script => {
                const option = document.createElement('option');
                option.value = script.name;
                option.textContent = script.name;
                scriptSelect.appendChild(option);
            });

            // Add "Add New Script" option at the end
            const addNewOption = document.createElement('option');
            addNewOption.value = '__NEW__';
            addNewOption.textContent = '+ Add New Script...';
            addNewOption.className = 'add-new-option';
            scriptSelect.appendChild(addNewOption);

            // Keep the current selection while a game is being edited
            if (editMode || scripts.some(s => s.name === previousValue)) {
                selectScript(previousValue);
            } else {
                lastScriptValue = scriptSelect.value;
            }
        }
        // If no scripts from database, keep the hardcoded options
    } catch (error) {
        console.warn('Could not load scripts from database, using defaults:', error);
        // Keep hardcoded options as fallback
    }
}

/**
 * Set up event listeners
 */
function setupEventListeners() {
    // Add Game button
    const addGameBtn = document.getElementById('add-game-btn');
    if (addGameBtn) {
        addGameBtn.addEventListener('click', openModal);
    }

    // Modal close button
    const closeBtn = modal.querySelector('.modal-close');
    if (closeBtn) {
        closeBtn.addEventListener('click', closeModal);
    }

    // Click outside modal to close
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });

    // ESC key to close modals
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (newScriptModal && newScriptModal.classList.contains('active')) {
                closeNewScriptModal();
            } else if (searchModal && searchModal.classList.contains('active')) {
                closeSearchModal();
            } else if (modal.classList.contains('active')) {
                closeModal();
            }
        }
    });

    // Verify code button
    verifyBtn.addEventListener('click', verifyCode);

    // Enter key on code input
    codeInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            verifyCode();
        }
    });

    // Using the form again after a save cancels the automatic close
    ['input', 'change', 'focusin'].forEach(type => formStep.addEventListener(type, cancelAutoClose));

    // Submit game button
    submitBtn.addEventListener('click', submitGameForm);

    // Delete game button
    if (deleteGameBtn) {
        deleteGameBtn.addEventListener('click', confirmDeleteGame);
    }

    // Help toggle button
    const helpToggleBtn = document.getElementById('help-toggle-btn');
    const helpContent = document.getElementById('help-content');
    if (helpToggleBtn && helpContent) {
        helpToggleBtn.addEventListener('click', () => {
            helpToggleBtn.classList.toggle('active');
            helpContent.classList.toggle('show');
        });
    }

    // Edit Game button
    const editGameBtn = document.getElementById('edit-game-btn');
    if (editGameBtn) {
        editGameBtn.addEventListener('click', openSearchModal);
    }

    // Search modal close button
    if (searchModal) {
        const searchCloseBtn = searchModal.querySelector('.modal-close');
        if (searchCloseBtn) {
            searchCloseBtn.addEventListener('click', closeSearchModal);
        }

        // Click outside to close
        searchModal.addEventListener('click', (e) => {
            if (e.target === searchModal) {
                closeSearchModal();
            }
        });
    }

    // Verify edit code button
    if (verifyEditCodeBtn) {
        verifyEditCodeBtn.addEventListener('click', verifyEditCode);
    }

    // Enter key on edit code input
    if (editCodeInput) {
        editCodeInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                verifyEditCode();
            }
        });
    }

    // Search games button
    if (searchGamesBtn) {
        searchGamesBtn.addEventListener('click', performGameSearch);
    }

    // Enter key on search input
    if (gameSearchInput) {
        gameSearchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                performGameSearch();
            }
        });
    }

    // Script select - detect "Add New Script" selection
    if (scriptSelect) {
        scriptSelect.addEventListener('change', () => {
            if (scriptSelect.value === '__NEW__') {
                openNewScriptModal();
                // Restore the previous script, so cancelling changes nothing
                selectScript(lastScriptValue);
            } else {
                lastScriptValue = scriptSelect.value;
            }
        });
    }

    // New Script Modal event listeners
    if (newScriptModal) {
        const closeBtn = newScriptModal.querySelector('.modal-close');
        if (closeBtn) {
            closeBtn.addEventListener('click', closeNewScriptModal);
        }

        newScriptModal.addEventListener('click', (e) => {
            if (e.target === newScriptModal) {
                closeNewScriptModal();
            }
        });
    }

    if (saveNewScriptBtn) {
        saveNewScriptBtn.addEventListener('click', saveNewScript);
    }

    if (newScriptName) {
        newScriptName.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                saveNewScript();
            }
        });
    }
}

/**
 * Check if user has a stored code and auto-verify
 */
async function checkStoredCode() {
    const storedCode = getStoredCode();
    if (storedCode) {
        const isValid = await validateAccessCode(storedCode);
        if (isValid) {
            showFormStep();
        }
    }
}

/**
 * Open the game entry modal (for adding new games)
 */
function openModal() {
    cancelAutoClose();

    // Reset to add mode; a new game that was not submitted yet is kept
    if (editMode) resetToAddMode();

    modal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Check if we already have a valid code
    const storedCode = getStoredCode();
    if (storedCode) {
        showFormStep();
    } else {
        showCodeStep();
    }

    // Clear any previous errors/success messages
    hideError(codeError);
    hideError(submitError);
    hideSuccess(submitSuccess);
}

/**
 * Close the game entry modal
 */
function closeModal() {
    // Wait for a running save, so its result can't end up in another game's form
    if (isSaving) return;

    if (editMode && JSON.stringify(getFormState()) !== editSnapshot
        && !window.confirm('Discard your changes to this game?')) {
        return;
    }

    cancelAutoClose();
    modal.classList.remove('active');
    document.body.style.overflow = '';

    // Reset edit mode if closing
    if (editMode) {
        resetToAddMode();
    }
}

/**
 * Close the modal shortly after a successful save, unless the form is used again
 */
function scheduleAutoClose() {
    cancelAutoClose();
    autoCloseTimer = setTimeout(() => {
        closeModal();
        hideSuccess(submitSuccess);
    }, 1500);
}

function cancelAutoClose() {
    clearTimeout(autoCloseTimer);
    autoCloseTimer = null;
}

/**
 * Show the code input step
 */
function showCodeStep() {
    codeStep.style.display = 'block';
    formStep.style.display = 'none';
    codeInput.value = '';
    codeInput.focus();
}

/**
 * Show the form step
 */
function showFormStep() {
    codeStep.style.display = 'none';
    formStep.style.display = 'block';
}

/**
 * If the stored code was rejected (e.g. the admin changed it), forget it and
 * ask for a new one. The filled-in form is kept.
 * @returns {boolean} True if the error was handled
 */
function handleInvalidCode(error) {
    if (!isInvalidCodeError(error)) return false;
    clearStoredCode();
    showCodeStep();
    showError(codeError, 'Your access code is no longer valid. Enter the new code; your input is kept.');
    return true;
}

/**
 * Verify the confirmation code
 */
async function verifyCode() {
    const code = codeInput.value.trim();

    if (!code) {
        showError(codeError, 'Please enter a code');
        return;
    }

    verifyBtn.disabled = true;
    verifyBtn.textContent = 'Verifying...';

    try {
        const level = await validateAccessCodeWithLevel(code);

        if (level) {
            storeCode(code);
            storePermissionLevel(level);
            hideError(codeError);
            showFormStep();
        } else {
            showError(codeError, 'Invalid code. Please try again.');
        }
    } catch (error) {
        showError(codeError, error.message || 'Error verifying code. Please try again.');
        console.error('Code verification error:', error);
    } finally {
        verifyBtn.disabled = false;
        verifyBtn.textContent = 'Verify';
    }
}

// Optional third word on a player line: "Evil" or "Good->Evil"
const TEAM_HINT = /^(good|evil)(?:->(good|evil))?$/i;

/**
 * Parse team input text into player objects.
 * @param {string} text - One player per line: Name Role [TeamHint]
 * @param {string} team - Final team of these players ('Good' or 'Evil')
 * @returns {{players: Array, errors: string[], warnings: string[]}}
 *   errors block saving; warnings can be confirmed by the user
 */
function parseTeamInput(text, team) {
    const players = [];
    const errors = [];
    const warnings = [];

    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        // Allow spaces around + and ->
        const parts = trimmed.replace(/\s*(\+|->)\s*/g, '$1').split(/\s+/);
        const name = parts.shift();

        // The team hint is always last; the role may be missing
        const hint = parts.length > 0 ? parts[parts.length - 1].match(TEAM_HINT) : null;
        if (hint) parts.pop();

        if (parts.length > 1) {
            errors.push(`"${trimmed}": use "Name Role", with underscores instead of spaces (e.g. Sarah_Lin Fortune_Teller).`);
            continue;
        }
        if (parts.length === 1 && parts[0].includes('->')) {
            errors.push(`"${trimmed}": a team change must be Good->Evil or Evil->Good.`);
            continue;
        }
        if (hint && hint[2] && capitalize(hint[2]) !== team) {
            errors.push(`"${trimmed}": this player ends as ${capitalize(hint[2])}, but is listed in the ${team} team.`);
            continue;
        }

        // Process roles (split on +)
        const roles = (parts[0] || '').split('+').filter(r => r).map(r => standardizeRole(r));
        if (roles.length === 0) {
            warnings.push(`${name} has no role`);
        }
        for (const role of roles) {
            if (getCharacterRoleType(role) === 'Unknown') {
                warnings.push(`${name}: unknown role "${role}"`);
            }
        }

        players.push({
            name,
            role: roles[roles.length - 1] || '',
            roles: roles.length > 0 ? roles : [''],
            team,
            initial_team: hint ? capitalize(hint[1]) : team
        });
    }

    return { players, errors, warnings };
}

/**
 * Find player names that occur more than once in a game (ignoring case).
 */
function findDuplicateNames(players) {
    const seen = new Set();
    const duplicates = new Set();
    for (const p of players) {
        const key = p.name.toLowerCase();
        if (seen.has(key)) duplicates.add(p.name);
        seen.add(key);
    }
    return [...duplicates];
}

/**
 * Standardize a role name
 */
function standardizeRole(role) {
    if (!role) return '';
    const segments = role.split('_');
    return segments.map(seg => {
        if (!seg) return seg;
        return seg[0].toUpperCase() + seg.slice(1).toLowerCase();
    }).join('_');
}

/**
 * Capitalize first letter
 */
function capitalize(str) {
    if (!str) return str;
    return str[0].toUpperCase() + str.slice(1).toLowerCase();
}

/**
 * Parse a comma-separated input into a trimmed array of non-empty strings.
 */
function parseCommaSeparated(text) {
    if (!text || !text.trim()) return [];
    return text.split(',').map(s => s.trim()).filter(s => s.length > 0);
}

/**
 * Submit the game form
 */
async function submitGameForm() {
    // Clear previous messages
    hideError(submitError);
    hideSuccess(submitSuccess);

    // Validate inputs
    const team1Text = team1Input.value.trim();
    const team2Text = team2Input.value.trim();

    if (!team1Text || !team2Text) {
        showError(submitError, 'Please enter players for both teams');
        return;
    }

    const evilTeam = document.querySelector('input[name="evil-team"]:checked');
    const winner = document.querySelector('input[name="winner"]:checked');

    if (!evilTeam || !winner) {
        showError(submitError, 'Please select which team is Evil and which team won');
        return;
    }

    const storyteller = storytellerInput.value.trim();
    if (!storyteller) {
        showError(submitError, 'Please enter the storyteller name');
        return;
    }

    // Assign teams based on evil selection
    const evilTeamNum = parseInt(evilTeam.value);
    const team1Team = evilTeamNum === 1 ? 'Evil' : 'Good';
    const team2Team = evilTeamNum === 2 ? 'Evil' : 'Good';

    // Parse and check the players
    const team1 = parseTeamInput(team1Text, team1Team);
    const team2 = parseTeamInput(team2Text, team2Team);
    const players = [...team1.players, ...team2.players];

    const errors = [...team1.errors, ...team2.errors];
    for (const name of findDuplicateNames(players)) {
        errors.push(`${name} is listed more than once.`);
    }
    if (errors.length > 0) {
        showError(submitError, errors.join('\n'));
        return;
    }

    const warnings = [...team1.warnings, ...team2.warnings];
    if (warnings.length > 0 && !window.confirm(`Please check:\n\n${warnings.join('\n')}\n\nSave anyway?`)) {
        return;
    }

    // Determine winning team
    const winnerNum = parseInt(winner.value);
    const winningTeam = winnerNum === 1 ? team1Team : team2Team;

    // Parse modifiers
    const fabled = parseCommaSeparated(fabledInput.value);
    const lorics = parseCommaSeparated(loricsInput.value);
    const modifiers = (fabled.length > 0 || lorics.length > 0)
        ? { fabled, lorics }
        : null;

    const episodeTitle = episodeTitleInput.value.trim();

    // Build game data
    const gameData = {
        players,
        winning_team: winningTeam,
        game_mode: scriptSelect.value,
        story_teller: storyteller,
        modifiers,
        episode_title: episodeTitle || null
    };

    // Submit or Update
    isSaving = true;
    submitBtn.disabled = true;
    submitBtn.textContent = editMode ? 'Updating...' : 'Submitting...';

    try {
        const code = getStoredCode();

        if (editMode && currentEditGameId) {
            // Update existing game
            await updateGame(currentEditGameId, gameData, code);
            showSuccess(submitSuccess, `Game #${currentEditGameId} updated successfully!`);
        } else {
            // Submit new game
            await submitGame(gameData, code);
            showSuccess(submitSuccess, 'Game submitted successfully!');
        }

        // Clear form and reset mode
        clearForm();
        resetToAddMode();

        isSaving = false;
        scheduleAutoClose();

        // Refresh the leaderboard
        if (window._onGameAdded) {
            await window._onGameAdded();
        }

    } catch (error) {
        if (!handleInvalidCode(error)) {
            showError(submitError, error.message || 'Failed to submit game. Please try again.');
        }
        console.error('Submit error:', error);
    } finally {
        isSaving = false;
        submitBtn.disabled = false;
        submitBtn.textContent = editMode ? 'Update Game' : 'Submit Game';
    }
}

/**
 * Clear the form
 */
function clearForm() {
    team1Input.value = '';
    team2Input.value = '';
    evilTeamRadios.forEach(r => r.checked = false);
    winnerRadios.forEach(r => r.checked = false);
    scriptSelect.querySelectorAll('option[data-temporary]').forEach(o => o.remove());
    scriptSelect.selectedIndex = 0;
    lastScriptValue = scriptSelect.value;
    storytellerInput.value = '';
    fabledInput.value = '';
    loricsInput.value = '';
    episodeTitleInput.value = '';
}

/**
 * Read all form fields, to compare or restore them later
 */
function getFormState() {
    const checked = radios => Array.from(radios).find(r => r.checked)?.value ?? null;
    return {
        team1: team1Input.value,
        team2: team2Input.value,
        evilTeam: checked(evilTeamRadios),
        winner: checked(winnerRadios),
        script: scriptSelect.value,
        storyteller: storytellerInput.value,
        fabled: fabledInput.value,
        lorics: loricsInput.value,
        episodeTitle: episodeTitleInput.value
    };
}

function setFormState(state) {
    team1Input.value = state.team1;
    team2Input.value = state.team2;
    evilTeamRadios.forEach(r => r.checked = r.value === state.evilTeam);
    winnerRadios.forEach(r => r.checked = r.value === state.winner);
    selectScript(state.script);
    storytellerInput.value = state.storyteller;
    fabledInput.value = state.fabled;
    loricsInput.value = state.lorics;
    episodeTitleInput.value = state.episodeTitle;
}

/**
 * Show error message
 */
function showError(element, message) {
    element.textContent = message;
    element.style.display = 'block';
}

/**
 * Hide error message
 */
function hideError(element) {
    element.style.display = 'none';
}

/**
 * Show success message
 */
function showSuccess(element, message) {
    element.textContent = message;
    element.style.display = 'block';
}

/**
 * Hide success message
 */
function hideSuccess(element) {
    element.style.display = 'none';
}

// ==========================================
// EDIT MODE FUNCTIONS
// ==========================================

/**
 * Open the game search modal
 */
function openSearchModal() {
    searchModal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Check if we have edit permission stored
    const level = getStoredPermissionLevel();
    if (level === 'edit') {
        showSearchStep();
    } else {
        showEditCodeStep();
    }

    // Clear any previous errors
    if (editCodeError) hideError(editCodeError);
    if (searchResults) searchResults.innerHTML = '';
}

/**
 * Close the game search modal
 */
function closeSearchModal() {
    searchModal.classList.remove('active');
    document.body.style.overflow = '';
}

/**
 * Show the edit code input step
 */
function showEditCodeStep() {
    editCodeStep.style.display = 'block';
    searchStep.style.display = 'none';
    editCodeInput.value = '';
    editCodeInput.focus();
}

/**
 * Show the search step
 */
function showSearchStep() {
    editCodeStep.style.display = 'none';
    searchStep.style.display = 'block';
    gameSearchInput.value = '';
    gameSearchInput.focus();
}

/**
 * Verify the edit confirmation code
 */
async function verifyEditCode() {
    const code = editCodeInput.value.trim();

    if (!code) {
        showError(editCodeError, 'Please enter a code');
        return;
    }

    verifyEditCodeBtn.disabled = true;
    verifyEditCodeBtn.textContent = 'Verifying...';

    try {
        const level = await validateAccessCodeWithLevel(code);

        if (level === 'edit') {
            storeCode(code);
            storePermissionLevel(level);
            hideError(editCodeError);
            showSearchStep();
        } else if (level === 'submit') {
            showError(editCodeError, 'This code only allows adding games, not editing. Use the edit code.');
        } else {
            showError(editCodeError, 'Invalid code. Please try again.');
        }
    } catch (error) {
        showError(editCodeError, error.message || 'Error verifying code. Please try again.');
        console.error('Edit code verification error:', error);
    } finally {
        verifyEditCodeBtn.disabled = false;
        verifyEditCodeBtn.textContent = 'Verify';
    }
}

/**
 * Perform game search (XSS-safe)
 */
async function performGameSearch() {
    const query = gameSearchInput.value.trim();

    if (!query) {
        searchResults.innerHTML = '<div class="no-results">Please enter a search term</div>';
        return;
    }

    searchGamesBtn.disabled = true;
    searchGamesBtn.textContent = 'Searching...';

    try {
        const games = await searchGamesApi(query);

        if (games.length === 0) {
            searchResults.innerHTML = '<div class="no-results">No games found matching your search</div>';
        } else {
            // Clear previous results
            searchResults.innerHTML = '';

            // Build results safely using DOM methods to prevent XSS
            games.forEach(game => {
                const card = document.createElement('div');
                card.className = 'game-result-card';
                card.dataset.gameId = game.game_id;

                const header = document.createElement('div');
                header.className = 'game-result-header';

                const gameIdSpan = document.createElement('span');
                gameIdSpan.className = 'game-result-id';
                gameIdSpan.textContent = game.episode_title || `Game #${game.game_id}`;
                
                const winnerSpan = document.createElement('span');
                winnerSpan.className = `game-result-winner ${(game.winning_team || '').toLowerCase()}`;
                winnerSpan.textContent = `${game.winning_team} Won`;

                header.appendChild(gameIdSpan);
                header.appendChild(winnerSpan);

                const details = document.createElement('div');
                details.className = 'game-result-details';

                const scriptSpan = document.createElement('span');
                scriptSpan.textContent = game.game_mode || 'Unknown Script';

                const stSpan = document.createElement('span');
                stSpan.textContent = `ST: ${(game.story_teller || 'Unknown').replace(/_/g, ' ').replace(/\+/g, ', ')}`;

                const dateSpan = document.createElement('span');
                dateSpan.textContent = game.date ? new Date(game.date).toLocaleDateString() : '';

                details.appendChild(scriptSpan);
                details.appendChild(stSpan);
                details.appendChild(dateSpan);

                card.appendChild(header);
                card.appendChild(details);

                // Add click handler
                card.addEventListener('click', () => {
                    loadGameForEdit(game.game_id);
                });

                searchResults.appendChild(card);
            });
        }
    } catch (error) {
        searchResults.innerHTML = '<div class="no-results">Error searching games. Please try again.</div>';
        console.error('Search error:', error);
    } finally {
        searchGamesBtn.disabled = false;
        searchGamesBtn.textContent = 'Search';
    }
}

/**
 * Load a game for editing
 */
async function loadGameForEdit(gameId) {
    try {
        const game = await getGameById(gameId);

        // Set aside a new game that was not submitted yet
        cancelAutoClose();
        if (!editMode) addDraft = getFormState();
        hideError(submitError);
        hideSuccess(submitSuccess);

        // Set edit mode
        editMode = true;
        currentEditGameId = gameId;

        // Close search modal and open game entry modal
        closeSearchModal();

        // Populate the form
        populateFormWithGame(game);
        editSnapshot = JSON.stringify(getFormState());

        // Update form title
        formTitle.innerHTML = `Edit Game #${gameId} <span class="edit-mode-badge">EDITING</span>`;
        formSubtitle.textContent = 'Modify the game details below';
        formStep.classList.add('edit-mode');
        submitBtn.textContent = 'Update Game';
        if (deleteGameBtn && getStoredPermissionLevel() === 'edit') {
            deleteGameBtn.style.display = 'inline-block';
        }

        // Show the game entry modal
        modal.classList.add('active');
        document.body.style.overflow = 'hidden';
        codeStep.style.display = 'none';
        formStep.style.display = 'block';

    } catch (error) {
        console.error('Error loading game:', error);
        alert('Failed to load game for editing. Please try again.');
    }
}

/**
 * Populate the form with existing game data
 */
function populateFormWithGame(game) {
    // Separate players by team
    const evilPlayers = game.players.filter(p => p.team === 'Evil');
    const goodPlayers = game.players.filter(p => p.team === 'Good');

    // Determine which team is team 1 (Evil team)
    const team1IsEvil = true; // We'll put Evil in Team 1
    const team1Players = evilPlayers;
    const team2Players = goodPlayers;

    // Format players for textarea
    team1Input.value = formatPlayersForTextarea(team1Players);
    team2Input.value = formatPlayersForTextarea(team2Players);

    // Set evil team radio (Team 1 = Evil)
    evilTeamRadios.forEach(r => {
        r.checked = r.value === '1';
    });

    // Set winner radio
    const winnerTeamNum = game.winning_team === 'Evil' ? '1' : '2';
    winnerRadios.forEach(r => {
        r.checked = r.value === winnerTeamNum;
    });

    // Set script
    selectScript(game.game_mode);

    // Set storyteller
    storytellerInput.value = game.story_teller || '';

    episodeTitleInput.value = game.episode_title || '';

    // Set modifiers
    if (game.modifiers) {
        fabledInput.value = (game.modifiers.fabled || []).join(', ');
        loricsInput.value = (game.modifiers.lorics || []).join(', ');
    } else {
        fabledInput.value = '';
        loricsInput.value = '';
    }
}

/**
 * Format players array for textarea display
 */
function formatPlayersForTextarea(players) {
    return players.map(p => {
        let line = p.name;

        // Add roles
        const roles = (p.roles || []).filter(r => r);
        if (roles.length > 0) {
            line += ' ' + roles.join('+');
        } else if (p.role) {
            line += ' ' + p.role;
        }

        // Add team hint if initial team differs from final team
        if (p.initial_team && p.initial_team !== p.team) {
            line += ' ' + p.initial_team + '->' + p.team;
        }

        return line;
    }).join('\n');
}

/**
 * Reset to add mode (not edit mode)
 */
function resetToAddMode() {
    editMode = false;
    currentEditGameId = null;
    formTitle.textContent = 'Add New Game';
    formSubtitle.textContent = 'Enter game details below';
    formStep.classList.remove('edit-mode');
    submitBtn.textContent = 'Submit Game';
    if (deleteGameBtn) deleteGameBtn.style.display = 'none';
    clearForm();
    editSnapshot = null;
    if (addDraft) {
        setFormState(addDraft);
        addDraft = null;
    }
}

// ==========================================
// NEW SCRIPT MODAL FUNCTIONS
// ==========================================

/**
 * Open the new script modal
 */
function openNewScriptModal() {
    if (!newScriptModal) return;

    newScriptModal.classList.add('active');
    document.body.style.overflow = 'hidden';

    // Clear previous values and errors
    if (newScriptName) newScriptName.value = '';
    if (newScriptCategory) newScriptCategory.selectedIndex = 0;
    hideError(newScriptError);
    hideSuccess(newScriptSuccess);

    // Focus on the name input
    if (newScriptName) newScriptName.focus();

    // Render script management list (edit permission only)
    renderScriptManageList();
}

/**
 * Close the new script modal
 */
function closeNewScriptModal() {
    if (!newScriptModal) return;
    newScriptModal.classList.remove('active');
    document.body.style.overflow = '';
}

/**
 * Save the new script to the database
 */
async function saveNewScript() {
    // Clear previous messages
    hideError(newScriptError);
    hideSuccess(newScriptSuccess);

    const name = newScriptName.value.trim();
    const category = newScriptCategory.value;

    if (!name) {
        showError(newScriptError, 'Please enter a script name');
        return;
    }

    // Check if script already exists
    if (scriptsCache && scriptsCache.some(s => s.name.toLowerCase() === name.toLowerCase())) {
        showError(newScriptError, 'A script with this name already exists');
        return;
    }

    // Need any access code to add scripts
    const storedCode = getStoredCode();
    const level = getStoredPermissionLevel();

    if (!storedCode || (level !== 'edit' && level !== 'submit')) {
        showError(newScriptError, 'Access code required. Please enter a code via "Add Game" first.');
        return;
    }

    saveNewScriptBtn.disabled = true;
    saveNewScriptBtn.textContent = 'Saving...';

    try {
        await addScript({ name, category }, storedCode);

        showSuccess(newScriptSuccess, `Script "${name}" added successfully!`);

        // Reload scripts to update the dropdown
        await loadScripts();

        // Select the newly added script
        if (scriptSelect) {
            selectScript(name);
        }

        // Close modal after a short delay
        setTimeout(() => {
            closeNewScriptModal();
        }, 1000);

    } catch (error) {
        console.error('Error adding script:', error);
        if (handleInvalidCode(error)) {
            closeNewScriptModal();
        } else {
            showError(newScriptError, error.message || 'Failed to add script. Please try again.');
        }
    } finally {
        saveNewScriptBtn.disabled = false;
        saveNewScriptBtn.textContent = 'Save Script';
    }
}

// ==========================================
// DELETE GAME
// ==========================================

/**
 * Confirm and delete the current game being edited.
 */
async function confirmDeleteGame() {
    if (!editMode || !currentEditGameId) return;

    const confirmed = window.confirm(`Are you sure you want to delete Game #${currentEditGameId}? This cannot be undone.`);
    if (!confirmed) return;

    hideError(submitError);
    hideSuccess(submitSuccess);
    isSaving = true;

    try {
        const code = getStoredCode();
        await deleteGame(currentEditGameId, code);
        showSuccess(submitSuccess, `Game #${currentEditGameId} deleted.`);

        clearForm();
        resetToAddMode();

        isSaving = false;
        scheduleAutoClose();

        if (window._onGameAdded) {
            await window._onGameAdded();
        }

    } catch (error) {
        if (!handleInvalidCode(error)) {
            showError(submitError, error.message || 'Failed to delete game.');
        }
        console.error('Delete error:', error);
    } finally {
        isSaving = false;
    }
}

// ==========================================
// SCRIPT MANAGEMENT (DELETE)
// ==========================================

/**
 * Render the list of existing scripts with delete buttons (edit permission only).
 */
function renderScriptManageList() {
    const section = document.getElementById('script-manage-section');
    const list = document.getElementById('script-manage-list');
    if (!section || !list) return;

    const level = getStoredPermissionLevel();
    if (level !== 'edit' || !scriptsCache || scriptsCache.length === 0) {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'block';
    list.innerHTML = '';

    for (const script of scriptsCache) {
        const item = document.createElement('div');
        item.className = 'script-manage-item';

        const nameSpan = document.createElement('span');
        nameSpan.textContent = script.name;

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'script-delete-btn';
        deleteBtn.textContent = 'Delete';
        deleteBtn.addEventListener('click', () => confirmDeleteScript(script.name));

        item.appendChild(nameSpan);
        item.appendChild(deleteBtn);
        list.appendChild(item);
    }
}

/**
 * Confirm and delete a script.
 */
async function confirmDeleteScript(scriptName) {
    const confirmed = window.confirm(`Delete script "${scriptName}"? This cannot be undone.`);
    if (!confirmed) return;

    try {
        const code = getStoredCode();
        await deleteScript(scriptName, code);

        // Reload scripts and re-render
        await loadScripts();
        renderScriptManageList();

    } catch (error) {
        console.error('Error deleting script:', error);
        if (handleInvalidCode(error)) {
            closeNewScriptModal();
        } else {
            alert(error.message || 'Failed to delete script.');
        }
    }
}
