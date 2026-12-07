/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

// 恐龙快跑规则引擎，与服务端 pkg/dino/dino.go 逐条对应。浏览器按帧记下每次按键状态变化，结束时上传，
// 服务端用同一个种子重放整局来结算成绩和奖励。两边任何规则差异都会导致结算成绩与前端不一致：
// 改规则时必须两边一起改，并用 pkg/dino/testdata/generate_golden.mjs 重新生成跨端对照记录。
// 只用整数运算，随机数是与服务端逐位一致的 mulberry32。

export const TICKS_PER_SECOND = 60;
export const MAX_TICKS = 60 * 60 * TICKS_PER_SECOND;

export const SCALE = 100;
export const SCREEN_WIDTH = 600;
export const SCREEN_HEIGHT = 200;
export const GROUND_Y = 172;

export const DINO_X = 56;
export const DINO_WIDTH = 34;
export const DINO_HEIGHT = 42;
export const DINO_DUCK_WIDTH = 46;
export const DINO_DUCK_HEIGHT = 24;

export const GRAVITY = 68;
export const FAST_FALL_GRAVITY = 220;
export const JUMP_VELOCITY = -1260;
export const MAX_FALL_SPEED = 1600;

export const BASE_SPEED = 520;
export const MAX_SPEED = 1160;
export const SPEED_STEP_TICKS = 15;
export const SCORE_DISTANCE_DIV = 5000;

export const FIRST_OBSTACLE_X = 660;
export const BIRDS_UNLOCK_TICKS = 900;

export const INPUT_NONE = 0;
export const INPUT_JUMP = 1;
export const INPUT_DUCK = 2;
export const INPUT_BOTH = 3;

export const ACTION_WINDOW_TICKS = TICKS_PER_SECOND;
export const HUMAN_PRESS_LIMIT = 12;

export const OBSTACLE_SPECS = [
  { width: 20, height: 36, y: GROUND_Y - 36 }, // 0: 小单株仙人掌
  { width: 24, height: 50, y: GROUND_Y - 50 }, // 1: 高单株仙人掌
  { width: 40, height: 38, y: GROUND_Y - 38 }, // 2: 双株仙人掌
  { width: 54, height: 42, y: GROUND_Y - 42 }, // 3: 三株仙人掌
  { width: 38, height: 24, y: GROUND_Y - 14 - 24 }, // 4: 低空翼龙
  { width: 38, height: 24, y: GROUND_Y - 30 - 24 }, // 5: 中空翼龙
  { width: 38, height: 24, y: GROUND_Y - 52 - 24 }, // 6: 高空翼龙
];

// 规则常量原样导出，供 generate_golden.mjs 写进跨端对照记录，服务端测试逐项比对。
export const RULES = {
  ticksPerSecond: TICKS_PER_SECOND,
  maxTicks: MAX_TICKS,
  scale: SCALE,
  screenWidth: SCREEN_WIDTH,
  screenHeight: SCREEN_HEIGHT,
  groundY: GROUND_Y,
  dinoX: DINO_X,
  dinoWidth: DINO_WIDTH,
  dinoHeight: DINO_HEIGHT,
  dinoDuckWidth: DINO_DUCK_WIDTH,
  dinoDuckHeight: DINO_DUCK_HEIGHT,
  gravity: GRAVITY,
  fastFallGravity: FAST_FALL_GRAVITY,
  jumpVelocity: JUMP_VELOCITY,
  maxFallSpeed: MAX_FALL_SPEED,
  baseSpeed: BASE_SPEED,
  maxSpeed: MAX_SPEED,
  speedStepTicks: SPEED_STEP_TICKS,
  scoreDistanceDiv: SCORE_DISTANCE_DIV,
  firstObstacleX: FIRST_OBSTACLE_X,
  birdsUnlockTicks: BIRDS_UNLOCK_TICKS,
  actionWindowTicks: ACTION_WINDOW_TICKS,
  humanPressLimit: HUMAN_PRESS_LIMIT,
};

