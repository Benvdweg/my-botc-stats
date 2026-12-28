/**
 * Centralized configuration for Blood on the Clocktower (BOTC) analytics.
 * Ported from botc_config.py
 */

// Scripts considered part of the normal rotation
// All other scripts are considered Teensyville (small-player scripts)
const NORMAL_SCRIPTS = new Set([
    "trouble brewing",
    "bad moon rising",
    "sects & violets",
    "trouble in violets",
    "trouble in legion",
    "hide & seek",
    "trouble brewing on expert mode",
    "trained killer",
    "irrational behavior",
    "binary supernovae",
    "everybody can play"
]);

// Dynamic categories loaded from Supabase scripts table.
// Populated via setScriptCategories() — overrides/augments NORMAL_SCRIPTS hardcoded list.
const dynamicScriptCategories = new Map();

/**
 * Update the dynamic script category map from Supabase.
 * @param {Array} scripts - Array of {name, category} objects from fetchScripts()
 */
export function setScriptCategories(scripts) {
    dynamicScriptCategories.clear();
    if (!scripts) return;
    for (const s of scripts) {
        if (s && s.name && s.category) {
            dynamicScriptCategories.set(normalizeScriptName(s.name), s.category);
        }
    }
}

// Mapping of normalized character names to their role types
export const CHARACTER_ROLE_TYPES = {
    // Demons
    "al-hadikhia": "Demons",
    "fang_gu": "Demons",
    "imp": "Demons",
    "kazali": "Demons",
    "legion": "Demons",
    "leviathan": "Demons",
    "lil'_monsta": "Demons",
    "lleech": "Demons",
    "lord_of_typhon": "Demons",
    "no_dashii": "Demons",
    "ojo": "Demons",
    "po": "Demons",
    "pukka": "Demons",
    "riot": "Demons",
    "shabaloth": "Demons",
    "vigormortis": "Demons",
    "vortox": "Demons",
    "yaggababble": "Demons",
    "zombuul": "Demons",
    // Minions
    "assassin": "Minions",
    "baron": "Minions",
    "boffin": "Minions",
    "boomdandy": "Minions",
    "cerenovus": "Minions",
    "devil's_advocate": "Minions",
    "evil_twin": "Minions",
    "fearmonger": "Minions",
    "goblin": "Minions",
    "godfather": "Minions",
    "harpy": "Minions",
    "marionette": "Minions",
    "mastermind": "Minions",
    "mezepheles": "Minions",
    "organ_grinder": "Minions",
    "pit-hag": "Minions",
    "poisoner": "Minions",
    "psychopath": "Minions",
    "scarlet_woman": "Minions",
    "spy": "Minions",
    "summoner": "Minions",
    "vizier": "Minions",
    "widow": "Minions",
    "witch": "Minions",
    "wizard": "Minions",
    "wraith": "Minions",
    "xaan": "Minions",
    // Outsiders
    "barber": "Outsiders",
    "butler": "Outsiders",
    "damsel": "Outsiders",
    "drunk": "Outsiders",
    "golem": "Outsiders",
    "goon": "Outsiders",
    "hatter": "Outsiders",
    "heretic": "Outsiders",
    "hermit": "Outsiders",
    "klutz": "Outsiders",
    "lunatic": "Outsiders",
    "moonchild": "Outsiders",
    "mutant": "Outsiders",
    "ogre": "Outsiders",
    "plague_doctor": "Outsiders",
    "politician": "Outsiders",
    "puzzlemaster": "Outsiders",
    "recluse": "Outsiders",
    "saint": "Outsiders",
    "snitch": "Outsiders",
    "sweetheart": "Outsiders",
    "tinker": "Outsiders",
    "zealot": "Outsiders",
    // Townsfolk
    "acrobat": "Townsfolk",
    "alchemist": "Townsfolk",
    "alsaahir": "Townsfolk",
    "amnesiac": "Townsfolk",
    "artist": "Townsfolk",
    "atheist": "Townsfolk",
    "balloonist": "Townsfolk",
    "banshee": "Townsfolk",
    "bounty_hunter": "Townsfolk",
    "cannibal": "Townsfolk",
    "chambermaid": "Townsfolk",
    "chef": "Townsfolk",
    "choirboy": "Townsfolk",
    "clockmaker": "Townsfolk",
    "courtier": "Townsfolk",
    "cult_leader": "Townsfolk",
    "dreamer": "Townsfolk",
    "empath": "Townsfolk",
    "engineer": "Townsfolk",
    "exorcist": "Townsfolk",
    "farmer": "Townsfolk",
    "fisherman": "Townsfolk",
    "flowergirl": "Townsfolk",
    "fool": "Townsfolk",
    "fortune_teller": "Townsfolk",
    "gambler": "Townsfolk",
    "general": "Townsfolk",
    "gossip": "Townsfolk",
    "grandmother": "Townsfolk",
    "high_priestess": "Townsfolk",
    "huntsman": "Townsfolk",
    "innkeeper": "Townsfolk",
    "investigator": "Townsfolk",
    "juggler": "Townsfolk",
    "king": "Townsfolk",
    "knight": "Townsfolk",
    "librarian": "Townsfolk",
    "lycanthrope": "Townsfolk",
    "magician": "Townsfolk",
    "mathematician": "Townsfolk",
    "mayor": "Townsfolk",
    "minstrel": "Townsfolk",
    "monk": "Townsfolk",
    "nightwatchman": "Townsfolk",
    "noble": "Townsfolk",
    "oracle": "Townsfolk",
    "pacifist": "Townsfolk",
    "philosopher": "Townsfolk",
    "pixie": "Townsfolk",
    "poppy_grower": "Townsfolk",
    "preacher": "Townsfolk",
    "princess": "Townsfolk",
    "professor": "Townsfolk",
    "ravenkeeper": "Townsfolk",
    "sage": "Townsfolk",
    "sailor": "Townsfolk",
    "savant": "Townsfolk",
    "seamstress": "Townsfolk",
    "shugenja": "Townsfolk",
    "slayer": "Townsfolk",
    "snake_charmer": "Townsfolk",
    "soldier": "Townsfolk",
    "steward": "Townsfolk",
    "tea_lady": "Townsfolk",
    "town_crier": "Townsfolk",
    "undertaker": "Townsfolk",
    "village_idiot": "Townsfolk",
    "virgin": "Townsfolk",
    "washerwoman": "Townsfolk",
    // Travellers
    "apprentice": "Travellers",
    "barista": "Travellers",
    "beggar": "Travellers",
    "bishop": "Travellers",
    "bone_collector": "Travellers",
    "bureaucrat": "Travellers",
    "butcher": "Travellers",
    "cacklejack": "Travellers",
    "deviant": "Travellers",
    "gangster": "Travellers",
    "gnome": "Travellers",
    "gunslinger": "Travellers",
    "harlot": "Travellers",
    "judge": "Travellers",
    "matron": "Travellers",
    "scapegoat": "Travellers",
    "thief": "Travellers",
    "voudon": "Travellers",
};

