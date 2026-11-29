"""Retrieval over the bank's documents: the R in RAG.

The Markdown files in `knowledge/` are split into passages, one per section (LangChain's Markdown splitter), and
each is turned into a vector by a small multilingual embedding model that runs as ONNX on the CPU (fastembed). A
question is embedded the same way and the passages closest to it by cosine similarity are returned with their source,
so the answer can cite them. A few dozen passages fit in memory; a vector database would earn its place only with
many more.

The search is hybrid: the cosine similarity plus a share of the question's words found in the passage. A small
embedding model blurs short Greek questions ("επιτόκιο δανείων" came closer to "Σκοποί δανείου" than to the section
that names the rate); the words keep an exact term on top. Words are compared without accents and by their first
letters, a crude stem that copes with Greek endings (δάνειο, δανείου, δάνεια).
"""

import re
import unicodedata
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Protocol

import numpy as np
from langchain_text_splitters import MarkdownHeaderTextSplitter

KNOWLEDGE = Path(__file__).parent / "knowledge"
EMBEDDING_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
TOP_K = 3
# How much the words count next to the cosine (which runs from about 0.2 to 0.8 here)
WORD_WEIGHT = 0.5
STEM = 5
# Words that say nothing about the subject, written without accents as they are compared
STOPWORDS = frozenset(
    {
        "ποιο",
        "ποια",
        "ποιος",
        "ειναι",
        "εχετε",
        "εχουν",
        "εχει",
        "μπορω",
        "πως",
        "οταν",
        "στην",
        "στον",
        "στις",
        "στους",
        "αυτη",
        "αυτο",
        "τους",
        "και",
        "για",
        "την",
        "του",
        "της",
        "των",
        "απο",
        "μου",
    }
)


def stems(text: str) -> set[str]:
    """The words of a text, without accents and case, cut to their first letters; short and common words left out."""
    plain = "".join(c for c in unicodedata.normalize("NFD", text.casefold()) if unicodedata.category(c) != "Mn")
    return {w[:STEM] for w in re.findall(r"\w+", plain) if len(w) >= 3 and w not in STOPWORDS}


class Embedder(Protocol):
    def embed(self, texts: list[str]) -> np.ndarray: ...


class FastEmbedder:
    """The ONNX embedding model; downloaded once and cached."""

    def __init__(self, model: str = EMBEDDING_MODEL) -> None:
        from fastembed import TextEmbedding

        self.model = TextEmbedding(model)

    def embed(self, texts: list[str]) -> np.ndarray:
        return np.array(list(self.model.embed(texts)), dtype=np.float32)


@dataclass(frozen=True)
class Passage:
    source: str
    section: str
    text: str
    score: float = 0.0

    def as_dict(self) -> dict[str, object]:
        return asdict(self)


def passages(folder: Path = KNOWLEDGE) -> list[Passage]:
    """One passage per `##` section, split by LangChain's Markdown splitter; the document's `#` title and the
    section's title travel with it."""
    splitter = MarkdownHeaderTextSplitter([("#", "title"), ("##", "section")])
    found = []
    for path in sorted(folder.glob("*.md")):
        for part in splitter.split_text(path.read_text(encoding="utf-8")):
            if "section" in part.metadata:
                found.append(Passage(path.name, f"{part.metadata['title']} · {part.metadata['section']}",
                                     " ".join(part.page_content.split())))  # fmt: skip
    return found


class KnowledgeBase:
    def __init__(self, embedder: Embedder, folder: Path = KNOWLEDGE) -> None:
        self.embedder = embedder
        self.passages = passages(folder)
        self.vectors = self._normalised(embedder.embed([f"{p.section}. {p.text}" for p in self.passages]))
        self.words = [stems(f"{p.section} {p.text}") for p in self.passages]

    @staticmethod
    def _normalised(vectors: np.ndarray) -> np.ndarray:
        return vectors / np.clip(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-12, None)

    def search(self, query: str, k: int = TOP_K) -> list[Passage]:
        if not query.strip():
            return []
        cosine = self.vectors @ self._normalised(self.embedder.embed([query]))[0]
        asked = stems(query)
        shared = np.array([len(asked & words) / len(asked) if asked else 0.0 for words in self.words], dtype=np.float32)
        scores = cosine + WORD_WEIGHT * shared
        best = np.argsort(-scores)[:k]
        return [Passage(**{**asdict(self.passages[i]), "score": round(float(scores[i]), 4)}) for i in best]
