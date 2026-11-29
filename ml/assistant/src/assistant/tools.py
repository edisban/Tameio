"""What the assistant can look up: read-only questions to the database, always for one business, and the bank's
documents (RAG).

Together the tools cover what the business sees in the app: accounts and every movement, money in and out by month,
the expense book with its VAT, the documents it uploaded, and its loans with their instalments. The business is never
a tool argument: the service puts in the business the backend says is signed in, so the model cannot ask about
another one, however it is prompted. The database role the service connects as can only read, and only those
tables (for documents, only the columns named here).
"""

from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import Engine, text

from assistant.knowledge import KnowledgeBase

MAX_MONTHS = 24
LAST_MOVEMENTS = 5
LISTED_MOVEMENTS = 15
COUNTERPARTIES = 20
ATHENS = ZoneInfo("Europe/Athens")


def _money(value: Decimal | float | None) -> float:
    return round(float(value or 0), 2)


def _movement(amount: Decimal | float) -> dict[str, Any]:
    """A movement's amount as the model should say it: always positive, with which way the money went."""
    return {"amount": _money(abs(Decimal(amount))), "direction": "in" if Decimal(amount) > 0 else "out"}


def _today(today: date | None) -> date:
    return today or datetime.now(ATHENS).date()


def _month(text_month: str) -> date:
    """ "2026-03" as the first day of that month; a ValueError for anything else."""
    year, month = text_month.split("-")
    return date(int(year), int(month), 1)


