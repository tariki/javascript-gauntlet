'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const CueBuffer = require('../../../src/client/js/coop/cue-buffer.js');

const sound = (n) => ({ kind: 'sound', sound: n });
const fx = (n) => ({ kind: 'fx', fx: 0, x: n, y: 0, delay: 0 });
const state = (s) => ({ kind: 'state', state: s });

describe('Coop.CueBuffer', () => {
  it('記録した順に取り出し、取り出した分は消える', () => {
    const b = new CueBuffer();
    b.add(state('playing'));
    b.add({ kind: 'help', nlevel: 1 });
    assert.equal(b.length, 2);
    assert.deepEqual(b.take(), [state('playing'), { kind: 'help', nlevel: 1 }]);
    assert.deepEqual(b.take(), []);
    assert.equal(b.length, 0);
  });

  it('同じ番号の sound は1件にまとめる', () => {
    const b = new CueBuffer();
    for (const n of [3, 4, 3, 3, 4, 5]) b.add(sound(n));
    assert.deepEqual(b.take(), [sound(3), sound(4), sound(5)]);
  });

  it('上限を超えたら fx を新しいものから捨て、次に sound を捨てる。それ以外は捨てない', () => {
    const b = new CueBuffer(4);
    b.add(state('playing'));
    b.add(fx(1));
    b.add(sound(1));
    b.add(fx(2));
    b.add(sound(2));
    b.add(fx(3));
    assert.deepEqual(b.take(), [state('playing'), fx(1), sound(1), sound(2)]);
    b.add(state('lost'));
    for (let n = 0; n < 5; n++) b.add(sound(n));
    assert.deepEqual(b.take(), [state('lost'), sound(0), sound(1), sound(2)]);
  });

  it('sound / fx 以外だけで上限を超えたら、残りを次回へ繰り越す', () => {
    const b = new CueBuffer(2);
    for (const s of ['playing', 'lost', 'won']) b.add(state(s));
    b.add(sound(1));
    assert.deepEqual(b.take(), [state('playing'), state('lost')]);
    assert.deepEqual(b.take(), [state('won')]);
  });

  it('送信を見送ったら sound / fx を捨て、それ以外を繰り越す。clear で全部消す', () => {
    const b = new CueBuffer();
    b.add(sound(1));
    b.add(state('playing'));
    b.add(fx(1));
    b.dropTransient();
    assert.deepEqual(b.take(), [state('playing')]);
    b.add(state('won'));
    b.clear();
    assert.deepEqual(b.take(), []);
  });

  it('既定の上限は 255', () => {
    const b = new CueBuffer();
    for (let n = 0; n < 300; n++) b.add(fx(n));
    assert.equal(b.take().length, 255);
  });
});
