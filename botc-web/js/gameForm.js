/**
 * The dialog to add and edit games. Shared by all pages.
 */

import {
    addScript, clearStoredCode, deleteGame, deleteScript, fetchScripts, getGameById, getStoredCode,
    getStoredPermissionLevel, isDemoMode, isInvalidCodeError, storeCode, storePermissionLevel,
    submitGame, updateGame, validateAccessCodeWithLevel
} from './supabase.js';
import { CHARACTER_ROLE_TYPES, FABLED, LORICS } from './config.js';
import { closeDialog, openDialog, setUpDialog } from './dialog.js';
import { checkRows, formatText, parseText, rowFromPlayer, rowsToPlayers, teamForRole, toText } from './playerRows.js';
import { addSuggestions } from './suggest.js';

const DRAFT_KEY = 'botc_game_draft';
const MESSAGE_KEY = 'botc_message';
const MAX_BUTTONS = 14; // Regular players shown as buttons
const TEAM_OPTIONS = [['', 'Choose'], ['Good', 'Good'], ['Evil', 'Evil'], ['Good>Evil', 'Good to Evil'], ['Evil>Good', 'Evil to Good']];

const TEMPLATE = `
<div class="modal game-form">
    <button class="modal-close" aria-label="Close">&times;</button>
    <h2 id="gf-heading"></h2>

    <form id="gf-code-step" hidden>
        <label for="gf-code">Access code</label>
        <div class="inline">
            <input type="password" id="gf-code" autocomplete="off">
            <button class="primary">Continue</button>
        </div>
        <p id="gf-code-error" class="error-text" role="alert"></p>
    </form>

    <div id="gf-main" class="game-form-columns">
        <div>
            <div id="gf-list-view">
                <div id="gf-people" class="chips"></div>
                <div class="links">
                    <button type="button" class="link" id="gf-same">Same players as last game</button>
                    <button type="button" class="link" id="gf-to-text">Type as text</button>
                    <button type="button" class="link" id="gf-clear">Clear</button>
                </div>
                <div class="player-row player-row-head"><span>Player</span><span>Role</span><span>Team</span></div>
                <div id="gf-rows"></div>
                <p id="gf-count" class="muted"></p>
                <ul id="gf-hints" class="hints"></ul>
            </div>
            <div id="gf-text-view" hidden>
                <label for="gf-text">One player per line, for example: Sarah_Lin Fortune_Teller</label>
                <textarea id="gf-text" rows="12" spellcheck="false"></textarea>
                <p class="muted">Several roles: Snake_Charmer+Witch. Changed team: Good->Evil at the end of the line.</p>
                <p id="gf-text-error" class="error-text" role="alert"></p>
                <button type="button" id="gf-to-list">Use this list</button>
            </div>
        </div>

        <div class="game-form-details">
            <div>
                <span class="label" id="gf-winner-label">Winner</span>
                <div class="winner" role="group" aria-labelledby="gf-winner-label">
                    <button type="button" data-winner="Good">Good</button>
                    <button type="button" data-winner="Evil">Evil</button>
                </div>
            </div>
            <div>
                <label for="gf-script">Script</label>
                <select id="gf-script"></select>
            </div>
            <div id="gf-script-panel" class="script-panel" hidden>
                <label for="gf-script-name">New script</label>
                <input id="gf-script-name" maxlength="200">
                <select id="gf-script-category" aria-label="Category">
                    <option value="Normal">Normal (7 or more players)</option>
                    <option value="Teensyville">Teensyville (5 or 6 players)</option>
                </select>
                <div class="inline">
                    <button type="button" id="gf-script-save">Add script</button>
                    <button type="button" class="link" id="gf-script-cancel">Cancel</button>
                </div>
                <p id="gf-script-error" class="error-text" role="alert"></p>
                <ul id="gf-script-list"></ul>
            </div>
            <div>
                <label for="gf-storyteller">Storyteller</label>
                <div class="suggest"><input id="gf-storyteller" maxlength="200"></div>
            </div>
            <div>
                <label for="gf-date">Date</label>
                <input type="date" id="gf-date" min="2000-01-01">
            </div>
            <div>
                <label for="gf-title">Title (optional)</label>
                <input id="gf-title" maxlength="200">
            </div>
            <button type="button" class="link" id="gf-more">Add Fabled or Lorics</button>
            <div id="gf-extra" hidden>
                <label for="gf-fabled">Fabled</label>
                <div class="suggest"><input id="gf-fabled"></div>
                <label for="gf-lorics">Lorics</label>
                <div class="suggest"><input id="gf-lorics"></div>
            </div>
            <p id="gf-error" class="error-text" role="alert"></p>
            <button type="button" class="primary" id="gf-save"></button>
            <button type="button" class="danger" id="gf-delete">Delete game</button>
        </div>
    </div>
</div>`;

