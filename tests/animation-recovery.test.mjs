// 在仓库根目录执行 node --test tests/animation-recovery.test.mjs
// 使用仓库里的播放器和 Spine 4.x。模拟 DOM、帧调度、图片 I/O、GPU 和无名杀接口。
import assert from 'node:assert/strict';
import test, {afterEach} from 'node:test';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {runInThisContext} from 'node:vm';
import {setImmediate as flush} from 'node:timers/promises';

const local = path => import(pathToFileURL(resolve('src', path)).href);
registerHooks({resolve(name, context, next) {
  if (name.endsWith('/utils/element.js')) return {shortCircuit:true,url:'data:text/javascript,export const element={}'};
  if (name.endsWith('/ui/outcropAvatar.js') || name === './outcropAvatar.js') return {shortCircuit:true,url:'data:text/javascript,export function updatePlayerOutcropAvatar(){}'};
  if (name === 'noname') return {shortCircuit:true, url:'data:text/javascript,export const lib={config:{}},game={},ui={},get={is:{}},ai={},_status={}'};
  if (name.endsWith('/character/skins/shousha.js')) return {shortCircuit:true, url:'data:text/javascript,export function applyGroupCapImage(){}'};
  return next(name,context);
}});
const {game,lib} = await import('noname');
const pending = new Map();
let id = 0;
function step() {
  const frame = Array.from(pending.values());
  pending.clear();
  for (const cb of frame) cb(id * 16);
}
class Box {
  isConnected = true;
  children = [];
  events = {};
  names = new Set();
  style = {removeProperty(){}};
  classList = {
    add: s => this.names.add(s), contains: s => this.names.has(s),
    remove: (...xs) => xs.forEach(x => this.names.delete(x)),
    toggle: (x,on) => on ? this.names.add(x) : this.names.delete(x)
  };
  getBoundingClientRect(){return {left:10,top:10,width:130,height:180}}
  addEventListener(k,cb){this.events[k]=cb}
  removeEventListener(k){delete this.events[k]}
  appendChild(c){this.children.push(c);c.parentNode=this}
  append(...items){for(const x of items)if(typeof x!=='string')this.appendChild(x)}
  remove(){this.isConnected=false;this.parentNode=null}
  querySelector(s){return this.children.find(c=>s.endsWith('.'+c.className))}
  querySelectorAll(){return []}
}
class Canvas extends Box {
  gl = { lost:false, isContextLost(){return this.lost}, NO_ERROR:0, getError(){return 0}, viewport(){},clear(){},clearColor(){},disable(){},colorMask(){} };
  getContext(){return this.gl}
}
Object.assign(globalThis, {
  window:globalThis, self:globalThis, HTMLCanvasElement:Canvas, HTMLElement:Box, Element:Box,
  innerWidth:1000,innerHeight:640,devicePixelRatio:1,
  document:{body:new Box(),createElement:()=>new Box(),querySelector(){}},
  getComputedStyle:()=>({zoom:'1',opacity:'1'}),
  requestAnimationFrame(cb){pending.set(++id,cb);return id},
  cancelAnimationFrame(key){pending.delete(key)},addEventListener(){},removeEventListener(){},
  decadeUI:{config:{dynamicSkin:true},CUR_DYNAMIC:0},
  Image:class {set src(path){queueMicrotask(()=>path.endsWith('bad.png')?this.onerror():this.onload())}}
});
const {SpineRenderer,SpineNode} = await local('animation/SpineRenderer.js');
const {getSharedDynamicRenderer} = await local('animation/SharedDynamicPlayer.js');
const {playerPlayDynamic,playerStopDynamic,playerApplyDynamicSkin} = await local('overrides/player/dynamic-skin.js');
const {setupDecadeAnimationTools} = await local('skins/decadeAnimationTools.js');
const shared = getSharedDynamicRenderer();
const tools = setupDecadeAnimationTools();
game.saveConfig = (key,value) => lib.config[key]=value;
afterEach(()=>{
  tools.closePreview();
  for (const s of [...shared.activeStates]) s.api.destroy();
  pending.clear();
  lib.config={};
});

