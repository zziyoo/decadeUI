import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { runInThisContext } from 'node:vm';

// 使用仓库自带的 3.6、3.8 运行时、骨骼和图集，仅替换游戏环境与 WebGL。
const file = path => new URL('../' + path, import.meta.url);
registerHooks({
  resolve(name, context, next) {
    if (name === 'noname') return { url: 'data:text/javascript,export const game={}, get={}', shortCircuit: true };
    return next(name, context);
  },
});
const { game } = await import('noname');
game.promises = {
  checkFile: path => Number(existsSync(file(path))),
  readFile: path => readFileSync(file(path)),
};
const { SpineRenderer, SpineNode } = await import('../src/animation/SpineRenderer.js');
const spine = runInThisContext(readFileSync(file('src/libs/spine.js'), 'utf8') + '\nspine;');
class WebGL2RenderingContext {
  NO_ERROR = 0;
  isContextLost() { return false; }
  getError() { return 0; }
  viewport() {}
  clearColor() {}
  colorMask() {}
  stencilMask() {}
  clear() {}
  disable() {}
}
class HTMLCanvasElement {
  classList = { add() {} };
  getContext() { return new WebGL2RenderingContext(); }
  addEventListener() {}
}
Object.assign(globalThis, {
  window: globalThis, self: globalThis, HTMLElement: class {}, tl_spine_36: spine, HTMLCanvasElement, WebGL2RenderingContext,
  innerWidth: 1280, innerHeight: 720, documentZoom: 1, devicePixelRatio: 1,
  addEventListener() {}, requestAnimationFrame() {},
});

const loseHp = 'assets/animation/effect_loseHp';
const xianding = 'assets/animation/effect_xianding';

function createRenderer() {
  const renderer = new SpineRenderer(new HTMLCanvasElement());
  renderer._renderNode = () => {};
  const loaded = [], disposed = [];
  const manager = {
    assets: {},
    get(path) { return this.assets[path]; },
    loadText(path, done) { done(path, this.assets[path] = readFileSync(file(path), 'utf8')); },
    loadBinary(path, done, error) {
      if (!existsSync(file(path))) return error(path);
      done(path, this.assets[path] = new Uint8Array(readFileSync(file(path))));
    },
    loadTexture(path, done) {
      loaded.push(path);
      const texture = new spine.FakeTexture({ width: 1024, height: 2048 });
      texture.dispose = () => disposed.push(path);
      queueMicrotask(() => done(path, this.assets[path] = texture));
    },
  };
  renderer.spineComponents['3.6'] = { assetManager: manager };
  return { renderer, manager, loaded, disposed };
}

test('一次性动画播完自动停止后重启，首帧不计入空闲时间', async () => {
  const { renderer } = createRenderer();
  await renderer.loadSpineAssets(loseHp);
  const container = renderer.createContainer();
  async function play() {
    const node = await renderer.createSpineNode(loseHp);
    renderer._setupAnimation(node, { loop: false });
    container.addChild(node);
    renderer.start();
    return node;
  }
  const first = await play();
  for (let t = 100; t < 4000 && renderer.running; t += 16) renderer.render(t);
  assert.ok(first.completed);
  assert.equal(renderer.running, false);
  const second = await play();
  renderer.render(6500);
  renderer.start();
  renderer.render(6516);
  assert.equal(second.completed, false);
  assert.equal(second.state.tracks[0].trackTime, 0.016);
});

test('预载或自动回退到 JSON 后，按实际格式和版本创建节点，未挂载也可销毁', async () => {
  for (const type of ['json', 'skel']) {
    const { renderer, disposed } = createRenderer();
    assert.ok(await renderer.loadSpineAssets(xianding, type));
    const node = await renderer.createSpineNode(xianding, { skelType: 'skel', version: '4.0' });
    assert.equal(node.meta.skelType, 'json');
    assert.equal(node.version, '3.6');
    node.destroy();
    node.destroy();
    assert.deepEqual(disposed, [xianding + '.png']);
    assert.equal(renderer.loadedAssets[xianding], undefined);
  }
});

