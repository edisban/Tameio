import json
from datetime import date, timedelta
from types import SimpleNamespace
from typing import Any
from uuid import UUID

import numpy as np
import pytest

from assistant import agent, groq_agent, sample
from assistant.evals import AGENT, Case, hit_rate, judge, section_rate
from assistant.knowledge import FastEmbedder, KnowledgeBase, passages
from assistant.tools import (
    SPECS,
    account_overview,
    cash_flow_by_month,
    documents_overview,
    expense_book,
    loan_status,
    runner,
    search_movements,
)

TODAY = date(2026, 11, 28)
JACKS = UUID(sample.JACKS_CAFE)


@pytest.fixture
def db():  # type: ignore[no-untyped-def]
    return sample.database(TODAY)


class Words:
    """A stand-in embedder: a vector of word counts, enough to test the search without the model."""

    def __init__(self) -> None:
        self.vocabulary: dict[str, int] = {}

    def embed(self, texts: list[str]) -> np.ndarray:
        rows = []
        for t in texts:
            words = [w.strip(".,;:«»()?").lower() for w in t.split()]
            for w in words:
                self.vocabulary.setdefault(w, len(self.vocabulary))
            rows.append(words)
        vectors = np.zeros((len(texts), 4096), dtype=np.float32)
        for i, words in enumerate(rows):
            for w in words:
                vectors[i, self.vocabulary[w] % 4096] += 1
        return vectors


# --- Tools: only the business that is signed in ---


def test_the_overview_shows_only_this_business(db) -> None:  # type: ignore[no-untyped-def]
    overview = account_overview(db, JACKS)
    assert [a["balance"] for a in overview["accounts"]] == [8420.50]
    assert [(m["amount"], m["direction"]) for m in overview["latestMovements"]] == [
        (640.0, "in"),
        (1200.0, "out"),
        (20000.0, "in"),
        (450.0, "in"),
        (1500.0, "in"),
    ]


def test_a_month_of_money_in_and_out_is_cut_in_athens_time(db) -> None:  # type: ignore[no-untyped-def]
    march = cash_flow_by_month(db, JACKS, "2026-03", "2026-03", today=TODAY)
    # 2.500 + 1.500, and 300 booked at 22:30 UTC on 28 February, which is 1 March in Athens; not the other shop's
    assert march["months"] == [
        {"month": "2026-03", "income": 4300.0, "expenses": 900.0, "net": 3400.0, "loansPaidIn": 0.0, "complete": True}
    ]
    assert march["today"] == "2026-11-28"


def test_a_loan_paid_in_is_never_income_and_the_current_month_is_marked(db) -> None:  # type: ignore[no-untyped-def]
    year = cash_flow_by_month(db, JACKS, "2026-04", "2026-11", today=TODAY)
    months = {m["month"]: m for m in year["months"]}
    assert months["2026-04"]["income"] == 450.0, "22:30 UTC on 31 March is April in Athens"
    assert months["2026-06"]["income"] == 0.0
    assert months["2026-06"]["loansPaidIn"] == 20000.0
    assert months["2026-11"]["complete"] is False
    assert year["totalIncome"] == 450.0 + 640.0


def test_the_months_asked_are_kept_sensible(db) -> None:  # type: ignore[no-untyped-def]
    assert [m["month"] for m in cash_flow_by_month(db, JACKS, "2026-11", "2027-02", today=TODAY)["months"]] == [
        "2026-11"
    ], "nothing after this month"
    backwards = cash_flow_by_month(db, JACKS, "2026-03", "2026-02", today=TODAY)
    assert [m["month"] for m in backwards["months"]] == ["2026-02", "2026-03"]
    assert len(cash_flow_by_month(db, JACKS, "2020-01", "2026-11", today=TODAY)["months"]) == 24
    assert "error" in cash_flow_by_month(db, JACKS, "March", "2026-03", today=TODAY)


