# Public SPARKY Browser Creator Studio

This directory is mirrored from Crypto-Moonboys/SWARMSY-Creator-Pack browser/ at v0.2.0.

Browser editor, local Markdown and JSON handoffs, actual static wiki HTML download, faction/general workflow starter prompts and provider homepage links. No server-side processing or AI API keys are required for the public studio.

Source specification:
- /guides/sparky/creator-campaign.md
- /graffiti-kings-creative-guide.html

Only the selected browser AI performs image generation, if the creator's account supports it. Assets, publishing and approval remain manual; no automated submission.

To update the public studio, copy browser/index.html, studio-core.js, studio-app.js and creator-memory.js together from the source Creator Pack and re-run both repositories' tests. The quick-start launcher is served at `/ai-user.html`; `/creator-studio/` redirects there. Keep the advanced editor at `/creator-studio/advanced.html` when updating the mirror.

## Creator-memory review fixes

This public mirror includes the portable memory fixes from the Creator Pack branch `fix/browser-memory-review-findings`:
- Imported project context replaces old editor values rather than mixing two creators' names, credits or image assets.
- All creator credits and audience fields are saved in an explicit compatible trailer under v1 `project.summary` and restored on import.
- Existing approved decisions and draft ideas are included in the copied AI starter.
- Long imported schema fields are kept up to their v1 limits; overflow fails with an explicit error rather than silently removing records.
- A new-project action clears current memory from the editor tab.

No AI API calls or automatic submission/publishing were added. All four runtime files must remain byte-for-byte matched to the original Creator Pack.

## Quick-start user experience (December 2026)

The public `/ai-user.html` page now asks ONLY for a creative route and chosen browser AI, copies an image-first SPARKY prompt, and directs the user to upload their character/PFP in that AI conversation. All detailed project fields, Portable Creator Memory imports/exports and static wiki generator remain at `/creator-studio/advanced.html` as optional power-user features.

This removes the compulsory creator-details form without removing advanced functionality. New `creator-studio/launcher.js` calls the existing tested `studio-core.js`; no third-party requests or project data are sent by the public page.
