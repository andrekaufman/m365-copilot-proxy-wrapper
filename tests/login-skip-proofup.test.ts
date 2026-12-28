import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("wrapper login skip proof-up patch", () => {
  const authPath = path.resolve(import.meta.dirname, "auth.ts");
  const source = fs.readFileSync(authPath, "utf8");

  it("clicks #skipMfaRegistrationLink best-effort before stay-signed-in", () => {
    const skipIdx = source.indexOf(`#skipMfaRegistrationLink:visible`);
    const stayIdx = source.indexOf(`#idSIButton9:visible`);
    expect(skipIdx).toBeGreaterThan(-1);
    expect(stayIdx).toBeGreaterThan(skipIdx);
  });
});
