// Animations: screen changes, dialogs and messages closing, and results that
// changed. The look is in css/motion.css. When the device asks for reduced
// motion, everything here happens instantly instead.
//
// Screens redraw on every keystroke, so nothing here is tied to an element
// simply being drawn: it runs on a change of screen, or when a value differs
// from the last one shown on this screen.

const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const animates = () => !!reduced && !reduced.matches && !document.hidden;

// How far each screen is from home. Going to a smaller number slides back.
const DEPTH = { job: 0, newjob: 2, jobedit: 2, import: 2 };
const depthOf = (view) => DEPTH[view] ?? 1;
export const slideDirection = (from, to) => (depthOf(to) < depthOf(from) ? 'back' : 'forward');

let values = null; // metric label -> last text shown on this screen, null until the first look
let wasGood = null;
let drawn = false; // has this screen's sketch been drawn in yet?

// Where each screen was scrolled to, so going back lands where you left off.
const scrolled = new Map();
// An iPhone swipe-back already slides the page, so don't slide it a second time.
let browserSlid = false;
globalThis.addEventListener?.('popstate', (e) => { browserSlid = !!e.hasUAVisualTransition; });

/** Change screens: `draw` replaces the page, then the new screen slides in. */
export function changeScreen(from, to, draw) {
  const dir = slideDirection(from, to);
  const slid = browserSlid;
  browserSlid = false;
  if (from !== to) scrolled.set(from, window.scrollY);
  values = null; wasGood = null; drawn = false;
  draw();
  if (from === to) return;
  // A tool opens at its top. Going back returns to where that screen was.
  window.scrollTo(0, dir === 'back' ? scrolled.get(to) || 0 : 0);
  if (slid || !animates()) return;
  const main = document.getElementById('main');
  main.classList.remove('screen-enter', 'back');
  void main.offsetWidth; // restart it if the last one is still running
  main.classList.add('screen-enter');
  main.classList.toggle('back', dir === 'back');
}

/** Close a dialog or message: it fades, then leaves the page. */
export function dismissLayer(el) {
  if (el.classList.contains('leaving')) return;
  if (!animates()) { el.remove(); return; }
  el.classList.add('leaving');
  el.inert = true; // no second Save or Delete while it fades
  setTimeout(() => el.remove(), 150);
}

/** Call once, after the first screen is drawn. */
export function startMotion(main) {
  main.addEventListener('animationend', (e) => { if (e.target === main) main.classList.remove('screen-enter', 'back'); });
  if (animates()) {
    main.querySelectorAll('.tool').forEach((t, i) => t.style.setProperty('--i', Math.min(i, 12)));
    main.classList.add('app-open');
    setTimeout(() => main.classList.remove('app-open'), 1000);
  }
  new MutationObserver(() => showChanges(main)).observe(main, { childList: true, subtree: true });
  showChanges(main);
}

function showChanges(main) {
  const first = !values;
  values ??= new Map();
  const count = {};
  for (const m of main.querySelectorAll('.metric')) {
    const v = m.querySelector('.v');
    if (!v) continue;
    const label = m.querySelector('.k')?.textContent || '';
    const key = `${label}#${count[label] = (count[label] || 0) + 1}`;
    const text = v.textContent;
    if (!first && values.has(key) && values.get(key) !== text) v.classList.add('changed');
    values.set(key, text);
  }
  const pill = main.querySelector('.metric.hero .pill');
  if (pill) {
    const good = pill.classList.contains('good');
    if (good && wasGood === false) pill.classList.add('now-good');
    wasGood = good;
  }
  if (!drawn) drawSketch(main);
}

// The traverse figure and the horizontal curve draw themselves once per visit to the screen.
function drawSketch(main) {
  const line = main.querySelector('.sketch > path[stroke], .curve-sketch .arc');
  if (!line?.getTotalLength) return;
  drawn = true;
  if (!animates() || !line.animate) return;
  const len = line.getTotalLength();
  if (!(len > 0)) return;
  const dash = `${len} ${len}`;
  line.animate([
    { strokeDasharray: dash, strokeDashoffset: len, fillOpacity: 0 },
    { strokeDasharray: dash, strokeDashoffset: 0, fillOpacity: 0, offset: 0.75 },
    { strokeDasharray: dash, strokeDashoffset: 0, fillOpacity: 1 },
  ], { duration: 800, delay: 120, easing: 'ease-in-out', fill: 'backwards' });
}
