/**
 * ELO calculation functions for Blood on the Clocktower
 * Ported from botc_elo.py
 */

import SITE_CONFIG from './site-config.js';
import { getCharacterRoleType, normalizeScriptName } from './config.js';

// Constants (from site-config.js)
export const DEFAULT_RATING = SITE_CONFIG.defaultRating ?? 1500;
export const ELO_K_FACTOR = SITE_CONFIG.kFactor ?? 32;
export const MIN_GAMES_FOR_LEADERBOARD = SITE_CONFIG.minGamesForLeaderboard ?? 5;

/**
 * Calculate expected score using ELO formula.
 * @param {number} ratingA - Rating of player/team A
 * @param {number} ratingB - Rating of player/team B
 * @returns {number} Expected score for player/team A (0-1)
 */
export function expectedScore(ratingA, ratingB) {
    return 1.0 / (1.0 + Math.pow(10, (ratingB - ratingA) / 400));
}

// How many imaginary games the starting guess counts for. Higher = the win rates
// need more real games before they influence the ratings.
const BALANCE_PRIOR_GAMES = 20; // All games together, starting at 50/50
const SCRIPT_PRIOR_GAMES = 10;  // One script, starting at the rate of all games

/**
 * Keeps track of how often Evil wins, overall and per script. This decides how
 * surprising a result is: if Evil nearly always wins on a script, a Good win
 * there is worth more points. Only earlier games count, so a new game never
 * changes the points of older ones.
 */
export class GameBalance {
    total = { games: 0, evilWins: 0 };
    scripts = new Map();

    /** Chance (0-1) that Evil wins on this script when both teams are equally strong. */
    evilChance(script) {
        const { games, evilWins } = this.total;
        const overall = (evilWins + BALANCE_PRIOR_GAMES / 2) / (games + BALANCE_PRIOR_GAMES);
        const own = this.scripts.get(normalizeScriptName(script || '')) || { games: 0, evilWins: 0 };
        return (own.evilWins + SCRIPT_PRIOR_GAMES * overall) / (own.games + SCRIPT_PRIOR_GAMES);
    }

    /** Chance (0-1) that Good wins, given the average rating of both teams. */
    expectedGood(script, goodRating, evilRating) {
        const evil = this.evilChance(script);
        const evilBonus = 400 * Math.log10(evil / (1 - evil)); // As rating points
        return expectedScore(goodRating, evilRating + evilBonus);
    }

    record(script, winningTeam) {
        const key = normalizeScriptName(script || '');
        if (!this.scripts.has(key)) this.scripts.set(key, { games: 0, evilWins: 0 });
        for (const count of [this.total, this.scripts.get(key)]) {
            count.games++;
            if (winningTeam === 'Evil') count.evilWins++;
        }
    }
}

/** Travellers are known to everyone and can join late, so they are not rated. */
const isTraveller = player => getCharacterRoleType(player.role || '') === 'Travellers';

/**
 * Player class to track individual player stats
 */
export class Player {
    constructor(name) {
        this.name = name;
        this.currentRating = DEFAULT_RATING;
        this.ratingHistory = [];
        this.gameHistory = [];
        this.ratedGames = 0; // Without games as a Traveller
        this.gamesOverall = 0;
        this.winsOverall = 0;
        this.gamesGood = 0;
        this.winsGood = 0;
        this.gamesEvil = 0;
        this.winsEvil = 0;
    }

    /**
     * Record a single game for this player.
     */
    recordGame(gameNumber, date, team, role, win, ratingBefore, ratingAfter, initialTeam = null, roles = null, { rated = true, expected = null } = {}) {
        if (roles === null) {
            roles = [role];
        }
        if (initialTeam === null) {
            initialTeam = team;
        }

        const record = {
            gameNumber,
            date,
            team,
            role,
            win,
            ratingBefore,
            ratingAfter,
            initialTeam,
            roles,
            rated,
            expected, // Chance to win beforehand (0-1)
        };
        this.gameHistory.push(record);

        if (rated) this.ratedGames += 1;

        // Update win/loss counters
        this.gamesOverall += 1;
        if (win) {
            this.winsOverall += 1;
        }
        if (team === "Good") {
            this.gamesGood += 1;
            if (win) {
                this.winsGood += 1;
            }
        } else if (team === "Evil") {
            this.gamesEvil += 1;
            if (win) {
                this.winsEvil += 1;
            }
        }

        // Calculate percentages for history snapshot
        const overallPct = this.gamesOverall > 0 ? (this.winsOverall / this.gamesOverall) * 100 : null;
        const goodPct = this.gamesGood > 0 ? (this.winsGood / this.gamesGood) * 100 : null;
        const evilPct = this.gamesEvil > 0 ? (this.winsEvil / this.gamesEvil) * 100 : null;

        this.ratingHistory.push({
            gameNumber,
            date,
            rating: ratingAfter,
            overallWinPct: overallPct,
            goodWinPct: goodPct,
            evilWinPct: evilPct,
        });
    }

