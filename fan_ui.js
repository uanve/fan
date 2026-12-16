// Custom control page for the fan, served by the ESP at http://fan.local
// (web_server js_include). Talks to ESPHome's REST API + /events stream.
const $ = (s, r = document) => r.querySelector(s);
const post = (path) => fetch(path, { method: "POST" }).catch(() => {});
const enc = encodeURIComponent;

// Colour presets: remote's yellow/grey/blue = DP23 0/500/1000 = these mireds
// (2700 K warm .. 6500 K cool, color_temperature_invert: true in fan.yaml).
const CT = { warm: 370, neutral: 262, cool: 154 };

document.head.insertAdjacentHTML("beforeend", `
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#14161a">
<title>Fan</title>
<style>
  :root { color-scheme: dark; --bg:#14161a; --card:#1e2127; --line:#2c3038; --text:#e9ebef;
          --dim:#8b919c; --fan:#4fb3ff; --light:#ffc24a; }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  body { margin: 0; background: var(--bg); color: var(--text);
         font: 16px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 440px; margin: 0 auto; padding: 20px 16px 40px; }
  header { display: flex; justify-content: space-between; align-items: baseline; margin: 4px 4px 16px; }
  h1 { font-size: 22px; margin: 0; font-weight: 650; }
  #conn { font-size: 13px; color: var(--dim); }
  #conn.ok::before { content: "● "; color: #5fd17a; } #conn.bad::before { content: "● "; color: #ff6b6b; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: 16px; margin-bottom: 14px; }
  .top { display: flex; align-items: center; gap: 14px; }
  .top h2 { font-size: 18px; margin: 0; flex: 1; font-weight: 600; }
  .top small { display: block; color: var(--dim); font-size: 13px; font-weight: 400; }
  .power { width: 64px; height: 64px; border-radius: 50%; border: 0; background: #2a2e36; color: var(--dim);
           font-size: 26px; cursor: pointer; transition: background .2s, color .2s, box-shadow .2s; }
  #fan .power.on { background: var(--fan); color: #06213a; box-shadow: 0 0 24px #4fb3ff55; }
  #light .power.on { background: var(--light); color: #3a2a00; box-shadow: 0 0 24px #ffc24a55; }
  .label { font-size: 13px; color: var(--dim); margin: 16px 2px 8px; }
  .row { display: grid; gap: 8px; }
  .seg { border: 1px solid var(--line); background: #262a31; color: var(--text); border-radius: 12px;
         padding: 12px 0; font: inherit; font-weight: 600; cursor: pointer; }
  #fan .seg.sel { background: var(--fan); border-color: var(--fan); color: #06213a; }
  #light .seg.sel { background: var(--light); border-color: var(--light); color: #3a2a00; }
  .ct .seg::before { content: ""; display: inline-block; width: 10px; height: 10px; border-radius: 50%;
                     margin-right: 7px; background: var(--c); }
  input[type=range] { width: 100%; height: 34px; accent-color: var(--light); }
  .off .ctl { opacity: .45; }
  @media (prefers-reduced-motion: reduce) { .power { transition: none; } }
</style>`);

document.body.innerHTML = `
<main>
  <header><h1>Fan</h1><span id="conn">connecting…</span></header>
  <section class="card off" id="fan">
    <div class="top"><h2>Fan<small id="fanState">–</small></h2>
      <button class="power" aria-label="Fan on/off">⏻</button></div>
    <div class="ctl">
      <div class="label">Speed</div>
      <div class="row" style="grid-template-columns:repeat(6,1fr)" id="speeds"></div>
      <div class="label">Season</div>
      <div class="row" style="grid-template-columns:1fr 1fr" id="dir">
        <button class="seg" data-opt="Summer">☀ Summer</button>
        <button class="seg" data-opt="Winter">❄ Winter</button>
      </div>
    </div>
  </section>
  <section class="card off" id="light">
    <div class="top"><h2>Light<small id="lightState">–</small></h2>
      <button class="power" aria-label="Light on/off">⏻</button></div>
    <div class="ctl">
      <div class="label">Brightness</div>
      <input type="range" id="bri" min="3" max="255" aria-label="Brightness">
      <div class="label">Colour</div>
      <div class="row ct" style="grid-template-columns:repeat(3,1fr)">
        <button class="seg" data-ct="warm" style="--c:#ffb347">Warm</button>
        <button class="seg" data-ct="neutral" style="--c:#e8e4d8">Neutral</button>
        <button class="seg" data-ct="cool" style="--c:#9fd0ff">Cool</button>
      </div>
    </div>
  </section>
</main>`;

const speeds = $("#speeds");
for (let i = 1; i <= 6; i++) speeds.insertAdjacentHTML("beforeend", `<button class="seg" data-s="${i}">${i}</button>`);

// ---- actions
$("#fan .power").onclick = () => post("/fan/Fan/toggle");
speeds.onclick = (e) => { const s = e.target.dataset.s; if (s) post(`/fan/Fan/turn_on?speed_level=${s}`); };
$("#dir").onclick = (e) => { const o = e.target.closest("[data-opt]"); if (o) post(`/select/Direction/set?option=${enc(o.dataset.opt)}`); };
$("#light .power").onclick = () => post("/light/Light/toggle");
let briTimer;
$("#bri").oninput = (e) => {
  clearTimeout(briTimer);
  briTimer = setTimeout(() => post(`/light/Light/turn_on?brightness=${e.target.value}`), 250);
};
document.querySelector(".ct").onclick = (e) => {
  const b = e.target.closest("[data-ct]"); if (b) post(`/light/Light/turn_on?color_temp=${CT[b.dataset.ct]}`);
};

// ---- live state from /events
const sel = (root, attr, val) => root.querySelectorAll(`[${attr}]`).forEach(b =>
  b.classList.toggle("sel", b.getAttribute(attr) === String(val)));

function update(d) {
  if (d.id === "fan/Fan") {
    const on = d.state === "ON";
    $("#fan").classList.toggle("off", !on);
    $("#fan .power").classList.toggle("on", on);
    $("#fanState").textContent = on ? `On · speed ${d.speed_level}` : "Off";
    sel(speeds, "data-s", d.speed_level);
  } else if (d.id === "select/Direction") {
    sel($("#dir"), "data-opt", d.state);
  } else if (d.id === "light/Light") {
    const on = d.state === "ON";
    $("#light").classList.toggle("off", !on);
    $("#light .power").classList.toggle("on", on);
    const pct = Math.round((d.brightness ?? 0) / 2.55);
    $("#lightState").textContent = on ? `On · ${pct}%` : "Off";
    if (d.brightness != null && document.activeElement !== $("#bri")) $("#bri").value = d.brightness;
    if (d.color_temp != null) {
      const near = Object.entries(CT).sort((a, b) => Math.abs(a[1] - d.color_temp) - Math.abs(b[1] - d.color_temp))[0][0];
      sel(document.querySelector(".ct"), "data-ct", near);
    }
  }
}

function connect() {
  const es = new EventSource("/events");
  es.onopen = () => { $("#conn").className = "ok"; $("#conn").textContent = "live"; };
  es.onerror = () => { $("#conn").className = "bad"; $("#conn").textContent = "reconnecting…"; };
  es.addEventListener("state", (e) => { try { update(JSON.parse(e.data)); } catch {} });
}
connect();
