/**
 * Coop.CueBuffer: ホストで Cue(効果音・状態遷移などの出来事)をためておき、スナップショットに載せる分を取り出す
 * (docs/functional-design.md の Snapshot の制約、docs/architecture.md の SNAPSHOT の Cue)。
 * - 同じスナップショットの同じ sound は1件にまとめる
 * - 上限(255件)を超えたら fx を新しいものから捨て、次に sound を捨てる。それ以外の種別は捨てずに次回へ繰り越す
 * - 送信を見送ったときは sound / fx を捨てる(古い演出を後から鳴らさない)。それ以外は次回へ繰り越す
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./protocol.js'));
  else
    (root.Coop = root.Coop || {}).CueBuffer = factory(root.Coop.Protocol);
})(this, function(Protocol) {
  'use strict';

  const TRANSIENT = { sound: true, fx: true };

  class CueBuffer {
    /** @param {number} [max] - 1回に取り出す上限(既定 Protocol.SNAPSHOT.MAX_CUES) */
    constructor(max) {
      this.max = max || Protocol.SNAPSHOT.MAX_CUES;
      this.cues = [];
    }

    add(cue) {
      this.cues.push(cue);
    }

    /** @returns {object[]} 今回のスナップショットに載せる Cue(記録した順)。載らなかった分は残る */
    take() {
      if (!this.cues.length) return this.cues.slice(0);   // (空配列)
      // 同じ番号の sound を最初の1件にまとめる
      const seen = {};
      let list = this.cues.filter((cue) => {
        if (cue.kind !== 'sound') return true;
        if (seen[cue.sound]) return false;
        seen[cue.sound] = true;
        return true;
      });
      let carry = [];
      if (list.length > this.max) {
        list = this.dropNewest(list, 'fx');
        if (list.length > this.max) list = this.dropNewest(list, 'sound');
        if (list.length > this.max) {
          // それ以外の種別だけでも上限を超える: 先頭から max 件を送り、残りは繰り越す
          carry = list.slice(this.max);
          list = list.slice(0, this.max);
        }
      }
      this.cues = carry;
      return list;
    }

    /** 上限に収まるまで、kind の Cue を新しいものから捨てる */
    dropNewest(list, kind) {
      let excess = list.length - this.max;
      const out = list.slice(0);
      for (let n = out.length - 1; n >= 0 && excess > 0; n--) {
        if (out[n].kind === kind) {
          out.splice(n, 1);
          excess--;
        }
      }
      return out;
    }

    /** 送信を見送ったとき: sound / fx を捨て、それ以外は次回へ繰り越す */
    dropTransient() {
      this.cues = this.cues.filter((cue) => !TRANSIENT[cue.kind]);
    }

    clear() {
      this.cues.length = 0;
    }

    get length() {
      return this.cues.length;
    }
  }

  return CueBuffer;
});
