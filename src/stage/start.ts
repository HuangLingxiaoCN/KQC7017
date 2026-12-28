import layoutHtml from "./layout.html?raw";
import "./stage.css";
document.getElementById("root")!.innerHTML = layoutHtml;
const $ = (id: string) => document.getElementById(id)!;
const modes = document.querySelectorAll<HTMLButtonElement>("[data-view]");
const initial = location.hash.substring(1);
let mode = ["both", "desktop", "phone"].includes(initial)
  ? initial
  : innerWidth < 840
    ? "phone"
    : "both";
function place(el: HTMLElement, left: number, top: number, scale: number) {
  Object.assign(el.style, {
    left: left + "px",
    top: top + "px",
    transform: "scale(" + scale + ")",
  });
}
function layout() {
  const H = Math.max(120, $("desk").clientHeight),
    W = Math.max(240, innerWidth),
    pad = W < 720 ? 10 : Math.min(32, W * 0.021),
    gap = pad * 1.3;
  const both = mode === "both";
  document.body.dataset.mode = mode;
  modes.forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.view === mode)),
  );
  const scale = Math.min(
    (H - 32) / 874,
    (W - 2 * pad) / 420,
    both ? (W * 0.325) / 420 : 1.65,
  );
  const phoneW = scale * 420;
  place(
    $("handset"),
    both ? W - pad - phoneW : (W - phoneW) / 2,
    (H - 874 * scale) / 2,
    scale,
  );
  const dw = W - 2 * pad - (both ? phoneW + gap : 0),
    dh = H - 46;
  const ds = Math.min(1, dw / 1050, dh / 645);
  Object.assign($("desktop").style, {
    width: dw / ds + "px",
    height: dh / ds + "px",
  });
  place($("desktop"), pad, 21, ds);
}
modes.forEach(
  (b) =>
    (b.onclick = () => {
      mode = b.dataset.view!;
      history.replaceState(null, "", "#" + mode);
      layout();
    }),
);
if (!document.fullscreenEnabled) $("full").style.display = "none";
$("full").onclick = () => document.documentElement.requestFullscreen();
$("exit").onclick = () => document.exitFullscreen();
$("home").onclick = () =>
  ($("phone") as HTMLIFrameElement).contentDocument
    ?.querySelector<HTMLButtonElement>(".tabbar button")
    ?.click();
function now() {
  $("clock").textContent = new Date().toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "2-digit",
    minute: "2-digit",
  });
}
now();
setInterval(now, 10000);
addEventListener("resize", layout);
document.addEventListener("fullscreenchange", layout);
layout();

for (const device of ["desktop", "phone"]) {
  const url = new URL(location.pathname, location.origin);
  const options = new URLSearchParams(location.search);
  if (options.get("lab") === "QA") url.searchParams.set("lab", "QA");
  if (options.get(device) === "2") url.searchParams.set("person", "2");
  url.searchParams.set("client", device);
  ($(device) as HTMLIFrameElement).src = url.href;
}
