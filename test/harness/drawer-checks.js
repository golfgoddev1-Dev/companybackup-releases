// Machine drawer: opens from a card, keeps its tabs, renders the inventory and loads history.
// The inventory needs decrypted data, so the driver injects it like an unlocked session would.
export async function run({ $, text, check, wait, fleet, inventory, openCard, clickTab }) {
  fleet.state.key = { legacy: null, priv: null };
  fleet.state.inv.set("SN-1", { data: inventory("Windows 11 Pro", "somchai"), version: "v1" });
  fleet.state.inv.set("SN-2", { data: inventory("Windows 10 Pro", "piyaporn"), version: "v2" });
  fleet.state.inv.set("SN-3", { data: inventory("Windows 10 Pro", "factory"), version: "v3" });
  check("drawer: card for SN-1 found", openCard("PC-ACCOUNT-01"));
  await wait(400);
  check("drawer: opens", $("#drawer") && $("#drawer").classList.contains("open"), $("#drawer") && $("#drawer").className);
  check("drawer: title is the hostname", text("#dTitle") === "PC-ACCOUNT-01", text("#dTitle"));
  check("drawer: tabs built", $("#dTabs") && $("#dTabs").children.length > 2, $("#dTabs") && $("#dTabs").children.length);
  check("drawer: overview shows specs", /สเปกเครื่อง/.test(text("#dBody")), text("#dBody").slice(0, 60));
  check("drawer: owner form filled", $("#ownerForm") && $("#ownerForm").elements.first_name.value === "สมชาย", $("#ownerForm") && $("#ownerForm").elements.first_name.value);
  clickTab("hardware");
  await wait(200);
  check("drawer: hardware tab renders the inventory", /OptiPlex 7090/.test(text("#dBody")), text("#dBody").slice(0, 60));
  clickTab("history");
  await wait(500);
  check("drawer: history pane rendered", /ยังไม่พบการเปลี่ยนแปลง/.test(text("#dBody")), text("#dBody").slice(0, 60));
  check("drawer: history cache holds one machine", fleet.historySize() === 1, fleet.historySize());
  $("#drawerClose").click();
  await wait(300);
}
