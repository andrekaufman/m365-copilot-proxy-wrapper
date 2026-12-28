// Exclude Microsoft's off-screen hidden duplicate loginfmt input during direct password re-auth.
import fs from "node:fs";

const path = process.argv[2] ?? "/src/packages/core/src/auth.ts";
let source = fs.readFileSync(path, "utf8");

const replace = (anchor, value) => {
  if (source.split(anchor).length !== 2) {
    throw new Error(`Login off-screen email patch anchor changed: ${anchor.slice(0, 80)}`);
  }
  source = source.replace(anchor, value);
};

replace(
`  if (!picked && (await isVisibleSoon(page, 'input[name="loginfmt"]', 8000))) {
    log.info("Step: email");
    await fillVerified(page, 'input[name="loginfmt"]', creds.email, "email");`,
`  const emailSelector = 'input[name="loginfmt"]:not(.moveOffScreen):not([aria-hidden="true"])';
  if (!picked && (await isVisibleSoon(page, emailSelector, 8000))) {
    log.info("Step: email");
    await fillVerified(page, emailSelector, creds.email, "email");`
);

fs.writeFileSync(path, source);
console.log("M365 login off-screen email patch applied");
