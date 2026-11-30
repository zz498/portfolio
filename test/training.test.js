import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { advanceTrainingState, createTrainingState, startTrainingFinalRound, TRAINING_DURATION_MS } from '../src/training.js';

describe('single-player training', () => {
  it('starts a one-minute match and clamps the player paddle to the court', () => {
    const state = createTrainingState();

    assert.equal(TRAINING_DURATION_MS, 60_000);
    assert.equal(state.leftY, 250);
    advanceTrainingState(state, 0, -100);
    assert.equal(state.leftY, 43);
  });

  it('resets the ball to center when a tied match enters its final round', () => {
    const state = createTrainingState();
    state.leftScore = 2;
    state.rightScore = 2;
    state.ball.x = 100;

    startTrainingFinalRound(state);

    assert.equal(state.ball.x, 500);
    assert.equal(state.ball.y, 250);
    assert.equal(Math.abs(state.ball.vx), 350);

    advanceTrainingState(state, 1 / 60, 250);
    assert.notEqual(state.ball.x, 500);
  });

  it('returns the ball from the CPU paddle and awards points when a paddle misses', () => {
    const state = createTrainingState();
    state.ball = { x: 947, y: state.rightY, vx: 350, vy: 0 };
    advanceTrainingState(state, 1 / 30, 250);
    assert.ok(state.ball.vx < 0);

    state.ball = { x: -9, y: 250, vx: -350, vy: 0 };
    advanceTrainingState(state, 1 / 30, 250);
    assert.equal(state.rightScore, 1);
    assert.equal(state.ball.x, 500);
  });
});
