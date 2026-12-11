#!/usr/bin/env python3
"""Fail-closed validation for Community Wiki pull requests."""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path, PurePosixPath


REQUIRED_PAGES = {
    "profile.md",
    "timeline.md",
    "world.md",
    "gallery.md",
    "sources.md",
}
ALLOWED_ASSET_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}
MAX_PAGE_BYTES = 64 * 1024
MAX_ASSET_BYTES = 8 * 1024 * 1024
MAX_ASSET_COUNT = 30
MAX_TOTAL_ASSET_BYTES = 40 * 1024 * 1024
LOGIN_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$")
ACCOUNT_ID_RE = re.compile(r"[1-9][0-9]{0,15}")
SLUG_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$")
RAW_HTML_RE = re.compile(r"<\s*/?\s*[A-Za-z!][^>]*>")
DANGEROUS_SCHEME_RE = re.compile(
    r"(?:\]\(\s*|^\s*\[[^\]]+\]:\s*)(?:javascript|data|vbscript)\s*:",
    re.IGNORECASE | re.MULTILINE,
)
MARKDOWN_IMAGE_RE = re.compile(
    r"!\[[^\]\r\n]*\]\(\s*(?:<([^>\r\n]+)>|([^\s)]+))(?:\s+[^)]*)?\)",
    re.MULTILINE,
)
ASSET_NAME_RE = re.compile(
    r"^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,126}[A-Za-z0-9])?\.(?:png|jpe?g|webp)$",
    re.IGNORECASE,
)


class ValidationFailure(ValueError):
    pass


def _normalise_repo_path(value: str) -> str:
    if not value or "\\" in value:
        raise ValidationFailure(f"invalid repository path: {value!r}")
    path = PurePosixPath(value)
    if path.is_absolute() or any(part in {"", ".", ".."} for part in path.parts):
        raise ValidationFailure(f"invalid repository path: {value!r}")
    return path.as_posix()


def load_registry(path: Path) -> dict:
    try:
        registry = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValidationFailure(f"registry is unavailable or invalid: {exc}") from exc

    if registry.get("version") != 1:
        raise ValidationFailure("registry version must be 1")

    maintainers = registry.get("maintainers")
    members = registry.get("members")
    if not isinstance(maintainers, list) or not isinstance(members, list):
        raise ValidationFailure("registry maintainers and members must be arrays")

    seen_logins: set[str] = set()
    seen_account_ids: set[str] = set()
    seen_slugs: set[str] = set()
    seen_dirs: set[str] = set()
    clean_maintainers: list[str] = []
    for value in maintainers:
        if not isinstance(value, str) or not LOGIN_RE.fullmatch(value):
            raise ValidationFailure(f"invalid maintainer GitHub login: {value!r}")
        login = value.lower()
        if login in seen_logins:
            raise ValidationFailure(f"duplicate GitHub login: {value}")
        seen_logins.add(login)
        clean_maintainers.append(login)

    clean_members: list[dict] = []
    for index, member in enumerate(members):
        if not isinstance(member, dict):
            raise ValidationFailure(f"member {index} must be an object")
        login = member.get("github_login")
        slug = member.get("slug")
        source_dir = member.get("source_dir")
        active = member.get("active")
        account_id = member.get("github_user_id")
        if not isinstance(login, str) or not LOGIN_RE.fullmatch(login):
            raise ValidationFailure(f"member {index} has an invalid GitHub login")
        if not isinstance(account_id, str) or not ACCOUNT_ID_RE.fullmatch(account_id) or account_id in seen_account_ids:
            raise ValidationFailure(f"member {index} has an invalid or duplicate GitHub account ID")
        if not isinstance(slug, str) or not SLUG_RE.fullmatch(slug):
            raise ValidationFailure(f"member {index} has an invalid slug")
        expected_dir = f"community-wikis/{slug}"
        if source_dir != expected_dir:
            raise ValidationFailure(
                f"member {index} source_dir must be {expected_dir!r}"
            )
        if not isinstance(active, bool):
            raise ValidationFailure(f"member {index} active must be boolean")

        folded = login.lower()
        if folded in seen_logins:
            raise ValidationFailure(f"duplicate GitHub login: {login}")
        if slug in seen_slugs or source_dir in seen_dirs:
            raise ValidationFailure(f"duplicate community member slug or directory: {slug}")
        seen_logins.add(folded)
        seen_account_ids.add(account_id)
        seen_slugs.add(slug)
        seen_dirs.add(source_dir)
        clean_members.append(
            {
                "github_login": login,
                "login_key": folded,
                "github_user_id": account_id,
                "slug": slug,
                "source_dir": source_dir,
                "active": active,
            }
        )

    return {
        "maintainers": clean_maintainers,
        "members": clean_members,
    }