    /**
     * Get win percentages
     */
    getWinPercentages() {
        return {
            overall: this.gamesOverall > 0 ? (this.winsOverall / this.gamesOverall) * 100 : null,
            good: this.gamesGood > 0 ? (this.winsGood / this.gamesGood) * 100 : null,
            evil: this.gamesEvil > 0 ? (this.winsEvil / this.gamesEvil) * 100 : null,
        };
    }
}

/**
 * Calculate average rating for a team.
 * @param {Array} teamList - Array of player objects with name field
 * @param {Object} players - Map of player name to Player object
 * @returns {number} Average rating of the team
 */
function teamAverage(teamList, players) {
    if (!teamList || teamList.length === 0) {
        return DEFAULT_RATING;
    }
    const sum = teamList.reduce((acc, p) => {
        const player = players[p.name];
        return acc + (player ? player.currentRating : DEFAULT_RATING);
    }, 0);
    return sum / teamList.length;
}

/**
 * Recalculate all player ratings by replaying the game log.
 * @param {Array} gameLog - Array of game records
 * @returns {Object} Map of player name to Player object with calculated stats
 */
export function recalcAll(gameLog) {
    const players = Object.create(null); // No built-in keys such as "constructor"
    const balance = new GameBalance();

    // Sort games chronologically by game_id
    const sortedGames = [...gameLog].sort((a, b) => a.game_id - b.game_id);

    for (const game of sortedGames) {
        // Ensure all players exist
        for (const p of game.players) {
            if (!players[p.name]) {
                players[p.name] = new Player(p.name);
            }
        }

        // Partition players by final team
        const rated = game.players.filter(p => !isTraveller(p));
        const teamGood = rated.filter(p => p.team === "Good");
        const teamEvil = rated.filter(p => p.team === "Evil");

        // Calculate team averages
        const avgGood = teamAverage(teamGood, players);
        const avgEvil = teamAverage(teamEvil, players);

        // Calculate expected scores
        const expGood = balance.expectedGood(game.game_mode, avgGood, avgEvil);
        const expEvil = 1.0 - expGood;

        // Determine results
        const resultGood = game.winning_team === "Good" ? 1 : 0;
        const resultEvil = game.winning_team === "Evil" ? 1 : 0;

        // Update each player's rating
        for (const p of game.players) {
            const player = players[p.name];
            const ratingBefore = player.currentRating;

            const isRated = rated.includes(p);
            const expected = p.team === "Good" ? expGood : expEvil;
            const result = p.team === "Good" ? resultGood : resultEvil;
            const delta = isRated ? ELO_K_FACTOR * (result - expected) : 0;

            const newRating = ratingBefore + delta;
            player.currentRating = newRating;

            const win = p.team === game.winning_team;
            player.recordGame(
                game.game_id,
                game.date,
                p.team,
                p.role || "",
                win,
                ratingBefore,
                newRating,
                p.initial_team,
                p.roles,
                { rated: isRated, expected }
            );
        }

        balance.record(game.game_mode, game.winning_team);
    }

    return players;
}

/**
 * Format percentage for display.
 * @param {number|null} value - Percentage value or null
 * @returns {string} Formatted string
 */
export function pctToStr(value) {
    if (value === null || value === undefined) {
        return "N/A";
    }
    return value.toFixed(1);
}

/**
 * How far luck alone typically moves a rating after this many games. An average
 * player ends up within this distance of the starting rating about 2 out of 3 times.
 * (Formula fitted to simulated games between equally strong players.)
 */
