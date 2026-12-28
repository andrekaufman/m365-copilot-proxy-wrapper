// Skip Microsoft's optional "Let's keep your account secure" proof-up nudge after MFA.
import fs from "node:fs";

const path = process.argv[2] ?? "/src/packages/core/src/auth.ts";
let source = fs.readFileSync(path, "utf8");

const anchor = `  // "Stay signed in?" — accepting it persists ESTSAUTHPERSISTENT into our profile,`;
if (source.split(anchor).length !== 2) {
  throw new Error(`Login skip proof-up patch anchor changed: ${anchor.slice(0, 80)}`);
}

source = source.replace(
  anchor,
  `  // Optional "Let's keep your account secure" proof-up nudge after MFA ("Not now" / "Inte nu").
  try {
    await page.locator("#skipMfaRegistrationLink:visible").first().click({ timeout: 5000 });
    log.info("Step: skipped MFA registration prompt");
  } catch {
    // not shown
  }

${anchor}`,
);

fs.writeFileSync(path, source);
console.log("M365 login skip proof-up patch applied");
