import { dynamicBackgroundConfig } from "../skins/dynamicBackground.js";
import { SpineRenderer } from "./SpineRenderer.js";

const dynamicBackgroundItems = {
	off: "关闭",
	...Object.fromEntries(Object.keys(dynamicBackgroundConfig).map(name => [name, name])),
};

function getDocumentZoom() {
	const gameZoom = globalThis.game?.documentZoom;
	if (Number.isFinite(gameZoom) && gameZoom > 0) return gameZoom;
	const windowZoom = window.documentZoom;
	if (Number.isFinite(windowZoom) && windowZoom > 0) return windowZoom;
	const bodyZoom = parseFloat(window.getComputedStyle(document.body).zoom);
	return Number.isFinite(bodyZoom) && bodyZoom > 0 ? bodyZoom : 1;
}

function isMobileDevice() {
	return !!globalThis.lib?.device || /Android|iPhone|iPad|iPod|Mobile/i.test(globalThis.navigator?.userAgent || "");
}

function getMobileDeviceScale() {
	if (!isMobileDevice()) return 1;
	const scale = globalThis.game?.deviceZoom;
	return Number.isFinite(scale) && scale > 0 ? Math.min(scale, 1) : 1;
}

function getFullscreenViewportScale() {
	if (!isMobileDevice()) return 1;
	const deviceScale = getMobileDeviceScale();
	const viewport = globalThis.visualViewport;
	const width = viewport?.width || globalThis.innerWidth || document.documentElement.clientWidth || 1280;
	const height = viewport?.height || globalThis.innerHeight || document.documentElement.clientHeight || 720;
	return Math.min(deviceScale, width / 1280, height / 720, 1) * 0.8;
}

function syncBackgroundCanvasStyle(canvas) {
	if (!(canvas instanceof HTMLCanvasElement)) return false;
	const zoom = getDocumentZoom();
	const transform = zoom !== 1 ? `matrix(${1 / zoom}, 0, 0, ${1 / zoom}, 0, 0)` : "";
	const changed =
		canvas.style.position !== "fixed" ||
		canvas.style.width !== "100vw" ||
		canvas.style.height !== "100vh" ||
		canvas.style.transform !== transform;
	if (!changed) return false;
	Object.assign(canvas.style, {
		display: "block",
		position: "fixed",
		left: "0",
		top: "0",
		width: "100vw",
		height: "100vh",
		pointerEvents: "none",
		zIndex: "-1",
		transformOrigin: "left top",
		transform,
	});
	return true;
}

function getBackgroundViewportSize(canvas) {
	const rect = canvas?.getBoundingClientRect?.();
	return {
		width: rect?.width || canvas?.clientWidth || window.innerWidth || 1,
		height: rect?.height || canvas?.clientHeight || window.innerHeight || 1,
	};
}

function parseDynamicBackground(value) {
	if (!value || value === "off") return null;
	return dynamicBackgroundConfig[value] || null;
}

