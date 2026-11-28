// Pardon Run — Tom's Great Thanksgiving Escape.
// A side-scrolling farmyard runner: Tom the turkey sprints from the farmhouse
// toward the woods, 600 metres away, while Farmer Bram chases him with a
// carving knife. Jump hay bales, fences and the backyard oven; slide under
// flying carving knives; grab corn and golden feathers. Every hit lets the
// farmer close in — three hits (or a caught gap) and Tom is Thanksgiving
// dinner. Reach the woods and Tom is pardoned.
//
// Controls: Space / Up / W / click = jump (press again mid-air for a small
// double jump), Down / S = slide under knives, P = pause, M = mute,
// Enter = start / restart. ?seed=N fixes the farm; ?shot=start|play|chase|end
// stages that scene for a screenshot and sets window.__shotReady.
import { createRandom, pick, range } from './random.js';
import { createAudio } from './audio.js';

export const STEP = 1 / 60;
export const VIEW_W = 960;
export const VIEW_H = 540;
export const GROUND_Y = 452;
export const GOAL_M = 600;
export const LIVES = 3;
export const BEST_KEY = 'pardon-run.best';
export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const GRAVITY = 1900;
const JUMP_V = -780;
const DOUBLE_V = -640;
const TURKEY_X = 170;

const PALETTE = {
  skyTop: '#f7b733', skyMid: '#fc8a4a', skyLow: '#e85d3d',
  hillFar: '#b06a2e', hillNear: '#7d4a1e', ground: '#8a5a2b', groundTop: '#a9713a',
  grass: '#c98f2e', leaf: ['#d2691e', '#e8a33c', '#c0392b', '#f2c94c'],
  turkey: '#8a5230', turkeyDark: '#6b3d22', tail: ['#a0522d', '#d2691e', '#e8a33c', '#c0392b', '#8e44ad'],
  beak: '#f39c12', wattle: '#e5534b', farmerHat: '#e8c547', farmerShirt: '#4a7c59',
  oven: '#b03a2e', ovenDark: '#7b241c', flame: '#ff9f1c', knife: '#dfe6ee', corn: '#f2c94c',
  panel: 'rgba(43,22,8,0.82)', text: '#fff3d6', muted: '#f0c98a', danger: '#ff5a3c',
};

function mulberry(seed) { return createRandom(seed); }

