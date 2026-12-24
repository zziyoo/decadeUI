"""Offline Chromium pixel regression (Playwright + Pillow). See README.md in this folder."""
import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from urllib.parse import urlparse

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

cli = argparse.ArgumentParser()
cli.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[2])
cli.add_argument("--upstream", type=Path, required=True)
cli.add_argument("--chromium", required=True)
cli.add_argument("--zoom", type=float, action="append", help="optional zoom filters")
cli.add_argument("--dpr", type=int, action="append", help="optional density filters")
args = cli.parse_args()
base = "https://sk-probe.invalid"
digests = {
    "laya.core.min.js": "73fd34990db8aee899b2d085b82750febf6a3e0e63c3515d536c1611f2bb39d3",
    "laya.ani.min.js": "927dbb42c4db3cafe65ea8fe0432cbdbb6d648aa8c5cd854a19939c61f94613d",
}
upstream = {k: (args.upstream / k).read_bytes() for k in digests}
for name, data in upstream.items():
    if sha256(data).hexdigest() != digests[name]:
        raise ValueError("Expected official 2.10.0: " + name)

# No network passthrough, game credentials, external skins, or vendored engine.
modules = {"src/animation/" + k + ".js" for k in [
    "LayaSkPlayer", "containerConfig", "SharedDynamicPlayer", "SpineRenderer", "SpineMask",
]} | {"src/skins/decadeAnimationTools.js", "src/config/dynamicSkinPreference.js"}
html = """<!doctype html><html><head><link rel="stylesheet" href="/src/styles/extension.css">
<script type="importmap">{"imports":{"noname":"/noname.js"}}</script>
<style>html{overflow:hidden;height:100%}body{margin:0;background:#000;transform-origin:0 0} .decade-preview-stage{position:absolute;left:95px;top:65px;width:320px;height:220px}
#arena{position:absolute;left:130px;top:110px;width:100px;height:80px}</style>
</head><body><div id="arena"></div></body></html>"""
noname = """export const lib={assetURL:"/",config:{},onresize:[]},ui={},get={},ai={},_status={};
export const game={getFileList:(p,cb)=>cb([],["marker.sk"]),saveConfig:()=>{}};"""

def route(request):
    u = urlparse(request.request.url)
    path = u.path.lstrip("/")
    if u.hostname != "sk-probe.invalid":
        return request.abort()
    if not path:
        return request.fulfill(content_type="text/html", body=html)
    if path == "noname.js":
        return request.fulfill(content_type="text/javascript", body=noname)
    if path == "src/styles/extension.css":
        return request.fulfill(content_type="text/css", body=(args.repo / path).read_bytes())
    if path in modules:
        return request.fulfill(content_type="text/javascript", body=(args.repo / path).read_bytes())
    if path in {"src/libs/" + k for k in digests}:
        return request.fulfill(content_type="text/javascript", body=upstream[Path(path).name])
    return request.abort()

def settle(page):
    # Wait for Laya's own frame updates and the following browser paint.
    page.evaluate("""()=>new Promise((resolve,reject)=>{
        const deadline=setTimeout(()=>reject(Error("Laya frame timeout")),3000);
        p.runtime.timer.frameOnce(3, null, ()=>requestAnimationFrame(()=>{
            clearTimeout(deadline);
            resolve();
        }));
    })""")

def marker(page):
    settle(page)
    im = Image.open(BytesIO(page.screenshot(scale="css"))).convert("RGB")
    red, green, blue = im.split()
    band = lambda a: a.point(lambda n: 255 if n > 210 else 0)
    box = ImageChops.multiply(ImageChops.multiply(band(red), band(blue)), band(ImageChops.invert(green))).getbbox()
    return [(box[0]+box[2]-1)/2, (box[1]+box[3]-1)/2] if box else None

def rect(page, selector):
    return page.locator(selector).evaluate("(e)=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height]}")

def centre(r):
    return [r[0]+r[2]/2, r[1]+r[3]/2]

