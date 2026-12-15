// A pose e a projeção foram adaptadas de Ferrolt, da Craftwork
// (template/parts/cards/cards.js e parts/_shared/core.js). A folha, a impressão
// e o carimbo são da Vitry. A página é a única dona do relógio da animação.
const W = 992;
const H = 1600;
const RATIO = W / H;
const INK = '#371d31';
const CORAL = '#ef716a';
const MONO = '"SFMono-Regular", "Cascadia Mono", Consolas, "Liberation Mono", "Courier New", monospace';
const DEFAULT_ORDER = { id: '042', item: 'Smash bacon', note: 'Sem cebola', price: '34,90', kind: 'Retirada', time: '19:42' };
const DEG = Math.PI / 180;
const clamp = value => Math.max(0, Math.min(1, value));
const segment = (v, start, end) => clamp((v - start) / (end - start));

function bezier(x1, y1, x2, y2) {
  const curve = (t, a, b) => 3 * t * (1 - t) * ((1 - t) * a + t * b) + t * t * t;
  return x => {
    if (x === 0 || x === 1) return x;
    let lo = 0, hi = 1;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) * .5;
      if (curve(mid, x1, x2) < x) lo = mid;
      else hi = mid;
    }
    return curve((lo + hi) * .5, y1, y2);
  };
}

const primary = bezier(.22, 1, .36, 1);
const secondary = bezier(.76, 0, .24, 1);
function cardPose(p, t) {
  const a = primary(segment(p, 0, .34));
  const b = secondary(segment(p, .30, .72));
  const c = primary(segment(p, .66, 1));
  return {
    x: 4 - 4 * a + 9 * c + Math.sin(t * .7) * 1.6,
    y: -86 + 68 * a + 378 * b,
    z: -14 + 9 * a + 5 * c,
    scale: (.62 + .38 * a) * (1 - .26 * c),
    lift: -.04 + .04 * a + .12 * c + Math.sin(t * .9) * .008,
  };
}

function sheet() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  return canvas;
}