// mulberry32：Math.imul 与 >>> 让每一步都是 32 位整数运算，与服务端的 uint32 实现逐位一致。
function createRandom(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

export class DinoGame {
  constructor(seed) {
    this.random = createRandom(seed);
    this.obstacles = [];
    this.y = (GROUND_Y - DINO_HEIGHT) * SCALE;
    this.vy = 0;
    this.onGround = true;
    this.ducking = false;
    this.speed = BASE_SPEED;
    this.distance = 0;
    this.score = 0;
    this.ticks = 0;
    this.jumps = 0;
    this.over = false;
    this.addObstacle(FIRST_OBSTACLE_X * SCALE);
  }

  get started() {
    return this.ticks > 0;
  }

  addObstacle(x) {
    let kind;
    if (this.ticks < BIRDS_UNLOCK_TICKS) {
      kind = this.random() % 4;
    } else if (this.random() % 10 < 7) {
      kind = this.random() % 4;
    } else {
      kind = 4 + (this.random() % 3);
    }
    const spec = OBSTACLE_SPECS[kind];
    this.obstacles.push({
      kind,
      x,
      y: spec.y * SCALE,
      width: spec.width * SCALE,
      height: spec.height * SCALE,
    });
  }

  nextGapPixels() {
    const minGap = 210 + Math.trunc((this.speed - BASE_SPEED) / 4);
    return minGap + (this.random() % 151);
  }

  tick(mask) {
    const jump = (mask & INPUT_JUMP) !== 0;
    const duck = (mask & INPUT_DUCK) !== 0;
    if (this.over || (this.ticks === 0 && !jump)) return;

    this.ticks++;
    this.speed = Math.min(
      BASE_SPEED + Math.trunc(this.ticks / SPEED_STEP_TICKS),
      MAX_SPEED,
    );

    if (this.onGround) {
      if (duck) {
        this.ducking = true;
        this.y = (GROUND_Y - DINO_DUCK_HEIGHT) * SCALE;
        this.vy = 0;
      } else if (jump) {
        this.ducking = false;
        this.onGround = false;
        this.y = (GROUND_Y - DINO_HEIGHT) * SCALE;
        this.vy = JUMP_VELOCITY;
        this.jumps++;
      } else {
        this.ducking = false;
        this.y = (GROUND_Y - DINO_HEIGHT) * SCALE;
        this.vy = 0;
      }
    }

    if (!this.onGround) {
      const grav = duck ? FAST_FALL_GRAVITY : GRAVITY;
      this.vy = Math.min(this.vy + grav, MAX_FALL_SPEED);
      this.y += this.vy;
      const standY = (GROUND_Y - DINO_HEIGHT) * SCALE;
      if (this.y >= standY) {
        this.onGround = true;
        this.vy = 0;
        if (duck) {
          this.ducking = true;
          this.y = (GROUND_Y - DINO_DUCK_HEIGHT) * SCALE;
        } else {
          this.ducking = false;
          this.y = standY;
        }
      }
    }

    this.distance += this.speed;
    this.score = Math.trunc(this.distance / SCORE_DISTANCE_DIV);

    for (const obs of this.obstacles) {
      obs.x -= this.speed;
    }
    while (
      this.obstacles.length > 0 &&
      this.obstacles[0].x + this.obstacles[0].width < 0
    ) {
      this.obstacles.shift();
    }
    const last = this.obstacles[this.obstacles.length - 1];
    if (last.x < SCREEN_WIDTH * SCALE) {
      const gap = this.nextGapPixels();
      this.addObstacle(last.x + last.width + gap * SCALE);
    }

    const dinoW = (this.ducking ? DINO_DUCK_WIDTH : DINO_WIDTH) * SCALE;
    const dinoH = (this.ducking ? DINO_DUCK_HEIGHT : DINO_HEIGHT) * SCALE;
    const dinoLeft = DINO_X * SCALE;
    const dinoRight = dinoLeft + dinoW;
    const dinoTop = this.y;
    const dinoBottom = this.y + dinoH;

    for (const obs of this.obstacles) {
      if (
        dinoLeft < obs.x + obs.width &&
        dinoRight > obs.x &&
        dinoTop < obs.y + obs.height &&
        dinoBottom > obs.y
      ) {
        this.over = true;
        return;
      }
    }
  }
}

// 记录格式与服务端 dino.DecodeEvents 对应：扁平数组 [delta0, mask0, delta1, mask1, ...]。
// 只在输入掩码变化时记录一条；第 0 帧调用 tick 之前必须记录一次带 INPUT_JUMP 的事件。
export class InputRecorder {
  constructor() {
    this.events = [];
    this.lastTick = 0;
    this.lastMask = INPUT_NONE;
    this.hasFirst = false;
  }

  record(tick, mask) {
    if (this.hasFirst && mask === this.lastMask) return;
    this.events.push(tick - this.lastTick, mask);
    this.lastTick = tick;
    this.lastMask = mask;
    this.hasFirst = true;
  }
}