// ---------- world ----------
export function createWorld(rng) {
  const state = freshState();
  let spawnT = 0.9;
  let pickupT = 1.6;
  let leafT = 0;

  function freshState() {
    return {
      time: 0, distance: 0, score: 0, lives: LIVES, gap: 150, speed: 250,
      turkey: { y: GROUND_Y, vy: 0, onGround: true, jumps: 0, slideT: 0, runPhase: 0 },
      obstacles: [], pickups: [], leaves: [], dust: [], smoke: [],
      invulnT: 0, shakeT: 0, flashT: 0, over: false, won: false, overReason: '',
      hits: 0, cornGot: 0, feathersGot: 0,
    };
  }

  function reset() {
    Object.assign(state, freshState());
    spawnT = 0.9; pickupT = 1.6; leafT = 0;
  }

  function speedNow() {
    return Math.min(480, 250 + state.distance * 0.32);
  }

  function spawnObstacle() {
    const kind = pick(rng, ['hay', 'hay', 'fence', 'oven', 'knife', 'knife']);
    const base = { kind, x: VIEW_W + 60, passed: false, hit: false };
    if (kind === 'hay') Object.assign(base, { w: 58, h: 52, y: GROUND_Y - 52 });
    if (kind === 'fence') Object.assign(base, { w: 44, h: 64, y: GROUND_Y - 64 });
    if (kind === 'oven') Object.assign(base, { w: 88, h: 82, y: GROUND_Y - 82 });
    if (kind === 'knife') Object.assign(base, { w: 78, h: 24, y: GROUND_Y - 108, bob: rng() * 6 });
    state.obstacles.push(base);
  }

  function spawnPickup() {
    const kind = rng() < 0.16 ? 'feather' : 'corn';
    const high = rng() < 0.45;
    state.pickups.push({
      kind, x: VIEW_W + 40,
      y: kind === 'feather' ? GROUND_Y - 168 : (high ? GROUND_Y - 150 : GROUND_Y - 42),
      got: false, bob: rng() * 6,
    });
  }

  function turkeyBox() {
    const t = state.turkey;
    const sliding = t.slideT > 0;
    const h = sliding ? 34 : 58;
    return { x: TURKEY_X - 26, y: t.y - h, w: 62, h };
  }

  function jump() {
    const t = state.turkey;
    if (t.onGround) { t.vy = JUMP_V; t.onGround = false; t.jumps = 1; t.slideT = 0; return true; }
    if (t.jumps < 2) { t.vy = DOUBLE_V; t.jumps = 2; return true; }
    return false;
  }

  function slide() {
    const t = state.turkey;
    if (t.onGround) t.slideT = 0.55;
  }

  // One fixed step. `act` is 'jump' | 'slide' | 'none'. Returns 'hit' | 'over' | ''.
  function step(dt, act, attract) {
    if (state.over) return 'over';
    state.time += dt;
    const t = state.turkey;
    if (act === 'jump') jump();
    if (act === 'slide') slide();
    if (t.slideT > 0) t.slideT -= dt;
    if (state.invulnT > 0) state.invulnT -= dt;
    if (state.shakeT > 0) state.shakeT -= dt;
    if (state.flashT > 0) state.flashT -= dt;

    const speed = speedNow();
    state.speed = speed;
    if (!attract) {
      state.distance += (speed * dt) / 50;
      state.score += speed * dt * 0.02;
    }
    t.runPhase += dt * (t.onGround ? speed / 28 : 4);

    // Vertical physics.
    if (!t.onGround) {
      t.vy += GRAVITY * dt;
      t.y += t.vy * dt;
      if (t.y >= GROUND_Y) { t.y = GROUND_Y; t.vy = 0; t.onGround = true; t.jumps = 0; }
    }

    // Spawning.
    spawnT -= dt;
    if (spawnT <= 0) {
      if (!attract) spawnObstacle();
      spawnT = range(rng, 1.15, 1.75) * (300 / speed);
    }
    pickupT -= dt;
    if (pickupT <= 0) {
      if (!attract) spawnPickup();
      pickupT = range(rng, 1.1, 2.2);
    }
    leafT -= dt;
    if (leafT <= 0) {
      state.leaves.push({ x: range(rng, 0, VIEW_W), y: -12, vy: range(rng, 24, 60), sway: range(rng, 0, 6.28), c: pick(rng, PALETTE.leaf) });
      if (state.leaves.length > 26) state.leaves.shift();
      leafT = 0.22;
    }
    for (const leaf of state.leaves) { leaf.y += leaf.vy * dt; leaf.x += Math.sin(state.time * 2 + leaf.sway) * 22 * dt; }
    state.leaves = state.leaves.filter((l) => l.y < VIEW_H + 14);

    // Dust puffs while running on the ground.
    if (t.onGround && !attract && rng() < 0.25) {
      state.dust.push({ x: TURKEY_X - 28, y: GROUND_Y - 2, r: range(rng, 3, 7), life: 0.5 });
    }
    for (const d of state.dust) { d.x -= speed * 0.6 * dt; d.life -= dt; d.r += 6 * dt; }
    state.dust = state.dust.filter((d) => d.life > 0);

    // Move obstacles and pickups left.
    const box = turkeyBox();
    let result = '';
    for (const o of state.obstacles) {
      o.x -= speed * dt;
      if (o.kind === 'knife') o.y = GROUND_Y - 108 + Math.sin(state.time * 5 + o.bob) * 7;
      if (!o.passed && o.x + o.w < TURKEY_X - 26) {
        o.passed = true;
        if (!attract) { state.score += 5; state.gap = Math.min(170, state.gap + 2); }
      }
      if (!o.hit && state.invulnT <= 0 && !attract &&
        o.x < box.x + box.w - 8 && o.x + o.w > box.x + 8 &&
        o.y < box.y + box.h - 6 && o.y + o.h > box.y + 6) {
        o.hit = true;
        result = 'hit';
        state.lives -= 1; state.hits += 1;
        state.gap = Math.max(0, state.gap - 30);
        state.invulnT = 1.4; state.shakeT = 0.35; state.flashT = 0.25;
        state.score = Math.max(0, state.score - 20);
      }
    }
    state.obstacles = state.obstacles.filter((o) => o.x > -140);
    for (const p of state.pickups) {
      p.x -= speed * dt;
      if (!p.got && !attract &&
        p.x > box.x - 14 && p.x < box.x + box.w + 14 &&
        p.y > box.y - 14 && p.y < box.y + box.h + 14) {
        p.got = true;
        if (p.kind === 'corn') { state.score += 15; state.cornGot += 1; state.gap = Math.min(170, state.gap + 5); result = result || 'coin'; }
        else { state.score += 50; state.feathersGot += 1; if (state.lives < LIVES) state.lives += 1; result = result || 'feather'; }
      }
    }
    state.pickups = state.pickups.filter((p) => p.x > -40 && !p.got);

    // The farmer closes in slowly when Tom dawdles; clean running buys room.
    if (!attract && state.time > 0) {
      state.gap = Math.max(0, state.gap - dt * 0.3);
    }

    if (!attract && (state.lives <= 0 || state.gap <= 0)) {
      state.over = true; state.won = false;
      state.overReason = state.lives <= 0 ? 'caught' : 'caught';
      return 'over';
    }
    if (!attract && state.distance >= GOAL_M) {
      state.over = true; state.won = true; state.overReason = 'escaped';
      return 'over';
    }
    return result;
  }

  return { state, reset, step, jump, slide, turkeyBox, speedNow };
}

