"""What Prometheus scrapes from the assistant: calls to the language model, tokens, tool use and latency.

Grafana already reads Prometheus for the backend; these show what the assistant costs and how it behaves, for
whichever provider answers (Groq or Claude).
"""

from typing import Any

from prometheus_client import Counter, Histogram

LLM_CALLS = Counter("assistant_llm_calls_total", "Calls to the language model", ["provider", "stop_reason"])
TOKENS = Counter("assistant_tokens_total", "Tokens billed by the language model", ["provider", "kind"])
TOOL_CALLS = Counter("assistant_tool_calls_total", "Tools the assistant called", ["tool"])
LLM_SECONDS = Histogram("assistant_llm_seconds", "Time a call to the language model took", ["provider"])
CONVERSATION_SECONDS = Histogram("assistant_answer_seconds", "Time to answer one question, tools included")


def observe(provider: str, stop_reason: str, seconds: float, **tokens: Any) -> None:
    LLM_CALLS.labels(provider, stop_reason).inc()
    LLM_SECONDS.labels(provider).observe(seconds)
    for kind, value in tokens.items():
        if isinstance(value, int) and value > 0:
            TOKENS.labels(provider, kind).inc(value)


def observe_call(response: Any, seconds: float) -> None:
    """A Claude response: its stop reason and the four kinds of tokens it reports."""
    usage = getattr(response, "usage", None)
    kinds = ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")
    observe("anthropic", str(response.stop_reason), seconds, **{k: getattr(usage, k, None) for k in kinds})