def _read_markdown(path: Path) -> str:
    if path.is_symlink() or not path.is_file():
        raise ValidationFailure(f"required page is not a regular file: {path}")
    size = path.stat().st_size
    if size > MAX_PAGE_BYTES:
        raise ValidationFailure(f"page exceeds {MAX_PAGE_BYTES} bytes: {path}")
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise ValidationFailure(f"page is not valid UTF-8: {path}") from exc
    if "\x00" in text:
        raise ValidationFailure(f"page contains a NUL byte: {path}")
    if RAW_HTML_RE.search(text):
        raise ValidationFailure(f"raw HTML is not allowed: {path}")
    if DANGEROUS_SCHEME_RE.search(text):
        raise ValidationFailure(f"dangerous link or image scheme: {path}")
    headings = [line for line in text.splitlines() if line.startswith("# ")]
    if len(headings) != 1:
        raise ValidationFailure(f"page must contain exactly one level-one heading: {path}")
    return text


def markdown_image_paths(text: str, page: Path | str = "page") -> set[str]:
    """Return safe member-local image paths referenced by Markdown."""
    visible_lines: list[str] = []
    fence: tuple[str, int] | None = None
    for line in text.splitlines(keepends=True):
        stripped = line.lstrip()
        marker = stripped[0] if stripped else ""
        run = len(stripped) - len(stripped.lstrip(marker)) if marker in {"`", "~"} else 0
        if fence is None and run >= 3:
            fence = (marker, run)
            visible_lines.append("\n" if line.endswith("\n") else "")
            continue
        if fence is not None:
            if marker == fence[0] and run >= fence[1]:
                fence = None
            visible_lines.append("\n" if line.endswith("\n") else "")
            continue
        visible_lines.append(line)
    visible_text = "".join(visible_lines)
    references: set[str] = set()
    for match in MARKDOWN_IMAGE_RE.finditer(visible_text):
        destination = (match.group(1) or match.group(2) or "").strip()
        if (
            not destination.startswith("assets/")
            or "\\" in destination
            or "?" in destination
            or "#" in destination
        ):
            raise ValidationFailure(
                f"Markdown images must use a local assets/<filename> path: {page}"
            )
        relative = PurePosixPath(destination)
        if (
            len(relative.parts) != 2
            or relative.parts[0] != "assets"
            or not ASSET_NAME_RE.fullmatch(relative.parts[1])
        ):
            raise ValidationFailure(
                f"Markdown image path is not an allowed asset filename: {destination}"
            )
        references.add(destination)
    return references