// ---------- drawing ----------
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawTurkey(ctx, x, y, scale, phase, sliding, blink) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (blink) ctx.globalAlpha = 0.35;
  const legSwing = Math.sin(phase) * 7;
  // Tail fan.
  for (let i = 0; i < 5; i += 1) {
    const a = (-62 + i * 31) * Math.PI / 180;
    ctx.save();
    ctx.translate(-26, -30);
    ctx.rotate(a);
    ctx.fillStyle = PALETTE.tail[i];
    ctx.beginPath(); ctx.ellipse(0, -26, 9, 26, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,243,214,0.85)';
    ctx.beginPath(); ctx.arc(0, -44, 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // Legs.
  ctx.strokeStyle = '#f39c12'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-8, -12); ctx.lineTo(-8 + legSwing, 0); ctx.moveTo(8, -12); ctx.lineTo(8 - legSwing, 0); ctx.stroke();
  // Body.
  ctx.fillStyle = PALETTE.turkey;
  ctx.beginPath(); ctx.ellipse(0, -30, 30, 24, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PALETTE.turkeyDark;
  ctx.beginPath(); ctx.ellipse(-4, -22, 18, 12, 0, 0, Math.PI * 2); ctx.fill();
  // Wing.
  ctx.fillStyle = '#a9713a';
  ctx.beginPath(); ctx.ellipse(-6, -30, 16, 11, -0.5, 0, Math.PI * 2); ctx.fill();
  if (sliding) {
    // Low, stretched pose: head forward, body flat.
    ctx.fillStyle = PALETTE.turkey;
    ctx.beginPath(); ctx.ellipse(14, -38, 20, 12, -0.2, 0, Math.PI * 2); ctx.fill();
  }
  // Head, beak, wattle, eye.
  ctx.fillStyle = '#c9d2e3';
  ctx.beginPath(); ctx.arc(24, -56, 13, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PALETTE.beak;
  ctx.beginPath(); ctx.moveTo(34, -58); ctx.lineTo(48, -53); ctx.lineTo(34, -50); ctx.closePath(); ctx.fill();
  ctx.fillStyle = PALETTE.wattle;
  ctx.beginPath(); ctx.ellipse(30, -44, 4, 8, 0.3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1a1a1a';
  ctx.beginPath(); ctx.arc(28, -60, 2.6, 0, Math.PI * 2); ctx.fill();
  // Snood + crest.
  ctx.strokeStyle = PALETTE.wattle; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(24, -66); ctx.lineTo(24, -72); ctx.stroke();
  ctx.restore();
}

function drawFarmer(ctx, x, y, phase, gap) {
  ctx.save();
  ctx.translate(x, y);
  const swing = Math.sin(phase) * 8;
  // Legs in overalls.
  ctx.strokeStyle = '#2e5a88'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-6, -26); ctx.lineTo(-6 + swing, 0); ctx.moveTo(6, -26); ctx.lineTo(6 - swing, 0); ctx.stroke();
  // Body + shirt.
  ctx.fillStyle = PALETTE.farmerShirt;
  roundRect(ctx, -16, -58, 32, 34, 8); ctx.fill();
  ctx.fillStyle = '#2e5a88';
  ctx.fillRect(-14, -44, 28, 20);
  // Arms: one pumping, one waving a carving knife.
  ctx.strokeStyle = PALETTE.farmerShirt; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(12, -50); ctx.lineTo(26, -38 + swing * 0.5); ctx.stroke();
  ctx.save();
  ctx.translate(28, -40 + swing * 0.5); ctx.rotate(-0.7 + Math.sin(phase * 0.5) * 0.15);
  ctx.fillStyle = PALETTE.knife;
  ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(34, -2); ctx.lineTo(34, 3); ctx.lineTo(0, 4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7a4a26'; ctx.fillRect(-10, -5, 11, 10);
  ctx.restore();
  // Head + straw hat + moustache.
  ctx.fillStyle = '#f0c98a';
  ctx.beginPath(); ctx.arc(0, -68, 13, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PALETTE.farmerHat;
  ctx.beginPath(); ctx.ellipse(0, -76, 24, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(0, -78, 11, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#5a3a1a';
  ctx.fillRect(-8, -64, 16, 4);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(5, -70, 2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawBackground(ctx, state, t) {
  const d = state.distance;
  const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
  sky.addColorStop(0, PALETTE.skyTop); sky.addColorStop(0.55, PALETTE.skyMid); sky.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  // Sun + clouds.
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(790, 82, 38, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,243,214,0.85)';
  for (const [cx, cy, s] of [[180, 90, 1], [430, 60, 0.7], [640, 130, 0.85]]) {
    const ox = ((cx - d * 6) % (VIEW_W + 240) + VIEW_W + 240) % (VIEW_W + 240) - 120;
    ctx.beginPath(); ctx.ellipse(ox, cy, 52 * s, 16 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(ox + 30 * s, cy + 4, 36 * s, 13 * s, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Distant hills.
  ctx.fillStyle = PALETTE.hillFar;
  ctx.beginPath(); ctx.moveTo(0, 400);
  for (let x = 0; x <= VIEW_W; x += 40) ctx.lineTo(x, 392 + Math.sin((x + d * 14) * 0.008) * 16);
  ctx.lineTo(VIEW_W, VIEW_H); ctx.lineTo(0, VIEW_H); ctx.closePath(); ctx.fill();
  // Farmhouse + barn + silo (early run) fading into woods (late run).
  const farmFade = Math.max(0, Math.min(1, 1 - d / 260));
  const woodsFade = Math.max(0, Math.min(1, (d - 380) / 220));
  if (farmFade > 0.01) {
    ctx.save(); ctx.globalAlpha = farmFade;
    const hx = 700 - (d * 18 % 1400);
    ctx.fillStyle = '#8e3b2f'; ctx.fillRect(hx, 300, 150, 100);
    ctx.fillStyle = '#5a241c';
    ctx.beginPath(); ctx.moveTo(hx - 12, 300); ctx.lineTo(hx + 75, 252); ctx.lineTo(hx + 162, 300); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffe9a8'; ctx.fillRect(hx + 24, 326, 26, 26); ctx.fillRect(hx + 100, 326, 26, 26);
    ctx.fillStyle = '#5a241c'; ctx.fillRect(hx + 62, 352, 26, 48);
    // Chimney smoke.
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i < 4; i += 1) {
      const sy = 250 - ((t * 22 + i * 26) % 110);
      ctx.beginPath(); ctx.arc(hx + 128 + Math.sin(t + i) * 6, sy, 7 + i * 2, 0, Math.PI * 2); ctx.fill();
    }
    // Barn.
    ctx.fillStyle = '#a03024'; ctx.fillRect(hx + 190, 330, 110, 70);
    ctx.fillStyle = '#7b241c';
    ctx.beginPath(); ctx.moveTo(hx + 182, 330); ctx.lineTo(hx + 245, 292); ctx.lineTo(hx + 308, 330); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  if (woodsFade > 0.01) {
    ctx.save(); ctx.globalAlpha = woodsFade;
    for (let i = 0; i < 7; i += 1) {
      const tx = ((i * 173 - d * 30) % (VIEW_W + 200) + VIEW_W + 200) % (VIEW_W + 200) - 100;
      ctx.fillStyle = i % 2 ? '#3d6b2f' : '#2f5a26';
      ctx.beginPath(); ctx.moveTo(tx, 240 + (i % 3) * 22); ctx.lineTo(tx + 42, 330); ctx.lineTo(tx - 42, 330); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5a3a1a'; ctx.fillRect(tx - 7, 330, 14, 46);
    }
    ctx.restore();
  }
  // Fence posts scrolling by.
  ctx.fillStyle = '#6b4423';
  const spacing = 86;
  const off = (d * 50) % spacing;
  for (let x = -off; x < VIEW_W; x += spacing) {
    ctx.fillRect(x, GROUND_Y - 34, 7, 34);
  }
  ctx.fillRect(0, GROUND_Y - 30, VIEW_W, 5);
  // Ground.
  ctx.fillStyle = PALETTE.ground; ctx.fillRect(0, GROUND_Y, VIEW_W, VIEW_H - GROUND_Y);
  ctx.fillStyle = PALETTE.groundTop; ctx.fillRect(0, GROUND_Y, VIEW_W, 8);
  ctx.fillStyle = PALETTE.grass;
  for (let x = 0; x < VIEW_W; x += 46) {
    const gx = x - ((d * 50) % 46);
    ctx.beginPath(); ctx.moveTo(gx, GROUND_Y + 2); ctx.lineTo(gx + 5, GROUND_Y - 7); ctx.lineTo(gx + 10, GROUND_Y + 2); ctx.fill();
  }
}

function drawObstacle(ctx, o, time) {
  if (o.kind === 'hay') {
    ctx.fillStyle = '#d9a441';
    ctx.beginPath(); ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#a9713a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2 - 8, o.h / 2 - 8, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#f2c94c'; ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath(); ctx.moveTo(o.x + o.w / 2 + i * 14, o.y + 4); ctx.lineTo(o.x + o.w / 2 + i * 14, o.y + o.h - 4); ctx.stroke();
    }
  } else if (o.kind === 'fence') {
    ctx.fillStyle = '#7a4a26';
    ctx.fillRect(o.x, o.y, 8, o.h); ctx.fillRect(o.x + o.w - 8, o.y, 8, o.h);
    ctx.fillRect(o.x, o.y + 8, o.w, 9); ctx.fillRect(o.x, o.y + o.h / 2, o.w, 9);
    ctx.fillStyle = '#e85d3d'; ctx.beginPath(); ctx.arc(o.x + o.w / 2, o.y - 4, 5, 0, Math.PI * 2); ctx.fill();
  } else if (o.kind === 'oven') {
    ctx.fillStyle = PALETTE.oven;
    roundRect(ctx, o.x, o.y, o.w, o.h, 10); ctx.fill();
    ctx.fillStyle = PALETTE.ovenDark;
    roundRect(ctx, o.x + 12, o.y + 16, o.w - 24, 34, 6); ctx.fill();
    // Flames licking out of the oven door.
    const fl = 12 + Math.sin(time * 12 + o.x) * 5;
    ctx.fillStyle = PALETTE.flame;
    ctx.beginPath(); ctx.moveTo(o.x + 20, o.y + 48); ctx.quadraticCurveTo(o.x + 30, o.y + 48 - fl, o.x + 40, o.y + 48);
    ctx.quadraticCurveTo(o.x + 50, o.y + 48 - fl * 1.4, o.x + 60, o.y + 48);
    ctx.quadraticCurveTo(o.x + 68, o.y + 48 - fl, o.x + 76, o.y + 48); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff3d6'; ctx.font = 'bold 13px ' + FONT; ctx.textAlign = 'center';
    ctx.fillText('OVEN', o.x + o.w / 2, o.y + o.h - 8);
    ctx.fillStyle = '#2b1608';
    ctx.beginPath(); ctx.arc(o.x + 14, o.y + 8, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(o.x + o.w - 14, o.y + 8, 4, 0, Math.PI * 2); ctx.fill();
  } else if (o.kind === 'knife') {
    ctx.save();
    ctx.translate(o.x + o.w / 2, o.y + o.h / 2);
    ctx.fillStyle = PALETTE.knife;
    ctx.beginPath(); ctx.moveTo(-38, -6); ctx.lineTo(22, -9); ctx.lineTo(38, 0); ctx.lineTo(22, 9); ctx.lineTo(-38, 6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7a4a26'; ctx.fillRect(-46, -7, 12, 14);
    ctx.fillStyle = '#ff5a3c'; ctx.font = 'bold 11px ' + FONT; ctx.textAlign = 'center';
    ctx.fillText('DUCK!', 0, -16);
    ctx.restore();
  }
}

function drawPickup(ctx, p, time) {
  const bob = Math.sin(time * 4 + p.bob) * 4;
  if (p.kind === 'corn') {
    ctx.save(); ctx.translate(p.x, p.y + bob);
    ctx.fillStyle = PALETTE.corn;
    ctx.beginPath(); ctx.ellipse(0, 0, 11, 17, 0.35, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c98f2e'; ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i += 1) { ctx.beginPath(); ctx.moveTo(i * 6, -12); ctx.lineTo(i * 6, 12); ctx.stroke(); }
    ctx.fillStyle = '#4a7c59';
    ctx.beginPath(); ctx.ellipse(0, -18, 12, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  } else {
    ctx.save(); ctx.translate(p.x, p.y + bob); ctx.rotate(Math.sin(time * 3 + p.bob) * 0.3);
    ctx.fillStyle = '#f2c94c';
    ctx.beginPath(); ctx.ellipse(0, 0, 8, 18, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d2691e'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(0, 14); ctx.stroke();
    ctx.restore();
  }
}

// ---------- HUD + screens ----------
function drawHud(ctx, state, best) {
  ctx.save();
  ctx.fillStyle = PALETTE.panel;
  roundRect(ctx, 12, 10, 936, 64, 12); ctx.fill();
  ctx.fillStyle = PALETTE.text; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 24px ' + FONT;
  ctx.fillText('SCORE ' + Math.floor(state.score), 26, 40);
  ctx.font = '16px ' + FONT; ctx.fillStyle = PALETTE.muted;
  ctx.fillText('BEST ' + Math.max(best, Math.floor(state.score)), 26, 62);
  ctx.fillStyle = PALETTE.text; ctx.font = 'bold 22px ' + FONT; ctx.textAlign = 'center';
  ctx.fillText(Math.floor(state.distance) + ' m / ' + GOAL_M + ' m', 480, 38);
  // Progress to the woods.
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  roundRect(ctx, 360, 48, 240, 10, 5); ctx.fill();
  ctx.fillStyle = '#7bc96f';
  roundRect(ctx, 360, 48, 240 * Math.min(1, state.distance / GOAL_M), 10, 5); ctx.fill();
  ctx.fillStyle = '#fff3d6'; ctx.font = '13px ' + FONT;
  ctx.fillText('🌲 WOODS', 610, 58);
  // Lives as hearts.
  ctx.textAlign = 'right'; ctx.font = '22px ' + FONT;
  let hearts = '';
  for (let i = 0; i < LIVES; i += 1) hearts += i < state.lives ? '❤' : '♡';
  ctx.fillStyle = state.lives === 1 ? PALETTE.danger : PALETTE.text;
  ctx.fillText(hearts, 934, 40);
  ctx.font = '13px ' + FONT; ctx.fillStyle = PALETTE.muted;
  ctx.fillText('SPEED ' + Math.round(state.speed / 10) + '  •  CORN ' + state.cornGot, 934, 62);
  // Farmer proximity bar.
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  roundRect(ctx, 12, 82, 220, 12, 6); ctx.fill();
  const danger = 1 - state.gap / 170;
  ctx.fillStyle = danger > 0.75 ? PALETTE.danger : danger > 0.45 ? '#ff9f1c' : '#7bc96f';
  roundRect(ctx, 12, 82, 220 * danger, 12, 6); ctx.fill();
  ctx.fillStyle = PALETTE.text; ctx.font = 'bold 12px ' + FONT; ctx.textAlign = 'left';
  ctx.fillText('FARMER ' + (danger > 0.75 ? 'RIGHT BEHIND YOU!' : danger > 0.45 ? 'CLOSING IN…' : 'FAR BEHIND'), 238, 93);
  ctx.restore();
}

function panel(ctx, title, lines, accent) {
  ctx.save();
  ctx.fillStyle = 'rgba(20,10,4,0.55)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = PALETTE.panel;
  roundRect(ctx, 180, 96, 600, 330, 18); ctx.fill();
  ctx.strokeStyle = accent; ctx.lineWidth = 3;
  roundRect(ctx, 180, 96, 600, 330, 18); ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillStyle = accent;
  ctx.font = 'bold 44px ' + FONT;
  ctx.fillText(title, 480, 158);
  ctx.fillStyle = PALETTE.text; ctx.font = '19px ' + FONT;
  lines.forEach((line, i) => ctx.fillText(line, 480, 208 + i * 32));
  ctx.restore();
}

function drawScreen(ctx, state, screen, best) {
  const t = state.turkey;
  const blink = state.invulnT > 0 && Math.floor(state.time * 12) % 2 === 0;
  drawBackground(ctx, state, state.time);
  // Dust.
  ctx.fillStyle = 'rgba(210,170,110,0.5)';
  for (const d of state.dust) { ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill(); }
  for (const p of state.pickups) drawPickup(ctx, p, state.time);
  for (const o of state.obstacles) drawObstacle(ctx, o, state.time);
  // Farmer chases from the left; his x follows the gap.
  const farmerX = TURKEY_X - 62 - state.gap;
  if (screen !== 'title') drawFarmer(ctx, farmerX, GROUND_Y, state.time * 10, state.gap);
  drawTurkey(ctx, TURKEY_X, t.y, 1, t.runPhase, t.slideT > 0, blink && screen === 'play');
  // Falling leaves.
  for (const leaf of state.leaves) {
    ctx.fillStyle = leaf.c;
    ctx.beginPath(); ctx.ellipse(leaf.x, leaf.y, 6, 3, leaf.sway, 0, Math.PI * 2); ctx.fill();
  }
  if (state.flashT > 0) { ctx.fillStyle = 'rgba(255,60,40,0.25)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H); }

  if (screen === 'play' || screen === 'paused') {
    drawHud(ctx, state, best);
    if (screen === 'paused') {
      panel(ctx, 'PAUSED', ['Take a breath, Tom.', 'P — resume    •    R — restart', 'M — sound on / off'], '#f2c94c');
    }
    return;
  }
  if (screen === 'title') {
    ctx.fillStyle = 'rgba(20,10,4,0.35)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff9f1c'; ctx.font = 'bold 26px ' + FONT;
    ctx.fillText('THANKSGIVING IS COMING…', 480, 96);
    ctx.fillStyle = PALETTE.text; ctx.font = 'bold 64px ' + FONT;
    ctx.fillText('PARDON RUN', 480, 160);
    ctx.fillStyle = '#ffe9a8'; ctx.font = 'bold 24px ' + FONT;
    ctx.fillText("Tom's Great Thanksgiving Escape", 480, 196);
    ctx.fillStyle = PALETTE.text; ctx.font = '18px ' + FONT;
    ctx.fillText('Farmer Bram is sharpening the carving knife. Run 600 m to the woods!', 480, 236);
    ctx.fillText('SPACE / ↑ / CLICK — jump (twice for a double jump)    ↓ — slide under knives', 480, 268);
    ctx.fillText('🌽 corn +15   •   golden feather +50 (and a life back)   •   3 hits and you are dinner', 480, 296);
    ctx.fillStyle = '#7bc96f'; ctx.font = 'bold 24px ' + FONT;
    ctx.fillText('PRESS ENTER OR CLICK TO RUN', 480, 352);
    if (best > 0) { ctx.fillStyle = PALETTE.muted; ctx.font = '16px ' + FONT; ctx.fillText('Best score: ' + best, 480, 386); }
    ctx.fillStyle = PALETTE.muted; ctx.font = '14px ' + FONT;
    ctx.fillText('An original game — no network, no files, just Tom, Bram and one very sharp knife.', 480, 470);
    return;
  }
  // End screens.
  drawHud(ctx, state, best);
  if (state.won) {
    panel(ctx, 'PARDONED!', [
      'Tom made it to the woods — ' + Math.floor(state.score) + ' points!',
      'Farmer Bram is still running. The oven stays cold tonight.',
      'Corn: ' + state.cornGot + '   •   Feathers: ' + state.feathersGot + '   •   Hits taken: ' + state.hits,
      'ENTER or CLICK — run again',
    ], '#7bc96f');
  } else {
    panel(ctx, 'CAUGHT!', [
      'Farmer Bram got Tom at ' + Math.floor(state.distance) + ' m — score ' + Math.floor(state.score) + '.',
      'The oven was already warm. The knife was already sharp.',
      'Corn: ' + state.cornGot + '   •   Feathers: ' + state.feathersGot,
      'ENTER or CLICK — try the escape again',
    ], PALETTE.danger);
  }
}

// ---------- autopilot for screenshots ----------
function autopilot(world) {
  const s = world.state;
  // Knives fly above a standing turkey's head, so the safe move under one
  // is to stay on the ground — never jump into it. Only ground obstacles
  // (hay, fence, oven) need a jump, timed early so Tom is at full height
  // when the obstacle reaches him.
  let nearest = null;
  let nearestKnife = null;
  for (const o of s.obstacles) {
    if (o.x + o.w < TURKEY_X - 30) continue;
    if (!nearest || o.x < nearest.x) nearest = o;
    if (o.kind === 'knife' && (!nearestKnife || o.x < nearestKnife.x)) nearestKnife = o;
  }
  if (!nearest) return 'none';
  const dist = nearest.x - TURKEY_X;
  if (nearest.kind === 'knife') {
    if (dist < 240 && s.turkey.onGround) return 'slide';
    return 'none';
  }
  // A knife just behind a ground obstacle: jumping is still right, the
  // knife passes overhead while Tom is up only if it is far behind.
  if (nearestKnife && nearestKnife.x - nearest.x < 90 && dist > 100) return 'none';
  // Jump LATE, not early: a jump lasts ~0.7 s and the obstacle needs
  // ~0.55 s to cross Tom once it is 140 px away, so jumping at 140 px
  // keeps Tom airborne for the whole crossing. Jumping at 230 px lands
  // him back on the ground right in front of it.
  if (dist < 175 && s.turkey.onGround) return 'jump';
  if (dist < 80 && !s.turkey.onGround && s.turkey.jumps < 2 && s.turkey.vy > -100) return 'jump';
  return 'none';
}

function stageShot(name, world) {
  world.reset();
  const s = world.state;
  if (name === 'start') {
    for (let i = 0; i < 5 / STEP; i += 1) world.step(STEP, 'none', true);
    return { screen: 'title', best: 0 };
  }
  if (name === 'chase') {
    // Sloppy start: walk into two obstacles, then run clean — farmer close.
    for (let i = 0; i < 22 / STEP; i += 1) {
      const r = world.step(STEP, i % 90 < 45 ? 'none' : autopilot(world), false);
      if (r === 'over') break;
    }
    if (!s.over) { s.lives = 1; s.gap = 34; }
    return { screen: s.over ? 'over' : 'play', best: Math.floor(s.score) };
  }
  if (name === 'end') {
    for (let i = 0; i < 200 / STEP; i += 1) {
      const r = world.step(STEP, autopilot(world), false);
      if (r === 'over') break;
    }
    if (!s.over) { s.distance = GOAL_M; s.over = true; s.won = true; s.overReason = 'escaped'; }
    return { screen: 'over', best: Math.floor(s.score) };
  }
  // play
  for (let i = 0; i < 26 / STEP; i += 1) {
    const r = world.step(STEP, autopilot(world), false);
    if (r === 'over') break;
  }
  return { screen: s.over ? 'over' : 'play', best: Math.floor(s.score) };
}

// ---------- boot / loop ----------
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);
const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const ctx = canvas.getContext('2d');
const audio = createAudio();
const world = createWorld(mulberry(seed));

function fitCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = VIEW_W * dpr; canvas.height = VIEW_H * dpr;
  canvas.style.width = '100vw'; canvas.style.height = '100vh';
  ctx.setTransform(canvas.width / VIEW_W, 0, 0, canvas.height / VIEW_H, 0, 0);
}
fitCanvas();
window.addEventListener('resize', fitCanvas);

function readBest() {
  try { return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0; } catch { return 0; }
}
function saveBest(v) {
  try { window.localStorage.setItem(BEST_KEY, String(v)); } catch { /* private mode */ }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    ctx.save();
    if (world.state.shakeT > 0) ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
    drawScreen(ctx, world.state, scene.screen, scene.best);
    ctx.restore();
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  let screen = 'title';
  let best = readBest();
  let acc = 0;
  let last = performance.now();
  let queuedJump = false;
  let queuedSlide = false;

  function announce(msg) { statusEl.textContent = msg; }
  function startGame() {
    world.reset(); acc = 0; screen = 'play';
    audio.unlock(); audio.gobble();
    announce('Playing. ' + LIVES + ' lives. Run to the woods!');
  }
  function endGame() {
    screen = 'over';
    if (world.state.score > best) { best = Math.floor(world.state.score); saveBest(best); }
    if (world.state.won) audio.win(); else audio.caught();
    announce(world.state.won ? 'Escaped! Pardon granted. Score ' + Math.floor(world.state.score) : 'Caught at ' + Math.floor(world.state.distance) + ' metres.');
  }
  function onJump() { audio.unlock(); if (screen === 'play') { if (world.jump()) audio.jump(); } else if (screen === 'title' || screen === 'over') startGame(); }
  function onSlide() { if (screen === 'play') world.slide(); }

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Enter') {
      e.preventDefault();
      if (screen === 'paused') { screen = 'play'; announce('Playing.'); return; }
      queuedJump = true; onJump();
    } else if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); queuedSlide = true; onSlide(); }
    else if (e.code === 'KeyP') {
      if (screen === 'play') { screen = 'paused'; announce('Paused.'); }
      else if (screen === 'paused') { screen = 'play'; announce('Playing.'); }
    } else if (e.code === 'KeyR' && (screen === 'paused' || screen === 'over')) startGame();
    else if (e.code === 'KeyM') { const m = audio.toggleMute(); announce(m ? 'Sound off.' : 'Sound on.'); }
  });
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (screen === 'play') { if (world.jump()) audio.jump(); }
    else if (screen === 'title' || screen === 'over') startGame();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === 'play') { screen = 'paused'; announce('Paused.'); }
  });

  function frame(now) {
    requestAnimationFrame(frame);
    acc += Math.min((now - last) / 1000, 0.25);
    last = now;
    if (screen === 'title') {
      while (acc >= STEP) { world.step(STEP, 'none', true); acc -= STEP; }
    } else if (screen === 'play') {
      while (acc >= STEP && screen === 'play') {
        const act = queuedJump ? 'jump' : queuedSlide ? 'slide' : 'none';
        queuedJump = false; queuedSlide = false;
        const r = world.step(STEP, act, false);
        if (r === 'hit') { audio.hit(); announce('Hit! ' + world.state.lives + ' lives left. The farmer is closer!'); }
        else if (r === 'coin') audio.coin();
        else if (r === 'feather') audio.feather();
        if (r === 'over') endGame();
        acc -= STEP;
      }
    } else acc = 0;
    ctx.save();
    if (world.state.shakeT > 0) ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
    drawScreen(ctx, world.state, screen, best);
    ctx.restore();
  }
  announce('Pardon Run. Press Space or click to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
