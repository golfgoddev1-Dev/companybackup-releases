// Check-up page: the due count (buildSchedule over the last scan of each machine), and a settings
// change saved to the admin's account — the only write this page makes.
export async function run({ $, text, check, wait, openPage }) {
  check("checkup: page visible", await openPage("checkup", "#checkupPage"), $("#checkupPage").className);
  // SN-3 was last seen 200 days ago and the cycle is 90 days, so it is the only machine due.
  check("checkup: one machine is due", text("#checkupCount") === "1", text("#checkupCount"));
  check("checkup: summary names the overdue machine", /เลยกำหนด\/ยังไม่เคยสแกน 1 เครื่อง/.test(text("#checkupSummary")), text("#checkupSummary"));

  const form = $("#checkupSettings");
  form.elements.cycleDays.value = "30";
  form.elements.cycleDays.dispatchEvent(new Event("input", { bubbles: true }));
  await wait(1200); // one save per pause in typing (800 ms)
  check("checkup: a settings change is saved to the account",
    window.__userUpdate?.data?.checkup?.cycleDays === 30, JSON.stringify(window.__userUpdate));
}
