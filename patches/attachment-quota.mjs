// Apply image-generation-style quota handling to attachment reading so clients can rotate accounts.
import fs from "node:fs";

const path = process.argv[2] ?? "/src/packages/proxy-lib/src/handler.ts";
let source = fs.readFileSync(path, "utf8");
const replace = (anchor, value) => {
  if (source.split(anchor).length !== 2) throw new Error(`Attachment quota patch anchor changed: ${anchor.slice(0, 80)}`);
  source = source.replace(anchor, value);
};

replace("  const turnOptions = { reasoningEffort: body.reasoning_effort };", `  const turnOptions = { reasoningEffort: body.reasoning_effort };
  const hasAttachments = attachmentUrls(body.messages).length > 0;
  const attachmentExhaustion = chat && hasAttachments ? activePriorityAccessExhaustion(ATTACHMENT_QUOTA_KEY) : null;
  if (attachmentExhaustion) return attachmentQuotaResponse(attachmentExhaustion);`);

replace("      const failed = turnFailed(copilotStream) || withdrawn;", `      const attachmentFailure = chat && hasAttachments ? attachmentReadExhaustion(fullText) : null;
      if (attachmentFailure) {
        notePriorityAccessExhausted(ATTACHMENT_QUOTA_KEY, attachmentFailure);
        noteOutcome(false, convId);
        return { error: attachmentQuotaResponse(attachmentFailure) };
      }
      const failed = turnFailed(copilotStream) || withdrawn;`);

replace("if (couldBePriorityAccessPrefix(head) || couldBeFailedTurnText(head)) return;", "if (couldBePriorityAccessPrefix(head) || couldBeFailedTurnText(head) || (hasAttachments && couldBeAttachmentRefusal(head))) return;");

replace("function priorityAccessResponse(exhaustion: PriorityAccessExhaustion, model: string): Response {", `const ATTACHMENT_QUOTA_KEY = "account:attachment-read";
const ATTACHMENT_REFUSAL_OPENERS = ["bilderna", "bilden", "filerna", "filen", "jag kan inte", "jag kunde inte", "tyvärr", "sorry", "i can't", "i cannot", "i couldn't", "i could not", "i'm unable", "the images could not", "the files could not"];

function couldBeAttachmentRefusal(text: string): boolean {
  const normalized = text.trimStart().toLowerCase().replace(/[’‘]/g, "'");
  return ATTACHMENT_REFUSAL_OPENERS.some(prefix => prefix.startsWith(normalized) || normalized.startsWith(prefix));
}

function attachmentReadExhaustion(text: string): PriorityAccessExhaustion | null {
  if (!couldBeAttachmentRefusal(text)) return null;
  const quota = /kvotgräns|kvot(?:en)?[^.\\n]{0,60}(?:slut|nådd|uppnådd)|(?:quota|limit)[^.\\n]{0,60}(?:reached|exceeded|exhausted)|(?:reached|exceeded|exhausted)[^.\\n]{0,60}(?:quota|limit)/i.test(text);
  const reading = /(?:bilder?na?|filer?na?)[^.\\n]{0,100}inte[^.\\n]{0,40}(?:läsa|tolka|analysera)|(?:kan|kunde) inte[^.\\n]{0,40}(?:läsa|tolka|analysera)[^.\\n]{0,60}(?:bild|fil)|(?:can.?t|cannot|couldn.?t|could not|unable to)[^.\\n]{0,50}(?:read|view|analy[sz]e|process)[^.\\n]{0,60}(?:image|file|attachment)/i.test(text);
  if (!quota || !reading) return null;
  const resetsAt = new Date();
  resetsAt.setUTCHours(24, 0, 0, 0);
  return { window: "day", resetsAt, message: text.trim() };
}

function attachmentQuotaResponse(exhaustion: PriorityAccessExhaustion): Response {
  return jsonResponse(429, { error: {
    message: "M365 attachment-reading quota exhausted. Text chat remains available. " + exhaustion.message,
    type: "insufficient_quota", code: "insufficient_quota", param: "attachment_read",
  } }, { "Retry-After": String(secondsUntilReset(exhaustion)) });
}

function priorityAccessResponse(exhaustion: PriorityAccessExhaustion, model: string): Response {`);

fs.writeFileSync(path, source);
console.log("Attachment read quota patch applied");
