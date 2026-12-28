const $ = (id) => document.getElementById(id);
const scenes = [
  [
    'The tower',
    'Look under the bright tuft just above the center. The tracer carries the shadow farther down the tower. The network brightens the recess and picks out smaller ridges inside it.',
  ],
  [
    'Open water',
    'Follow the banks toward the horizon. The haze belongs to both versions. Look for changes in the shading under the towers, especially along the left side of the channel.',
  ],
  [
    'Sunset',
    'Watch the lower half of the cloud on the right. The sun has dropped behind the neighboring bank. Warm light still reaches the shadow through multiple scattering.',
  ],
  [
    'Rim light',
    'The sun is almost directly behind this cloud. Look just inside the bright rim, where small changes in density or view angle make a large difference in the light coming toward the camera.',
  ],
];
const clamp = (v, l, h) => Math.min(h, Math.max(v, l));
const modes = ['pair', 'wipe', 'diff'];
const params = new URLSearchParams(location.search);
let mode = modes.includes(params.get('view')) ? params.get('view') : 'pair';
if (params.get('scope') === 'hybrid') $('scope').value = 'hybrid';
const stage = $('stage'),
  left = $('left').getContext('2d'),
  right = $('right').getContext('2d');
const W = left.canvas.width,
  H = left.canvas.height;
const difference = document.createElement('canvas');
difference.width = W;
difference.height = H;
const heatmap = difference.getContext('2d', { willReadFrequently: true });
let level = 1,
  cx = 0.5,
  cy = 0.5,
  images = null,
  drag = null,
  index = 0,
  stats,
  serial = 0;
