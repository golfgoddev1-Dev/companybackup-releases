// Run: node test/test-report.mjs   (or npm test)
// report.js builds the printed reports out of plain DOM nodes. A tiny fake element is enough to
// check the parts that used to break PDFs: the running-number column, the header row, the null
// return for an empty section, and the owner+hostname machine list.
import assert from "node:assert/strict";

class FakeNode {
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
}
globalThis.Node = FakeNode;
globalThis.document = {
  createElement: (tag) => new FakeNode(tag),
  createTextNode: (text) => { const n = new FakeNode("#text"); n._text = String(text); return n; },
};

const { h, printHead, printStats, printNote, printSection, printMachineList } = await import("../report.js");

const tag = (node, name) => {
  const found = [];
  const walk = (n) => { if (n.tagName === name) found.push(n); for (const c of n.children) walk(c); };
  walk(node);
  return found;
};

// An empty section prints nothing at all (no blank page with a heading).
assert.equal(printSection(1, "ไม่มีข้อมูล", ["ก"], []), null);

// A section adds the running number column, the header, and one row per item.
const sec = printSection(2, "รายการเครื่อง", ["ชื่อเครื่อง", "เจ้าของ"], [["PC-1", "สมชาย"], ["PC-2", "ปิยะ"]]) ;
assert.equal(sec.className, "print-section");
assert.equal(tag(sec, "h2")[0].textContent, "2. รายการเครื่อง");
const heads = tag(sec, "th").map((t) => t.textContent);
assert.deepEqual(heads, ["ลำดับ", "ชื่อเครื่อง", "เจ้าของ"]);
const rows = tag(sec, "tbody")[0].children;
assert.equal(rows.length, 2);
assert.deepEqual(rows[0].children.map((c) => c.textContent), ["1", "PC-1", "สมชาย"]);
assert.deepEqual(rows[1].children.map((c) => c.textContent), ["2", "PC-2", "ปิยะ"]);

// Summary boxes and the cover block.
const stats = printStats([["เครื่อง", 3], ["Windows", 2]]);
assert.equal(tag(stats, "b").map((b) => b.textContent).join(","), "3,2");
assert.equal(printHead("หัวเรื่อง", "คำอธิบาย", new Date(2026, 11, 1, 9, 30)).className, "print-head");
assert.equal(printNote("หมายเหตุ").textContent, "หมายเหตุ");

// Machine lists: owner first so the reader knows whose PC it is; dash when empty.
assert.equal(printMachineList([]), "–");
const list = printMachineList([{ owner: "สมชาย ใจดี", hostname: "PC-1" }, { hostname: "PC-2" }]);
assert.equal(tag(list, "li").length, 2);
assert.match(tag(list, "li")[0].textContent, /^สมชาย ใจดี · PC-1$/);
assert.match(tag(list, "li")[1].textContent, /^ยังไม่ระบุเจ้าของ · PC-2$/);

// h() sends data through text nodes only, never through markup.
const cell = h("span", { class: "x" }, "<img src=x onerror=alert(1)>");
assert.equal(cell.textContent, "<img src=x onerror=alert(1)>");
assert.equal(cell.className, "x");

console.log("test-report: all passed");
