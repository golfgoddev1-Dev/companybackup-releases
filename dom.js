// The dashboard's tiny DOM builder: h("div", { class: "x" }, child, "text").
// Used by app.js, icons.js and the printed reports, which is why it lives on its own.
// Data only ever goes through text nodes, never through markup.
export function h(tag, props, ...kids) {
  const node = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k === "style") for (const [sk, sv] of Object.entries(v)) { if (sv != null) node.style.setProperty(sk.startsWith("--") ? sk : sk.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), sv); }
      else if (k === "dataset") Object.assign(node.dataset, v);
      else if (k === "on") for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
      else node.setAttribute(k, v === true ? "" : v);
    }
  }
  append(node, kids);
  return node;
}

function append(node, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    node.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return node;
}
