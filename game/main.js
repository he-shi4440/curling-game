"use strict";
// Granite & Ice — a complete curling game on one sheet of ice.
// You (red) against the house skip (yellow): 3 ends, 4 stones each per end,
// hammer to the team that did not score, real curling scoring.
const cv = document.getElementById("sheet");
const ctx = cv.getContext("2d");
const W = cv.width, H = cv.height;
const CX = W / 2;                 // centre line
const HOUSE_Y = 150;              // tee line
const HACK_Y = H - 90;            // delivery hack
const R = 17;                     // stone radius
const RINGS = [92, 62, 34, 13];   // house rings, outer to button
const FRICTION = 44;              // px/s^2 on clean ice, keen sheet
const SWEEP_FRICTION = 24;        // swept ice is slicker
const STONES_PER_END = 4;
const ENDS = 3;

let stones = [];        // {x,y,vx,vy,team,spin,moving,trail:[]}
let end = 1;
let score = { red: 0, yellow: 0 };
let hammer = "red";     // who throws last this end
let turn = "yellow";    // hammer throws last, so the other team leads
let thrown = { red: 0, yellow: 0 };
let phase = "aim";      // aim | charge | run | aiwait | over
let aimX = CX;
let power = 0, powerDir = 1;
let curl = 1;           // -1 left, +1 right
let sweeping = false;
let message = "Your lead stone. Aim with the mouse.";
let aiTimer = 0;
let particles = [];

const other = t => (t === "red" ? "yellow" : "red");
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const tee = { x: CX, y: HOUSE_Y };

function resetMatch() {
  end = 1; score = { red: 0, yellow: 0 }; hammer = "red";
  startEnd();
  message = "New match. Yellow leads, you hold the hammer.";
}
function startEnd() {
  stones = []; thrown = { red: 0, yellow: 0 };
  turn = other(hammer); phase = "aim"; power = 0;
}
function stonesLeft(team) { return STONES_PER_END - thrown[team]; }
function liveStone() { return stones.find(s => s.moving); }

function deliver(team, targetX, speed, spin) {
  const dx = targetX - CX, dy = HOUSE_Y - HACK_Y;
  const len = Math.hypot(dx, dy);
  stones.push({
    x: CX, y: HACK_Y, vx: dx / len * speed, vy: dy / len * speed,
    team, spin, moving: true, trail: []
  });
  thrown[team]++;
  phase = "run";
  playTone(team === "red" ? 220 : 196, 0.12, "sine");
}

// ---- physics -------------------------------------------------------------
function stepPhysics(dt) {
  for (const s of stones) {
    if (!s.moving) continue;
    const speed = Math.hypot(s.vx, s.vy);
    if (speed < 4) { s.moving = false; s.vx = s.vy = 0; continue; }
    const swept = sweeping && s.team === "red";
    const fric = swept ? SWEEP_FRICTION : FRICTION;
    // curl: lateral bend that grows as the stone slows, eased by sweeping
    const bend = s.spin * 26 * (1 - Math.min(speed, 320) / 340) * (swept ? 0.35 : 1);
    const px = -s.vy / speed, py = s.vx / speed;
    s.vx += px * bend * dt; s.vy += py * bend * dt;
    const ns = Math.max(0, speed - fric * dt);
    s.vx *= ns / speed; s.vy *= ns / speed;
    s.x += s.vx * dt; s.y += s.vy * dt;
    s.trail.push({ x: s.x, y: s.y });
    if (s.trail.length > 90) s.trail.shift();
    if (swept && Math.random() < 0.7)
      particles.push({ x: s.x + (Math.random() - 0.5) * 40, y: s.y - 26,
                       vx: (Math.random() - 0.5) * 60, vy: -40 - Math.random() * 50, life: 0.5 });
    // out of play: side boards, back line, or short of the hog line at rest
    if (s.x < R || s.x > W - R || s.y < HOUSE_Y - RINGS[0] - 46) {
      s.moving = false; s.out = true;
    }
  }
  // elastic collisions between equal stones
  for (let i = 0; i < stones.length; i++) for (let j = i + 1; j < stones.length; j++) {
    const a = stones[i], b = stones[j];
    if (a.out || b.out) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d === 0 || d >= 2 * R) continue;
    const nx = dx / d, ny = dy / d, overlap = 2 * R - d;
    a.x -= nx * overlap / 2; a.y -= ny * overlap / 2;
    b.x += nx * overlap / 2; b.y += ny * overlap / 2;
    const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
    const rel = rvx * nx + rvy * ny;
    if (rel < 0) {
      const imp = -rel * 0.96;
      a.vx -= imp * nx; a.vy -= imp * ny;
      b.vx += imp * nx; b.vy += imp * ny;
      a.moving = b.moving = true;
      playTone(880, 0.07, "triangle");
    }
  }
  stones = stones.filter(s => !s.out);
  if (phase === "run" && !stones.some(s => s.moving)) settle();
}

