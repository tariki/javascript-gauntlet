'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const NullNet = require('../../../src/client/js/coop/net.js');

describe('Coop.NullNet', () => {
  it('レベルの読み込みを待たずに進め、Cue とスナップショットは何もしない', () => {
    let proceeded = 0;
    NullNet.onLevelLoaded({}, () => proceeded++);
    assert.equal(proceeded, 1);
    assert.equal(NullNet.addCue({ kind: 'state', state: 'playing' }), undefined);
    assert.equal(NullNet.afterDraw(10), undefined);
    assert.ok(Object.isFrozen(NullNet));
  });
});
