'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Perf = require('../../../src/client/js/coop/perf.js');

function perf() {
  const clock = { ms: 0 };
  const logs = [];
  const p = new Perf({ now: () => clock.ms, log: (r) => logs.push(r) });
  return { p, clock, logs };
}

describe('Coop.Perf', () => {
  it('percentile は昇順の p 分位(最近傍)', () => {
    const values = [5, 1, 4, 2, 3, 10, 9, 8, 7, 6];
    assert.equal(Perf.percentile(values, 10, 0.95), 10);
    assert.equal(Perf.percentile(values, 10, 0.5), 5);
    assert.equal(Perf.percentile(values, 0, 0.5), null);
  });

  it('rAF ごとの処理時間・描画回数・update 回数を集計し、update の回数ごとの内訳を出す', () => {
    const { p, clock } = perf();
    for (let n = 0; n < 100; n++) p.frame(n === 99 ? 20 : 2, 1, n % 2 ? 2 : 1);
    clock.ms = 2000;
    const r = p.report();
    assert.equal(r.seconds, 2);
    assert.equal(r.drawsPerSecond, 50);
    assert.equal(r.updatesPerSecond, 75);
    assert.equal(r.frameP95, 3);
    assert.equal(r.frameMax, 21);
    assert.deepEqual(r.byUpdates, { 1: { count: 50, average: 3 }, 2: { count: 50, average: 3.36 } });
  });

  it('入力反映の遅延: ackSeq が追いついた seq(u8 の剰余比較)だけを、送信から描画までの時間で記録する', () => {
    const { p, clock } = perf();
    clock.ms = 100; p.inputSent(254);
    clock.ms = 110; p.inputSent(255);
    clock.ms = 120; p.inputSent(1);   // (0 は飛ぶ: 折り返し)
    clock.ms = 300; p.inputShown(254);
    clock.ms = 350; p.inputShown(255);
    clock.ms = 400; p.inputShown(253);   // (古いスナップショット: 何も確定しない)
    let r = p.report();
    assert.equal(r.inputCount, 2);
    assert.equal(r.inputMax, 240);
    clock.ms = 500; p.inputShown(1);
    r = p.report();
    assert.equal(r.inputCount, 3);
    assert.equal(r.inputMax, 380);
    clock.ms = 600; p.inputShown(2);
    assert.equal(p.report().inputCount, 3, '同じ seq を二度数えない');
  });

  it('入力反映は100回分だけ記録し、それ以上は分位・最大値に入れない。描画回数は上限と関係なく数える', () => {
    const { p, clock } = perf();
    for (let seq = 1; seq <= 101; seq++) {
      clock.ms = seq * 100;
      p.inputSent(seq);
      clock.ms += seq === 101 ? 5000 : 50;
      p.inputShown(seq);
    }
    const r = p.report();
    assert.equal(r.inputCount, 100);
    assert.equal(r.inputMax, 50, '101回目(5秒)は入れない');
    for (let n = 0; n < 20000; n++) p.frame(1, 0, 1);
    assert.equal(p.frames.count, 16384);
    assert.equal(p.draws, 20000);
  });

  it('スナップショットの生成時間と往復遅延(中央値)', () => {
    const { p } = perf();
    p.snapshot(0.2); p.snapshot(0.6);
    p.rtt(150); p.rtt(170); p.rtt(400);
    const r = p.report();
    assert.equal(r.snapshotAverage, 0.4);
    assert.equal(r.snapshotMax, 0.6);
    assert.equal(r.rttMedian, 170);
  });

  it('tick は1分ごとに集計を出してやり直す。入力反映は100回分たまるまで持ち越す', () => {
    const { p, clock, logs } = perf();
    p.frame(1, 1, 1);
    p.inputSent(1);
    p.inputShown(1);
    clock.ms = 59999; p.tick();
    assert.equal(logs.length, 0);
    clock.ms = 60000; p.tick();
    assert.equal(logs.length, 1);
    assert.equal(logs[0].seconds, 60);
    assert.equal(logs[0].frameP95, 2);
    assert.equal(p.frames.count, 0);
    assert.equal(p.inputs.count, 1, '(100回に満たない)');
    assert.equal(p.report().frameP95, null);
  });
});
