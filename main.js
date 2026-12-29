// Generated from main.ts by `node build.mjs`. Do not edit by hand.
/* ================= Curling Clash =================
   Original curling game. No dependencies, works offline.
   Physics: linear ice friction, elastic stone collisions,
   optional curl (lateral acceleration), sweeping reduces friction.

   This file (main.ts) is the game source. Build main.js with:
     node build.mjs
   then open index.html in a desktop browser. */

                             

                 
                                               
                                                          
 

                    
                                                                        
 

"use strict";

const canvas = document.getElementById("game")                     ;
const ctx = canvas.getContext("2d")                            ;
const W = canvas.width, H = canvas.height;

// ---- Rink geometry (pixels) ----
const RINK = { x: 70, y: 30, w: W - 140, h: H - 60 };
const HOUSE = { x: W / 2, y: 150 };          // centre of the rings ("button")
const RINGS = [92, 62, 34, 12];              // outer -> inner radii
const HACK = { x: W / 2, y: H - 92 };        // throwing position
const STONE_R = 17;
const HOG_Y = 300;                            // decorative hog line
const FRICTION = 135;                          // px/s^2 deceleration
const SWEEP_FACTOR = 0.45;                    // friction multiplier while sweeping
const STOP_SPEED = 4;                         // px/s
const STONES_PER_END = 4;
const TOTAL_ENDS = 3;

// ---- Game state ----
let stones          = [];
let scores = { red: 0, yellow: 0 };
let endNumber = 1;
let thrown = { red: 0, yellow: 0 };
let turn       = "red";     // whose throw
let phase = "aim";          // aim | charging | sliding | aiWait | endOver | matchOver
let aimAngle = -Math.PI / 2;
let power = 0, powerDir = 1;
let curlDir = 0;            // -1 left, 0 none, 1 right (player choice)
let sweeping = false;
let vsAI = true;
let soundOn = true;
let particles             = [];
let lastTime = performance.now();
let aiTimer = 0;
let message = "";

const $ = id => document.getElementById(id);

// ---- Tiny sound synth (WebAudio, no assets) ----
let audioCtx                      = null;
function beep(freq        , dur        , type                 , gain         )       {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || "sine"; o.frequency.value = freq;
    g.gain.setValueAtTime(gain || 0.08, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* audio unavailable: play silently */ }
}
const sndThrow = () => beep(220, 0.18, "triangle", 0.06);
const sndHit   = v => beep(120 + Math.min(200, v), 0.09, "square", 0.05);
const sndScore = () => { beep(660, .15, "sine", .07); setTimeout(() => beep(880, .2, "sine", .07), 130); };

// ---- Helpers ----
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const teamName = t => t === "red" ? (vsAI ? "You" : "Red") : (vsAI ? "Rival AI" : "Yellow");
const other = t => t === "red" ? "yellow" : "red";

function setMsg(text        )       { message = text; $("msg").textContent = text; }

function updateHud() {
  $("scoreYou").textContent = scores.red;
  $("scoreAi").textContent = scores.yellow;
  $("endInfo").textContent = Math.min(endNumber, TOTAL_ENDS) + " / " + TOTAL_ENDS;
  $("stonesInfo").textContent =
    "🔴 " + (STONES_PER_END - thrown.red) + " · 🟡 " + (STONES_PER_END - thrown.yellow);
}

// ---- Match / end flow ----
function newMatch() {
  scores = { red: 0, yellow: 0 };
  endNumber = 1;
  startEnd("red");
  setMsg(vsAI ? "Your throw! Aim with the mouse, hold to charge, release!"
              : "Red to throw! Aim, hold to charge, release!");
}
function startEnd(firstThrower) {
  stones = [];
  thrown = { red: 0, yellow: 0 };
  turn = firstThrower;
  phase = "aim";
  power = 0; curlDir = 0; sweeping = false;
  updateHud();
  maybeAiTurn();
}
function maybeAiTurn() {
  if (vsAI && turn === "yellow" && phase === "aim") {
    phase = "aiWait"; aiTimer = 0.9;
    setMsg("Rival AI is lining up its shot…");
  }
}
function allThrown() {
  return thrown.red >= STONES_PER_END && thrown.yellow >= STONES_PER_END;
}

