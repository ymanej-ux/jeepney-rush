// Jeepney Rush: an original canvas game in plain JavaScript.

// ---------- Settings (try changing these!) ----------
const WIDTH = 360;            // size of the game world; CSS stretches it to fit the screen
const HEIGHT = 640;
const LANES = [80, 180, 280]; // x position of the middle of each lane
const START_SPEED = 220;      // pixels per second
const MAX_SPEED = 620;
const SPEED_UP = 6;           // extra pixels per second, gained every second
const POINTS_PER_PASSENGER = 10;
const BEST_KEY = 'jeepneyRush.best';

// ---------- Page elements ----------
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const titleText = document.getElementById('title');
const messageText = document.getElementById('message');
const bestText = document.getElementById('best');
const playButton = document.getElementById('play');
const muteButton = document.getElementById('mute');

// Draw with extra pixels on sharp screens so the picture is not blurry
const sharpness = Math.min(window.devicePixelRatio || 1, 3);
canvas.width = WIDTH * sharpness;
canvas.height = HEIGHT * sharpness;
ctx.scale(sharpness, sharpness);

// ---------- Game state: everything that changes while you play ----------
let state = 'ready';   // 'ready', 'playing', 'paused' or 'over'
let jeep;
let items;             // passengers, potholes and cars now on the road
let speed;
let score;
let passengers;
let roadOffset;        // how far the road has scrolled (for the moving lines)
let distanceToNextRow;
let safeLane;          // the lane that is guaranteed to have no obstacle
let overAt = 0;        // when the last game ended
let best = loadBest();

function resetGame() {
  jeep = { lane: 1, x: LANES[1], y: 540, w: 50, h: 92 };
  items = [];
  speed = START_SPEED;
  score = 0;
  passengers = 0;
  roadOffset = 0;
  distanceToNextRow = 0;
  safeLane = 1;
}

// ---------- High score (saved in the browser) ----------
function loadBest() {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch (error) {
    return 0; // some private windows block storage; the game still works
  }
}

function saveBest() {
  try {
    localStorage.setItem(BEST_KEY, String(best));
  } catch (error) {
    // storage is blocked: keep the score only until the page closes
  }
}

// ---------- Sounds (made by code, no sound files) ----------
let audio = null;
let muted = false;

function beep(frequency, seconds, type, delay = 0) {
  if (muted || !audio) return;
  const start = audio.currentTime + delay;
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.type = type;
  tone.frequency.value = frequency;
  volume.gain.setValueAtTime(0.12, start);
  volume.gain.exponentialRampToValueAtTime(0.001, start + seconds);
  tone.connect(volume).connect(audio.destination);
  tone.start(start);
  tone.stop(start + seconds);
}

function unlockSound() {
  // browsers only allow sound after the player clicks, taps or presses a key
  const AudioClass = window.AudioContext || window.webkitAudioContext;
  if (!audio && AudioClass) audio = new AudioClass();
  if (audio && audio.state === 'suspended') audio.resume();
}

// ---------- Starting, pausing, ending ----------
function startGame() {
  unlockSound();
  if (state !== 'paused') resetGame();
  state = 'playing';
  overlay.hidden = true;
  beep(392, 0.12, 'square');
  beep(523, 0.18, 'square', 0.13);
}

function pauseGame() {
  if (state !== 'playing') return;
  state = 'paused';
  showOverlay('Pahuway sa', 'Iskor karon: ' + score, 'Padayon');
}

function endGame() {
  state = 'over';
  overAt = performance.now();
  const isNewBest = score > best;
  if (isNewBest) {
    best = score;
    saveBest();
  }
  beep(150, 0.3, 'sawtooth');
  beep(90, 0.45, 'sawtooth', 0.15);
  showOverlay(
    isNewBest ? 'Bag-ong rekord!' : 'Naigo ka!',
    'Iskor: ' + score + ' (' + passengers + ' ka pasahero)',
    'Usba'
  );
}

function showOverlay(title, message, buttonText) {
  titleText.textContent = title;
  messageText.textContent = message;
  bestText.textContent = 'Pinakataas nga iskor: ' + best;
  playButton.textContent = buttonText;
  overlay.hidden = false;
}

// ---------- Making new things on the road ----------
function randomFrom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function makeItem(kind, lane) {
  const sizes = { car: [52, 86], pothole: [58, 42], passenger: [30, 40] };
  const [w, h] = sizes[kind];
  const color = randomFrom(['#e4572e', '#3d8bfd', '#8e5bd9', '#eeeeee']);
  return { kind, lane, x: LANES[lane], y: -60, w, h, color, safeLane };
}

