export const TRAINING_DURATION_MS = 60_000;

const WIDTH = 1000;
const HEIGHT = 500;
const PADDLE_X = { left: 40, right: WIDTH - 40 };
const PADDLE_WIDTH = 14;
const PADDLE_HALF_HEIGHT = 43;
const BALL_RADIUS = 8;

export function createTrainingState() {
  return {
    leftY: HEIGHT / 2,
    rightY: HEIGHT / 2,
    leftScore: 0,
    rightScore: 0,
    ball: { x: WIDTH / 2, y: HEIGHT / 2, vx: 350, vy: 115 }
  };
}

export function startTrainingFinalRound(state) {
  state.ball = {
    x: WIDTH / 2,
    y: HEIGHT / 2,
    vx: Math.random() < 0.5 ? -350 : 350,
    vy: (Math.random() * 2 - 1) * 160
  };
  return state;
}

export function advanceTrainingState(state, deltaSeconds, playerY) {
  const dt = Math.min(Math.max(deltaSeconds, 0), 1 / 30);
  state.leftY = clamp(playerY, PADDLE_HALF_HEIGHT, HEIGHT - PADDLE_HALF_HEIGHT);

  const ball = state.ball;
  const aiTarget = ball.vx > 0 ? ball.y : HEIGHT / 2;
  const aiStep = Math.sign(aiTarget - state.rightY) * Math.min(Math.abs(aiTarget - state.rightY), 210 * dt);
  state.rightY = clamp(state.rightY + aiStep, PADDLE_HALF_HEIGHT, HEIGHT - PADDLE_HALF_HEIGHT);

  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  if (ball.y - BALL_RADIUS <= 0) {
    ball.y = BALL_RADIUS;
    ball.vy = Math.abs(ball.vy);
  } else if (ball.y + BALL_RADIUS >= HEIGHT) {
    ball.y = HEIGHT - BALL_RADIUS;
    ball.vy = -Math.abs(ball.vy);
  }

  for (const side of ['left', 'right']) {
    const direction = side === 'left' ? -1 : 1;
    const paddleFace = PADDLE_X[side] - direction * (PADDLE_WIDTH / 2);
    const crossedPaddle = side === 'left'
      ? ball.vx < 0 && ball.x - BALL_RADIUS <= paddleFace && ball.x + BALL_RADIUS >= paddleFace
      : ball.vx > 0 && ball.x + BALL_RADIUS >= paddleFace && ball.x - BALL_RADIUS <= paddleFace;
    if (!crossedPaddle) continue;

    const paddleY = side === 'left' ? state.leftY : state.rightY;
    const offset = (ball.y - paddleY) / PADDLE_HALF_HEIGHT;
    if (Math.abs(offset) <= 1) {
      ball.x = side === 'left' ? paddleFace + BALL_RADIUS : paddleFace - BALL_RADIUS;
      ball.vx = (side === 'left' ? 1 : -1) * Math.min(Math.abs(ball.vx) * 1.035, 760);
      ball.vy = clamp(ball.vy * 0.35 + offset * 350, -480, 480);
    }
  }

  if (ball.x < -BALL_RADIUS) {
    state.rightScore += 1;
    resetBall(state, -1);
  } else if (ball.x > WIDTH + BALL_RADIUS) {
    state.leftScore += 1;
    resetBall(state, 1);
  }

  return state;
}

function resetBall(state, direction) {
  state.ball = {
    x: WIDTH / 2,
    y: HEIGHT / 2,
    vx: 350 * direction,
    vy: (Math.random() * 2 - 1) * 160
  };
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, value));
}
