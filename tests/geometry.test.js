const test = require('node:test');
const assert = require('node:assert/strict');
const { panelBounds } = require('../main/geometry.js');

test('collapsed strip is 240 x 38, centred at the top of the work area', () => {
  assert.deepEqual(panelBounds({ x: 0, y: 0, width: 1920, height: 1040 }, false), { x: 840, y: 0, width: 240, height: 38 });
});

test('a top taskbar pushes the panel below it', () => {
  const b = panelBounds({ x: 0, y: 48, width: 1920, height: 1032 }, false);
  assert.equal(b.y, 48);
});

test('expanded on 1080p fills most of the screen', () => {
  assert.deepEqual(panelBounds({ x: 0, y: 0, width: 1920, height: 1040 }, true), { x: 80, y: 0, width: 1760, height: 894 });
});

test('expanded is capped on very large screens and stays centred', () => {
  const b = panelBounds({ x: 0, y: 0, width: 3840, height: 2100 }, true);
  assert.equal(b.width, 1760);
  assert.equal(b.height, 1000);
  assert.equal(b.x, 1040);
});

test('small screens never exceed the work area', () => {
  const area = { x: 0, y: 0, width: 900, height: 500 };
  const b = panelBounds(area, true);
  assert.ok(b.width <= area.width && b.height <= area.height);
});

test('secondary display offsets are respected', () => {
  const b = panelBounds({ x: -1920, y: 0, width: 1920, height: 1040 }, false);
  assert.equal(b.x, -1920 + 840);
});
