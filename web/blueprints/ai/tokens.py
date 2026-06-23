"""Token counting and a simple budgeter for *pre-send* context sizing. Uses a
conservative character heuristic so the app has no extra dependency — exact
token usage and cost come back from the API response itself."""


def count(text):
    if not text:
        return 0
    # heuristic: ~4 chars per token, round up
    return max(1, (len(text) + 3) // 4)


def count_messages(messages):
    total = 0
    for m in messages:
        c = m.get("content")
        if isinstance(c, str):
            total += count(c) + 4  # per-message overhead
        elif isinstance(c, list):
            for part in c:
                total += count(part.get("text", "")) + 4
    return total


def fit(text, max_tokens):
    """Trim text to roughly max_tokens, preserving the start (most relevant)."""
    if max_tokens <= 0:
        return ""
    if count(text) <= max_tokens:
        return text
    # binary-search a character cutoff
    lo, hi = 0, len(text)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if count(text[:mid]) <= max_tokens:
            lo = mid
        else:
            hi = mid - 1
    return text[:lo].rstrip() + " …"