def _validate_assets(member_dir: Path) -> None:
    assets_dir = member_dir / "assets"
    if not assets_dir.exists():
        return
    if assets_dir.is_symlink() or not assets_dir.is_dir():
        raise ValidationFailure(f"assets path is not a regular directory: {assets_dir}")

    count = 0
    total = 0
    for path in sorted(assets_dir.rglob("*")):
        if path.is_dir() and not path.is_symlink():
            continue
        if path.is_symlink() or not path.is_file():
            raise ValidationFailure(f"asset is not a regular file: {path}")
        relative = path.relative_to(assets_dir)
        if len(relative.parts) != 1 or path.name.startswith("."):
            raise ValidationFailure(f"nested or hidden asset is not allowed: {path}")
        if path.suffix.lower() not in ALLOWED_ASSET_SUFFIXES:
            raise ValidationFailure(f"unsupported asset type: {path}")
        if not ASSET_NAME_RE.fullmatch(path.name):
            raise ValidationFailure(f"asset filename is not allowed: {path}")
        size = path.stat().st_size
        if size == 0:
            raise ValidationFailure(f"asset is empty: {path}")
        if size > MAX_ASSET_BYTES:
            raise ValidationFailure(f"asset exceeds {MAX_ASSET_BYTES} bytes: {path}")
        count += 1
        total += size
    if count > MAX_ASSET_COUNT:
        raise ValidationFailure(f"asset count exceeds {MAX_ASSET_COUNT}")
    if total > MAX_TOTAL_ASSET_BYTES:
        raise ValidationFailure(
            f"total asset size exceeds {MAX_TOTAL_ASSET_BYTES} bytes"
        )


def _validate_git_modes(repo_root: Path, source_dir: str) -> None:
    result = subprocess.run(
        ["git", "-C", str(repo_root), "ls-tree", "-r", "-z", "HEAD", "--", source_dir],
        check=False,
        capture_output=True,
    )
    if result.returncode != 0:
        raise ValidationFailure("could not inspect candidate Git object modes")
    for record in result.stdout.split(b"\0"):
        if not record:
            continue
        try:
            metadata, raw_path = record.split(b"\t", 1)
            mode = metadata.split(b" ", 1)[0].decode("ascii")
            path = raw_path.decode("utf-8")
        except (ValueError, UnicodeDecodeError) as exc:
            raise ValidationFailure("candidate Git tree contains an invalid entry") from exc
        if mode != "100644":
            raise ValidationFailure(f"non-regular Git object mode {mode}: {path}")


def validate_submission(
    registry: dict,
    author: str,
    changed_paths: list[str],
    repo_root: Path,
    *,
    enforce_git_modes: bool = False,
) -> None:
    if not LOGIN_RE.fullmatch(author or ""):
        raise ValidationFailure("pull request author is not a valid GitHub login")
    author_key = author.lower()
    if author_key in registry["maintainers"]:
        return

    member = next(
        (item for item in registry["members"] if item["login_key"] == author_key),
        None,
    )
    if member is None:
        raise ValidationFailure(f"GitHub user {author!r} is not registered")
    if not member["active"]:
        raise ValidationFailure(f"GitHub user {author!r} is suspended")

    source_dir = member["source_dir"]
    prefix = source_dir + "/"
    for path in changed_paths:
        if not path.startswith(prefix):
            raise ValidationFailure(f"changed path is outside the assigned folder: {path}")
        relative = path[len(prefix) :]
        if relative in REQUIRED_PAGES:
            continue
        if relative.startswith("assets/") and len(PurePosixPath(relative).parts) == 2:
            continue
        raise ValidationFailure(f"changed path is not an allowed page or asset: {path}")

    member_dir = repo_root / source_dir
    if member_dir.is_symlink() or not member_dir.is_dir():
        raise ValidationFailure(f"assigned member folder is missing: {source_dir}")
    referenced_assets: set[str] = set()
    for page in sorted(REQUIRED_PAGES):
        page_path = member_dir / page
        referenced_assets.update(markdown_image_paths(_read_markdown(page_path), page_path))
    _validate_assets(member_dir)
    for relative in sorted(referenced_assets):
        asset = member_dir / relative
        if asset.is_symlink() or not asset.is_file():
            raise ValidationFailure(f"referenced image asset is missing: {relative}")
    if enforce_git_modes:
        _validate_git_modes(repo_root, source_dir)