function throwStone(team, angle, power01, curl) {
  const speed = 200 + power01 * 520;         // px/s
  stones.push({
    x: HACK.x, y: HACK.y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    team, curl: curl || 0, moving: true, spin: (curl || 0) * 2.2
  });
  thrown[team]++;
  phase = "sliding";
  sndThrow();
  updateHud();
  if (team === "red" || !vsAI)
    setMsg("Stone away! Hold " + (vsAI ? "Space / press" : "Space") + " to sweep! 🧹");
}

// ---- AI: aim at button, or take out player's best stone ----
function aiThrow() {
  const mine = stones.filter(s => s.team === "yellow");
  const theirs = stones.filter(s => s.team === "red")
                       .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE));
  let target = { x: HOUSE.x, y: HOUSE.y };
  let extraPower = 0;
  if (theirs.length && dist(theirs[0], HOUSE) < RINGS[0] &&
      (!mine.length || dist(theirs[0], HOUSE) < Math.min(...mine.map(s => dist(s, HOUSE))))) {
    target = { x: theirs[0].x, y: theirs[0].y };   // takeout shot
    extraPower = 0.16;
  }
  const d = dist(HACK, target);
  // speed needed so friction stops the stone at the target: v = sqrt(2*a*d)
  const vNeed = Math.sqrt(2 * FRICTION * d);
  let p = (vNeed - 200) / 520 + extraPower;
  p += (Math.random() - 0.5) * 0.055;               // human-ish error
  p = Math.max(0.05, Math.min(1, p));
  const angle = Math.atan2(target.y - HACK.y, target.x - HACK.x)
              + (Math.random() - 0.5) * 0.018;
  throwStone("yellow", angle, p, Math.random() < 0.4 ? (Math.random() < 0.5 ? -1 : 1) : 0);
  setMsg("Rival AI throws…");
}

// ---- Physics ----
function stepPhysics(dt) {
  let anyMoving = false;
  for (const s of stones) {
    if (!s.moving) continue;
    anyMoving = true;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed <= STOP_SPEED) { s.vx = s.vy = 0; s.moving = false; continue; }
    const sweep = (sweeping && s.team === turn) ? SWEEP_FACTOR : 1;
    const decel = FRICTION * sweep;
    const ns = Math.max(0, speed - decel * dt);
    s.vx *= ns / speed; s.vy *= ns / speed;
    if (s.curl) { // lateral curl, stronger as the stone slows
      const lat = s.curl * 14 * (1 - ns / 700) * dt;
      const px = -s.vy / (ns || 1), py = s.vx / (ns || 1);
      s.vx += px * lat; s.vy += py * lat;
    }
    s.x += s.vx * dt; s.y += s.vy * dt;
    if (Math.random() < 0.5)
      particles.push({ x: s.x + (Math.random()-.5)*20, y: s.y + STONE_R,
                       vx: (Math.random()-.5)*14, vy: 18 + Math.random()*22,
                       life: 0.5, r: 1 + Math.random()*2 });
  }
  // Elastic collisions (equal mass)
  for (let i = 0; i < stones.length; i++) {
    for (let j = i + 1; j < stones.length; j++) {
      const a = stones[i], b = stones[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy), min = STONE_R * 2;
      if (d > 0 && d < min) {
        const nx = dx / d, ny = dy / d, overlap = (min - d) / 2;
        a.x -= nx * overlap; a.y -= ny * overlap;
        b.x += nx * overlap; b.y += ny * overlap;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const rest = 0.92;
          const imp = -(1 + rest) * vn / 2;
          a.vx -= imp * nx; a.vy -= imp * ny;
          b.vx += imp * nx; b.vy += imp * ny;
          a.moving = b.moving = true;
          if (Math.abs(vn) > 40) sndHit(Math.abs(vn));
          for (let k = 0; k < 8; k++)
            particles.push({ x: (a.x+b.x)/2, y: (a.y+b.y)/2,
              vx: (Math.random()-.5)*90, vy: (Math.random()-.5)*90,
              life: 0.35, r: 1.5 + Math.random()*2 });
        }
      }
    }
  }
  // Remove stones that leave the sheet
  stones = stones.filter(s =>
    s.x > RINK.x - 30 && s.x < RINK.x + RINK.w + 30 &&
    s.y > RINK.y - 40 && s.y < RINK.y + RINK.h + 10);
  return anyMoving;
}

