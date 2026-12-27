import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(name, context, next) {
    if (name === 'noname') return {url:'data:text/javascript,export const game={},get={}',shortCircuit:true};
    return next(name, context);
  },
});
const { SpineRenderer } = await import('../src/animation/SpineRenderer.js');

test('Spine 4.2 cold loading tries installed skin-switch providers, retries failures and shares in-flight work', async () => {
  globalThis.window = { decadeUIPath: '/extension/十周年UI/' };
  const calls = [];
  let allowInternal = false;
  const renderer = {
    async _injectSpineRuntime(version, url) {
      calls.push([version, url]);
      await Promise.resolve();
      return allowInternal && url.includes('千幻聆音');
    },
  };
  const load = () => SpineRenderer.prototype._loadSpineRuntime.call(renderer, '4.2');
  const external = '/extension/十周年UI/../皮肤切换/spine-lib/spine_4_2.js';
  const internal = '/extension/十周年UI/../千幻聆音/skinSwitch/spine-lib/spine_4_2.js';
  assert.deepEqual(await Promise.all([load(), load()]), [false, false]);
  assert.deepEqual(calls, [['4.2', external], ['4.2', internal]]);
  allowInternal = true;
  assert.deepEqual(await Promise.all([load(), load()]), [true, true]);
  assert.deepEqual(calls, [['4.2', external], ['4.2', internal], ['4.2', external], ['4.2', internal]]);
  assert.equal(await load(), true);
  assert.equal(calls.length, 4);
});

test('ordinary spine runtime retains its original bundled script path', async () => {
  const calls = [];
  const renderer = { async _injectSpineRuntime(...args) { calls.push(args); return true; } };
  assert.equal(await SpineRenderer.prototype._loadSpineRuntime.call(renderer, '4.1'), true);
  assert.equal(calls[0][0], '4.1');
  assert.equal(calls[0][1], '/extension/十周年UI/src/libs/spine_4_1.js');
});

test('unselectable overlay stays below health/identity and hand-style QHLY cap stays below dynamic canvas', () => {
  const root = new URL('../', import.meta.url);
  const standard = existsSync(new URL('src/styles/player2.css', root));
  const styles = standard
    ? Array.from({length: 7}, (_, i) => `src/styles/player${i + 1}.css`)
    : ['decade','mobile','ol3d','baby','yjcm','online','codename'].map(x => `modules/${x}/1.5.3/player.css`);
  for (const file of styles) {
    const css = readFileSync(new URL(file, root), 'utf8');
    assert.match(css, /\.player\s*>\s*\.mask\s*\{[^}]*z-index:\s*6;/, file);
    const healthLayer = Number(css.match(/\.player\s*>\s*\.hp-wrap\s*\{[^}]*z-index:\s*(\d+);/)?.[1]);
    const identityLayer = Number(css.match(/#arena > \.player:not\(\.minskin\) > \.identity\s*\{[^}]*z-index:\s*(\d+);/)?.[1]);
    assert.ok(healthLayer > 6 && healthLayer < 12, file + " health above mask, below effects");
    assert.ok(identityLayer > 6 && identityLayer < 12, file + " identity above mask, below effects");
  }
  const mobile = readFileSync(new URL(standard ? 'src/styles/player2.css' : 'modules/mobile/1.5.3/player.css', root), 'utf8');
  assert.match(mobile, /#arena\[data-dynamic-skin-outcrop="on"\]\s*>\s*\.player\.d-skin\s*>\s*\.skinYh/);
  assert.match(mobile, /\.skinYh\s*\{[^}]*z-index:\s*4\s*!important;[^}]*top:\s*calc\(-8% - 0.5px\)\s*!important;/);
});