for(const mode of ['正常恢复','丢失期间再次启动','首帧前已经恢复']){
  test('WebGL '+mode+'后应只剩一条渲染循环',()=>{
    const canvas=new Canvas();
    const r=new SpineRenderer(canvas);
    r.spineComponents['3.6']={};
    r.start();
    canvas.gl.lost=true;
    canvas.events.webglcontextlost({preventDefault(){}});
    if(mode==='丢失期间再次启动')r.start();
    if(mode!=='首帧前已经恢复')step();
    canvas.gl.lost=false;
    canvas.events.webglcontextrestored();
    step();
    assert.deepEqual({running:r.running,frames:pending.size},{running:true,frames:1});
  });
}

function makePlayer(load=async()=>true) {
  shared.upperRenderer=Object.assign(Object.create(SpineRenderer.prototype),{
    containers:[], canvas:new Canvas(),start(){},_setupAnimation(){},
    loadSpineAssets:load, async createSpineNode(){return new SpineNode({},null,{},{})}
  });
  const p=Object.assign(new Box(),{name1:'hero',playDynamic:playerPlayDynamic,stopDynamic:playerStopDynamic});
  p.classList.add('player');
  return p;
}
test('出框隐藏只隐藏待机主体，延迟到达的背景保持可见',async()=>{
  const wait=Promise.withResolvers();
  const p=makePlayer(async name=>name.endsWith('/bg')?wait.promise:true);
  p.playDynamic({name:'body',opacity:.5,beijing:{name:'bg',opacity:.7}});
  await flush();
  const s=shared.playerStates.get(p);
  shared.handleLegacyRendererMessage({id:s.legacyId,message:'hideAllNode'});
  step();
  wait.resolve(true);
  await flush();
  const bg=s.records.primary.nodes.find(n=>n._decadeDynamicLayer==='background');
  assert.ok(bg);
  assert.equal(s.background1.visible && bg.visible && bg.opacity>0,true);
  const body=s.records.primary.nodes.find(n=>n!==bg);
  assert.equal(body.visible,false);
  shared.handleLegacyRendererMessage({id:s.legacyId,message:'recoverDaiJi'});
  assert.equal(body.visible,true);
});
test('出框双槽、暗将和普通恢复分别保持背景与主体可见性',async()=>{
  const p=makePlayer();p.doubleAvatar=true;
  p.playDynamic({name:'body',opacity:.5,beijing:{name:'bg',opacity:.7}});
  p.playDynamic({name:'vice',beijing:{name:'vicebg'}},true);
  await flush();
  const s=shared.playerStates.get(p),a=s.records.primary,b=s.records.deputy;
  const fg=r=>r.nodes.find(n=>n._decadeDynamicLayer!=='background');
  const bg=r=>r.nodes.find(n=>n._decadeDynamicLayer==='background');
  const send=(message,record)=>shared.handleLegacyRendererMessage({id:s.legacyId,message,skinID:record.handle.id});
  assert.equal(send('HIDE',a),true);
  assert.deepEqual([fg(a).visible,bg(a).visible,fg(b).visible,bg(b).visible],[false,true,true,true]);
  p.classList.add('unseen');step();
  assert.equal(bg(a).visible,false);assert.equal(fg(a).visible,false);
  p.classList.remove('unseen');step();
  assert.deepEqual([fg(a).visible,bg(a).visible],[false,true]);
  assert.equal(send('SHOW',a),true);
  assert.deepEqual([fg(a).visible,bg(a).visible,fg(a).opacity,bg(a).opacity],[true,true,.5,.7]);
  assert.equal(send('HIDE2',b),true);
  assert.deepEqual([fg(a).visible,bg(a).visible,fg(b).visible,bg(b).visible],[true,true,false,true]);
});
test('隐藏再恢复应保留主体透明度',async()=>{
  const p=makePlayer();
  p.playDynamic({name:'body',opacity:.5});
  await flush();
  const s=shared.playerStates.get(p);
  for(const message of ['HIDE','SHOW'])shared.handleLegacyRendererMessage({id:s.legacyId,message,isPrimary:true});
  assert.equal(s.records.primary.nodes[0].opacity,.5);
});
for(const choice of ['B','none']){
  test('无千幻时重新应用动皮，选择应与已保存的 '+choice+' 一致',async()=>{
    const p=makePlayer();
    decadeUI.dynamicSkin={hero:{A:{name:'a'},B:{name:'b'}}};
    assert.equal(tools.applyDynamicSkin(p,'hero',choice,true),true);
    assert.equal(lib.config.extension_十周年UI_dynamicSkinChoice.hero,choice);
    p.stopDynamic();
    playerApplyDynamicSkin.call(p);
    await flush();
    assert.equal(p.dynamic?.primary?.name,choice==='none'?undefined:'b');
  });
}
test('切换目录时不得把旧文件名拼接到新目录',async t=>{
  const {getLayaSkPlayer}=await local('animation/LayaSkPlayer.js');
  const sk=getLayaSkPlayer(),wait=Promise.withResolvers(),requested=[];
  t.mock.method(sk,'init',()=>wait.promise);
  t.mock.method(sk,'playSkel',async path=>{requested.push(path);return {ready:Promise.resolve(null),destroy(){}}});
  game.getFileList=(p,cb)=>cb([],p.endsWith('dynamic')?['marker.sk']:[]);
  tools.openPreview();
  await flush();
  const overlay=document.body.children.at(-1);
  const walk=el=>[el,...el.children.flatMap(walk)];
  const btn=label=>walk(overlay).find(e=>e.textContent===label);
  btn('SK · marker').events.click();
  btn('卡牌动画').events.click();
  await flush();
  wait.resolve();await flush();
  assert.deepEqual(requested,[]);
  assert.equal(overlay._state.status.textContent,overlay._state.currentPath);
});

