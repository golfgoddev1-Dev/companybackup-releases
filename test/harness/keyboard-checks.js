// Keyboard: Escape closes the drawer and each dialog, the dialog takes the focus while it is open,
// and the focus goes back to the card or button that opened it. The poll is stopped first, so a
// re-render cannot take the focus away mid-check.
export async function run({ $, check, wait, fleet, openPage }) {
  fleet.state.timers.forEach(clearInterval);
  await openPage("fleet", "#fleetPage");
  const esc = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  const active = () => document.activeElement;

  const card = $("#grid").children[0];
  card.focus();
  card.click();
  await wait(300);
  check("keyboard: a card opens the drawer and focuses its close button", $("#drawer").classList.contains("open") && active()?.id === "drawerClose", active()?.id);
  esc();
  await wait(200);
  check("keyboard: Escape closes the drawer and gives the focus back to the card",
    !$("#drawer").classList.contains("open") && active() === card, active()?.tagName + "#" + active()?.id);

  $("#exportBtn").focus();
  $("#exportBtn").click();
  await wait(400);
  const inExport = !!active()?.closest("#exportPanel");
  esc();
  await wait(200);
  check("keyboard: the export dialog takes the focus, Escape closes it and hands it back",
    inExport && $("#exportModal").classList.contains("hidden") && active()?.id === "exportBtn",
    `in dialog: ${inExport}, after: ${active()?.id}`);

  $("#importBtn").focus();
  $("#importBtn").click();
  await wait(400);
  const inImport = !!active()?.closest("#importPanel");
  esc();
  await wait(200);
  check("keyboard: the import dialog takes the focus, Escape closes it and hands it back",
    inImport && $("#importModal").classList.contains("hidden") && active()?.id === "importBtn",
    `in dialog: ${inImport}, after: ${active()?.id}`);
}