function onStonesStopped() {
  sweeping = false;
  if (allThrown()) { scoreEnd(); return; }
  turn = other(turn);
  phase = "aim"; power = 0; curlDir = 0;
  updateHud();
  if (vsAI && turn === "yellow") { maybeAiTurn(); return; }
  setMsg(teamName(turn) + " to throw — " +
         (STONES_PER_END - thrown[turn]) + " stone(s) left this end.");
}

function scoreEnd() {
  const inHouse = stones.filter(s => dist(s, HOUSE) <= RINGS[0] + STONE_R)
                        .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE));
  let text;
  if (!inHouse.length) {
    text = "Blank end — nobody scores!";
  } else {
    const winner = inHouse[0].team;
    const rivalBest = inHouse.find(s => s.team !== winner);
    const limit = rivalBest ? dist(rivalBest, HOUSE) : Infinity;
    const pts = inHouse.filter(s => s.team === winner && dist(s, HOUSE) < limit).length;
    scores[winner] += pts;
    text = teamName(winner) + " score" + (winner === "red" && vsAI ? "" : "s") +
           " " + pts + " point" + (pts > 1 ? "s" : "") + " in end " + endNumber + "!";
    sndScore();
  }
  updateHud();
  if (endNumber >= TOTAL_ENDS) {
    phase = "matchOver";
    const result = scores.red === scores.yellow ? "It's a draw! 🤝"
      : (scores.red > scores.yellow
          ? (vsAI ? "🏆 You win the match!" : "🏆 Red wins the match!")
          : (vsAI ? "Rival AI wins the match. Rematch?" : "🏆 Yellow wins the match!"));
    setMsg(text + "  Final: 🔴 " + scores.red + " — 🟡 " + scores.yellow + ". " + result);
  } else {
    phase = "endOver";
    setMsg(text + "  Click / tap the ice for end " + (endNumber + 1) + ".");
  }
}

function nextEnd() {
  endNumber++;
  // Loser of the end throws first next end (simple hammer rule); blank -> alternate.
  startEnd(endNumber % 2 === 0 ? "yellow" : "red");
  if (!(vsAI && turn === "yellow"))
    setMsg("End " + endNumber + " — " + teamName(turn) + " to throw first.");
}

