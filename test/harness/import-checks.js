// Import dialog: empty state, the template download, then a real .xlsx built from the template's own
// sheets. The upload posts to the RPC endpoint, which test/harness-mock.js answers, so nothing leaves
// the machine.
export async function run({ $, text, check, wait, errors, inventory }) {
  const importErr = errors.length;
  $("#importBtn").click();
  await wait(300);
  check("import: dialog opens", $("#importModal") && !$("#importModal").classList.contains("hidden"), $("#importModal") && $("#importModal").className);
  check("import: heading shown", /นำเข้าข้อมูลเครื่องเก่า/.test(text("#importPanel")), text("#importPanel").slice(0, 50));
  check("import: lists nothing before a file is picked", /ยังไม่ได้เลือกไฟล์/.test(text("#importPanel")), "");
  check("import: go button disabled without a file", $("#importPanel .modal-foot .btn.primary") && $("#importPanel .modal-foot .btn.primary").disabled, "");
  const tplBtn = [...document.querySelectorAll("#importPanel .table-tools .btn")].find((b) => /ดาวน์โหลดเทมเพลต/.test(b.textContent));
  check("import: template button offered", !!tplBtn);
  if (tplBtn) tplBtn.click();
  await wait(800);
  check("import: template click raises no error", errors.length === importErr, errors.slice(importErr).join(" | "));
  const tplFile = window.__downloads.at(-1) || {};
  check("import: template download was prepared", /เทมเพลตนำเข้าเครื่องเก่า\.xlsx$/.test(tplFile.name || ""), JSON.stringify(tplFile));
  check("import: dialog stays open after the template", !$("#importModal").classList.contains("hidden"), $("#importModal") && $("#importModal").className);

  // The Summary needs a serial number, so fill one in before saving the file.
  const { assetSheets, ownerSheet, xlsxParts, zip } = await import("../../xlsx.js");
  const asset = inventory("Windows 11 Pro", "somchai");
  asset.hardware.computerName = "PC-IMPORT-01";
  asset.hardware.biosSerial = "SN-IMPORT-9";
  const sheets = [...assetSheets(asset), ownerSheet({ firstName: "ประเสริฐ", lastName: "ใจดี" })];
  const bytes = await zip(xlsxParts(sheets).map(([name, xml]) => ({ name, data: new TextEncoder().encode(xml) })), { deflate: true });
  const dt = new DataTransfer();
  dt.items.add(new File([bytes], "เครื่องเก่า.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const fileInput = $("#importPanel input[type=file]");
  fileInput.files = dt.files;
  fileInput.dispatchEvent(new Event("change"));
  await wait(1500);
  check("import: picked file shows the machine", /PC-IMPORT-01/.test(text("#importPanel")), text("#importPanel").slice(0, 120));
  check("import: row is ready to import", /พร้อมนำเข้า/.test(text("#importPanel")), text("#importPanel").slice(0, 120));
  const goBtn = $("#importPanel .modal-foot .btn.primary");
  check("import: go button enabled for a ready row", goBtn && !goBtn.disabled, "");
  if (goBtn) goBtn.click();
  await wait(2000);
  check("import: row is imported", /นำเข้าแล้ว/.test(text("#importPanel")), text("#importPanel").slice(0, 120));
  check("import: one upload sent", window.__uploads === 1, window.__uploads);
  check("import: success toast", /นำเข้าสำเร็จ 1 เครื่อง/.test(text("#toasts")), text("#toasts").slice(0, 80));
  $("#importPanel .modal-foot .btn.ghost").click();
  await wait(200);
  check("import: close hides the dialog", $("#importModal").classList.contains("hidden"), $("#importModal") && $("#importModal").className);
}
