import fs from "node:fs";

const path = process.argv[2] ?? "/src/packages/core/src/session.ts";
let s = fs.readFileSync(path, "utf8");

function replaceOnce(needle, replacement, name) {
  const first = s.indexOf(needle);
  if (first === -1) {
    throw new Error(`Patch anchor saknas: ${name}`);
  }
  if (s.indexOf(needle, first + needle.length) !== -1) {
    throw new Error(`Patch anchor är inte unik: ${name}`);
  }
  s = s.replace(needle, replacement);
}

/*
 * 1. Capture M365 sourceAttributions per turn.
 */
replaceOnce(
`      // Generated images captured this turn (§14). Keyed by fileToken so the`,
`      // Wrapper extension: retain M365 citation attribution metadata so an
      // OpenAI-compatible client can correlate private citation refs such as
      // turn1search1 with the real source URL.
      const sourcesByRef = new Map<string, { url: string; title: string }>();
      let sourceMetaEmitted = false;

      const captureSources = (holder: any) => {
        const attrs = holder?.sourceAttributions;
        if (!Array.isArray(attrs)) return;

        for (const a of attrs) {
          let meta: any = {};

          try {
            if (typeof a?.referenceMetadata === "string") {
              meta = JSON.parse(a.referenceMetadata);
            }
          } catch {}

          const ref = meta?.citationRefId ?? meta?.referenceId;

          let url =
            typeof a?.seeMoreUrl === "string"
              ? a.seeMoreUrl
              : "";

          // Be tolerant if upstream ever wraps seeMoreUrl as Markdown.
          const md = url.match(/^\\[[^\\]]*\\]\\((https?:\\/\\/.*)\\)$/);
          if (md) url = md[1];

          if (
            typeof ref !== "string" ||
            !/^https?:\\/\\//.test(url)
          ) {
            continue;
          }

          const title =
            typeof a?.providerDisplayName === "string" &&
            a.providerDisplayName.length
              ? a.providerDisplayName
              : ref;

          sourcesByRef.set(ref, { url, title });
        }
      };

      // Generated images captured this turn (§14). Keyed by fileToken so the`,
"source capture"
);

/*
 * 2. Before the async stream ends, emit ONE private metadata chunk.
 *
 * Format:
 *   U+E200 m365sources U+E202 <base64url-json> U+E201
 *
 * It is ordinary streamed content so LiteLLM transports it unchanged.
 * The Open WebUI filter strips it before rendering.
 */
replaceOnce(
`      };
      const onDone = () => {
        streamDone = true;`,
`      };

      const emitSourceMeta = () => {
        if (
          sourceMetaEmitted ||
          !process.env.M365_EMIT_SOURCE_META ||
          sourcesByRef.size === 0
        ) {
          return;
        }

        sourceMetaEmitted = true;

        const payload = Buffer.from(
          JSON.stringify(Object.fromEntries(sourcesByRef.entries())),
          "utf8",
        ).toString("base64url");

        onDelta("\\uE200m365sources\\uE202" + payload + "\\uE201");
      };

      const onDone = () => {
        flushCleanedTail();
        emitSourceMeta();
        streamDone = true;`,
"metadata emission"
);

/*
 * 3. Final stream item sources.
 */
replaceOnce(
`            for (const m of item.messages ?? []) {
              if (m.author !== "bot") continue;
              captureImages(m);`,
`            for (const m of item.messages ?? []) {
              if (m.author !== "bot") continue;
              captureSources(m);
              captureImages(m);`,
"final item source capture"
);

/*
 * 4. Both Chathub and StreamHub feed their updates through handleUpdateArg.
 * Capture raw attribution metadata before parsing either kind of delta.
 */
replaceOnce(
`      const handleUpdateArg = (arg: unknown) => {
        const delta = DeltaUpdate.safeParse(arg);`,
`      const handleUpdateArg = (arg: unknown) => {
        captureSources(arg);
        const delta = DeltaUpdate.safeParse(arg);`,
"delta source capture"
);

/*
 * 5. MessageUpdate bot snapshots contain the most useful sourceAttributions.
 */
replaceOnce(
`            if (m.author === "bot") {
              captureImages(m);`,
`            if (m.author === "bot") {
              captureSources(m);
              captureImages(m);`,
"message source capture"
);

