'use strict';

/**
 * src/client/js/game/*.js と src/client/js/game/vendor/*.js を結合し、
 * src/client/js/game.js と src/client/js/vendor.js を生成する(旧 Rakefile の置き換え)。
 *
 * 使い方:
 *   node scripts/build-assets.js           生成物を書き換える
 *   node scripts/build-assets.js --check   書き込まずに比較し、古ければ終了コード1
 */

const fs = require('fs');
const path = require('path');

const GAME_DIR = 'src/client/js/game';
const VENDOR_DIR = 'src/client/js/game/vendor';

/**
 * 結合の対象と順序。順序は旧 Rakefile の定義と同じ(依存される側が先)。
 * パスはリポジトリ直下からの相対パス。
 * @type {Array<{ output: string, sources: string[] }>}
 */
const TARGETS = [
  {
    output: 'src/client/js/vendor.js',
    sources: ['stats.js', 'sizzle.js', 'animator.js', 'audio-fx.js', 'state-machine.js']
      .map((name) => `${VENDOR_DIR}/${name}`),
  },
  {
    output: 'src/client/js/game.js',
    sources: ['base.js', 'game.js', 'pubsub.js', 'dom.js', 'key.js', 'math.js']
      .map((name) => `${GAME_DIR}/${name}`),
  },
];

const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');

/**
 * ソースを区切り文字なしで連結する。文字コードの変換を避けるため Buffer のまま扱い、
 * 既存の生成物とバイト単位で一致させる。
 *
 * @param {{ sources: string[] }} target
 * @param {string} rootDir - パスの基準ディレクトリ
 * @returns {Buffer}
 */
function concatSources(target, rootDir) {
  return Buffer.concat(target.sources.map((source) => fs.readFileSync(path.join(rootDir, source))));
}

/**
 * 全ターゲットを生成する。check が true なら書き込まずに比較だけ行う。
 *
 * @param {{ rootDir?: string, check?: boolean, targets?: Array<{ output: string, sources: string[] }> }} [options]
 * @returns {string[]} check のときは生成物が古い(または存在しない)出力パス、それ以外は書き込んだ出力パス
 */
function buildAll(options) {
  const opts = options || {};
  const rootDir = opts.rootDir || DEFAULT_ROOT_DIR;
  const targets = opts.targets || TARGETS;
  const result = [];

  for (const target of targets) {
    const expected = concatSources(target, rootDir);
    const outputPath = path.join(rootDir, target.output);
    if (opts.check) {
      const actual = fs.existsSync(outputPath) ? fs.readFileSync(outputPath) : null;
      if (actual === null || !actual.equals(expected)) result.push(target.output);
    } else {
      fs.writeFileSync(outputPath, expected);
      result.push(target.output);
    }
  }
  return result;
}

/**
 * CLI の本体。
 * @param {string[]} args - process.argv.slice(2)
 * @param {{ rootDir?: string, targets?: Array<{ output: string, sources: string[] }> }} [options]
 *   buildAll に渡す設定(テストで一時ディレクトリを使うため)
 * @returns {number} 終了コード
 */
function main(args, options) {
  // 打ち間違いで書き込みモードになるのを防ぐため、未知の引数はエラーにする
  const unknown = args.filter((arg) => arg !== '--check');
  if (unknown.length > 0) {
    console.error(`Unknown argument: ${unknown.join(' ')}`);
    console.error('Usage: node scripts/build-assets.js [--check]');
    return 1;
  }

  const check = args.includes('--check');
  try {
    const files = buildAll(Object.assign({}, options, { check }));
    if (check) {
      if (files.length > 0) {
        console.error(`Out of date: ${files.join(', ')}`);
        console.error('Run `npm run build:assets` to regenerate.');
        return 1;
      }
      console.log('Generated assets are up to date.');
    } else {
      console.log(`Wrote ${files.join(', ')}`);
    }
    return 0;
  } catch (err) {
    console.error(`build-assets failed: ${err.message}`);
    return 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { TARGETS, concatSources, buildAll, main };
