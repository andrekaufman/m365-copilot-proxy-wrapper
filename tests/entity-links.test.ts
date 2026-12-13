import { afterEach, describe, expect, it, vi } from "vitest";

// Docker copies this file beside upstream's session.ts after applying our patches.
const fake = vi.hoisted(() => {
  const RS = "\x1e";
  const state = { script: [] as unknown[] };
  class FakeWs {
    static OPEN = 1;
    readyState = 1;
    private handlers: Record<string, ((...args: any[]) => void)[]> = {};
    constructor() {
      setTimeout(() => this.emit("open"), 0);
    }
    on(event: string, handler: (...args: any[]) => void) {
      (this.handlers[event] ??= []).push(handler);
      return this;
    }
    emit(event: string, ...args: any[]) {
      for (const handler of this.handlers[event] ?? []) handler(...args);
    }
    send(data: string) {
      for (const raw of data.split(RS).filter(Boolean)) {
        const frame = JSON.parse(raw);
        if (frame.protocol === "json") {
          setTimeout(() => this.emit("message", Buffer.from("{}" + RS)), 0);
        }
        if (frame.target === "chat" || frame.item?.type === "chat_request") {
          const requestId = frame.item?.chatStreamRequest?.requestId ?? frame.arguments[0].requestId;
          state.script.forEach((serverFrame, i) => setTimeout(() => {
            if (this.readyState === 1) {
              const text = JSON.stringify(serverFrame).replaceAll("$RID", requestId);
              this.emit("message", Buffer.from(text + RS));
            }
          }, i + 1));
        }
      }
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.emit("close");
    }
  }
  return { state, FakeWs };
});
vi.mock("ws", () => ({ default: fake.FakeWs }));

import { CopilotSession, stripOfficeEntityLinks } from "./session.js";

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const TOKEN = `${b64({ alg: "none" })}.${b64({ aud: "https://substrate.office.com/sydney", iss: "test", oid: "oid-1", tid: "tid-1", exp: 9999999999 })}.sig`;
const META = /\uE200m365sources\uE202([A-Za-z0-9_-]+)\uE201/g;
const update = (arg: object) => ({ type: 1, target: "update", arguments: [arg] });
const final = (messages: object[] = []) => ({ type: 2, item: { messages, result: { value: "Success" } } });

async function turn(script: unknown[]) {
  fake.state.script = script;
  const session = new CopilotSession();
  const stream = await session.chat(TOKEN, "hi", "gpt-5.5-quick");
  const chunks: string[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return { text: chunks.join(""), fullText: stream.fullText };
}

afterEach(() => {
  vi.unstubAllEnvs();
  fake.state.script = [];
});

describe("wrapper entity link unwrapping", () => {
  it("unwraps office.com EntityRepresentationId links across split streamed chunks", async () => {
    vi.stubEnv("M365_TRANSPORT", "chathub");
    const result = await turn([
      update({ writeAtCursor: "Skickat till [And" }),
      update({ writeAtCursor: "ré](https://www.office.com/search?q=Andr%c3%a9&" }),
      update({ writeAtCursor: "EntityRepresentationId=bc0b46ff-629e-892e-881c-46accb56eb68) från [Jul" }),
      update({ writeAtCursor: "ia](https://www.office.com/search?q=Julia&EntityRepresentationId=3f0d1598) 💛" }),
      final(),
    ]);
    expect(result.fullText).toBe("Skickat till André från Julia 💛");
    expect(result.text).toBe("Skickat till André från Julia 💛");
  });

  it("preserves regular links, non-entity office links, code blocks, inline code, and trailing brackets", async () => {
    vi.stubEnv("M365_TRANSPORT", "chathub");
    const prose = "Se [Inception](https://www.themoviedb.org/movie/27205) och [Office](https://www.office.com/search?q=test).";
    const inline = " Kod: `[André](https://www.office.com/search?q=A&EntityRepresentationId=1)`.";
    const fenced = "\n```\n[Julia](https://www.office.com/search?q=J&EntityRepresentationId=2)\n```\nSlut [oavslutat";
    const expected = prose + inline + fenced;
    const result = await turn([
      update({ writeAtCursor: prose }),
      update({ writeAtCursor: inline }),
      update({ writeAtCursor: fenced }),
      final(),
    ]);
    expect(result.fullText).toBe(expected);
    expect(result.text).toBe(expected);
  });

  it("flushes held-back text before trailing citation metadata on stream completion", async () => {
    vi.stubEnv("M365_TRANSPORT", "chathub");
    vi.stubEnv("M365_EMIT_SOURCE_META", "1");
    const result = await turn([
      update({
        writeAtCursor: "Hej [oavslutat",
        sourceAttributions: [{
          referenceMetadata: JSON.stringify({ citationRefId: "turn1search1" }),
          seeMoreUrl: "https://example.com/src",
          providerDisplayName: "Example",
        }],
      }),
      final(),
    ]);
    expect(result.fullText).toBe("Hej [oavslutat");
    expect(result.text).toMatch(/^Hej \[oavslutat\uE200m365sources\uE202[A-Za-z0-9_-]+\uE201$/);
    expect(result.text.replace(META, "")).toBe("Hej [oavslutat");
  });

  it("handles direct stripOfficeEntityLinks calls without mutating plain text", () => {
    expect(stripOfficeEntityLinks("Ingen länk här")).toBe("Ingen länk här");
    expect(
      stripOfficeEntityLinks("Till [André](https://office.com/search?EntityRepresentationId=abc&q=Andre)!"),
    ).toBe("Till André!");
  });
});
