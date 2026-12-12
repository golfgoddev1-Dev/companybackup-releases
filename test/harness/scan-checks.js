// Scan page: which machines are online (agentState), and sending request_scan to a machine that is.
export async function run({ $, text, check, wait, openPage }) {
  check("scan: page visible", await openPage("scan", "#scanPage"), $("#scanPage").className);
  // Only SN-1 sent an agent heartbeat, so it is the one machine that can take a scan.
  check("scan: one machine is online", text("#scanOnlineCount") === "1" && /ออนไลน์พร้อมสแกน 1 จาก 3 เครื่อง/.test(text("#scanSub")), text("#scanSub"));

  const before = window.__rpcs.length;
  const scanBtn = [...document.querySelectorAll("#scanTable tbody tr button")].find((b) => b.textContent.trim() === "สแกน");
  if (scanBtn) scanBtn.click();
  await wait(600);
  const sent = window.__rpcs.slice(before).find((c) => c.fn === "request_scan");
  check("scan: the button asks the online machine to scan", !!sent && sent.args.p_machine_id === "SN-1", JSON.stringify(sent && sent.args));
}