for(const [version,file,ns] of [['4.0','spine_4_0_64','spine_4'],['4.1','spine_4_1','spine_4_1']]){
  const runtime=runInThisContext(readFileSync(resolve('src/libs/'+file+'.js'),'utf8')+'\n'+ns+';');
  for(const kind of ['正常图集','缺一页','首张失败','空图集']){
    test('Spine '+version+' '+kind+'应结束请求并归还纹理',async()=>{
      let atlas=kind==='空图集'?'':'ok.png\nsize: 64,64\n'+(kind==='缺一页'?'\nbad.png\nsize: 64,64\n':'');
      if(kind==='首张失败')atlas='bad.png\nsize: 64,64\n\n'+atlas;
      const live=new Set();
      const manager=new runtime.AssetManagerBase(()=>{
        const texture={setFilters(){},setWraps(){},dispose(){live.delete(this)}};
        live.add(texture);return texture;
      },'',{rawDataUris:{},downloadText(path,done){queueMicrotask(()=>done(path.endsWith('.json')?'{}':atlas))}});
      const r=new SpineRenderer(new Canvas());
      r.spineComponents[version]={assetManager:manager};
      const path='test/hero';
      let timer;
      const ok=await Promise.race([r.loadSpineAssets(path,'json',version),
        new Promise(done=>timer=setTimeout(()=>done('未结束'),200))]);
      clearTimeout(timer);
      if(ok===true){r._assetRefCount[path]=1;r._releaseSpineAsset(path)}
      await flush();
      assert.deepEqual({ok,live:live.size,requests:r._assetLoads.size,assets:Object.keys(manager.assets)},
        {ok:kind==='正常图集',live:0,requests:0,assets:[]});
      atlas='ok.png\nsize: 64,64\n';
      assert.equal(await r.loadSpineAssets(path,'json',version),true);
      assert.equal(live.size,1);
      r._assetRefCount[path]=1;
      r._releaseSpineAsset(path);
      assert.equal(live.size,0);
    });
  }
}

test('明将前收到 SHOW 仍然隐藏，亮将后也尊重出框隐藏',async()=>{
  const p=makePlayer();
  p.classList.add('unseen');
  p.playDynamic({name:'body',opacity:.35});
  await flush();
  const s=shared.playerStates.get(p);
  const send=message=>shared.handleLegacyRendererMessage({id:s.legacyId,message,isPrimary:true});
  const node=s.records.primary.nodes[0];
  send('SHOW');
  assert.equal(node.visible,false);
  send('HIDE2');
  p.classList.remove('unseen');
  step();
  assert.equal(node.visible,false);
  send('SHOW');
  assert.deepEqual([node.visible,node.opacity],[true,.35]);
});