// Textura estável entre trocas de pedido. Não há ruído aleatório por quadro.
function grain(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makePaper() {
  const paper = sheet();
  const g = paper.getContext('2d');
  const random = grain(15);
  const teeth = 32;
  const pitch = W / teeth;
  g.beginPath();
  for (let i = 0; i < teeth; i++) {
    g.lineTo(i * pitch, 2);
    g.lineTo((i + .5) * pitch, 17 + random() * 4);
  }
  g.lineTo(W, 2);
  for (let i = teeth; i > 0; i--) {
    g.lineTo(i * pitch, H - 2);
    g.lineTo((i - .5) * pitch, H - 17 - random() * 4);
  }
  g.lineTo(0, H - 2);
  g.closePath();
  g.clip();
  const base = g.createLinearGradient(0, 0, W * .32, H);
  for (const [at, color] of [[0, '#f3e8d8'], [.16, '#fffbf0'], [.48, '#f9f3e7'], [.68, '#fffbee'], [.96, '#f7efe0'], [1, '#f1e4d0']]) {
    base.addColorStop(at, color);
  }
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  const edge = g.createLinearGradient(0, 0, W, 0);
  edge.addColorStop(0, 'rgba(102,62,35,.14)');
  edge.addColorStop(.035, 'rgba(102,62,35,0)');
  edge.addColorStop(.93, 'rgba(102,62,35,0)');
  edge.addColorStop(1, 'rgba(102,62,35,.075)');
  g.fillStyle = edge;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#935d43';
  for (let i = 0; i < 31000; i++) {
    g.globalAlpha = random() * .085;
    g.fillRect(random() * W, random() * H, 1 + random() * 6, 1 + random() * 1.6);
  }
  for (let y = 0; y < H; y += 4) {
    g.globalAlpha = .012 + random() * .025;
    g.fillRect(0, y, W, 1);
  }
  return paper;
}

function print(g, value, x, y, size, width, align = 'left', weight = 700, family = MONO) {
  g.font = weight + ' ' + size + 'px ' + family;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(value, x, y, width);
}

// Distribui descrições mais compridas em duas linhas antes de comprimir o tipo.
function printLines(g, text, x, y, size, width) {
  g.font = '700 ' + size + 'px ' + MONO;
  const natural = g.measureText(text).width;
  if (natural < width * 1.28 || !text.includes(' ')) {
    print(g, text, x, y, size, width);
    return;
  }
  const words = text.split(' ');
  let cut = 1;
  for (let i = 2; i < words.length; i++) {
    if (Math.abs(words.slice(0, i).join(' ').length - text.length / 2) <
        Math.abs(words.slice(0, cut).join(' ').length - text.length / 2)) cut = i;
  }
  const line = Math.min(64, size * .84);
  print(g, words.slice(0, cut).join(' '), x, y - line * .56, line, width);
  print(g, words.slice(cut).join(' '), x, y + line * .56, line, width);
}

function rule(g, y, dashed = false) {
  g.save();
  g.strokeStyle = INK;
  g.globalAlpha = dashed ? .55 : .86;
  g.lineWidth = dashed ? 3 : 5;
  if (dashed) g.setLineDash([18, 14]);
  g.beginPath();
  g.moveTo(72, y);
  g.lineTo(W - 72, y);
  g.stroke();
  g.restore();
}

// Barras do número do pedido com os padrões numéricos de Code 39.
function barcode(g, id) {
  const patterns = ['000110100', '100100001', '001100001', '101100000', '000110001',
    '100110000', '001110000', '000100101', '100100100', '001100100'];
  const digits = id.replace(/\D/g, '') || '0';
  const stop = '010010100';
  const bars = [stop, ...Array.from(digits, n => patterns[Number(n)]), stop];
  const unit = 644 / (bars.length * 16 - 1);
  let x = (W - 644) / 2;
  for (const symbol of bars) {
    for (let i = 0; i < symbol.length; i++) {
      const width = (symbol[i] === '1' ? 3 : 1) * unit;
      if (!(i % 2)) g.fillRect(Math.round(x), 1322, Math.round(x + width) - Math.round(x), 112);
      x += width;
    }
    x += unit;
  }
}

function drawFront(g, order, logo) {
  g.fillStyle = INK;
  if (logo) g.drawImage(logo, W / 2 - 164, 74, 328, 328 * 602 / 1706);
  else print(g, 'vitry', W / 2, 130, 118, 316, 'center', 700, '"Space", sans-serif');
  rule(g, 248, true);
  print(g, '#' + order.id, 66, 385, 164, 438);
  print(g, order.kind, W - 72, 338, 66, 386, 'right');
  print(g, order.time, W - 72, 423, 59, 380, 'right', 500);
  rule(g, 507);
  print(g, '1x', 72, 625, 64, 104);
  printLines(g, order.item, 197, 625, 76, W - 269);
  rule(g, 738, true);

  print(g, 'OBSERVAÇÃO', 73, 814, 46, W - 144);
  // Duas passadas levemente desalinhadas de marca-texto.
  g.save();
  g.translate(W / 2, 944);
  g.rotate(-.023);
  g.fillStyle = CORAL;
  g.globalAlpha = .82;
  g.beginPath();
  g.moveTo(-443, -86);
  g.lineTo(437, -79);
  g.lineTo(425, 78);
  g.lineTo(-449, 82);
  g.closePath();
  g.fill();
  g.globalAlpha = .44;
  g.fillRect(-435, -77, 878, 146);
  g.fillRect(-426, -91, 851, 6);
  g.restore();
  printLines(g, order.note || 'Sem observações', 85, 946, 84, W - 170);
  rule(g, 1087, true);
  print(g, 'TOTAL', 72, 1180, 67, 232);
  print(g, 'R$ ' + order.price, W - 72, 1181, 104, 585, 'right');
  rule(g, 1260);
  barcode(g, order.id);
  print(g, 'VIA DO PEDIDO', W / 2, 1502, 41, 680, 'center', 500);
}

function drawBack(g, order, symbol, front) {
  // A impressão da frente transparece discretamente no papel fino.
  g.save();
  g.globalAlpha = .055;
  g.translate(W, 0);
  g.scale(-1, 1);
  g.drawImage(front, 0, 0);
  g.restore();
  if (symbol) g.drawImage(symbol, W / 2 - 115, 213, 230, 230 * 374 / 498);
  g.save();
  g.translate(W / 2, 790);
  g.rotate(-.14);
  g.strokeStyle = g.fillStyle = CORAL;
  g.lineJoin = 'round';
  g.lineWidth = 22;
  g.strokeRect(-404, -241, 808, 482);
  g.lineWidth = 5;
  g.strokeRect(-375, -211, 750, 422);
  const stamp = '"Barlow", "Arial Narrow", ' + MONO;
  print(g, 'PEDIDO', 0, -108, 222, 675, 'center', 700, stamp);
  print(g, 'ACEITO', 0, 87, 222, 675, 'center', 700, stamp);
  const random = grain(42);
  g.fillStyle = '#fff7ea';
  for (let i = 0; i < 4100; i++) {
    g.globalAlpha = random() * .86;
    g.fillRect(random() * 838 - 419, random() * 516 - 258, 1 + random() * 7, 1 + random() * 3);
  }
  g.restore();
  g.fillStyle = INK;
  print(g, '#' + order.id + ' · ' + order.time, W / 2, 1260, 66, W - 146, 'center');
}

// A malha usa UV de cima para baixo, como os dois canvases de impressão.
// Cada ponto da folha se curva em profundidade, inclusive as bordas livres.
const vertexSource = `#version 300 es
precision highp float;
uniform vec3 angles;
uniform vec2 lens;
uniform float phase;
uniform float scale;
out vec2 uv;
out vec3 normal;
const int cols = 16;
const int rows = 48;
const vec2 corners[6] = vec2[6](vec2(0,0), vec2(0,1), vec2(1,0),
                                vec2(1,0), vec2(0,1), vec2(1,1));

vec3 surface(vec2 q, float turn) {
  float x = q.x - 0.5, y = 0.5 - q.y;
  float wave = sin(q.y * 7.8 - phase + x * 0.92);
  float curl = (0.011 + 0.011 * abs(turn)) * wave;
  curl += 0.022 * (x * x - 0.08) + 0.026 * y * y;
  curl += 0.003 * sin(17.0 * q.y + 1.3 * x + phase);
  curl += 0.035 * x * y * turn;
  return vec3(x * 0.62, y, curl);
}
void main() {
  int cell = gl_VertexID / 6;
  uv = (vec2(cell % cols, cell / cols) + corners[gl_VertexID % 6]) / vec2(cols, rows);
  vec3 c = cos(angles), s = sin(angles);
  mat3 rx = mat3(1,0,0, 0,c.x,s.x, 0,-s.x,c.x);
  mat3 ry = mat3(c.y,0,-s.y, 0,1,0, s.y,0,c.y);
  mat3 rz = mat3(c.z,s.z,0, -s.z,c.z,0, 0,0,1);
  mat3 rotation = rz * ry * rx;
  vec3 v = surface(uv, s.y);
  vec3 dx = surface(uv + vec2(0.001, 0), s.y) - v;
  vec3 dy = surface(uv - vec2(0, 0.001), s.y) - v;
  normal = rotation * normalize(cross(dx, dy));
  vec3 p = rotation * v * scale;
  gl_Position = vec4(p.xy * lens.x, -p.z, 1.0 - p.z * lens.y);
}`;

const fragmentSource = `#version 300 es
precision highp float;
uniform sampler2D face;
uniform sampler2D reverseSide;
in vec2 uv;
in vec3 normal;
out vec4 color;
void main() {
  vec4 paper = gl_FrontFacing ? texture(face, uv) : texture(reverseSide, vec2(1.0 - uv.x, uv.y));
  if (paper.a < 0.01) discard;
  vec3 n = normalize(gl_FrontFacing ? normal : -normal);
  float diffuse = max(0.0, dot(n, normalize(vec3(-0.35, 0.57, 1.0))));
  float rim = pow(1.0 - abs(n.z), 3.0);
  float light = 0.755 + 0.28 * diffuse;
  vec3 tint = paper.rgb * light + vec3(0.19, 0.09, 0.04) * rim;
  color = vec4(tint * paper.a, paper.a);
}`;

function webglPaper(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, depth: true });
  if (!gl) return null;
  const program = gl.createProgram();
  const textures = [];
  function release() {
    textures.forEach(texture => gl.deleteTexture(texture));
    gl.deleteProgram(program);
  }
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      release();
      return null;
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    release();
    return null;
  }
  gl.useProgram(program);
  const loc = name => gl.getUniformLocation(program, name);
  const angles = loc('angles'), phase = loc('phase'), scale = loc('scale'), lens = loc('lens');
  for (const name of ['face', 'reverseSide']) {
    const unit = textures.length;
    const texture = gl.createTexture();
    textures.push(texture);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(loc(name), unit);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  return {
    upload(sides) {
      sides.forEach((side, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, textures[i]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, side);
        gl.generateMipmap(gl.TEXTURE_2D);
      });
    },
    paint(pose, time, height, extent, distance) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform3f(angles, pose.x * DEG, pose.y * DEG, pose.z * DEG);
      gl.uniform1f(phase, time * .72);
      gl.uniform1f(scale, pose.scale);
      gl.uniform2f(lens, 2 * height / extent, height / distance);
      gl.drawArrays(gl.TRIANGLES, 0, 16 * 48 * 6);
    },
    release,
  };
}

