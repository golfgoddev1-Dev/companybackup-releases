// USB page: one section per machine, the allow-list, block history, and the revoke button with its
// cancel path. USB page code still lives in app.js.
export async function run({ $, text, check, wait }) {
  document.querySelector('.page-nav .chip[data-page="usb"]').click();
  await wait(600);
  check("usb: page visible", !$("#usbPage").classList.contains("hidden"), $("#usbPage").className);
  check("usb: one section per machine", $("#usbList").children.length === 3, $("#usbList").children.length);
  check("usb: machine with blocks sorts first", /PC-ACCOUNT-01/.test($("#usbList").children[0].textContent), $("#usbList").children[0].textContent.slice(0, 40));
  check("usb: allow-list table shows the device", /Kingston DT/.test(text("#usbList")), "");
  check("usb: allow-list row has requester and reason", /สมชาย/.test(text("#usbList")) && /สำรองข้อมูล/.test(text("#usbList")), "");
  check("usb: block history row", /SanDisk Cruzer/.test(text("#usbList")), "");
  const revokeBtn = [...document.querySelectorAll("#usbList .btn")].find((b) => b.textContent.trim() === "ถอนออก");
  check("usb: revoke button offered", !!revokeBtn, "");
  let revokeConfirmBefore = window.__confirmCalls;
  const revokeWritesBefore = window.__writes;
  // Cancel first (confirm answers no): no request, no pending row, button still usable.
  window.__confirmAnswer = false;
  if (revokeBtn) revokeBtn.click();
  await wait(500);
  check("usb: revoke cancel asks for confirmation", window.__confirmCalls === revokeConfirmBefore + 1, window.__confirmCalls - revokeConfirmBefore);
  check("usb: revoke cancel sends no write", window.__writes === revokeWritesBefore, window.__writes - revokeWritesBefore);
  check("usb: revoke cancel adds no pending row", !/กำลังถอน รอเครื่องรับคำสั่ง/.test(text("#usbList")), "");
  check("usb: revoke cancel keeps the button usable", revokeBtn && !revokeBtn.disabled);
  window.__confirmAnswer = true;
  revokeConfirmBefore = window.__confirmCalls;
  if (revokeBtn) revokeBtn.click();
  await wait(600);
  check("usb: revoke asks for confirmation", window.__confirmCalls === revokeConfirmBefore + 1, window.__confirmCalls - revokeConfirmBefore);
  check("usb: confirm names the device", /Kingston DT/.test(window.__confirmMsg), window.__confirmMsg.slice(0, 60));
  check("usb: revoke marks the row as pending", /กำลังถอน รอเครื่องรับคำสั่ง/.test(text("#usbList")), "");
  check("usb: revoke shows a toast", /ส่งคำสั่งถอน Kingston DT แล้ว/.test(text("#toasts")), text("#toasts").slice(0, 70));
  check("usb: empty hint hidden", $("#usbEmpty").classList.contains("hidden"), $("#usbEmpty").className);
  check("usb: machine without an allow-list says so", /ยังไม่ได้ส่งรายการอนุญาต/.test(text("#usbList")), "");
}
