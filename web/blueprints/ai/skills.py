"""Runtime registry for declarative AI capabilities loaded from SKILL.md."""

SKILLS = {}


def get(skill_id):
    if not SKILLS:
        raise RuntimeError("No AI skills have been loaded")
    return SKILLS.get(skill_id or "answer", SKILLS["answer"])


def register_skill(skill_id, spec):
    SKILLS[skill_id] = spec
    return skill_id


def skill_for_focus(block_type):
    if not block_type:
        return None
    for skill_id, spec in SKILLS.items():
        if spec.get("focus_type") == block_type:
            return skill_id
    return None
