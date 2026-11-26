describe("wrapper attachment read quota", () => {
  beforeEach(() => { scripted.runs = 0; });
  const refusal = "Bilderna gick tyvärr inte att läsa på grund av en tillfällig kvotgräns. Skicka dem igen efter midnatt UTC.";
  const request = (stream = false, attachments = true) => ChatCompletionRequest.parse({
    model: "gpt-5.6-think-deeper", stream,
    messages: [{ role: "user", content: attachments ? [
      { type: "text", text: "Describe this image." },
      { type: "image_url", image_url: { url: "data:image/png;base64,aGVsbG8=" } },
    ] : "Describe attachment quotas." }],
  });

  it("returns an immediate quota error and remembers only attachment exhaustion", async () => {
    scripted.deltas = [refusal];
    const response = await respond(request());
    expect(response.status).toBe(429);
    expect((await response.json()).error.code).toBe("insufficient_quota");
    expect(scripted.runs).toBe(1);
    const blocked = await respond(request());
    expect(blocked.status).toBe(429);
    expect(scripted.runs).toBe(1);
    scripted.deltas = ["Text still works."];
    const text = await respond(request(false, false));
    expect(text.status).toBe(200);
    expect((await text.json()).choices[0].message.content).toBe("Text still works.");
  });

  it("does not leak a chunked Swedish quota refusal into the text stream", async () => {
    scripted.deltas = refusal.match(/.{1,7}/g)!;
    const response = await respond(request(true));
    const chunks = (await response.text()).split("\n").filter(l => l.startsWith("data: ") && !l.includes("[DONE]")).map(l => JSON.parse(l.slice(6)));
    expect(chunks.some(c => c.error?.code === "insufficient_quota")).toBe(true);
    expect(chunks.some(c => c.choices?.[0]?.delta?.content)).toBe(false);
    expect(scripted.runs).toBe(1);
  });

  it("detects an English attachment read refusal", async () => {
    scripted.deltas = ["Sorry, I couldn't read the images because you've reached your image quota. Try again after midnight UTC."];
    const response = await respond(request());
    expect(response.status).toBe(429);
  });

  it("does not mistake quota discussion or image generation limits for read exhaustion", async () => {
    for (const text of ["Image quotas limit how many images you can read.", "I can't generate any more images today.", "The image shows the words temporary quota limit."]) {
      scripted.deltas = [text];
      const response = await respond(request());
      expect(response.status).toBe(200);
    }
  });

  it("keeps normal attachment answers incremental", async () => {
    scripted.deltas = ["This ", "image ", "shows ", "a ", "desk."];
    const response = await respond(request(true));
    const chunks = (await response.text()).split("\n").filter(l => l.startsWith("data: ") && !l.includes("[DONE]")).map(l => JSON.parse(l.slice(6)));
    expect(chunks.filter(c => c.choices?.[0]?.delta?.content).length).toBeGreaterThan(1);
  });
});
