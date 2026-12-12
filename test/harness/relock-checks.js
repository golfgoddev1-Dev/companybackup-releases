// "ล็อคอีกครั้ง" in the lock menu must drop the decrypted history, like sign-out does. The cache is
// then filled again, so the sign-out check cannot pass on an empty cache.
export async function run({ $, check, wait, fleet, openCard, clickTab }) {
  $("#lockChip").click();
  await wait(300);
  const relockBtn = [...document.querySelectorAll("#unlockPop .btn")].find((b) => /ล็อคอีกครั้ง/.test(b.textContent));
  check("relock: menu offers the re-lock button", !!relockBtn);
  if (relockBtn) relockBtn.click();
  await wait(400);
  check("relock: drawer history cache is empty", fleet.historySize() === 0, fleet.historySize());
  check("relock: key is dropped", !fleet.state.key);

  fleet.state.key = { legacy: null, priv: null };
  openCard("PC-ACCOUNT-01");
  await wait(400);
  clickTab("history");
  await wait(500);
  $("#drawerClose").click();
  await wait(300);
}