function asset(path) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = new URL(path, import.meta.url).href;
  });
}

function normalize(input) {
  const order = {};
  for (const key of Object.keys(DEFAULT_ORDER)) {
    order[key] = String(input?.[key] ?? DEFAULT_ORDER[key]).trim().replace(/\s+/g, ' ').slice(0, 120);
  }
  order.id = order.id.replace(/^#\s*/, '');
  order.price = order.price.replace(/^R\$\s*/i, '');
  return order;
}

export function createReceipt(host) {
  const stage = document.createElement('div');
  const mover = document.createElement('div');
  const canvas = document.createElement('canvas');
  const fallback = document.createElement('div');
  const paper = makePaper();
  const sides = [sheet(), sheet()];
  let logo = null, symbol = null, renderer = null;
  let progress = 0, time = 0, stageHeight = 0, height = 0, extent = 0, distance = 1;
  let order = DEFAULT_ORDER;
  let destroyed = false;

  stage.setAttribute('role', 'img');
  stage.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;user-select:none;background:transparent';
  mover.style.cssText = 'position:absolute;left:50%;top:46%;filter:drop-shadow(0 12px 14px rgba(22,6,16,.23));will-change:transform';
  canvas.style.cssText = 'display:block;width:100%;height:100%;max-width:none';
  fallback.style.cssText = 'position:absolute;left:50%;top:50%;transform-style:preserve-3d';
  sides.forEach((side, index) => {
    side.style.cssText = 'position:absolute;inset:0;display:block;width:100%;height:100%;max-width:none;-webkit-backface-visibility:hidden;backface-visibility:hidden';
    if (index) side.style.transform = 'rotateY(180deg)';
    fallback.append(side);
  });
  mover.append(canvas, fallback);
  stage.append(mover);
  host.append(stage);

  function paint() {
    if (destroyed || !height) return;
    const pose = cardPose(progress, time);
    const dy = -pose.lift * stageHeight;
    mover.style.transform = 'translate3d(-50%,calc(-50% + ' + dy + 'px),0)';
    if (renderer) {
      renderer.paint(pose, time, height, extent, distance);
    } else {
      // O eixo vertical do CSS cresce para baixo. Inverter X e Z mantém a mesma pose do WebGL.
      fallback.style.transform = 'translate(-50%,-50%) perspective(' + distance + 'px) rotateZ(' + -pose.z +
        'deg) rotateY(' + pose.y + 'deg) rotateX(' + -pose.x + 'deg) scale(' + pose.scale + ')';
    }
  }

  function resize() {
    const w = stage.clientWidth;
    stageHeight = stage.clientHeight;
    height = Math.min(.59 * stageHeight, Math.min(.64 * w, 440) / RATIO);
    if (!height) return;
    distance = stageHeight / (2 * Math.tan(15 * DEG));
    // A área transparente ocupa todo o palco. Limitar o buffer ao redor da
    // folha evita limpar uma tela inteira em cada quadro no desktop.
    extent = Math.ceil(height * 1.36);
    mover.style.width = mover.style.height = extent + 'px';
    fallback.style.width = height * RATIO + 'px';
    fallback.style.height = height + 'px';
    const pixels = Math.round(extent * Math.min(2.5, window.devicePixelRatio || 1));
    if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
    paint();
  }

  function showFallback() {
    renderer?.release();
    renderer = null;
    canvas.style.display = 'none';
    fallback.style.display = 'block';
    paint();
  }

  function upload() {
    if (renderer) {
      try {
        renderer.upload(sides);
      } catch {
        // Se o navegador recusar o envio da textura, o mesmo papel continua no DOM.
        showFallback();
        return;
      }
      canvas.style.display = 'block';
      fallback.style.display = 'none';
    }
    paint();
  }

  function initialize() {
    try {
      renderer = webglPaper(canvas);
    } catch {
      renderer = null;
    }
    if (renderer) upload();
    else showFallback();
  }

  function lost(event) {
    event.preventDefault();
    showFallback();
  }

  function printOrder() {
    stage.setAttribute('aria-label', 'Pedido #' + order.id + ', ' + order.kind + ' às ' + order.time +
      '. ' + order.item + '. ' + order.note + '. Total R$ ' + order.price + '.');
    sides.forEach((side, index) => {
      const g = side.getContext('2d');
      g.clearRect(0, 0, W, H);
      g.drawImage(paper, 0, 0);
      g.save();
      if (index === 0) drawFront(g, order, logo);
      else drawBack(g, order, symbol, sides[0]);
      g.restore();
    });
    upload();
  }

  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', initialize);
  printOrder();
  initialize();
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  observer?.observe(stage);
  window.addEventListener('resize', resize, { passive: true });
  resize();

  Promise.all([asset('./assets/vitry.svg'), asset('./assets/simbolo.svg')]).then(images => {
    if (destroyed) return;
    [logo, symbol] = images;
    printOrder();
  });
  if (document.fonts) {
    Promise.allSettled([
      document.fonts.ready,
      document.fonts.load('700 100px "Barlow"'),
      document.fonts.load('700 80px "Space"'),
    ]).then(() => { if (!destroyed) printOrder(); });
  }

  return {
    setOrder(input) {
      if (destroyed) return;
      const next = normalize(input);
      if (Object.keys(next).every(key => next[key] === order[key])) return;
      order = next;
      printOrder();
    },
    render(p, seconds) {
      if (destroyed) return;
      progress = Number.isFinite(p) ? clamp(p) : 0;
      time = Number.isFinite(seconds) ? seconds : 0;
      paint();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', initialize);
      renderer?.release();
      renderer = null;
      stage.remove();
      for (const surface of [paper, ...sides, canvas]) surface.width = surface.height = 0;
    },
  };
}