def test_movements_are_found_by_words_and_direction_with_their_totals(db) -> None:  # type: ignore[no-untyped-def]
    paid = search_movements(db, JACKS, "2026-01-01", "2026-11-28", "δεη", "out", today=TODAY)
    # Lower case finds "ΔΕΗ Α.Ε.": 900 in March and 1.200 in November; nothing of the other shop
    assert paid["count"] == 2
    assert paid["moneyOut"] == 2100.0
    assert paid["moneyIn"] == 0.0
    assert (paid["biggest"]["amount"], paid["biggest"]["direction"]) == (1200.0, "out")
    assert [m["date"] for m in paid["latest"]] == [(TODAY - timedelta(days=20)).isoformat(), "2026-03-15"]

    march_in = search_movements(db, JACKS, "2026-03-01", "2026-03-31", "", "in", today=TODAY)
    assert march_in["moneyIn"] == 4300.0, "300 at 22:30 UTC on 28 February is in; 450 at 22:30 UTC on 31 March is not"
    assert march_in["biggest"]["counterparty"] == "Catering Αιγαίου"

    # Totals per counterparty cover every match, not only the ones listed
    year_out = search_movements(db, JACKS, "2026-01-01", "2026-11-28", "", "out", today=TODAY)
    # Paid and received are both positive, so a payment is never read out with a minus
    assert year_out["byCounterparty"] == [{"counterparty": "ΔΕΗ Α.Ε.", "count": 2, "received": 0.0, "paid": 2100.0}]

    june = search_movements(db, JACKS, "2026-06-01", "2026-06-30", "", "all", today=TODAY)
    assert june["latest"][0]["loan"] is True
    assert "error" in search_movements(db, JACKS, "χθες", "2026-03-31", "", "all", today=TODAY)


def test_the_expense_book_adds_up_by_category_month_and_vat_quarter(db) -> None:  # type: ignore[no-untyped-def]
    autumn = expense_book(db, JACKS, "2026-09", "2026-11", today=TODAY)
    assert {c["category"]: c["total"] for c in autumn["categories"]} == {
        "RENT": 1200.0,
        "GROCERIES": 310.0,
        "UTILITIES": 95.4,
    }
    assert autumn["total"] == 1605.4
    assert {m["month"]: m["total"] for m in autumn["months"]} == {"2026-09": 0.0, "2026-10": 95.4, "2026-11": 1510.0}
    assert autumn["vatByQuarter"] == [{"quarter": "2026-Q4", "vat": 77.61}]
    # The equipment bought in May is in the year, and other businesses' expenses never are
    assert expense_book(db, JACKS, "2026-01", "2026-12", today=TODAY)["total"] == 2405.4
    assert "error" in expense_book(db, JACKS, "φέτος", "2026-12", today=TODAY)


def test_documents_show_what_waits_for_the_owner(db) -> None:  # type: ignore[no-untyped-def]
    documents = documents_overview(db, JACKS)
    assert documents["count"] == 3
    assert documents["byStatus"] == {"REVIEWED": 1, "READ": 1, "FAILED": 1}
    assert [d["file"] for d in documents["needAttention"]] == ["sklavenitis.jpg", "thampo.png"]
    assert "other.pdf" not in str(documents)


def test_a_paid_out_loan_shows_what_is_owed_and_still_to_come(db) -> None:  # type: ignore[no-untyped-def]
    loan = loan_status(db, JACKS, today=TODAY)["loans"][0]
    assert loan["status"] == "DISBURSED"
    assert loan["nextInstalment"]["amount"] == 617.54
    assert loan["instalments"] == {
        "total": 3,
        "owedNow": 1,
        "owedNowAmount": 617.54,
        "stillToCome": 2,
        "stillToComeAmount": 1235.08,
        "lastDueOn": (TODAY + timedelta(days=42)).isoformat(),
    }
    # A second loan falls due the same day: both instalments, and their total, are what leaves the account
    status = loan_status(db, JACKS, today=TODAY)
    assert [loan["nextInstalment"]["amount"] for loan in status["loans"]] == [617.54, 431.0]
    assert status["nextPayment"] == {
        "dueOn": (TODAY + timedelta(days=12)).isoformat(),
        "amount": 1048.54,
        "instalments": 2,
    }
    assert loan_status(db, UUID(sample.OTHER_SHOP), today=TODAY) == {
        "today": TODAY.isoformat(),
        "loans": [],
        "nextPayment": None,
    }


def test_no_tool_takes_a_business_and_every_schema_is_strict() -> None:
    for spec in SPECS:
        assert spec["strict"] is True
        assert spec["input_schema"]["additionalProperties"] is False
        assert not any("business" in name for name in spec["input_schema"]["properties"])


# --- Retrieval ---


def test_each_section_of_the_documents_is_a_passage_with_its_source() -> None:
    found = passages()
    assert {p.source for p in found} == {"loans.md", "expenses.md", "account.md", "assistant.md"}
    rate = next(p for p in found if "επιτόκιο" in p.section)
    assert rate.source == "loans.md" and "7%" in rate.text


def test_a_passage_carries_the_document_title_and_leaves_out_text_before_the_first_section(tmp_path) -> None:
    (tmp_path / "fees.md").write_text(
        "# Χρεώσεις\n\nΕισαγωγή χωρίς ενότητα.\n\n## Μεταφορές\n\nΔωρεάν\nπάντα.\n\n## Κάρτες\n\n5 € τον χρόνο.\n",
        encoding="utf-8",
    )
    assert [(p.section, p.text) for p in passages(tmp_path)] == [
        ("Χρεώσεις · Μεταφορές", "Δωρεάν πάντα."),
        ("Χρεώσεις · Κάρτες", "5 € τον χρόνο."),
    ]


