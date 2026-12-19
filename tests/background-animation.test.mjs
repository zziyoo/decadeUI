import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({
  resolve(name, context, next) {
    if (name === 'noname') return { url: 'data:text/javascript,export const game={}, get={}, lib={}', shortCircuit: true };
    return next(name, context);
  },
});
const { SpineRenderer, SpineNode } = await import('../src/animation/SpineRenderer.js');
const { createDynamicBackgroundController, dynamicBackgroundAssets } = await import('../src/animation/backgroundAnimation.js');
const { LayaSkInstance } = await import('../src/animation/LayaSkPlayer.js');

class HTMLCanvasElement extends EventTarget {
  style = {};
  getBoundingClientRect() { return { width: innerWidth, height: innerHeight }; }
}
const events = new EventTarget();
Object.assign(globalThis, {
  window: globalThis, HTMLElement: class {}, HTMLCanvasElement,
  document: { body: { appendChild() {} }, createElement: () => new HTMLCanvasElement(), getElementById: () => null },
  documentZoom: 1, devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720,
  addEventListener: events.addEventListener.bind(events), requestAnimationFrame() {},
  decadeUIPath: 'extension/十周年UI/',
});

test('独立背景画布按各层版本加载，缩放后保留顺序，停止时清理在途节点', async t => {
  dynamicBackgroundAssets.test = {
    name: '人物/主体', version: '4.0', skelType: 'json', scale: 1.5,
    beijing: { name: '人物/背景', version: '3.6', action: 'bg' },
  };
  const controller = createDynamicBackgroundController();
  // 仅替换 WebGL 和资源读取，使用真实容器、节点与动作选择逻辑。
  t.mock.method(SpineRenderer.prototype, '_initWebGL', () => {});
  const load = t.mock.method(SpineRenderer.prototype, 'loadSpineAssets', async () => true);
  const nodes = [];
  t.mock.method(SpineRenderer.prototype, 'createSpineNode', async (name, meta) => {
    const skeleton = { name, data: { animations: [{ name: 'idle' }, { name: 'other' }] } };
    const state = {
      setAnimation(track, action, loop) { this.played = [action, loop]; },
      clearListeners() {}, clearTracks() {},
    };
    const node = new SpineNode(skeleton, state, {}, meta);
    nodes.push(node);
    return node;
  });

  await controller.play('test');
  assert.equal(controller.canvas.style.zIndex, '-1');
  assert.deepEqual(load.mock.calls.map(call => call.arguments), [
    ['extension/十周年UI/assets/dynamic/人物/背景', 'skel', '3.6'],
    ['extension/十周年UI/assets/dynamic/人物/主体', 'json', '4.0'],
  ]);
  assert.deepEqual(controller.current.map(node => node.version), ['3.6', '4.0']);
  assert.deepEqual(controller.current.map(node => node.state.played), [['bg', true], ['idle', true]]);
  globalThis.lib = { device: 'android' };
  globalThis.innerWidth = 640;
  events.dispatchEvent(new Event('resize'));
  assert.equal(nodes[1]._containerRect.width, 640);
  assert.equal(nodes[1].scale, 1.5 * 0.4);
  controller.stop();
  assert.ok(nodes.every(node => node.destroyed));

  // 骨骼已创建，挂载前切换到“关闭”。
  const renderer = controller.getAnimation().renderer;
  const create = renderer.createSpineNode.bind(renderer);
  renderer.createSpineNode = async (...args) => {
    const node = await create(...args);
    controller.stopSpineAll();
    return node;
  };
  await controller.play('test');
  assert.equal(nodes.length, 3);
  assert.ok(nodes[2].destroyed);
  assert.equal(controller.current.length, 0);
  assert.equal(renderer.running, false);
});

// 模拟 Laya 的带 caller、附加参数和一次性监听器的 STOPPED 事件。
class Armature {
  actions = [];
  listeners = new Map();
  scale() {}
  getAnimNum() { return 2; }
  play(action, loop) { this.actions.push([action, loop]); }
  once(event, caller, callback, args) { this.listeners.set(callback, () => callback.apply(caller, args)); }
  off(event, caller, callback) { this.listeners.delete(callback); }
  stopped() {
    for (const [callback, invoke] of [...this.listeners]) {
      this.listeners.delete(callback);
      invoke();
    }
  }
}
window.Laya = { Event: { COMPLETE: 'complete', ERROR: 'error', STOPPED: 'stopped' }, stage: { addChild() {} } };
function createSk(options) {
  const armature = new Armature();
  const templet = {
    on(event, caller, callback) { this[event] = callback.bind(caller); },
    off() {}, loadAni() {}, buildArmature: () => armature,
  };
  const instance = new LayaSkInstance({ records: new Map(), runtime: window.Laya, stage: window.Laya.stage }, 'test', { ...options, templet });
  templet.complete();
  return { instance, armature };
}

test('SK 指定名称或索引只播放一次，keepOnly 控制结束帧保留', () => {
  for (const action of ['B', 0, '1']) {
    for (const keepOnly of [true, false]) {
      const { instance, armature } = createSk({ action, keepOnly });
      armature.stopped();
      assert.deepEqual(armature.actions, [[action === '1' ? 1 : action, false]]);
      assert.equal(instance.destroyed, !keepOnly);
    }
  }
});

test('SK 默认顺序播放，切换为指定动作时解除旧的结束监听器', () => {
  const { instance, armature } = createSk({});
  armature.stopped();
  instance.play('B', true);
  armature.stopped();
  assert.deepEqual(armature.actions, [[0, false], [1, false], ['B', true]]);
  assert.equal(instance.destroyed, false);
});

test('加载期间关闭 SK 预览后，ready 正常结束并清除记录', async () => {
  const player = { records: new Map(), runtime: window.Laya, stage: window.Laya.stage };
  const templet = { on() {}, off() {}, loadAni() {} };
  const instance = new LayaSkInstance(player, 'test', { templet });
  player.records.set(instance.id, instance);
  instance.destroy();
  assert.equal(await instance.ready, null);
  assert.equal(player.records.size, 0);
});
