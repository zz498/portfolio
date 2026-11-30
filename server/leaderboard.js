const PLAYER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PLAYER_NAME_PATTERN = /^[\p{L}\p{N} _.'-]+$/u;

export function getUtcWeekStart(date = new Date()) {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const daysSinceMonday = (start.getUTCDay() + 6) % 7;
  start.setUTCDate(start.getUTCDate() - daysSinceMonday);
  return start.toISOString().slice(0, 10);
}

export function isValidPlayerProfile(profile) {
  return profile !== null
    && typeof profile === 'object'
    && typeof profile.playerId === 'string'
    && PLAYER_ID_PATTERN.test(profile.playerId)
    && typeof profile.name === 'string'
    && [...profile.name].length >= 2
    && [...profile.name].length <= 16
    && profile.name.trim() === profile.name
    && PLAYER_NAME_PATTERN.test(profile.name);
}

export function createWeeklyLeaderboard(now = () => new Date()) {
  let weekStart = getUtcWeekStart(now());
  let scores = new Map();

  function refreshWeek() {
    const currentWeek = getUtcWeekStart(now());
    if (currentWeek !== weekStart) {
      weekStart = currentWeek;
      scores = new Map();
    }
  }

  function getSnapshot() {
    refreshWeek();
    const entries = Array.from(scores.values())
      .sort((left, right) => right.goals - left.goals || left.name.localeCompare(right.name))
      .slice(0, 10);
    return { weekStart, entries };
  }

  return {
    recordGoal(profile) {
      refreshWeek();
      const current = scores.get(profile.playerId);
      scores.set(profile.playerId, {
        playerId: profile.playerId,
        name: profile.name,
        goals: (current?.goals ?? 0) + 1
      });
      return getSnapshot();
    },

    getSnapshot
  };
}