function settle() {
  // a stone short of the hog line (y > 300) that never reached the house is removed
  stones = stones.filter(s => s.y < 320);
  if (thrown.red >= STONES_PER_END && thrown.yellow >= STONES_PER_END) return scoreEnd();
  turn = other(turn);
  if (stonesLeft(turn) === 0) turn = other(turn);
  phase = "aim"; power = 0;
  if (turn === "yellow") { phase = "aiwait"; aiTimer = 0.9; message = "Yellow skip is reading the ice…"; }
  else message = stonesLeft("red") === 1 && hammer === "red"
    ? "Last stone — the hammer is yours." : "Your stone. Aim, charge, deliver.";
}

function scoreEnd() {
  const inHouse = stones.filter(s => dist(s, tee) < RINGS[0] + R)
                        .sort((a, b) => dist(a, tee) - dist(b, tee));
  let text;
  if (!inHouse.length) {
    text = "Blank end. Hammer stays with " + hammer + ".";
  } else {
    const winner = inHouse[0].team;
    const bestLoser = inHouse.find(s => s.team !== winner);
    const limit = bestLoser ? dist(bestLoser, tee) : Infinity;
    const pts = inHouse.filter(s => s.team === winner && dist(s, tee) < limit).length;
    score[winner] += pts;
    text = (winner === "red" ? "You take" : "Yellow takes") + " " + pts +
           (pts === 1 ? " point" : " points") + " in end " + end + ".";
    hammer = other(winner);
  }
  if (end >= ENDS) {
    phase = "over";
    message = text + "  Final: You " + score.red + " — " + score.yellow + " Yellow. " +
      (score.red > score.yellow ? "You win the match!" :
       score.red < score.yellow ? "Yellow wins. Run it back?" : "A dead heat.");
  } else {
    end++; startEnd();
    message = text + " End " + end + ": " + other(hammer) + " leads, " + hammer + " has hammer.";
    if (turn === "yellow") { phase = "aiwait"; aiTimer = 1.1; }
  }
}

// ---- the yellow skip ------------------------------------------------------
function aiDeliver() {
  const mine = stones.filter(s => s.team === "yellow");
  const theirs = stones.filter(s => s.team === "red")
                       .sort((a, b) => dist(a, tee) - dist(b, tee));
  const myBest = mine.length ? Math.min(...mine.map(s => dist(s, tee))) : Infinity;
  let targetX = CX + (Math.random() - 0.5) * 30;
  let speed = 330 + Math.random() * 26;         // draw weight to the tee
  let spin = Math.random() < 0.5 ? -1 : 1;
  if (theirs.length && dist(theirs[0], tee) < myBest && dist(theirs[0], tee) < 80) {
    // take-out: hit the shot stone with pace
    targetX = theirs[0].x + (Math.random() - 0.5) * 14;
    speed = 470 + Math.random() * 40;
    spin = theirs[0].x < CX ? 1 : -1;
    message = "Yellow calls the take-out!";
  } else if (mine.length && myBest < 46) {
    targetX = CX + (Math.random() < 0.5 ? -64 : 64);   // guard in front
    speed = 292 + Math.random() * 18;
    message = "Yellow puts up a guard.";
  } else {
    message = "Yellow draws toward the button.";
  }
  targetX -= spin * 34;                          // allow for the curl
  deliver("yellow", targetX, speed, spin);
}

// ---- sound ----------------------------------------------------------------
let audio = null;
function playTone(freq, dur, type) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.12, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination);
    o.start(); o.stop(audio.currentTime + dur);
  } catch (e) { /* silent ice */ }
}

