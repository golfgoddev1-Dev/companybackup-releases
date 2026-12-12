// Export dialog: opens with one row per machine and a counter.
export async function run({ $, text, check, wait }) {
  $("#exportBtn").click();
  await wait(300);
  check("export: dialog opens", $("#exportModal") && !$("#exportModal").classList.contains("hidden"), $("#exportModal") && $("#exportModal").className);
  check("export: one row per machine", document.querySelectorAll("#exportPanel .pick-row").length === 3, document.querySelectorAll("#exportPanel .pick-row").length);
  check("export: counter text", /เลือก 0 จาก 3 เครื่อง/.test(text("#exportPanel")), text("#exportPanel").slice(0, 80));
  $("#exportPanel .modal-foot .btn.ghost").click();
  await wait(200);
}
