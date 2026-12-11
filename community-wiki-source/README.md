# Create your Community Wiki pages

1. Join the GKniftyHEADS Telegram group and sign in to your GitHub account.
2. Select **Sign up for Wiki pages** in [My Moonboy](https://cryptomoonboys.com/my-moonboy.html#mm-community-wiki). In the private chat with @WIKICOMSBOT, send `/wikijoin YourGitHubName`.
3. Open the bot's GitHub link and submit the prefilled issue within 30 minutes from that account. The bot links you to your five source pages when they’re ready.
4. Fork the website repository with **Copy the main branch only** unchecked, or add the `community-wiki` branch to your existing fork. Edit your own folder's profile, timeline, world, gallery or sources Markdown.
5. Open your pull request against the website repository's **community-wiki** branch. GitHub validates ownership, scope and the required image check before merging. Flag problems in the [main GKniftyHEADS Telegram chat](https://t.me/gkniftyheads).

The five pages are reserved during signup. Once a source PR passes its checks, it merges automatically and Brain publishes its five pages through a checked website PR. Keep account credentials, contact details and other private information out of public issues and pull requests.

## Add the Wiki assistant

In `profile.md`, put `Wiki assistant: swarmsy` on the first nonblank line after the opening title. Use `Wiki assistant: sparky` to use SPARKY. The widget appears on all five pages after publishing and answers from the published pages in your world, with links to those pages. Remove the line and publish again to turn it off.

To show a mascot in the widget, add `Wiki mascot: assets/your-mascot-runtime.webp` immediately after the assistant setting. Use an approved image from your own Wiki folder, such as your original character, Moonboy V5 or Moonpet artwork. Remove both settings to turn off a widget with a mascot.

## Add artwork

Save your original under your assigned `assets/` folder as `name-master.png`, `name-master.jpg`, `name-master.jpeg`, or `name-master.webp`. From your checkout of the source branch, use the existing runtime image tools:

```bash
npm ci
node scripts/build-runtime-images.mjs --register community-wikis/YOUR-SLUG/assets/name-master.png
npm run images:runtime
```

Commit the master, generated `name-runtime.webp`, and both runtime image metadata files with your Markdown. Reference the runtime file as `![Alt text](assets/name-runtime.webp)`. Your PR can update image registrations and lock entries for your own folder. The required Runtime Image Policy check still runs. Published Wiki pages use the verified, commit-pinned runtime files from the public source branch.

## Set up publishing and Telegram notices

- The website Worker deployment needs migration `147_community_wiki_access.sql` and the existing SAM Wiki Worker configuration. The website repository’s Actions must have the same `SAM_WIKI_DRAFT_TOKEN` used by the Worker. Set it as an Actions secret.
- After a source PR merges and its bundle is queued for automatic website publication, @WIKICOMSBOT posts a completion notice in the [GKniftyHEADS Wiki topic](https://t.me/gkniftyheads/47790). The bot needs permission to post in that topic.
- Add @WIKICOMSBOT to the review group. From the dedicated group or forum topic, the configured Wiki owner sends `/wikireviewchannel@WIKICOMSBOT`. Keep the bot an administrator in GKniftyHEADS so it can verify members.
- Use the updated website Worker and Brain's `sam-wiki-bridge.timer` together. The source workflow and Brain honour GitHub's required checks. For a verified member revision, the source workflow can start its approval-gated Runtime Image Policy run and still waits for a passing result.
- If a `community-wiki` branch already exists, sync its `.github/workflows/community-wiki-source-review.yml` from the new website release so the reusable workflow receives merge permissions.
- Community members can post a page link and describe the problem in the main chat. A maintainer can suspend an author by changing the registry's `active` flag to `false`, preserving the existing account and folder binding.
- For a failed GitHub signup run, rerun the same issue’s action after resolving the error. A verified claim is bound to that original issue. If a review message could not be delivered, rerun the source PR’s publishing action after fixing the topic.