def test_the_search_returns_the_closest_passages_first() -> None:
    knowledge = KnowledgeBase(Words())
    best = knowledge.search("Ποιο είναι το ονομαστικό επιτόκιο;", k=1)[0]
    assert best.source == "loans.md"
    assert knowledge.search("   ") == []


def test_the_real_model_finds_the_right_document_for_almost_every_question() -> None:
    # The ONNX model (downloaded once, ~200 MB); the quality gate of the retrieval
    knowledge = KnowledgeBase(FastEmbedder())
    rate, misses = hit_rate(knowledge)
    assert rate >= 0.9, misses
    # Embeddings alone put the answering section first for 9 of 12 questions; with the words, 12 of 13
    first, missed = section_rate(knowledge)
    assert first >= 0.9, missed


# --- The agent's loop, with a stand-in for Claude ---


def block(kind: str, **fields: Any) -> SimpleNamespace:
    return SimpleNamespace(type=kind, **fields)


def reply(stop: str, *content: SimpleNamespace) -> SimpleNamespace:
    return SimpleNamespace(
        stop_reason=stop, content=list(content), usage=SimpleNamespace(input_tokens=10, output_tokens=5)
    )


class ScriptedClaude:
    """Answers each call with the next scripted response and keeps the requests it was sent."""

    def __init__(self, *responses: SimpleNamespace) -> None:
        self.responses = list(responses)
        self.requests: list[dict[str, Any]] = []
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self.create))

    def create(self, **request: Any) -> SimpleNamespace:
        self.requests.append(request)
        return self.responses.pop(0)


def ask(claude: ScriptedClaude, db, question: str = "Πόσο ξόδεψα;") -> agent.Answer:  # type: ignore[no-untyped-def]
    run_tool = runner(db, KnowledgeBase(Words()), JACKS)
    return agent.answer(claude, agent.Settings(), run_tool, [{"role": "user", "content": question}])


def test_claude_calls_a_tool_gets_the_figures_and_answers(db) -> None:  # type: ignore[no-untyped-def]
    claude = ScriptedClaude(
        reply(
            "tool_use",
            block("tool_use", id="t1", name="expense_book", input={"from_month": "2026-09", "to_month": "2026-11"}),
        ),
        reply("end_turn", block("text", text="Ξοδέψατε 1.605,40 € τους τελευταίους 3 μήνες.")),
    )
    answer = ask(claude, db)

    assert answer.reply == "Ξοδέψατε 1.605,40 € τους τελευταίους 3 μήνες."
    assert answer.tools_used == ["expense_book"]
    result = claude.requests[1]["messages"][-1]["content"][0]
    assert result["tool_use_id"] == "t1" and "RENT" in result["content"] and "7777" not in result["content"]


def test_each_request_carries_the_model_effort_fallbacks_and_strict_tools(db) -> None:  # type: ignore[no-untyped-def]
    claude = ScriptedClaude(reply("end_turn", block("text", text="Γεια σας.")))
    ask(claude, db, "Γεια")

    sent = claude.requests[0]
    assert sent["model"] == "claude-opus-5-5"
    assert sent["output_config"] == {"effort": "low"}
    assert sent["fallbacks"] == "default" and sent["betas"] == ["server-side-fallback-2026-07-01"]
    assert all(t["strict"] for t in sent["tools"])


def test_a_refusal_gets_a_polite_answer_rather_than_nothing(db) -> None:  # type: ignore[no-untyped-def]
    answer = ask(ScriptedClaude(reply("refusal")), db)
    assert answer.reply.startswith("Δεν μπορώ να βοηθήσω")


def test_a_failing_tool_is_told_to_claude_as_an_error(db) -> None:  # type: ignore[no-untyped-def]
    claude = ScriptedClaude(
        reply("tool_use", block("tool_use", id="t1", name="no_such_tool", input={})),
        reply("end_turn", block("text", text="Δεν βρήκα κάτι.")),
    )
    ask(claude, db)
    result = claude.requests[1]["messages"][-1]["content"][0]
    assert result["is_error"] is True


def test_the_loop_stops_after_a_few_turns_of_tool_calls(db) -> None:  # type: ignore[no-untyped-def]
    endless = [reply("tool_use", block("tool_use", id=f"t{i}", name="loan_status", input={})) for i in range(10)]
    claude = ScriptedClaude(*endless)
    answer = ask(claude, db)
    assert len(claude.requests) == agent.MAX_TURNS
    assert answer.reply  # a fallback sentence, not an empty answer