const ROLES = Object.entries(CHARACTER_ROLE_TYPES)
    .map(([key, type]) => ({
        text: toText(key).replace(/(^| )[a-z]/g, letter => letter.toUpperCase()),
        note: type === 'Townsfolk' ? type : type.slice(0, -1)
    }))
    .sort((a, b) => a.text.localeCompare(b.text));

const $ = id => document.getElementById(`gf-${id}`);
const FIELDS = ['script', 'storyteller', 'date', 'title', 'fabled', 'lorics'];
const localDay = date => new Date(date).toLocaleDateString('sv'); // YYYY-MM-DD
const today = () => localDay(new Date());

let dialog = null;
let knownNames = [];      // Players as stored, most games first
let storytellers = [];
let gameScripts = [];
let lastGame = null;
let scripts = null;       // From the database, loaded when the form opens
let rows = [];
let winner = '';
let editing = null;       // The game being edited, or null for a new game
let before = '';          // Form state when editing started
let busy = false;
let codeDone = null;      // What to do after a correct code

/**
 * @param {Array} games - All games
 */
export function initGameForm(games) {
    showSavedMessage();
    setGames(games);

    dialog = document.createElement('div');
    dialog.className = 'modal-overlay';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'gf-heading');
    dialog.innerHTML = TEMPLATE;
    document.body.append(dialog);
    setUpDialog(dialog, {
        canClose: () => !busy && (!editing || getState() === before || window.confirm('Discard your changes to this game?')),
        onClose: () => { editing = null; }
    });

    drawPeople();
    $('code-step').addEventListener('submit', checkCode);
    document.querySelectorAll('[data-winner]').forEach(button => {
        button.addEventListener('click', () => { setWinner(button.dataset.winner); saveDraft(); });
    });
    $('same').addEventListener('click', () => {
        rows = lastGame.players.map(player => newRow(toText(player.name)));
        drawRows();
        $('rows').querySelector('.role').focus();
    });
    $('clear').addEventListener('click', () => { fillForm(emptyGame()); drawRows(); });
    $('to-text').addEventListener('click', () => {
        $('text').value = formatText(rows);
        $('text-error').textContent = '';
        showText(true);
        $('text').focus();
    });
    $('to-list').addEventListener('click', readText);
    $('script').addEventListener('change', () => {
        if ($('script').value !== '__new__') return saveDraft();
        selectScript($('script').dataset.last || '');
        showScriptPanel(true);
    });
    $('script-save').addEventListener('click', saveScript);
    $('script-cancel').addEventListener('click', () => showScriptPanel(false));
    $('script-name').addEventListener('keydown', e => { if (e.key === 'Enter') saveScript(); });
    $('more').addEventListener('click', () => { showExtra(true); $('fabled').focus(); });
    $('save').addEventListener('click', save);
    $('delete').addEventListener('click', removeGame);
    dialog.addEventListener('input', saveDraft);
    dialog.addEventListener('change', saveDraft);

    const options = list => () => list.map(name => ({ text: toText(name) }));
    addSuggestions($('storyteller'), () => options([...new Set([...storytellers, ...knownNames])])(), { onPick: saveDraft });
    addSuggestions($('fabled'), options(FABLED), { separator: ',', fixed: true, onPick: saveDraft });
    addSuggestions($('lorics'), options(LORICS), { separator: ',', fixed: true, onPick: saveDraft });

    document.getElementById('add-game').addEventListener('click', openNewGame);
}

