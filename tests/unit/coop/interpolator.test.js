'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Interpolator = require('../../../src/client/js/coop/interpolator.js');

const FRAME = 1000 / 60;

/** tick のスナップショットを入れる(プレイヤー slot 0 と、エンティティ id 1 が x に並ぶ) */
function push(ip, tick, arrival, extra) {
  const s = ip.writable();
  const o = Object.assign({ nlevel: 1, x: tick, gen: 0, cues: [], entityId: 1 }, extra);
  s.tick = tick;
  s.nlevel = o.nlevel;
  s.lives = 3;
  s.viewport.x = o.x;
  s.viewport.y = 0;
  s.viewport.w = 768;
  s.playerCount = 1;
  s.players[0] = { slot: 0, x: o.x, y: 10, frame: 1 };
  s.entityCount = 1;
  s.entities[0] = { id: o.entityId, gen: o.gen, x: o.x, y: 20, sx: 0, sy: 0, w: 32, h: 32 };
  s.cues.length = 0;
  for (const c of o.cues) s.cues.push(c);
  return ip.commit(arrival);
}

function sample(ip, now) {
  const out = Interpolator.createView();
  return ip.sample(now, out) ? out : null;
}

describe('Coop.Interpolator', () => {
  it('何もなければ描かない', () => {
    assert.equal(sample(new Interpolator(), 0), null);
  });

  it('最新から6フレーム遅れた時刻を、挟む2件で線形補間する', () => {
    const ip = new Interpolator();
    for (let tick = 0; tick <= 30; tick += 3) push(ip, tick, tick * FRAME);
    const out = sample(ip, 30 * FRAME + 1.5 * FRAME);   // 推定 31.5 → 描画 25.5
    assert.ok(Math.abs(out.tick - 25.5) < 1e-6, String(out.tick));
    assert.ok(Math.abs(out.players[0].x - 25.5) < 1e-6);
    assert.ok(Math.abs(out.entities[0].x - 25.5) < 1e-6);
    assert.ok(Math.abs(out.viewport.x - 25.5) < 1e-6);
    assert.equal(out.players[0].y, 10);
    assert.equal(out.lives, 3);
  });

  it('描画時刻は最新を超えず、戻らない', () => {
    const ip = new Interpolator();
    push(ip, 0, 0);
    push(ip, 3, 3 * FRAME);
    assert.equal(sample(ip, 1000).tick, 3, '届かなければ最新で静止');
    push(ip, 6, 1000);
    assert.equal(sample(ip, 1000).tick, 3, '新しいものが来ても戻らない');
  });

  it('受信間隔が6フレーム以上(10Hz)なら遅延は9フレーム、揺らぎで最大+3', () => {
    const ip = new Interpolator();
    for (let tick = 0; tick <= 60; tick += 6) push(ip, tick, tick * FRAME);
    assert.equal(ip.delay(), 9);
    const jittery = new Interpolator();
    for (let tick = 0; tick <= 30; tick += 3) push(jittery, tick, tick * FRAME + (tick % 6 ? 200 : 0));
    assert.equal(jittery.delay(), 9);
  });

  it('gen が違う・96ピクセルを超える移動・30フレームを超える間隔は補間しない', () => {
    const ip = new Interpolator();
    push(ip, 0, 0, { x: 0 });
    push(ip, 3, 3 * FRAME, { x: 3, gen: 1 });
    assert.equal(sample(ip, 3 * FRAME + 4.5 * FRAME).entities[0].x, 3, 'gen 違い');

    const jump = new Interpolator();
    push(jump, 0, 0, { x: 0 });
    push(jump, 3, 3 * FRAME, { x: 200 });
    const out = sample(jump, 3 * FRAME + 4.5 * FRAME);
    assert.equal(out.players[0].x, 200);
    assert.equal(out.entities[0].x, 200);

    const gap = new Interpolator();
    push(gap, 0, 0, { x: 0 });
    push(gap, 40, 40 * FRAME, { x: 40 });
    assert.equal(sample(gap, 40 * FRAME + 5 * FRAME).players[0].x, 40);
  });

  it('前のスナップショットにないエンティティはそのまま', () => {
    const ip = new Interpolator();
    push(ip, 0, 0, { entityId: 1 });
    push(ip, 3, 3 * FRAME, { entityId: 2 });
    assert.equal(sample(ip, 3 * FRAME + 4.5 * FRAME).entities[0].x, 3);
  });

  it('tick が最新以下のものは捨てる。nlevel が変わったら古いものを捨てる', () => {
    const ip = new Interpolator();
    push(ip, 10, 0);
    assert.equal(push(ip, 10, 1), false);
    assert.equal(push(ip, 5, 2), false);
    assert.equal(push(ip, 3, 3, { nlevel: 2 }), true, '次のレベルは tick が小さくてもよい');
    const out = sample(ip, 3);
    assert.equal(out.nlevel, 2);
    assert.equal(out.tick, 3);
  });

  it('Cue は描画時刻が tick に達したときに渡し、15フレーム以上古ければ stale', () => {
    const got = [];
    const ip = new Interpolator({ onCue: (cue, stale) => got.push([cue.state, stale]) });
    push(ip, 0, 0);
    push(ip, 3, 3 * FRAME, { cues: [{ kind: 'state', state: 'playing' }] });
    sample(ip, 3 * FRAME);
    assert.deepEqual(got, [], 'まだ達していない');
    sample(ip, 3 * FRAME + 6 * FRAME);
    assert.deepEqual(got, [['playing', false]]);
    sample(ip, 3 * FRAME + 7 * FRAME);
    assert.equal(got.length, 1, '1回だけ');

    push(ip, 6, 6 * FRAME, { cues: [{ kind: 'state', state: 'won' }] });
    push(ip, 30, 30 * FRAME);
    sample(ip, 60 * FRAME);   // 描画 30 → tick 6 は24フレーム古い
    assert.deepEqual(got[1], ['won', true]);
  });

  it('レベルが変わったら届けていない Cue を stale で渡す。上書きされる前にも渡す', () => {
    const got = [];
    const ip = new Interpolator({ onCue: (cue, stale) => got.push([cue.state, stale]) });
    push(ip, 3, 0, { cues: [{ kind: 'state', state: 'lost' }] });
    push(ip, 0, 1, { nlevel: 2 });
    assert.deepEqual(got, [['lost', true]]);

    const ring = [];
    const full = new Interpolator({ onCue: (cue, stale) => ring.push([cue.state, stale]) });
    push(full, 1, 0, { cues: [{ kind: 'state', state: 'won' }] });
    for (let tick = 2; tick <= 16; tick++) push(full, tick, tick);
    assert.deepEqual(ring, []);
    push(full, 17, 17);
    assert.deepEqual(ring, [['won', true]]);
    assert.doesNotThrow(() => { const q = new Interpolator(); push(q, 1, 0, { cues: [{ kind: 'help' }] }); push(q, 0, 0, { nlevel: 3 }); });
  });
});
