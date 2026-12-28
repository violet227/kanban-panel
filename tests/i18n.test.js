const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../renderer/i18n');
const { exportFileName } = require('../main/exporter');

const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('Chinese and English have the same keys and the same placeholders', () => {
  const zh = I.MESSAGES.zh;
  const en = I.MESSAGES.en;
  const base = (k) => k.replace(/_one$/, '');
  for (const key of Object.keys(zh)) assert.ok(key in en, `missing in en: ${key}`);
  for (const key of Object.keys(en)) assert.ok(base(key) in zh, `unknown key in en: ${key}`);
  for (const key of Object.keys(en)) {
    // a singular form may drop {n}; everything else must match
    const want = placeholders(zh[base(key)]).split(',').filter((p) => !(key.endsWith('_one') && p === 'n')).join(',');
    const got = placeholders(en[key]);
    assert.equal(got, want, `placeholders differ for ${key}`);
  }
});

test('t fills placeholders, picks English singulars and falls back to Chinese', () => {
  I.setLanguage('en');
  assert.equal(I.t('inbox.added', { n: 3 }), 'Inbox: 3 new cards');
  assert.equal(I.t('inbox.added', { n: 1 }), 'Inbox: 1 new card');
  assert.equal(I.t('no.such.key'), 'no.such.key');
  assert.equal(I.locale(), 'en-US');
  assert.deepEqual(I.boardDefaults().columns, ['To do', 'Today', 'Doing', 'Done']);
  I.setLanguage('zh');
  assert.equal(I.t('inbox.added', { n: 1 }), '收件箱：新增 1 张卡片');
  assert.equal(I.boardDefaults().board, '我的看板');
  assert.equal(I.setLanguage('fr'), 'zh');
});

test('export file names are safe on Windows', () => {
  const when = new Date(2026, 11, 18, 9, 5);
  assert.equal(exportFileName('Weekly Overview', when), 'Weekly Overview-20261218-0905.png');
  assert.equal(exportFileName('a/b:c*?"<>|', when), 'a b c-20261218-0905.png');
  assert.equal(exportFileName('  ...  ', when), 'board-20261218-0905.png');
  assert.equal(exportFileName('我的看板.', when), '我的看板-20261218-0905.png');
});