function createDynamicBackgroundController() {
	let animation = null;
	let playVersion = 0;

	const ensureAnimation = () => {
		if (animation) return animation;

		const canvas = document.createElement("canvas");
		canvas.id = "decadeUI-canvas-background";
		syncBackgroundCanvasStyle(canvas);
		document.body.appendChild(canvas);

		// 背景独占底层画布，主体与 beijing 分别选择对应版本的运行时。
		const renderer = new SpineRenderer(canvas, { dprAdaptive: true });
		const container = renderer.createContainer({ name: "dynamicBackground" });
		animation = { canvas, renderer, current: container.spineNodes, currentKey: null };

		const syncBackgroundViewport = force => {
			const styleChanged = syncBackgroundCanvasStyle(canvas);
			const viewport = getBackgroundViewportSize(canvas);
			const previous = animation.backgroundViewportSize;
			if (!force && !styleChanged && previous?.width === viewport.width && previous?.height === viewport.height) return;
			animation.backgroundViewportSize = viewport;
			renderer.resized = false;
			const mobileScale = getFullscreenViewportScale();
			for (const node of animation.current) {
				node._containerRect = viewport;
				if (node.meta.width !== undefined || node.meta.height !== undefined) continue;
				const scale = node.meta.scale ?? 1;
				node.scaleX = (Array.isArray(scale) ? scale[0] ?? 1 : scale) * mobileScale;
				node.scaleY = (Array.isArray(scale) ? scale[1] ?? 1 : scale) * mobileScale;
				node.scale = Math.max(node.scaleX, node.scaleY);
			}
		};
		container._beforeRender = () => syncBackgroundViewport(false);

		animation.stop = animation.stopSpineAll = () => {
			playVersion++;
			animation.currentKey = null;
			canvas.style.visibility = "hidden";
			renderer.stop();
			for (const node of [...animation.current]) {
				container.removeChild(node);
				node.destroy();
			}
		};

		animation.play = async function (configName) {
			const config = dynamicBackgroundConfig[configName];
			if (!config) {
				this.stopSpineAll();
				return console.warn(`[十周年UI] 未找到动态背景配置：${configName}`);
			}
			if (this.currentKey === configName) return;

			this.stopSpineAll();
			const currentPlayVersion = playVersion;
			this.currentKey = configName;

			const { beijing, ...foreground } = config;
			const sprites = [beijing, foreground]
				.filter(sprite => sprite?.name)
				.map(sprite => ({
					...sprite,
					name: `${window.decadeUIPath || ""}assets/dynamic/${sprite.name}`,
					skelType: sprite.skelType || (sprite.json ? "json" : "skel"),
					loop: true,
				}));
			// 并行加载、按图层顺序挂载。单层加载失败时另一层仍可播放。
			const loaded = await Promise.allSettled(sprites.map(sprite => renderer.loadSpineAssets(sprite.name, sprite.skelType, sprite.version)));
			for (const [index, sprite] of sprites.entries()) {
				if (currentPlayVersion !== playVersion) return;
				if (loaded[index].status === "rejected") {
					console.error(`[十周年UI] 动态背景资源加载失败：${sprite.name}`, loaded[index].reason);
					continue;
				}
				if (!loaded[index].value) continue;
				let node;
				try {
					node = await renderer.createSpineNode(sprite.name, sprite);
					if (!node) continue;
					if (currentPlayVersion !== playVersion) {
						node.destroy();
						return;
					}
					node._origMeta = { x: sprite.x ?? [0, 0.5], y: sprite.y ?? [0, 0.5] };
					node.opacity = sprite.opacity ?? 1;
					// 保持旧版背景默认播放第一个动作。
					renderer._setupAnimation(node, { ...sprite, action: sprite.action || node.skeleton.data.animations[0]?.name });
					container.addChild(node);
				} catch (error) {
					node?.destroy();
					console.error(`[十周年UI] 动态背景骨骼解析失败：${sprite.name}`, error);
				}
			}
			if (currentPlayVersion !== playVersion) return;
			if (!this.current.length) {
				this.currentKey = null;
				return console.error(`[十周年UI] 动态背景加载失败：${configName}`);
			}
			syncBackgroundViewport(true);
			canvas.style.visibility = "visible";
			renderer.start();
		};

		const handleViewportResize = () => syncBackgroundViewport(true);
		window.decadeUI?.bodySensor?.addListener?.(handleViewportResize, true);
		window.addEventListener("resize", handleViewportResize, { passive: true });
		window.visualViewport?.addEventListener?.("resize", handleViewportResize, { passive: true });
		if (window.ResizeObserver) {
			animation.backgroundResizeObserver = new ResizeObserver(handleViewportResize);
			animation.backgroundResizeObserver.observe(animation.canvas);
		}
		return animation;
	};

	return {
		get current() {
			return animation?.current;
		},
		get canvas() {
			return animation?.canvas;
		},
		play(configName) {
			return ensureAnimation().play(configName);
		},
		stopSpineAll() {
			return animation?.stopSpineAll?.();
		},
		stop() {
			return animation?.stopSpineAll?.();
		},
		getAnimation() {
			return animation;
		},
	};
}

function applyDynamicBackgroundConfig(value) {
	if (!parseDynamicBackground(value)) return void window.decadeUI?.backgroundAnimation?.stopSpineAll?.();
	window.decadeUI?.backgroundAnimation?.play(value);
}

const dynamicBackgroundAssets = dynamicBackgroundConfig;

export { applyDynamicBackgroundConfig, createDynamicBackgroundController, dynamicBackgroundAssets, dynamicBackgroundItems, parseDynamicBackground };