errors = []
checked = 0
def check(label, actual, expected, tol=2):
    global checked
    checked += 1
    if actual is None or len(actual) != len(expected) or any(abs(a-b)>tol for a,b in zip(actual,expected)):
        errors.append((label, actual, expected))
        print("FAIL", label, actual, expected, flush=True)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, headless=True,
                                 args=["--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"])
    print("Chromium", browser.version, flush=True)
    for zoom in args.zoom or [0.8, 1, 1.25, 1.5]:
        for dpr in args.dpr or [1, 2]:
            page = browser.new_page(viewport={"width":1000,"height":640},device_scale_factor=dpr)
            page.route("**/*", route)
            page.goto(base)
            page.evaluate("""async z=>{
                const {game,lib}=await import("noname");
                // Mirror ui.updatez and the order of callbacks in ui.updatex.
                window.setGameZoom=value=>{
                    game.documentZoom=value;
                    const root=document.documentElement;
                    Object.assign(document.body.style,{
                        width:Math.round(root.offsetWidth/value)+"px",
                        height:Math.round(root.offsetHeight/value)+"px",
                        transform:value===1?"":"scale("+Math.floor(value*100)/100+")"
                    });
                };
                setGameZoom(z);
                window.addEventListener("resize",()=>{
                    lib.onresize.forEach(cb=>cb());
                    setGameZoom(game.documentZoom);
                });
                window.decadeUIPath="/";window.decadeUI={};
                const mod=await import("/src/animation/LayaSkPlayer.js");window.p=mod.getLayaSkPlayer();await p.init();
                const L=p.runtime;L.Templet=class extends L.EventDispatcher{
                    loadAni(){this.event(L.Event.COMPLETE)} destroy(){}
                    buildArmature(){let s=new L.Sprite();s.graphics.drawRect(-8,-8,17,17,"#ff00ff");
                        s.play=()=>{};s.getAnimNum=()=>1;s.getAniNameByIndex=()=>"marker";return s;}
                };
                window.play=pos=>p.playSkel("marker.sk",{pos,followed:!Array.isArray(pos),initPlay:false});
                window.fixed=await play([900,510]);await fixed.ready;
                window.tools=(await import("/src/skins/decadeAnimationTools.js")).setupDecadeAnimationTools();
            }""", zoom)
            case = f"zoom {zoom} DPR {dpr}"
            check(case+" fixed", marker(page), [900,510])
            # At 100% preserve legacy full-screen resolution; do not allocate DPR² pixels
            # simply because presentation coordinates moved into the host document.
            if zoom == 1:
                check(case+" default full-screen pixel budget",page.evaluate("()=>[p.canvas.width,p.canvas.height]"),[1000,640],1)
            page.set_viewport_size({"width":1200,"height":660})
            check(case+" resize fixed", marker(page), [900,510])
            page.evaluate("async()=>{fixed.destroy();window.track=await play(document.querySelector('#arena'));await track.ready}")
            check(case+" arena follow", marker(page), centre(rect(page,"#arena")))
            page.eval_on_selector("#arena", "e=>e.style.left='255px'")
            check(case+" arena moved", marker(page), centre(rect(page,"#arena")))
            page.evaluate("()=>{track.destroy();tools.openPreview()}")
            page.locator("button.decade-preview-resource.sk").evaluate("e=>e.click()")
            stage = ".decade-preview-stage"
            canvas = stage+" canvas.decade-laya-sk-canvas"
            page.locator(canvas).wait_for(state="attached")
            settle(page)
            check(case+" preview bounds", rect(page,canvas), rect(page,stage), 1.1)
            anchor = centre(rect(page,stage))
            check(case+" preview center", marker(page), anchor)
            page.mouse.move(*anchor);page.mouse.down();page.mouse.move(anchor[0]+24,anchor[1]+12);page.mouse.up()
            check(case+" preview drag", marker(page), [anchor[0]+24,anchor[1]+12])
            page.eval_on_selector(stage,"e=>{e.style.width='286px';e.style.height='195px'}")
            # No window resize: the panel can change size via layout alone.
            settle(page)
            check(case+" reflow bounds", rect(page,canvas), rect(page,stage), 1.1)
            anchor = centre(rect(page,stage))
            check(case+" reflow drag", marker(page), [anchor[0]+24,anchor[1]+12])
            page.evaluate("async()=>{tools.closePreview();window.fixed=await play([900,510]);await fixed.ready}")
            check(case+" restored bounds", rect(page,"body > canvas.decade-laya-sk-canvas"),[0,0,1200,660],1.1)
            check(case+" restored fixed", marker(page), [900,510])
            page.evaluate("()=>setGameZoom(.9)")
            check(case+" zoom change fixed",marker(page),[900,510])
            page.evaluate("""async()=>{
                fixed.destroy();
                const anchored=await p.playSkel("marker.sk",{pos:document.querySelector("#arena"),followed:false,initPlay:false});
                await anchored.ready;
                setGameZoom(1.25);
            }""")
            check(case+" zoom change anchored",marker(page),centre(rect(page,"#arena")))
            page.close()
    browser.close()
print(f"Pixel/layout assertions: {checked-len(errors)}/{checked}")
raise SystemExit(1 if errors else 0)
