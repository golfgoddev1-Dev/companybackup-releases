// Email page: how the addresses found on each machine are grouped by domain. This file fills the
// inventories itself, so the numbers below do not depend on what another check file left behind.
export async function run({ $, text, check, fleet, inventory, openPage }) {
  const withEmails = (owner, emails) => {
    const data = inventory("Windows 11 Pro", owner);
    data.emailAccounts = emails.map((email) => ({ email, source: "Windows", windowsUser: "user" }));
    return data;
  };
  // Two addresses on SN-1, one more on SN-2, and one free provider on SN-3.
  fleet.state.inv.set("SN-1", { data: withEmails("สมชาย", ["somchai@company.co.th", "it@company.co.th"]), version: "v1" });
  fleet.state.inv.set("SN-2", { data: withEmails("ปิยะพร", ["piyaporn@company.co.th"]), version: "v2" });
  fleet.state.inv.set("SN-3", { data: withEmails("โรงงาน", ["factory@gmail.com"]), version: "v3" });

  await openPage("emails", "#emailsPage");
  check("emails: summary counts the addresses in each domain",
    text("#emailsSummary") === "@company.co.th 3 อีเมล · @gmail.com 1 อีเมล", text("#emailsSummary"));
  check("emails: the company domain is grouped before a free provider",
    document.querySelector("#emailsList h3").textContent === "@company.co.th", document.querySelector("#emailsList h3").textContent);
  check("emails: a group counts its addresses, machines and departments",
    /3 อีเมล · 2 เครื่อง · 2 แผนก/.test(text("#emailsList")), text("#emailsList").slice(0, 80));
}
