"""The map-saving blueprint, run step by step with a fake clock (needs pyyaml and jinja2): python3 test/blueprint_test.py"""
import datetime as dt
import pathlib
import sys

import jinja2
import yaml

FILE = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parent.parent / "blueprints/automation/save_map.yaml"
INPUT = {"last_clean_end": "sensor.end", "cleaning": "binary_sensor.job", "maps": ["image.ground", "image.up"]}


class Loader(yaml.SafeLoader):
    pass


Loader.add_constructor("!input", lambda loader, node: INPUT[loader.construct_scalar(node)])
bp = yaml.load(FILE.read_text(), Loader)
NOW = dt.datetime(2030, 3, 4, 10, 0, tzinfo=dt.timezone.utc)


def run(end, job="off", idle=130, ground="2030-03-04T09:59:50+00:00", up="2030-02-01T00:00:00+00:00"):
    states = {"binary_sensor.job": job, "image.ground": ground, "image.up": up}
    env = jinja2.Environment()

    def as_timestamp(v, default=None):
        try:
            return dt.datetime.fromisoformat(v).timestamp()
        except (TypeError, ValueError):
            return default

    expand = lambda ids: [{"entity_id": e, "state": states[e]} for e in ids]  # noqa: E731
    env.globals.update(as_timestamp=as_timestamp, now=lambda: NOW, expand=expand)
    v = {"trigger": {"to_state": {"state": end}}}
    show = lambda x: env.from_string(x).render(**v).strip() if isinstance(x, str) and "{" in x else x  # noqa: E731

    def holds(c):
        if c["condition"] == "template":
            return show(c["value_template"]) == "True"
        h, m, s = map(int, c.get("for", "0:0:0").split(":"))
        return states[c["entity_id"]] == c["state"] and idle >= h * 3600 + m * 60 + s

    for k, x in bp["variables"].items():
        v[k] = show(x)
        if k == "end":
            v[k] = int(v[k])
    if not all(holds(c) for c in bp["conditions"]):
        return None
    waited = None
    for step in bp["actions"]:
        if "delay" in step:
            waited = step["delay"]
        elif "condition" in step:
            if not holds(step):
                return None
        elif "variables" in step:
            for k, x in step["variables"].items():
                v[k] = show(x)
        else:
            return step["action"], show(step["target"]["entity_id"]), show(step["data"]["filename"]), waited


JUST = "2030-03-04T09:59:40+00:00"
NAME = f"/media/saros-20-card/{int(dt.datetime.fromisoformat(JUST).timestamp())}.png"
bad = 0
for what, got, want in [
    ("saves under the end time the card looks for, after two minutes", run(JUST), ("image.snapshot", "image.ground", NAME, "00:02:00")),
    ("the floor just cleaned, not the first in the list", run(JUST, ground="2030-01-01T00:00:00+00:00", up="2030-03-04T09:59:50+00:00"), ("image.snapshot", "image.up", NAME, "00:02:00")),
    ("an unavailable map is passed over", run(JUST, ground="unavailable", up="2030-03-04T09:59:50+00:00"), ("image.snapshot", "image.up", NAME, "00:02:00")),
    ("no map at all: nothing", run(JUST, ground="unavailable", up="unknown"), None),
    ("both maps stamped alike, as after a reload: nothing, it could be either", run(JUST, up="2030-03-04T09:59:50+00:00"), None),
    ("no map came in during this clean (the newest is days old): nothing", run(JUST, ground="2030-03-01T09:00:00+00:00"), None),
    ("the last map is from before the clean ended by more than two minutes: nothing", run(JUST, ground="2030-03-04T09:57:30+00:00"), None),
    ("the last map came in just before the end: saved", run(JUST, ground="2030-03-04T09:58:30+00:00"), ("image.snapshot", "image.ground", NAME, "00:02:00")),
    ("a new clean is running: nothing", run(JUST, job="on"), None),
    ("a short clean came and went during the wait: nothing, the map is that one's", run(JUST, idle=50, ground="2030-03-04T10:01:15+00:00"), None),
    ("an old clean coming back after a restart: nothing", run("2030-03-04T09:00:00+00:00"), None),
    ("not a time: nothing", run("garbage"), None),
    ("cleans close together do not wait for each other's two minutes", bp["mode"], "parallel"),
    ("not fired by unknown or unavailable", bp["triggers"], [{"trigger": "state", "entity_id": "sensor.end", "not_to": ["unknown", "unavailable"]}]),
]:
    ok = got == want
    bad += not ok
    print("ok  " if ok else "FAIL", what, "" if ok else f"got {got}")
sys.exit(1 if bad else 0)
