// Minimal fake DOM for the module tests (no jsdom, nothing to install).
// Only what report.js, print-pages.js and the page modules touch: createElement, text nodes,
// append, replaceChildren, class/attribute/style/dataset, classList and a simple querySelector.
// Elements created with an id are findable through document.querySelector("#id"), like the real DOM.
const byId = new Map();

class FakeClassList {
  constructor() { this.set = new Set(); }
  add(...c) { for (const x of c) this.set.add(x); }
  remove(...c) { for (const x of c) this.set.delete(x); }
  toggle(c, force) {
    const on = force === undefined ? !this.set.has(c) : !!force;
    if (on) this.set.add(c); else this.set.delete(c);
    return on;
  }
  contains(c) { return this.set.has(c); }
}

export class FakeNode {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.attrs = {};
    this.dataset = {};
    this._class = "";
    this.classList = new FakeClassList();
    this._text = null;
    this.style = { setProperty() {} };
  }
  set className(v) { this._class = String(v); this.classList = new FakeClassList(); for (const c of this._class.split(/\s+/)) if (c) this.classList.add(c); }
  get className() { return this._class; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text ?? this.children.map((c) => c.textContent).join(""); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === "class") this.className = v; if (k === "id") byId.set(String(v), this); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener() {}
  append(...kids) { for (const k of kids.flat(Infinity)) if (k != null) this.children.push(k instanceof FakeNode ? k : new FakeNode("#text")); }
  replaceChildren(...kids) { this.children = kids.flat(Infinity).filter((k) => k != null); }
  remove() {}
  focus() {}
  blur() {}
  scrollIntoView() {}
  contains(n) { return n ? this._find("*").includes(n) || this.children.includes(n) : false; }
  get elements() {
    const out = {};
    for (const c of this._find("input")) if (c.attrs.name) out[c.attrs.name] = c;
    return out;
  }
  querySelectorAll(sel) { return this._find(sel); }
  querySelector(sel) { return this._find(sel)[0] ?? null; }
  _find(sel) {
    const out = [];
    const match = (n) => {
      if (sel.startsWith(".")) return n.classList.contains(sel.slice(1));
      if (sel.startsWith("#")) return n.attrs.id === sel.slice(1);
      if (sel.startsWith("[data-key=")) return n.dataset.key === sel.slice(11, -2);
      return n.tagName === sel;
    };
    const walk = (n) => { for (const c of n.children) { if (match(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}

/** Installs the globals, returns the fake document, the print counter and a selector lookup. */
export function installDom({ title = "" } = {}) {
  globalThis.Node = FakeNode;
  const els = new Map();
  const doc = {
    title,
    activeElement: null,
    body: new FakeNode("body"),
    createElement: (t) => new FakeNode(t),
    createTextNode: (text) => { const n = new FakeNode("#text"); n._text = String(text); return n; },
    querySelector: (sel) => {
      if (sel.startsWith("#") && byId.has(sel.slice(1))) return byId.get(sel.slice(1));
      if (!els.has(sel)) els.set(sel, new FakeNode("div"));
      return els.get(sel);
    },
    querySelectorAll: () => [],
    addEventListener() {},
  };
  globalThis.document = doc;
  const calls = { print: 0 };
  globalThis.window = { print: () => { calls.print++; }, addEventListener() {}, innerWidth: 1200 };
  globalThis.requestAnimationFrame = (fn) => { fn(0); return 1; };
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  return { doc, calls, el: (sel) => doc.querySelector(sel) };
}

/** Every element with this tag name, in document order. */
export function all(node, tag) {
  const found = [];
  const walk = (n) => { if (!n || !Array.isArray(n.children)) return; if (n.tagName === tag) found.push(n); for (const c of n.children) walk(c); };
  walk(node);
  return found;
}
