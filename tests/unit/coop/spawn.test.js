'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Spawn = require('../../../src/client/js/coop/spawn.js');

/** 調べたタイルを記録し、free に含まれるタイルだけを空きとする isFree を作る */
function recorder(free) {
  const visited = [];
  const isFree = (tx, ty) => {
    visited.push(`${tx},${ty}`);
    return free.includes(`${tx},${ty}`);
  };
  return { visited, isFree };
}

describe('Coop.Spawn.findFreeSpot', () => {
  it('基準タイルが空いていれば基準タイルを返す', () => {
    const { isFree } = recorder(['5,5']);
    assert.deepEqual(Spawn.findFreeSpot(5, 5, 10, isFree), { tx: 5, ty: 5 });
  });

  it('距離1のリングを、上の行から左→右の順に調べる', () => {
    const { visited, isFree } = recorder([]);
    Spawn.findFreeSpot(5, 5, 1, isFree);
    assert.deepEqual(visited, [
      '5,5',
      '4,4', '5,4', '6,4',
      '4,5', '6,5',
      '4,6', '5,6', '6,6',
    ]);
  });

  it('各距離のリングのマスを重複なく、漏れなく調べる', () => {
    const { visited, isFree } = recorder([]);
    Spawn.findFreeSpot(0, 0, 3, isFree);
    assert.equal(visited.length, 7 * 7);
    assert.equal(new Set(visited).size, 7 * 7);
  });

  it('近いリングの空きを、遠いリングの空きより優先する', () => {
    const { isFree } = recorder(['5,3', '6,6']);   // 距離2 と 距離1
    assert.deepEqual(Spawn.findFreeSpot(5, 5, 10, isFree), { tx: 6, ty: 6 });
  });

  it('最大距離までに見つからなければ基準タイルを返し、それより遠くは調べない', () => {
    const { visited, isFree } = recorder(['8,5']);   // 距離3
    assert.deepEqual(Spawn.findFreeSpot(5, 5, 2, isFree), { tx: 5, ty: 5 });
    assert.equal(visited.length, 5 * 5);
  });
});
