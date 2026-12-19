import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test, { afterEach } from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';

registerHooks({
  resolve(name, context, next) {
    if (name === 'noname') return { url: 'data:text/javascript,export const lib={config:{}}, game={}, ui={}, get={}, ai={}, _status={}', shortCircuit: true };
    if (name.endsWith('/character/skins/shousha.js')) return { url: 'data:text/javascript,export function applyGroupCapImage(){}', shortCircuit: true };
    return next(name, context);
  },
});

const { lib, game, ui } = await import('noname');
const frames = new Map();
let frameId = 0;
function tick() {
  const callbacks = [...frames.values()];
  frames.clear();
  for (const callback of callbacks) callback();
}

class Element {
  isConnected = true;
  style = { removeProperty(key) { if (key === 'background-image') delete this.backgroundImage; } };
  children = [];
  classes = new Set();
  classList = {
    contains: name => this.classes.has(name),
    add: name => this.classes.add(name),
    remove: (...names) => names.forEach(name => this.classes.delete(name)),
    toggle: (name, on) => on ? this.classes.add(name) : this.classes.delete(name),
  };
  appendChild(child) { child.parentNode = this; this.children.push(child); }
  querySelector(selector) { return this.children.find(node => selector.endsWith('.' + node.className)); }
  getBoundingClientRect() { return this.rect || { left: 150, top: 200, width: 120, height: 180 }; }
  remove() { this.parentNode = null; this.isConnected = false; }
}

Object.assign(globalThis, {
  window: globalThis, self: globalThis, HTMLElement: Element, Element,
  document: { body: new Element(), querySelector() {}, createElement: () => new Element() },
  decadeUI: { config: {}, CUR_DYNAMIC: 0 }, innerWidth: 1000, innerHeight: 900,
  getComputedStyle: () => ({ zoom: String(game.documentZoom || 1), opacity: '1' }),
  requestAnimationFrame(callback) { frames.set(frameId, callback); return frameId++; },
  cancelAnimationFrame(id) { frames.delete(id); },
});
const { SpineRenderer, SpineNode } = await import('../src/animation/SpineRenderer.js');
const { getSharedDynamicRenderer, refreshSharedDynamicZoomCompatibility } = await import('../src/animation/SharedDynamicPlayer.js');
const { playerPlayDynamic, playerStopDynamic } = await import('../src/overrides/player/dynamic-skin.js');
const shared = getSharedDynamicRenderer();
// 保留真实容器、节点与布局循环，仅跳过资源加载和 WebGL 绘制。
shared.upperRenderer = Object.assign(Object.create(SpineRenderer.prototype), {
  containers: [], canvas: new Element(), start() {}, _setupAnimation() {},
  async loadSpineAssets() { return true; },
  async createSpineNode() { return new SpineNode({}, null, {}, {}); },
});

function createPlayer() {
  const player = new Element();
  player.classList.add('player');
  return Object.assign(player, { doubleAvatar: true, playDynamic: playerPlayDynamic, stopDynamic: playerStopDynamic });
}

afterEach(() => {
  for (const state of shared.activeStates) state.api.destroy();
  shared.upperRenderer.canvas = new Element();
  ui.arena = undefined;
  game.documentZoom = 1;
  lib.config.extension_十周年UI_dynamicSkinZoomCompat = false;
});

test('停止主将只清除主将背景，停止最后一槽释放容器、旧接口与布局帧', async () => {
  const player = createPlayer();
  player.classList.add('unseen');
  player.playDynamic({ name: 'main', beijing: { name: 'bg' }, background: 'main.png' });
  player.playDynamic({ name: 'other', background: 'other.png' }, true);
  await flush();
  const state = shared.playerStates.get(player);
  assert.equal(state.background1.visible, false);
  assert.equal(state.avatar1.visible, false);
  assert.equal(state.avatar2.visible, true);
  player.stopDynamic(true, false);
  assert.equal(player.dynamic.primary, null);
  assert.equal(player.dynamic.deputy.name, 'other');
  assert.equal(player.classList.contains('d-skin'), false);
  assert.equal(player.classList.contains('d-skin2'), true);
  assert.equal(player.$dynamicWrap.querySelector('.primary-bg').style.backgroundImage, undefined);
  assert.match(player.$dynamicWrap.querySelector('.deputy-bg').style.backgroundImage, /other.png/);
  assert.equal(decadeUI.CUR_DYNAMIC, 1);
  player.stopDynamic();
  player.remove();
  assert.equal(frames.size, 0);
  assert.equal(shared.activeStates.size, 0);
  assert.equal(shared.legacyStates.size, 0);
  assert.equal(shared.playerStates.has(player), false);
  assert.equal(shared.upperRenderer.containers.length, 0);
  assert.equal(player.dynamic, null);
  assert.equal(decadeUI.CUR_DYNAMIC, 0);
});

