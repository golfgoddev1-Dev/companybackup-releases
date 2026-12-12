// Fleet page: cards, KPI row, filter chips, hero summary and the alert badge.
export async function run({ $, text, check }) {
  check("fleet: 3 machine cards", $("#grid") && $("#grid").children.length === 3, $("#grid") && $("#grid").children.length);
  check("fleet: 7 KPI cards", $("#kpis") && $("#kpis").children.length === 7, $("#kpis") && $("#kpis").children.length);
  check("fleet: filter chips rendered", $("#chips") && $("#chips").children.length >= 10, $("#chips") && $("#chips").children.length);
  check("fleet: hero summary counts machines", /3 เครื่อง/.test(text("#heroSub")), text("#heroSub"));
  check("fleet: card shows owner", /สมชาย ใจดี/.test($("#grid") ? $("#grid").textContent : ""), "");
  check("fleet: alert bell shows the pending block", text("#alertCount") === "1", text("#alertCount"));
}
