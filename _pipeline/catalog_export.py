# Export catalog (placeable) items from the source scene as individual GLBs.
# Run: blender.exe -b Kanvas_WEB_bake_src.blend -P catalog_export.py
import bpy, bmesh, os, json, time
from mathutils import Vector

ROOT = r"C:\Users\komro\Desktop\kanvas-builder"
OUT = os.path.join(ROOT, "public", "models", "catalog")
os.makedirs(OUT, exist_ok=True)
LOG = open(os.path.join(ROOT, "_pipeline", "log_catalog.txt"), "w", encoding="utf-8")
T0 = time.time()


def log(*a):
    LOG.write("[%6.1fs] " % (time.time() - T0) + " ".join(str(x) for x in a) + "\n"); LOG.flush()


sc = bpy.context.scene
vl = bpy.context.view_layer
# make every collection part of the view layer so all items can be selected
def unexclude(lc):
    lc.exclude = False
    lc.hide_viewport = False
    for c in lc.children:
        unexclude(c)
unexclude(vl.layer_collection)
for o in sc.objects:
    o.hide_set(False); o.hide_viewport = False

def shrink_images(objs, maxsize=1024):
    """Resize textures and re-save them as real PNG files so the glTF exporter can always embed them."""
    tmp = os.path.join(ROOT, "_pipeline", "tmp_img")
    os.makedirs(tmp, exist_ok=True)
    done = set()
    for o in objs:
        for s in o.material_slots:
            if not s.material or not s.material.node_tree:
                continue
            for n in s.material.node_tree.nodes:
                if n.type != "TEX_IMAGE" or not n.image or n.image.name in done:
                    continue
                im = n.image
                done.add(im.name)
                try:
                    w, h = im.size
                    if w == 0 or h == 0:
                        n.image = None; continue
                    if max(w, h) > maxsize:
                        k = maxsize / max(w, h)
                        im.scale(max(1, int(w * k)), max(1, int(h * k)))
                    safe = "".join(c if c.isalnum() else "_" for c in im.name)
                    im.filepath_raw = os.path.join(tmp, safe + ".png")
                    im.file_format = "PNG"
                    im.save()
                except Exception as e:
                    LOG.write(f"image fail {im.name} {e}\n")
                    n.image = None


ITEMS = {
    "bf_one": ["B-One_002"],
    "bf_half": ["B-Half_002"],
    "bf_wall": ["B-Half_001", "B-Link220_001", "B-Link110_001", "B-Link110_002", "B-Cube_001"],
    "bf_tv": ["B-One_003", "B-Half_003", "LCD"],
    "bf_show": ["B-Show_002"],
    "bf_showcase": ["B-Show_001", "B-Show_002", "B-Show_003", "B-Show_004"],
    "bf_reception": ["B-Half_005", "B-One_004"],
    "bf_tvmount": ["B-Half_004", "B-Frame_TV_Mount_001", "B-Frame_Hanger"],
    "sofa_curved": ["Curved sofa", "Cylinder.006", "Vert.021", "pillow"],
    "coffee_table": ["Coffe table"],
    "palm": ["plant_93_02", "plant_93_03.001", "Object001.001"],
    "tree_vase": ["tree.003", "Blue_vase", "soil"],
    "tree_vase_m": ["tree.003", "Blue_vase", "soil"],
    "bf_entrance": ["B-One_001"],
    "dracaena": ["House Plant Dracaena Lemon Lime"],
    "table_plant": ["Indoor Table  Plant"],
    "pritchardia": ["Palm Pritchardia Pacifica Small", "Blue_vase.002", "soil.002"],
    "kiosk": ["Cube.005"],
    "painting_hillside": ["telaio d", "telaio", "Tela", "SCREW.004"],
    "painting_freeform": ["Tela.001", "SCREW.001"],
}
THIN = {"tree_vase": 0.42, "tree_vase_m": 0.06}   # keep this share of leaf cards instead of collapse-decimating (no spikes)
TARGET = {"tree_vase": 10**9, "tree_vase_m": 10**9, "palm": 30000, "dracaena": 30000, "pritchardia": 30000, "sofa_curved": 40000}

