/* ============ 线上加密版的开门程序（闺蜜版：链接自带钥匙，不用输密码） ============
   照片和文字加密后放在 data/ 里，GitHub 上只看得到乱码。
   钥匙在链接 # 后面（浏览器不会把 # 后面的内容发给服务器），打开链接就自动解密。
   这个文件由 tools/deploy.cjs 复制到 dist/shared/boot.js，页面里先写好 window.BOOT 参数。 */
(function () {
  const B = window.BOOT;   // { salt, iter, to, from }
  const te = new TextDecoder();
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let key = null;

  async function deriveKey(pw) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64(B.salt), iterations: B.iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  }
  async function dec(buf) {
    const u = new Uint8Array(buf);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, key, u.slice(12));
  }
  const get = (id) => fetch("data/" + id + ".bin").then((r) => { if (!r.ok) throw new Error(id); return r.arrayBuffer(); });
  function runScript(text) {
    return new Promise((res, rej) => { const s = document.createElement("script"); s.src = URL.createObjectURL(new Blob([text], { type: "text/javascript" })); s.onload = res; s.onerror = rej; document.body.append(s); });
  }
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.body.append(s); });
  }

  /* ---------- 开场页（样式沿用 common.css 的 .xt-lock / .xt-gate） ---------- */
  const gate = document.createElement("div");
  gate.className = "xt-lock xt-gate"; gate.setAttribute("role", "dialog");
  gate.innerHTML = `<div class="xt-lock-inner"><div class="xt-lock-script">For you</div>
    <h1>${esc(B.to)}</h1><p>A little Christmas gift from ${esc(B.from)}</p>
    <button type="button" class="pill primary xt-open" disabled><span class="lb">Unwrapping… </span></button>
    <p class="xt-demo boot-msg"></p></div>`;
  document.body.append(gate);
  const btn = gate.querySelector(".xt-open"), lab = btn.querySelector(".lb"), msg = gate.querySelector(".boot-msg");

  let ready = null, wantOpen = false, opened = false;
  async function prepare() {
    const pw = decodeURIComponent(location.hash.slice(1));
    if (!pw) throw new Error("nokey");
    key = await deriveKey(pw);
    const manifest = JSON.parse(te.decode(await dec(await get("manifest"))));
    const [conf, thumbs] = await Promise.all([get(manifest.files["shared/memories.js"]).then(dec), get(manifest.files["shared/photos.js"]).then(dec)]);
    const media = (window.XMEDIA = {});
    const pics = Object.keys(manifest.files).filter((p) => /^photos\/.*\.jpg$/i.test(p));
    let n = 0;
    await Promise.all(pics.map(async (p) => {
      const buf = await dec(await get(manifest.files[p]));
      media[p] = URL.createObjectURL(new Blob([buf], { type: "image/jpeg" }));
      lab.textContent = `Unwrapping… ${++n} / ${pics.length}`;
    }));
    return { conf: te.decode(conf), thumbs: te.decode(thumbs) };
  }
  async function enter() {
    if (opened) return; opened = true;
    const d = await ready;
    await runScript(d.conf);
    await runScript(d.thumbs);
    window.__bootOpened = true;   // common.js 看到这个就不再放第二个开场页
    gate.classList.add("gone"); setTimeout(() => gate.remove(), 1000);
    await loadScript("shared/common.js");
    await loadScript("shared/music.js");
    await loadScript("shared/models.js");
    await loadScript("shared/park.bundle.js");
  }
  const tap = () => {
    // 点的那一下就把声音通道建好（浏览器只允许在点击里开声音）
    if (!window.__xctx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) { window.__xctx = new AC(); window.__xctx.resume(); } }
    if (btn.disabled) { wantOpen = true; return; }
    enter();
  };
  gate.addEventListener("click", tap); gate.addEventListener("pointerup", tap);

  ready = prepare();
  ready.then(() => {
    btn.disabled = false; lab.textContent = "Tap to open your gift";
    if (wantOpen) enter();
  }).catch((err) => {
    lab.textContent = "Can't open";
    msg.textContent = String(err && err.message) === "nokey"
      ? "This link is missing its key. Please use the full link you were sent."
      : "Something went wrong. Check the link, or reload the page.";
  });
})();