// A "row" is one group of things that enter the screen together.
function spawnRow() {
  // The safe lane only moves one step at a time, so there is always a way through
  safeLane = randomFrom([safeLane - 1, safeLane, safeLane + 1].filter(n => n >= 0 && n <= 2));

  const otherLanes = [0, 1, 2].filter(lane => lane !== safeLane);
  const first = randomFrom(otherLanes);
  items.push(makeItem(randomFrom(['car', 'pothole']), first));

  const second = otherLanes.find(lane => lane !== first);
  const roll = Math.random();
  if (roll < 0.35) {
    items.push(makeItem(randomFrom(['car', 'pothole']), second));
  } else if (roll < 0.6) {
    items.push(makeItem('passenger', second));
  }

  if (Math.random() < 0.45) items.push(makeItem('passenger', safeLane));
}

// ---------- Collision detection ----------
// Do two boxes overlap? x and y are the middle of each box.
function isTouching(a, b) {
  const forgive = 0.85; // shrink the boxes a little so near misses feel fair
  return Math.abs(a.x - b.x) < (a.w + b.w) / 2 * forgive &&
         Math.abs(a.y - b.y) < (a.h + b.h) / 2 * forgive;
}

// ---------- Update: move everything. dt = seconds since the last frame ----------
function update(dt) {
  if (state !== 'playing') return;

  speed = Math.min(MAX_SPEED, speed + SPEED_UP * dt);
  const move = speed * dt;
  roadOffset += move;

  // slide the jeep toward the middle of its lane
  const gap = LANES[jeep.lane] - jeep.x;
  jeep.x += Math.sign(gap) * Math.min(Math.abs(gap), 1100 * dt);

  distanceToNextRow -= move;
  if (distanceToNextRow <= 0) {
    spawnRow();
    distanceToNextRow = 170 + speed * 0.35; // more space when faster
  }

  for (const item of items) {
    item.y += move;
    if (!isTouching(jeep, item)) continue;

    if (item.kind === 'passenger') {
      item.taken = true;
      passengers += 1;
      score += POINTS_PER_PASSENGER;
      beep(660, 0.08, 'triangle');
      beep(880, 0.12, 'triangle', 0.07);
    } else {
      endGame();
      return;
    }
  }

  // throw away things that were picked up or left the screen
  items = items.filter(item => !item.taken && item.y < HEIGHT + 60);
}

// ---------- Draw: paint the whole picture again ----------
function box(x, y, w, h, color, radius = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
}

