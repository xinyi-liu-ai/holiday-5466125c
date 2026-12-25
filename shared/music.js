/* ============ 背景音乐：八音盒版《平安夜》（现场合成，不用音乐文件，双击打开也能响） ============
   想换成自己的歌：把 mp3 放进 music/ 文件夹，在 memories.js 里写 music: "music/xxx.mp3"
   页面右上角的 ♪ 按钮可以关掉；放回忆里的视频时音乐会自动压低 */
(function () {
  const C = window.XMAS_CONFIG || {};
  const AC = window.AudioContext || window.webkitAudioContext;
  const KEY = "xmas-music-off";
  let ctx = null, master = null, bus = null, wantPlay = true, playing = false, timer = null;
  let nextT = 0, step = 0, loop = 0, ducked = false, audioEl = null;
  let muted = false; try { muted = localStorage.getItem(KEY) === "1"; } catch (e) {}

  /* ---------- 乐谱：6/8 拍，单位是八分音符 ---------- */
  const N = (n) => { const m = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }; return 440 * Math.pow(2, (m[n[0]] + (+n.slice(1)) * 12 - 57) / 12); };
  // 旋律（高八度，八音盒的亮音区）
  const MEL = [
    ["G5", 3], ["A5", 1], ["G5", 2], ["E5", 6], ["G5", 3], ["A5", 1], ["G5", 2], ["E5", 6],
    ["D6", 4], ["D6", 2], ["B5", 6], ["C6", 4], ["C6", 2], ["G5", 6],
    ["A5", 4], ["A5", 2], ["C6", 3], ["B5", 1], ["A5", 2], ["G5", 3], ["A5", 1], ["G5", 2], ["E5", 6],
    ["A5", 4], ["A5", 2], ["C6", 3], ["B5", 1], ["A5", 2], ["G5", 3], ["A5", 1], ["G5", 2], ["E5", 6],
    ["D6", 4], ["D6", 2], ["F6", 3], ["D6", 1], ["B5", 2], ["C6", 6], ["E6", 6],
    ["C6", 3], ["G5", 1], ["E5", 2], ["G5", 3], ["F5", 1], ["D5", 2], ["C5", 6], [null, 6],
  ];
  // 每小节的和弦（分解和弦伴奏）
  const CH = { C: ["C4", "G4", "E5"], G: ["G3", "D4", "B4"], F: ["F3", "C4", "A4"], G7: ["G3", "F4", "B4"] };
  const BARS = ["C", "C", "C", "C", "G", "G", "C", "C", "F", "F", "C", "C", "F", "F", "C", "C", "G", "G", "C", "C", "C", "G7", "C", "C"];
  const EIGHTH = 0.3;                       // 每个八分音符 0.3 秒，慢一点更温柔
  const BAR_LEN = 6, TOTAL = BARS.length * BAR_LEN;
  // 把旋律摊成「第几个八分音符 → 音」
  const melAt = {}; { let t = 0; for (const [n, d] of MEL) { if (n) melAt[t] = [n, d]; t += d; } }

  /* ---------- 音色 ---------- */
  function reverb() {
    const len = ctx.sampleRate * 3.2, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
    const cv = ctx.createConvolver(); cv.buffer = buf; return cv;
  }
  function setup() {
    if (ctx || !AC) return;
    ctx = window.__xctx || new AC();      // 线上版的锁屏在第一次按键时就先建好了声音通道
    master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
    bus = ctx.createGain(); bus.gain.value = 1;
    const wet = ctx.createGain(); wet.gain.value = 0.42; const rv = reverb();
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 7200;
    bus.connect(lp); lp.connect(comp); lp.connect(rv); rv.connect(wet); wet.connect(comp);
    comp.connect(master); master.connect(ctx.destination);
  }
  // 八音盒的一下：基音 + 几个泛音，快起慢落
  function tine(freq, t, vol, pan) {
    const out = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const dec = Math.max(0.7, 2.6 - Math.log2(freq / 260) * 0.55);
    out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(vol, t + 0.004); out.gain.exponentialRampToValueAtTime(0.0001, t + dec);
    if (p) { p.pan.value = pan; out.connect(p); p.connect(bus); } else out.connect(bus);
    for (const [mul, a, dk] of [[1, 1, 1], [2, 0.28, 0.55], [3.01, 0.1, 0.35], [5.43, 0.045, 0.18]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = freq * mul; o.detune.value = (Math.random() - 0.5) * 6;
      g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dec * dk);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dec + 0.05);
    }
  }

  /* ---------- 排程（提前 0.4 秒把音排进去） ---------- */
  function schedule() {
    while (nextT < ctx.currentTime + 0.4) {
      const s = step % TOTAL, bar = Math.floor(s / BAR_LEN), inBar = s % BAR_LEN;
      const sw = (inBar % 2 ? 0.012 : 0);   // 一点点不齐，听起来像真的发条
      const m = melAt[s];
      if (m) {
        tine(N(m[0]), nextT + sw, 0.22, 0.12);
        if (loop % 2 === 1 && m[1] >= 3) tine(N(m[0]) / 2, nextT + 0.02, 0.07, -0.1);   // 第二遍加一点低八度
      }
      const ch = CH[BARS[bar]];
      if (inBar === 0) tine(N(ch[0]), nextT, 0.13, -0.25);
      if (inBar === 2) tine(N(ch[1]), nextT + sw, 0.075, -0.15);
      if (inBar === 4) tine(N(ch[2]), nextT + sw, 0.06, 0.2);
      nextT += EIGHTH; step++;
      if (step % TOTAL === 0) { loop++; nextT += EIGHTH * 4; }   // 每遍之间停一小会儿
    }
  }

  /* ---------- 开关 ---------- */
  const target = () => (muted || !wantPlay ? 0 : ducked ? 0.08 : 0.55);
  function apply() {
    const btn = document.getElementById("musicBtn");
    if (btn) { btn.classList.toggle("on", !muted && wantPlay); btn.setAttribute("aria-label", muted ? "Play music" : "Mute music"); }
    if (audioEl) { audioEl.volume = target() ? (ducked ? 0.12 : 0.7) : 0; if (target() && audioEl.paused) audioEl.play().catch(() => {}); if (!target() && !ducked) audioEl.pause(); return; }
    if (!ctx) return;
    const v = target();
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(v, ctx.currentTime, v > 0.3 ? 0.9 : 0.35);
    if (v > 0 && !playing) { playing = true; nextT = ctx.currentTime + 0.15; timer = setInterval(schedule, 100); schedule(); }
    if (v === 0 && playing && muted) { setTimeout(() => { if (muted) { clearInterval(timer); playing = false; } }, 1500); }
  }
  function unlockAudio() {
    // iPhone：当成“播放音乐”，静音拨片打开也照样响（线上版在 boot.js 里已经做过一次，这里补上本地版和后面的点击）
    try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch (e) {}
    if (window.__xsil && window.__xsil.paused && !document.hidden) window.__xsil.play().catch(() => {});
    if (C.music && !audioEl) { audioEl = new Audio(C.music); audioEl.loop = true; audioEl.preload = "auto"; }
    if (!C.music) {
      setup();
      if (ctx && ctx.state !== "running") { try { ctx.resume(); } catch (e) {} }   // iOS 还会有 "interrupted" 状态
    }
    apply();
  }
  // 浏览器要求先有一次点击才能出声：每次点屏幕都顺手检查一下声音通道（iPhone 只认 touchend / click）
  ["pointerdown", "touchend", "click", "keydown"].forEach((ev) => addEventListener(ev, unlockAudio, { capture: true, passive: true }));

  // 回忆里的视频一播放，背景音乐就压低；停了再回来
  document.addEventListener("play", (e) => { if (e.target.tagName === "VIDEO") { ducked = true; apply(); } }, true);
  ["pause", "ended"].forEach((ev) => document.addEventListener(ev, (e) => {
    if (e.target.tagName !== "VIDEO") return;
    setTimeout(() => { ducked = [...document.querySelectorAll("video")].some((v) => !v.paused); apply(); }, 50);
  }, true));
  document.addEventListener("visibilitychange", () => {
    if (window.__xsil) { if (document.hidden) window.__xsil.pause(); else window.__xsil.play().catch(() => {}); }
    if (ctx) document.hidden ? ctx.suspend() : (target() && ctx.resume());
    if (audioEl && document.hidden) audioEl.pause(); else apply();
  });

  window.XMusic = {
    start() { wantPlay = true; unlockAudio(); },
    toggle() { muted = !muted; try { localStorage.setItem(KEY, muted ? "1" : "0"); } catch (e) {} wantPlay = true; unlockAudio(); return !muted; },
    get on() { return !muted && wantPlay; },
  };
  // 一打开就试着放：有的浏览器允许直接出声；不允许的话，屏幕上第一次点击（比如按第一个密码数字）就会响起来
  unlockAudio();
  // 微信里可以借微信的接口直接自动播放
  const wx = () => { try { window.WeixinJSBridge.invoke("getNetworkType", {}, () => unlockAudio()); } catch (e) {} };
  if (window.WeixinJSBridge) wx(); else document.addEventListener("WeixinJSBridgeReady", wx, false);
  const initBtn = () => {
    const btn = document.getElementById("musicBtn");
    if (btn) btn.addEventListener("click", (e) => { e.stopPropagation(); const on = XMusic.toggle(); window.XT && XT.toast(on ? "Music on ♪" : "Music off", 1400); });
    apply();
  };
  // 线上加密版是解锁后才加载这个文件，那时页面早就加载完了
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initBtn); else initBtn();
})();
