/**
 * Coop.Interpolator: ゲストで受信したスナップショットを保持し、描画する時刻の状態を補間する
 * (docs/functional-design.md の A5、docs/architecture.md の「ゲストの受信処理」)。
 *
 * - 時間軸はホストの tick。最新のスナップショットの tick と受信時刻から今のホストの tick を見積もり、
 *   遅延(基本6フレーム。受信間隔が6フレーム以上(勝敗時の10Hz)なら9フレーム。到着の揺らぎ(フレーム単位で四捨五入)に応じて最大+3)を引いた時刻を描く
 * - 描画時刻を挟む2件を、プレイヤーは slot、エンティティは id + gen、ビューポートで線形補間する。
 *   gen が違う・移動量が96ピクセルを超える・2件の間が30フレームを超えるときは補間せず新しい方を使う
 * - 描画時刻が最新を超えたら最新の状態で静止する。nlevel が変わったら古いものを捨てる
 * - Cue は描画時刻がそのスナップショットの tick に達したときに onCue へ渡す。描画時刻より15フレーム以上古いもの
 *   (タブの復帰など)は stale = true で渡す(受け取る側は sound / fx を捨てる)
 * - リングバッファの要素と出力は使い回し、フレームごとに配列・オブジェクトを作らない
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./protocol.js'), require('./config.js'));
  else
    (root.Coop = root.Coop || {}).Interpolator = factory(root.Coop.Protocol, root.Coop.config);
})(this, function(Protocol, config) {
  'use strict';

  const SIZE = 16;
  const BASE_DELAY = 6;          // フレーム(100ms)
  const SLOW_DELAY = 9;          // 受信間隔が6フレーム以上(勝敗時の10Hz)
  const SLOW_INTERVAL = 6;
  const MAX_EXTRA_DELAY = 3;
  const JITTER_SAMPLES = 20;
  const TELEPORT = 96;           // ピクセル
  const MAX_SPAN = 30;           // フレーム
  const STALE = 15;              // フレーム(250ms)

  function lerp(a, b, t) { return a + (b - a) * t; }
  function near(ax, ay, bx, by) { return Math.abs(ax - bx) <= TELEPORT && Math.abs(ay - by) <= TELEPORT; }

  function copyFields(from, to) {
    for (const key in from) to[key] = from[key];
    return to;
  }

  class Interpolator {
    /** @param {{ onCue?: function(object, boolean): void, fps?: number }} [options] */
    constructor(options) {
      this.options = options || {};
      this.fps = this.options.fps || config.FPS;
      this.ring = [];
      for (let n = 0; n < SIZE; n++) this.ring.push({ snapshot: Protocol.createSnapshot(), arrival: 0, delivered: true });
      this.jitter = new Array(JITTER_SAMPLES).fill(0);
      this.reset();
    }

    reset() {
      this.head = this.head || 0;   // 次に書く位置(writable() で渡した要素を commit で使うため、reset では動かさない)
      this.count = 0;
      this.render = -1;    // 前回の描画 tick(戻さない)
      this.interval = 3;
      this.jitterIndex = 0;
      this.jitter.fill(0);
      for (const entry of this.ring) entry.delivered = true;
    }

    /** @returns {object} 次のスナップショットの読み込み先(Protocol.readSnapshot に渡し、成功したら commit する) */
    writable() {
      const entry = this.ring[this.head];
      if (this.count === SIZE && !entry.delivered) this.deliver(entry, true);   // 届けていない Cue は、上書きする前に古いものとして渡す
      return entry.snapshot;
    }

    /**
     * writable() に読み込んだスナップショットを加える。tick が最新以下なら捨てる。nlevel が変わったら古いものを捨てる。
     * @returns {boolean} 加えた
     */
    commit(arrivalMs) {
      const entry = this.ring[this.head];
      const latest = this.latest();
      if (latest && entry.snapshot.nlevel !== latest.snapshot.nlevel) {
        this.flush();
        this.reset();
      } else if (latest && entry.snapshot.tick <= latest.snapshot.tick) {
        return false;
      }
      const previous = this.latest();
      if (previous) this.measure(previous, entry.snapshot.tick, arrivalMs);
      entry.arrival = arrivalMs;
      entry.delivered = entry.snapshot.cues.length === 0;
      this.head = (this.head + 1) % SIZE;
      this.count = Math.min(SIZE, this.count + 1);
      return true;
    }

    /** 受信間隔と到着の揺らぎを記録する */
    measure(previous, tick, arrivalMs) {
      const frames = tick - previous.snapshot.tick;
      this.interval = frames;
      const expected = previous.arrival + frames * 1000 / this.fps;
      this.jitter[this.jitterIndex] = Math.abs(arrivalMs - expected) * this.fps / 1000;
      this.jitterIndex = (this.jitterIndex + 1) % JITTER_SAMPLES;
    }

    /** @returns {number} 今の遅延(フレーム) */
    delay() {
      const base = this.interval >= SLOW_INTERVAL ? SLOW_DELAY : BASE_DELAY;
      let jitter = 0;
      for (let n = 0; n < JITTER_SAMPLES; n++) jitter = Math.max(jitter, this.jitter[n]);   // (フレームごとに配列を作らない)
      return base + Math.min(MAX_EXTRA_DELAY, Math.round(jitter));   // (半フレーム未満の揺らぎは無視)
    }

    entry(n) {   // n = 0 が最も古い
      return this.ring[(this.head - this.count + n + SIZE) % SIZE];
    }

    latest() {
      return this.count ? this.entry(this.count - 1) : null;
    }

    /**
     * @param {number} nowMs
     * @param {object} out - createView() の戻り値
     * @returns {boolean} 描くものがある
     */
    sample(nowMs, out) {
      const latest = this.latest();
      if (!latest) return false;
      const estimated = latest.snapshot.tick + (nowMs - latest.arrival) * this.fps / 1000;
      let render = Math.min(latest.snapshot.tick, estimated - this.delay());
      render = Math.max(render, this.render, this.entry(0).snapshot.tick);
      this.render = render;

      let a = this.entry(0);
      let b = a;
      for (let n = 0; n < this.count; n++) {
        const e = this.entry(n);
        if (e.snapshot.tick <= render) a = e;
        if (e.snapshot.tick >= render) { b = e; break; }
        b = e;
      }
      const sa = a.snapshot;
      const sb = b.snapshot;
      const span = sb.tick - sa.tick;
      const t = (span > 0 && span <= MAX_SPAN) ? (render - sa.tick) / span : 1;
      this.blend(sa, sb, t, render, out);
      this.deliverReached(render);
      return true;
    }

    blend(sa, sb, t, render, out) {
      out.tick = render;
      out.nlevel = sb.nlevel;
      out.lives = sb.lives;
      out.viewport.x = lerp(sa.viewport.x, sb.viewport.x, t);
      out.viewport.y = lerp(sa.viewport.y, sb.viewport.y, t);
      out.viewport.w = lerp(sa.viewport.w, sb.viewport.w, t);

      out.playerCount = sb.playerCount;
      for (let n = 0; n < sb.playerCount; n++) {
        const pb = sb.players[n];
        const p = copyFields(pb, out.players[n] || (out.players[n] = {}));
        for (let m = 0; m < sa.playerCount; m++) {
          const pa = sa.players[m];
          if (pa.slot === pb.slot) {
            if (near(pa.x, pa.y, pb.x, pb.y)) {
              p.x = lerp(pa.x, pb.x, t);
              p.y = lerp(pa.y, pb.y, t);
            }
            break;
          }
        }
      }

      out.entityCount = sb.entityCount;
      let m = 0;
      for (let n = 0; n < sb.entityCount; n++) {
        const eb = sb.entities[n];
        const e = copyFields(eb, out.entities[n] || (out.entities[n] = {}));
        while (m < sa.entityCount && sa.entities[m].id < eb.id) m++;   // (どちらも id 昇順)
        const ea = m < sa.entityCount ? sa.entities[m] : null;
        if (ea && ea.id === eb.id && ea.gen === eb.gen && near(ea.x, ea.y, eb.x, eb.y)) {
          e.x = lerp(ea.x, eb.x, t);
          e.y = lerp(ea.y, eb.y, t);
        }
      }
    }

    /** 描画 tick に達したスナップショットの Cue を渡す */
    deliverReached(render) {
      for (let n = 0; n < this.count; n++) {
        const e = this.entry(n);
        if (e.snapshot.tick > render) break;
        if (!e.delivered) this.deliver(e, render - e.snapshot.tick >= STALE);
      }
    }

    deliver(entry, stale) {
      entry.delivered = true;
      if (!this.options.onCue) return;
      for (const cue of entry.snapshot.cues) this.options.onCue(cue, stale);
    }

    /** まだ届けていない Cue を古いものとしてすべて渡す(レベルの切り替え) */
    flush() {
      for (let n = 0; n < this.count; n++) {
        const e = this.entry(n);
        if (!e.delivered) this.deliver(e, true);
      }
    }
  }

  /** @returns {object} sample の出力先 */
  Interpolator.createView = function() {
    return { tick: 0, nlevel: 0, lives: 0, viewport: { x: 0, y: 0, w: 0 }, players: [], playerCount: 0, entities: [], entityCount: 0 };
  };

  return Interpolator;
});
