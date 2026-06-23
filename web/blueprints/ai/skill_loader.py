"""Load DocuFons AI capabilities from SKILL.md files."""
import json
import os

from . import skills


def _value(raw):
    raw = raw.strip()
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return raw


def load_skill(path):
    with open(path, "r", encoding="utf-8") as handle:
        source = handle.read().replace("\r\n", "\n")
    if not source.startswith("---\n") or "\n---\n" not in source[4:]:
        raise RuntimeError("SKILL.md requires frontmatter: %s" % path)
    header, system = source[4:].split("\n---\n", 1)
    spec = {}
    for line in header.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, sep, raw = line.partition(":")
        if not sep:
            raise RuntimeError("Invalid SKILL.md frontmatter line: %s" % line)
        spec[key.strip()] = _value(raw)
    skill_id = spec.pop("id", None)
    if not skill_id or not spec.get("label") or not spec.get("kind"):
        raise RuntimeError("SKILL.md requires id, label, and kind: %s" % path)
    spec["system"] = system.strip()
    spec["source"] = path
    skills.register_skill(skill_id, spec)
    return skill_id


def load_all(root, plugin_manifests):
    paths = []
    core = os.path.join(root, "skills")
    if os.path.isdir(core):
        for current, _, files in os.walk(core):
            if "SKILL.md" in files:
                paths.append(os.path.join(current, "SKILL.md"))
    for manifest in plugin_manifests:
        for relative in manifest.get("skills", []):
            paths.append(os.path.join(manifest["asset_root"], relative))
    for path in sorted(set(paths)):
        load_skill(path)
    return paths
