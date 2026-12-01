"""Post-process exported GLBs: drop material references to textures whose image failed to export.
Usage: python fix_glb.py file1.glb [file2.glb ...]
"""
import json, struct, sys


def fix(path):
    d = open(path, "rb").read()
    magic, ver, total = struct.unpack("<III", d[:12])
    jlen, jtype = struct.unpack("<II", d[12:20])
    j = json.loads(d[20:20 + jlen])
    rest = d[20 + jlen:]
    tex = j.get("textures", [])
    bad = {i for i, t in enumerate(tex) if "source" not in t and not any("source" in v for v in t.get("extensions", {}).values())}
    if not bad:
        return 0
    removed = 0

    def walk(o):
        nonlocal removed
        if isinstance(o, dict):
            for k in list(o.keys()):
                v = o[k]
                if isinstance(v, dict) and set(v.keys()) >= {"index"} and isinstance(v.get("index"), int) and k.lower().endswith("texture") and v["index"] in bad:
                    del o[k]; removed += 1
                else:
                    walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(j.get("materials", []))
    js = json.dumps(j, separators=(",", ":")).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    out = struct.pack("<III", magic, ver, 12 + 8 + len(js) + len(rest)) + struct.pack("<II", len(js), jtype) + js + rest
    open(path, "wb").write(out)
    return removed


if __name__ == "__main__":
    for p in sys.argv[1:]:
        print(p, fix(p))