/*
 * 6. Unwrap M365 Graph/Enterprise Search person/entity links in prose:
 *    [Name](https://www.office.com/search?...EntityRepresentationId=...) -> Name
 *    Preserves code blocks, inline code, and all regular Markdown links.
 */
replaceOnce(
`export function foldStreamText(`,
`const OFFICE_ENTITY_LINK_RE =
  /\\[([^\\]\\n]+)\\]\\((https?:\\/\\/(?:www\\.)?office\\.com\\/search\\?[^)\\s]*EntityRepresentationId=[^)\\s]*)\\)/gi;
const OFFICE_URL_PREFIXES = [
  "https://www.office.com/search?",
  "https://office.com/search?",
  "http://www.office.com/search?",
  "http://office.com/search?",
];

export function stripOfficeEntityLinks(text: string): string {
  if (!text.includes("office.com/search") && !text.includes("OFFICE.COM/SEARCH")) {
    return text;
  }
  // Split around fenced code blocks and inline code spans so code is untouched.
  const parts = text.split(/(^\`\`\`[\\s\\S]*?^\`\`\`|\`[^\`\\n]+\`)/gm);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i].replace(OFFICE_ENTITY_LINK_RE, "$1");
  }
  return parts.join("");
}

function isInsideCode(text: string): boolean {
  const fences = text.match(/^\`\`\`/gm);
  if (fences && fences.length % 2 === 1) return true;
  const lastFence = text.lastIndexOf("\`\`\`");
  const tail = lastFence === -1 ? text : text.slice(lastFence + 3);
  const ticks = tail.match(/\`/g);
  return Boolean(ticks && ticks.length % 2 === 1);
}

function safeOfficeEntityPrefixLength(text: string): number {
  const openBracket = text.lastIndexOf("[");
  if (openBracket === -1) return text.length;
  if (isInsideCode(text.slice(0, openBracket))) return text.length;
  const tail = text.slice(openBracket);
  if (tail.includes("\\n")) return text.length;
  const closeBracket = tail.indexOf("]");
  if (closeBracket === -1) {
    return tail.length <= 120 ? openBracket : text.length;
  }
  if (closeBracket === tail.length - 1) return openBracket;
  if (tail[closeBracket + 1] !== "(") return text.length;
  const urlPart = tail.slice(closeBracket + 2);
  if (urlPart.includes(")")) return text.length;
  const low = urlPart.toLowerCase();
  const couldBeOffice = OFFICE_URL_PREFIXES.some(
    (prefix) => prefix.startsWith(low) || low.startsWith(prefix),
  );
  return couldBeOffice && urlPart.length <= 400 ? openBracket : text.length;
}

export function foldStreamText(`,
"office entity link helpers"
);

replaceOnce(
`      let streamed = "";
      const advance = (next: string) => {
        const r = foldStreamText(answer, next);
        if (r.answer !== answer) {
          answer = r.answer;
          receivedContent = true;
        }
        if (r.emit) {
          streamed += r.emit;
          onDelta(r.emit);
        }
      };

      const stream: CopilotStream = {
        get fullText() {
          return answer;
        },`,
`      let streamed = "";
      const flushCleanedTail = () => {
        const cleaned = stripOfficeEntityLinks(answer);
        if (cleaned.startsWith(streamed) && cleaned.length > streamed.length) {
          const tail = cleaned.slice(streamed.length);
          streamed = cleaned;
          onDelta(tail);
        }
      };
      const advance = (next: string) => {
        const r = foldStreamText(answer, next);
        if (r.answer !== answer) {
          answer = r.answer;
          receivedContent = true;
        }
        if (r.emit) {
          const cleaned = stripOfficeEntityLinks(answer);
          const safeLen = safeOfficeEntityPrefixLength(cleaned);
          const safePrefix = cleaned.slice(0, safeLen);
          if (safePrefix.startsWith(streamed) && safePrefix.length > streamed.length) {
            const outDelta = safePrefix.slice(streamed.length);
            streamed = safePrefix;
            onDelta(outDelta);
          }
        }
      };

      const stream: CopilotStream = {
        get fullText() {
          return stripOfficeEntityLinks(answer);
        },`,
"office entity link stream filtering"
);

fs.writeFileSync(path, s);
console.log("M365 citation metadata patch applied");
