#!/usr/bin/env python3
"""Handle GitHub events for the public Community Wiki source branch."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from build_community_wiki_bundle import SOURCE_REPOSITORY, build_bundle
from provision_community_wiki import provision_member
from validate_community_wiki_pr import (
    ACCOUNT_ID_RE, LOGIN_RE, ValidationFailure, load_registry, validate_submission,
)

ROOT = Path(__file__).resolve().parents[1]
URL = f"https://github.com/{SOURCE_REPOSITORY}"
BRANCH = "community-wiki"
SOURCE_REF = f"refs/heads/{BRANCH}"
REGISTRY = "community-wikis/registry.json"
QUEUE_URL = "https://api.cryptomoonboys.com/internal/sam-wiki-drafts"
CLAIM = re.compile(r"wiki-claim ([a-f0-9]{32})")
SHA = re.compile(r"[a-f0-9]{40}")


def queue(event: dict) -> int:
    token = os.environ.get("SAM_WIKI_DRAFT_TOKEN")
    if not token:
        raise ValidationFailure("SAM_WIKI_DRAFT_TOKEN is missing in the website repository")
    request = Request(QUEUE_URL, data=json.dumps(event).encode(), headers={
        "Content-Type": "application/json",
    })
    request.add_unredirected_header("X-SAM-Wiki-Draft-Token", token)
    for attempt in range(3):
        try:
            with urlopen(request, timeout=40) as response:
                return response.status
        except HTTPError as exc:
            status = exc.code
        except (URLError, TimeoutError):
            status = 503
        if status not in (429, 500, 502, 503, 504) or attempt == 2:
            return status
        time.sleep(2 ** (attempt + 1))
    raise AssertionError("request retry exhausted")


def git(repo: Path, *args: str, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(["git", "-C", str(repo), *args], check=check, capture_output=True)


def make_checkout(repo: Path) -> None:
    git(repo, "init", "-q", "-b", BRANCH)
    git(repo, "remote", "add", "origin", URL + ".git")
    git(repo, "sparse-checkout", "set", "community-wikis")
    git(repo, "config", "remote.origin.promisor", "true")
    git(repo, "config", "remote.origin.partialclonefilter", "blob:none")


def actor(issue_or_pr: dict) -> tuple[str, str]:
    who = issue_or_pr["user"]
    login, user_id = who["login"], str(who["id"])
    if who.get("type") != "User" or not LOGIN_RE.fullmatch(login) or not ACCOUNT_ID_RE.fullmatch(user_id):
        raise ValidationFailure("the event must be from a GitHub user")
    return login, user_id


def number(value: object) -> str:
    text = str(value)
    if not ACCOUNT_ID_RE.fullmatch(text):
        raise ValidationFailure("invalid GitHub event number")
    return text


def commit(value: str) -> str:
    if not SHA.fullmatch(value):
        raise ValidationFailure("invalid GitHub commit")
    return value


def seed_branch(repo: Path) -> None:
    source = repo / "community-wikis"
    source.mkdir()
    shutil.copytree(ROOT / "community-wiki-source/_template", source / "_template")
    (source / "registry.json").write_text('{"version":1,"maintainers":[],"members":[]}\n', encoding="utf-8")



def provision(repo: Path, login: str, user_id: str) -> str:
    slug = f"community-{login.lower()[:36].rstrip('-')}-{user_id}"
    make_checkout(repo)
    git(repo, "config", "user.name", "github-actions[bot]")
    git(repo, "config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com")
    git(repo, "config", "credential.helper", "")
    git(repo, "config", "--add", "credential.helper", "!gh auth git-credential")
    for attempt in range(5):
        remote = git(repo, "ls-remote", "--exit-code", "origin", SOURCE_REF, check=False)
        if remote.returncode == 2:
            # Copy a commit already in the repository. The Actions token does
            # not add or change workflow files on the source branch.
            git(repo, "fetch", "--depth=1", "--filter=blob:none", "--no-tags", "origin", "refs/heads/main")
        else:
            remote.check_returncode()
            git(repo, "fetch", "--depth=1", "--filter=blob:none", "--no-tags", "origin", SOURCE_REF)
        git(repo, "reset", "--hard", "FETCH_HEAD")
        git(repo, "clean", "-fd")
        if remote.returncode == 2:
            if (repo / REGISTRY).exists():
                raise ValidationFailure("seed the Community Wiki source branch from the enrolment release")
            seed_branch(repo)
        members = load_registry(repo / REGISTRY)["members"]
        existing = next((member for member in members if member["github_user_id"] == user_id), None)
        if existing:
            if not existing["active"] or existing["login_key"] != login.lower():
                raise ValidationFailure("this existing member entry needs moderator review")
            return existing["slug"]

        member = provision_member(repo, login, slug, login, user_id)
        git(repo, "add", "--", "community-wikis")
        validate_submission(load_registry(repo / REGISTRY), login,
                            [f"{member['source_dir']}/profile.md"], repo)
        git(repo, "commit", "-qm", f"Provision Community Wiki source for {login}")
        # A concurrent signup or source PR can advance the branch. Never force a push.
        if git(repo, "push", "origin", f"HEAD:{SOURCE_REF}", check=False).returncode == 0:
            return slug
        if attempt < 4:
            time.sleep(1 + attempt)
    raise ValidationFailure("could not advance the Community Wiki source branch; check its permissions and rerun")


def enrol(event: dict, repo: Path) -> None:
    issue = event["issue"]
    if event["action"] != "opened" or issue["title"] != "Community Wiki account link":
        raise ValidationFailure("unexpected enrolment event")
    match = CLAIM.fullmatch((issue.get("body") or "").strip())
    if not match:
        raise ValidationFailure("use the account-link issue generated by WIKICOMSBOT")
    login, user_id = actor(issue)
    issue_number = number(issue["number"])
    status = queue({
        "community_wiki_event": "verify_membership", "repository": SOURCE_REPOSITORY,
        "code": match[1], "login": login, "github_user_id": user_id, "issue": int(issue_number),
    })
    if status != 200:
        raise ValidationFailure(f"the account link was not verified (HTTP {status})")
    slug = provision(repo, login, user_id)
    body = (f"Your five Community Wiki source pages are ready. "
            f"[Open your folder]({URL}/tree/{BRANCH}/community-wikis/{slug}). "
            f"Edit from a fork and target `{BRANCH}` when opening your pull request.")
    subprocess.run(["gh", "issue", "close", issue_number, "--repo", SOURCE_REPOSITORY,
                    "--comment", body], check=True)


def github(resource: str, *args: str) -> dict:
    result = subprocess.check_output(["gh", "api", f"repos/{SOURCE_REPOSITORY}/{resource}", *args])
    return json.loads(result) if result.strip() else {}


def wait_for_image_policy(head: str) -> None:
    resource = f"actions/workflows/runtime-image-policy.yml/runs?head_sha={head}&event=pull_request&per_page=1"
    deadline = time.monotonic() + 420
    approved_run = None
    while time.monotonic() < deadline:
        runs = github(resource)["workflow_runs"]
        if runs and runs[0]["head_sha"] == head and runs[0]["event"] == "pull_request":
            run = runs[0]
            if run["status"] == "action_required" or run["conclusion"] == "action_required":
                # A verified, scoped member PR may run this one required check.
                # Approval here starts CI and never substitutes for its result.
                run_id = number(run["id"])
                if approved_run != run_id:
                    github(f"actions/runs/{run_id}/approve", "--method", "POST")
                    approved_run = run_id
            elif run["status"] == "completed":
                if run["conclusion"] == "success":
                    return
                raise ValidationFailure("the required Runtime Image Policy check did not pass")
        time.sleep(10)
    raise ValidationFailure("the required Runtime Image Policy check has not completed; rerun after it passes")


def review(event: dict, repo: Path, *, validate_only: bool = False) -> None:
    pr = event["pull_request"]
    if pr["base"]["ref"] != BRANCH or pr["base"]["repo"]["full_name"] != SOURCE_REPOSITORY:
        raise ValidationFailure("unexpected Community Wiki target")
    login, user_id = actor(pr)
    pr_number = number(pr["number"])
    head = commit(pr["head"]["sha"])
    if not validate_only:
        # A rerun can arrive after the workflow's own merge succeeded. Refuse
        # to replace the triggering revision with a later unvalidated head.
        current = github(f"pulls/{pr_number}")
        if current["head"]["sha"] != head:
            return
        if current["draft"] or (current["state"] != "open" and not current["merged"]):
            return
        pr = current
    merged = not validate_only and pr["merged"] is True
    make_checkout(repo)
    git(repo, "fetch", "--filter=blob:none", "--no-tags", "origin", SOURCE_REF)
    source_head = git(repo, "rev-parse", "FETCH_HEAD").stdout.decode().strip()
    git(repo, "checkout", "-q", "--detach", source_head)
    registry = load_registry(repo / REGISTRY)
    member = next((item for item in registry["members"] if item["github_user_id"] == user_id), None)
    if not member or not member["active"] or member["login_key"] != login.lower():
        raise ValidationFailure("the PR author is not an active member of this Wiki")

    base = source_head
    git(repo, "fetch", "--filter=blob:none", "--no-tags", "origin", f"refs/pull/{pr_number}/head")
    if merged:
        merged_sha = commit(pr["merge_commit_sha"])
        git(repo, "merge-base", "--is-ancestor", merged_sha, source_head)
        base = git(repo, "rev-parse", f"{merged_sha}^1").stdout.decode().strip()
    fork_point = git(repo, "merge-base", base, head).stdout.decode().strip()
    paths = git(repo, "diff", "--no-renames", "--name-only", "-z", fork_point, head).stdout
    changed_paths = [p.decode("utf-8") for p in paths.split(b"\0") if p]
    if not changed_paths:
        raise ValidationFailure("there are no member page or asset edits")
    git(repo, "checkout", "-q", "--detach", head)
    validate_submission(registry, login, changed_paths, repo, enforce_git_modes=True, base_ref=fork_point)
    print(f"Validated Community Wiki PR #{pr_number} at {head}.")

    if validate_only:
        return
    if not merged:
        status = queue({
            "community_wiki_event": "announce_pr", "repository": SOURCE_REPOSITORY,
            "pr": int(pr_number), "sha": head, "login": login,
        })
        if status != 200:
            print(f"Telegram submission notice unavailable (HTTP {status}).")
        wait_for_image_policy(head)
        latest = github(f"pulls/{pr_number}")
        if latest["head"]["sha"] != head or latest["draft"] or latest["state"] != "open":
            return
        if latest["base"]["sha"] != source_head:
            raise ValidationFailure("the Wiki source branch changed during validation; rerun against its current revision")
        result = github(f"pulls/{pr_number}/merge", "--method", "PUT", "-f", f"sha={head}", "-f", "merge_method=squash")
        if not result.get("merged"):
            raise ValidationFailure("GitHub did not merge the validated source PR")
        merged_sha = commit(result["sha"])
        git(repo, "fetch", "--filter=blob:none", "--no-tags", "origin", SOURCE_REF)
        git(repo, "merge-base", "--is-ancestor", merged_sha, "FETCH_HEAD")

    # GitHub suppresses the closed event from GITHUB_TOKEN merges.
    # Perform the idempotent handoff in this run as well.
    git(repo, "checkout", "-q", "--detach", merged_sha)
    bundle = build_bundle(repo, member["slug"], merged_sha, enforce_git_modes=True)
    website_base = commit(git(ROOT, "rev-parse", "HEAD").stdout.decode().strip())
    status = queue({"payload": bundle, "base_sha": website_base})
    if status not in (200, 201, 202):
        raise ValidationFailure(f"could not queue the merged Community Wiki bundle (HTTP {status})")
    status = queue({
        "community_wiki_event": "announce_merged_pr", "repository": SOURCE_REPOSITORY,
        "pr": int(pr_number), "sha": head, "login": login,
    })
    if status != 200:
        raise ValidationFailure(f"the Telegram completion notice could not be sent (HTTP {status})")


if __name__ == "__main__":
    try:
        mode, = sys.argv[1:]
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8"))
        if mode == "validate":
            pr_number = number(os.environ["WIKI_PR_NUMBER"])
            event = {**event, "pull_request": github(f"pulls/{pr_number}"), "action": "validate"}
        if event["repository"]["full_name"] != SOURCE_REPOSITORY:
            raise ValidationFailure("unexpected GitHub repository")
        with tempfile.TemporaryDirectory(prefix="community-wiki-") as source:
            if mode == "enrol":
                enrol(event, Path(source))
            elif mode in {"review", "validate"}:
                review(event, Path(source), validate_only=mode == "validate")
            else:
                raise ValidationFailure("unknown Community Wiki event mode")
    except (KeyError, ValueError, OSError, subprocess.CalledProcessError) as exc:
        sys.exit(f"Community Wiki event failed: {exc}")
