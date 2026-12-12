// Minimal fake DOM for the module tests (no jsdom, nothing to install).
// Only what report.js and print-pages.js touch: createElement, text nodes, append,
// replaceChildren, class/attribute/style/dataset and document.title.
export class FakeNode {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.attrs = {};
    this.dataset = {};
    this.className = "";
    this._text = null;
    this.style = { setProperty() {} };
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text ?? this.children.map((c) => c.textContent).join(""); }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener() {}
  append(...kids) { for (const k of kids.flat(Infinity)) if (k != null) this.children.push(k); }
  replaceChildren(...kids) { this.children = kids.flat(Infinity).filter((k) => k != null); }
  querySelectorAll() { return []; }
}

/** Installs the globals, returns the fake document, the print counter and a selector lookup. */
export function installDom({ title = "" } = {}) {
  globalThis.Node = FakeNode;
  const els = new Map();
  const doc = {
    title,
    createElement: (t) => new FakeNode(t),
    createTextNode: (text) => { const n = new FakeNode("#text"); n._text = String(text); return n; },
    querySelector: (sel) => { if (!els.has(sel)) els.set(sel, new FakeNode("div")); return els.get(sel); },
  };
  globalThis.document = doc;
  const calls = { print: 0 };
  globalThis.window = { print: () => { calls.print++; }, addEventListener() {} };
  return { doc, calls, el: (sel) => doc.querySelector(sel) };
}

/** Every element with this tag name, in document order. */
export function all(node, tag) {
  const found = [];
  const walk = (n) => { if (n.tagName === tag) found.push(n); for (const c of n.children) walk(c); };
  walk(node);
  return found;
}