import sys
ONLY = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if ONLY:
    ITEMS = {k: v for k, v in ITEMS.items() if k in ONLY}
meta = {}
for key, names in ITEMS.items():
    src = [bpy.data.objects.get(n) for n in names]
    src = [o for o in src if o]
    if not src:
        log("missing", key); continue
    # duplicate with world transform baked, so parents/scales don't matter
    dups = []
    for o in src:
        d = o.copy(); d.data = o.data.copy(); d.parent = None
        d.matrix_world = o.matrix_world.copy()
        sc.collection.objects.link(d)
        for m in list(d.modifiers):
            if m.type in ("SUBSURF", "MULTIRES"):
                d.modifiers.remove(m)
        dups.append(d)
    for o in vl.objects:
        o.select_set(False)
    for d in dups:
        d.select_set(True)
    vl.objects.active = dups[0]
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if key in THIN:
        import random
        random.seed(7)
        for d in dups:
            me = d.data
            if len(me.polygons) < 50000:
                continue
            counts = {}
            for p in me.polygons:
                counts[p.material_index] = counts.get(p.material_index, 0) + 1
            leaf = max(counts, key=counts.get)
            bm = bmesh.new(); bm.from_mesh(me)
            seen, kill = set(), []
            for f in bm.faces:
                if f.index in seen or f.material_index != leaf:
                    continue
                island, stack = [], [f]
                seen.add(f.index)
                while stack:
                    g = stack.pop(); island.append(g)
                    for e in g.edges:
                        for h in e.link_faces:
                            if h.index not in seen and h.material_index == leaf:
                                seen.add(h.index); stack.append(h)
                if random.random() > THIN[key]:
                    kill += island
            bmesh.ops.delete(bm, geom=kill, context="FACES")
            bm.to_mesh(me); bm.free()
            log("thinned", d.name, len(me.polygons))
    tri = sum(len(p.vertices) - 2 for d in dups for p in d.data.polygons)
    tgt = TARGET.get(key, 60000)
    if tri > tgt:
        for d in dups:
            t = sum(len(p.vertices) - 2 for p in d.data.polygons)
            if t > 2000:
                m = d.modifiers.new("dec", "DECIMATE"); m.ratio = max(0.03, tgt / tri)
                vl.objects.active = d
                bpy.ops.object.modifier_apply(modifier="dec")
    shrink_images(dups, 1024)
    pts = [d.matrix_world @ Vector(c) for d in dups for c in d.bound_box]
    mn = Vector([min(p[i] for p in pts) for i in range(3)])
    mx = Vector([max(p[i] for p in pts) for i in range(3)])
    for d in dups:
        d.select_set(True)
    path = os.path.join(OUT, key + ".glb")
    kw = dict(filepath=path, use_selection=True, export_format="GLB", export_apply=True, export_yup=True,
              export_cameras=False, export_lights=False, export_image_format="WEBP",
              export_draco_mesh_compression_enable=True)
    try:
        bpy.ops.export_scene.gltf(**kw)
    except TypeError:
        kw.pop("export_image_format"); bpy.ops.export_scene.gltf(**kw)
    mats = sorted({s.material.name for d in dups for s in d.material_slots if s.material})
    meta[key] = {"size": [round(mx.x - mn.x, 3), round(mx.z - mn.z, 3), round(mx.y - mn.y, 3)],
                 "tris": sum(len(p.vertices) - 2 for d in dups for p in d.data.polygons), "materials": mats,
                 "kb": os.path.getsize(path) // 1024}
    log(key, meta[key])
    for d in dups:
        bpy.data.objects.remove(d)
json.dump(meta, open(os.path.join(ROOT, "_pipeline", "catalog_meta.json"), "w"), indent=1)
log("DONE")
