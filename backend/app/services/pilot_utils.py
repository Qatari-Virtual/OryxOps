import re


def ifc_avatar_url(ifc: str | None) -> str | None:
    """The IFC profile picture for a username or a community profile link."""
    value = (ifc or "").strip()
    if "infiniteflight.com/u/" in value:
        value = value.split("infiniteflight.com/u/")[-1].split("/")[0]
    if not re.fullmatch(r"\w[\w.-]*", value):
        return None
    return f"https://community.infiniteflight.com/user_avatar/community.infiniteflight.com/{value.lower()}/90/1.png"


def get_pilot_avatar(pilot) -> str:
    url = ifc_avatar_url(pilot.ifc)
    if url:
        return url

    seed = pilot.name.replace(" ", "").lower() if pilot.name else "default"
    return f"https://api.dicebear.com/7.x/bottts/svg?seed={seed}"
