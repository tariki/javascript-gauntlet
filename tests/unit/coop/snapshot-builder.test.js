'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Protocol = require('../../../src/client/js/coop/protocol.js');
const SnapshotBuilder = require('../../../src/client/js/coop/snapshot-builder.js');

const TILE = 32;
const monster = (x, y, extra) => Object.assign({ monster: true, active: true, type: { sx: 0, sy: 5 }, x, y, frame: 3, gen: 1 }, extra);
const weapon = (x, y, extra) => Object.assign({ weapon: true, active: true, type: { sx: 24, sy: 5 }, x, y, frame: 2 }, extra);
const treasure = (x, y, extra) => Object.assign({ treasure: true, active: true, type: { sx: 1, sy: 11, frames: 3, fpf: 6 }, x, y, frame: 2 }, extra);
const door = (x, y) => ({ door: true, active: true, type: { sx: 10, sy: 10 }, x, y, dx: -4, dy: 0, dw: 12, dh: 0 });
const generator = (x, y) => ({ generator: true, active: true, type: { sx: 32, sy: 5 }, x, y, frame: 0 });
const fx = (x, y) => ({ fx: true, active: true, type: { sx: 13, sy: 9 }, x, y, frame: 1 });

function player(slot, extra) {
  return Object.assign({
    slot, joined: true, x: 100, y: 200, frame: 4, health: 700, score: 1234, keys: 1, potions: 2,
    dead: false, spectating: false, exiting: false, invulnerableFrames: 0, frozen: false, hurting: 0, healing: 0,
  }, extra);
}

function source(extra) {
  return Object.assign({
    tick: 600, nlevel: 3, viewport: { x: 0, y: 0, w: 768, h: 768 }, lives: 5, tile: TILE,
    players: [player(0), { slot: 1, joined: false }, player(2, { x: null, y: null })],
    entities: [], ackSeq: (p) => p.slot + 10, cues: [],
  }, extra);
}

function read(bytes) {
  assert.equal(bytes[0], Protocol.PEER.BROADCAST, '先頭は全ゲスト宛て');
  const out = Protocol.createSnapshot();
  assert.equal(Protocol.readSnapshot(bytes, 1, out), true);
  return out;
}

