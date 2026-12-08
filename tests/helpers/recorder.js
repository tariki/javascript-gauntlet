'use strict';

/** 呼ばれた値を記録し、条件に合う値を待てるコールバック */
function recorder() {
  const values = [];
  const waiters = [];
  const fn = (value) => {
    values.push(value);
    for (const w of waiters.slice()) {
      if (w.match(value)) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(value);
      }
    }
  };
  fn.values = values;
  fn.last = () => values[values.length - 1];
  fn.wait = (match, timeoutMs) => {
    const m = match || (() => true);
    const found = values.find(m);
    if (found !== undefined) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const w = { match: m, resolve: (v) => { clearTimeout(timer); resolve(v); } };
      const timer = setTimeout(() => {
        waiters.splice(waiters.indexOf(w), 1);
        reject(new Error('timeout'));
      }, timeoutMs || 2000);
      waiters.push(w);
    });
  };
  return fn;
}

module.exports = { recorder };