// ---- Drawing ----
function drawStone(s) {
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.beginPath(); ctx.ellipse(3, 5, STONE_R, STONE_R * 0.82, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(20,50,90,.28)"; ctx.fill();               // shadow
  const g = ctx.createRadialGradient(-6, -7, 3, 0, 0, STONE_R);
  g.addColorStop(0, "#ffffff"); g.addColorStop(0.55, "#c9d6e2"); g.addColorStop(1, "#7e93a8");
  ctx.beginPath(); ctx.arc(0, 0, STONE_R, 0, Math.PI * 2);
  ctx.fillStyle = g; ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = "#5b7186"; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, STONE_R * 0.62, 0, Math.PI * 2); // running band
  ctx.strokeStyle = "rgba(90,115,140,.55)"; ctx.lineWidth = 3; ctx.stroke();
  const col = s.team === "red" ? "#e23b3b" : "#f5c518";           // handle
  ctx.beginPath(); ctx.arc(0, 0, STONE_R * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = col; ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath(); ctx.arc(-3, -3, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.fill();
  ctx.restore();
}

function draw() {
  // Ice sheet
  const ice = ctx.createLinearGradient(0, 0, 0, H);
  ice.addColorStop(0, "#eaf6ff"); ice.addColorStop(0.5, "#d7ecfb"); ice.addColorStop(1, "#c2e0f6");
  ctx.fillStyle = "#8fb8d8"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = ice;
  ctx.beginPath(); ctx.roundRect(RINK.x, RINK.y, RINK.w, RINK.h, 14); ctx.fill();
  // Pebble sparkle
  ctx.fillStyle = "rgba(255,255,255,.5)";
  for (let i = 0; i < 90; i++) {
    const x = RINK.x + ((i * 137.5) % RINK.w), y = RINK.y + ((i * 89.3) % RINK.h);
    ctx.fillRect(x, y, 2, 2);
  }
  // Lines
  ctx.strokeStyle = "rgba(30,90,160,.55)"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(RINK.x, HOUSE.y); ctx.lineTo(RINK.x + RINK.w, HOUSE.y); ctx.stroke(); // tee
  ctx.beginPath(); ctx.moveTo(W/2, RINK.y); ctx.lineTo(W/2, RINK.y + RINK.h); ctx.stroke();          // centre
  ctx.strokeStyle = "rgba(226,59,59,.7)"; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(RINK.x, HOG_Y); ctx.lineTo(RINK.x + RINK.w, HOG_Y); ctx.stroke();      // hog
  ctx.fillStyle = "rgba(30,90,160,.75)"; ctx.font = "12px sans-serif"; ctx.textAlign = "left";
  ctx.fillText("HOG LINE", RINK.x + 6, HOG_Y - 8);
  // House rings
  const ringCols = ["#2f7fd0", "#ffffff", "#e23b3b", "#ffffff"];
  RINGS.forEach((r, i) => {
    ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, r, 0, Math.PI * 2);
    ctx.fillStyle = ringCols[i]; ctx.fill();
    ctx.strokeStyle = "rgba(20,60,110,.35)"; ctx.lineWidth = 1.5; ctx.stroke();
  });
  ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, 4, 0, Math.PI * 2);
  ctx.fillStyle = "#12325e"; ctx.fill();
  // Hack
  ctx.fillStyle = "#34506e";
  ctx.beginPath(); ctx.roundRect(HACK.x - 26, HACK.y + 14, 52, 9, 4); ctx.fill();

  // Aim guide
  if (phase === "aim" || phase === "charging") {
    const len = 120 + power * 300;
    ctx.save();
    ctx.setLineDash([7, 7]); ctx.lineWidth = 3;
    ctx.strokeStyle = turn === "red" ? "rgba(226,59,59,.85)" : "rgba(200,150,0,.9)";
    ctx.beginPath();
    ctx.moveTo(HACK.x, HACK.y);
    // slight curve preview when curl selected
    const ex = HACK.x + Math.cos(aimAngle) * len, ey = HACK.y + Math.sin(aimAngle) * len;
    const mx = HACK.x + Math.cos(aimAngle) * len / 2 - Math.sin(aimAngle) * curlDir * 26;
    const my = HACK.y + Math.sin(aimAngle) * len / 2 + Math.cos(aimAngle) * curlDir * 26;
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke(); ctx.restore();
    drawStone({ x: HACK.x, y: HACK.y, team: turn });
    if (curlDir) {
      ctx.fillStyle = "#12325e"; ctx.font = "bold 15px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(curlDir < 0 ? "↩ curl left" : "curl right ↪", HACK.x, HACK.y + 48);
    }
  }
  // Sweeping indicator
  if (phase === "sliding" && sweeping) {
    ctx.fillStyle = "rgba(18,50,94,.85)"; ctx.font = "bold 20px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("🧹 SWEEP! SWEEP!", W / 2, H - 26);
  }
  for (const s of stones) drawStone(s);
  // Particles
  for (const p of particles) {
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255," + Math.max(0, p.life * 1.6) + ")"; ctx.fill();
  }
  // End / match overlay hint
  if (phase === "endOver" || phase === "matchOver") {
    ctx.fillStyle = "rgba(11,30,58,.45)"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#fff"; ctx.font = "bold 30px sans-serif"; ctx.textAlign = "center";
    ctx.fillText(phase === "matchOver" ? "Match over" : "End " + endNumber + " complete", W/2, H/2 - 14);
    ctx.font = "19px sans-serif";
    ctx.fillText("🔴 " + scores.red + "  —  🟡 " + scores.yellow, W/2, H/2 + 22);
    ctx.font = "16px sans-serif";
    ctx.fillText(phase === "matchOver" ? "Press “New match” to play again"
                                       : "Click / tap to start the next end", W/2, H/2 + 56);
  }
}

