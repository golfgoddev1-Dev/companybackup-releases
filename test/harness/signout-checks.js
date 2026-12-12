// Sign-out: no JS error, back on the login screen, and the decrypted history is dropped
// (cardCache already lives inside pages/fleet.js, so this also guards that wiring).
export async function run({ $, check, wait, errors, fleet }) {
  const errBefore = errors.length;
  const histBefore = fleet.historySize();
  $("#signOut").click();
  await wait(600);
  check("sign-out: no JS error", errors.length === errBefore, errors.slice(errBefore).join(" | "));
  check("sign-out: back on the login screen", $("#loginView") && !$("#loginView").classList.contains("hidden"), $("#loginView") && $("#loginView").className);
  check("sign-out: had cached history before", histBefore > 0, histBefore);
  check("sign-out: drawer history cache is empty", fleet.historySize() === 0, fleet.historySize());
}