def _next(month: date) -> date:
    return date(month.year + month.month // 12, month.month % 12 + 1, 1)


def _months(from_month: str, to_month: str, today: date) -> list[date]:
    """The months asked for, in order, never past this one and at most MAX_MONTHS; a ValueError if unreadable."""
    first, last = _month(from_month), _month(to_month)
    if last < first:
        first, last = last, first
    last = min(last, today.replace(day=1))
    months: list[date] = []
    while first <= last and len(months) < MAX_MONTHS:
        months.append(first)
        first = _next(first)
    return months


def _athens(booked_at: Any) -> datetime:
    """A posting's time in Athens: a datetime from PostgreSQL, or ISO text in UTC from the SQLite sample."""
    moment = booked_at if isinstance(booked_at, datetime) else datetime.fromisoformat(str(booked_at))
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(ATHENS)


def _postings(engine: Engine, business_id: UUID, first_day: date, last_day: date) -> list[Any]:
    """The business's postings on these Athens days (inclusive), oldest first.

    The query reads a day either side, so it never depends on how the database compares a date with a time zone;
    the exact Athens days are kept here.
    """
    with engine.connect() as db:
        rows = db.execute(
            text(
                "SELECT p.amount, p.booked_at, p.counterparty_name, e.kind, e.description, e.reference "
                "FROM posting p JOIN journal_entry e ON e.id = p.journal_entry_id "
                "JOIN bank_account a ON a.id = p.account_id "
                "WHERE a.business_id = :business AND a.kind = 'CUSTOMER' "
                "AND p.booked_at >= :since AND p.booked_at < :until ORDER BY p.booked_at"
            ),
            {
                "business": str(business_id),
                "since": (first_day - timedelta(days=1)).isoformat(),
                "until": (last_day + timedelta(days=2)).isoformat(),
            },
        ).all()
    return [r for r in rows if first_day <= _athens(r.booked_at).date() <= last_day]


def account_overview(engine: Engine, business_id: UUID) -> dict[str, Any]:
    """The business's accounts with their balances, and its latest movements."""
    with engine.connect() as db:
        accounts = db.execute(
            text(
                "SELECT id, name, iban, balance, status FROM bank_account "
                "WHERE business_id = :business AND kind = 'CUSTOMER' ORDER BY created_at"
            ),
            {"business": str(business_id)},
        ).all()
        movements = db.execute(
            text(
                "SELECT p.booked_at, e.description, p.amount FROM posting p "
                "JOIN journal_entry e ON e.id = p.journal_entry_id "
                "JOIN bank_account a ON a.id = p.account_id "
                "WHERE a.business_id = :business ORDER BY p.booked_at DESC LIMIT :n"
            ),
            {"business": str(business_id), "n": LAST_MOVEMENTS},
        ).all()
    return {
        "accounts": [
            {"name": a.name, "iban": a.iban, "balance": _money(a.balance), "status": a.status} for a in accounts
        ],
        "latestMovements": [
            {"date": _athens(m.booked_at).date().isoformat(), "description": m.description, **_movement(m.amount)}
            for m in movements
        ],
    }


def cash_flow_by_month(
    engine: Engine, business_id: UUID, from_month: str, to_month: str, today: date | None = None
) -> dict[str, Any]:
    """Money in and out of the business's accounts per calendar month (Athens time), as the overview shows it.

    A loan paid into the account is not income: it is listed apart, so "how much did I earn" never counts it.
    """
    today = _today(today)
    try:
        months = _months(from_month, to_month, today)
    except ValueError:
        return {"error": "Months are written YYYY-MM, e.g. 2026-03."}
    if not months:
        return {"today": today.isoformat(), "months": [], "note": "Those months have not come yet."}

    buckets = {
        m.strftime("%Y-%m"): {"income": Decimal(0), "expenses": Decimal(0), "loansPaidIn": Decimal(0)} for m in months
    }
    for row in _postings(engine, business_id, months[0], _next(months[-1]) - timedelta(days=1)):
        bucket = buckets[_athens(row.booked_at).strftime("%Y-%m")]
        amount = Decimal(row.amount)
        if row.kind == "LOAN_DISBURSEMENT":
            bucket["loansPaidIn"] += amount
        elif amount > 0:
            bucket["income"] += amount
        else:
            bucket["expenses"] -= amount

    current = today.strftime("%Y-%m")
    result = [
        {
            "month": key,
            "income": _money(b["income"]),
            "expenses": _money(b["expenses"]),
            "net": _money(b["income"] - b["expenses"]),
            "loansPaidIn": _money(b["loansPaidIn"]),
            "complete": key != current,
        }
        for key, b in buckets.items()
    ]
    return {
        "today": today.isoformat(),
        "months": result,
        "totalIncome": _money(sum(m["income"] for m in result)),
        "totalExpenses": _money(sum(m["expenses"] for m in result)),
        "note": "Income excludes loans paid into the account. The current month runs to today.",
    }


def search_movements(
    engine: Engine,
    business_id: UUID,
    from_date: str,
    to_date: str,
    words: str,
    direction: str,
    today: date | None = None,
) -> dict[str, Any]:
    """Movements between two days whose description, counterparty or reference contains the words, in or out.

    Every match counts in the totals; the listing shows the latest LISTED_MOVEMENTS of them.
    """
    today = _today(today)
    try:
        first, last = date.fromisoformat(from_date), min(date.fromisoformat(to_date), today)
    except ValueError:
        return {"error": "Days are written YYYY-MM-DD, e.g. 2026-03-01."}
    if last < first:
        first, last = last, first
    wanted = [w for w in words.casefold().split() if w]

    matches = []
    for row in _postings(engine, business_id, first, last):
        amount = Decimal(row.amount)
        if (direction == "in" and amount <= 0) or (direction == "out" and amount >= 0):
            continue
        haystack = " ".join(str(v or "") for v in (row.description, row.counterparty_name, row.reference)).casefold()
        if all(w in haystack for w in wanted):
            matches.append(row)

    # Totals per counterparty over every match, so a total is never added up by the model from a partial listing.
    # Received and paid are both positive: a model handed -2100 tends to write "-2.100 €" for a payment.
    by_counterparty: dict[str, dict[str, Any]] = {}
    for r in matches:
        name = r.counterparty_name or r.description
        entry = by_counterparty.setdefault(
            name, {"counterparty": name, "count": 0, "received": Decimal(0), "paid": Decimal(0)}
        )
        entry["count"] += 1
        amount = Decimal(r.amount)
        entry["received" if amount > 0 else "paid"] += abs(amount)
    ranked = sorted(by_counterparty.values(), key=lambda e: e["received"] + e["paid"], reverse=True)[:COUNTERPARTIES]

    money_in = sum((Decimal(r.amount) for r in matches if Decimal(r.amount) > 0), Decimal(0))
    money_out = -sum((Decimal(r.amount) for r in matches if Decimal(r.amount) < 0), Decimal(0))
    biggest = max(matches, key=lambda r: abs(Decimal(r.amount)), default=None)

    def listed(row: Any) -> dict[str, Any]:
        return {
            "date": _athens(row.booked_at).date().isoformat(),
            "description": row.description,
            "counterparty": row.counterparty_name,
            **_movement(row.amount),
            "loan": row.kind == "LOAN_DISBURSEMENT",
        }

    return {
        "from": first.isoformat(),
        "to": last.isoformat(),
        "count": len(matches),
        "moneyIn": _money(money_in),
        "moneyOut": _money(money_out),
        "byCounterparty": [{**e, "received": _money(e["received"]), "paid": _money(e["paid"])} for e in ranked],
        "biggest": listed(biggest) if biggest is not None else None,
        "latest": [listed(r) for r in reversed(matches[-LISTED_MOVEMENTS:])],
    }


def expense_book(
    engine: Engine, business_id: UUID, from_month: str, to_month: str, today: date | None = None
) -> dict[str, Any]:
    """The confirmed expenses (from receipts and invoices) of a range of months: by category, by month, and the VAT
    paid by quarter, with the totals."""
    today = _today(today)
    try:
        months = _months(from_month, to_month, today)
    except ValueError:
        return {"error": "Months are written YYYY-MM, e.g. 2026-03."}
    if not months:
        return {"categories": [], "months": [], "total": 0.0, "vat": 0.0}
    since, until = months[0], _next(months[-1])
    with engine.connect() as db:
        rows = db.execute(
            text(
                "SELECT category, issue_date, total_amount, vat_amount FROM expense "
                "WHERE business_id = :business AND issue_date >= :since AND issue_date < :until"
            ),
            {"business": str(business_id), "since": since.isoformat(), "until": until.isoformat()},
        ).all()

    categories: dict[str, dict[str, Any]] = {}
    by_month: dict[str, Decimal] = {m.strftime("%Y-%m"): Decimal(0) for m in months}
    vat_by_quarter: dict[str, Decimal] = {}
    for r in rows:
        issued = r.issue_date if isinstance(r.issue_date, date) else date.fromisoformat(str(r.issue_date))
        c = categories.setdefault(
            r.category, {"category": r.category, "documents": 0, "total": Decimal(0), "vat": Decimal(0)}
        )
        c["documents"] += 1
        c["total"] += Decimal(r.total_amount)
        c["vat"] += Decimal(r.vat_amount)
        by_month[issued.strftime("%Y-%m")] += Decimal(r.total_amount)
        quarter = f"{issued.year}-Q{(issued.month - 1) // 3 + 1}"
        vat_by_quarter[quarter] = vat_by_quarter.get(quarter, Decimal(0)) + Decimal(r.vat_amount)

    ranked = sorted(categories.values(), key=lambda c: c["total"], reverse=True)
    return {
        "from": since.isoformat(),
        "to": (until - timedelta(days=1)).isoformat(),
        "categories": [{**c, "total": _money(c["total"]), "vat": _money(c["vat"])} for c in ranked],
        "months": [{"month": m, "total": _money(t)} for m, t in by_month.items()],
        "vatByQuarter": [{"quarter": q, "vat": _money(v)} for q, v in sorted(vat_by_quarter.items())],
        "total": _money(sum(c["total"] for c in ranked)),
        "vat": _money(sum(c["vat"] for c in ranked)),
    }


def documents_overview(engine: Engine, business_id: UUID) -> dict[str, Any]:
    """The receipts and invoices uploaded: how many in each state, and the ones that need the owner."""
    with engine.connect() as db:
        rows = db.execute(
            text(
                "SELECT filename, status, created_at, read_failure, issue_date, total_amount, suggested_category "
                "FROM document WHERE business_id = :business ORDER BY created_at DESC"
            ),
            {"business": str(business_id)},
        ).all()
    counts: dict[str, int] = {}
    for r in rows:
        counts[r.status] = counts.get(r.status, 0) + 1

    def described(r: Any) -> dict[str, Any]:
        return {
            "file": r.filename,
            "uploaded": _athens(r.created_at).date().isoformat(),
            "status": r.status,
            "failure": r.read_failure,
            "issueDate": str(r.issue_date) if r.issue_date else None,
            "total": _money(r.total_amount) if r.total_amount is not None else None,
            "suggestedCategory": r.suggested_category,
        }

    return {
        "count": len(rows),
        "byStatus": counts,
        # READ waits for the owner to check and confirm it; FAILED could not be read
        "needAttention": [described(r) for r in rows if r.status in ("READ", "FAILED")][:10],
        "latest": [described(r) for r in rows[:5]],
        "statuses": "UPLOADED and READING: being read; READ: waiting for the owner to confirm; FAILED: could not be "
        "read; REVIEWED: confirmed and in the expense book.",
    }


def loan_status(engine: Engine, business_id: UUID, today: date | None = None) -> dict[str, Any]:
    """The business's loan applications and, for a paid-out loan, its instalments: owed now, still to come, next."""
    with engine.connect() as db:
        loans = db.execute(
            text(
                "SELECT id, amount, term_months, purpose, monthly_instalment, status, submitted_at "
                "FROM loan_application WHERE business_id = :business ORDER BY created_at DESC"
            ),
            {"business": str(business_id)},
        ).all()
        result = []
        for loan in loans:
            instalments = db.execute(
                text(
                    "SELECT due_on, amount, status FROM loan_instalment "
                    "WHERE loan_application_id = :loan ORDER BY due_on"
                ),
                {"loan": str(loan.id)},
            ).all()
            owed = [i for i in instalments if i.status == "DUE"]
            coming = [i for i in instalments if i.status == "SCHEDULED"]
            entry: dict[str, Any] = {
                "amount": _money(loan.amount),
                "termMonths": loan.term_months,
                "purpose": loan.purpose,
                "monthlyInstalment": _money(loan.monthly_instalment),
                "status": loan.status,
                "nextInstalment": {"dueOn": str(coming[0].due_on), "amount": _money(coming[0].amount)}
                if coming
                else None,
            }
            if instalments:
                entry["instalments"] = {
                    "total": len(instalments),
                    "owedNow": len(owed),
                    "owedNowAmount": _money(sum(Decimal(i.amount) for i in owed)),
                    "stillToCome": len(coming),
                    "stillToComeAmount": _money(sum(Decimal(i.amount) for i in coming)),
                    "lastDueOn": str(instalments[-1].due_on),
                }
            result.append(entry)
    upcoming = [e["nextInstalment"] for e in result if e["nextInstalment"]]
    soonest = min((n["dueOn"] for n in upcoming), default=None)
    same_day = [n for n in upcoming if n["dueOn"] == soonest]
    return {
        "today": _today(today).isoformat(),
        "loans": result,
        # Several loans can fall due the same day: the total is what leaves the account then
        "nextPayment": {
            "dueOn": soonest,
            "amount": _money(sum(n["amount"] for n in same_day)),
            "instalments": len(same_day),
        }
        if soonest
        else None,
    }


def _object(properties: dict[str, Any]) -> dict[str, Any]:
    return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}


