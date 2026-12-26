import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { registerHooks } from 'node:module';

registerHooks({resolve(specifier, ctx, next) {
  if (specifier === 'noname') return {url: 'data:text/javascript,export const lib={config:{}}, game={}, ui={}, get={}, ai={}, _status={}', shortCircuit:true};
  if (specifier.endsWith('/character/skins/shousha.js')) return {url:'data:text/javascript,export function applyGroupCapImage(){}', shortCircuit:true};
  return next(specifier, ctx);
}});
class Box {
  children=[]; isConnected=true; style={ removeProperty() {} }; classes=new Set();
  classList={contains:k=>this.classes.has(k), add:k=>this.classes.add(k), remove:(...keys)=>keys.forEach(k=>this.classes.delete(k)), toggle:(k,on)=>on?this.classes.add(k):this.classes.delete(k)};
  appendChild(c){this.children.push(c);c.parentNode=this}
  remove(){this.isConnected=false;this.parentNode=null}
  querySelector(s){return this.children.find(c=>s.endsWith('.'+c.className))}
  getBoundingClientRect(){return {left:0,top:0,width:120,height:180}}
}
Object.assign(globalThis,{window:globalThis,self:globalThis,Element:Box,HTMLElement:Box,
  document:{body:new Box(),createElement:()=>new Box(),querySelector(){}},getComputedStyle:()=>({opacity:'1',zoom:'1'}),
  requestAnimationFrame:()=>99,cancelAnimationFrame(){},decadeUI:{config:{dynamicSkin:true},CUR_DYNAMIC:0}});
const {lib,game}=await import('noname');
const {SpineRenderer}=await import('../src/animation/SpineRenderer.js');
const {getSharedDynamicRenderer}=await import('../src/animation/SharedDynamicPlayer.js');
const {playerApplyDynamicSkin,playerPlayDynamic,playerStopDynamic,setupDynamicSkinOutHook}=await import('../src/overrides/player/dynamic-skin.js');
const shared=getSharedDynamicRenderer();
shared.upperRenderer=Object.assign(Object.create(SpineRenderer.prototype),{containers:[],canvas:new Box(),start(){},async loadSpineAssets(){return false}});
class Player extends Box {
  out(n){this.count=(this.count||0)+n;this.classList.add('out');return this}
  in(n){if ((this.count-=n)<=0) this.classList.remove('out');return this}
  name1='first'; name2='second'; doubleAvatar=true;
  playDynamic=playerPlayDynamic; stopDynamic=playerStopDynamic;
}
lib.element={player:Player.prototype}; lib.arenaReady=[]; setupDynamicSkinOutHook();

afterEach(()=>{for(const s of [...shared.activeStates])s.api.destroy();delete game.qhly_changeDynamicSkin;decadeUI.config.dynamicSkin=true;delete decadeUI.dynamicSkin;});
test('QHLY selects the actual skin and may leave a slot static, even without a local catalog',()=>{
  const p=new Player(); const calls=[];
  p.playDynamic=()=>assert.fail("must not use per-player legacy canvas");
  game.qhly_changeDynamicSkin=(target,unused,name,deputy,init)=>{
    assert.equal(target,p);assert.equal(unused,undefined);assert.equal(init,true);calls.push([name,deputy]);
    if(deputy)target.playDynamic({name:'user-selected'},true);
  };
  playerApplyDynamicSkin.call(p);
  assert.deepEqual(calls,[['first',false],['second',true]]);
  assert.equal(lib.qhly_playdynamic,playerPlayDynamic);
  assert.equal(p.dynamic._decadeSharedDynamic,true);assert.equal(p.dynamic.primary,null);assert.equal(p.dynamic.deputy.name,'user-selected');
  decadeUI.config.dynamicSkin=false;playerApplyDynamicSkin.call(p);assert.equal(p.dynamic,null);assert.equal(calls.length,2);
});
test('stale skin IDs do not target replacement/other slots or wake the renderer',()=>{
  let starts=0;const node={visible:true,opacity:1}, other={visible:true,opacity:1};
  const s={records:{primary:{handle:{id:0},nodes:[node]},deputy:{handle:{id:2},nodes:[other]}},renderer:{start(){starts++}}};
  shared.legacyStates.set(123,s);
  const send=(message,props)=>shared.handleLegacyRendererMessage({id:123,message,...props});
  try {
    for (const message of ['SHOW','HIDE','HIDE2','ACTION','recoverDaiJi','RESIZE','ADJUST','changeSkelSkin','CHANGE_ACTION','hideAllNode','UPDATE','StartPlay']) {
      assert.equal(send(message,{skinID:1,isPrimary:true}),false,message);
    }
    assert.equal(starts,0);assert.equal(node.visible,true);assert.equal(other.visible,true);
    assert.equal(send('HIDE',{skinID:0,isPrimary:false}),true);assert.equal(node.visible,false);assert.equal(other.visible,true);
    assert.equal(send('HIDE',{isPrimary:false}),true);assert.equal(other.visible,false);
    s.records.deputy=null;assert.equal(send('SHOW',{isPrimary:false}),false);assert.equal(node.visible,false);
  } finally { shared.legacyStates.delete(123); }
});
test('nested out/in restores only the previously active slot, without double-applying the layout offset',()=>{
  for(const deputy of [false,true]){
    const p=new Player();p.playDynamic({name:'custom',x:[5,0.5]},deputy);
    const slot=deputy?'deputy':'primary',other=deputy?'primary':'deputy';
    const offset=[...p.dynamic[slot].x];assert.equal(p.out(1),p);assert.equal(p.out(1),p);
    assert.equal(p.dynamic,null);assert.equal(p.in(1),p);assert.equal(p.dynamic,null);
    assert.equal(p.in(1),p);assert.equal(p.dynamic?.[slot]?.name,'custom');
    assert.deepEqual(p.dynamic[slot].x,offset);assert.equal(p.dynamic[other],null);
    const handle=p.dynamic[slot];p.in(1);assert.equal(p.dynamic[slot],handle);p.stopDynamic();
  }
});
test('return reconsults QHLY for the previous slot only, and never starts a disabled or inactive skin',()=>{
  const p=new Player();p.playDynamic('before',true);p.out(1);
  const calls=[];game.qhly_changeDynamicSkin=(target,_unused,name,deputy)=>{calls.push([name,deputy]);target.playDynamic('after',deputy)};
  p.in(1);assert.deepEqual(calls,[['second',true]]);assert.equal(p.dynamic.deputy.name,'after');assert.equal(p.dynamic.primary,null);
  p.out(1);decadeUI.config.dynamicSkin=false;p.in(1);assert.equal(p.dynamic,null);
  decadeUI.config.dynamicSkin=true;p.out(1);p.in(1);assert.equal(p.dynamic,null);assert.equal(calls.length,1);
});

