// The three printed reports. window.print() is counted by the mock, so no dialog opens.
export async function run({ $, text, check, wait }) {
  const before = window.__printCalls;
  $("#emailsPrint").click();
  await wait(300);
  check("pdf: email report built", /รายงานอีเมลผู้ใช้งาน/.test(text("#printReport")), text("#printReport").slice(0, 60));
  check("pdf: email rows present", /@company\.co\.th/.test(text("#printReport")), "");
  $("#licensesPrint").click();
  await wait(300);
  check("pdf: licence report built", /รายงานลิขสิทธิ์ซอฟต์แวร์/.test(text("#printReport")), text("#printReport").slice(0, 60));
  $("#checkupPrintAll").click();
  await wait(300);
  check("pdf: check-up slip built", /ใบนัดเข้าตรวจเช็ค/.test(text("#printReport")), text("#printReport").slice(0, 60));
  check("pdf: window.print called 3 times", window.__printCalls - before === 3, window.__printCalls - before);
}
