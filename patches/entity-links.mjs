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
 * 1. Helpers to unwrap M365 Graph/Enterprise Search person/entity links in prose:
 *    [Name](https://www.office.com/search?...EntityRepresentationId=...) -> Name
 *    Preserves fenced code blocks, inline code spans, and all regular links.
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

/*
 * 2. Flush any held-back tail before finishing the stream (and before any
 *    trailing citation metadata chunk emitted in onDone).
 */
replaceOnce(
`      const onDone = () => {`,
`      const onDone = () => {
        flushCleanedTail();`,
"office entity link onDone flush"
);

/*
 * 3. Filter streamed deltas using a prefix-safe gate while keeping raw answer
 *    intact for foldStreamText, and expose cleaned text via stream.fullText.
 */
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
console.log("M365 entity link unwrapping patch applied");
