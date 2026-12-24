# SK 布局像素回归

这项离线检查有两个输入：已经能启动的 Chromium，以及 LayaAir 官方 2.10.0 的核心、动画模块。它不安装依赖，不连接外网，不读取或执行扩展随包的 Laya 文件。测试使用真实舞台、画布、WebGL 和扩展的预览入口；用可识别的单色 Sprite 代替骨骼解码，不能代替真实 SK、千幻或手机游戏验收。

1. 测试环境预备 Python、Playwright、Pillow 和 Chromium。将官方 [固定提交](https://github.com/layabox/LayaAir/tree/6759673ebabc09cc15c3a15dde47e155e53cd18f/build/js/libs/min) 的 `laya.core.min.js` 和 `laya.ani.min.js` 放进单独目录；脚本验证这两份文件的 SHA-256。
2. 在仓库根目录执行以下命令，提供本机路径：

   ```sh
   python tools/sk-layout/check_geometry.py --upstream /path/to/official-2.10.0 --chromium /path/to/chromium
   ```

   `--repo` 可指定要对照的完整源码检出目录；`--zoom`、`--dpr` 可重复指定以排查特定组合。
3. 默认进行 80/100/125/150% 界面缩放 × DPR 1/2；画布中心由截图像素测得，不用舞台报告坐标代替渲染结果。按本体的 body 宽高和 transform 缩放方式，每组检查定点、切换缩放后的非跟随锚点、窗口尺寸变化、区域跟随、预览边界、拖拽、面板单独改变大小、关闭后恢复全屏。100% 档另检查默认全屏画布不因这次修复强制提升为 DPR² 像素。

PR 自动检查单独在 Node 24 跑全量单测和生产构建，不部署。此浏览器探针需显式提供外部官方对照软件；未运行它的 CI 不能据此声称浏览器、随包运行库或实机通过。