// ---- drawing --------------------------------------------------------------
function drawSheet() {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#e8f4fd"); grad.addColorStop(1, "#cfe6f7");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(90,140,190,.25)"; ctx.lineWidth = 1;
  for (let x = 20; x < W; x += 26) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  // house rings
  const ringColors = ["#2b6cb0", "#ffffff", "#c53030", "#ffffff"];
  RINGS.forEach((r, i) => {
    ctx.beginPath(); ctx.arc(CX, HOUSE_Y, r, 0, Math.PI * 2);
    ctx.fillStyle = ringColors[i]; ctx.fill();
    ctx.strokeStyle = "rgba(40,70,110,.5)"; ctx.stroke();
  });
  // lines: centre, tee, hog, back
  ctx.strokeStyle = "#b03a3a"; ctx.lineWidth = 3;
  line(CX, 0, CX, H); line(0, HOUSE_Y, W, HOUSE_Y);
  ctx.strokeStyle = "#2b6cb0"; line(0, 320, W, 320);
  ctx.strokeStyle = "#b03a3a"; line(0, HOUSE_Y - RINGS[0] - 46, W, HOUSE_Y - RINGS[0] - 46);
  ctx.fillStyle = "#33506e"; ctx.font = "13px Georgia";
  ctx.fillText("hog line", 8, 314); ctx.fillText("back line", 8, HOUSE_Y - RINGS[0] - 52);
  // hack
  ctx.fillStyle = "#444"; ctx.fillRect(CX - 26, HACK_Y + 14, 52, 8);
}
function line(x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

function drawStone(s) {
  // brush trail left in the frost
  if (s.trail.length > 2) {
    ctx.beginPath();
    s.trail.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.strokeStyle = "rgba(255,255,255,.75)"; ctx.lineWidth = 20; ctx.lineCap = "round"; ctx.stroke();
  }
  const g = ctx.createRadialGradient(s.x - 6, s.y - 7, 3, s.x, s.y, R);
  g.addColorStop(0, "#f4f6f8"); g.addColorStop(0.65, "#aeb9c2"); g.addColorStop(1, "#6e7c88");
  ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = "#4a5864"; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(s.x, s.y, 9.5, 0, Math.PI * 2);
  ctx.fillStyle = s.team === "red" ? "#c53030" : "#e9b949"; ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.stroke();
  // handle
  ctx.strokeStyle = "#2d3748"; ctx.lineWidth = 4; ctx.lineCap = "round";
  const a = s.spin * 0.7;
  line(s.x - Math.cos(a) * 7, s.y - Math.sin(a) * 7, s.x + Math.cos(a) * 7, s.y + Math.sin(a) * 7);
}

function drawAim() {
  if (turn !== "red" || (phase !== "aim" && phase !== "charge")) return;
  ctx.setLineDash([6, 8]); ctx.strokeStyle = "rgba(197,48,48,.65)"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(CX, HACK_Y);
  ctx.quadraticCurveTo((CX + aimX) / 2 + curl * 30, (HACK_Y + HOUSE_Y) / 2, aimX, HOUSE_Y);
  ctx.stroke(); ctx.setLineDash([]);
  drawStone({ x: CX, y: HACK_Y, team: "red", spin: curl, trail: [] });
  ctx.fillStyle = "#33506e"; ctx.font = "14px Georgia";
  ctx.fillText("curl " + (curl < 0 ? "◀ left" : "right ▶") + "  (Q/E)", CX - 52, HACK_Y + 44);
  if (phase === "charge") {
    ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.fillRect(CX - 90, H - 34, 180, 14);
    ctx.fillStyle = power < 0.55 ? "#38a169" : power < 0.8 ? "#e9b949" : "#c53030";
    ctx.fillRect(CX - 90, H - 34, 180 * power, 14);
    ctx.fillStyle = "#33506e"; ctx.fillText("weight", CX - 22, H - 40);
  }
}

function drawParticles(dt) {
  particles = particles.filter(p => (p.life -= dt) > 0);
  ctx.fillStyle = "rgba(255,255,255,.9)";
  for (const p of particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2); ctx.fill();
  }
}

function hud() {
  document.getElementById("hud").textContent =
    "End " + Math.min(end, ENDS) + " of " + ENDS +
    "   ·   You " + score.red + " — " + score.yellow + " Yellow" +
    "   ·   Hammer: " + (hammer === "red" ? "You" : "Yellow") +
    "   ·   Stones left  You " + stonesLeft("red") + " / Yellow " + stonesLeft("yellow");
  document.getElementById("msg").textContent = message;
}

// ---- input ----------------------------------------------------------------
cv.addEventListener("mousemove", e => {
  const r = cv.getBoundingClientRect();
  aimX = Math.max(30, Math.min(W - 30, (e.clientX - r.left) * W / r.width));
});
cv.addEventListener("mousedown", () => {
  if (turn === "red" && phase === "aim") { phase = "charge"; power = 0; powerDir = 1; }
});
window.addEventListener("mouseup", () => {
  if (phase !== "charge") return;
  const speed = 250 + power * 300;               // draw weight … take-out weight
  deliver("red", aimX - curl * 34, speed, curl);
  message = power > 0.78 ? "Take-out weight!" : "Away she goes — sweep with SPACE!";
});
window.addEventListener("keydown", e => {
  if (e.code === "Space") { sweeping = true; e.preventDefault(); }
  if (e.key === "q" || e.key === "Q") curl = -1;
  if (e.key === "e" || e.key === "E") curl = 1;
});
window.addEventListener("keyup", e => { if (e.code === "Space") sweeping = false; });
document.getElementById("restart").addEventListener("click", resetMatch);

// ---- main loop --------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  if (phase === "charge") {
    power += powerDir * dt * 0.85;
    if (power > 1) { power = 1; powerDir = -1; }
    if (power < 0) { power = 0; powerDir = 1; }
  }
  if (phase === "aiwait" && (aiTimer -= dt) <= 0) aiDeliver();
  stepPhysics(dt);
  drawSheet();
  stones.forEach(drawStone);
  drawAim();
  drawParticles(dt);
  if (sweeping && liveStone() && liveStone().team === "red") {
    ctx.fillStyle = "#2b6cb0"; ctx.font = "bold 20px Georgia";
    ctx.fillText("SWEEP! SWEEP!", CX - 78, 40);
  }
  hud();
  requestAnimationFrame(frame);
}
resetMatch();
requestAnimationFrame(frame);
