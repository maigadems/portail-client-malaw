/**
 * Cadre « iPhone 14 Pro » pour la version web (écrans larges uniquement).
 *
 * Sur ordinateur ou tablette, l'app s'affiche dans un cadre de téléphone
 * (393 × 852 pt, l'écran de l'iPhone 14 Pro). Le cadre est une page qui
 * contient une <iframe> vers la même adresse : dans l'iframe, la largeur de
 * fenêtre est celle du téléphone, donc la mise en page, les fenêtres modales
 * et les zones sûres se comportent exactement comme sur un vrai appareil.
 *
 * Sur un écran étroit (vrai téléphone), aucun cadre : l'app prend tout l'écran.
 */
const SCREEN_W = 393;
const SCREEN_H = 852;
const BEZEL = 13;
const STATUS_H = 54; // bandeau de l'îlot dynamique (hauteur de la zone sûre haute)
const MIN_WIDTH_FOR_FRAME = 700;

export function shouldShowFrame() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (window.top !== window.self) return false; // déjà dans le cadre
  return window.innerWidth >= MIN_WIDTH_FOR_FRAME;
}

function luminance(rgb) {
  const m = rgb.match(/\d+(\.\d+)?/g);
  if (!m) return 1;
  const [r, g, b] = m.slice(0, 3).map(Number);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function isTransparent(color) {
  return !color || color === 'transparent' || /rgba\(.*,\s*0\)$/.test(color);
}

const CSS = `
  html, body { margin: 0; height: 100%; background: #e9ece4; overflow: hidden; }
  #malaw-stage { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
    background: radial-gradient(circle at 30% 20%, #f4f6ee, #dfe4d6 70%); }
  #malaw-device { position: relative; flex: none; width: ${SCREEN_W + BEZEL * 2}px; height: ${SCREEN_H + BEZEL * 2}px;
    box-sizing: border-box; padding: ${BEZEL}px; border-radius: 68px; background: #0b0c0b;
    box-shadow: 0 0 0 2px #3a3d3a, 0 0 0 4px #121312, 0 30px 70px rgba(30, 45, 30, .35), inset 0 0 0 2px #2a2c2a;
    transform-origin: center center; }
  #malaw-screen { position: relative; width: ${SCREEN_W}px; height: ${SCREEN_H}px; border-radius: 55px;
    overflow: hidden; background: #fff; }
  #malaw-status { position: absolute; top: 0; left: 0; right: 0; height: ${STATUS_H}px; z-index: 2;
    display: flex; align-items: flex-end; justify-content: space-between; padding: 0 34px 10px 40px; box-sizing: border-box;
    font: 600 16px -apple-system, 'Segoe UI', system-ui, sans-serif; color: #111;
    transition: background-color .25s, color .25s; }
  #malaw-island { position: absolute; top: 11px; left: 50%; width: 124px; height: 36px; margin-left: -62px;
    border-radius: 20px; background: #000; z-index: 3; }
  #malaw-frame { position: absolute; top: ${STATUS_H}px; left: 0; width: ${SCREEN_W}px; height: ${SCREEN_H - STATUS_H}px;
    border: 0; background: #fff; }
  #malaw-home { position: absolute; bottom: 8px; left: 50%; width: 134px; height: 5px; margin-left: -67px;
    border-radius: 3px; background: rgba(0,0,0,.85); z-index: 3; pointer-events: none; transition: background-color .25s; }
  .malaw-btn { position: absolute; width: 4px; background: #1d1f1d; border-radius: 2px; }
  #malaw-status svg { display: block; }
`;

const HTML = `
  <div id="malaw-device">
    <span class="malaw-btn" style="left:-6px;top:150px;height:32px"></span>
    <span class="malaw-btn" style="left:-6px;top:210px;height:60px"></span>
    <span class="malaw-btn" style="left:-6px;top:285px;height:60px"></span>
    <span class="malaw-btn" style="right:-6px;top:240px;height:96px"></span>
    <div id="malaw-screen">
      <div id="malaw-status">
        <span id="malaw-time">9:41</span>
        <span style="display:flex;gap:6px;align-items:center">
          <svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5" width="3" height="7" rx="1"/><rect x="10" y="2.5" width="3" height="9.5" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg>
          <svg width="26" height="12" viewBox="0 0 26 12" fill="none"><rect x=".5" y=".5" width="22" height="11" rx="3.5" stroke="currentColor" opacity=".4"/><rect x="2" y="2" width="19" height="8" rx="2.2" fill="currentColor"/></svg>
        </span>
      </div>
      <div id="malaw-island"></div>
      <iframe id="malaw-frame" title="Malaw" allow="geolocation; clipboard-write; camera; microphone"></iframe>
      <div id="malaw-home"></div>
    </div>
  </div>`;

export function mountFrame() {
  const doc = document;
  const root = doc.getElementById('root') || doc.body;
  root.innerHTML = '';

  const style = doc.createElement('style');
  style.textContent = CSS;
  doc.head.appendChild(style);

  const stage = doc.createElement('div');
  stage.id = 'malaw-stage';
  stage.innerHTML = HTML;
  root.appendChild(stage);

  const device = doc.getElementById('malaw-device');
  const iframe = doc.getElementById('malaw-frame');
  const status = doc.getElementById('malaw-status');
  const home = doc.getElementById('malaw-home');
  const time = doc.getElementById('malaw-time');
  iframe.src = window.location.href;

  // Réduit le téléphone s'il ne tient pas dans la fenêtre.
  const fit = () => {
    const full = SCREEN_H + BEZEL * 2 + 48;
    const scale = Math.min(1, window.innerHeight / full, (window.innerWidth - 24) / (SCREEN_W + BEZEL * 2));
    device.style.transform = `scale(${Math.max(0.4, scale)})`;
  };
  fit();
  window.addEventListener('resize', fit);

  const tick = () => {
    const d = new Date();
    time.textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  tick();
  setInterval(tick, 20000);

  // Le bandeau du haut prend la couleur de l'écran affiché (texte clair ou
  // foncé selon le fond) ; l'adresse de l'app est reportée dans la barre du
  // navigateur, pour qu'un rafraîchissement retombe sur la même page.
  setInterval(() => {
    try {
      const win = iframe.contentWindow;
      const idoc = iframe.contentDocument;
      if (!win || !idoc) return;
      let el = idoc.elementFromPoint(SCREEN_W / 2, 4);
      let bg = '';
      while (el && el !== idoc.documentElement) {
        const c = win.getComputedStyle(el).backgroundColor;
        if (!isTransparent(c)) {
          bg = c;
          break;
        }
        el = el.parentElement;
      }
      if (bg) {
        status.style.backgroundColor = bg;
        const dark = luminance(bg) < 0.5;
        status.style.color = dark ? '#fff' : '#111';
        home.style.backgroundColor = dark ? 'rgba(255,255,255,.85)' : 'rgba(0,0,0,.85)';
      }
      const inner = win.location.pathname + win.location.search + win.location.hash;
      const outer = window.location.pathname + window.location.search + window.location.hash;
      if (win.location.href !== 'about:blank' && inner !== outer) {
        window.history.replaceState(null, '', inner);
      }
    } catch (e) {
      /* iframe pas encore prête */
    }
  }, 400);
}
