'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { SLOT, VIEW, CLASSES, MODE, NOTICE, slotState, Notice } = require('../../../src/client/js/coop/scoreboard-state.js');

describe('Coop.ScoreboardState', () => {
  describe('slotState', () => {
    const empty = { joined: false, spectating: false };
    const playing = { joined: true, spectating: false };
    const spectating = { joined: true, spectating: true };

    it('未参加はメニューでは NONE、ローカルのゲーム中は JOIN、オンラインのゲーム中は WAITING', () => {
      assert.equal(slotState(empty, MODE.MENU), SLOT.NONE);
      assert.equal(slotState(empty, MODE.LOCAL), SLOT.JOIN);
      assert.equal(slotState(empty, MODE.ONLINE), SLOT.WAITING);
    });

    it('参加中は PLAYING、観戦中は SPECTATING(画面の種類によらない)', () => {
      for (const mode of [MODE.MENU, MODE.LOCAL, MODE.ONLINE]) {
        assert.equal(slotState(playing, mode), SLOT.PLAYING);
        assert.equal(slotState(spectating, mode), SLOT.SPECTATING);
      }
    });
  });

  describe('VIEW', () => {
    it('文言は機能設計書の表のとおり', () => {
      assert.deepEqual(Object.keys(VIEW).map((state) => [state, VIEW[state].status]), [
        ['none', ''], ['join', 'PRESS START'], ['waiting', 'WAITING'], ['playing', ''], ['spectating', 'SPECTATING'],
      ]);
    });

    it('観戦中も active(値を表示する)。全ての状態のクラスは CLASSES に含まれる', () => {
      assert.deepEqual(VIEW.spectating.classes, ['active', 'spectating']);
      for (const state of Object.values(SLOT)) {
        assert.ok(VIEW[state], state);
        assert.ok(VIEW[state].classes.every((c) => CLASSES.includes(c)), state);
      }
    });
  });

  describe('NOTICE', () => {
    it('「EXTRA LIFE!」(PRD F5)', () => {
      assert.equal(NOTICE.EXTRA_LIFE, 'EXTRA LIFE!');
    });
  });

  describe('Notice', () => {
    it('指定したフレーム数だけ表示し、その後 null になる', () => {
      const notice = new Notice();
      assert.equal(notice.text, null);
      notice.show('EXTRA LIFE!', 3);
      notice.tick();
      notice.tick();
      assert.equal(notice.text, 'EXTRA LIFE!');
      notice.tick();
      assert.equal(notice.text, null);
      notice.tick();
      assert.deepEqual([notice.text, notice.frames], [null, 0]);
    });

    it('表示中に show すると、表示時間を数え直す', () => {
      const notice = new Notice();
      notice.show('EXTRA LIFE!', 2);
      notice.tick();
      notice.show('EXTRA LIFE!', 2);
      notice.tick();
      assert.equal(notice.text, 'EXTRA LIFE!');
      notice.tick();
      assert.equal(notice.text, null);
    });

    it('clear ですぐに消える', () => {
      const notice = new Notice();
      notice.show('EXTRA LIFE!', 10);
      notice.clear();
      assert.deepEqual([notice.text, notice.frames], [null, 0]);
    });
  });
});