function circle(x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function drawRoad() {
  box(0, 0, WIDTH, HEIGHT, '#4f9d45');         // grass
  box(30, 0, 300, HEIGHT, '#4a4e57');          // road
  box(30, 0, 4, HEIGHT, '#ffd23f');            // side lines
  box(326, 0, 4, HEIGHT, '#ffd23f');

  for (let y = (roadOffset % 80) - 80; y < HEIGHT; y += 80) {
    box(128, y, 4, 40, '#ffffff');             // lane lines
    box(228, y, 4, 40, '#ffffff');
  }

  for (let y = (roadOffset % 160) - 160; y < HEIGHT; y += 160) {
    circle(14, y + 40, 12, '#2f6b2f');         // trees
    circle(346, y + 120, 12, '#2f6b2f');
  }
}

function drawJeep() {
  const left = jeep.x - jeep.w / 2;
  const top = jeep.y - jeep.h / 2;
  for (const wheelY of [top + 12, top + 66]) {
    box(left - 4, wheelY, 8, 18, '#111', 3);
    box(left + jeep.w - 4, wheelY, 8, 18, '#111', 3);
  }
  box(left, top, jeep.w, jeep.h, '#d7263d', 8);              // body
  box(left + 8, top + 4, 34, 16, '#cfd8dc', 4);              // hood
  box(left + 6, top + 24, 38, 14, '#9ad8ff', 3);             // windshield
  box(left + 5, top + 42, 40, 44, '#ffd23f', 5);             // roof
  box(left + 10, top + 48, 30, 5, '#1b998b');                // roof stripes
  box(left + 10, top + 59, 30, 5, '#2455c3');
  box(left + 10, top + 70, 30, 5, '#d7263d');
  box(left + 4, top - 3, 10, 6, '#fff6a8', 2);               // headlights
  box(left + 36, top - 3, 10, 6, '#fff6a8', 2);
}

function drawItem(item) {
  const left = item.x - item.w / 2;
  const top = item.y - item.h / 2;

  if (item.kind === 'car') {
    box(left, top, item.w, item.h, item.color, 12);
    box(left + 7, top + 16, item.w - 14, 16, '#26323a', 4);
    box(left + 7, top + 56, item.w - 14, 13, '#26323a', 4);
    box(left + 5, top + item.h - 6, 10, 5, '#ff3b30', 2);    // tail lights
    box(left + item.w - 15, top + item.h - 6, 10, 5, '#ff3b30', 2);
  } else if (item.kind === 'pothole') {
    ctx.fillStyle = '#2a2320';
    ctx.strokeStyle = '#8a7f76';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(item.x, item.y, item.w / 2, item.h / 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    circle(item.x, item.y, 19, 'rgba(255, 210, 63, 0.45)');  // glow: "pick me up"
    box(item.x - 8, item.y - 3, 16, 22, '#1b998b', 5);       // body
    circle(item.x, item.y - 11, 8, '#c98b5e');               // head
    box(item.x + 7, item.y - 14, 4, 15, '#c98b5e', 2);       // waving arm
  }
}

function drawText(text, x, y, align) {
  ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.textAlign = align;
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = '#fff';
  ctx.fillText(text, x, y);
}

function draw() {
  drawRoad();
  items.forEach(drawItem);
  drawJeep();
  drawText('Iskor: ' + score, 10, 26, 'left');
  drawText('Rekord: ' + Math.max(best, score), WIDTH - 10, 26, 'right');
  drawText(Math.round(speed / 5) + ' km/h', 10, HEIGHT - 14, 'left');
}

// ---------- The game loop ----------
let lastTime = performance.now();

function gameLoop(now) {
  // limit dt so a slow or sleeping tab cannot make things jump through each other
  const dt = Math.max(0, Math.min((now - lastTime) / 1000, 0.05));
  lastTime = now;

  update(dt);                      // 1. move things and check collisions
  draw();                          // 2. paint the new picture
  requestAnimationFrame(gameLoop); // 3. ask the browser to call us again
}

// ---------- Controls ----------
function steer(direction) {
  if (state !== 'playing') return;
  jeep.lane = Math.max(0, Math.min(2, jeep.lane + direction));
}

// restarting right after a crash would hide the score, so wait a moment
function canStart() {
  return state !== 'playing' && performance.now() - overAt > 600;
}

document.addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    steer(event.key === 'ArrowLeft' ? -1 : 1);
  } else if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) {
    if (event.target === muteButton) return;
    event.preventDefault(); // so a focused button does not also "click"
    if (canStart()) startGame();
  }
});

// "pointer" events cover both a finger and a mouse
const SWIPE_DISTANCE = 30;  // pixels a finger must slide to count as a swipe
const touches = new Map();  // where each finger started

canvas.addEventListener('pointerdown', event => {
  touches.set(event.pointerId, event.clientX);
  canvas.setPointerCapture(event.pointerId); // keep following it outside the game
});

// swipe: steer as soon as the finger has slid far enough, toward where it slid
canvas.addEventListener('pointermove', event => {
  if (!touches.has(event.pointerId)) return;
  const moved = event.clientX - touches.get(event.pointerId);
  if (Math.abs(moved) < SWIPE_DISTANCE) return;
  touches.delete(event.pointerId); // one swipe, one lane
  steer(moved < 0 ? -1 : 1);
});

// tap: the finger lifted without sliding, so use which half it touched
canvas.addEventListener('pointerup', event => {
  if (!touches.has(event.pointerId)) return;
  touches.delete(event.pointerId);
  const area = canvas.getBoundingClientRect();
  steer(event.clientX < area.left + area.width / 2 ? -1 : 1);
});

canvas.addEventListener('pointercancel', event => touches.delete(event.pointerId));

playButton.addEventListener('click', () => {
  if (canStart()) startGame();
  playButton.blur();
});

muteButton.addEventListener('click', () => {
  muted = !muted;
  muteButton.textContent = 'Tingog: ' + (muted ? 'OFF' : 'ON');
  muteButton.blur();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseGame();
});

// ---------- Go! ----------
resetGame();
bestText.textContent = 'Pinakataas nga iskor: ' + best;
requestAnimationFrame(gameLoop);