function setGames(games) {
    const byCount = values => {
        const counts = new Map();
        for (const value of values) if (value) counts.set(value, (counts.get(value) || 0) + 1);
        return [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));
    };
    knownNames = byCount(games.flatMap(game => game.players.map(player => player.name)));
    storytellers = byCount(games.flatMap(game => (game.story_teller || '').split('+').map(name => name.trim())));
    gameScripts = byCount(games.map(game => game.game_mode));
    lastGame = games.reduce((last, game) => !last || game.game_id > last.game_id ? game : last, null);
}

// ---------- Opening ----------

export function openNewGame() {
    editing = null;
    start('Add game', Boolean(getStoredCode()), () => {
        fillForm(readDraft() || emptyGame());
        drawRows();
    });
}

/** Open an existing game. The latest version is loaded from the database. */
export function openEditGame(gameId) {
    start(`Edit game #${gameId}`, getStoredPermissionLevel() === 'edit', async () => {
        const game = await getGameById(gameId);
        editing = game;
        fillForm({
            rows: game.players.map(rowFromPlayer),
            winner: game.winning_team,
            script: game.game_mode || '',
            storyteller: toText(game.story_teller).replace(/\s*\+\s*/g, ' + '),
            date: game.date ? localDay(game.date) : '',
            title: game.episode_title || '',
            fabled: (game.modifiers?.fabled || []).map(toText).join(', '),
            lorics: (game.modifiers?.lorics || []).map(toText).join(', ')
        });
        drawRows();
        before = getState();
    }, true);
}

async function start(heading, hasCode, show, needsEdit = false) {
    $('heading').textContent = heading;
    $('error').textContent = '';
    $('main').hidden = true;
    $('code-step').hidden = true;
    openDialog(dialog);

    const open = async () => {
        try {
            await loadScripts();
            await show();
        } catch (error) {
            console.error('Could not open the game:', error);
            $('code-step').hidden = true;
            window.alert('Could not load the game. Please try again.');
            closeDialog(dialog);
            return;
        }
        $('save').textContent = editing ? 'Save changes' : 'Save game';
        $('delete').hidden = !editing;
        $('same').hidden = Boolean(editing) || !lastGame;
        $('clear').hidden = Boolean(editing);
        showMain();
    };
    if (hasCode || isDemoMode()) await open();
    else askCode(needsEdit, open);
}

function showMain() {
    $('code-step').hidden = true;
    $('main').hidden = false;
}

// ---------- Access code ----------

function askCode(needsEdit, done, message = '') {
    codeDone = { needsEdit, done };
    $('main').hidden = true;
    $('code-step').hidden = false;
    $('code').value = '';
    $('code-error').textContent = message;
    $('code').focus();
}

async function checkCode(event) {
    event.preventDefault();
    const code = $('code').value.trim();
    const button = $('code-step').querySelector('.primary');
    if (!code) return;

    button.disabled = true;
    $('code-error').textContent = '';
    try {
        const level = await validateAccessCodeWithLevel(code);
        if (!level) {
            $('code-error').textContent = 'This code is not correct.';
        } else if (codeDone.needsEdit && level !== 'edit') {
            $('code-error').textContent = 'This code can only add games. Enter the edit code.';
        } else {
            storeCode(code);
            storePermissionLevel(level);
            await codeDone.done();
        }
    } catch (error) {
        $('code-error').textContent = error.message || 'Could not check the code. Please try again.';
    } finally {
        button.disabled = false;
    }
}

/** The stored code was refused: ask for a new one and keep the form. */
function handleInvalidCode(error) {
    if (!isInvalidCodeError(error)) return false;
    clearStoredCode();
    askCode(Boolean(editing), showMain, 'Your code is no longer valid. Enter the new code; your input is kept.');
    return true;
}

// ---------- Form contents ----------

const newRow = name => ({ name, role: '', team: '', manual: false });

