"use strict";

/**
 * @fileoverview 动画播放器对象池，管理多个AnimationPlayer实例以提高性能
 */
import { lib, game, ui, get, ai, _status } from "noname";
import { AnimationPlayer } from "./AnimationPlayer.js";

// 首次加载卡牌资源时尚无 APNode，先返回句柄，加载后仍可用同一句柄停止。
export class PendingCardAnimation {
	constructor(player) {
		this.player = player;
		this.generation = player._cardGeneration;
		this.cancelled = false;
	}

	get completed() {
		return this.cancelled || this.player._cardReleased || this.generation !== this.player._cardGeneration || !!this.node?.completed;
	}

	stop() {
		if (this.completed) return null;
		this.cancelled = true;
		if (this.node) this.player.stopSpine(this.node);
		return this;
	}
}

/**
 * 动画播放器对象池类
 */
export class AnimationPlayerPool {
	/**
	 * @param {number} [size=1] - 池大小
	 * @param {string} pathPrefix - 资源路径前缀
	 * @param {string} [thisName] - 池名称
	 */
	constructor(size, pathPrefix, thisName) {
		if (!self.spine) {
			console.error("spine 未定义.");
			return;
		}
		this.name = thisName;
		this.size = size || 1;
		this.pathPrefix = pathPrefix;
		this.animations = [];
		this.assetTypes = new Map();
	}

	/**
	 * 加载骨骼资源到所有播放器
	 * @param {string} filename - 骨骼文件名
	 * @param {string} skelType - 骨骼类型
	 * @param {Function} [onload] - 加载成功回调
	 * @param {Function} [onerror] - 加载失败回调
	 */
	loadSpine(filename, skelType, onload, onerror) {
		this.assetTypes.set(filename, skelType || "skel");
		onload?.();
	}

	hasSpine(filename) {
		return this.assetTypes.has(filename) || this.animations.some(ap => ap.hasSpine(filename));
	}

	createPlayer(element) {
		if (this.animations.length >= this.size) return null;
		let ap = this.idlePlayer;
		this.idlePlayer = null;
		if (ap && (!ap.gl || ap.gl.isContextLost?.())) {
			ap.destroy();
			ap = null;
		}
		ap ||= new AnimationPlayer(this.pathPrefix);
		if (!ap.gl) return null;
		ap._cardGeneration = (ap._cardGeneration ?? 0) + 1;
		ap._cardReleased = false;
		ap.resized = false;
		ap._cardElement = element;
		ap.canvas.style.visibility = "hidden";
		ap.canvas.style.backgroundColor = "transparent";
		ap._pendingCardLoads = new Map();
		ap.onIdle = () => {
			if (!ap._pendingCardLoads.size) this.releasePlayer(ap);
		};
		this.animations.push(ap);
		element._ap = ap;
		element.appendChild(ap.canvas);
		return ap;
	}

	releasePlayer(ap) {
		if (!ap || ap._cardReleased) return;
		const reusable = !ap.running && ap.nodes.length === 0 &&
			ap._pendingCardLoads.size === 0 && ap.gl && !ap.gl.isContextLost?.();
		ap._cardReleased = true;
		ap._pendingCardLoads.clear();
		const element = ap._cardElement;
		if (element?._ap === ap) delete element._ap;
		const index = this.animations.indexOf(ap);
		if (index !== -1) this.animations.splice(index, 1);
		ap._cardElement = null;
		ap.onIdle = null;
		ap.canvas.style.visibility = "hidden";
		// 原版卡牌池复用 WebGL；连续出牌不应反复创建、loseContext。
		// 保留一份闲置实例，超额、失效或仍有在途加载的实例照旧销毁。
		if (reusable && !this.idlePlayer) {
			ap.canvas.remove();
			this.idlePlayer = ap;
		} else ap.destroy();
	}

	playOnPlayer(ap, element, animation, position) {
		const sprite = typeof animation === "string" ? { name: animation } : { ...animation };
		if (ap.hasSpine(sprite.name)) return ap.playSpine(sprite, position);
		const handle = new PendingCardAnimation(ap);
		const request = { sprite, position, handle };
		const pending = ap._pendingCardLoads.get(sprite.name);
		if (pending) {
			pending.push(request);
			return handle;
		}
		const requests = [request];
		ap._pendingCardLoads.set(sprite.name, requests);
		const fileType = this.assetTypes.get(sprite.name) || sprite.skelType || (sprite.json ? "json" : "skel");
		const generation = ap._cardGeneration;
		const finish = loaded => {
			if (ap._cardGeneration !== generation || ap._cardReleased) return;
			ap._pendingCardLoads.delete(sprite.name);
			if (ap._cardReleased || !element.isConnected) return this.releasePlayer(ap);
			for (const request of requests) {
				if (request.handle.completed) continue;
				if (loaded) {
					try {
						request.handle.node = ap.playSpine(request.sprite, request.position);
					} catch (error) {
						console.warn("[AnimationPlayerPool] 卡牌动画播放失败", sprite.name, error);
					}
				}
				if (!request.handle.node) request.handle.cancelled = true;
			}
			if (!ap.running && !ap._pendingCardLoads.size) this.releasePlayer(ap);
		};
		ap.loadSpine(sprite.name, fileType, () => finish(true), () => finish(false));
		return handle;
	}

	stopSpineAll() {
		for (const player of this.animations) {
			for (const requests of player._pendingCardLoads.values()) {
				for (const request of requests) request.handle.stop();
			}
			player.stopSpineAll();
		}
	}

	/**
	 * 在指定元素上播放骨骼动画
	 * @param {HTMLElement} element - 目标元素
	 * @param {string|Object} animation - 动画名称或配置
	 * @param {Object} [position] - 位置配置
	 */
	playSpineTo(element, animation, position) {
		if (!(element instanceof HTMLElement) || !animation) return;
		if (position?.parent) {
			position.parent = undefined;
		}

		// 复用已绑定的播放器
		if (element._ap?.canvas?.parentNode === element && this.animations.includes(element._ap)) {
			return this.playOnPlayer(element._ap, element, animation, position);
		}

		const ap = this.createPlayer(element);
		if (!ap) return console.error(`spine: ${this.name || ""} 可用动画播放组件不足`);
		return this.playOnPlayer(ap, element, animation, position);
	}
}
