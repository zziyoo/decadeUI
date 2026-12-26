import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../src/styles/layout.css',import.meta.url),'utf8');
function z(selector){
 const rule = css.split('}').find(rule=>rule.split('{')[0].trim().endsWith(selector));
 const value=rule?.split('{')[1]?.match(/z-index:\s*(\d+)/);
 return value?Number(value[1]):undefined;
}
test('顶层弹窗在游戏控制、普通对话框与连线之上',()=>{
 // 无名杀本体 menu.css 的 .popup-container 默认 z-index=10。
 const popup=z('#window > .popup-container:not(.hidden)')??10;
 assert.ok(popup>z('#arena > #dui-controls'));
 assert.ok(popup>z('#arena > .dialog'));
 assert.ok(popup>z('#decadeUI-canvas-arena'));
});

test('点绛唇的 body 级 MVP/战绩页面覆盖对局按钮、处理区和动画画布',()=>{
 const mvp=z('body > .mvpBg')??8;
 assert.ok(mvp>z('#arena > #dui-controls'));
 assert.ok(mvp>z('#arena.oblongcard:not(.chess) .handcards > .card'));
 assert.ok(mvp>z('#decadeUI-canvas-arena'));
});
