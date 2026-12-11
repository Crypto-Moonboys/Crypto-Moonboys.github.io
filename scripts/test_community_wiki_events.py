import tempfile
import unittest
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import Mock, patch

import community_wiki_events as wiki
from validate_community_wiki_pr import REQUIRED_PAGES, validate_submission


class WikiMascotValidationTest(unittest.TestCase):
    def test_mascot_must_reference_an_existing_local_runtime_image(self):
        member_dir = "community-wikis/wikiartist"
        registry = {
            "maintainers": [],
            "members": [{"login_key": "wikiartist", "active": True, "source_dir": member_dir}],
        }
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / member_dir).mkdir(parents=True)
            for name in REQUIRED_PAGES:
                (root / member_dir / name).write_text("# My Wiki page\n\nPublished prose.\n", encoding="utf-8")
            profile = root / member_dir / "profile.md"
            for target, error in [
                ("https://example.com/mascot.webp", "Wiki mascot must use an approved"),
                ("assets/missing-runtime.webp", "referenced image asset is missing"),
            ]:
                profile.write_text(f"# My Wiki page\n\nWiki assistant: sparky\nWiki mascot: {target}\n", encoding="utf-8")
                with self.assertRaisesRegex(wiki.ValidationFailure, error):
                    validate_submission(registry, "WikiArtist", [f"{member_dir}/profile.md"], root)


class AutomaticWikiPublicationTest(unittest.TestCase):
    head = "a" * 40
    base = "b" * 40
    merged = "c" * 40

    def review(self, image_result=None):
        pr = {
            "number": 9, "draft": False, "state": "open", "merged": False,
            "user": {"type": "User", "login": "WikiArtist", "id": 123},
            "head": {"sha": self.head},
            "base": {"ref": wiki.BRANCH, "sha": self.base, "repo": {"full_name": wiki.SOURCE_REPOSITORY}},
        }
        member = {"github_user_id": "123", "login_key": "wikiartist", "active": True, "slug": "wikiartist"}
        git = Mock(side_effect=[
            CompletedProcess([], 0), CompletedProcess([], 0, stdout=self.base.encode()), CompletedProcess([], 0),
            CompletedProcess([], 0), CompletedProcess([], 0, stdout=self.base.encode()),
            CompletedProcess([], 0, stdout=b"community-wikis/wikiartist/profile.md\0"), CompletedProcess([], 0),
            CompletedProcess([], 0), CompletedProcess([], 0), CompletedProcess([], 0),
            CompletedProcess([], 0, stdout=self.base.encode()),
        ])
        github = Mock(side_effect=[pr, pr, {"merged": True, "sha": self.merged}])
        queue = Mock(return_value=200)
        with (
            tempfile.TemporaryDirectory() as folder,
            patch.object(wiki, "make_checkout"),
            patch.object(wiki, "git", git),
            patch.object(wiki, "load_registry", return_value={"members": [member]}),
            patch.object(wiki, "validate_submission") as validate,
            patch.object(wiki, "wait_for_image_policy", side_effect=image_result) as check,
            patch.object(wiki, "github", github),
            patch.object(wiki, "queue", queue),
            patch.object(wiki, "build_bundle", return_value={"staged": True}) as bundle,
        ):
            event = {"action": "opened", "pull_request": pr}
            if image_result:
                with self.assertRaises(wiki.ValidationFailure):
                    wiki.review(event, Path(folder))
                self.assertEqual(github.call_count, 1)
                bundle.assert_not_called()
                return
            wiki.review(event, Path(folder))
            validate.assert_called_once()
            check.assert_called_once_with(self.head)
            github.assert_called_with("pulls/9/merge", "--method", "PUT",
                                      "-f", f"sha={self.head}", "-f", "merge_method=squash")
            bundle.assert_called_once_with(Path(folder), member["slug"], self.merged, enforce_git_modes=True)
            self.assertEqual(queue.call_args_list[1].args[0], {"payload": {"staged": True}, "base_sha": self.base})
            self.assertEqual(queue.call_args_list[2].args[0]["community_wiki_event"], "announce_merged_pr")

    def test_checked_member_pr_merges_and_hands_off_in_the_same_workflow(self):
        self.review()

    def test_failed_image_policy_blocks_merge_and_publication(self):
        self.review(wiki.ValidationFailure("failed check"))


    def test_approval_gated_fork_runs_the_exact_check_and_still_requires_success(self):
        run = {"id": 42, "head_sha": self.head, "event": "pull_request",
               "status": "completed", "conclusion": "action_required"}
        with (
            patch.object(wiki, "github", side_effect=[
                {"workflow_runs": [run]}, {},
                {"workflow_runs": [run]},
                {"workflow_runs": [dict(run, conclusion="failure")]},
            ]) as github,
            patch.object(wiki.time, "sleep"),
        ):
            with self.assertRaisesRegex(wiki.ValidationFailure, "did not pass"):
                wiki.wait_for_image_policy(self.head)
            approvals = [call.args for call in github.call_args_list if len(call.args) > 1]
            self.assertEqual(approvals, [("actions/runs/42/approve", "--method", "POST")])