const emptyGame = () => ({ rows: [], winner: '', script: '', storyteller: '', date: today(), title: '', fabled: '', lorics: '' });

function fillForm(state) {
    rows = state.rows;
    setWinner(state.winner);
    for (const field of FIELDS) {
        if (field === 'script') selectScript(state.script);
        else $(field).value = state[field];
    }
    $('date').max = today();
    $('error').textContent = '';
    showExtra(Boolean(state.fabled || state.lorics));
    $('text').value = state.text || '';
    $('text-error').textContent = '';
    showText(Boolean(state.text));
    showScriptPanel(false);
}

function getState() {
    const fields = Object.fromEntries(FIELDS.map(field => [field, $(field).value]));
    return JSON.stringify({ rows, winner, ...fields, text: $('text-view').hidden ? '' : $('text').value });
}

function saveDraft() {
    if (editing || $('main').hidden) return;
    try {
        localStorage.setItem(DRAFT_KEY, getState());
    } catch { /* storage is full or blocked: only the draft is lost */ }
}

function readDraft() {
    try {
        const draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
        if (!draft || !Array.isArray(draft.rows)) return null;
        // Nothing entered yet: use the date of today, not of an earlier visit
        const { rows: savedRows, date, ...fields } = draft;
        const isEmpty = savedRows.length === 0 && Object.values(fields).every(value => !value);
        return isEmpty ? null : draft;
    } catch {
        return null;
    }
}

function setWinner(team) {
    winner = team;
    dialog.querySelectorAll('[data-winner]').forEach(button => {
        button.setAttribute('aria-pressed', button.dataset.winner === team);
    });
}

function showText(show) {
    $('text-view').hidden = !show;
    $('list-view').hidden = show;
}

function showExtra(show) {
    $('extra').hidden = !show;
    $('more').hidden = show;
}

function readText() {
    const result = parseText($('text').value);
    $('text-error').textContent = result.errors.join('\n');
    if (result.errors.length > 0) return false;
    rows = result.rows;
    showText(false);
    drawRows();
    return true;
}

// ---------- Players ----------

const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const isAdded = name => rows.some(row => sameName(row.name, name));

function drawPeople() {
    $('people').replaceChildren(...knownNames.slice(0, MAX_BUTTONS).map(known => {
        const name = toText(known);
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = name;
        button.addEventListener('click', () => {
            if (isAdded(name)) rows = rows.filter(row => !sameName(row.name, name));
            else rows.push(newRow(name));
            drawRows();
        });
        return button;
    }));
}

function drawRows() {
    $('rows').replaceChildren(...rows.map(row => drawRow(row)), drawNewRow());
    updateHints();
}

function field(className, label, value) {
    const wrapper = document.createElement('div');
    wrapper.className = 'suggest';
    const input = document.createElement('input');
    input.className = className;
    input.value = value;
    input.maxLength = 100;
    input.setAttribute('aria-label', label);
    wrapper.append(input);
    return { wrapper, input };
}

