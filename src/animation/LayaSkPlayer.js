import { lib, game, _status } from "noname";
import { dynamicCanvasLayers } from "./containerConfig.js";

let loadPromise = null;
let runtimeFrame = null;
let loadedCore = null;
const pauseHolders = new Set();
const SK_TIMEOUT = 30000;
let ownedContext = null;
let sharedPlayer = null;
let skHandleId = 0;

function extensionBasePath() {
	return window.decadeUIPath || `${lib.assetURL || ""}extension/十周年UI/`;
}

// Only the single flight below may inject these scripts. A failed load must
// not leave a dead script node that a later attempt waits on indefinitely.
function loadScript(doc, url) {
	return new Promise((resolve, reject) => {
		const script = doc.createElement("script");
		script.src = url;
		script.onload = () => resolve();
		script.onerror = () => {
			script.remove();
			reject(new Error(`无法加载 Laya 脚本：${url}`));
		};
		doc.head.appendChild(script);
	});
}

function ensureSkSuffix(path) {
	if (!path || /\.[a-z0-9]+(?:[?#].*)?$/i.test(path)) return path;
	return `${path}.sk`;
}

function resolveSkPath(path) {
	if (/^(?:https?:|file:|data:|blob:|\/)/i.test(path)) return path;
	if (path.startsWith(extensionBasePath())) return path;
	if (path.startsWith("extension/")) return `${lib.assetURL || ""}${ensureSkSuffix(path)}`;
	return `${extensionBasePath()}${ensureSkSuffix(path)}`;
}

// Pointer/element coordinates are screen CSS pixels. The logical Stage and the
// drawing buffer are not interchangeable (high DPI or Laya's deferred resize).
function getStageScale(player) {
	const rect = player.canvas?.getBoundingClientRect?.();
	if (!rect?.width || !rect.height) return { x: 1, y: 1, value: 1 };
	const x = (player.stage?.designWidth || rect.width) / rect.width;
	const y = (player.stage?.designHeight || rect.height) / rect.height;
	return { x, y, value: Math.min(x, y) };
}

function conflict() {
	return new Error("Laya 全局环境或画布已被占用，已停用本次 SK 播放");
}

function hasConflictingCanvas() {
	return document.getElementById("layaCanvas") || document.getElementById(dynamicCanvasLayers.upper.layaCanvasId);
}

function ownsCurrentStage() {
	return ownedContext && runtimeFrame?.contentWindow?.Laya === ownedContext.runtime && ownedContext.runtime.stage === ownedContext.stage;
}

// Laya 2.10 会改写 window.stage、viewport、body 以及同源的 localStorage.laya。
// 在独立文档启动，存储探测只接触帧内临时数据。游戏页面只接收生成的画布。
function createRuntimeFrame() {
	const frame = document.createElement("iframe");
	frame.setAttribute("aria-hidden", "true");
	frame.tabIndex = -1;
	frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;opacity:0;pointer-events:none";
	document.body.appendChild(frame);
	try {
		const values = new Map();
		Object.defineProperty(frame.contentWindow, "localStorage", { value: {
			getItem: key => values.get(key) ?? null,
			setItem: (key, value) => values.set(key, String(value)),
			removeItem: key => values.delete(key),
			clear: () => values.clear(),
		} });
		return frame;
	} catch (error) {
		frame.remove();
		throw error;
	}
}

async function createContext() {
	const base = extensionBasePath();
	if (window.Laya != null || window.Config != null || hasConflictingCanvas()) throw conflict();
	runtimeFrame ??= createRuntimeFrame();
	const realm = runtimeFrame.contentWindow;
	if (!loadedCore) {
		await loadScript(realm.document, base + "src/libs/laya.core.min.js");
		if (!realm.Laya?.init || !realm.Laya.Config || realm.Laya.Config !== realm.Config) throw conflict();
		loadedCore = realm.Laya;
	}
	if (!loadedCore.Templet) await loadScript(realm.document, base + "src/libs/laya.ani.min.js");
	if (realm.Laya !== loadedCore || realm.Config !== loadedCore.Config || loadedCore.stage || hasConflictingCanvas()) throw conflict();
	if (!loadedCore.Templet) throw new Error("Laya runtime loaded but Templet is unavailable");
	const { Browser, Config, WebGL } = loadedCore;
	Config.isAlpha = true;
	Config.isAntialias = true;
	loadedCore.init(Browser.clientWidth, Browser.clientHeight, WebGL);
	const stage = loadedCore.stage;
	const canvas = loadedCore.Render?.canvas;
	if (!stage || !canvas) throw new Error("Laya 初始化未生成独立的舞台和画布");
	canvas.id = dynamicCanvasLayers.upper.layaCanvasId;
	canvas.classList.add("decade-laya-sk-canvas");
	canvas.style.zIndex = String(dynamicCanvasLayers.upper.layaCssZIndex);
	canvas.style.pointerEvents = "none";
	stage.scaleMode = "exactfit";
	stage.bgColor = null;
	document.body.appendChild(canvas);
	ownedContext = { runtime: loadedCore, stage, canvas };
	return ownedContext;
}

function ensureContext() {
	if (ownedContext && !ownsCurrentStage()) return Promise.reject(conflict());
	if (!loadPromise) loadPromise = createContext().catch(error => {
		// 动画脚本网络失败可复用已加载的核心，其他半初始化状态重新建帧。
		if (!loadedCore || loadedCore.stage || loadedCore.Templet) {
			runtimeFrame?.remove();
			runtimeFrame = null;
			loadedCore = null;
		}
		loadPromise = null;
		throw error;
	});
	return loadPromise;
}

class LayaSkInstance {
	constructor(player, path, options = {}) {
		this.player = player;
		this.runtime = player.runtime;
		this.stage = player.stage;
		this.id = skHandleId++;
		this.path = resolveSkPath(path);
		this.options = options;
		this.loop = !!options.loop;
		this.keepOnly = this.loop ? false : !!options.keepOnly;
		this.initPlay = options.initPlay !== false;
		this.followed = !!options.followed;
		this.beginIndex = typeof options.beginIndex === "number" ? options.beginIndex : 0;
		this.currentIndex = this.beginIndex - 1;
		this.endIndex = typeof options.endIndex === "number" ? options.endIndex : null;
		this.scale = options.scale ?? 1;
		this.scaleWithElement = !!options.scaleWithElement;
		this.baseReferenceRect = null;
		this.speed = options.speed ?? 1;
		this.alpha = options.alpha ?? options.opacity ?? 1;
		this.offset = options.offset || { x: 0, y: 0 };
		this.fixedPos = Array.isArray(options.pos) ? options.pos : null;
		this.referenceElement = options.pos instanceof HTMLElement ? options.pos : typeof options.pos === "string" ? document.querySelector(options.pos) : null;
		this.onReady = options.onReady;
		this.onPlay = options.onPlay;
		this.onEnd = options.onEnd;
		this.onError = options.onError;
		this.completed = false;
		this.destroyed = false;
		this.armature = null;
		this.templet = options.templet || new this.runtime.Templet();
		this.ready = new Promise(resolve => (this._resolveReady = resolve));
		// 缓存命中时 loadAni 可能同步发出完成或错误事件，先登记以免销毁后重新插入。
		player.records.set(this.id, this);
		try {
			this._bindEvents();
			if (!options.templet) this._guardParsing();
			this._acquirePause();
			this._watch("加载");
			this.templet.loadAni(this.path);
		} catch (error) {
			this._onLoadError(error);
		}
	}

	// 随附 Templet 的二进制解析和纹理解析分别在两个异步回调执行，
	// 损坏的文件可能直接抛错而不发 ERROR。只包装本实例拥有的模板。
	_guardParsing() {
		const template = this.templet;
		for (const key of ["onComplete", "_textureComplete"]) {
			const parse = template[key];
			if (typeof parse !== "function") continue;
			template[key] = (...args) => {
				if (this.destroyed) return;
				try {
					return parse.apply(template, args);
				} catch (error) {
					this._onLoadError(error);
				}
			};
		}
	}

	_watch(phase, timeout = SK_TIMEOUT) {
		clearTimeout(this._watchdog);
		this._watchdog = setTimeout(() => this._onLoadError(new Error("SK " + phase + "超时")), timeout);
	}

	_bindEvents() {
		const { Event } = this.runtime;
		this.templet.on(Event.COMPLETE, this, this._onLoadComplete);
		this.templet.on(Event.ERROR, this, this._onLoadError);
	}

	_offEvents() {
		const { Event } = this.runtime;
		this.templet?.off?.(Event.COMPLETE, this, this._onLoadComplete);
		this.templet?.off?.(Event.ERROR, this, this._onLoadError);
		this._offStopped();
	}

	_offStopped() {
		const { Event } = this.runtime;
		this.armature?.off?.(Event.STOPPED, this, this._onStopped);
		this.armature?.off?.(Event.STOPPED, this, this.end);
	}

	/** 调用外部回调；回调抛错只记录，不能打断实例清理、ready 完成和对局恢复。 */
	_safeCall(name, ...args) {
		try {
			return this[name]?.(...args);
		} catch (error) {
			console.error(`[LayaSkPlayer] ${name} 回调抛出异常:`, error);
		}
	}

	_acquirePause() {
		if (!this.options.pause || _status.connectMode || !game.pause2) return;
		if (!pauseHolders.size) {
			if (_status.paused2) return; // 菜单或其他扩展已暂停，本播放器无权恢复
			game.pause2();
		}
		pauseHolders.add(this);
	}

	_releasePause() {
		if (pauseHolders.delete(this) && !pauseHolders.size) game.resume2?.();
	}

	_onLoadError(error) {
		if (this.destroyed || this._failing) return;
		this._failing = true;
		console.error("[LayaSkPlayer] SK 加载或播放失败:", this.path, error);
		try {
			this._safeCall("onError", error);
		} finally {
			this.end();
		}
	}

	_onLoadComplete() {
		if (this.destroyed || this.armature) return;
		clearTimeout(this._watchdog);
		try {
			try {
				this.armature = this.templet.buildArmature(1);
			} catch {
				this.armature = this.templet.buildArmature(0);
			}
			if (!this.armature) throw new Error("SK 未创建骨骼");
			this.setScale(this.scale);
			this.setSpeed(this.speed);
			this.setAlpha(this.alpha);
			this.updatePosition();
			this.stage.addChild(this.armature);
			this._safeCall("onReady", this.armature, this);
			if (this.destroyed) return;
			if (this.initPlay) this.play(this.options.action, this.loop);
			if (this.destroyed) return;
			if (this.followed) this.startPositionUpdate();
			this._resolveReady(this);
		} catch (error) {
			this._onLoadError(error);
		}
	}

	getActions() {
		const armature = this.armature;
		if (!armature) return [];
		const count = armature.getAnimNum?.() || this.templet?.getAnimNum?.() || 0;
		const names = [];
		for (let i = 0; i < count; i++) {
			const name = armature.getAniNameByIndex?.(i) || this.templet?.getAniNameByIndex?.(i);
			names.push(name || String(i));
		}
		return names;
	}

	play(action = this.options.action, loop = this.loop) {
		if (!this.armature) return this;
		this.loop = !!loop;
		if (action === undefined || action === null || action === "") return this.playNext();
		const value = typeof action === "string" && /^\d+$/.test(action) ? Number(action) : action;
		return this._playAction(value, false);
	}

	playNext() {
		if (!this.armature) return this;
		return this._playAction(++this.currentIndex, true);
	}

	_playAction(action, sequence) {
		try {
			this._offStopped();
			clearTimeout(this._watchdog);
			const actions = this.getActions();
			const index = typeof action === "string" ? actions.indexOf(action) : action;
			const limit = this.endIndex ?? actions.length;
			if (sequence && (!Number.isInteger(this.beginIndex) || this.beginIndex < 0 ||
				!Number.isInteger(limit) || limit > actions.length || this.beginIndex >= limit)) {
				throw new RangeError("SK 动作区间无效");
			}
			if (!Number.isInteger(index) || index < 0 || index >= actions.length) throw new RangeError("SK 动作不存在：" + action);
			this._safeCall("onPlay", this.armature, this);
			if (this.destroyed) return this;
			const repeat = !sequence && this.loop;
			if (!repeat) {
				this.armature.once(this.runtime.Event.STOPPED, this, this._onStopped, [sequence ? limit : null]);
				const duration = this.templet.getAniDuration?.(index) || 0;
				const expected = this.speed > 0 ? duration / this.speed : 0;
				this._watch("播放", Math.max(SK_TIMEOUT, expected * 2 + 5000));
			}
			this.armature.play(action, repeat);
		} catch (error) {
			this._onLoadError(error);
		}
		return this;
	}

	_onStopped(limit) {
		if (this.destroyed) return;
		clearTimeout(this._watchdog);
		if (limit != null && this.currentIndex + 1 < limit) return this.playNext();
		if (limit != null && this.loop) {
			this.currentIndex = this.beginIndex - 1;
			return this.playNext();
		}
		if (this.keepOnly) this._releasePause();
		else this.end();
	}

	startPositionUpdate() {
		if (!this.referenceElement || !this.armature || this.positionLoop) return;
		this.positionLoop = true;
		this.runtime.timer.frameLoop(1, this, this.updatePosition);
	}

	stopPositionUpdate() {
		if (!this.positionLoop) return;
		this.runtime.timer.clear(this, this.updatePosition);
		this.positionLoop = false;
	}

	setTargetElement(element) {
		this.referenceElement = element instanceof HTMLElement ? element : typeof element === "string" ? document.querySelector(element) : null;
		this.baseReferenceRect = null;
		this.updatePosition();
		if (this.followed) this.startPositionUpdate();
		return this;
	}

	setScale(scale) {
		this.scale = scale;
		this.applyScale();
		return this;
	}

	getElementScaleRatio() {
		if (!this.scaleWithElement || !this.referenceElement) return 1;
		const rect = this.referenceElement.getBoundingClientRect();
		if (!rect.width || !rect.height) return 1;
		if (!this.baseReferenceRect) this.baseReferenceRect = { width: rect.width, height: rect.height };
		const sx = rect.width / (this.baseReferenceRect.width || rect.width);
		const sy = rect.height / (this.baseReferenceRect.height || rect.height);
		return Math.min(sx || 1, sy || 1);
	}

	applyScale() {
		if (!this.armature) return;
		const canvasScale = getStageScale(this.player).value;
		const ratio = this.getElementScaleRatio();
		if (Array.isArray(this.scale)) this.armature.scale((this.scale[0] ?? 1) * canvasScale * ratio, (this.scale[1] ?? 1) * canvasScale * ratio);
		else this.armature.scale((this.scale ?? 1) * canvasScale * ratio, (this.scale ?? 1) * canvasScale * ratio);
	}

	setSpeed(speed = 1) {
		this.speed = speed;
		this.armature?.playbackRate?.(speed);
		return this;
	}

	setAlpha(alpha = 1) {
		this.alpha = alpha;
		if (this.armature) this.armature.alpha = alpha;
		return this;
	}

	setPosition(x, y) {
		this.fixedPos = [x, y];
		this.updatePosition();
		return this;
	}

	updatePosition() {
		if (!this.armature) return;
		this.applyScale();
		const canvas = this.player.canvas;
		const canvasRect = canvas?.getBoundingClientRect?.() || { left: 0, top: 0, width: 1, height: 1 };
		const canvasScale = getStageScale(this.player);
		if (this.fixedPos) {
			this.armature.visible = true;
			this.armature.pos(this.fixedPos[0] * canvasScale.x, this.fixedPos[1] * canvasScale.y);
			return;
		}
		if (!this.referenceElement) return;
		if (!this.referenceElement.isConnected) {
			this.armature.visible = false;
			return;
		}
		this.armature.visible = true;
		const elemRect = this.referenceElement.getBoundingClientRect();
		const centerX = elemRect.left + elemRect.width / 2;
		const centerY = elemRect.top + elemRect.height / 2;
		this.armature.pos((centerX - canvasRect.left) * canvasScale.x + (this.offset.x || 0) * canvasScale.x, (centerY - canvasRect.top) * canvasScale.y + (this.offset.y || 0) * canvasScale.y);
	}

	end() {
		if (this.completed) return this;
		this.completed = true;
		try {
			this.destroy();
			this._safeCall("onEnd");
		} finally {
			// 无论清理或 onEnd 是否出错，都必须解除暂停，否则对局会永久停住
			this._releasePause();
		}
		return this;
	}

	destroy() {
		if (this.destroyed) return this;
		this.destroyed = true;
		clearTimeout(this._watchdog);
		// 未经 end() 直接销毁时也要解除暂停（end() 自己会在 onEnd 之后解除）
		if (!this.completed) this._releasePause();
		this._resolveReady?.(null);
		this.player.records.delete(this.id);
		try {
			this.stopPositionUpdate();
			this._offEvents();
		} catch (error) {
			console.warn("[LayaSkPlayer] 解绑事件失败", error);
		}
		try {
			this.armature?.stop?.();
			this.armature?.removeSelf?.();
			this.armature?.removeChildren?.();
			this.armature?.destroy?.(true);
		} catch (error) {
			console.warn("[LayaSkPlayer] armature destroy failed:", error);
		}
		try {
			this.templet?.destroy?.();
		} catch (error) {
			console.warn("[LayaSkPlayer] templet destroy failed:", error);
		}
		this.armature = null;
		this.templet = null;
		return this;
	}
}

class LayaSkPlayer {
	constructor() {
		this.ready = null;
		this.canvas = null;
		this.records = new Map();
		this._resizeHandler = () => this.resize();
	}

	async init() {
		if (this.ready && this.stage && !ownsCurrentStage()) throw conflict();
		if (!this.ready) this.ready = ensureContext().then(({ runtime, stage, canvas }) => {
			this.runtime = runtime;
			this.stage = stage;
			this.canvas = canvas;
			this.resize();
			if (!this._resizeBound) {
				window.addEventListener("resize", this._resizeHandler);
				lib.onresize?.push?.(this._resizeHandler);
				if (typeof ResizeObserver !== "undefined") {
					this._viewportObserver = new ResizeObserver(this._resizeHandler);
					this._viewportObserver.observe(canvas);
				}
				this._resizeBound = true;
			}
			return this;
		}).catch(error => {
			this.ready = null;
			throw error;
		});
		return this.ready;
	}

	mountViewport(parent = document.body) {
		if (!ownsCurrentStage() || !this.canvas || !parent) return;
		parent.appendChild(this.canvas);
		this.canvas.classList.toggle("decade-sk-preview-canvas", parent !== document.body);
		this.resize();
	}

	resize() {
		if (!this.stage || !ownsCurrentStage()) return;
		const rect = this.canvas.getBoundingClientRect?.();
		if (!rect?.width || !rect.height) return;
		// The embedding document owns the displayed rectangle, including body zoom.
		// Only Laya resizes its drawing buffer; never fight its next-frame matrix.
		// Preview used a high-DPI buffer. Fullscreen historically did not request
		// DPR upsampling: preserve that budget and leave Laya's retina policy alone.
		const dpr = this.canvas.parentNode === document.body ? 1 : (window.devicePixelRatio || 1);
		const width = Math.max(1, Math.round(rect.width * dpr));
		const height = Math.max(1, Math.round(rect.height * dpr));
		if (this.stage.designWidth !== width || this.stage.designHeight !== height) this.stage.size(width, height);
		for (const record of this.records.values()) record.updatePosition();
	}

	async playSkel(path, options = {}) {
		await this.init();
		return new LayaSkInstance(this, path, options);
	}

	clearSkel(instance) {
		Promise.resolve(instance).then(handle => handle?.end?.());
	}

	clearAll() {
		for (const record of [...this.records.values()]) record.end();
	}
}

function getLayaSkPlayer() {
	if (!sharedPlayer) sharedPlayer = new LayaSkPlayer();
	return sharedPlayer;
}

async function playSkel(path, options) {
	return getLayaSkPlayer().playSkel(path, options);
}

export { LayaSkPlayer, LayaSkInstance, getLayaSkPlayer, playSkel, resolveSkPath };
