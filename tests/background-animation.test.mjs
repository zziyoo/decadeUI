import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({
  resolve(name, context, next) {
    if (name === 'noname') return { url: 'data:text/javascript,export const game={}, get={}, lib={}, _status={}', shortCircuit: true };
    return next(name, context);
  },
});
const { SpineRenderer, SpineNode } = await import('../src/animation/SpineRenderer.js');
const { createDynamicBackgroundController, dynamicBackgroundAssets } = await import('../src/animation/backgroundAnimation.js');
const { LayaSkInstance } = await import('../src/animation/LayaSkPlayer.js');

class HTMLCanvasElement extends EventTarget {
  classList = { add() {} };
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
  getAniNameByIndex(i) { return ['A', 'B'][i]; }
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

const { game, _status } = await import('noname');
function pauseFixture(t) {
  const player = { records: new Map(), runtime: window.Laya, stage: window.Laya.stage };
  _status.paused2 = false;
  game.pause2 = () => { _status.paused2 = true; };
  game.resume2 = () => { _status.paused2 = false; };
  t.mock.method(console, 'error', () => {});
  t.after(() => {
    for (const instance of player.records.values()) instance.destroy();
    _status.paused2 = false;
  });
  const play = (options = {}, overrides = {}) => {
    const templet = {
      on(name, owner, fn) { this[name] = fn.bind(owner); }, off() {},
      buildArmature: () => new Armature(), loadAni() { this.complete(); }, ...overrides,
    };
    return new LayaSkInstance(player, 'test', { pause: true, templet, ...options });
  };
  return { play, player };
}

test('SK 同步加载异常、播放异常均结束 ready 并恢复对局', async t => {
  const { play } = pauseFixture(t);
  for (const overrides of [
    { loadAni() { throw Error('load'); } },
    { buildArmature() { return Object.assign(new Armature(), { play() { throw Error('play'); } }); } },
  ]) {
    const h = play({ onError() { throw Error('callback'); } }, overrides);
    assert.equal(_status.paused2, false);
    assert.equal(await h.ready, null);
  }
});

test('SK 无效动作和序列不等待永远不会触发的 STOPPED', async t => {
  const { play } = pauseFixture(t);
  for (const options of [{action:'bad'}, {action:2}, {action:-1}, {beginIndex:2}, {endIndex:3}, {beginIndex:1,endIndex:1}]) {
    const h = play(options);
    assert.equal(_status.paused2, false);
    assert.equal(await h.ready, null);
  }
});

test('SK 只释放自己的暂停，最后一个实例退出才恢复', t => {
  const { play } = pauseFixture(t);
  const a = play(), b = play();
  a.destroy();
  const mid = _status.paused2;
  b.end();
  assert.deepEqual([mid, _status.paused2], [true, false]);
  _status.paused2 = true;
  play().end();
  assert.equal(_status.paused2, true);
});

test('SK 缺少加载或结束事件时自动收尾，保留末帧不会卡住对局', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { play } = pauseFixture(t);
  const pending = play({}, {loadAni() {}});
  t.mock.timers.tick(60000);
  assert.equal(_status.paused2, false);
  assert.equal(await pending.ready, null);
  const playing = play({action:0});
  t.mock.timers.tick(60000);
  assert.equal(playing.destroyed, true);
  assert.equal(_status.paused2, false);
  const keep = play({action:'B', keepOnly:true});
  keep.armature.stopped();
  assert.equal(keep.destroyed, false);
  assert.equal(_status.paused2, false);
  keep.destroy();
});

test('SK 自定义模板解绑抛错也不会留下记录或中断其他实例清理', async t => {
  const { play, player } = pauseFixture(t);
  t.mock.method(console, 'warn', () => {});
  const instance = play({ initPlay: false }, { off() { throw Error('unbind'); } });
  instance.end();
  assert.equal(player.records.size, 0);
  assert.equal(_status.paused2, false);
});

test('SK 在联机模式不改变暂停状态', t => {
  const { play } = pauseFixture(t);
  _status.connectMode = true;
  t.after(() => { _status.connectMode = false; });
  const instance = play();
  assert.equal(_status.paused2, false);
  instance.destroy();
});
