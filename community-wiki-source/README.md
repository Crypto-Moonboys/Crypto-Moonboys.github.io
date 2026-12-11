# Create your Community Wiki pages

1. Join the GKniftyHEADS Telegram group and sign in to your GitHub account.
2. Select **Sign up for Wiki pages** in [My Moonboy](https://cryptomoonboys.com/my-moonboy.html#mm-community-wiki). In the private chat with @WIKICOMSBOT, send `/wikijoin YourGitHubName`.
3. Open the bot's GitHub link and submit the prefilled issue within 30 minutes from that account. The bot links you to your five source pages when they’re ready.
4. Fork the website repository with **Copy the main branch only** unchecked, or add the `community-wiki` branch to your existing fork. Edit your own folder's profile, timeline, world, gallery or sources Markdown.
5. Open your pull request against the website repository's **community-wiki** branch. A Telegram notice links to the changes. The **Report abuse privately** button sends reports directly to the Wiki moderator.

The five pages are reserved during signup. After a moderator accepts an edit, the existing Wiki review process prepares it for the public website. Keep account credentials, contact details and other private information out of public issues and pull requests.

## Add artwork

Save your original under your assigned `assets/` folder as `name-master.png`, `name-master.jpg`, `name-master.jpeg`, or `name-master.webp`. From your checkout of the source branch, use the existing runtime image tools:

```bash
npm ci
node scripts/build-runtime-images.mjs --register community-wikis/YOUR-SLUG/assets/name-master.png
npm run images:runtime
```

Commit the master, generated `name-runtime.webp`, and both runtime image metadata files with your Markdown. Reference the runtime file as `![Alt text](assets/name-runtime.webp)`. Your PR can update image registrations and lock entries for your own folder. The required Runtime Image Policy check still runs. Published Wiki pages use the reviewed, commit-pinned runtime files from the public source branch.

## Set up the review topic

- The website Worker deployment needs migration `147_community_wiki_access.sql` and the existing SAM Wiki Worker configuration. The website repository’s Actions must have the same `SAM_WIKI_DRAFT_TOKEN` used by the Worker. Set it as an Actions secret.
- After a source PR merges and its bundle is queued for website review, @WIKICOMSBOT posts a completion notice in the [GKniftyHEADS Wiki topic](https://t.me/gkniftyheads/47790). The bot needs permission to post in that topic.
- Add @WIKICOMSBOT to the review group. From the dedicated group or forum topic, the configured Wiki owner sends `/wikireviewchannel@WIKICOMSBOT`. Keep the bot an administrator in GKniftyHEADS so it can verify members.
- Before merging a source PR on `community-wiki`, dispatch **Process a Community Wiki PR** from `main` with the PR number. Confirm that the validated SHA matches the PR head. Submission notices are automatic, and the merged edit is checked again before it is queued for publication. For moderation, a maintainer can review a registry change that sets the author’s `active` flag to `false`. Keep the existing folder and account binding so a member cannot re-enrol with a fresh slot.
- For a failed GitHub signup run, rerun the same issue’s action after resolving the error. A verified claim is bound to that original issue. If a review message could not be delivered, rerun the source PR’s review action after fixing the topic.