export function ratingMargin(games) {
    const pull = ELO_K_FACTOR / 1280; // Ratings are pulled back to the average
    if (pull <= 0 || pull >= 1) return 0;
    return ELO_K_FACTOR / 2 * Math.sqrt((1 - (1 - pull) ** games) / pull);
}

/**
 * Get leaderboard data from players object.
 * @param {Object} players - Map of player name to Player object
 * @param {number} minGames - Minimum games required to appear on leaderboard
 * @param {boolean} includeProvisional - Also return players with too few games,
 *   at the end and with rank null
 * @returns {Array} Sorted array of player data for leaderboard
 */
export function getLeaderboard(players, minGames = MIN_GAMES_FOR_LEADERBOARD, includeProvisional = false) {
    const leaderboard = [];

    for (const [name, player] of Object.entries(players)) {
        const provisional = player.gamesOverall < minGames;
        if (provisional && !includeProvisional) {
            continue;
        }

        const winPcts = player.getWinPercentages();

        leaderboard.push({
            name: player.name,
            rating: player.currentRating,
            margin: ratingMargin(player.ratedGames),
            provisional,
            gamesPlayed: player.gamesOverall,
            overallWinPct: winPcts.overall,
            goodWinPct: winPcts.good,
            evilWinPct: winPcts.evil,
            ratingHistory: player.ratingHistory,
            gameHistory: player.gameHistory,
        });
    }

    // Ranked players first, then by rating (highest first)
    leaderboard.sort((a, b) => a.provisional - b.provisional || b.rating - a.rating);

    // Add rank. The same rating on screen gives the same rank (1, 2, 2, 4).
    leaderboard.forEach((player, index) => {
        const previous = leaderboard[index - 1];
        const tied = previous && Math.round(previous.rating) === Math.round(player.rating);
        player.rank = player.provisional ? null : tied ? previous.rank : index + 1;
    });

    return leaderboard;
}

/**
 * Calculate rating delta for a player over a game range.
 * @param {Object} player - Player object from leaderboard
 * @param {number} startGame - Starting game number
 * @param {number} endGame - Ending game number
 * @returns {number|null} Rating delta or null if the player did not play in the range
 */
export function getRatingDelta(player, startGame, endGame) {
    if (startGame === null || endGame === null) {
        return null;
    }

    const history = player.ratingHistory;
    if (!history || !history.some(entry => entry.gameNumber >= startGame && entry.gameNumber <= endGame)) {
        return null;
    }

    // Find rating before start_game
    let ratingBefore = DEFAULT_RATING;
    for (const entry of history) {
        if (entry.gameNumber < startGame) {
            ratingBefore = entry.rating;
        } else {
            break;
        }
    }

    // Find rating after end_game
    let ratingAfter = null;
    for (const entry of history) {
        if (entry.gameNumber === endGame) {
            ratingAfter = entry.rating;
            break;
        } else if (entry.gameNumber > endGame) {
            break;
        }
    }

    // If we didn't find at end_game, try to find closest <= end_game
    if (ratingAfter === null) {
        for (let i = history.length - 1; i >= 0; i--) {
            if (history[i].gameNumber <= endGame) {
                ratingAfter = history[i].rating;
                break;
            }
        }
    }

    if (ratingAfter === null) {
        return null;
    }

    return ratingAfter - ratingBefore;
}

/**
 * Sort the leaderboard by a column. Provisional players always come last, and
 * players without a value (no games as Evil, for example) after those with one.
 * @returns {Array} New sorted array
 */
export function sortLeaderboard(leaderboard, column, ascending) {
    const value = {
        name: player => player.name.toLowerCase(),
        rank: player => player.rank ?? -player.rating,
        overall: player => player.overallWinPct,
        good: player => player.goodWinPct,
        evil: player => player.evilWinPct,
        games: player => player.gamesPlayed
    }[column] || (player => player.rating);

    return [...leaderboard].sort((a, b) => {
        const x = value(a);
        const y = value(b);
        const order = typeof x === 'string' ? x.localeCompare(y) : x - y;
        return a.provisional - b.provisional
            || (x === null) - (y === null)
            || (ascending ? order : -order);
    });
}