test('a replaced character resumes its own configured skin, never the previous character’s sprite',()=>{
  const p=new Player();p.playDynamic('first-character');p.out(1);
  p.name1='replacement';decadeUI.dynamicSkin={replacement:{default:{name:'replacement-skin'}}};
  p.in(1);assert.equal(p.dynamic?.primary?.name,'replacement-skin');assert.equal(p.dynamic.deputy,null);
});

test('千幻首次安装写入默认值时保留用户已保存的总开关，兼容两种加载顺序', async t => {
  const { restoreDynamicSkinPreference, saveDynamicSkinPreference } = await import('../src/config/dynamicSkinPreference.js');
  const backup = lib.config;
  t.after(() => { lib.config = backup; delete game.saveConfig; });
  game.saveConfig = (key, value) => { lib.config[key] = value; };
  const firstRun = () => Object.assign(lib.config, { qhly_currentViewSkin: 'xin', extension_十周年UI_dynamicSkin: true, dynamicSkin: true });
  lib.config = { extension_十周年UI_dynamicSkin: false };
  firstRun();
  restoreDynamicSkinPreference(false);
  assert.equal(lib.config.dynamicSkin, false);
  assert.equal(lib.config.extension_十周年UI_dynamicSkin, false);
  lib.config = {};
  saveDynamicSkinPreference(false);
  firstRun();
  restoreDynamicSkinPreference(true);
  assert.equal(lib.config.extension_十周年UI_dynamicSkin, false);
  saveDynamicSkinPreference(true);
  restoreDynamicSkinPreference(true);
  assert.equal(lib.config.extension_十周年UI_dynamicSkin, true);
  lib.config = {};
  firstRun();
  restoreDynamicSkinPreference(undefined);
  assert.equal(lib.config.extension_十周年UI_dynamicSkin, true);
});

test('千幻 5.2.1T 对没有动皮目录的武将保持静态，不调用会报错的换肤函数', t => {
  const p = new Player();
  lib.extensionPack = { 千幻聆音: { version: '5.2.1T' } };
  t.after(() => { delete lib.extensionPack; });
  decadeUI.dynamicSkin = { first: {}, second: { test: { name: 'test' } } };
  const calls = [];
  game.qhly_changeDynamicSkin = (_, unused, name) => calls.push(name);
  playerApplyDynamicSkin.call(p);
  assert.deepEqual(calls, ['second']);
});


test('千幻换肤入口使用共享播放方法，即使预览保留了旧闭包', async t => {
  const box=new Box();
  box.playDynamic=()=>assert.fail('old preview closure');
  box.stopDynamic=()=>assert.fail('old preview stop closure');
  const factory=t.mock.method(shared,'createPreviewRenderer',canvas=>Object.assign(Object.create(SpineRenderer.prototype),{
    containers:[],canvas,start(){},destroy(){},async loadSpineAssets(){return false},
  }));
  game.qhly_changeDynamicSkin=(target)=>target.playDynamic('preview');
  lib.arenaReady.at(-1)();
  await new Promise(resolve=>setTimeout(resolve,0));
  game.qhly_changeDynamicSkin(box);
  assert.equal(box.playDynamic,playerPlayDynamic);
  assert.equal(factory.mock.calls.length,1);
  assert.equal(box.dynamic.primary.name,'preview');
  box.stopDynamic();
});

