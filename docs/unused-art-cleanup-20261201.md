# Unused artwork cleanup — 1 December 2026

Baseline: `8324109` (merged boss animation PR #2412).

Removed 185 tracked files totalling 25,792,178 bytes (24.60 MiB) from the current tree. Git history remains intact; this is not a history rewrite.

| Removed group | Files | Bytes |
| --- | ---: | ---: |
| Unreferenced legacy upload folder | 23 | 4,677,621 |
| Unreferenced site, profile and MoonPet presentation artwork | 23 | 8,354,213 |
| Retired Meme Swarm enemy and boss images | 73 | 5,851,765 |
| Superseded NBG art and placeholders | 12 | 2,908,458 |
| Exact duplicate Getting Up walk sheet | 1 | 2,335,090 |
| Retired generic game placeholder pack and readme | 49 | 1,655,644 |
| Unused old Meme Swarm atlas loader | 1 | 5,749 |
| Superseded Waterfront issue-1930 prototype | 3 | 3,638 |

## Audit method

Inventoried all 7,709 tracked files and examined 4,553 image, video, encoded-image and ZIP entries against 3,068 tracked text files. URL-encoded and HTML-escaped references were normalized. Filename matches identified candidates only; dynamic loaders, manifests, source/runtime pairs, directory-scanning builders and same-name files at other paths were reviewed before removal. No surviving tracked text file contains a deleted repository path.

The old Invaders atlas module has no caller; the existing sanity test explicitly verifies that the renderer does not import it. The issue-1930 prototype has no incoming reference and is superseded by the current Waterfront game. The deleted Getting Up walking PNG is byte-identical to the retained `Volcanic Walker Six-Frame Sprite Sheet-1.png` source.

## Assets retained deliberately

- All 32 frog and six boss masters and runtime sheets; every frame remains in its existing cell.
- All 26 required legacy Meme Swarm generated files: nine cannon tiers, ten bunker stages, three bombs, two explosions, one projectile and the encoded player-ship source. Their filenames are partly constructed dynamically.
- The avatar builder’s source traits, layers, thumbnails and animated backgrounds; the builder scans source directories.
- MoonPet source PNGs, their WebPs, contact sheets and action metadata; the conversion pipeline reconstructs source names from runtime paths.
- Current NBG and Getting Up source art, including the differently named relic/tag/sign sources in `game/assets/objects/`, and required source/runtime pairs.
- The two classic NBG skyline comparison masters used by the existing pixel-integrity test.
- The original Volcanic attack and airborne-defeat source sheets; exact provenance to the prepared derivatives is not recorded, so absence of a literal runtime reference is not sufficient evidence to delete them.
- Source audio ZIPs: the OGGs are extracted, but the archives also contain unique WAV masters and provenance.
- Block Topia comparison routes and shared renderers, approved reusable mining art, the generated Lumina animation preview and production Waterfront atlases. “test-builds” is not an unused-files category.
- Original Waterfront tree and terrain sprites, their packed atlases, dynamic bot-fish sheets and high-detail masters.
- Validation screenshots and historical evidence referenced by documentation as folders.

## Scope and release

No active runtime, asset manifest, image pipeline, auth, scoring, reward, API, workflow or deployment behavior is changed. The only removed JavaScript is the unreferenced old Invaders atlas loader. No production game route is removed.

The PR records the exact checks and baseline failures. No migrations or Worker release are required. Merge/deploy/migrate remains pending GK approval.
