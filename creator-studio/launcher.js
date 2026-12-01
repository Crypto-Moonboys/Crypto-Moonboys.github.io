/* Two-choice SPARKY browser launcher; user artwork is uploaded in the selected AI, never here. */
(() => {
  "use strict";
  const kit = globalThis.SPARKY_BROWSER;
  const $ = id => document.getElementById(id);
  let route = "faction";
  const selectRoute = selected => {
    route = selected;
    $("faction").setAttribute("aria-pressed", String(selected === "faction"));
    $("campaign").setAttribute("aria-pressed", String(selected === "campaign"));
    $("status").textContent = "Copy the starter, then open your AI and paste it into a new chat.";
  };
  const provider = () => kit.PROVIDERS[$("provider").value];
  const updateProvider = () => {
    const selected = provider();
    $("open-provider").href = selected.url;
    $("open-provider").textContent = "Open " + selected.label;
  };
  const starter = () => [
    "I want to start in this AI chat, not fill out a website form.",
    route === "faction"
      ? "I will upload ONE GK Moonboy / Fly Girl I have rights to or an original character/PFP directly here, OR describe a new original character to create."
      : "I will upload my own existing artwork, PFP, original mascot, artist logo or brand reference directly here, OR describe a new creative idea. Do not require a Moonboy or NFT.",
    "FIRST ACTION: Ask me to attach my character/PFP image in this chat, or describe the original character, then proceed with one useful creative draft. If I attach art, examine it before naming, designing or generating the faction. Preserve my character's visual identity and original IP.",
    "If this AI can generate images and I choose AI-generated work, generate actual artwork here. If unavailable, clearly say so and supply reusable art prompts. Do not claim assets exist before they are made.",
    "",
    kit.prompt({ route })
  ].join("\n");
  $("faction").addEventListener("click", () => selectRoute("faction"));
  $("campaign").addEventListener("click", () => selectRoute("campaign"));
  $("provider").addEventListener("change", updateProvider);
  $("copy-prompt").addEventListener("click", async () => {
    const content = starter();
    try {
      if (!navigator.clipboard?.writeText) throw Error("Clipboard blocked");
      await navigator.clipboard.writeText(content);
      $("status").textContent = "SPARKY starter copied. Open " + provider().label + ", paste it, then upload your character/PFP there.";
    } catch {
      // The fallback is an explicit user-initiated copy, not an upload.
      const el = document.createElement("textarea");
      el.value = content;
      el.setAttribute("aria-label", "SPARKY starter to copy");
      el.style.cssText = "width:100%;min-height:140px;margin-top:12px;background:#0c151d;color:#fff";
      const parent = $("status").parentNode;
      const prior = document.getElementById("copy-fallback");
      if (prior) prior.remove();
      el.id = "copy-fallback";
      parent.insertBefore(el, $("status").nextSibling);
      el.focus();
      el.select();
      $("status").textContent = "Clipboard access blocked. Press Ctrl+C to copy the selected starter.";
    }
  });
  updateProvider();
})();
