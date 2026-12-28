import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("wrapper login off-screen email patch", () => {
  const authPath = path.resolve(import.meta.dirname, "auth.ts");
  const source = fs.readFileSync(authPath, "utf8");

  it("uses the filtered email selector in both visibility check and fill", () => {
    const expected = `'input[name="loginfmt"]:not(.moveOffScreen):not([aria-hidden="true"])'`;
    expect(source).toContain(`const emailSelector = ${expected};`);
    expect(source).toContain(`if (!picked && (await isVisibleSoon(page, emailSelector, 8000))) {`);
    expect(source).toContain(`await fillVerified(page, emailSelector, creds.email, "email");`);
    expect(source).not.toMatch(/isVisibleSoon\(\s*page,\s*['"]input\[name="loginfmt"\][\s'"]/);
    expect(source).not.toMatch(/fillVerified\(\s*page,\s*['"]input\[name="loginfmt"\][\s'"]/);
  });
});
