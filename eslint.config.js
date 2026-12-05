'use strict';

// 設定の内容は docs/architecture.md の「モジュール形式」の例を正とする
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  // 既存コード・生成物・依存は検査しない(`npx eslint .` で既存コードを検査しないため)
  { ignores: ['src/client/js/gauntlet.js', 'src/client/js/game/**', 'src/client/js/game.js',
              'src/client/js/vendor.js', 'node_modules/**', 'coverage/**'] },
  js.configs.recommended,
  // 機械的に検査できる規約(書式はレビューで確認する。開発ガイドラインの「フォーマット」)
  { rules: { 'no-var': 'error', 'prefer-const': 'error',
             eqeqeq: ['error', 'always', { null: 'ignore' }] } },
  { files: ['src/client/js/coop/**/*.js'],
    languageOptions: { ecmaVersion: 2017, sourceType: 'script',
      globals: { ...globals.browser, module: 'readonly', require: 'readonly' } } },
  { files: ['src/server/**/*.js', 'scripts/**/*.js', 'tests/**/*.js'],
    languageOptions: { ecmaVersion: 2017, sourceType: 'commonjs', globals: globals.node } },
  { files: ['eslint.config.js'],   // 設定ファイル自体はオブジェクトのスプレッド(ES2018)を使うため別扱い
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: globals.node } },
];
