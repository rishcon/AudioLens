const ACTIVE = /(^|[-_])(active|selected|current)($|[-_])/i;
const text = (e: Element | null) => e?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 120) || null;

/** Position in the page, or the nearest unique id. */
function pathTo(el: Element): string {
  const parts: string[] = [];
  for (let e: Element | null = el; e && e !== document.documentElement; e = e.parentElement) {
    if (e.id && !/\d{3,}|^:/.test(e.id) && document.querySelectorAll(`#${CSS.escape(e.id)}`).length === 1) { parts.unshift(`#${CSS.escape(e.id)}`); break; }
    const tag = e.localName, same = e.parentElement ? [...e.parentElement.children].filter((c) => c.localName === tag) : [e];
    parts.unshift(same.length > 1 ? `${CSS.escape(tag)}:nth-of-type(${same.indexOf(e) + 1})` : CSS.escape(tag));
  }
  return parts.join(' > ');
}

const OFF = /^(false|inactive|closed|off|unchecked|none)$/;
const marksOf = (e: Element) => [
  ...['aria-selected', 'aria-current', 'data-state'].flatMap((a) => { const v = e.getAttribute(a); return v && !OFF.test(v) ? [`[${a}="${CSS.escape(v)}"]`] : []; }),
  ...[...e.classList].filter((c) => ACTIVE.test(c)).map((c) => `.${CSS.escape(c)}`),
];

/**
 * In a row of tabs the position changes with the channel, so the "selected" mark is used instead.
 * A click on a tab that is not open means the same row: its open tab is what names the channel.
 */
export function selectorFor(el: Element): string {
  for (let e: Element | null = el, i = 0; e?.parentElement && i < 4; e = e.parentElement, i++) {
    const parent = e.parentElement, group = parent.parentElement && parent.childElementCount === 1 ? parent.parentElement : parent;
    const row = [e, ...[...parent.children].filter((c) => c !== e && c.localName === e!.localName && c.textContent?.trim())];
    for (const m of row.flatMap(marksOf)) {
      const s = `${pathTo(group)} ${m}`;
      if (document.querySelectorAll(s).length === 1) return s;
    }
  }
  return pathTo(el);
}

export function readChannel(root: Document, selector: string): string | null {
  try { return text(root.querySelector(selector)); } catch { return null; }
}

/** The operator points at the channel name once. The click is not passed to the site. */
export function pickChannel(done: (r: { selector: string; sample: string } | null) => void): () => void {
  const host = document.createElement('div');
  const shadow = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`:host{all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none}
    .box{position:fixed;border:2px solid #0a84ff;background:rgb(10 132 255/.16);border-radius:8px;display:none}
    .tip{position:fixed;left:50%;top:20px;transform:translateX(-50%);background:#1c1c1e;color:#f5f5f7;font:15px/1.4 'Segoe UI',system-ui,sans-serif;padding:12px 18px;border-radius:14px;box-shadow:0 8px 30px rgb(0 0 0/.35);max-width:80vw}`);
  shadow.adoptedStyleSheets = [sheet];
  const box = document.createElement('div'), tip = document.createElement('div');
  box.className = 'box'; tip.className = 'tip';
  tip.textContent = 'Щёлкните по названию открытого канала. Esc – отмена';
  shadow.append(box, tip);
  document.documentElement.append(host);
  const move = (e: MouseEvent) => {
    const r = (e.target as Element).getBoundingClientRect?.();
    if (r) Object.assign(box.style, { display: 'block', left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 2}px`, height: `${r.height + 2}px` });
  };
  const block = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); };
  const click = (e: MouseEvent) => {
    block(e);
    const el = e.target as Element;
    if (!text(el) || (el.textContent ?? '').trim().length > 120) { tip.textContent = 'Здесь нет короткого названия. Щёлкните прямо по названию канала'; return; }
    const selector = selectorFor(el);
    stop(); done({ selector, sample: readChannel(document, selector) ?? text(el)! });
  };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { block(e); stop(); done(null); } };
  const events: [string, (e: any) => void][] = [['mousemove', move], ['click', click], ['keydown', key], ['mousedown', block], ['mouseup', block], ['pointerdown', block], ['pointerup', block]];
  for (const [n, f] of events) window.addEventListener(n, f, true);
  function stop() { for (const [n, f] of events) window.removeEventListener(n, f, true); host.remove(); }
  return stop;
}