test('并发请求和多页图集共享纹理，销毁容器只减少一次节点引用', async () => {
  const { renderer, manager, loaded, disposed } = createRenderer();
  const alias = 'assets/animation/alias';
  const loadText = manager.loadText.bind(manager);
  manager.loadText = function (path, done) {
    if (path === alias + '.atlas') return done(path, this.assets[path] = 'effect_loseHp.png\n\nother.png\n');
    loadText(path, done);
  };
  manager.loadBinary = (path, done) => {
    manager.assets[path] = new Uint8Array(readFileSync(file(loseHp + '.skel')));
    done(path, manager.assets[path]);
  };
  const load = name => renderer.loadSpineAssets(name, 'skel', '3.6.38');
  assert.deepEqual(await Promise.all([load(loseHp), load(loseHp), load(alias)]), [true, true, true]);
  assert.deepEqual(loaded, [loseHp + '.png', 'assets/animation/other.png']);
  const container = renderer.createContainer();
  container.addChild(await renderer.createSpineNode(loseHp));
  const pending = await renderer.createSpineNode(loseHp);
  renderer.destroyContainer(container);
  assert.equal(renderer._assetRefCount[loseHp], 1);
  pending.destroy();
  assert.deepEqual(disposed, []);
  // 另一个图集尚未被节点消费，模拟超时后的 LRU 驱逐。
  renderer._pendingAssetsTime.set(alias, 0);
  renderer._maxLoadedAssets = 0;
  renderer._evictOldestAssets();
  assert.deepEqual(disposed, loaded);
  assert.deepEqual(Object.keys(manager.assets), []);
});

test('多页图集部分加载失败时回收已加载的页，重试可正常播放', async () => {
  const { renderer, manager, disposed } = createRenderer();
  const { loadText, loadTexture } = manager;
  manager.loadText = function (path, done) {
    if (path.endsWith('.atlas')) return done(path, this.assets[path] = 'effect_xianding.png\n\nmissing.png');
    loadText.call(this, path, done);
  };
  manager.loadTexture = function (path, done, error) {
    if (path.endsWith('missing.png')) return error(path);
    loadTexture.call(this, path, done, error);
  };
  assert.equal(await renderer.loadSpineAssets(xianding, 'json'), false);
  assert.deepEqual(disposed, [xianding + '.png']);
  assert.deepEqual(Object.keys(manager.assets), []);
  Object.assign(manager, { loadText, loadTexture });
  assert.ok(await renderer.loadSpineAssets(xianding, 'skel', '3.6'));
  const node = await renderer.createSpineNode(xianding);
  assert.equal(node.meta.skelType, 'json');
  node.destroy();
  assert.equal(disposed.length, 2);
});

test('Spine 3.8 镜像保留原有缩放幅度，透明度写入骨骼颜色', () => {
  const { renderer } = createRenderer();
  const spine38 = runInThisContext(readFileSync(file('src/libs/spine_3_8.js'), 'utf8') + '\nspine3_8;');
  const data = new spine38.SkeletonData();
  data.bones.push(new spine38.BoneData(0, 'root', null));
  const skeleton = new spine38.Skeleton(data);
  skeleton.scaleX = 2;
  skeleton.scaleY = 3;
  const node = new SpineNode(skeleton, null, { size: { x: 50, y: 50 } }, { version: '3.8', mirror: true });
  renderer.createContainer({ alpha: 0.5 }).addChild(node);
  renderer.render(0);
  assert.deepEqual([skeleton.scaleX, skeleton.scaleY, skeleton.color.a], [-2, 3, 0.5]);
  assert.equal(skeleton.bones[0].a, -2);
  node.flipX = false;
  node.flipY = true;
  renderer.render(16);
  assert.deepEqual([skeleton.scaleX, skeleton.scaleY], [2, -3]);
  assert.ok(skeleton.bones[0].d < 0);
});

test('4.0 同名页分别由各自图集持有，释放后不留别名且只销毁一次', async () => {
  const { renderer, manager } = createRenderer();
  const spine40 = runInThisContext(readFileSync(file('src/libs/spine_4_0_64.js'), 'utf8') + '\nspine_4;');
  renderer.spineComponents['4.0'] = { assetManager: manager };
  const disposed = [];
  manager.loadText = (path, done) => done(path, manager.assets[path] = '{}');
  manager.loadTextureAtlas = (path, done) => {
    const atlas = new spine40.TextureAtlas('shared.png\nsize: 8,8\n');
    const texture = { dispose() { disposed.push(path); } };
    atlas.pages[0].texture = texture;
    manager.assets['dir/shared.png'] = texture;
    done(path, manager.assets[path] = atlas);
  };
  await Promise.all(['dir/a', 'dir/b'].map(name => renderer.loadSpineAssets(name, 'json', '4.0')));
  renderer._disposeAssetTextures('dir/a');
  assert.deepEqual(disposed, ['dir/a.atlas']);
  assert.ok(manager.get('dir/b.atlas').pages[0].texture);
  renderer._disposeAssetTextures('dir/b');
  assert.deepEqual(disposed, ['dir/a.atlas', 'dir/b.atlas']);
  assert.deepEqual(Object.keys(manager.assets), []);
});

