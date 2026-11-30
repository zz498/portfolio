import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { io as createClient } from 'socket.io-client';
import { spawn } from 'node:child_process';

describe('Arcade Pong match server', () => {
  it('queues two players, starts a one-minute match, and streams its state', async () => {
    const port = 3100 + Math.floor(Math.random() * 500);
    const server = spawn(process.execPath, ['server/index.js'], {
      env: { ...process.env, PORT: String(port) },
      stdio: 'ignore'
    });
    const clients = [];

    try {
      await waitForServer(port);
      const first = createClient(`http://127.0.0.1:${port}`, { reconnection: false });
      clients.push(first);
      await once(first, 'connect');
      const firstProfile = { ...makeProfile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), name: 'Ace' };
      const firstLeaderboard = once(first, 'leaderboard');
      first.emit('playerProfile', firstProfile);
      const initialLeaderboard = await firstLeaderboard;
      assert.match(initialLeaderboard.weekStart, /^\d{4}-\d{2}-\d{2}$/);
      assert.deepEqual(initialLeaderboard.entries, []);

      const waiting = once(first, 'waiting');
      first.emit('joinQueue');
      await waiting;

      const second = createClient(`http://127.0.0.1:${port}`, { reconnection: false });
      clients.push(second);
      await once(second, 'connect');
      const firstStart = once(first, 'matchStart');
      const secondStart = once(second, 'matchStart');
      const firstState = once(first, 'state');
      second.emit('joinQueue');

      const [leftMatch, rightMatch, state] = await Promise.all([firstStart, secondStart, firstState]);
      assert.equal(leftMatch.durationMs, 60_000);
      assert.equal(rightMatch.durationMs, 60_000);
      assert.notEqual(leftMatch.side, rightMatch.side);
      assert.ok(state.remainingMs <= 60_000 && state.remainingMs > 59_000);
      assert.equal(typeof state.ball.x, 'number');

      const profileError = once(first, 'playerProfileError');
      first.emit('playerProfile', { ...firstProfile, name: 'Changed' });
      assert.match((await profileError).message, /cannot change during a match/);

      const movedState = once(first, 'state');
      first.emit('paddle', 0);
      const updatedState = await movedState;
      assert.equal(updatedState[`${leftMatch.side}Y`], 43);
    } finally {
      for (const client of clients) client.disconnect();
      server.kill('SIGTERM');
    }
  });
});

function once(socket, event) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), 5000);
    socket.once(event, (value) => {
      clearTimeout(timeout);
      resolve(value);
    });
    socket.once('connect_error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

async function waitForServer(port) {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }
  throw new Error('Match server did not start');
}

function makeProfile(playerId) {
  return { playerId, name: `RALLY-${playerId.slice(0, 6).toUpperCase()}` };
}
