/* Plain JS so the studio also works opened as a local file:// page. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const kit = window.SPARKY_BROWSER;
  const codec = window.SPARKY_CREATOR_MEMORY;
  let previousMemory = null;
  const keys = ["route", "title", "character", "rights", "audience", "visual", "message", "lore", "credits", "art", "xUrl", "wikiUrl", "approvedDecision", "sourceLink", "artNotes"];
  const fields = keys.map($);
  function data() {
    return kit.normalise({ ...Object.fromEntries(keys.map(key => [key, $(key).value])), decisionConfirmed: $("decisionConfirmed").checked });
  }
  function status(text) { $("status").textContent = text; }
  function refresh() {
    const d = data();
    $("prompt-output").value = kit.prompt(d);
    $("open-provider").href = kit.PROVIDERS[$("provider").value].url;
  }
  function download(filename, content, mime) {
    const file = new Blob([content], { type: mime });
    const url = URL.createObjectURL(file);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function copy(text) {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") throw Error("Clipboard unavailable");
      await navigator.clipboard.writeText(text);
      status("Copied. Paste into your chosen AI. No data has been sent by this page.");
    } catch {
      $("prompt-output").value = text;
      $("prompt-output").focus();
      $("prompt-output").select();
      status("Clipboard access is unavailable. Press Ctrl+C to copy the selected text.");
    }
  }
  fields.forEach(field => field.addEventListener("input", refresh));
  $("decisionConfirmed").addEventListener("change", refresh);
  $("provider").addEventListener("change", refresh);
  $("copy-prompt").addEventListener("click", () => copy($("prompt-output").value));
  $("copy-art").addEventListener("click", () => copy(kit.artPrompt(data(), "hero")));
  $("download-handoff").addEventListener("click", () => {
    download("sparky-project-handoff.md", kit.handoff(data(), previousMemory), "text/markdown;charset=utf-8");
    status("Downloaded local Markdown handoff. Attach the actual image files separately.");
  });
  $("download-wiki").addEventListener("click", () => {
    download("index.html", kit.wikiHtml(data()), "text/html;charset=utf-8");
    status("Downloaded editable wiki index.html. This is NOT a published site.");
  });
  $("download-json").addEventListener("click", () => {
    try {
      const next = kit.memory(data(), previousMemory, codec);
      // Official format codec enforces max 256 KiB at export.
      const payload = codec.serialize(next);
      download("sparky-creator-memory.json", payload, "application/json;charset=utf-8");
      previousMemory = next;
      status("Downloaded Portable Creator Memory v1. Keep the file private; no network upload occurred.");
    } catch (error) { status("Could not export: " + error.message); }
  });
  $("import-file").addEventListener("change", async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      if (file.size > codec.MAX_BYTES) throw Error("Project file exceeds 256 KiB.");
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      for (const k of ["decisions", "ideas", "sources", "assets", "proofs", "history"]) {
        if (parsed[k] && (!Array.isArray(parsed[k]) || parsed[k].length > 100)) {
          throw Error("Invalid or oversized " + k + " collection.");
        }
      }
      previousMemory = codec.parse(raw);
      // Do not convert imported canon/proofs into official or verified status.
      $("title").value = previousMemory.project.title || "";
      $("route").value = previousMemory.project.kind === "character-faction-proposal" ? "faction" : "campaign";
      $("visual").value = previousMemory.identity.visual_style || "";
      $("message").value = previousMemory.identity.themes || "";
      $("lore").value = previousMemory.project.summary || "";
      $("rights").value = previousMemory.identity.boundaries || "";
      $("approvedDecision").value = "";
      $("decisionConfirmed").checked = false;
      $("artNotes").value = "";
      $("sourceLink").value = "";
      const getLink = category => previousMemory.sources.find(s => s.category === "creator-supplied-unverified" && s.title === category)?.url || "";
      $("xUrl").value = getLink("Creator X");
      $("wikiUrl").value = getLink("Creator wiki");
      refresh();
      status("Imported local memory. Existing decisions and other records remain in JSON exports; review fields before saving.");
    } catch (error) { status("Import rejected: " + error.message); }
    finally { event.target.value = ""; }
  });
  refresh();
})();