// Fabled characters (game-level modifiers, not player roles)
export const FABLED = [
    "Angel",
    "Buddhist",
    "Deus_Ex_Fiasco",
    "Djinn",
    "Doomsayer",
    "Duchess",
    "Ferryman",
    "Fiddler",
    "Fibbin",
    "Hell's_Librarian",
    "Revolutionary",
    "Sentinel",
    "Spirit_Of_Ivory",
    "Toymaker",
];

// Loric characters (game-level modifiers, not player roles)
export const LORICS = [
    "Big_Wig",
    "Bootlegger",
    "Gardener",
    "God_Of_Ug",
    "Hindu",
    "Knaves",
    "Pope",
    "Storm_Catcher",
    "Tor",
    "Ventriloquist",
    "Zenomancer",
];

/**
 * Return a lowercase stripped version of a script name for comparison.
 */
export function normalizeScriptName(name) {
    return (name || "").trim().toLowerCase();
}

// Scripts that were mostly played with 7 or more players
const largeScripts = new Set();

/**
 * Learn from the games which scripts are played with 7 or more players. Used
 * for scripts that were deleted, so their games keep the right category.
 */
export function learnScriptSizes(games) {
    const counts = new Map();
    for (const game of games) {
        const key = normalizeScriptName(game.game_mode);
        const difference = (game.players || []).length >= 7 ? 1 : -1;
        counts.set(key, (counts.get(key) || 0) + difference);
    }
    largeScripts.clear();
    for (const [key, difference] of counts) {
        if (difference > 0) largeScripts.add(key);
    }
}

/**
 * Categorize a script as 'Normal' or 'Teensyville'.
 * Checks the scripts from Supabase first, then the hardcoded list, then the
 * number of players in its games.
 */
export function categorizeScript(name) {
    const normalized = normalizeScriptName(name);
    if (dynamicScriptCategories.has(normalized)) {
        return dynamicScriptCategories.get(normalized);
    }
    return NORMAL_SCRIPTS.has(normalized) || largeScripts.has(normalized) ? "Normal" : "Teensyville";
}

/**
 * Normalize a character name for consistent lookups.
 * Converts spaces to underscores, handles apostrophes and hyphens,
 * and makes it lowercase for case-insensitive matching.
 */
export function normalizeCharacterName(name) {
    if (!name) return "";
    return name.replace(/ /g, "_").toLowerCase().trim();
}

/**
 * Get the role type for a character.
 * Returns: "Townsfolk", "Outsiders", "Minions", "Demons", or "Travellers"
 */
export function getCharacterRoleType(characterName) {
    const normalized = normalizeCharacterName(characterName);

    // Try exact match first
    if (Object.hasOwn(CHARACTER_ROLE_TYPES, normalized)) {
        return CHARACTER_ROLE_TYPES[normalized];
    }

    // Try with hyphen replaced by underscore
    if (normalized.includes("-")) {
        const altNormalized = normalized.replace(/-/g, "_");
        if (Object.hasOwn(CHARACTER_ROLE_TYPES, altNormalized)) {
            return CHARACTER_ROLE_TYPES[altNormalized];
        }
    }

    // Try with underscore replaced by hyphen
    if (normalized.includes("_")) {
        const altNormalized = normalized.replace(/_/g, "-");
        if (Object.hasOwn(CHARACTER_ROLE_TYPES, altNormalized)) {
            return CHARACTER_ROLE_TYPES[altNormalized];
        }
    }

    return "Unknown";
}
