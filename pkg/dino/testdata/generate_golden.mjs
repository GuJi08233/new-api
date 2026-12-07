// 用浏览器端的恐龙快跑引擎生成跨端对照记录，供 pkg/dino 的测试确认服务端重放结果与之逐位一致。
// 改动任一端的规则后，在仓库根目录执行(Node 18 以上 / Bun)：
//
//   node pkg/dino/testdata/generate_golden.mjs > pkg/dino/testdata/golden.json
//
import {
  DINO_X,
  DinoGame,
  INPUT_DUCK,
  INPUT_JUMP,
  INPUT_NONE,
  InputRecorder,
  RULES,
  SCALE,
} from '../../../web/classic/src/pages/Games/dino/engine.js';

function nextObstacle(game) {
  return game.obstacles.find((obs) => obs.x + obs.width > DINO_X * SCALE);
}

// 人类节奏机器人：遇到仙人掌或低空翼龙起跳，遇到中空翼龙下蹲，高空翼龙直跑；达到目标分后停手撞上。
function humanBot(stopScore) {
  return (game) => {
    if (!game.started) return INPUT_JUMP;
    if (game.score >= stopScore) return INPUT_NONE;
    const obs = nextObstacle(game);
    if (!obs) return INPUT_NONE;
    const dist = obs.x - DINO_X * SCALE;
    // 中空翼龙(kind === 5)：下蹲躲过
    if (obs.kind === 5) {
      if (dist < 140 * SCALE && dist > -obs.width) return INPUT_DUCK;
      return INPUT_NONE;
    }
    // 高空翼龙(kind === 6)：直跑即可
    if (obs.kind === 6) {
      return INPUT_NONE;
    }
    // 仙人掌(0..3)与低空翼龙(4)：按当前速度提前起跳
    const triggerDist = Math.trunc((game.speed * 16) / 100) * SCALE + 24 * SCALE;
    if (game.onGround && dist > 0 && dist < triggerDist) {
      return INPUT_JUMP;
    }
    // 刚越过障碍物时快速下落准备下一个
    if (!game.onGround && obs.x + obs.width < DINO_X * SCALE + 10 * SCALE) {
      return INPUT_DUCK;
    }
    return INPUT_NONE;
  };
}

// 混乱机器人：起跳后不躲避，直接撞上第一株仙人掌。
function crashBot() {
  return (game) => (!game.started ? INPUT_JUMP : INPUT_NONE);
}

// 脚本机器人：在 1 秒内疯狂切换跳跃/下蹲键(超过人类极限 12 次/秒)，供服务端风控测试对照。
function scriptBot() {
  return (game) => {
    if (!game.started) return INPUT_JUMP;
    // 每 2 帧切一次下蹲，1 秒内产生 15 次按下事件，同时躲过第一株仙人掌。
    const obs = nextObstacle(game);
    if (obs && obs.x - DINO_X * SCALE < 110 * SCALE && game.onGround) {
      return INPUT_JUMP;
    }
    return game.ticks % 4 < 2 ? INPUT_DUCK : INPUT_NONE;
  };
}

function play(name, seed, bot, maxTicks) {
  const game = new DinoGame(seed);
  const recorder = new InputRecorder();
  while (!game.over && game.ticks < maxTicks) {
    const mask = bot(game);
    recorder.record(game.ticks, mask);
    game.tick(mask);
  }
  return {
    name,
    seed,
    ticks: game.ticks,
    events: recorder.events,
    score: game.score,
    distance: game.distance,
    speed: game.speed,
    jumps: game.jumps,
    over: game.over,
    y: game.y,
    vy: game.vy,
    onGround: game.onGround,
    ducking: game.ducking,
    obstacles: game.obstacles,
  };
}

const games = [
  play('human-run', 421987654, humanBot(350), RULES.maxTicks),
  play('early-crash', 135792468, crashBot(), RULES.maxTicks),
  play('script', 987654321, scriptBot(), 240),
];

process.stdout.write(`${JSON.stringify({ rules: RULES, games })}\n`);
