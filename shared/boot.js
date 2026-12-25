/* ============ 线上加密版的开门程序（闺蜜版：输入密码 = 我们第一次遇到的地方） ============
   照片和文字加密后放在 data/ 里，GitHub 上只看得到乱码。
   输对密码才解得开；密码不分大小写、前后空格不算。
   这个文件由 tools/deploy.cjs 复制到 dist/shared/boot.js，页面里先写好 window.BOOT 参数。 */
(function () {
  const B = window.BOOT;   // { salt, iter, to, from, hint }
  const te = new TextDecoder();
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SAVE = "bestie-pw";
  let key = null;

  /* ---------- iPhone 出声：必须在点按钮的那一下同步做完 ----------
     1) 建好 AudioContext 并 resume，再放一个空白音，把声音通道“打通”
     2) 告诉 iOS 这是“播放音乐”而不是“提示音”，这样手机静音拨片打开时也有声音
     3) 老一点的 iOS 没有 audioSession：放一段循环的无声 <audio>，效果一样 */
  function silentWav() {
    const n = 4000, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
    return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
  }
  window.__xUnlock = function () {
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC && !window.__xctx) window.__xctx = new AC();
    const c = window.__xctx;
    if (c) {
      if (c.state !== "running") { try { c.resume(); } catch (e) {} }
      try { const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, 22050); s.connect(c.destination); s.start(0); } catch (e) {}
    }
    if (!window.__xsil) {
      const a = (window.__xsil = new Audio(silentWav()));
      a.loop = true; a.setAttribute("playsinline", ""); a.setAttribute("x-webkit-airplay", "deny");
      a.play().catch(() => {});
    } else if (window.__xsil.paused) window.__xsil.play().catch(() => {});
  };

  async function deriveKey(pw) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64(B.salt), iterations: B.iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  }
  async function dec(buf) {
    const u = new Uint8Array(buf);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, key, u.slice(12));
  }
  const get = (id) => fetch("data/" + id + ".bin").then((r) => { if (!r.ok) throw new Error("net"); return r.arrayBuffer(); });
  function runScript(text) {
    return new Promise((res, rej) => { const s = document.createElement("script"); s.src = URL.createObjectURL(new Blob([text], { type: "text/javascript" })); s.onload = res; s.onerror = rej; document.body.append(s); });
  }
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.body.append(s); });
  }

  /* ---------- 开场页 ---------- */
  const gate = document.createElement("div");
  gate.className = "xt-lock xt-gate xt-pwgate"; gate.setAttribute("role", "dialog");
  gate.innerHTML = `<div class="xt-lock-inner"><div class="xt-lock-script">For you</div>
    <h1>${esc(B.to)}</h1><p>A little Christmas gift from ${esc(B.from)}</p>
    <form class="xt-pwform" autocomplete="off" novalidate>
      <label for="xtpw">${esc(B.hint || "Password")}</label>
      <input id="xtpw" type="text" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" placeholder="password">
      <button type="submit" class="pill primary xt-open"><span class="lb">Open your gift</span></button>
    </form>
    <p class="xt-demo boot-msg" aria-live="polite"></p></div>`;
  document.body.append(gate);
  const form = gate.querySelector("form"), input = gate.querySelector("input"), inner = gate.querySelector(".xt-lock-inner");
  const btn = gate.querySelector(".xt-open"), lab = btn.querySelector(".lb"), msg = gate.querySelector(".boot-msg");
  try { input.value = localStorage.getItem(SAVE) || ""; } catch (e) {}

  const manifestBuf = get("manifest").catch(() => null);   // 先把目录下载好，输密码时不用等
  let busy = false, opened = false;

  async function unlock(pw) {
    key = await deriveKey(pw);
    const mb = await manifestBuf;
    if (!mb) throw new Error("net");
    let manifest;
    try { manifest = JSON.parse(te.decode(await dec(mb))); } catch (e) { throw new Error("wrong"); }
    try { localStorage.setItem(SAVE, pw); } catch (e) {}
    input.blur(); form.classList.add("busy");
    const [conf, thumbs] = await Promise.all([get(manifest.files["shared/memories.js"]).then(dec), get(manifest.files["shared/photos.js"]).then(dec)]);
    const media = (window.XMEDIA = {});
    const pics = Object.keys(manifest.files).filter((p) => /^photos\/.*\.jpg$/i.test(p));
    let n = 0;
    lab.textContent = `Unwrapping… 0 / ${pics.length}`;
    await Promise.all(pics.map(async (p) => {
      const buf = await dec(await get(manifest.files[p]));
      media[p] = URL.createObjectURL(new Blob([buf], { type: "image/jpeg" }));
      lab.textContent = `Unwrapping… ${++n} / ${pics.length}`;
    }));
    await enter(te.decode(conf), te.decode(thumbs));
  }
  async function enter(conf, thumbs) {
    if (opened) return; opened = true;
    await runScript(conf);
    await runScript(thumbs);
    window.__bootOpened = true;   // common.js 看到这个就不再放第二个开场页
    gate.classList.add("gone"); setTimeout(() => gate.remove(), 1000);
    await loadScript("shared/common.js");
    await loadScript("shared/music.js");
    await loadScript("shared/models.js");
    await loadScript("shared/park.bundle.js");
  }
  function shake(text) {
    msg.textContent = text;
    inner.classList.remove("xt-shake"); void inner.offsetWidth; inner.classList.add("xt-shake");
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    window.__xUnlock();                       // 这一句一定要在点击里同步执行，iPhone 才会出声
    if (busy || opened) return;
    const pw = input.value.trim().toLowerCase();
    if (!pw) { shake("Type the password first ✨"); input.focus(); return; }
    busy = true; btn.disabled = true; lab.textContent = "Checking…"; msg.textContent = "";
    unlock(pw).catch((err) => {
      busy = false; btn.disabled = false; lab.textContent = "Open your gift"; form.classList.remove("busy");
      const m = String(err && err.message);
      if (m === "wrong") { shake("Hmm, that's not it. Try again ✨"); input.select(); }
      else if (m === "net") shake("Couldn't load. Check your connection and try again.");
      else if (!window.crypto || !crypto.subtle) shake("Please open this link in Safari or Chrome.");
      else shake("Something went wrong. Please reload the page.");
    });
  });
})();