// ---- Main loop ----
function frame(now) {
  const dt = Math.min(0.033, (now - lastTime) / 1000);
  lastTime = now;
  if (phase === "charging") {
    power += powerDir * dt * 0.85;
    if (power >= 1) { power = 1; powerDir = -1; }
    if (power <= 0) { power = 0; powerDir = 1; }
  }
  $("powerfill").style.width = (phase === "charging" ? power * 100 : 0) + "%";
  if (phase === "aiWait") {
    aiTimer -= dt;
    if (aiTimer <= 0) aiThrow();
  }
  if (phase === "sliding") {
    if (!stepPhysics(dt)) onStonesStopped();
  } else {
    stepPhysics(dt); // settle any residual motion visuals
  }
  particles = particles.filter(p => (p.life -= dt) > 0);
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; }
  draw();
  requestAnimationFrame(frame);
}

// ---- Input ----
function pointerPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width,
           y: (e.clientY - r.top) * H / r.height };
}
function updateAim(e) {
  if (phase !== "aim" && phase !== "charging") return;
  const p = pointerPos(e);
  let a = Math.atan2(p.y - HACK.y, p.x - HACK.x);
  // Clamp aim to a sensible forward cone
  const min = -Math.PI / 2 - 0.42, max = -Math.PI / 2 + 0.42;
  aimAngle = Math.max(min, Math.min(max, a));
}
canvas.addEventListener("pointermove", updateAim);
canvas.addEventListener("pointerdown", e => {
  updateAim(e);
  if (phase === "endOver") { nextEnd(); return; }
  if (phase === "aim" && !(vsAI && turn === "yellow")) {
    phase = "charging"; power = 0; powerDir = 1;
  } else if (phase === "sliding") {
    sweeping = true;
  }
});
window.addEventListener("pointerup", () => {
  if (phase === "charging") throwStone(turn, aimAngle, Math.max(0.04, power), curlDir);
  sweeping = false;
});
window.addEventListener("keydown", e => {
  if (e.code === "Space") {
    e.preventDefault();
    if (phase === "sliding") sweeping = true;
    else if (phase === "aim" && !(vsAI && turn === "yellow")) {
      phase = "charging"; power = 0; powerDir = 1;
    }
  }
  if (e.key === "q" || e.key === "Q") curlDir = curlDir === -1 ? 0 : -1;
  if (e.key === "e" || e.key === "E") curlDir = curlDir === 1 ? 0 : 1;
  if (e.key === "ArrowLeft")  aimAngle = Math.max(-Math.PI/2 - 0.42, aimAngle - 0.02);
  if (e.key === "ArrowRight") aimAngle = Math.min(-Math.PI/2 + 0.42, aimAngle + 0.02);
});
window.addEventListener("keyup", e => {
  if (e.code === "Space") {
    if (phase === "charging") throwStone(turn, aimAngle, Math.max(0.04, power), curlDir);
    sweeping = false;
  }
});

$("restart").addEventListener("click", newMatch);
$("modeBtn").addEventListener("click", () => {
  vsAI = !vsAI;
  $("modeBtn").textContent = vsAI ? "Mode: vs AI" : "Mode: 2 players";
  $("modeBtn").classList.toggle("on", !vsAI);
  newMatch();
});
$("soundBtn").addEventListener("click", () => {
  soundOn = !soundOn;
  $("soundBtn").textContent = "Sound: " + (soundOn ? "on" : "off");
});

newMatch();
requestAnimationFrame(frame);
