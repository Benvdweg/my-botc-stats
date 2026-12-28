/**
 * Calculations for the player profile page.
 */

import { recalcAll, getLeaderboard, ratingMargin, MIN_GAMES_FOR_LEADERBOARD } from './elo.js';

// Fewer games than this says too little to call something "best" or "toughest"
export const MIN_ROLE_GAMES = 3;
export const MIN_SHARED_GAMES = 5;

const nameKey = name => String(name || '').trim().toLowerCase().replace(/[\s_]+/g, '_');

/**
 * Find the exact player name for a name from the URL ("sarah lin" -> "Sarah_Lin").
 * @returns {string|null}
 */
export function findPlayerName(games, name) {
    const key = nameKey(name);
    for (const game of games) {
        for (const player of game.players) {
            if (nameKey(player.name) === key) return player.name;
        }
    }
    return null;
}

// Imaginary average games, so that a few lucky games do not beat a long good record
const PRIOR_GAMES = 5;

/** Count games, wins and expected wins per key. */
class Tally {
    entries = new Map();

    add(key, { win, expected }) {
        const entry = this.entries.get(key) || { name: key, games: 0, wins: 0, expectedWins: 0 };
        entry.games++;
        entry.expectedWins += expected;
        if (win) entry.wins++;
        this.entries.set(key, entry);
    }

    list(minGames = 1) {
        return [...this.entries.values()]
            .filter(entry => entry.games >= minGames)
            .map(entry => ({
                ...entry,
                winPct: entry.wins / entry.games * 100,
                expectedPct: entry.expectedWins / entry.games * 100,
                // Better (+) or worse (-) than expected
                score: (entry.wins - entry.expectedWins) / (entry.games + PRIOR_GAMES)
            }));
    }
}

// Ties are decided by the number of games, then by name
const byGames = (a, b) => b.games - a.games || a.name.localeCompare(b.name);
const byBest = (a, b) => b.score - a.score || byGames(a, b);
const byWorst = (a, b) => a.score - b.score || byGames(a, b);

/**
 * Calculate everything shown on a profile.
 * @param {Array} games - All games
 * @param {string} name - Exact player name, see findPlayerName()
 */
export function buildPlayerProfile(games, name, minGames = MIN_GAMES_FOR_LEADERBOARD) {
    const allPlayers = recalcAll(games);
    const player = allPlayers[name];
    const leaderboard = getLeaderboard(allPlayers, minGames);
    const gamesById = new Map(games.map(game => [game.game_id, game]));

    const roles = new Tally();
    const scripts = new Tally();
    const teammates = new Tally();
    const opponents = new Tally();
    let streak = 0;
    let longestWinStreak = 0;

    const history = player.gameHistory.map(record => {
        const game = gamesById.get(record.gameNumber);

        for (const role of new Set(record.roles)) {
            if (role) roles.add(role, record);
        }
        scripts.add(game.game_mode || 'Unknown', record);
        for (const other of game.players) {
            if (other.name === name) continue;
            (other.team === record.team ? teammates : opponents).add(other.name, record);
        }

        // Positive: wins in a row, negative: losses in a row
        streak = record.win ? Math.max(streak, 0) + 1 : Math.min(streak, 0) - 1;
        longestWinStreak = Math.max(longestWinStreak, streak);

        return { ...record, game, delta: record.ratingAfter - record.ratingBefore };
    });

    const winPct = player.getWinPercentages();
    return {
        name,
        rating: player.currentRating,
        margin: ratingMargin(player.ratedGames),
        ratingHistory: player.ratingHistory,
        rank: leaderboard.find(entry => entry.name === name)?.rank ?? null,
        rankedPlayers: leaderboard.length,
        gamesUntilRank: Math.max(minGames - player.gamesOverall, 0),
        games: player.gamesOverall,
        wins: player.winsOverall,
        winPct: winPct.overall,
        good: { games: player.gamesGood, wins: player.winsGood, winPct: winPct.good },
        evil: { games: player.gamesEvil, wins: player.winsEvil, winPct: winPct.evil },
        roles: roles.list().sort(byGames),
        scripts: scripts.list().sort(byGames),
        bestRole: roles.list(MIN_ROLE_GAMES).sort(byBest)[0] ?? null,
        bestTeammate: teammates.list(MIN_SHARED_GAMES).sort(byBest)[0] ?? null,
        toughestOpponent: opponents.list(MIN_SHARED_GAMES).sort(byWorst)[0] ?? null,
        currentStreak: streak,
        longestWinStreak,
        history: history.reverse() // Newest first
    };
}