function pixels(img) {
  heatmap.drawImage(img, 0, 0);
  return heatmap.getImageData(0, 0, W, H);
}
function calculateDifference() {
  const a = pixels(images[0]),
    b = pixels(images[1]).data;
  const rgb = a.data;
  for (let i = 0; i < rgb.length; i += 4) {
    const delta =
      0.2126 * (rgb[i] - b[i]) + 0.7152 * (rgb[i + 1] - b[i + 1]) + 0.0722 * (rgb[i + 2] - b[i + 2]);
    const u = Math.min(1, Math.abs(delta) / 32);
    rgb[i] = 11 + (delta < 0 ? 101 : 244) * u;
    rgb[i + 1] = 22 + (delta < 0 ? 178 : 164) * u;
    rgb[i + 2] = 38 + (delta < 0 ? 217 : 60) * u;
  }
  heatmap.putImageData(a, 0, 0);
}
function draw() {
  if (!images) return;
  const x = (cx - 0.5 / level) * W,
    y = (cy - 0.5 / level) * H;
  function paint(ctx, img) {
    ctx.drawImage(img, x, y, W / level, H / level, 0, 0, W, H);
  }
  if (mode === 'pair') {
    paint(left, images[0]);
    paint(right, images[1]);
  } else if (mode === 'wipe') {
    const amount = $('divider').valueAsNumber;
    $('wipe').style.setProperty('--x', amount + '%');
    paint(left, images[1]);
    left.save();
    left.beginPath();
    left.rect(0, 0, (W * amount) / 100, H);
    left.clip();
    paint(left, images[0]);
    left.restore();
    $('leftTag').hidden = amount < 15;
    $('wipeTag').hidden = amount > 72;
  } else paint(left, difference);
}
function update() {
  const scene = stats[index],
    hybrid = $('scope').value === 'hybrid';
  const result = hybrid ? scene.hybrid : scene.full;
  const far = hybrid ? scene.farHybrid : scene.far;
  const refName = hybrid ? 'Traced bounces' : 'Path traced';
  stage.dataset.mode = mode;
  stage.classList.toggle('magnify', level > 1);
  $('rightTag').textContent = $('wipeTag').textContent = refName;
  $('second').hidden = mode !== 'pair';
  $('wipe').hidden = $('wipeTag').hidden = mode !== 'wipe';
  $('legend').hidden = mode !== 'diff';
  $('leftTag').textContent = mode === 'diff' ? 'Brightness difference' : 'Neural';
  $('leftTag').hidden = false;
  $('left').setAttribute(
    'aria-label',
    mode === 'diff'
      ? 'Neural brightness error, blue for darker and gold for brighter'
      : mode === 'pair'
        ? 'Neural render'
        : 'Neural on the left and reference on the right'
  );
  $('zoom').querySelector('span').textContent = level + '×';
  $('zoom').setAttribute('aria-label', level === 4 ? 'Reset zoom' : 'Zoom to ' + level * 2 + ' times');
  $('hint').textContent =
    mode === 'wipe'
      ? 'Drag the divider to compare the two frames.'
      : level === 1
        ? 'Use the zoom button to inspect small folds.'
        : 'Drag the image to pan. Use arrow keys for small adjustments.';
  document
    .querySelectorAll('[data-index]')
    .forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.index) === index));
  document
    .querySelectorAll('[data-view]')
    .forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === mode));
  $('live').href = '../?t=' + scene.time + '&paused';
  $('sceneTitle').textContent = scenes[index][0];
  $('finding').textContent = scenes[index][1];
  $('isolation').textContent = hybrid
    ? 'The first bounce, cloud opacity and depth come from WebGL on both sides. Only the indirect light changes.'
    : 'Switch to “Bounced light only” to keep the first bounce fixed. Replacing the first bounce and ray sampling alone changes this image by ' +
      scene.first.mae.toFixed(2) +
      ' levels on average.';
  $('mae').textContent = result.mae.toFixed(2);
  $('p95').textContent = result.p95;
  $('far').textContent = far ? far.mae.toFixed(2) : '—';
  $('noise').textContent = '≈ ' + scene.noise.mae.toFixed(2);
  const query = new URLSearchParams({ t: scene.time });
  if (mode !== 'pair') query.set('view', mode);
  if (hybrid) query.set('scope', 'hybrid');
  history.replaceState(null, '', '?' + query.toString());
  draw();
}
async function show() {
  const request = ++serial,
    scene = stats[index];
  const paths = ['live', $('scope').value].map((k) => '../volumes/' + scene.id + '-' + k + '.webp');
  images = null;
  $('loading').textContent = 'Loading matched frames…';
  $('loading').hidden = false;
  stage.setAttribute('aria-busy', 'true');
  update();
  const frames = await Promise.all(
    paths.map(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      if (img.naturalWidth !== W || img.naturalHeight !== H) throw Error('Unexpected image size');
      return img;
    })
  ).catch((err) => {
    // A slower request can fail after another comparison is already on screen.
    if (request === serial) throw err;
  });
  if (request !== serial) return;
  images = frames;
  $('downloadLive').href = paths[0];
  $('downloadReference').href = paths[1];
  calculateDifference();
  draw();
  $('loading').hidden = true;
  stage.setAttribute('aria-busy', 'false');
}
function onFailure() {
  $('loading').hidden = false;
  $('loading').textContent = 'Unable to load this comparison. Reload to try again.';
  stage.setAttribute('aria-busy', 'false');
}
function move(x, y) {
  const limit = 0.5 / level;
  cx = clamp(x, limit, 1 - limit);
  cy = clamp(y, limit, 1 - limit);
  draw();
}
for (const canvas of [$('left'), $('right')]) {
  canvas.onpointerdown = (e) => {
    if (level === 1 || mode === 'wipe') return;
    const box = canvas.getBoundingClientRect();
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, cx, cy, box };
  };
  canvas.onpointermove = (e) => {
    if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
    move(
      drag.cx - (e.clientX - drag.x) / (drag.box.width * level),
      drag.cy - (e.clientY - drag.y) / (drag.box.height * level)
    );
  };
  canvas.onlostpointercapture = () => {
    drag = null;
  };
}
document.addEventListener('keydown', (e) => {
  if (level === 1 || e.target.matches('select,input') || !e.key.startsWith('Arrow')) return;
  e.preventDefault();
  move(
    cx + (((e.key === 'ArrowRight') - (e.key === 'ArrowLeft')) * 0.07) / level,
    cy + (((e.key === 'ArrowDown') - (e.key === 'ArrowUp')) * 0.07) / level
  );
});
async function start() {
  const data = await (await fetch('../process/comparison.json')).json();
  stats = data.shots;
  index = Math.max(
    0,
    stats.findIndex((s) => s.time === Number(params.get('t')))
  );
  $('scenes').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    index = Number(b.dataset.index);
    cx = cy = 0.5;
    level = 1;
    show().catch(onFailure);
  };
  $('scope').onchange = () => show().catch(onFailure);
  $('modes').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    mode = b.dataset.view;
    update();
  };
  $('zoom').onclick = () => {
    level = level === 4 ? 1 : level * 2;
    move(cx, cy);
    update();
  };
  $('divider').oninput = draw;
  await show();
}
start().catch(onFailure);
