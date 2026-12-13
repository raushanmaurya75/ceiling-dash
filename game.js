/* Flipwell - one-tap gravity flip arcade.
 * The runner sits in a narrow lane. Tap to swap between floor and ceiling.
 * Dodge the coral blocks, collect the amber orbs. Missing an orb breaks your
 * streak; the streak multiplies every orb you take. One hit ends the run.
 */
(function () {
  'use strict';

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');

  var el = {
    score: document.getElementById('score'),
    best: document.getElementById('best'),
    mult: document.getElementById('mult'),
    multWrap: document.getElementById('multWrap'),
    pauseBtn: document.getElementById('pauseBtn'),
    startScreen: document.getElementById('startScreen'),
    startBest: document.getElementById('startBest'),
    overScreen: document.getElementById('overScreen'),
    overScore: document.getElementById('overScore'),
    overBest: document.getElementById('overBest'),
    overTitle: document.getElementById('overTitle'),
    pauseScreen: document.getElementById('pauseScreen'),
    resumeBtn: document.getElementById('resumeBtn'),
    restartBtn: document.getElementById('restartBtn'),
    soundBtn: document.getElementById('soundBtn')
  };

  var LS_BEST = 'flipwell.best.v1';
  var LS_SOUND = 'flipwell.sound.v1';

  var COL = {
    bgTop: '#fdf8f0',
    bgBottom: '#f6ecdd',
    wall: '#efe0c9',
    wallEdge: '#e2cfb2',
    block: '#ff7a59',
    blockDark: '#e8623f',
    orb: '#f5a623',
    orbCore: '#ffd479',
    hero: '#2eb8a4',
    heroDark: '#1d9b89',
    ink: '#3a2f24'
  };

  var W = 0, H = 0, DPR = 1;
  var state = 'start';           // start | playing | paused | over
  var best = 0;
  var soundOn = true;
  var last = 0;
  var world = null;
  var tapLock = 0;
  var rafId = 0;

  /* ---------- helpers ---------- */

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function now() { return performance.now ? performance.now() : Date.now(); }

  function roundRect(c, x, y, w, h, r) {
    var rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.lineTo(x + w - rr, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rr);
    c.lineTo(x + w, y + h - rr);
    c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    c.lineTo(x + rr, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - rr);
    c.lineTo(x, y + rr);
    c.quadraticCurveTo(x, y, x + rr, y);
    c.closePath();
  }

  /* ---------- audio (all synthesised, no files) ---------- */

  var ac = null;
  function audio() {
    if (ac) return ac;
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try { ac = new Ctx(); } catch (e) { ac = null; }
    return ac;
  }
  function tone(freq, dur, type, gain, slideTo) {
    if (!soundOn) return;
    var c = audio(); if (!c) return;
    if (c.state === 'suspended' && c.resume) c.resume();
    var t0 = c.currentTime;
    var o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain || 0.06, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function noise(dur, gain, filterFreq) {
    if (!soundOn) return;
    var c = audio(); if (!c) return;
    if (c.state === 'suspended' && c.resume) c.resume();
    var len = Math.floor(c.sampleRate * dur);
    var buf = c.createBuffer(1, len, c.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    var src = c.createBufferSource();
    src.buffer = buf;
    var f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = filterFreq || 1200;
    var g = c.createGain();
    g.gain.value = gain || 0.08;
    src.connect(f); f.connect(g); g.connect(c.destination);
    src.start();
  }
  function sndFlip() { tone(420, 0.1, 'triangle', 0.05, 620); noise(0.06, 0.03, 900); }
  function sndOrb(streak) {
    var base = 520 * Math.pow(1.06, Math.min(streak, 12));
    tone(base, 0.09, 'sine', 0.06);
    tone(base * 1.5, 0.12, 'sine', 0.035);
  }
  function sndHit() { noise(0.35, 0.18, 700); tone(160, 0.3, 'sawtooth', 0.07, 60); }
  function sndStart() { tone(520, 0.1, 'sine', 0.05); tone(780, 0.14, 'sine', 0.045); }

  /* ---------- sizing ---------- */

  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, 2.5);
    var rect = canvas.getBoundingClientRect();
    W = Math.max(1, Math.round(rect.width));
    H = Math.max(1, Math.round(rect.height));
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (world) {
      world.player.x = playerX();
      world.player.y = clamp(world.player.y, world.player.r, H - world.player.r);
      world.player.r = H * 0.045;
    }
  }

  function playerX() {
    return clamp(W * 0.26, H * 0.3, 340);
  }

  /* ---------- world ---------- */

  function reset() {
    var r = H * 0.045;
    world = {
      t: 0,
      speed: H * 0.62,
      player: { x: playerX(), y: H - r, vy: 0, dir: 1, r: r, squash: 0, tilt: 0 },
      obstacles: [],
      orbs: [],
      particles: [],
      nextX: Math.max(W + H * 0.25, playerX() + H * 0.62 * 1.5),
      firstBlock: true,
      score: 0,
      streak: 0,
      mult: 1,
      shake: 0,
      flash: 0,
      hitAt: 0,
      bestAtStart: best
    };
    el.score.textContent = '0';
    updateMult();
  }

  function updateMult() {
    var m = 1 + Math.floor(world.streak / 5);
    m = Math.min(m, 5);
    world.mult = m;
    el.mult.textContent = '\u00D7' + m;
    el.multWrap.classList.toggle('is-hot', m > 1);
  }

  function pushObstacle(x, side, w, h) {
    world.obstacles.push({ x: x, side: side, w: w, h: h });   // side 0 = floor, 1 = ceiling
  }

  function pushOrb(x, y) {
    if (y < H * 0.1 || y > H * 0.9) return;
    world.orbs.push({ x: x, y: y, r: H * 0.028, taken: false, missed: false, phase: Math.random() * 6.28 });
  }

  /* Time between blocks starts near a second and tightens as the run goes on. */
  function gap() {
    var pace = 0.95 - 0.3 * clamp(world.t / 60, 0, 1);
    return Math.max(H * 0.5, world.speed * pace) + rand(0, H * 0.12);
  }

  function spawn() {
    var x = world.nextX;
    var diff = clamp(world.t / 45, 0, 1);
    var roll = Math.random();
    var w = H * rand(0.15, 0.24);
    var h = H * rand(0.42, 0.5);
    var used = 0;

    /* the first block always hangs from the ceiling: a free first look */
    if (world.firstBlock) {
      world.firstBlock = false;
      var w0 = H * 0.2;
      pushObstacle(x, 1, w0, H * 0.44);
      pushOrb(x + w0 * 0.5, H * 0.82);
      world.nextX = x + w0 + gap();
      return;
    }

    if (roll < 0.34) {
      /* single block, floor */
      pushObstacle(x, 0, w, h);
      var y = H * rand(0.16, 0.26);
      pushOrb(x + w * 0.1, y);
      pushOrb(x + w * 0.9, y + H * rand(-0.03, 0.05));
      used = w + gap();
    } else if (roll < 0.68) {
      /* single block, ceiling */
      pushObstacle(x, 1, w, h);
      var y2 = H * rand(0.74, 0.84);
      pushOrb(x + w * 0.1, y2);
      pushOrb(x + w * 0.9, y2 + H * rand(-0.05, 0.03));
      used = w + gap();
    } else if (roll < 0.86) {
      /* two blocks, one flip between them */
      var side = Math.random() < 0.5 ? 0 : 1;
      var w2 = H * rand(0.15, 0.22);
      var h2 = H * rand(0.4, 0.48);
      pushObstacle(x, side, w2, h2);
      var dx = Math.max(H * 0.5, world.speed * (0.42 + 0.1 * diff));
      pushObstacle(x + dx, side === 0 ? 1 : 0, w2, h2);
      /* orbs on the way across */
      var fromY = side === 0 ? H * 0.22 : H * 0.78;
      var toY = side === 0 ? H * 0.78 : H * 0.22;
      for (var i = 0; i < 3; i++) {
        var k = i / 2;
        pushOrb(x + w2 + (dx - w2) * k, fromY + (toY - fromY) * k);
      }
      used = dx + w2 + gap();
    } else if (roll < 0.95 || world.t < 14) {
      /* orb arc, no block */
      var up = Math.random() < 0.5;
      var n = 4;
      for (var j = 0; j < n; j++) {
        var s = j / (n - 1);
        var yy = up ? H * (0.76 - 0.5 * Math.sin(Math.PI * s)) : H * (0.24 + 0.5 * Math.sin(Math.PI * s));
        pushOrb(x + s * H * 0.5, yy);
      }
      used = H * 0.5 + gap() * 0.75;
    } else {
      /* tight double flip, later in the run */
      var a = H * rand(0.42, 0.5);
      var wa = H * rand(0.14, 0.2);
      pushObstacle(x, 0, wa, a);
      var d2 = Math.max(H * 0.42, world.speed * 0.36);
      pushObstacle(x + d2, 1, wa, a);
      pushOrb(x + d2 * 0.5, H * 0.5);
      used = d2 + wa + gap();
    }
    world.nextX = x + used;
  }

  /* ---------- update ---------- */

  function stepPhysics(dt) {
    var p = world.player;
    var a = H * 13 * p.dir;
    p.vy += a * dt;
    var cap = H * 2.8;
    p.vy = clamp(p.vy, -cap, cap);
    p.y += p.vy * dt;

    var floorY = H - p.r, ceilY = p.r;
    if (p.y >= floorY) { p.y = floorY; p.vy = 0; p.dir = 1; }
    if (p.y <= ceilY) { p.y = ceilY; p.vy = 0; p.dir = -1; }

    /* speed ramp */
    world.speed = H * Math.min(2.05, 0.62 + world.t * 0.013);
  }

  function circleRect(cx, cy, r, rx, ry, rw, rh) {
    var nx = clamp(cx, rx, rx + rw);
    var ny = clamp(cy, ry, ry + rh);
    var dx = cx - nx, dy = cy - ny;
    return dx * dx + dy * dy <= r * r;
  }

  function update(dt) {
    if (state !== 'playing') return;
    world.t += dt;

    var sub = Math.min(1 / 240, dt);
    var left = dt;
    while (left > 0) {
      var d = Math.min(sub, left);
      stepPhysics(d);
      left -= d;
    }

    var p = world.player;
    p.squash = Math.max(0, p.squash - dt * 4);
    p.tilt += ((p.dir > 0 ? 0 : Math.PI) - p.tilt) * Math.min(1, dt * 12);

    var dx = world.speed * dt;

    /* the spawn marker scrolls with the lane */
    world.nextX -= dx;

    /* spawn ahead */
    while (world.nextX < W + H * 0.6) spawn();

    /* move obstacles */
    var i;
    for (i = world.obstacles.length - 1; i >= 0; i--) {
      var o = world.obstacles[i];
      o.x -= dx;
      var oy = o.side === 0 ? H - o.h : 0;
      if (circleRect(p.x, p.y, p.r * 0.86, o.x, oy, o.w, o.h)) {
        die();
        return;
      }
      if (o.x + o.w < -H * 0.2) world.obstacles.splice(i, 1);
    }

    /* orbs */
    for (i = world.orbs.length - 1; i >= 0; i--) {
      var orb = world.orbs[i];
      orb.x -= dx;
      orb.phase += dt * 3;
      if (!orb.taken) {
        var ddx = orb.x - p.x, ddy = orb.y - p.y;
        if (ddx * ddx + ddy * ddy < Math.pow(orb.r + p.r * 0.95, 2)) {
          orb.taken = true;
          world.streak += 1;
          updateMult();
          var gain = 20 * world.mult;
          world.score += gain;
          sndOrb(world.streak);
          burst(orb.x, orb.y, 8, COL.orb, 0.9);
          world.flash = 0.25;
        } else if (orb.x < p.x - p.r * 2.5 && !orb.missed) {
          orb.missed = true;
          if (world.streak > 0) {
            world.streak = 0;
            updateMult();
          }
        }
      }
      if (orb.x < -H * 0.15) world.orbs.splice(i, 1);
    }

    /* distance score */
    world.score += dx / H * 10;

    /* particles */
    for (i = world.particles.length - 1; i >= 0; i--) {
      var pt = world.particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += H * 1.6 * dt;
      if (pt.life <= 0) world.particles.splice(i, 1);
    }

    world.shake = Math.max(0, world.shake - dt * 3.2);
    world.flash = Math.max(0, world.flash - dt * 2.4);
    el.score.textContent = String(Math.floor(world.score));
  }

  function burst(x, y, n, color, power) {
    for (var i = 0; i < n; i++) {
      var ang = Math.random() * Math.PI * 2;
      var sp = H * rand(0.25, 1.15) * power;
      world.particles.push({
        x: x, y: y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        life: rand(0.28, 0.6),
        max: 0.6,
        r: H * rand(0.006, 0.018),
        color: color
      });
    }
  }

  function die() {
    state = 'over';
    world.shake = 1;
    world.flash = 0.6;
    burst(world.player.x, world.player.y, 26, COL.block, 1.35);
    sndHit();
    var sc = Math.floor(world.score);
    var isBest = sc > best;
    if (isBest) { best = sc; save(); }
    el.overScore.textContent = String(sc);
    el.overBest.textContent = String(best);
    el.overTitle.textContent = isBest ? 'New best!' : 'Nice run';
    el.overScreen.hidden = false;
    el.overScreen.classList.add('is-open');
    tapLock = now() + 550;
  }

  /* ---------- render ---------- */

  function render() {
    var t = now() / 1000;
    ctx.save();
    if (world && world.shake > 0) {
      var m = world.shake * H * 0.022;
      ctx.translate(rand(-m, m), rand(-m, m));
    }

    /* background */
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, COL.bgTop);
    g.addColorStop(1, COL.bgBottom);
    ctx.fillStyle = g;
    ctx.fillRect(-40, -40, W + 80, H + 80);

    /* soft motion dashes drifting with the lane */
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#f1e4d1';
    var rowGap = H * 0.15;
    var dashW = H * 0.1;
    var span = dashW * 3.2;
    var drift = world ? (world.t * world.speed * 0.55) % span : 0;
    for (var ry = H * 0.075; ry < H; ry += rowGap) {
      for (var rx = -drift; rx < W + span; rx += span) {
        roundRect(ctx, rx, ry, dashW, Math.max(3, H * 0.008), 999);
        ctx.fill();
      }
    }
    ctx.restore();

    /* walls */
    var wallH = H * 0.045;
    ctx.fillStyle = COL.wall;
    ctx.fillRect(-40, -40, W + 80, wallH + 40);
    ctx.fillRect(-40, H - wallH, W + 80, wallH + 40);
    ctx.fillStyle = COL.wallEdge;
    ctx.fillRect(-40, wallH, W + 80, 3);
    ctx.fillRect(-40, H - wallH - 3, W + 80, 3);

    if (world) {
      var i;

      /* orbs */
      for (i = 0; i < world.orbs.length; i++) {
        var orb = world.orbs[i];
        if (orb.taken) continue;
        var pulse = 1 + Math.sin(orb.phase) * 0.08;
        var rg = ctx.createRadialGradient(orb.x, orb.y, orb.r * 0.2, orb.x, orb.y, orb.r * 2.4 * pulse);
        rg.addColorStop(0, 'rgba(245,166,35,0.42)');
        rg.addColorStop(1, 'rgba(245,166,35,0)');
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r * 2.4 * pulse, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = COL.orb;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.r * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = COL.orbCore;
        ctx.beginPath();
        ctx.arc(orb.x - orb.r * 0.28, orb.y - orb.r * 0.3, orb.r * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }

      /* obstacles */
      for (i = 0; i < world.obstacles.length; i++) {
        var o = world.obstacles[i];
        var oy = o.side === 0 ? H - o.h : 0;
        var r = Math.min(H * 0.03, o.w * 0.35);
        var og = ctx.createLinearGradient(0, oy, 0, oy + o.h);
        og.addColorStop(0, o.side === 0 ? '#ff9b80' : COL.block);
        og.addColorStop(1, o.side === 0 ? COL.block : COL.blockDark);
        roundRect(ctx, o.x, oy, o.w, o.h, r);
        ctx.fillStyle = og;
        ctx.fill();
        ctx.save();
        roundRect(ctx, o.x + o.w * 0.14, oy + o.h * 0.06, o.w * 0.72, o.h * 0.06, r * 0.6);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fill();
        ctx.restore();
      }

      /* particles */
      for (i = 0; i < world.particles.length; i++) {
        var pt = world.particles[i];
        ctx.globalAlpha = Math.max(0, pt.life / pt.max);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      /* player */
      if (state !== 'over') {
        var p = world.player;
        var sq = 1 + p.squash * 0.35;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.tilt);
        ctx.scale(1 / sq, sq);
        ctx.shadowColor = 'rgba(120,80,40,0.22)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 4;
        ctx.fillStyle = COL.hero;
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.beginPath();
        ctx.arc(-p.r * 0.3, -p.r * 0.35, p.r * 0.5, 0, Math.PI * 2);
        ctx.fill();
        /* eyes look forward */
        ctx.fillStyle = '#2b3a38';
        ctx.beginPath();
        ctx.arc(p.r * 0.32, -p.r * 0.16, p.r * 0.16, 0, Math.PI * 2);
        ctx.arc(p.r * 0.32, p.r * 0.3, p.r * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      /* white flash on pickup / hit */
      if (world.flash > 0) {
        ctx.fillStyle = 'rgba(255,255,255,' + (world.flash * 0.28) + ')';
        ctx.fillRect(0, 0, W, H);
      }
    }

    ctx.restore();
  }

  function loop(ts) {
    var dt = Math.min(0.05, (ts - last) / 1000 || 0);
    last = ts;
    update(dt);
    render();
    rafId = requestAnimationFrame(loop);
  }

  /* ---------- flow ---------- */

  function startGame() {
    hide(el.startScreen);
    hide(el.overScreen);
    hide(el.pauseScreen);
    resize();
    reset();
    state = 'playing';
    tapLock = now() + 260;
    sndStart();
    last = now();
  }

  function pauseGame() {
    if (state !== 'playing') return;
    state = 'paused';
    el.pauseScreen.hidden = false;
    el.pauseScreen.classList.add('is-open');
  }

  function resumeGame() {
    if (state !== 'paused') return;
    hide(el.pauseScreen);
    state = 'playing';
    tapLock = now() + 300;
    last = now();
  }

  function flip() {
    if (state !== 'playing') return;
    if (now() < tapLock) return;
    var p = world.player;
    p.dir *= -1;
    p.vy = 0;
    p.squash = 1;
    sndFlip();
    burst(p.x, p.y, 4, '#ffffff', 0.35);
  }

  function tap() {
    if (state === 'start') { startGame(); return; }
    if (state === 'over') {
      if (now() < tapLock) return;
      startGame();
      return;
    }
    if (state === 'paused') return;
    flip();
  }

  function hide(node) {
    node.hidden = true;
    node.classList.remove('is-open');
  }

  function save() {
    try {
      localStorage.setItem(LS_BEST, String(best));
      localStorage.setItem(LS_SOUND, soundOn ? '1' : '0');
    } catch (e) {}
  }

  function load() {
    try {
      best = parseInt(localStorage.getItem(LS_BEST) || '0', 10) || 0;
      soundOn = localStorage.getItem(LS_SOUND) !== '0';
    } catch (e) { best = 0; }
    el.best.textContent = String(best);
    el.startBest.textContent = String(best);
  }

  function updateSoundBtn() {
    el.soundBtn.textContent = soundOn ? '\uD83D\uDD0A' : '\uD83D\uDD07';
  }

  /* ---------- input ---------- */

  canvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    tap();
  }, { passive: false });

  window.addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.code === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (state === 'paused') { resumeGame(); return; }
      tap();
    } else if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
      if (state === 'playing') pauseGame();
      else if (state === 'paused') resumeGame();
    }
  });

  el.pauseBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (state === 'playing') pauseGame();
    else if (state === 'paused') resumeGame();
  });
  el.resumeBtn.addEventListener('click', function (e) { e.stopPropagation(); resumeGame(); });
  el.restartBtn.addEventListener('click', function (e) { e.stopPropagation(); startGame(); });
  el.soundBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    soundOn = !soundOn;
    updateSoundBtn();
    save();
    if (soundOn) tone(660, 0.08, 'sine', 0.05);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pauseGame();
  });
  window.addEventListener('blur', pauseGame);
  window.addEventListener('resize', function () { resize(); });

  /* ---------- boot ---------- */

  load();
  updateSoundBtn();
  resize();
  reset();
  state = 'start';
  el.startBest.textContent = String(best);
  last = now();
  rafId = requestAnimationFrame(loop);

  /* dev hooks for automated checks (only with ?dev in the url) */
  if (location.search.indexOf('dev') !== -1) {
    window.__fw = {
      state: function () {
        return {
          state: state, score: Math.floor(world.score), best: best,
          streak: world.streak, mult: world.mult, t: world.t,
          obstacles: world.obstacles.length, orbs: world.orbs.length,
          y: world.player.y, dir: world.player.dir, H: H, W: W
        };
      },
      start: function () { startGame(); },
      flip: function () { tapLock = 0; flip(); },
      tap: function () { tapLock = 0; tap(); },
      forceOrb: function () {
        var p = world.player;
        world.orbs.push({ x: p.x + 30, y: p.y, r: H * 0.028, taken: false, missed: false, phase: 0 });
      },
      kill: function () { die(); },
      setSpeed: function (v) { world.speed = H * v; },
      obs: function () { return world.obstacles.map(function (o) { return { x: Math.round(o.x), side: o.side, w: Math.round(o.w), h: Math.round(o.h) }; }); },
      orbsAt: function () { return world.orbs.map(function (o) { return { x: Math.round(o.x), y: Math.round(o.y) }; }); },
      spawnAt: function (x, side) { pushObstacle(x, side || 0, H * 0.2, H * 0.45); }
    };
  }
})();
