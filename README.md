## 扩展介绍

无名杀游戏的界面美化扩展

## 使用帮助

详细的配置说明请参考 `docs/` 目录：

- [卡牌皮肤注册](docs/card-skin-api.md) - 外部扩展注册卡牌皮肤的方法
- [前缀角标注册](docs/prefix-mark-api.md) - 武将前缀角标的配置方法
- [动态皮肤与扩展兼容 API](docs/dynamic-skin-api.md) - 动皮配置、共享 Canvas、新旧 API 兼容与换肤扩展迁移方法
- [露头头像配置](docs/outcrop-avatar-api.md) - 露头头像的目录结构和API
- [普通 Spine 与骨骼动画定位](docs/spine-positioning-api.md) - 全屏特效层、外部扩展播放 API 和定位系统说明
- [版本更新日志](docs/update.md) - 十周年UI版本更新日志
- [报错兜底处理](docs/secret.md) - 与无名杀版本不匹配下游玩方法

## 动态背景

进入“十周年UI设置 → 外观 → 动态背景”，可选择已配置的动态背景；选择“关闭”即可停止播放。

菜单列出的是背景配置，并不代表素材已安装。使用前请将对应的骨骼、图集和纹理放入下述目录；本仓库不附带这些可选背景的完整素材包。

动态背景列表来自 `src/skins/dynamicBackground.js` 中的 `dynamicBackgroundConfig`。新增配置示例：

```javascript
export const dynamicBackgroundConfig = {
	"显示名称": {
		name: "武将/皮肤/daiji",
		version: "4.0",
		x: [0, 0.5],
		y: [0, 0.5],
		scale: 1.5,
		beijing: {
			name: "武将/皮肤/beijing",
			version: "4.0",
			x: [0, 0.5],
			y: [0, 0.5],
			scale: 1.5,
		},
	},
};
```

骨骼资源放在 `assets/dynamic/` 下，`name` 填写相对路径，不需要扩展名。主体和 `beijing` 会在独立背景 Canvas 中分层循环播放，并自动响应窗口 resize。

### SK 预览兼容性

SK 在独立的内嵌文档中加载 LayaAir，只有渲染画布挂到游戏页面。运行库使用临时存储，避免改写游戏页面的舞台、视口和本地数据。启动前如果发现其他扩展已占用 Laya、Config 或同名画布，SK 会提示冲突并停止。脚本加载失败后可以重试。Spine 可独立使用。

单机播放指定 `pause: true` 时，最后一个持有暂停的 SK 实例结束才恢复游戏。加载失败、错误动作和单次播放超时会清理实例。主动循环或指定 `initPlay: false` 的调用方应在结束时调用句柄的 `end()`。

十周年的动态皮肤开关控制对局中的角色，包括千幻聆音选择的动皮。关闭后仍可独立预览。千幻 5.2.1T 首次初始化会写入开关，十周年会保留在本版本菜单中保存的选择。若旧设置在首次安装本版本之前已被覆盖，请重新选择一次。

[动画运行库与版权说明](docs/animation-runtimes.md)

完整改动见 [本次改动说明](docs/update.md)。

## 相关链接

- 无名杀游戏：https://github.com/libnoname/noname

## 相关人员

- 原创作者：短歌
- 手杀UI原作者：橙续缘
- 上上任维护者：[萌新（转型中）](https://github.com/mengxinzxz)
- 上任维护者：[点点](https://github.com/diandian157)
- 现任维护者：[子右](https://github.com/zziyoo)

## 许可证

GPL-3.0
