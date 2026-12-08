/**
 * Coop.PlayerViewAdapter: ゲストで、スナップショットのプレイヤーを gauntlet.js の Render.player と Scoreboard が
 * 読む形(Player と同じプロパティ・メソッド)にする(docs/architecture.md の「ゲストモードの差し替え点」)。
 * スロットごとに1つのオブジェクトを使い回し、Scoreboard の表示値(vscore など)もそこに残る。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./protocol.js'));
  else
    (root.Coop = root.Coop || {}).PlayerViewAdapter = factory(root.Coop.Protocol);
})(this, function(Protocol) {
  'use strict';

  const F = Protocol.PLAYER_FLAG;
  const WEAK_HEALTH = 100;     // Player#weak と同じ
  const BLINK_FRAMES = 4;      // Player#onrender の無敵中の点滅と同じ周期

  class PlayerView {
    constructor(slot, type, canvas) {
      this.slot = slot;
      this.type = type;
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d') : null;
      this.joined = false;
      this.dead = false;
      this.spectating = false;
      this.frozen = false;
      this.invulnerable = false;
      this.exiting = null;
      this.exit = { count: 0, max: 1, dx: 0, dy: 0 };
      this.x = 0;
      this.y = 0;
      this.frame = 0;
      this.health = 0;
      this.score = 0;
      this.keys = 0;
      this.potions = 0;
      this.hurting = 0;
      this.healing = 0;
      this.tick = 0;
    }

    weak() { return this.health < WEAK_HEALTH; }
    visible() { return this.joined && !this.spectating; }

    /** 無敵中は描画 tick で点滅させる(frame はホストが計算済み) */
    onrender() {
      if (this.invulnerable && Math.floor(this.tick / BLINK_FRAMES) % 2) return false;
      return undefined;
    }

    apply(p, tick) {
      this.joined = true;
      this.dead = (p.flags & F.DEAD) !== 0;
      this.spectating = (p.flags & F.SPECTATING) !== 0;
      this.frozen = (p.flags & F.FROZEN) !== 0;
      this.invulnerable = (p.flags & F.INVULNERABLE) !== 0;
      if (p.flags & F.EXITING) {
        this.exit.count = p.exitCount;
        this.exit.max = p.exitMax || 1;
        this.exit.dx = p.exitDx;
        this.exit.dy = p.exitDy;
        this.exiting = this.exit;
      } else {
        this.exiting = null;
      }
      this.x = p.x;
      this.y = p.y;
      this.frame = p.frame;
      this.health = p.health;
      this.score = p.score;
      this.keys = p.keys;
      this.potions = p.potions;
      this.hurting = p.hurting;
      this.healing = p.healing;
      this.tick = tick;
    }
  }

  class PlayerViewAdapter {
    /**
     * @param {object[]} types - スロット順のプレイヤーの type(gauntlet.js の PLAYERS)
     * @param {function(): HTMLCanvasElement} [createCanvas] - 発光の描画に使う作業用キャンバス(Player と同じ)
     */
    constructor(types, createCanvas) {
      this.players = types.map((type, slot) => new PlayerView(slot, type, createCanvas ? createCanvas() : null));
      this.seen = types.map(() => false);
    }

    /** @param {{ tick: number, players: object[], playerCount: number }} view - 補間済みのスナップショット */
    update(view) {
      this.seen.fill(false);
      for (let n = 0; n < view.playerCount; n++) {
        const p = view.players[n];
        const player = this.players[p.slot];
        if (!player) continue;
        player.apply(p, view.tick);
        this.seen[p.slot] = true;
      }
      for (let slot = 0; slot < this.players.length; slot++) {
        if (!this.seen[slot]) {
          const player = this.players[slot];
          player.joined = false;
          player.spectating = false;
          player.exiting = null;
        }
      }
      return this.players;
    }
  }

  PlayerViewAdapter.PlayerView = PlayerView;
  return PlayerViewAdapter;
});
