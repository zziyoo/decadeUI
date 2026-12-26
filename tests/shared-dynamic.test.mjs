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
  decadeUI: { config: { dynamicSkin: true }, CUR_DYNAMIC: 0 }, innerWidth: 1000, innerHeight: 900,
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

shared.createPreviewRenderer = canvas => Object.assign(Object.create(SpineRenderer.prototype), {
  containers: [], canvas, start() {}, _setupAnimation() {}, destroy() {},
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

test('独立预览的画布挂在预览自身层级，并独立回收，不影响对局画布', () => {
  const preview = new Element();
  const player = createPlayer();
  player.playDynamic('battle');
  let disposed = 0;
  const original = shared.createPreviewRenderer;
  shared.createPreviewRenderer = canvas => Object.assign(Object.create(SpineRenderer.prototype), {
    containers: [], canvas, start() {}, _setupAnimation() {}, destroy() { disposed++; },
    async loadSpineAssets() { return true; },
    async createSpineNode() { return new SpineNode({}, null, {}, {}); },
  });
  try {
    const handle = shared.playDynamicTo(preview, 'preview');
    const state = shared.playerStates.get(preview);
    assert.notEqual(state.renderer, shared.upperRenderer);
    assert.equal(state.renderer.canvas.parentNode, preview.$dynamicWrap);
    assert.equal(state.api.renderer, state.renderer);
    handle.stop();
    assert.equal(disposed, 1);
    assert.equal(shared.playerStates.has(player), true);
    assert.equal(shared.upperRenderer.containers.length, 7);
  } finally { shared.createPreviewRenderer = original; }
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

test('125% 缩放下切换兼容模式时，真实视觉坐标和骨骼比例保持不变', async () => {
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
  // 模拟原生 getter 不可用且皮肤切换已将 DOMRect 除以 documentZoom。
  ui.arena.rect = { left: 20, top: 12, width: 800, height: 720 };
  canvas.rect = { left: 0, top: 0, width: 800, height: 720 };
  player.$dynamicWrap.rect = { left: 120, top: 160, width: 96, height: 144 };
  lib.config.extension_十周年UI_dynamicSkinZoomCompat = true;
  refreshSharedDynamicZoomCompatibility();
  assert.deepEqual([state.rect.left, state.rect.width, node._baseScale], [150, 120, 1.25]);
  assert.deepEqual([canvas.style.left, canvas.style.width], ['-20px', '800px']);
  ui.arena.rect = { left: 25, top: 15, width: 1000, height: 900 };
  canvas.rect = { left: 0, top: 0, width: 1000, height: 900 };
  player.$dynamicWrap.rect = { left: 150, top: 200, width: 120, height: 180 };
  lib.config.extension_十周年UI_dynamicSkinZoomCompat = false;
  refreshSharedDynamicZoomCompatibility();
  assert.deepEqual([state.rect.left, state.rect.width, node._baseScale], [150, 120, 1.25]);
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

test('主将加载失败只回滚主将，最终失败释放容器和名额', async t => {
  const p = createPlayer();
  t.mock.method(shared.upperRenderer, 'loadSpineAssets', async name => name.endsWith('/ok'));
  p.playDynamic('missing');
  p.playDynamic('ok', true);
  await flush();
  assert.equal(p.dynamic.primary, null);
  assert.equal(p.dynamic.deputy.name, 'ok');
  assert.equal(p.classList.contains('d-skin'), false);
  p.playDynamic('missing', true);
  await flush();
  assert.equal(p.dynamic, null);
  assert.deepEqual([decadeUI.CUR_DYNAMIC, shared.activeStates.size, frames.size], [0, 0, 0]);
});

test('旧皮肤加载失败不清除新皮肤，背景失败不影响主体', async t => {
  const pending = Promise.withResolvers();
  t.mock.method(shared.upperRenderer, 'loadSpineAssets', name =>
    name.endsWith('/old') ? pending.promise : Promise.resolve(!name.endsWith('/missing')));
  const p = createPlayer();
  p.playDynamic('old');
  p.playDynamic({ name: 'new', beijing: { name: 'missing' } });
  await flush();
  pending.resolve(false);
  await flush();
  assert.equal(p.dynamic.primary.name, 'new');
  assert.equal(shared.playerStates.get(p).records.primary.nodes.length, 1);
});

test('动作初始化失败时主体、背景和悬浮节点都释放引用', async t => {
  const r = shared.upperRenderer, nodes = [];
  t.mock.method(console, 'warn', () => {});
  t.mock.method(r, 'createSpineNode', async () => {
    const node = new SpineNode({}, null, {}, {});
    nodes.push(node);
    return node;
  });
  t.mock.method(r, '_setupAnimation', () => { throw Error('Animation not found'); });
  const p = createPlayer();
  p.playDynamic({ name: 'bad', beijing: { name: 'bg' } });
  shared.playDynamic('floating');
  await flush();
  assert.equal(nodes.length, 3);
  assert.ok(nodes.every(n => n.destroyed));
  assert.equal(p.dynamic, null);
  assert.equal(r.containers.length, 0);
});

test('唯一角色重新可见时唤醒渲染，后续布局不重复启动', async t => {
  const p = createPlayer();
  p.playDynamic('hero');
  await flush();
  p.offsetParent = null;
  tick();
  const start = t.mock.method(shared.upperRenderer, 'start');
  p.offsetParent = document.body;
  tick();
  tick();
  assert.equal(start.mock.callCount(), 1);
});

test('关闭动皮后直接调用玩家播放接口也无效，独立预览仍可用', t => {
  decadeUI.config.dynamicSkin = false;
  t.after(() => { decadeUI.config.dynamicSkin = true; });
  const p = createPlayer();
  p.playDynamic('hero');
  assert.ok(!p.dynamic);
  assert.equal(shared.playDynamicTo(p, 'hero'), null);
  assert.equal(decadeUI.CUR_DYNAMIC, 0);
  const preview = shared.playDynamicTo(new Element(), 'preview');
  assert.ok(preview);
  preview.stop();
});

test('换肤选择器按主副将过滤暗将，包括首选玩家', async t => {
  const { get } = await import('noname');
  const { setupDecadeAnimationTools } = await import('../src/skins/decadeAnimationTools.js');
  get.translation = name => name;
  const p = createPlayer();
  Object.assign(p, { name1: 'hidden', name2: 'shown' });
  p.classList.add('unseen');
  decadeUI.dynamicSkin = { hidden: { one: {} }, shown: { two: {} } };
  const buttons = [];
  t.mock.method(document, 'createElement', tag => {
    const el = Object.assign(new Element(), { dataset: {}, addEventListener() {} });
    if (tag === 'button') buttons.push(el);
    return el;
  });
  const tools = setupDecadeAnimationTools();
  t.after(() => { tools.closeSelector(); delete decadeUI.dynamicSkin; });
  tools.openSelector(p);
  assert.deepEqual(buttons.map(b => b.dataset.character).filter(Boolean), ['shown']);
  buttons.length = 0;
  p.classList.add('unseen2');
  tools.openSelector(p);
  assert.deepEqual(buttons.map(b => b.dataset.character).filter(Boolean), []);
});

test('unchanged idle layout does not rewrite every visibility transform per player per frame', async () => {
  const p1 = createPlayer(), p2 = createPlayer();
  p1.offsetParent = p2.offsetParent = document.body;
  p1.playDynamic({name:'same-skin'});
  p2.playDynamic({name:'same-skin'});
  await flush();
  const states = [p1,p2].map(p => shared.playerStates.get(p));
  for(const state of states) shared.updatePlayerLayout(state,true);
  let writes=0;
  for(const state of states) for(const key of ['root','background1','background2','avatar1','avatar2']){
    const c=state[key],old=c.setVisible;
    c.setVisible=function(v){writes++;return old.call(this,v)};
  }
  for(let frame=0;frame<60;frame++) for(const state of states) shared.updatePlayerLayout(state,false);
  assert.equal(writes,0);
  assert.equal(states[0].api.primary.name, states[1].api.primary.name);
  assert.notEqual(states[0].api.id,states[1].api.id);
});

test('手杀动皮露头沿用旧版188px canvas高度，不借用静皮露头选项',async t=>{
 const p=createPlayer();p.offsetParent=document.body;
 const oldStyle=decadeUI.config.newDecadeStyle;
 const oldOutcrop=decadeUI.config.dynamicSkinOutcrop;
 t.after(()=>{decadeUI.config.newDecadeStyle=oldStyle;decadeUI.config.dynamicSkinOutcrop=oldOutcrop;delete lib.config.extension_十周年UI_outcropSkin;delete lib.config.extension_十周年UI_dynamicSkinOutcrop;});
 decadeUI.config.newDecadeStyle='off';
 lib.config.extension_十周年UI_newDecadeStyle='off';
 lib.config.extension_十周年UI_dynamicSkinOutcrop=true;
 lib.config.extension_十周年UI_outcropSkin='off';
 const {onDynamicSkinOutcropUpdate}=await import('../src/config/handlers/appearance-handlers.js');
 onDynamicSkinOutcropUpdate();
 p.playDynamic({name:'hero'});
 await flush();
 p.$dynamicWrap.clientHeight=180;p.$dynamicWrap.rect={left:150,top:200,width:120,height:180};
 const s=shared.playerStates.get(p);
 shared.updatePlayerLayout(s,true);
 assert.equal(s.rect.height,188);
 const expected=s.rect.height;
 lib.config.extension_十周年UI_outcropSkin='shousha';onDynamicSkinOutcropUpdate();
 shared.updatePlayerLayout(s,true);
 assert.equal(s.rect.height,expected);
 assert.equal(s.avatarLayer.mask.type,'lutou');
 lib.config.extension_十周年UI_dynamicSkinOutcrop=false;onDynamicSkinOutcropUpdate();
 s.api.outcropMask=decadeUI.config.dynamicSkinOutcrop;
 assert.equal(s.rect.height,180);
});

test('千幻开局传 false（手杀样式）不能覆盖对局动皮露头总开关',async t=>{
 const old=decadeUI.config.dynamicSkinOutcrop;
 t.after(()=>{decadeUI.config.dynamicSkinOutcrop=old;});
 decadeUI.config.dynamicSkinOutcrop=true;
 const p=createPlayer();p.offsetParent=document.body;
 p.playDynamic({name:'hero'},false,false);
 await flush();
 const s=shared.playerStates.get(p);
 assert.equal(s.outcropMask,true);
});

test('千幻 POSITION 先发消息后注册监听，仍收到可保存的默认参数',async t=>{
 const p=createPlayer();p.doubleAvatar=false;p.offsetParent=document.body;
 p.playDynamic({name:'hero',beijing:{name:'bg',scale:0.7}});
 const s=shared.playerStates.get(p),r=s.renderer;
 delete r.onmessage;t.after(()=>delete r.onmessage);
 const msg={id:s.legacyId,skinID:s.api.primary.id};
 const reply=[];
 t.mock.method(r,'createSpineNode',async (filename,meta)=>new SpineNode({},null,{},meta));
 assert.equal(shared.handleLegacyRendererMessage({...msg,message:'POSITION',mode:'daiji'}),true);
 r.onmessage=e=>{if(e.data.type==='position')reply.push(e.data)};
 await flush();
 assert.deepEqual(reply.at(-1),{id:s.legacyId,type:'position',x:[0,0.5],y:[0,0.5],scale:1,angle:0});
 assert.equal(shared.handleLegacyRendererMessage({...msg,message:'POSITION',mode:'beijing'}),true);
 await flush();
 assert.equal(reply.at(-1).scale,0.7);
 assert.equal(reply.at(-1).scale.toFixed(3),'0.700');
});

test('千幻背景缩放和位移只影响背景节点，两个轴同步，待机不变',async ()=>{
 const p=createPlayer();p.doubleAvatar=false;p.offsetParent=document.body;
 p.playDynamic({name:'hero',scale:1.2,beijing:{name:'bg',scale:0.7}});
 await flush();
 const s=shared.playerStates.get(p), rec=s.records.primary, msg={id:s.legacyId,skinID:s.api.primary.id};
 // 测试 stub 不复制 meta；设置与真实 SpineNode 相同的初始值。
 const bg=rec.nodes.find(n=>n._decadeDynamicLayer==='background'), fg=rec.nodes.find(n=>n!==bg);
 bg.scale=bg.scaleX=bg.scaleY=0.7;fg.scale=fg.scaleX=fg.scaleY=1.2;
 assert.equal(shared.handleLegacyRendererMessage({...msg,message:'ADJUST',mode:'beijing',scale:0.9,x:[0,0.7],angle:12}),true);
 assert.equal(bg.scale,0.9);assert.equal(bg.scaleX,0.9);assert.equal(bg.scaleY,0.9);
 assert.deepEqual(bg._origMeta.x,[0,0.7]);assert.equal(bg.angle,12);
 assert.equal(fg.scale,1.2);assert.equal(fg.angle,0);
});

test('手杀人物与动态背景遮罩必须共用武将牌圆顶的实际边界',async t=>{
 const p=createPlayer();p.offsetParent=document.body;p.doubleAvatar=false;
 const oldStyle=decadeUI.config.newDecadeStyle,oldOutcrop=decadeUI.config.dynamicSkinOutcrop;
 t.after(()=>{decadeUI.config.newDecadeStyle=oldStyle;decadeUI.config.dynamicSkinOutcrop=oldOutcrop;});
 decadeUI.config.newDecadeStyle='off';decadeUI.config.dynamicSkinOutcrop=true;
 p.playDynamic({name:'hero',beijing:{name:'bg'}});
 await flush();p.$dynamicWrap.clientHeight=180;p.$dynamicWrap.rect={left:150,top:200,width:120,height:180};
 const s=shared.playerStates.get(p);shared.updatePlayerLayout(s,true);
 assert.equal(s.rect.height,188);
 assert.equal(s.avatarLayer.mask.y,8);assert.equal(s.avatarLayer.mask.height,180);
 assert.equal(s.backgroundLayer.mask.y,0);assert.equal(s.backgroundLayer.mask.height,180);
});

test('八个可见席位每一布局帧仅做一次全局透明度扫描', async t=>{
 for(let i=0;i<8;i++){const p=createPlayer();p.offsetParent=document.body;p.playDynamic({name:'hero'+i});}
 await flush();const scan=t.mock.method(shared,'updateCanvasOpacityState');
 tick();
 assert.equal(scan.mock.callCount(),1);
});

test('已换下的皮肤不会把 POSITION 回执交给新皮肤',async t=>{
 const p=createPlayer();p.offsetParent=document.body;p.playDynamic({name:'old'});
 const s=shared.playerStates.get(p);const r=s.renderer;const received=[];
 r.onmessage=e=>{if(e.data.type==='position')received.push(e.data)};t.after(()=>delete r.onmessage);
 shared.handleLegacyRendererMessage({message:'POSITION',mode:'daiji',id:s.legacyId,skinID:s.api.primary.id});
 p.playDynamic({name:'new'});
 await flush();
 assert.equal(received.length,0);
});

test('初次加载过程中编辑的位置必须应用到后来挂载的背景',async t=>{
 const p=createPlayer();p.offsetParent=document.body;p.doubleAvatar=false;
 const renderer=shared.upperRenderer;
 let proceed;
 t.mock.method(renderer,'createSpineNode',async (filename,meta)=>{
  if(filename.endsWith('/bg'))await new Promise(resolve=>proceed=resolve);
  return new SpineNode({},null,{},meta);
 });
 p.playDynamic({name:'hero',beijing:{name:'bg',scale:0.7}});
 await flush();
 const s=shared.playerStates.get(p);assert.ok(proceed);
 shared.handleLegacyRendererMessage({message:'RESIZE',mode:'beijing',id:s.legacyId,skinID:s.api.primary.id,scale:0.9,x:[0,.6],angle:15});
 proceed();await flush();
 const n=s.records.primary.nodes.find(n=>n._decadeDynamicLayer==='background');
 assert.equal(n.scale,0.9);assert.equal(n.scaleY,0.9);assert.equal(n.angle,15);assert.deepEqual(n._origMeta.x,[0,.6]);
});

test('千幻子琪版旧式 RESIZE dybg:true 只调整背景，不改变待机', async () => {
  const p=createPlayer();p.doubleAvatar=false;p.offsetParent=document.body;
  p.playDynamic({name:'hero',scale:1.2,beijing:{name:'bg',scale:0.7}});
  await flush();
  const s=shared.playerStates.get(p), rec=s.records.primary;
  const bg=rec.nodes.find(n=>n._decadeDynamicLayer==='background'), fg=rec.nodes.find(n=>n!==bg);
  bg.scale=bg.scaleX=bg.scaleY=0.7;fg.scale=fg.scaleX=fg.scaleY=1.2;
  // 千幻子琪版 extension/content.js:6029-6035 的实际消息形状。
  const data={message:'RESIZE',id:p.dynamic.id,scale:0.71,player:{x:150,y:520,width:120,height:180},zhu:true,dybg:true};
  assert.equal(shared.handleLegacyRendererMessage(data),true);
  assert.equal(bg.scale,0.71);assert.equal(bg.scaleY,0.71);assert.equal(fg.scale,1.2);
  assert.equal(shared.handleLegacyRendererMessage({...data,scale:1.21,dybg:undefined}),true);
  assert.equal(fg.scale,1.21);assert.equal(bg.scale,0.71);
});


test('手杀圆顶框跟随实际动皮槽宽与顶边，在不同缩放下换算为玩家本地坐标',async t=>{
  const p=createPlayer();p.offsetParent=document.body;p.doubleAvatar=false;
  const cap=new Element();cap.style.setProperty=(key,v)=>cap.style[key]=v;p.node={cap};
  const oldStyle=decadeUI.config.newDecadeStyle,oldOutcrop=decadeUI.config.dynamicSkinOutcrop;
  t.after(()=>{decadeUI.config.newDecadeStyle=oldStyle;decadeUI.config.dynamicSkinOutcrop=oldOutcrop;});
  decadeUI.config.newDecadeStyle='off';decadeUI.config.dynamicSkinOutcrop=true;
  p.clientWidth=128;p.clientHeight=172;p.rect={left:150,top:200,width:128,height:172};
  p.playDynamic({name:'hero',beijing:{name:'bg'}});
  await flush();
  const s=shared.playerStates.get(p);
  for(const zoom of [1,.9,1.25]){
    p.rect={left:150,top:200,width:128*zoom,height:172*zoom};
    p.$dynamicWrap.clientHeight=186;
    p.$dynamicWrap.rect={left:150+21.4*zoom,top:200-14.5*zoom,width:105*zoom,height:186*zoom};
    shared.updatePlayerLayout(s,true);
    for(const [k,expected] of [['x',20.4],['y',-15.5-107*6/172],['width',107],['height',107*50/172]]){
      const val=Number.parseFloat(cap.style['--decade-cap-'+k]);
      assert.ok(Math.abs(val-expected)<.001,k+': '+val);
    }
  }
});