function drawRow(row) {
    const element = document.createElement('div');
    element.className = 'player-row';
    const name = field('name', 'Player', row.name);
    const role = field('role', `Role of ${row.name}`, row.role);

    const team = document.createElement('select');
    team.setAttribute('aria-label', `Team of ${row.name}`);
    for (const [value, text] of TEAM_OPTIONS) team.add(new Option(text, value));
    const showTeam = () => {
        team.value = row.team;
        team.className = row.team ? (row.team.endsWith('Evil') ? 'evil-text' : 'good-text') : '';
    };
    showTeam();

    const updateName = () => {
        if (!name.input.value.trim()) name.input.value = row.name;
        row.name = name.input.value.trim();
        updateHints();
    };
    const updateRole = () => {
        // Known roles get their normal spelling: "imp" -> "Imp"
        row.role = role.input.value.split('+').map(part => part.trim()).filter(part => part)
            .map(part => ROLES.find(({ text }) => sameName(text, part))?.text ?? part).join(' + ');
        role.input.value = row.role;
        if (!row.manual) row.team = teamForRole(row.role);
        showTeam();
        updateHints();
    };
    addSuggestions(name.input, () => knownNames.map(known => ({ text: toText(known) })), {
        onPick: updateName, onEnter: () => role.input.focus()
    });
    addSuggestions(role.input, () => ROLES, {
        fixed: true,
        onPick: updateRole,
        onEnter: () => {
            updateRole();
            (element.nextElementSibling.querySelector('.role') || element.nextElementSibling.querySelector('input')).focus();
        }
    });
    name.input.addEventListener('change', updateName);
    role.input.addEventListener('change', updateRole);
    team.addEventListener('change', () => {
        row.team = team.value;
        row.manual = team.value !== '';
        showTeam();
        updateHints();
    });

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Remove ${row.name}`);
    remove.addEventListener('click', () => {
        rows.splice(rows.indexOf(row), 1);
        drawRows();
        $('rows').lastElementChild.querySelector('input').focus();
    });

    element.append(name.wrapper, role.wrapper, team, remove);
    return element;
}

/** The last line, to add someone who has no button. */
function drawNewRow() {
    const element = document.createElement('div');
    element.className = 'player-row';
    const { wrapper, input } = field('name', 'Add player', '');
    input.placeholder = 'Add player';
    const add = () => {
        const name = input.value.trim();
        input.value = '';
        if (!name || isAdded(name)) return;
        const row = newRow(name);
        rows.push(row);
        element.before(drawRow(row));
        updateHints();
    };
    addSuggestions(input, () => knownNames.filter(known => !isAdded(toText(known))).map(known => ({ text: toText(known) })), { onEnter: add });
    input.addEventListener('change', add); // Also when leaving the field
    element.append(wrapper);
    return element;
}

function updateHints() {
    [...$('people').children].forEach(button => button.setAttribute('aria-pressed', isAdded(button.textContent)));
    const last = team => rows.filter(row => row.team.split('>').at(-1) === team).length;
    $('count').textContent = rows.length > 0 ? `${rows.length} players: ${last('Good')} Good, ${last('Evil')} Evil` : '';
    const { roles, setup } = checkRows(rows);
    const unknown = roles.filter(text => text.startsWith('Unknown'));
    $('hints').replaceChildren(...[...unknown, ...setup].map(text => {
        const item = document.createElement('li');
        item.textContent = text;
        return item;
    }));
    saveDraft();
}

// ---------- Scripts ----------

async function loadScripts(refresh = false) {
    if (scripts && !refresh) return;
    const selected = $('script').value;
    scripts = await fetchScripts();
    const names = scripts.length > 0 ? scripts.map(script => script.name) : [...gameScripts].sort((a, b) => a.localeCompare(b));
    $('script').replaceChildren(new Option('Choose', ''), ...names.map(name => new Option(name)), new Option('Add or delete a script...', '__new__'));
    selectScript(selected);
}

/** Select a script. One that was deleted is added to the list, so it is not lost. */
function selectScript(name) {
    const select = $('script');
    if (![...select.options].some(option => option.value === name)) select.add(new Option(name), 1);
    select.value = name;
    select.dataset.last = name;
}

function showScriptPanel(show) {
    $('script-panel').hidden = !show;
    if (!show) return;
    $('script-name').value = '';
    $('script-error').textContent = '';
    const canDelete = getStoredPermissionLevel() === 'edit';
    $('script-list').replaceChildren(...(canDelete ? scripts : []).map(script => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'link';
        button.textContent = 'Delete';
        button.setAttribute('aria-label', `Delete ${script.name}`);
        button.addEventListener('click', () => removeScript(script.name));
        item.append(script.name, button);
        return item;
    }));
    $('script-name').focus();
}

async function saveScript() {
    const name = $('script-name').value.trim();
    if (!name) return;
    if (scripts.some(script => script.name.toLowerCase() === name.toLowerCase())) {
        $('script-error').textContent = 'This script already exists.';
        return;
    }
    await changeScripts($('script-save'), async () => {
        await addScript({ name, category: $('script-category').value }, getStoredCode());
        await loadScripts(true);
        selectScript(name);
        showScriptPanel(false);
        saveDraft();
    });
}

async function removeScript(name) {
    if (!window.confirm(`Delete the script "${name}"? Games with this script are kept.`)) return;
    await changeScripts($('script-save'), async () => {
        await deleteScript(name, getStoredCode());
        await loadScripts(true);
        showScriptPanel(true);
    });
}

async function changeScripts(button, action) {
    button.disabled = true;
    $('script-error').textContent = '';
    try {
        await action();
    } catch (error) {
        if (!handleInvalidCode(error)) $('script-error').textContent = error.message || 'Could not change the scripts.';
    } finally {
        button.disabled = false;
    }
}

// ---------- Saving ----------

const splitList = text => text.split(',').map(part => part.trim().replace(/\s+/g, '_')).filter(part => part);

function readGame() {
    const fabled = splitList($('fabled').value);
    const lorics = splitList($('lorics').value);
    const oldDate = editing?.date ? localDay(editing.date) : today();
    const storyteller = $('storyteller').value.split('+').filter(name => name.trim());
    return {
        players: rowsToPlayers(rows, knownNames),
        winning_team: winner,
        game_mode: $('script').value || null,
        story_teller: rowsToPlayers(storyteller.map(name => ({ name, role: '', team: '' })), [...storytellers, ...knownNames])
            .map(player => player.name).join('+'),
        modifiers: fabled.length > 0 || lorics.length > 0 ? { fabled, lorics } : null,
        episode_title: $('title').value.trim() || null,
        // Only sent if it differs, so the exact time of other games is kept
        date: $('date').value && $('date').value !== oldDate ? $('date').value : undefined
    };
}

async function save() {
    $('error').textContent = '';
    if (!$('text-view').hidden && !readText()) return;

    const { errors, roles } = checkRows(rows);
    if (!winner) errors.push('Choose the winner.');
    if (!$('script').value && !(editing && !editing.game_mode)) errors.push('Choose the script.');
    if (!$('storyteller').value.trim()) errors.push('Fill in the storyteller.');
    if (!$('date').checkValidity()) errors.push('Choose a date that is not in the future.');
    if (errors.length > 0) {
        $('error').textContent = errors.join('\n');
        return;
    }
    if (roles.length > 0 && !window.confirm(`${roles.join('\n')}\n\nSave anyway?`)) return;

    const game = readGame();
    await finish(async () => {
        const saved = editing
            ? await updateGame(editing.game_id, game, getStoredCode())
            : await submitGame(game, getStoredCode());
        if (!editing) localStorage.removeItem(DRAFT_KEY);
        const dateSaved = !game.date || localDay(saved.date) === game.date;
        return `Game #${saved.game_id} saved.${dateSaved ? '' : ' The date was not: run setup/migrations/004-game-date.sql in Supabase first.'}`;
    });
}

async function removeGame() {
    if (!window.confirm(`Delete game #${editing.game_id}?`)) return;
    await finish(async () => {
        await deleteGame(editing.game_id, getStoredCode());
        return `Game #${editing.game_id} deleted.`;
    });
}

/** Run a change and reload the page, so everything shows the new data. */
async function finish(action) {
    busy = true;
    $('save').disabled = $('delete').disabled = true;
    try {
        const message = await action();
        sessionStorage.setItem(MESSAGE_KEY, message);
        location.reload();
    } catch (error) {
        console.error('Could not save:', error);
        if (!handleInvalidCode(error)) $('error').textContent = error.message || 'Could not save. Please try again.';
        busy = false;
        $('save').disabled = $('delete').disabled = false;
    }
}

function showSavedMessage() {
    const message = sessionStorage.getItem(MESSAGE_KEY);
    if (!message) return;
    sessionStorage.removeItem(MESSAGE_KEY);
    const element = document.createElement('p');
    element.className = 'saved-message';
    element.setAttribute('role', 'status');
    element.textContent = message;
    document.querySelector('main').prepend(element);
}
