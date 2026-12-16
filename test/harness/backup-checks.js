// Backup page: only the paths that write to the server — a job is sent, the dialog can cancel it, a
// weekly schedule with no weekday is refused, and the enroll code comes back. Everything else on the
// page is display, which a person sees at once, so it is not checked here.
// test/backup-harness-mock.js keeps every RPC in window.__rpc, so a check proves what was sent — and
// that a refused action sent nothing.
export async function run({ $, text, wait, check, btn }) {
  const rpc = window.__rpc;
  const last = () => rpc.at(-1) || {};
  const tick = (name) => {
    const box = document.querySelector(`#pcTable input[aria-label="เลือก ${name}"]`);
    if (box) box.click();
  };
  const overlay = () => document.querySelector(".bk-overlay");
  const overlayBtn = (label) => (overlay() ? [...overlay().querySelectorAll("button")].find((b) => b.textContent.includes(label)) : null);

  // styles.css lays #appView out as the fleet sidebar grid; this page must stay one column.
  const appView = getComputedStyle($("#appView")).display;
  check("backup: the page is one full-width column", appView === "block", appView);

  // "สำรองข้อมูล" must ask first: cancel sends nothing, confirm sends one batch.
  tick("สมชาย ใจดี");
  const before = rpc.length;
  btn("สำรองข้อมูล").click();
  await wait(300);
  check("backup: the confirm dialog asks before a job is sent", !!overlay() && rpc.length === before, overlay() && overlay().textContent.slice(0, 40));
  const cancelBtn = overlayBtn("ยกเลิก");
  if (cancelBtn) cancelBtn.click();
  await wait(300);
  check("backup: cancelling the dialog sends nothing", !overlay() && rpc.length === before, rpc.length - before);

  btn("สำรองข้อมูล").click();
  await wait(300);
  const confirmBtn = overlayBtn("สำรองข้อมูล");
  if (confirmBtn) confirmBtn.click();
  await wait(500);
  check("backup: a confirmed backup sends one batch with the ticked PC", last().fn === "admin_create_batch" && last().args.p_type === "backup"
    && JSON.stringify(last().args.p_pc_ids) === '["pc1"]', JSON.stringify(last().args));

  // Schedule: a weekly one with no weekday is refused; a good one carries the time in minutes.
  btn("ตั้งตารางเวลา").click();
  await wait(400);
  $("#schEnabled").checked = true;
  $("#schFreq").value = "weekly";
  $("#schFreq").dispatchEvent(new Event("change"));
  for (const c of document.querySelectorAll("#schDays input")) c.checked = false;
  const beforeWeekly = rpc.length;
  $("#schSave").click();
  await wait(300);
  check("backup: a weekly schedule with no weekday is refused", /เลือกวันอย่างน้อย 1 วัน/.test(text("#banner")) && rpc.length === beforeWeekly, text("#banner"));
  $("#schFreq").value = "daily";
  $("#schFreq").dispatchEvent(new Event("change"));
  $("#schTime").value = "03:15";
  $("#schSave").click();
  await wait(500);
  check("backup: the schedule carries the time in minutes", last().fn === "admin_create_batch" && last().args.p_type === "set_schedule"
    && last().args.p_payload.time_of_day_minutes === 195, JSON.stringify(last().args && last().args.p_payload));

  // The job just queued can be cancelled.
  const cancelJob = [...document.querySelectorAll("#jobTable tbody tr")].find((r) => r.textContent.includes("กำลังทำ"))
    ?.querySelector("button");
  if (cancelJob) cancelJob.click();
  await wait(400);
  check("backup: a running job can be cancelled", last().fn === "admin_cancel_command" && last().args.p_command_id === "c1", JSON.stringify(last().args));

  // Enroll: the one-time code comes back and the command line carries it.
  btn("เพิ่มเครื่องใหม่").click();
  await wait(500);
  check("backup: the enroll picker already stands on a machine", $("#enPick").value !== "", $("#enPick").value);
  $("#enMake").click();
  await wait(400);
  check("backup: an enroll code is created for the picked machine", text("#enCode") === "ABC-123" && /--enroll/.test(text("#enCmd")), `${text("#enCode")} | ${text("#banner")}`);

  // A 390px phone copy of the page: an iframe is its own viewport, so the narrow-screen card rules
  // apply. No table may be wider than the card it sits in (the driver skips itself inside a frame).
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:absolute;left:-9999px;width:390px;height:900px;border:0";
  frame.src = location.href;
  document.body.append(frame);
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const phone = () => frame.contentDocument;
  const until = async (fn) => { for (let i = 0; i < 40 && !fn(); i++) await wait(100); return !!fn(); };
  await until(() => phone().querySelector("#jobTable tbody tr"));
  await until(() => phone().querySelector("#auditTable tbody td:not([colspan])"));
  const histBtn = [...phone().querySelectorAll("#pcTable button")].find((b) => b.textContent.includes("ประวัติ"));
  if (histBtn) histBtn.click();
  await until(() => phone().querySelector("#histTable tbody tr"));
  // Every table must be rendered (clientWidth > 0) and no wider than the card that holds it.
  const widths = ["jobTable", "histTable", "auditTable"].map((id) => {
    const w = phone().getElementById(id).closest(".table-wrap");
    return { id, sw: w.scrollWidth, cw: w.clientWidth };
  });
  check("backup: the job, history and audit tables fit a 390px screen",
    widths.every((x) => x.cw > 0 && x.sw <= x.cw + 1), widths.map((x) => `${x.id} ${x.sw}/${x.cw}`).join(", "));
  frame.remove();
}
