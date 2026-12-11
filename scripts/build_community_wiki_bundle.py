#!/usr/bin/env python3
"""Build deterministic five-page Community Wiki bundles for Brain review."""

from __future__ import annotations

import hashlib
import mimetypes
import re
import sys
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from scripts.validate_community_wiki_pr import (  # noqa: E402
    REQUIRED_PAGES,
    ValidationFailure,
    load_registry,
    markdown_image_paths,
    validate_submission,
)

SOURCE_REPOSITORY = "Crypto-Moonboys/Crypto-Moonboys.github.io"
PAGE_ORDER = ("profile", "timeline", "world", "gallery", "sources")
IMAGE_DETAIL_RE = re.compile(
    r"!\[([^\]\r\n]*)\]\(\s*(?:<([^>\r\n]+)>|([^\s)]+))(?:\s+[^)]*)?\)",
    re.MULTILINE,
)
SHA_RE = re.compile(r"^[0-9a-f]{40}$")


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _title(markdown: str, path: Path) -> str:
    headings = [line[2:].strip() for line in markdown.splitlines() if line.startswith("# ")]
    if len(headings) != 1 or not headings[0]:
        raise ValidationFailure(f"page must contain exactly one non-empty title: {path}")
    return headings[0]


def _page_slug(member_slug: str, kind: str) -> str:
    return member_slug if kind == "profile" else f"{member_slug}-{kind}"


def _raw_url(source_ref: str, source_path: str) -> str:
    return (
        f"https://raw.githubusercontent.com/{SOURCE_REPOSITORY}/"
        f"{source_ref}/{quote(source_path, safe='/')}"
    )


def _image_captions(markdown: str) -> dict[str, str]:
    captions: dict[str, str] = {}
    for match in IMAGE_DETAIL_RE.finditer(markdown):
        destination = (match.group(2) or match.group(3) or "").strip()
        captions[destination] = match.group(1).strip() or "Community artwork"
    return captions


def build_bundle(
    repo_root: Path,
    member_slug: str,
    source_ref: str,
    *,
    enforce_git_modes: bool = False,
) -> dict:
    repo_root = repo_root.resolve()
    if not SHA_RE.fullmatch(source_ref):
        raise ValidationFailure("source ref must be a full 40-character commit SHA")
    registry = load_registry(repo_root / "community-wikis" / "registry.json")
    member = next((item for item in registry["members"] if item["slug"] == member_slug), None)
    if member is None:
        raise ValidationFailure(f"member slug is not registered: {member_slug}")
    if not member["active"]:
        raise ValidationFailure(f"member slug is suspended: {member_slug}")

    validate_submission(
        registry,
        member["github_login"],
        [f"{member['source_dir']}/profile.md"],
        repo_root,
        enforce_git_modes=enforce_git_modes,
    )
    member_dir = repo_root / member["source_dir"]
    markdown_by_kind = {
        kind: (member_dir / f"{kind}.md").read_text(encoding="utf-8")
        for kind in PAGE_ORDER
    }
    titles = {
        kind: _title(markdown_by_kind[kind], member_dir / f"{kind}.md")
        for kind in PAGE_ORDER
    }
    navigation = [
        {"label": titles[kind], "url": f"/wiki/{_page_slug(member_slug, kind)}.html"}
        for kind in PAGE_ORDER
    ]

    assets: list[dict] = []
    assets_by_relative: dict[str, dict] = {}
    assets_dir = member_dir / "assets"
    if assets_dir.exists():
        for asset in sorted(path for path in assets_dir.iterdir() if path.is_file()):
            relative = f"assets/{asset.name}"
            source_path = f"{member['source_dir']}/{relative}"
            mime_type = mimetypes.guess_type(asset.name)[0] or "application/octet-stream"
            entry = {
                "source_path": source_path,
                "source_url": _raw_url(source_ref, source_path),
                "sha256": _sha256(asset),
                "bytes": asset.stat().st_size,
                "mime_type": mime_type,
            }
            assets.append(entry)
            assets_by_relative[relative] = entry

    pages: list[dict] = []
    for kind in PAGE_ORDER:
        markdown = markdown_by_kind[kind]
        page_path = member_dir / f"{kind}.md"
        captions = _image_captions(markdown)
        media_refs = []
        for relative in sorted(markdown_image_paths(markdown, page_path)):
            asset = assets_by_relative.get(relative)
            if asset is None:
                raise ValidationFailure(f"referenced asset is absent from manifest: {relative}")
            media_refs.append(
                {
                    "type": "image",
                    "src": asset["source_url"],
                    "caption": captions.get(relative, "Community artwork"),
                    "source_path": asset["source_path"],
                    "sha256": asset["sha256"],
                }
            )
        slug = _page_slug(member_slug, kind)
        source_path = f"{member['source_dir']}/{kind}.md"
        pages.append(
            {
                "type": "wiki_payload_v1",
                "title": titles[kind],
                "slug": slug,
                "description": f"Community-authored {kind} page for {titles['profile']}.",
                "category": "community",
                "content_md": markdown,
                # content_md is the single source of page prose. Keeping the full
                # Markdown in blocks as well doubled every queue request and made
                # large five-page bundles needlessly expensive to validate/store.
                "blocks": [{"type": "paragraph", "data": {"text": f"Community {kind} page"}}],
                "media_refs": media_refs,
                "links": navigation,
                "seo_meta": {
                    "description": f"Community-authored {kind} page for {titles['profile']}.",
                    "tags": ["community", "moonboy", member_slug, kind],
                },
                "publish_mode": "full_width_only",
                "community_authored": True,
                "canonical_status": "community_authored_non_canon",
                "owner_github_login": member["github_login"],
                "page_kind": kind,
                "source_path": source_path,
                "source_sha256": _sha256(page_path),
            }
        )

    return {
        "type": "community_wiki_bundle_v1",
        "bundle_id": f"{member_slug}@{source_ref[:12]}",
        "source": {
            "repository": SOURCE_REPOSITORY,
            "commit_sha": source_ref,
            "member_dir": member["source_dir"],
        },
        "member": {
            "github_login": member["github_login"],
            "slug": member_slug,
        },
        "review": {
            "status": "pending_brain_review",
            "queue": "existing_private_sam_wiki_queue",
            "publisher": "the-brain",
            "repair_owner": "doctor",
        },
        "pages": pages,
        "asset_manifest": assets,
    }