MONTH = {"type": "string", "description": "YYYY-MM"}
DAY = {"type": "string", "description": "YYYY-MM-DD"}

# What Claude sees: names, what each is for, and strict input schemas. No tool takes a business.
SPECS: list[dict[str, Any]] = [
    {
        "name": "account_overview",
        "description": "The signed-in business's accounts (balance, IBAN, status) and its five latest movements.",
        "input_schema": _object({}),
        "strict": True,
    },
    {
        "name": "cash_flow_by_month",
        "description": "Money in (income) and out (expenses) of the business's accounts for each calendar month in "
        'a range, with the net and any loan paid in (never counted as income). For questions such as "how much did '
        'I earn in March 2026" or "compare this year with last". Up to 24 months; the reply says today\'s date.',
        "input_schema": _object(
            {"from_month": MONTH, "to_month": {**MONTH, "description": "YYYY-MM, may equal from_month"}}
        ),
        "strict": True,
    },
    {
        "name": "search_movements",
        "description": "Finds the account movements between two days whose description, counterparty or reference "
        "contains all the given words (empty for any), money in, out or both. Returns how many, the totals in and "
        "out, what was received from and paid to each counterparty (top 20, over every match), the biggest and the "
        "latest 15; amounts are positive with a direction (in or out). For "
        '"how much did I pay ΔΕΗ this year" or "my biggest receipt in July".',
        "input_schema": _object(
            {
                "from_date": DAY,
                "to_date": DAY,
                "words": {"type": "string", "description": "Words to look for, e.g. a company name; empty for any"},
                "direction": {"type": "string", "enum": ["in", "out", "all"]},
            }
        ),
        "strict": True,
    },
    {
        "name": "expense_book",
        "description": "The business's confirmed expenses (receipts and invoices it uploaded) for a range of months: "
        "per category (documents, total, VAT), per month, the VAT paid per quarter, and the totals. Up to 24 months.",
        "input_schema": _object({"from_month": MONTH, "to_month": MONTH}),
        "strict": True,
    },
    {
        "name": "documents_overview",
        "description": "The receipts and invoices the business uploaded: how many in each state, which wait for the "
        "owner to confirm or could not be read, and the latest five.",
        "input_schema": _object({}),
        "strict": True,
    },
    {
        "name": "loan_status",
        "description": "The business's loan applications: amount, term, purpose, instalment, status; for a paid-out "
        "loan the next instalment and how many instalments (and how much) are owed now or still to come.",
        "input_schema": _object({}),
        "strict": True,
    },
    {
        "name": "search_bank_documents",
        "description": "Searches the bank's own documents (loan terms, rates, expenses and VAT, the account, security, "
        "what this assistant can do) and returns the most relevant passages with their source.",
        "input_schema": _object({"query": {"type": "string", "description": "What to look for, in Greek"}}),
        "strict": True,
    },
]


def runner(engine: Engine, knowledge: KnowledgeBase, business_id: UUID) -> Callable[[str, dict[str, Any]], Any]:
    """The tools bound to one business: what the agent calls by name with Claude's arguments."""

    def run(name: str, arguments: dict[str, Any]) -> Any:
        a = {k: str(v) for k, v in arguments.items()}
        if name == "account_overview":
            return account_overview(engine, business_id)
        if name == "cash_flow_by_month":
            return cash_flow_by_month(engine, business_id, a.get("from_month", ""), a.get("to_month", ""))
        if name == "search_movements":
            return search_movements(
                engine,
                business_id,
                a.get("from_date", ""),
                a.get("to_date", ""),
                a.get("words", ""),
                a.get("direction", "all"),
            )
        if name == "expense_book":
            return expense_book(engine, business_id, a.get("from_month", ""), a.get("to_month", ""))
        if name == "documents_overview":
            return documents_overview(engine, business_id)
        if name == "loan_status":
            return loan_status(engine, business_id)
        if name == "search_bank_documents":
            return [p.as_dict() for p in knowledge.search(a.get("query", ""))]
        raise ValueError(f"No tool named {name}")

    return run
