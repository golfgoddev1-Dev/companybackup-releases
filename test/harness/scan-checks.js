// Scan page: which machines are online (agentState), sending request_scan, and what the row shows
// once the request is out — first waiting for the PC, then scanning.
export async function run({ $, text, check, wait, fleet, openPage }) {
  check("scan: page visible", await openPage("scan", "#scanPage"), $("#scanPage").className);
  // Only SN-1 sent an agent heartbeat, so it is the one machine that can take a scan.
  check("scan: one machine is online", text("#scanOnlineCount") === "1" && /ออนไลน์พร้อมสแกน 1 จาก 3 เครื่อง/.test(text("#scanSub")), text("#scanSub"));

  const before = window.__rpcs.length;
  const scanBtn = [...document.querySelectorAll("#scanTable tbody tr button")].find((b) => b.textContent.trim() === "สแกน");
  if (scanBtn) scanBtn.click();
  await wait(600);
  const sent = window.__rpcs.slice(before).find((c) => c.fn === "request_scan");
  check("scan: the button asks the online machine to scan", !!sent && sent.args.p_machine_id === "SN-1", JSON.stringify(sent && sent.args));

  // The mock answers with the new request, so the row must say the PC has not picked it up yet.
  const row = () => [...document.querySelectorAll("#scanTable tbody tr")].find((r) => r.textContent.includes("PC-ACCOUNT-01"));
  const action = () => row().querySelector("td:last-child button");
  check("scan: the row says it waits for the PC to take the request",
    /รอเครื่องรับคำสั่ง/.test(row().textContent), row().textContent.slice(0, 90));
  // Waiting stays clickable on purpose ("กดเพื่อส่งใหม่"): the PC may be off for days.
  check("scan: a waiting row can be sent again", !action().disabled && /กดเพื่อส่งใหม่/.test(row().textContent), action().outerHTML.slice(0, 60));

  window.__claimScans(); // the PC picks the request up
  await fleet.refresh();
  await wait(600);
  check("scan: a claimed request shows scanning and locks the button",
    /กำลังสแกน/.test(row().textContent) && action().disabled, row().textContent.slice(0, 90));
}
