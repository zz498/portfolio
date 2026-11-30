import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createWeeklyLeaderboard, getUtcWeekStart, isValidPlayerProfile } from '../server/leaderboard.js';

describe('weekly online leaderboard', () => {
  it('uses Monday in UTC as the week boundary', () => {
    assert.equal(getUtcWeekStart(new Date('2026-11-30T00:00:00.000Z')), '2026-11-30');
    assert.equal(getUtcWeekStart(new Date('2026-11-29T23:59:59.999Z')), '2026-11-23');
  });

  it('ranks server-recorded goals and resets at the next UTC week', () => {
    let now = new Date('2026-11-30T12:00:00.000Z');
    const leaderboard = createWeeklyLeaderboard(() => now);
    const first = profile('11111111-1111-4111-8111-111111111111');
    const second = profile('22222222-2222-4222-8222-222222222222');

    leaderboard.recordGoal(second);
    leaderboard.recordGoal(first);
    leaderboard.recordGoal(first);
    assert.deepEqual(leaderboard.getSnapshot().entries.map(({ name, goals }) => [name, goals]), [
      [first.name, 2],
      [second.name, 1]
    ]);

    now = new Date('2026-12-07T00:00:00.000Z');
    assert.deepEqual(leaderboard.getSnapshot(), { weekStart: '2026-12-07', entries: [] });
  });

  it('accepts valid UUIDs with safe, bounded player nicknames', () => {
    const valid = profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    assert.equal(isValidPlayerProfile(valid), true);
    assert.equal(isValidPlayerProfile({ ...valid, name: 'PLAYER' }), true);
    assert.equal(isValidPlayerProfile({ ...valid, name: 'Élodie_7' }), true);
    assert.equal(isValidPlayerProfile({ ...valid, name: '<script>' }), false);
    assert.equal(isValidPlayerProfile({ ...valid, name: 'A' }), false);
    assert.equal(isValidPlayerProfile({ ...valid, name: 'A'.repeat(17) }), false);
    assert.equal(isValidPlayerProfile({ playerId: 'not-a-uuid', name: 'RALLY-NOT-A-' }), false);
  });
});

function profile(playerId) {
  return { playerId, name: `RALLY-${playerId.slice(0, 6).toUpperCase()}` };
}
