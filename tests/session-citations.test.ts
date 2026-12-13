import { afterEach, describe, expect, it, vi } from "vitest";

// Docker copies this file beside upstream's session.ts after applying our patch.
// Only the WebSocket transport is faked: the actual patched session handles frames.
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

import { CopilotSession } from "./session.js";

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const TOKEN = `${b64({ alg: "none" })}.${b64({ aud: "https://substrate.office.com/sydney", iss: "test", oid: "oid-1", tid: "tid-1", exp: 9999999999 })}.sig`;
const META = /\uE200m365sources\uE202([A-Za-z0-9_-]+)\uE201/g;
const source = (ref: string, url = "https://example.com/source", title = "Källa åäö") => ({
  referenceMetadata: JSON.stringify({ citationRefId: ref }),
  seeMoreUrl: url,
  providerDisplayName: title,
});
const update = (arg: object) => ({ type: 1, target: "update", arguments: [arg] });
const final = (messages: object[] = []) => ({ type: 2, item: { messages, result: { value: "Success" } } });
const part = (arg: object, requestId = "$RID") => ({
  type: 2, item: { type: "message_part", requestId, argument: arg },
});
const end = { type: 2, item: { type: "request_end", requestId: "$RID", outcome: { category: "Success" } } };

async function turn(script: unknown[], session = new CopilotSession()) {
  fake.state.script = script;
  const stream = await session.chat(TOKEN, "hi", "gpt-5.5-quick");
  const chunks: string[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  const text = chunks.join("");
  const markers = [...text.matchAll(META)];
  const sources = markers.map((marker) => JSON.parse(Buffer.from(marker[1], "base64url").toString("utf8")));
  return { text, sources, fullText: stream.fullText };
}

afterEach(() => {
  vi.unstubAllEnvs();
  fake.state.script = [];
});

function enable(transport = "chathub") {
  vi.stubEnv("M365_TRANSPORT", transport);
  vi.stubEnv("M365_EMIT_SOURCE_META", "1");
}

describe("wrapper citation metadata", () => {
  it("captures Chathub delta attributions and emits a single Unicode metadata chunk", async () => {
    enable();
    const result = await turn([
      update({ writeAtCursor: "Answer", sourceAttributions: [source("turn1search1")] }),
      final(),
    ]);
    expect(result.fullText).toBe("Answer");
    expect(result.text.replace(META, "")).toBe("Answer");
    expect(result.sources).toEqual([{ turn1search1: { url: "https://example.com/source", title: "Källa åäö" } }]);
    expect(result.text).not.toContain("\\uE200");
  });

  it("merges bot snapshots and final-item sources without duplicates", async () => {
    enable();
    const result = await turn([
      update({ messages: [{ author: "bot", text: "Answer", sourceAttributions: [source("turn1search1")] }] }),
      final([{ author: "bot", sourceAttributions: [source("turn1search1"), source("turn1search2", "https://example.com/final")] }]),
    ]);
    expect(result.sources).toHaveLength(1);
    expect(Object.keys(result.sources[0])).toEqual(["turn1search1", "turn1search2"]);
    expect(result.sources[0].turn1search2.url).toBe("https://example.com/final");
  });

  it("captures StreamHub delta and bot-message sources, ignoring replayed turns", async () => {
    enable("streamhub");
    const result = await turn([
      part({ w: "old", sourceAttributions: [source("oldsearch1")] }, "old-request"),
      part({ w: "Answer", sourceAttributions: [source("turn1search1")] }),
      part({ messages: [{ author: "bot", text: "Answer", messageId: "m1", sourceAttributions: [source("turn1search2")] }] }),
      end,
    ]);
    expect(result.sources).toHaveLength(1);
    expect(Object.keys(result.sources[0])).toEqual(["turn1search1", "turn1search2"]);
    expect(result.text.replace(META, "")).not.toContain("old");
  });

  it("accepts referenceId and Markdown URLs, and ignores malformed or unsafe sources", async () => {
    enable();
    const result = await turn([
      update({ writeAtCursor: "Answer", sourceAttributions: [
        { referenceMetadata: JSON.stringify({ referenceId: "turn1search1" }), seeMoreUrl: "[Source](https://example.com/markdown)" },
        { referenceMetadata: "not JSON", seeMoreUrl: "https://example.com/bad" },
        source("unsafe", "javascript:alert(1)"),
        { seeMoreUrl: "https://example.com/no-ref" },
        null,
      ] }),
      final(),
    ]);
    expect(result.sources).toEqual([{ turn1search1: { url: "https://example.com/markdown", title: "turn1search1" } }]);
  });

  it("emits no metadata when the feature is disabled", async () => {
    enable();
    vi.stubEnv("M365_EMIT_SOURCE_META", "");
    const result = await turn([update({ writeAtCursor: "Answer", sourceAttributions: [source("turn1search1")] }), final()]);
    expect(result.text).toBe("Answer");
    expect(result.sources).toEqual([]);
  });

  it("emits no metadata for a turn without sources", async () => {
    enable();
    const result = await turn([update({ writeAtCursor: "Answer" }), final()]);
    expect(result.text).toBe("Answer");
    expect(result.sources).toEqual([]);
  });

  it("does not carry sources into the next turn of the same conversation", async () => {
    enable();
    const session = new CopilotSession();
    const first = await turn([update({ writeAtCursor: "First", sourceAttributions: [source("turn1search1")] }), final()], session);
    const second = await turn([update({ writeAtCursor: "Second" }), final()], session);
    expect(first.sources).toHaveLength(1);
    expect(second.text).toBe("Second");
    expect(second.sources).toEqual([]);
  });

  it("unwraps office.com EntityRepresentationId links across split streamed chunks", async () => {
    enable();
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
    enable();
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
});
