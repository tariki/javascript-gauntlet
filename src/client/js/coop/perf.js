/**
 * Coop.Perf: ?perf=1 のときだけ使う性能の集計(docs/architecture.md の「フレームレート・応答時間」と「計測の置き場所」)。
 * 1分ごとに集計をコンソールへ出す。値は使い回しの型付き配列に貯め、計測中もゴミを作らない(集計の出力時を除く)。
 */
(function(root, factory) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports)
    module.exports = factory(require('./config.js'));
  else
    (root.Coop = root.Coop || {}).Perf = factory(root.Coop.config);
})(this, function(config) {
  'use strict';

  const MAX_SAMPLES = 16384;  // 1分間の rAF(60Hz で3600回、144Hz で8640回)。超えた分は分位・最大値に入れない(描画回数は別に数える)
  const INPUT_SAMPLES = 100;  // 入力反映の遅延は100回分(性能要件)
  const SEQ_COUNT = 256;      // INPUT の seq は u8

  /** @returns {number} 0〜count-1 の値の p(0〜1)分位(昇順に並べ替える。count が 0 なら null) */
  function percentile(values, count, p) {
    if (count === 0) return null;
    const sorted = Array.prototype.slice.call(values, 0, count).sort((a, b) => a - b);
    return sorted[Math.min(count - 1, Math.ceil(p * count) - 1)];
  }

  const round = (v) => (v === null ? null : Math.round(v * 100) / 100);

  class Samples {
    constructor(size) { this.values = new Float64Array(size); this.count = 0; this.max = 0; this.total = 0; }
    add(v) {
      if (this.count >= this.values.length) return;   // (いっぱい: 分位・最大値・平均がずれないよう、全部捨てる)
      this.values[this.count++] = v;
      if (v > this.max) this.max = v;
      this.total += v;
    }
    reset() { this.count = 0; this.max = 0; this.total = 0; }
    p(q) { return percentile(this.values, this.count, q); }
    average() { return this.count ? this.total / this.count : null; }
  }

  class Perf {
    /**
     * @param {{ now: function(): number, log: function(object) }} options - now: ミリ秒の時計、log: 集計の出力先
     */
    constructor(options) {
      this.now = options.now;
      this.log = options.log;
      this.frames = new Samples(MAX_SAMPLES);     // rAF ごとの処理時間(0回以上の update の合計 + draw 1回)
      this.snapshots = new Samples(MAX_SAMPLES);  // スナップショットの生成(抽出 + エンコード)
      this.inputs = new Samples(INPUT_SAMPLES);   // 入力反映の遅延(ゲスト)
      this.rtts = new Samples(MAX_SAMPLES);       // ホストまでの往復遅延(ゲスト。perf_ping)
      this.byUpdates = [];                        // update の回数 → { count, total }(rAF の処理時間の内訳)
      this.sentAt = new Float64Array(SEQ_COUNT);  // seq → 送信時刻
      this.waiting = new Uint8Array(SEQ_COUNT);   // seq → まだ画面に反映されていない
      this.updates = 0;
      this.draws = 0;
      this.start = this.now();
    }

    /** rAF ごと(Game.Runner の onstats) */
    frame(updateMs, drawMs, updates) {
      const ms = updateMs + drawMs;
      this.frames.add(ms);
      this.draws++;
      this.updates += updates;
      const item = this.byUpdates[updates] || (this.byUpdates[updates] = { count: 0, total: 0 });
      item.count++;
      item.total += ms;
    }

    snapshot(ms) { this.snapshots.add(ms); }

    rtt(ms) { this.rtts.add(ms); }

    /** ゲストが INPUT を送った */
    inputSent(seq) {
      this.sentAt[seq] = this.now();
      this.waiting[seq] = 1;
    }

    /**
     * ゲストが描画したスナップショットの自分の ackSeq。追いついた seq(剰余比較)の遅延を記録する。
     * 描画時刻はそのスナップショットが補間の描画時刻に達したときなので、補間の遅延も含まれる。
     */
    inputShown(ackSeq) {
      const now = this.now();
      for (let seq = 0; seq < SEQ_COUNT; seq++) {
        if (this.waiting[seq] && ((ackSeq - seq) & 0xFF) < 128) {
          this.waiting[seq] = 0;
          this.inputs.add(now - this.sentAt[seq]);
        }
      }
    }

    /** 1分(config.NET.PERF_REPORT_MS)ごとに集計を出してやり直す */
    tick() {
      const now = this.now();
      if (now - this.start < config.NET.PERF_REPORT_MS) return;
      this.log(this.report(now));
      this.reset(now);
    }

    /** @returns {object} 集計(ミリ秒。描画回数・update 回数は1秒あたりの平均) */
    report(now) {
      const seconds = ((now === undefined ? this.now() : now) - this.start) / 1000;
      const byUpdates = {};
      this.byUpdates.forEach((item, n) => { if (item && item.count) byUpdates[n] = { count: item.count, average: round(item.total / item.count) }; });
      return {
        seconds: round(seconds),
        drawsPerSecond: round(seconds > 0 ? this.draws / seconds : 0),
        updatesPerSecond: round(seconds > 0 ? this.updates / seconds : 0),
        frameP95: round(this.frames.p(0.95)),
        frameMax: round(this.frames.count ? this.frames.max : null),
        byUpdates,
        snapshotAverage: round(this.snapshots.average()),
        snapshotMax: round(this.snapshots.count ? this.snapshots.max : null),
        inputCount: this.inputs.count,
        inputP95: round(this.inputs.p(0.95)),
        inputMax: round(this.inputs.count ? this.inputs.max : null),
        rttMedian: round(this.rtts.p(0.5)),
      };
    }

    reset(now) {
      this.frames.reset();
      this.snapshots.reset();
      this.rtts.reset();
      this.updates = 0;
      this.draws = 0;
      this.byUpdates.length = 0;
      if (this.inputs.count >= INPUT_SAMPLES) this.inputs.reset();   // (入力反映は100回分を集める。足りなければ次の1分に持ち越す)
      this.start = now;
    }
  }

  Perf.percentile = percentile;
  return Perf;
});