test('WebGL1 环境缺少 WebGL2 构造函数时仍可创建渲染器', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'WebGL2RenderingContext');
  const gl = {};
  class WebGL1Canvas extends HTMLCanvasElement {
    getContext(type) { return type === 'webgl' ? gl : null; }
  }
  try {
    delete globalThis.WebGL2RenderingContext;
    const renderer = new SpineRenderer(new WebGL1Canvas());
    assert.equal(renderer.gl, gl);
    assert.ok(!renderer.gl.isWebgl2);
  } finally {
    Object.defineProperty(globalThis, 'WebGL2RenderingContext', descriptor);
  }
  assert.equal(createRenderer().renderer.gl.isWebgl2, true);
});

test('循环次数仅由主轨末段消耗，队列前导动作不终止节点，保留两种回调', async () => {
  const { renderer } = createRenderer();
  await renderer.loadSpineAssets(loseHp);
  const end = [], complete = [];
  const meta = {
    loop: true, loopCount: 2,
    animationEnd: entry => end.push(entry),
    oncomplete: entry => complete.push(entry),
  };
  const node = await renderer.createSpineNode(loseHp, meta);
  const action = node.skeleton.data.animations[0].name;
  renderer._setupAnimation(node, { ...meta, action: [action, action] });
  node.state.setAnimation(1, action, true);
  const prelude = node.state.getCurrent(0);
  const repeated = prelude.next;
  const step = repeated.animation.duration / 10;
  node.state.apply(node.skeleton);
  for (let frame = 0; frame < 40 && !node.completed; frame++) {
    node.state.update(step);
    node.state.apply(node.skeleton);
  }
  assert.ok(node.completed);
  assert.equal(repeated.loop, false);
  assert.equal(node.loopCount, 0);
  assert.equal(end.filter(entry => entry === repeated).length, 2);
  assert.deepEqual(complete, end);
});

test('未设次数、零和负数维持无限循环并持续通知 complete', async () => {
  const { renderer } = createRenderer();
  for (const loopCount of [undefined, 0, -1]) {
    await renderer.loadSpineAssets(loseHp);
    let completions = 0;
    const meta = { loop: true, loopCount, oncomplete: () => completions++ };
    const node = await renderer.createSpineNode(loseHp, meta);
    renderer._setupAnimation(node, meta);
    const step = node.state.getCurrent(0).animation.duration / 10;
    node.state.apply(node.skeleton);
    for (let frame = 0; frame < 35; frame++) {
      node.state.update(step);
      node.state.apply(node.skeleton);
    }
    assert.equal(completions, 3);
    assert.equal(node.completed, false);
    assert.equal(node.state.getCurrent(0).loop, true);
    node.destroy();
  }
});

test('动皮坐标仍保留 130×175.5 设计尺寸、比例坐标和随容器缩放的偏移', async () => {
  const { renderer } = createRenderer();
  await renderer.loadSpineAssets(loseHp);
  const node = await renderer.createSpineNode(loseHp);
  node._origMeta = { x: [10, 0.25], y: 0.75 };
  node._containerRect = { width: 260, height: 351 };
  renderer._frameCanvasScaleX = renderer._frameCanvasScaleY = 2;
  renderer._updateNodeRenderParams(node, 520, 702, 0);
  assert.equal(node.renderX, (130 * 0.25 + 10) * 4);
  assert.equal(node.renderY, 0.75 * 702);
  node.destroy();
});

test("frame clear resets scissor and color write mask before clearing a reused surface",()=>{
 const {renderer}=createRenderer();
 const calls=[];
 const gl=renderer.gl;
 gl.SCISSOR_TEST=11;gl.STENCIL_TEST=12;gl.COLOR_BUFFER_BIT=13;
 gl.disable=value=>calls.push(["disable",value]);
 gl.colorMask=(...args)=>calls.push(["colorMask",...args]);
 gl.clear=value=>calls.push(["clear",value]);
 renderer.render(0);
 const clear=calls.findIndex(c=>c[0]==="clear");
 assert.ok(clear>=0);
 assert.ok(calls.slice(0,clear).some(c=>c[0]==="disable"&&c[1]===11));
 assert.ok(calls.slice(0,clear).some(c=>c[0]==="colorMask"&&c.slice(1).every(v=>v===true)));
});
