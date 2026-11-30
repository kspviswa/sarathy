from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

from sarathy.channels.dashboard.server import (
    _parse_answer_artifacts,
    _parse_consult_question,
    _parse_consult_timeline_job,
)

WORKSPACE = Path("/home/kspviswa/.sarathy/workspace")


def _load_script(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


create = _load_script("consult_create_193", WORKSPACE / "scripts" / "consult_create.py")
followup = _load_script("consult_followup_193", WORKSPACE / "scripts" / "consult_followup.py")

TEMPLATE = (WORKSPACE / "personas" / "_case_template" / "case.md").read_text(encoding="utf-8")


def test_slugify_case_id_is_collision_safe_source_material():
    assert create.slugify_case_id("  What happens in 2027?  ") == "what-happens-in-2027"
    assert create.slugify_case_id("a" * 80).endswith("a")
    assert len(create.slugify_case_id("a" * 80)) == 48
    assert create.slugify_case_id("!!!") == "consult"



def test_unique_case_dir_appends_suffixes(tmp_path: Path):
    persona_dir = tmp_path / "wealth-manager"
    case_dir = persona_dir / "cases" / "cra-rule"
    case_dir.mkdir(parents=True)
    assert create.unique_case_dir(persona_dir, "cra-rule")[0] == "cra-rule-2"
    case_dir.with_name("cra-rule-2").mkdir()
    assert create.unique_case_dir(persona_dir, "cra-rule")[0] == "cra-rule-3"


def test_render_case_md_keeps_question_verbatim_and_timeline_job():
    question = "Does CRA's $10,000 *rule* apply? (and what about \nIndia?)"
    text = create.render_case_md(
        TEMPLATE,
        case_id="cra-rule",
        persona="wealth-manager",
        question=question,
        jurisdictions="CA, IN",
        job_id=4142,
        today="2026-11-29",
    )
    assert text.count(question) >= 2
    assert "## The question\n\n" + question in text
    assert "| 2026-11-29 | case opened; consult dispatched | 4142 | — |" in text
    assert "jurisdictions: [CA, IN]" in text


def test_followup_helpers_are_strict():
    # Follow-ups always dispatch a new job — no local-model triage.
    assert not hasattr(followup, "parse_triage")
    assert not hasattr(followup, "local_provider")

    assert followup.parse_case_key("consult:cross-border-tax/2027-departure") == (
        "cross-border-tax",
        "2027-departure",
    )
    for bad in ("chat:123", "consult:", "consult:a/b/c", "consult:../x"):
        with pytest.raises(ValueError):
            followup.parse_case_key(bad)

    case_md = (
        "## Timeline\n\n| Date | Event | Job | Artifact |\n"
        "|---|---|---|---|\n"
        "| 2026-11-29 | opened | 4142 | — |\n"
        "| 2026-11-30 | follow-up | #5151 | jobs/consult/4142/out/artifact.md |\n"
    )
    assert followup.parse_previous_job(case_md) == 5151


def test_server_helpers_parse_question_timeline_and_manifest(tmp_path: Path):
    case = tmp_path / "case.md"
    case.write_text(
        "# Case — x\n\n## The question\n\nWhat *exactly* happened?\n\n"
        "## Timeline\n\n| Date | Event | Job | Artifact |\n"
        "|---|---|---|---|\n"
        "| 2026-11-29 | opened | 4142 | — |\n"
        "| 2026-11-30 | follow-up | #5151 | — |\n",
        encoding="utf-8",
    )
    assert _parse_consult_question(case) == "What *exactly* happened?"
    assert _parse_consult_timeline_job(case) == 5151

    answer = tmp_path / "answer.md"
    answer.write_text(
        "---\n"
        "case: x\n"
        "artifacts:\n"
        '  - kind: agent # produced\n    label: "Research"\n'
        "    path: jobs/consult/5151/out/artifact.md\n"
        "  - kind: sources\n"
        "    label: Sources\n"
        "    path: sources.jsonl\n"
        "  - kind: broken\n"
        "    label: No path\n"
        "---\n\n# Answer\n",
        encoding="utf-8",
    )
    assert _parse_answer_artifacts(answer) == [
        {
            "kind": "agent",
            "label": "Research",
            "path": "jobs/consult/5151/out/artifact.md",
        },
        {"kind": "sources", "label": "Sources", "path": "sources.jsonl"},
    ]

    answer.write_text("# no front matter\n", encoding="utf-8")
    assert _parse_answer_artifacts(answer) == []


def test_answer_template_manifest_is_json_shaped():
    template = (WORKSPACE / "jobs" / "consult" / "answer_template.md").read_text(
        encoding="utf-8"
    )
    assert "artifacts:" in template
    for kind in ("agent", "synthesized", "sources"):
        assert f"kind: {kind}" in template
    assert "`jobs/`" in template
    assert "advice/..." in template


def test_create_consult_uses_the_supplied_workspace(tmp_path: Path, monkeypatch):
    workspace = tmp_path / "ws"
    persona_dir = workspace / "personas" / "wealth-manager"
    persona_dir.mkdir(parents=True)
    (persona_dir / "PERSONA.md").write_text("# Wealth Manager\n", encoding="utf-8")
    template_dir = workspace / "personas" / "_case_template"
    template_dir.mkdir(parents=True)
    (template_dir / "case.md").write_text(TEMPLATE, encoding="utf-8")

    calls = {}

    def fake_create_job_id(title, spec, meta, *, workspace=None, source_session="dashboard:console"):
        calls["job_workspace"] = workspace
        calls["source_session"] = source_session
        return 77

    def fake_build_sandbox(**kwargs):
        calls["sandbox_workspace"] = kwargs["workspace"]
        sandbox = workspace / "jobs" / "consult" / "77"
        return sandbox, sandbox / "spec.md"

    def fake_jobctl(*args, **kwargs):
        calls["jobctl"] = args
        return ""

    monkeypatch.setattr(create, "create_job_id", fake_create_job_id)
    monkeypatch.setattr(create, "build_sandbox", fake_build_sandbox)
    monkeypatch.setattr(create, "jobctl", fake_jobctl)
    monkeypatch.setenv("SARATHY_CONSULT_NO_LAUNCH", "1")

    result = create.create_consult(
        persona="wealth-manager",
        question="Test question?",
        jurisdictions=["CA"],
        workspace=workspace,
    )

    assert result["jobId"] == 77
    assert result["key"] == "consult:wealth-manager/test-question"
    assert calls["job_workspace"] == workspace
    assert calls["sandbox_workspace"] == workspace
    assert calls["jobctl"][0] == "update"
    # The consult key is the origin session so the backend channel wakes Sarathy
    # in the case thread when the job finishes.
    assert calls["source_session"] == "consult:wealth-manager/test-question"
    assert (persona_dir / "cases" / "test-question" / "case.md").is_file()


def test_answer_assembler_reapplies_facts(tmp_path):
    answer = _load_script("consult_answer_193", WORKSPACE / "scripts" / "consult_answer.py")
    case_dir = tmp_path / "personas" / "wealth-manager" / "cases" / "test-case"
    case_dir.mkdir(parents=True)
    (case_dir / "case.md").write_text(
        "# Case\n\n## The question\n\nHow should Viswa fund a Nilgiris home?\n\n"
        "## Timeline\n\n| Date | Event | Job | Artifact |\n|---|---|---|---|\n"
        "| 2026-11-30 | dispatched | 7 | — |\n",
        encoding="utf-8",
    )
    (case_dir / "facts.md").write_text(
        "# Facts\n\n## Established\n\n| Fact | Value | Source | As of |\n|---|---|---|---|\n"
        "| Budget | ~INR 1.5 Cr | Viswa | 2026-11-30 |\n",
        encoding="utf-8",
    )
    sandbox = tmp_path / "jobs" / "consult" / "7" / "out"
    sandbox.mkdir(parents=True)
    (sandbox / "artifact.md").write_text(
        "# Plan\n\n## Position\n\nHold the corpus.\n\n## Open questions\n\nLand class.\n",
        encoding="utf-8",
    )
    path, text, job_id = answer.build_answer(
        key="consult:wealth-manager/test-case", job=7, workspace=tmp_path
    )
    assert job_id == 7
    assert "~INR 1.5 Cr" in text          # personal fact re-applied
    assert "Hold the corpus." in text     # public research carried over
    assert "What this means for you" in text
    assert path.name == "answer.md"

def _make_workspace(tmp_path: Path) -> Path:
    workspace = tmp_path / "ws"
    persona_dir = workspace / "personas" / "wealth-manager"
    persona_dir.mkdir(parents=True)
    (persona_dir / "PERSONA.md").write_text("# Wealth Manager\n", encoding="utf-8")
    import shutil as _shutil

    _shutil.copytree(WORKSPACE / "personas" / "_case_template", workspace / "personas" / "_case_template")
    return workspace


def test_public_question_goes_to_spec_and_raw_stays_in_case(tmp_path: Path, monkeypatch):
    workspace = _make_workspace(tmp_path)
    captured: dict = {}

    def fake_create_job_id(title, spec, meta, *, workspace=None, source_session="dashboard:console"):
        captured["title"] = title
        captured["source_session"] = source_session
        return 88

    def fake_build_sandbox(**kwargs):
        captured["question"] = kwargs["question"]
        sandbox = workspace / "jobs" / "consult" / "88"
        sandbox.mkdir(parents=True, exist_ok=True)
        return sandbox, sandbox / "spec.md"

    monkeypatch.setattr(create, "create_job_id", fake_create_job_id)
    monkeypatch.setattr(create, "build_sandbox", fake_build_sandbox)
    monkeypatch.setattr(create, "jobctl", lambda *a, **k: "")
    monkeypatch.setenv("SARATHY_CONSULT_NO_LAUNCH", "1")

    raw = "How should Viswa buy a Nilgiris home near Ambattur with 1.5Cr?"
    public = "How should a cross-border buyer fund a second home in a hill district?"
    result = create.create_consult(
        persona="wealth-manager",
        question=raw,
        public_question=public,
        jurisdictions=["CA"],
        workspace=workspace,
    )

    # The spec — what the free model reads — carries only the public restatement.
    assert captured["question"] == public
    assert "Viswa" not in captured["question"]
    assert "1.5Cr" not in captured["question"]
    # The job title is built from the public text.
    assert "Viswa" not in captured["title"]
    # The raw question stays in the private case file.
    case_md = (
        workspace / "personas" / "wealth-manager" / "cases" / result["caseId"] / "case.md"
    ).read_text(encoding="utf-8")
    assert "Viswa" in case_md and "1.5Cr" in case_md
    assert captured["source_session"] == result["key"]


def test_open_case_then_dispatch_into_existing_case(tmp_path: Path, monkeypatch):
    workspace = _make_workspace(tmp_path)
    captured: dict = {}

    def fake_create_job_id(title, spec, meta, *, workspace=None, source_session="dashboard:console"):
        captured["source_session"] = source_session
        return 99

    def fake_build_sandbox(**kwargs):
        captured["question"] = kwargs["question"]
        sandbox = workspace / "jobs" / "consult" / "99"
        sandbox.mkdir(parents=True, exist_ok=True)
        return sandbox, sandbox / "spec.md"

    monkeypatch.setattr(create, "create_job_id", fake_create_job_id)
    monkeypatch.setattr(create, "build_sandbox", fake_build_sandbox)
    monkeypatch.setattr(create, "jobctl", lambda *a, **k: "")
    monkeypatch.setenv("SARATHY_CONSULT_NO_LAUNCH", "1")

    opened = create.open_case(
        persona="wealth-manager",
        question="Raw private question with Viswa and 1.5Cr?",
        jurisdictions=["CA"],
        workspace=workspace,
    )
    assert opened["needsAuthoring"] is True
    case_dir = workspace / "personas" / "wealth-manager" / "cases" / opened["caseId"]
    assert (case_dir / "case.md").is_file()

    result = create.create_consult(
        persona="wealth-manager",
        question="Raw private question with Viswa and 1.5Cr?",
        public_question="A public restatement with no identifiers.",
        jurisdictions=["CA"],
        workspace=workspace,
        case_key=opened["key"],
    )
    assert result["key"] == opened["key"]
    assert result["caseId"] == opened["caseId"]
    assert captured["question"] == "A public restatement with no identifiers."
    # The existing case file is appended to, not rewritten.
    case_md = (case_dir / "case.md").read_text(encoding="utf-8")
    assert "Raw private question with Viswa and 1.5Cr?" in case_md
    assert "consult dispatched" in case_md
