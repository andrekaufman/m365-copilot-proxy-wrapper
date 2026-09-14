import fs from "node:fs";

const path = "/src/packages/core/src/session.ts";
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
`      let turnState: string | null = null;
      // Generated images captured this turn (§14). Keyed by fileToken so the`,
`      let turnState: string | null = null;

      // Wrapper extension: retain M365 citation attribution metadata so an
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
 * 4. DeltaUpdate can itself contain sourceAttributions.
 */
replaceOnce(
`          for (const arg of base.arguments) {
            const delta = DeltaUpdate.safeParse(arg);`,
`          for (const arg of base.arguments) {
            captureSources(arg as any);
            const delta = DeltaUpdate.safeParse(arg);`,
"delta source capture"
);

/*
 * 5. MessageUpdate bot snapshots contain the most useful sourceAttributions.
 */
replaceOnce(
`                if (m.author === "bot") {
                  captureImages(m);`,
`                if (m.author === "bot") {
                  captureSources(m);
                  captureImages(m);`,
"message source capture"
);

fs.writeFileSync(path, s);
console.log("M365 citation metadata patch applied");
