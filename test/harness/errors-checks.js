// Loads that fail, and a project with no rows: the two states a user meets when the data does not
// arrive. test/harness-mock.js answers from window.__failRead / window.__empty, and window.__fleet.refresh()
// is the real poll, so this drives the same code the 15 s timer does. Runs last: it empties the fleet.
export async function run({ $, text, check, wait, fleet }) {
  window.__failRead = true;
  await fleet.refresh();
  await wait(300);
  check("errors: a failed load shows the banner", !$("#banner").classList.contains("hidden") && /โหลดข้อมูลไม่สำเร็จ: network down/.test(text("#banner")), text("#banner"));
  check("errors: the fleet keeps the cards it already had", $("#grid").children.length === 3, $("#grid").children.length);

  window.__failRead = false;
  window.__empty = true;
  await fleet.refresh();
  await wait(300);
  check("errors: a good load hides the banner again", $("#banner").classList.contains("hidden"), $("#banner") && $("#banner").className);
  check("errors: an empty project shows the empty message", !$("#gridEmpty").classList.contains("hidden")
    && /ยังไม่มีเครื่องรายงานเข้ามา/.test(text("#gridEmpty")), text("#gridEmpty"));
  check("errors: an empty project has no cards", $("#grid").children.length === 0, $("#grid").children.length);
}
