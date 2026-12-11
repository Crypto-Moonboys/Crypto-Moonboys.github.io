#!/usr/bin/env python3
"""Provision one verified GitHub member's fixed Community Wiki source folder."""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from scripts.validate_community_wiki_pr import (  # noqa: E402
    ACCOUNT_ID_RE,
    LOGIN_RE,
    REQUIRED_PAGES,
    SLUG_RE,
    ValidationFailure,
    load_registry,
)


def _validate_display_name(value: str) -> str:
    value = value.strip()
    if not value or len(value) > 80 or any(char in value for char in "\r\n\0<>"):
        raise ValidationFailure("display name must be 1-80 plain-text characters")
    return value


def provision_member(
    repo_root: Path,
    github_login: str,
    slug: str,
    display_name: str,
    github_user_id: str,
) -> dict:
    repo_root = repo_root.resolve()
    if not LOGIN_RE.fullmatch(github_login or ""):
        raise ValidationFailure("invalid GitHub login")
    if not ACCOUNT_ID_RE.fullmatch(github_user_id):
        raise ValidationFailure("invalid GitHub account ID")
    if not SLUG_RE.fullmatch(slug or ""):
        raise ValidationFailure("invalid member slug")
    display_name = _validate_display_name(display_name)

    community_root = repo_root / "community-wikis"
    template_root = community_root / "_template"
    registry_path = community_root / "registry.json"
    clean_registry = load_registry(registry_path)
    if github_login.lower() in {
        *clean_registry["maintainers"],
        *(member["login_key"] for member in clean_registry["members"]),
    }:
        raise ValidationFailure(f"GitHub login is already registered: {github_login}")
    if any(member["slug"] == slug for member in clean_registry["members"]):
        raise ValidationFailure(f"member slug is already registered: {slug}")

    target_dir = community_root / slug
    if target_dir.exists() or target_dir.is_symlink():
        raise ValidationFailure(f"member source folder already exists: {target_dir}")
    template_pages = {path.name for path in template_root.glob("*.md") if path.is_file()}
    if template_pages != REQUIRED_PAGES:
        raise ValidationFailure("Community Wiki template does not contain exactly five pages")

    raw_registry = json.loads(registry_path.read_text(encoding="utf-8"))
    raw_registry["members"].append(
        {
            "github_login": github_login,
            "github_user_id": github_user_id,
            "slug": slug,
            "source_dir": f"community-wikis/{slug}",
            "active": True,
        }
    )
    raw_registry["members"].sort(key=lambda item: item["slug"])

    with tempfile.TemporaryDirectory(prefix=".provision-", dir=community_root) as temp:
        staging_root = Path(temp)
        staged_member = staging_root / slug
        staged_member.mkdir()
        for page in sorted(REQUIRED_PAGES):
            content = (template_root / page).read_text(encoding="utf-8")
            if page == "profile.md":
                first, separator, rest = content.partition("\n")
                if not separator or not first.startswith("# "):
                    raise ValidationFailure("profile template must begin with one level-one heading")
                content = f"# {display_name}\n{rest}"
            (staged_member / page).write_text(content, encoding="utf-8")

        staged_registry = staging_root / "registry.json"
        staged_registry.write_text(
            json.dumps(raw_registry, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        load_registry(staged_registry)

        staged_member.replace(target_dir)
        try:
            os.replace(staged_registry, registry_path)
        except Exception:
            shutil.rmtree(target_dir)
            raise

    return {
        "github_login": github_login,
        "slug": slug,
        "source_dir": f"community-wikis/{slug}",
        "display_name": display_name,
        "pages": sorted(REQUIRED_PAGES),
    }
