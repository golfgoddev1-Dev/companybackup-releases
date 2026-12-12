// Printed-report building blocks: cover, summary boxes, numbered sections and machine lists.
// Shared by the dashboard (app.js) and the print harnesses in test/, so a sample report can never
// drift from the real one. Pure DOM + Thai date formatting, no app state, nothing to log in to.
import { thaiDate, thaiTime } from "./checkup-schedule.js";
import { h } from "./dom.js";



// ---- report parts -----------------------------------------------------------------------------
// Title block: report name + description on the left, date and print time on the right.
export const printHead = (title, sub, printed, stamp = thaiDate(printed)) => h("header", { class: "print-head" },
  h("div", null, h("h1", null, title), sub ? h("p", { class: "print-sub" }, sub) : null),
  h("p", { class: "print-stamp" }, stamp, h("br"), thaiTime(printed)));

// Summary boxes: [[label, value], ...]
export const printStats = items => h("div", { class: "print-stats" },
  ...items.map(([label, value]) => h("div", { class: "print-stat" }, h("b", null, value), h("span", null, label))));

export const printNote = text => h("p", { class: "print-note" }, text);

// Numbered section; styles.css keeps the heading on the same page as its table (h2 break-after) and
// repeats the column header when the table runs onto the next page. `rows` are cells without the
// running number, which printSection adds as the first column.
export const printSection = (no, title, head, rows) => rows.length ? h("section", { class: "print-section" },
  h("h2", null, `${no}. ${title}`),
  h("table", null,
    h("thead", null, h("tr", null, h("th", null, "ลำดับ"), ...head.map(t => h("th", null, t)))),
    h("tbody", null, ...rows.map((cells, i) => h("tr", null, h("td", { class: "c" }, i + 1),
      ...cells.map(c => h("td", null, c))))))) : null;

// Machines listed by the owner's name (hostname after it), so the reader knows whose PC it is.
export const printMachineList = items => items.length
  ? h("ul", { class: "print-list" }, ...items.map(m => h("li", null, m.owner || "ยังไม่ระบุเจ้าของ",
      h("span", { class: "print-host" }, ` · ${m.hostname}`))))
  : "–";
