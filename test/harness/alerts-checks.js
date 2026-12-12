// Alert popover: the pending block, then deny, allow and "อนุญาต 1 ชม.", each with its cancel path.
// confirm() answers yes unless a check sets window.__confirmAnswer = false; the mock still reports the
// block as pending, so a refresh brings it back for the next check.
export async function run({ $, text, check, wait, fleet }) {
  $("#alertBtn").click();
  await wait(300);
  check("alerts: popover opens", !$("#alertPop").classList.contains("hidden"), $("#alertPop").className);
  check("alerts: shows the blocked device", /SanDisk Cruzer/.test(text("#alertPop")), text("#alertPop").slice(0, 70));
  check("alerts: shows machine and owner", /PC-ACCOUNT-01 · สมชาย ใจดี/.test(text("#alertPop")), "");
  const actions = [...document.querySelectorAll("#alertPop .alert-item .actions .btn")];
  check("alerts: three decision buttons", actions.length === 3, actions.length);
  check("alerts: allow buttons enabled for a current agent", actions[0] && !actions[0].disabled && actions[1] && !actions[1].disabled, actions.map((b) => b.disabled).join(","));
  const denyBtn = actions.find((b) => b.textContent.trim() === "ไม่อนุญาต");
  check("alerts: deny button found", !!denyBtn);
  if (denyBtn) denyBtn.click();
  await wait(500);
  check("alerts: deny clears the badge", text("#alertCount") === "0", text("#alertCount"));
  check("alerts: popover shows the empty text", /ไม่มีอุปกรณ์ที่รอตัดสินใจ/.test(text("#alertPop")), text("#alertPop").slice(0, 60));

  // ---- allow
  $("#alertBtn").click();
  await wait(200);
  await fleet.refresh(); // the mock still has the block pending, so the badge is back
  await wait(300);
  check("alerts: block comes back after a refresh", text("#alertCount") === "1", text("#alertCount"));
  $("#alertBtn").click();
  await wait(300);
  let confirmBefore = window.__confirmCalls;
  const allowBtn = [...document.querySelectorAll("#alertPop .alert-item .actions .btn")].find((b) => b.textContent.trim() === "อนุญาต");
  check("alerts: allow button found", !!allowBtn);
  // Cancel first (confirm answers no): nothing may be sent and the block must stay pending.
  let writesBefore = window.__writes;
  window.__confirmAnswer = false;
  if (allowBtn) allowBtn.click();
  await wait(400);
  check("alerts: cancel asks for confirmation", window.__confirmCalls === confirmBefore + 1, window.__confirmCalls - confirmBefore);
  check("alerts: cancel sends no write", window.__writes === writesBefore, window.__writes - writesBefore);
  check("alerts: cancel keeps the badge", text("#alertCount") === "1", text("#alertCount"));
  check("alerts: cancel keeps the button usable", allowBtn && !allowBtn.disabled);
  window.__confirmAnswer = true;
  confirmBefore = window.__confirmCalls;
  if (allowBtn) allowBtn.click();
  await wait(600);
  check("alerts: allow asks for confirmation", window.__confirmCalls === confirmBefore + 1, window.__confirmCalls - confirmBefore);
  check("alerts: confirm names the device", /SanDisk Cruzer/.test(window.__confirmMsg), window.__confirmMsg.slice(0, 60));
  check("alerts: allow clears the badge", text("#alertCount") === "0", text("#alertCount"));
  check("alerts: allow shows a toast", /อนุญาต SanDisk Cruzer แล้ว/.test(text("#toasts")), text("#toasts").slice(0, 70));

  // ---- allow for one hour (must send allow_hours: 1, not a plain allow)
  $("#alertBtn").click();
  await wait(200);
  await fleet.refresh();
  await wait(300);
  $("#alertBtn").click();
  await wait(300);
  const hourBtn = [...document.querySelectorAll("#alertPop .alert-item .actions .btn")].find((b) => b.textContent.trim() === "อนุญาต 1 ชม.");
  check("alerts: one-hour button found", !!hourBtn);
  confirmBefore = window.__confirmCalls;
  if (hourBtn) hourBtn.click();
  await wait(600);
  const sent = window.__lastWrite || {};
  check("alerts: one hour asks for confirmation", window.__confirmCalls === confirmBefore + 1, window.__confirmCalls - confirmBefore);
  check("alerts: one hour confirm says it expires", /1 ชั่วโมง/.test(window.__confirmMsg), window.__confirmMsg.slice(0, 80));
  check("alerts: one hour sends allow_hours 1", sent.op === "update" && sent.payload && sent.payload.allow_hours === 1 && sent.payload.decision === "allow", JSON.stringify(sent.payload));
  check("alerts: one hour clears the badge", text("#alertCount") === "0", text("#alertCount"));
  $("#alertBtn").click();
  await wait(200);
}
