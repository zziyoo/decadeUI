/**
 * Keep compatibility z-order without a body-wide :has() selector.
 * Only observe direct body children and the small, external identity popup.
 * Ordinary card insertion in #arena is never observed by these callbacks.
 */
const installed = new WeakMap();

export function setupOverlayLayers(body) {
	if (!body || installed.has(body)) return;
	const isVisible = node => !node.classList.contains("hidden") && node.style.display !== "none";
	const isSkin = node => node.classList.contains("qh-skinchange-background") || node.classList.contains("qhly-chgskin-background");
	const isIdentity = node => node.classList.contains("dz-bigBg");

	function sync() {
		let identityOpen = false;
		let skinOpen = false;
		for (const node of body.children) {
			if (!isVisible(node)) continue;
			if (isSkin(node)) skinOpen = true;
			if (isIdentity(node) && node.querySelector(".dz_sel_identity_tip")) identityOpen = true;
		}
		body.classList.toggle("dui-dz-identity-tip-open", identityOpen);
		body.classList.toggle("dui-qhly-skin-window-open", skinOpen);
	}

	const popupObserver = new MutationObserver(sync);
	const childrenObserver = new MutationObserver(refresh);
	function refresh() {
		childrenObserver.disconnect();
		popupObserver.disconnect();
		childrenObserver.observe(body, { childList: true });
		for (const child of body.children) {
			childrenObserver.observe(child, { attributes: true, attributeFilter: ["class", "style"] });
			if (isIdentity(child)) popupObserver.observe(child, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
		}
		sync();
	}
	installed.set(body, { childrenObserver, popupObserver });
	refresh();
}