test('原位换肤、双槽同时停止与重新播放互不干扰', async () => {
  const player = createPlayer();
  player.playDynamic('first');
  const old = player.dynamic;
  player.playDynamic('second');
  assert.equal(player.dynamic, old);
  player.playDynamic('deputy', true);
  player.stopDynamic(true, true);
  assert.equal(player.dynamic, null);
  player.playDynamic('replay');
  old.destroy();
  await flush();
  assert.equal(player.dynamic.primary.name, 'replay');
  assert.equal(shared.upperRenderer.containers.length, 7);
  assert.equal(decadeUI.CUR_DYNAMIC, 1);
});

test('预览可先播放再挂载，移除时回收，旧句柄不会销毁新预览', () => {
  const preview = new Element();
  preview.isConnected = false;
  const old = shared.playDynamicTo(preview, 'first');
  tick();
  assert.equal(shared.activeStates.size, 1);
  preview.isConnected = true;
  tick();
  preview.remove();
  tick();
  assert.equal(shared.activeStates.size, 0);
  preview.isConnected = true;
  const current = shared.playDynamicTo(preview, 'second');
  old.destroy();
  assert.equal(shared.activeStates.size, 1);
  current.stop();
  assert.equal(frames.size, 0);
});

test('125% 缩放下切换兼容模式时，容器和骨骼同步切换坐标单位', async () => {
  game.documentZoom = 1.25;
  ui.arena = Object.assign(new Element(), { clientWidth: 800, clientHeight: 720, rect: { left: 25, top: 15, width: 1000, height: 900 } });
  const canvas = Object.assign(shared.upperRenderer.canvas, { clientWidth: 800, clientHeight: 720, rect: { left: 0, top: 0, width: 1000, height: 900 } });
  ui.arena.appendChild(canvas);
  const player = createPlayer();
  player.playDynamic('zoom');
  await flush();
  tick();
  const state = shared.playerStates.get(player);
  const node = state.records.primary.nodes[0];
  assert.deepEqual([state.rect.left, state.rect.width, node._baseScale], [150, 120, 1.25]);
  lib.config.extension_十周年UI_dynamicSkinZoomCompat = true;
  refreshSharedDynamicZoomCompatibility();
  assert.deepEqual([state.rect.left, state.rect.width, node._baseScale], [120, 96, 1]);
  // 皮肤切换已将 DOMRect 除以 documentZoom，窗口尺寸仍是视觉像素。
  ui.arena.rect = { left: 20, top: 12, width: 800, height: 720 };
  canvas.rect = { left: 0, top: 0, width: 800, height: 720 };
  player.$dynamicWrap.rect = { left: 120, top: 160, width: 96, height: 144 };
  tick();
  assert.deepEqual([canvas.style.left, canvas.style.width, state.rect.left, state.rect.width], ['-20px', '800px', 120, 96]);
});

test('动皮与背景各自传递版本和格式，兼容旧版 alpha 与 filpX 字段', async t => {
  const load = t.mock.method(shared.upperRenderer, 'loadSpineAssets');
  const player = createPlayer();
  player.playDynamic({
    name: 'hero', version: '3.8', alpha: 0.5, filpX: true,
    beijing: { name: 'bg', version: '4.0', json: true },
  });
  await flush();
  const calls = load.mock.calls.map(({ arguments: [, format, version] }) => [format, version]);
  assert.deepEqual(calls.sort(), [['json', '4.0'], ['skel', '3.8']]);
  const { avatar1 } = shared.playerStates.get(player);
  assert.equal(avatar1.spineNodes[0].opacity, 0.5);
  assert.equal(avatar1.spineNodes[0].flipX, true);
});

test('动皮和动态背景分别读取预乘标记与透明度，不把 alpha:false 当成隐藏', async t => {
  // 保留真实 SpineNode 的混合状态，仅跳过资源和 WebGL 初始化。
  t.mock.method(shared.upperRenderer, 'createSpineNode', async (_name, meta) => new SpineNode({}, null, {}, meta));
  const variants = [
    [{ alpha: false }, { alpha: true }, [[1, false], [1, true]]],
    [{ alpha: true }, { alpha: false }, [[1, true], [1, false]]],
    [{ alpha: 0.4 }, { alpha: 0 }, [[0.4, false], [0, false]]],
    [{ alpha: 0 }, { alpha: 0.6 }, [[0, false], [0.6, false]]],
    [{ alpha: true, opacity: 0.3 }, { alpha: false, opacity: 0.6 }, [[0.3, true], [0.6, false]]],
    [{ alpha: 0.4, opacity: 0 }, { alpha: 0.6, opacity: 1 }, [[0, false], [1, false]]],
  ];
  for (const [foreground, background, expected] of variants) {
    const player = createPlayer();
    player.playDynamic({ name: 'hero', ...foreground, beijing: { name: 'bg', ...background } });
    await flush();
    const { avatar1, background1 } = shared.playerStates.get(player);
    const properties = node => [node.opacity, node.premultipliedAlpha];
    assert.deepEqual([properties(avatar1.spineNodes[0]), properties(background1.spineNodes[0])], expected);
    player.stopDynamic();
  }
});
