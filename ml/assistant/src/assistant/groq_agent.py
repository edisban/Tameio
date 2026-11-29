"""The same assistant on Groq: one LangGraph loop, the model decides, the tools look things up, until it answers.

    START -> model --(asked for tools)--> tools -> model ... --(answered)--> END

Groq serves open models (by default OpenAI's gpt-oss-120b) through its own SDK, in the chat-completions shape: tools
are "functions", a tool call carries its arguments as JSON text, and each result goes back as a "tool" message. The
prompt, the tools and the rules are the ones the Claude version uses; only the wire format differs.
"""

import json
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from typing import Any, TypedDict

from langgraph.graph import END, START, StateGraph

from assistant import metrics
from assistant.agent import MAX_TURNS, Answer, system_prompt
from assistant.tools import SPECS

MAX_TOKENS = 4000

# The tools as Groq expects them; the schemas are the strict ones Claude gets
FUNCTIONS = [
    {
        "type": "function",
        "function": {"name": s["name"], "description": s["description"], "parameters": s["input_schema"]},
    }
    for s in SPECS
]


class State(TypedDict, total=False):
    messages: list[dict[str, Any]]
    turns: int
    last: Any
    tools_used: list[str]
    sources: list[dict[str, Any]]
    reply: str


@dataclass(frozen=True)
class Settings:
    model: str = "openai/gpt-oss-120b"
    # Facts from tools, said plainly: little room for creativity
    temperature: float = 0.2


def build(
    client: Any, settings: Settings, run_tool: Callable[[str, dict[str, Any]], Any], today: date | None = None
) -> Any:
    """The compiled graph for one conversation; `client` is a `groq.Groq` (or a stand-in in tests)."""
    system = {"role": "system", "content": system_prompt(today)}

    def model(state: State) -> State:
        started = time.perf_counter()
        response = client.chat.completions.create(
            model=settings.model,
            messages=[system, *state["messages"]],
            tools=FUNCTIONS,
            tool_choice="auto",
            temperature=settings.temperature,
            max_completion_tokens=MAX_TOKENS,
        )
        choice = response.choices[0]
        usage = getattr(response, "usage", None)
        metrics.observe("groq", str(choice.finish_reason), time.perf_counter() - started,
                        input_tokens=getattr(usage, "prompt_tokens", 0),
                        output_tokens=getattr(usage, "completion_tokens", 0))  # fmt: skip
        said: dict[str, Any] = {"role": "assistant", "content": choice.message.content or ""}
        if choice.message.tool_calls:
            said["tool_calls"] = [
                {
                    "id": c.id,
                    "type": "function",
                    "function": {"name": c.function.name, "arguments": c.function.arguments},
                }
                for c in choice.message.tool_calls
            ]
        return {"messages": [*state["messages"], said], "turns": state.get("turns", 0) + 1, "last": choice}

    def tools(state: State) -> State:
        results, used, sources = [], list(state.get("tools_used", [])), list(state.get("sources", []))
        for call in state["last"].message.tool_calls or []:
            name = call.function.name
            used.append(name)
            metrics.TOOL_CALLS.labels(name).inc()
            try:
                arguments = json.loads(call.function.arguments or "{}")
                output = run_tool(name, dict(arguments))
                if name == "search_bank_documents":
                    sources.extend({"source": p["source"], "section": p["section"]} for p in output)
                content = json.dumps(output, ensure_ascii=False)
            except Exception as error:  # a failed tool is told to the model, not hidden
                content = json.dumps({"error": str(error)}, ensure_ascii=False)
            results.append({"role": "tool", "tool_call_id": call.id, "content": content})
        return {"messages": [*state["messages"], *results], "tools_used": used, "sources": sources}

    def finish(state: State) -> State:
        reply = (state["last"].message.content or "").strip()
        if not reply:
            reply = "Δεν κατάφερα να ολοκληρώσω την απάντηση. Δοκιμάστε να ρωτήσετε πιο απλά."
        return {"reply": reply}

    def next_step(state: State) -> str:
        last = state["last"]
        if last.finish_reason == "tool_calls" and last.message.tool_calls and state["turns"] < MAX_TURNS:
            return "tools"
        return "finish"

    graph = StateGraph(State)
    graph.add_node("model", model)
    graph.add_node("tools", tools)
    graph.add_node("finish", finish)
    graph.add_edge(START, "model")
    graph.add_conditional_edges("model", next_step, {"tools": "tools", "finish": "finish"})
    graph.add_edge("tools", "model")
    graph.add_edge("finish", END)
    return graph.compile()


def answer(
    client: Any,
    settings: Settings,
    run_tool: Callable[[str, dict[str, Any]], Any],
    conversation: list[dict[str, str]],
    today: date | None = None,
) -> Answer:
    """Runs one turn of the conversation (the last message is the user's question)."""
    state = build(client, settings, run_tool, today).invoke({"messages": list(conversation), "turns": 0})
    sources = list({(s["source"], s["section"]): s for s in state.get("sources", [])}.values())
    return Answer(state["reply"], state.get("tools_used", []), sources)
