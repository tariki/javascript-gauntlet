'use strict';
/**
 * この PC のネットワークのアドレス。中継サーバー(relay.js)と開発サーバー(scripts/dev-server.js)の
 * 起動時の表示で、LAN の他の PC から使う URL を示すために使う(README の「Playing on a local network」)。
 */

/**
 * @param {object} [interfaces] - os.networkInterfaces() の結果
 * @returns {string[]} 外部に向いた IPv4 アドレス(重複なし、見つけた順)
 */
function lanAddresses(interfaces) {
  const addresses = [];
  for (const list of Object.values(interfaces || {})) {
    for (const item of list || []) {
      const ipv4 = item.family === 'IPv4' || item.family === 4;   // Node.js 18.0–18.3 は数値の 4
      if (ipv4 && !item.internal && addresses.indexOf(item.address) < 0) addresses.push(item.address);
    }
  }
  return addresses;
}

module.exports = { lanAddresses };