def test_document_answers_carry_their_sources(db) -> None:  # type: ignore[no-untyped-def]
    claude = ScriptedClaude(
        reply(
            "tool_use", block("tool_use", id="t1", name="search_bank_documents", input={"query": "επιτόκιο δανείου"})
        ),
        reply("end_turn", block("text", text="Το επιτόκιο είναι 7%.")),
    )
    answer = ask(claude, db, "Τι επιτόκιο έχετε;")
    assert any(s["source"] == "loans.md" for s in answer.sources)


# --- The judge of the agent evaluation ---


def test_the_judge_reads_figures_with_or_without_thousands_separators() -> None:
    case = Case("q", tools=("account_overview",), contains=("8.420",), absent=("99.999",))
    assert judge(case, "Έχετε 8420,50 €.", ["account_overview"]) == []
    assert judge(case, "Έχετε 99.999 €.", ["account_overview"]) == ["no '8.420' in the reply", "'99.999' in the reply"]


def test_every_agent_case_says_what_it_checks() -> None:
    assert all(c.tools or c.contains or c.absent or c.no_data_tools for c in AGENT)


# --- The same loop on Groq, with a stand-in for its chat-completions API ---


def call(id_: str, name: str, arguments: dict[str, Any]) -> SimpleNamespace:
    return SimpleNamespace(
        id=id_, type="function", function=SimpleNamespace(name=name, arguments=json.dumps(arguments))
    )


def completion(finish: str, content: str | None = None, *calls: SimpleNamespace) -> SimpleNamespace:
    message = SimpleNamespace(content=content, tool_calls=list(calls) or None)
    return SimpleNamespace(
        choices=[SimpleNamespace(finish_reason=finish, message=message)],
        usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5),
    )


class ScriptedGroq:
    """Answers each call with the next scripted completion and keeps the requests it was sent."""

    def __init__(self, *responses: SimpleNamespace) -> None:
        self.responses = list(responses)
        self.requests: list[dict[str, Any]] = []
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self.create))

    def create(self, **request: Any) -> SimpleNamespace:
        self.requests.append(json.loads(json.dumps(request, default=str)))
        return self.responses.pop(0)


def ask_groq(groq: ScriptedGroq, db, question: str) -> agent.Answer:  # type: ignore[no-untyped-def]
    run_tool = runner(db, KnowledgeBase(Words()), JACKS)
    return groq_agent.answer(groq, groq_agent.Settings(), run_tool, [{"role": "user", "content": question}], TODAY)


def test_on_groq_the_model_calls_a_tool_and_answers_from_its_figures(db) -> None:  # type: ignore[no-untyped-def]
    groq = ScriptedGroq(
        completion(
            "tool_calls", None, call("c1", "cash_flow_by_month", {"from_month": "2026-03", "to_month": "2026-03"})
        ),
        completion("stop", "Τον Μάρτιο του 2026 τα έσοδα ήταν 4.300,00 €."),
    )

    answer = ask_groq(groq, db, "Πόσα έσοδα είχα τον Μάρτιο του 2026;")

    assert answer.reply == "Τον Μάρτιο του 2026 τα έσοδα ήταν 4.300,00 €."
    assert answer.tools_used == ["cash_flow_by_month"]
    first, second = groq.requests
    assert first["model"] == "openai/gpt-oss-120b"
    assert first["messages"][0]["role"] == "system"
    assert "Lucy" in first["messages"][0]["content"] and "Today is 2026-11-28" in first["messages"][0]["content"]
    assert {t["function"]["name"] for t in first["tools"]} == {s["name"] for s in SPECS}
    # The call goes back as the assistant's turn, and its result as a tool message with the exact figures
    assert second["messages"][-2]["tool_calls"][0]["id"] == "c1"
    result = second["messages"][-1]
    assert result["role"] == "tool" and result["tool_call_id"] == "c1"
    assert json.loads(result["content"])["months"][0]["income"] == 4300.0


def test_on_groq_a_failing_tool_is_told_to_the_model_and_the_loop_is_capped(db) -> None:  # type: ignore[no-untyped-def]
    broken = ScriptedGroq(
        completion("tool_calls", None, call("c1", "no_such_tool", {})),
        completion("stop", "Δεν βρήκα κάτι τέτοιο."),
    )
    assert ask_groq(broken, db, "Κάτι;").reply == "Δεν βρήκα κάτι τέτοιο."
    assert "No tool named" in json.loads(broken.requests[1]["messages"][-1]["content"])["error"]

    endless = ScriptedGroq(*[completion("tool_calls", None, call(f"c{i}", "loan_status", {})) for i in range(10)])
    answer = ask_groq(endless, db, "Δάνεια;")
    assert len(endless.requests) == agent.MAX_TURNS
    assert answer.reply.startswith("Δεν κατάφερα")