test('千幻新版分支额外增加计数时，相同角色四个席位独立播放并停止后归零', async t => {
  const players=Array.from({length:4},()=>Object.assign(new Player(),{doubleAvatar:false}));
  for(const p of players)p.classList.add('player');
  game.players=players;
  decadeUI.CUR_DYNAMIC=0;decadeUI.MAX_DYNAMIC=4;
  t.after(()=>{delete game.players;delete decadeUI.MAX_DYNAMIC;decadeUI.CUR_DYNAMIC=0});
  game.qhly_changeDynamicSkin=(target,_,name,deputy)=>{
    target.playDynamic({name:'same-skin'},deputy);
    // Both authorized QHLY packages increment after the shared call.
    decadeUI.CUR_DYNAMIC++;
  };
  lib.arenaReady.at(-1)();
  await new Promise(resolve=>setTimeout(resolve,0));
  for(const p of players)playerApplyDynamicSkin.call(p);
  assert.equal(players.filter(p=>p.dynamic?.primary?.name==='same-skin').length,4);
  assert.equal(decadeUI.CUR_DYNAMIC,4);
  for(const p of players)p.stopDynamic();
  assert.equal(decadeUI.CUR_DYNAMIC,0);
});

test('千幻开局旧初始化独立重复计数，八个同角色仍可全部播放，停止归零', t=>{
  const players=Array.from({length:8},()=>Object.assign(new Player(),{doubleAvatar:false}));
  game.players=players;decadeUI.MAX_DYNAMIC=10;
  t.after(()=>{delete game.players;delete decadeUI.MAX_DYNAMIC});
  for(const p of players){
    p.classList.add('player');
    // QHLY qhly_init bypasses qhly_changeDynamicSkin entirely.
    if(decadeUI.CUR_DYNAMIC<decadeUI.MAX_DYNAMIC){
      p.playDynamic({name:'same-skin'});
      decadeUI.CUR_DYNAMIC++;
    }
  }
  assert.equal(players.filter(p=>p.dynamic?.primary).length,8);
  assert.equal(decadeUI.CUR_DYNAMIC,8);
  for(const p of players){p.stopDynamic();decadeUI.CUR_DYNAMIC--;}
  assert.equal(decadeUI.CUR_DYNAMIC,0);
});

test('千幻全屏大头像保留原播放器的 400% 画布和清理入口，普通对局不回退', async t => {
  const big=new Box();big.classList.add('qh-isBigAvatar');
  const calls=[];
  const nativePlay=function(sprite,deputy,cutdybg,ignoreClip){
    calls.push(['play',sprite,deputy,cutdybg,ignoreClip]);
    this.dynamic={primary:{name:sprite},canvas:new Box()};
    this.dynamic.canvas.style.width='400%';this.dynamic.canvas.style.height='223%';
  };
  const nativeStop=function(){calls.push(['stop']);this.dynamic=null;};
  lib.qhly_playdynamic=nativePlay;lib.qhly_stopdynamic=nativeStop;
  lib.config.qhly_fullscreenDynamic=true;
  t.after(()=>{delete lib.config.qhly_fullscreenDynamic;});
  game.qhly_changeDynamicSkin=(target)=>target.playDynamic('whole-screen',false,true,true);
  lib.arenaReady.at(-1)();
  await new Promise(resolve=>setTimeout(resolve,0));
  const factory=t.mock.method(shared,'createPreviewRenderer',()=>assert.fail('fullscreen must use QHLY owner'));
  game.qhly_changeDynamicSkin(big);
  assert.equal(big.dynamic.canvas.style.width,'400%');
  assert.equal(big.dynamic.canvas.style.height,'223%');
  assert.deepEqual(calls,[['play','whole-screen',false,true,true]]);
  assert.equal(factory.mock.calls.length,0);
  lib.config.qhly_fullscreenDynamic=false;
  big.stopDynamic();
  assert.equal(big.dynamic,null);assert.deepEqual(calls.at(-1),['stop']);
  lib.config.qhly_fullscreenDynamic=true;
  lib.qhly_playdynamic.call(big,'direct',false,false,false);
  assert.equal(big.dynamic.canvas.style.width,'400%');
  lib.qhly_stopdynamic.call(big);
  const p=new Player();p.classList.add('player');game.qhly_changeDynamicSkin(p);
  assert.equal(p.dynamic._decadeSharedDynamic,true);p.stopDynamic();
});

test("arenaReady may define methods on a DOM prototype whose classList getter rejects the receiver", t=>{
  // Browser Player.prototype inherits Element.prototype.classList but has no native Element brand.
  const proto=lib.element.player;
  Object.defineProperty(proto,"classList",{configurable:true,get(){throw new TypeError("Illegal invocation");}});
  t.after(()=>delete proto.classList);
  const original=globalThis.setTimeout;
  try {
    globalThis.setTimeout=fn=>{fn();return 0;};
    assert.doesNotThrow(()=>lib.arenaReady.at(-1)());
  } finally {globalThis.setTimeout=original;}
  assert.equal(proto.playDynamic,playerPlayDynamic);
});
