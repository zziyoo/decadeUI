# 动画运行库与版权说明

发行包在 `src/libs/` 中包含下列第三方文件，许可文本随包保存在 [licenses](../src/libs/licenses/) 中。项目根目录的 GPL 声明仅代表项目自身的许可选择。第三方代码须分别核对上游条款。

| 随包文件 | 上游项目及分支 | 著作权人 | 随包文本 |
| --- | --- | --- | --- |
| `spine.js` | [Spine Runtimes 3.6](https://github.com/EsotericSoftware/spine-runtimes/blob/3.6/LICENSE) | Esoteric Software | [3.6](../src/libs/licenses/Spine-3.6.txt) |
| `spine_3_7.js`、`spine_3_8.js`、`spine_4_0_64.js` | [3.7](https://github.com/EsotericSoftware/spine-runtimes/blob/3.7/LICENSE)、[3.8](https://github.com/EsotericSoftware/spine-runtimes/blob/3.8/LICENSE)、[4.0](https://github.com/EsotericSoftware/spine-runtimes/blob/4.0/LICENSE) | Esoteric Software LLC | [三个分支相同的文本](../src/libs/licenses/Spine-3.7.txt) |
| `spine_4_1.js` | [Spine Runtimes 4.1](https://github.com/EsotericSoftware/spine-runtimes/blob/4.1/LICENSE) | Esoteric Software LLC | [4.1](../src/libs/licenses/Spine-4.1.txt) |
| `laya.core.min.js`、`laya.ani.min.js` | [LayaAir Engine 2.10.0](https://github.com/layabox/LayaAir/blob/LayaAir_2.10.0/LICENSE) | 搜游网络科技（北京）有限公司 | [引擎软件使用声明](../src/libs/licenses/LayaAir-2.10.0.md) |

## 发布核验

表中分支用于定位上游声明。Spine 版本取自项目运行时映射，LayaAir 核心自报 2.10.0，动画模块未单独标明版本。这些信息不能证明随包脚本与上游特定提交完全一致。当前集成使用多个 Spine 全局名称，在加载时补充 Matrix4 方法。SK 在独立文档中加载 LayaAir，并为实例添加解析错误处理。

发布前请维护者确认各脚本的取得来源、准确版本、构建及修改记录和分发依据，尤其是 [Spine Editor 协议第 2 节](https://esotericsoftware.com/spine-editor-license) 及各运行库许可的适用条件，以及 LayaAir 对修改、署名和技术支持标识的要求。随包附上声明不代表已取得特定授权。