test('双将初始化与重新应用遵守各自选择，保留目录，旧皮肤删除后回退',async()=>{
  const {createPlayerInit}=await local('ui/player-init.js');
  const p=makePlayer();
  Object.assign(p,{name2:'vice',node:{seat:{},showCards:{}},dataset:{},decadeUI_updateShowCards(){}});
  lib.character={hero:{},vice:{}};
  decadeUI.dynamicSkin={hero:{A:{name:'a'}},vice:{A:{name:'a'},B:{name:'b',localePath:'skins'}}};
  lib.config.extension_十周年UI_dynamicSkinChoice={hero:'none',vice:'B'};
  const init=createPlayerInit({lib:{element:{player:{$init(){}}}}});
  init.call(p,'hero','vice');
  assert.equal(p.dynamic.primary,null);
  assert.equal(p.dynamic.deputy.name,'skins/b');
  playerApplyDynamicSkin.call(p);
  assert.equal(p.dynamic.deputy.name,'skins/b');
  assert.equal(decadeUI.dynamicSkin.vice.B.name,'b');
  delete decadeUI.dynamicSkin.vice.B;
  playerApplyDynamicSkin.call(p);
  assert.equal(p.dynamic.deputy.name,'a');
  await flush();
  assert.equal(p.dynamic.primary,null);
});

test('选择后重新应用保留动态背景、翻转和尺寸', async () => {
  const p = makePlayer();
  decadeUI.dynamicSkin = { hero: { A: { name: 'a' }, B: {
    name: 'b', flipX: true, dynamicBackground: 'cloud', width: 156, height: 205
  } } };
  const view = () => {
    const s = shared.playerStates.get(p);
    return { name: p.dynamic.primary.name, flipX: s.avatar1.spineNodes[0].flipX,
      backgrounds: s.background1.spineNodes.length, width: p.dynamic.primary.width, height: p.dynamic.primary.height };
  };
  assert.equal(tools.applyDynamicSkin(p,'hero','B',true), true);
  await flush();
  const before = view();
  assert.deepEqual(before, { name:'b', flipX:true, backgrounds:1, width:156, height:205 });
  playerApplyDynamicSkin.call(p);
  await flush();
  assert.deepEqual(view(), before);
});

test('指定目录时保留已完整指定的绝对路径', async () => {
  const p = makePlayer();
  const skin = { name:'/skins/body', background:'https://example.invalid/bg.png', localePath:'local' };
  decadeUI.dynamicSkin = { hero: { B:skin } };
  playerApplyDynamicSkin.call(p);
  await flush();
  assert.deepEqual([p.dynamic.primary.name, p.dynamic.primary.background], [skin.name, skin.background]);
});

for (const [version, ns] of [['4.0','spine_4'], ['4.1','spine_4_1']]) {
  test('Spine ' + version + ' 图集加载中和加载后恢复纹理及采样参数', async t => {
    const runtime = globalThis[ns];
    const r = new SpineRenderer(new Canvas());
    const images = [];
    const OriginalImage = globalThis.Image;
    t.after(() => { globalThis.Image = OriginalImage; });
    globalThis.Image = class { set src(url) { images.push(this); } };
    const manager = new runtime.AssetManagerBase(() => {
      const texture = {
        context: { gl:r.gl, restorables:[] },
        restored:0, restore() { this.restored++; this.filter = this.wrap = null; },
        setFilters(min) { this.filter = min; }, setWraps(u) { this.wrap = u; }, dispose() {},
      };
      texture.context.restorables.push(texture);
      return texture;
    }, '', {rawDataUris:{},downloadText(url, done) {
      const page = '.png\nsize: 2,2\nfilter: Nearest,Nearest\nrepeat: xy\n';
      done(url.endsWith('.json') ? '{}' : 'a'+page+'\nb'+page);
    }});
    r.spineComponents[version] = {assetManager:manager};
    const loading = r.loadSpineAssets('test/hero','json',version);
    await flush();
    assert.equal(images.length,2);
    images[0].onload();
    await flush();
    r._restoreSpineGLResources();
    images[1].onload();
    assert.equal(await loading,true);
    const pages = manager.get('test/hero.atlas').pages;
    assert.deepEqual(pages.map(p=>p.texture.restored),[1,0]);
    r._restoreSpineGLResources();
    assert.deepEqual(pages.map(p=>p.texture.restored),[2,1]);
    for (const page of pages) {
      assert.equal(page.texture.filter,page.minFilter);
      assert.equal(page.texture.wrap,page.uWrap);
    }
    r.destroy();
  });
}