describe('Coop.SnapshotBuilder', () => {
  it('ヘッダとプレイヤー(参加中だけ)を書く', () => {
    const b = new SnapshotBuilder();
    const exiting = { count: 5, max: 30, dx: -12, dy: 8 };
    const s = read(b.build(source({
      players: [player(0, { dead: true, invulnerableFrames: 3, hurting: 7 }), { slot: 1, joined: false },
        player(3, { spectating: true, exiting, frozen: true, healing: 2 })],
      cues: [{ kind: 'state', state: 'playing' }, { kind: 'unknown' }, { kind: 'help', nlevel: 3 }],
    })));
    assert.equal(s.tick, 600);
    assert.equal(s.nlevel, 3);
    assert.deepEqual(s.viewport, { x: 0, y: 0, w: 768 });
    assert.equal(s.lives, 5);
    assert.equal(s.playerCount, 2);
    const F = Protocol.PLAYER_FLAG;
    assert.deepEqual(s.players[0], {
      slot: 0, x: 100, y: 200, frame: 4, health: 700, score: 1234, keys: 1, potions: 2, flags: F.JOINED | F.DEAD | F.INVULNERABLE,
      hurting: 7, healing: 0, exitCount: 0, exitMax: 0, exitDx: 0, exitDy: 0, ackSeq: 10,
    });
    assert.equal(s.players[1].slot, 3);
    assert.equal(s.players[1].flags, F.JOINED | F.SPECTATING | F.EXITING | F.FROZEN);
    assert.deepEqual([s.players[1].exitCount, s.players[1].exitMax, s.players[1].exitDx, s.players[1].exitDy], [5, 30, -12, 8]);
    assert.deepEqual(s.cues, [{ kind: 'state', state: 'playing' }, { kind: 'help', nlevel: 3 }], '書けない Cue は飛ばす');
  });

  it('マップ外(x = null)のプレイヤーは 0 で書く', () => {
    const s = read(new SnapshotBuilder().build(source()));
    assert.deepEqual([s.players[1].x, s.players[1].y], [0, 0]);
  });

  it('動くエンティティはモンスター・武器のうち、描画され、ビューポート+1タイル内のものを id 順に書く', () => {
    const entities = [
      monster(64, 64),                       // 0: 送る
      monster(790, 64),                      // 1: ビューポートの外だが +1タイル以内(768 + 32 より手前)
      monster(768 + 32, 64),                 // 2: +1タイルの外
      monster(64, 64, { active: false }),    // 3: active でない
      monster(64, 64, { rendered: false }),  // 4: 透明化中(onrender が false)
      weapon(-31, 10, { dx: 2 }),            // 5: 左に +1タイル以内
      fx(64, 64),                            // 6: FX は送らない
      treasure(64, 64),                      // 7: 動かないもの
    ];
    const s = read(new SnapshotBuilder().build(source({ entities })));
    assert.deepEqual(s.entities.slice(0, s.entityCount), [
      { id: 0, gen: 1, sx: 3, sy: 5, x: 64, y: 64, w: 32, h: 32 },
      { id: 1, gen: 1, sx: 3, sy: 5, x: 790, y: 64, w: 32, h: 32 },
      { id: 5, gen: 0, sx: 26, sy: 5, x: 0, y: 10, w: 32, h: 32 },
    ]);
  });

  it('1,000件を超えたら武器 → モンスターの順に選び、id 順に書いて警告する', () => {
    const warnings = [];
    const entities = [];
    for (let n = 0; n < 1000; n++) entities.push(monster(64, 64));
    for (let n = 0; n < 5; n++) entities.push(weapon(64, 64));
    const s = read(new SnapshotBuilder({ warn: (w) => warnings.push(w) }).build(source({ entities })));
    assert.equal(s.entityCount, 1000);
    const ids = s.entities.slice(0, 1000).map((e) => e.id);
    assert.deepEqual(ids.slice(-5), [1000, 1001, 1002, 1003, 1004], '武器は全部入る');
    assert.equal(ids[994], 994);
    assert.ok(ids.every((id, n) => n === 0 || id > ids[n - 1]), 'id 昇順');
    assert.equal(warnings.length, 1);
    assert.doesNotThrow(() => new SnapshotBuilder().build(source({ entities })), 'warn がなくてもよい');
  });

  describe('動かないエンティティ', () => {
    it('levelStatics は全件を返し(宝は frame 0、アニメーション付き)、その後の build は変化だけを送る', () => {
      const entities = [treasure(64, 64), door(96, 64), generator(128, 64), { exit: true, active: true, type: { sx: 9, sy: 10 }, x: 0, y: 0 },
        monster(64, 64), treasure(32, 32, { type: { sx: 2, sy: 11, frames: 1, fpf: 1 } }), treasure(0, 0, { active: false })];
      const b = new SnapshotBuilder();
      assert.deepEqual(b.levelStatics(entities, TILE), [
        { id: 0, sx: 1, sy: 11, x: 64, y: 64, w: 32, h: 32, anim: { frames: 3, fpf: 6 } },
        { id: 1, sx: 10, sy: 10, x: 92, y: 64, w: 44, h: 32 },
        { id: 2, sx: 32, sy: 5, x: 128, y: 64, w: 32, h: 32 },
        { id: 3, sx: 9, sy: 10, x: 0, y: 0, w: 32, h: 32 },
        { id: 5, sx: 2, sy: 11, x: 32, y: 32, w: 32, h: 32 },
      ]);
      assert.equal(read(b.build(source({ entities }))).staticCount, 0, '宝のアニメーションは変化にしない');

      entities[0].frame = 1;
      entities[1].active = false;   // 扉が開いた
      entities[2].frame = 2;        // 生成器の損傷
      const s = read(b.build(source({ entities })));
      assert.deepEqual(s.statics.slice(0, s.staticCount), [
        { id: 1, removed: true, sx: 10, sy: 10, x: 92, y: 64, w: 44, h: 32 },
        { id: 2, removed: false, sx: 34, sy: 5, x: 128, y: 64, w: 32, h: 32 },
      ]);
      assert.equal(read(b.build(source({ entities }))).staticCount, 0, '送った変化は繰り返さない');

      entities.push(treasure(160, 64));   // (レベル途中に増えたもの)
      const added = read(b.build(source({ entities })));
      assert.deepEqual(added.statics.slice(0, 1), [{ id: 7, removed: false, sx: 1, sy: 11, x: 160, y: 64, w: 32, h: 32 }]);
    });

    it('currentStatics は今の状態の全件を返し、まだ送っていない変化はそのまま次の build で送る(途中参加)', () => {
      const entities = [door(96, 64), door(160, 64)];
      const b = new SnapshotBuilder();
      b.levelStatics(entities, TILE);
      entities[0].active = false;   // 扉が開いた(まだ送っていない)
      assert.deepEqual(b.currentStatics(entities, TILE), [{ id: 1, sx: 10, sy: 10, x: 156, y: 64, w: 44, h: 32 }]);
      const s = read(b.build(source({ entities })));
      assert.deepEqual(s.statics.slice(0, s.staticCount).map((x) => [x.id, x.removed]), [[0, true]], '参加中のゲストには変化を送る');
    });

    it('変化が200件を超えた分は次回に送る', () => {
      const entities = [];
      for (let n = 0; n < 250; n++) entities.push(treasure(n, 0));
      const b = new SnapshotBuilder();
      b.levelStatics(entities, TILE);
      for (const e of entities) e.active = false;
      const first = read(b.build(source({ entities })));
      assert.equal(first.staticCount, 200);
      const second = read(b.build(source({ entities })));
      assert.equal(second.staticCount, 50);
      assert.equal(second.statics[0].id, 200);
    });
  });

  it('最大の内容でもバッファに収まる', () => {
    const entities = [];
    for (let n = 0; n < 1000; n++) entities.push(monster(64, 64));
    const statics = [];
    for (let n = 0; n < 200; n++) statics.push(treasure(n, 0));
    const b = new SnapshotBuilder({ warn() {} });
    b.levelStatics(entities.concat(statics), TILE);
    for (const e of statics) e.active = false;
    const cues = [];
    for (let n = 0; n < 300; n++) cues.push({ kind: 'fx', fx: 0, x: 1, y: 2, delay: 3 });
    const players = [0, 1, 2, 3].map((slot) => player(slot));
    const bytes = b.build(source({ entities: entities.concat(statics), players, cues }));
    assert.equal(bytes.length, 1 + 20 + 4 * 24 + 1000 * 11 + 200 * 11 + 255 * 7);
    assert.ok(bytes.length <= Protocol.SNAPSHOT.BUFFER_BYTES + 1);
    assert.equal(read(bytes).cues.length, 255);
  });
});
