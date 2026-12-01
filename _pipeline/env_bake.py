# Kanvas web export pipeline: prepare static environment, bake lighting into atlases, export GLBs.
# Run:  blender.exe -b Kanvas_WEB_bake_src.blend -P env_bake.py -- <samples> <res> <stages>
#   stages: comma list of prep,bake,export  (default all)
import bpy, bmesh, sys, os, json, math, time
from mathutils import Vector

ROOT = r"C:\Users\komro\Desktop\kanvas-builder"
OUT_MODELS = os.path.join(ROOT, "public", "models")
OUT_TEX = os.path.join(ROOT, "public", "textures")
OUT_DATA = os.path.join(ROOT, "src", "data")
for d in (OUT_MODELS, OUT_TEX, OUT_DATA):
    os.makedirs(d, exist_ok=True)
LOG = open(os.path.join(ROOT, "_pipeline", "log_env.txt"), "a", encoding="utf-8")
T0 = time.time()


def log(*a):
    LOG.write("[%6.1fs] " % (time.time() - T0) + " ".join(str(x) for x in a) + "\n")
    LOG.flush()


argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
SAMPLES = int(argv[0]) if len(argv) > 0 else 256
RES = int(argv[1]) if len(argv) > 1 else 4096
STAGES = (argv[2] if len(argv) > 2 else "prep,bake,export").split(",")
log("START samples", SAMPLES, "res", RES, "stages", STAGES)

sc = bpy.context.scene
vl = bpy.context.view_layer

# ---------------------------------------------------------------- geometry constants (Blender Z-up)
CROP = dict(x0=-12.6, x1=17.8, y0=-10.6, y1=19.4, z1=9.6)
BX0, BX1 = -6.25, 5.85      # building (Kanvas unit) x-range
YL = 1.30                    # lobby / projection room partition
YF = 6.73                    # front facade
ZU = 4.62                    # ground floor ceiling
ROOM_W = float(argv[3]) if len(argv) > 3 else 450
LOBBY_W = float(argv[4]) if len(argv) > 4 else 450
ZONE_EXPOSURE = {"room": 0.8, "lobby": 0.6, "upper": 0.6, "exterior": 0.0, "ground": 0.0}
HI_RES = int(argv[5]) if len(argv) > 5 else RES
ZONE_RES = {"room": HI_RES, "lobby": HI_RES, "exterior": RES, "ground": RES, "upper": max(1024, RES // 4)}

FOLIAGE = {"Indoor Table  Plant"}
DOOR_LEAVES = {"AM109_028_00", "AM109_028_03", "AM109_028_004", "AM109_028_005"}
# removable "venue default" items: exported via catalog_export.py, placed by default, not baked
DEFAULTS = {
    "tree_left": ("tree_vase", ["tree.001", "Blue_vase.001", "soil.001"]),
    "tree_right": ("tree_vase", ["tree.003", "Blue_vase", "soil"]),
    "bframe_entrance": ("bf_entrance", ["B-One_001"]),
    "sofa": ("sofa_curved", ["Curved sofa", "Cylinder.006", "Vert.021", "pillow", "pillow.001"]),
    "coffee": ("coffee_table", ["Coffe table"]),
    "palm_a": ("palm", ["plant_93_02", "plant_93_03.001", "Object001.001"]),
    "palm_b": ("palm", ["plant_93_02.001", "plant_93_03.002", "Object001.002"]),
    "palm_c": ("palm", ["plant_93_02.002", "Object001.003"]),
    "pritchardia": ("pritchardia", ["Palm Pritchardia Pacifica Small", "Blue_vase.002", "soil.002"]),
    "dracaena": ("dracaena", ["House Plant Dracaena Lemon Lime"]),
}
DEFAULT_OBJS = {n: k for k, (_, ns) in DEFAULTS.items() for n in ns}
REMOVE = {"Plane.003", "Falling Plant", "Base LEAF", "Steam1", "Steam2", "Steam3", "Steam4", "Steam5"}
SPECIAL = {"simply_cloth__0": "banner"}
GLASS_MATS = ("Glass Clear", "Glass - Optimized", "Glass Safety")


def in_painting(o):
    return any("Painting" in c.name for c in o.users_collection)


def is_catalog(o):
    n = o.name
    if n.startswith("B-") and n != "B-One_001":
        return True
    if n == "LCD":
        return True
    return in_painting(o)


def is_glass(o):
    ms = [s.material.name for s in o.material_slots if s.material]
    return bool(ms) and all(m.startswith(GLASS_MATS) for m in ms)


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def wbbox(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    return Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)])


def coll(name):
    c = bpy.data.collections.get(name)
    if not c:
        c = bpy.data.collections.new(name)
        sc.collection.children.link(c)
    return c


def select_only(objs, active=None):
    for o in vl.objects:
        o.select_set(False)
    objs = [o for o in objs if o.name in vl.objects]
    for o in objs:
        o.select_set(True)
    vl.objects.active = active if (active and active.name in vl.objects) else (objs[0] if objs else None)


def zone_of(p):
    x, y, z = p
    inside = BX0 < x < BX1 and -9.95 < y < YF
    if not inside:
        return "exterior"
    if z >= ZU:
        return "upper"
    return "room" if y < YL else "lobby"


def in_crop(p):
    x, y, z = p
    if not (CROP["x0"] < x < CROP["x1"] and CROP["y0"] < y < CROP["y1"] and z < CROP["z1"]):
        return False
    # drop hidden insides / backs of neighbouring units
    if y < 6.55 and (x > 6.4 or x < -6.45):
        return False
    if y < -9.95:
        return False
    return True


# ====================================================================== PREP
def prep():
    # make everything real & single user
    bpy.ops.object.mode_set(mode="OBJECT") if bpy.context.object and bpy.context.object.mode != "OBJECT" else None
    for o in list(sc.objects):
        o.hide_set(False)
        o.hide_viewport = False
    for o in sc.objects:
        for m in list(getattr(o, "modifiers", [])):
            if m.type in ("SUBSURF", "MULTIRES"):
                o.modifiers.remove(m)
    select_only([o for o in sc.objects if o.type == "MESH"])
    bpy.ops.object.make_single_user(object=True, obdata=True, material=False)
    bpy.ops.object.convert(target="MESH")

    groups = {"catalog": [], "foliage": [], "glass": [], "special": [], "bake": [], "hidden": [], "defaults": [], "projectors": []}
    defaults_out = []
    for key, (cid, names) in DEFAULTS.items():
        objs = [bpy.data.objects[n] for n in names if n in bpy.data.objects]
        if not objs:
            continue
        pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
        mn = Vector([min(p[i] for p in pts) for i in range(3)]); mx = Vector([max(p[i] for p in pts) for i in range(3)])
        cx, cy = (mn.x + mx.x) / 2, (mn.y + mx.y) / 2
        defaults_out.append({"key": key, "id": cid, "p": [round(cx, 3), round(max(0.0, mn.z), 3), round(-cy, 3)], "r": 0})
    with open(os.path.join(ROOT, "public", "data", "defaults.json"), "w") as f:
        json.dump(defaults_out, f, indent=1)
    for o in list(sc.objects):
        if o.type != "MESH":
            continue
        if o.hide_render or o.name not in vl.objects:
            groups["hidden"].append(o.name); continue
        if o.name in DOOR_LEAVES or o.name in REMOVE:   # doors open, stray hanging plant removed
            bpy.data.objects.remove(o); continue
        if o.name in DEFAULT_OBJS:
            o.hide_render = True; groups["defaults"].append(o.name); continue
        if o.name.startswith("Object_") or o.name == "Cube.005":   # projectors + kiosk -> real-time materials
            groups["projectors"].append(o.name); continue
        if is_catalog(o):
            o.hide_render = True; groups["catalog"].append(o.name); continue
        mn, mx = wbbox(o)
        c = (mn + mx) / 2
        whole_out = mx.x < CROP["x0"] or mn.x > CROP["x1"] or mn.y > CROP["y1"] or mx.y < CROP["y0"]
        whole_out = whole_out or (mn.x > 5.95 and o.name != "Plane")   # neighbouring unit
        if whole_out:
            bpy.data.objects.remove(o); continue
        if o.name in FOLIAGE:
            groups["foliage"].append(o.name)
        elif o.name in SPECIAL:
            groups["special"].append(o.name)
        elif is_glass(o):
            groups["glass"].append(o.name)
        else:
            groups["bake"].append(o.name)
    log("groups", {k: len(v) for k, v in groups.items()})

    # decimate heavy meshes
    def decimate(o, target):
        t = tris(o)
        if t <= target:
            return
        m = o.modifiers.new("dec", "DECIMATE")
        m.ratio = max(0.02, target / t)
        m.use_collapse_triangulate = True
        select_only([o])
        bpy.ops.object.modifier_apply(modifier=m.name)
        log("decimated", o.name, t, "->", tris(o))

    for n in groups["bake"]:
        o = bpy.data.objects[n]
        t = tris(o)
        decimate(o, 40000 if n.startswith("curtain") else 16000)
    for n in groups["projectors"]:
        o = bpy.data.objects[n]
        decimate(o, max(300, int(tris(o) * 0.4)))
    for n in groups["foliage"]:
        o = bpy.data.objects[n]
        decimate(o, 22000)

    # bisect + split bake objects by zone, crop
    planes = [((0, YL, 0), (0, 1, 0)), ((0, YF, 0), (0, 1, 0)), ((0, 0, ZU), (0, 0, 1)),
              ((BX0, 0, 0), (1, 0, 0)), ((BX1, 0, 0), (1, 0, 0)),
              ((CROP["x0"], 0, 0), (1, 0, 0)), ((CROP["x1"], 0, 0), (1, 0, 0)),
              ((0, CROP["y1"], 0), (0, 1, 0)), ((6.4, 0, 0), (1, 0, 0)), ((-6.45, 0, 0), (1, 0, 0)),
              ((0, 6.55, 0), (0, 1, 0)), ((5.95, 0, 0), (1, 0, 0))]
    zcols = {z: coll("Z_" + z) for z in ZONE_RES}
    split_count = 0
    for n in list(groups["bake"]):
        o = bpy.data.objects[n]
        me = o.data
        me.use_auto_texspace = False
        mw = o.matrix_world
        imw = mw.inverted()
        mn, mx = wbbox(o)
        bm = bmesh.new()
        bm.from_mesh(me)
        for co, no in planes:
            cov, nov = Vector(co), Vector(no)
            # does the plane cross the bbox?
            d0 = min((Vector((x, y, z)) - cov).dot(nov) for x in (mn.x, mx.x) for y in (mn.y, mx.y) for z in (mn.z, mx.z))
            d1 = max((Vector((x, y, z)) - cov).dot(nov) for x in (mn.x, mx.x) for y in (mn.y, mx.y) for z in (mn.z, mx.z))
            if d0 < -1e-4 and d1 > 1e-4:
                lco = imw @ cov
                lno = (mw.to_3x3().transposed() @ nov).normalized()
                geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
                bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=lco, plane_no=lno)
        # classify
        fz = {}
        dead = []
        for f in bm.faces:
            p = mw @ f.calc_center_median()
            # drop the neighbouring unit (its facade overlaps Kanvas' own) – a clean block replaces it on the web
            if not in_crop(p) or (n != "Plane" and p.x > 5.95):
                dead.append(f); continue
            z = "ground" if n == "Plane" else zone_of(p)
            fz.setdefault(z, []).append(f.index)
        if dead:
            bmesh.ops.delete(bm, geom=dead, context="FACES")
        bm.faces.ensure_lookup_table()
        bm.to_mesh(me)
        bm.free()
        # recompute classification on the cleaned mesh
        zones = {}
        for p in me.polygons:
            wp = mw @ p.center
            z = "ground" if n == "Plane" else zone_of(wp)
            zones.setdefault(z, []).append(p.index)
        if not zones:
            bpy.data.objects.remove(o); continue
        for z, idx in zones.items():
            if len(zones) == 1:
                no = o
            else:
                no = o.copy(); no.data = me.copy(); no.name = f"{n}__{z}"
                keep = set(idx)
                bm2 = bmesh.new(); bm2.from_mesh(no.data)
                bmesh.ops.delete(bm2, geom=[f for f in bm2.faces if f.index not in keep], context="FACES")
                bm2.to_mesh(no.data); bm2.free()
                split_count += 1
            for c in list(no.users_collection):
                c.objects.unlink(no)
            zcols[z].objects.link(no)
            no["zone"] = z
        if len(zones) > 1:
            bpy.data.objects.remove(o)
    log("split pieces", split_count)

    # lightmap UVs: per-object smart project, rescale to world area, then multi-object pack per zone
    sc.tool_settings.use_uv_select_sync = True
    for z, c in zcols.items():
        objs = [o for o in c.objects if o.type == "MESH" and len(o.data.polygons)]
        if not objs:
            continue
        for o in objs:
            me = o.data
            if not me.uv_layers:
                me.uv_layers.new(name="UVMap")
            render_idx = next((i for i, l in enumerate(me.uv_layers) if l.active_render), 0)
            lm = me.uv_layers.get("LM") or me.uv_layers.new(name="LM")
            me.uv_layers[render_idx].active_render = True
            me.uv_layers.active = lm
            select_only([o])
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0,
                                     correct_aspect=True, scale_to_bounds=False)
            bpy.ops.object.mode_set(mode="OBJECT")
            # rescale uv to world area
            lmd = me.uv_layers["LM"].data
            mw = o.matrix_world
            aw = auv = 0.0
            for p in me.polygons:
                vs = [mw @ me.vertices[v].co for v in p.vertices]
                for i in range(1, len(vs) - 1):
                    aw += (vs[i] - vs[0]).cross(vs[i + 1] - vs[0]).length / 2
                us = [lmd[li].uv for li in p.loop_indices]
                for i in range(1, len(us) - 1):
                    a, b, cc = us[0], us[i], us[i + 1]
                    auv += abs((b.x - a.x) * (cc.y - a.y) - (cc.x - a.x) * (b.y - a.y)) / 2
            if auv > 0 and aw > 0:
                f = math.sqrt(aw / auv)
                for d in lmd:
                    d.uv = d.uv * f
        select_only(objs)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        margin = 10.0 / ZONE_RES[z]
        bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=margin)
        bpy.ops.object.mode_set(mode="OBJECT")
        log("uv packed zone", z, len(objs), "objects", sum(tris(o) for o in objs), "tris")

    # ---- export data: surfaces, camera path, zones
    surfaces = {}

    def face_rect(objname, normal, matname=None):
        o = bpy.data.objects.get(objname)
        if not o:
            return None
        mw = o.matrix_world
        nv = Vector(normal)
        pts = []
        for p in o.data.polygons:
            wn = (mw.to_3x3() @ p.normal).normalized()
            if wn.dot(nv) < 0.95:
                continue
            if matname and o.material_slots[p.material_index].material.name != matname:
                continue
            pts += [mw @ o.data.vertices[v].co for v in p.vertices]
        if not pts:
            return None
        mn = [min(p[i] for p in pts) for i in range(3)]
        mx = [max(p[i] for p in pts) for i in range(3)]
        return {"min": [round(v, 4) for v in mn], "max": [round(v, 4) for v in mx], "normal": list(normal)}

    # projection walls (original objects may have been renamed by split -> search by prefix)
    def find(prefix):
        for o in sc.objects:
            if o.name == prefix or o.name.startswith(prefix + "__"):
                yield o.name

    for key, prefix, nrm in [("wall_left", "Box023", (-1, 0, 0)), ("wall_right", "Box024", (1, 0, 0)),
                             ("wall_back", "Box025", (0, 1, 0)), ("tv_lobby", "Box018", (1, 0, 0))]:
        best = None
        for n in find(prefix):
            r = face_rect(n, nrm)
            if r:
                if best:
                    best["min"] = [min(a, b) for a, b in zip(best["min"], r["min"])]
                    best["max"] = [max(a, b) for a, b in zip(best["max"], r["max"])]
                else:
                    best = r
        surfaces[key] = best
    for n in find("Cube.005"):
        for nrm in [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0)]:
            r = face_rect(n, nrm, "Material.012")
            if r:
                surfaces.setdefault("kiosk_candidates", []).append(r)
    with open(os.path.join(OUT_DATA, "surfaces_raw.json"), "w") as f:
        json.dump(surfaces, f, indent=1)

    cam = bpy.data.objects.get("Camera")
    path = []
    if cam:
        for fr in range(sc.frame_start, sc.frame_end + 1, 10):
            sc.frame_set(fr)
            m = cam.matrix_world
            d = m.to_3x3() @ Vector((0, 0, -1))
            path.append({"f": fr, "p": [round(v, 3) for v in m.translation], "d": [round(v, 3) for v in d]})
        with open(os.path.join(OUT_DATA, "camera_path_raw.json"), "w") as f:
            json.dump({"fps": sc.render.fps, "lens": cam.data.lens, "sensor": cam.data.sensor_width, "path": path}, f)
    with open(os.path.join(ROOT, "_pipeline", "groups.json"), "w") as f:
        json.dump(groups, f, indent=1)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(bpy.data.filepath), "Kanvas_WEB_prepped.blend"))
    log("prep done")


# ====================================================================== BAKE
def bake():
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.refresh_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    sc.render.engine = "CYCLES"
    sc.cycles.device = "GPU"
    sc.cycles.samples = SAMPLES
    log("devices", [(d.name, d.type, d.use) for d in prefs.devices], sc.cycles.device)
    sc.cycles.use_denoising = False
    sc.render.bake.margin = 16
    sc.render.bake.use_pass_direct = True
    sc.render.bake.use_pass_indirect = True
    sc.render.bake.use_pass_diffuse = True
    sc.render.bake.use_pass_glossy = False
    sc.render.bake.use_pass_transmission = True
    sc.render.bake.use_pass_emit = True
    sc.render.image_settings.file_format = "JPEG"
    sc.render.image_settings.quality = 90
    sc.render.image_settings.color_management = "FOLLOW_SCENE"

    # world fog looks nice in renders but has no place in a lightmap
    w = sc.world
    if w and w.node_tree:
        for n in w.node_tree.nodes:
            if n.type == "OUTPUT_WORLD":
                for l in list(n.inputs["Volume"].links):
                    w.node_tree.links.remove(l)
                    log("removed world volume")
    # interior ceiling lights (the original Corona lights did not survive the import)
    def add_area(name, loc, size, power, color=(1.0, 0.94, 0.86)):
        if name in bpy.data.objects:
            return
        ld = bpy.data.lights.new(name, "AREA")
        ld.shape = "SQUARE"; ld.size = size; ld.energy = power; ld.color = color
        ob = bpy.data.objects.new(name, ld)
        ob.location = loc
        sc.collection.objects.link(ob)
    for i, x in enumerate((-3.8, -0.2, 3.4)):
        for j, y in enumerate((-7.6, -4.2, -0.9)):
            add_area(f"_bake_room_{i}{j}", (x, y, 3.70), 1.2, ROOM_W)
    for i, x in enumerate((-4.4, -2.2, 0.0)):
        for j, y in enumerate((2.6, 5.2)):
            add_area(f"_bake_lobby_{i}{j}", (x, y, 4.30), 1.0, LOBBY_W)
    default_mat = bpy.data.materials.get("_default_bake") or bpy.data.materials.new("_default_bake")
    default_mat.use_nodes = True

    for z, res in ZONE_RES.items():
        c = bpy.data.collections.get("Z_" + z)
        objs = [o for o in c.objects if o.type == "MESH" and len(o.data.polygons)] if c else []
        if not objs:
            continue
        # one object per zone -> one bake session (Blender bakes every selected object separately)
        for o in objs:
            me = o.data
            rname = next((l.name for l in me.uv_layers if l.active_render and l.name != "LM"), None)
            if rname is None:
                rname = next((l.name for l in me.uv_layers if l.name != "LM"), None)
            for nm in [l.name for l in me.uv_layers if l.name not in ("LM", rname)]:
                me.uv_layers.remove(me.uv_layers[nm])
            if rname is None:
                me.uv_layers.new(name="UVMap")
            else:
                me.uv_layers[rname].name = "UVMap"
        if len(objs) > 1:
            select_only(objs)
            bpy.ops.object.join()
            objs = [vl.objects.active]
            objs[0].name = "ENVZ_" + z
        objs[0].data.uv_layers["UVMap"].active_render = True
        objs[0].data.uv_layers.active = objs[0].data.uv_layers["LM"]
        log("joined zone", z, len(objs[0].data.polygons), "faces", len(objs[0].data.uv_layers), "uv layers")
        img = bpy.data.images.new("LM_" + z, res, res, float_buffer=True, alpha=False)
        mats = set()
        for o in objs:
            if not o.material_slots:
                o.data.materials.append(default_mat)
            for s in o.material_slots:
                if not s.material:
                    s.material = default_mat
                mats.add(s.material)
        for m in mats:
            m.use_nodes = True
            nt = m.node_tree
            # metals bake black in a diffuse-only lightmap -> bake them as their matte base colour
            for n in nt.nodes:
                if n.type == "BSDF_PRINCIPLED":
                    for l in list(n.inputs["Metallic"].links):
                        nt.links.remove(l)
                    n.inputs["Metallic"].default_value = 0.0
            tn = nt.nodes.get("__bake_tex") or nt.nodes.new("ShaderNodeTexImage")
            tn.name = "__bake_tex"
            tn.image = img
            uvn = nt.nodes.get("__bake_uv") or nt.nodes.new("ShaderNodeUVMap")
            uvn.name = "__bake_uv"
            uvn.uv_map = "LM"
            if not tn.inputs[0].links:
                nt.links.new(uvn.outputs[0], tn.inputs[0])
            for n in nt.nodes:
                n.select = False
            tn.select = True
            nt.nodes.active = tn
        select_only(objs)
        t = time.time()
        bpy.ops.object.bake(type="COMBINED", use_clear=True, margin=16, target="IMAGE_TEXTURES")
        log("baked", z, res, "in %.1fs" % (time.time() - t))
        sc.view_settings.exposure = ZONE_EXPOSURE.get(z, 0.0)
        img.save_render(os.path.join(OUT_TEX, f"lm_{z}.jpg"), scene=sc)
        sc.view_settings.exposure = 0.0
        for m in mats:
            n = m.node_tree.nodes.get("__bake_tex")
            if n:
                n.image = None
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(bpy.data.filepath), "Kanvas_WEB_prepped.blend"))
    log("bake done")


# ====================================================================== EXPORT
def gltf_export(path, objs, materials="EXPORT", draco=True, img_fmt="WEBP"):
    select_only(objs)
    kw = dict(filepath=path, use_selection=True, export_format="GLB", export_apply=True,
              export_yup=True, export_texcoords=True, export_normals=True,
              export_cameras=False, export_lights=False, export_materials=materials,
              export_draco_mesh_compression_enable=draco, export_draco_mesh_compression_level=6)
    if materials == "EXPORT":
        kw["export_image_format"] = img_fmt
    try:
        bpy.ops.export_scene.gltf(**kw)
    except TypeError as e:
        log("export kw issue", e)
        kw.pop("export_image_format", None)
        bpy.ops.export_scene.gltf(**kw)
    log("exported", os.path.basename(path), os.path.getsize(path) // 1024, "KB")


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


def export():
    groups = json.load(open(os.path.join(ROOT, "_pipeline", "groups.json")))
    for z in ZONE_RES:
        c = bpy.data.collections.get("Z_" + z)
        objs = [o for o in c.objects if o.type == "MESH" and len(o.data.polygons)] if c else []
        if not objs:
            continue
        select_only(objs)
        bpy.ops.object.join()
        o = vl.objects.active
        o.name = "ENV_" + z
        me = o.data
        for l in [l for l in me.uv_layers if l.name != "LM"]:
            me.uv_layers.remove(l)
        me.materials.clear()
        m = bpy.data.materials.get("BAKED_" + z) or bpy.data.materials.new("BAKED_" + z)
        me.materials.append(m)
        gltf_export(os.path.join(OUT_MODELS, f"env_{z}.glb"), [o], materials="PLACEHOLDER")
    gl = [bpy.data.objects[n] for n in groups["glass"] if n in bpy.data.objects]
    if gl:
        gltf_export(os.path.join(OUT_MODELS, "glass.glb"), gl, materials="PLACEHOLDER")
    pr = [bpy.data.objects[n] for n in groups.get("projectors", []) if n in bpy.data.objects]
    if pr:
        shrink_images(pr, 1024)
        gltf_export(os.path.join(OUT_MODELS, "projectors.glb"), pr, materials="EXPORT")
    fo = [bpy.data.objects[n] for n in groups["foliage"] if n in bpy.data.objects]
    shrink_images(fo, 1024)
    gltf_export(os.path.join(OUT_MODELS, "foliage.glb"), fo)
    for n in groups["special"]:
        o = bpy.data.objects.get(n)
        if o:
            shrink_images([o], 1024)
            gltf_export(os.path.join(OUT_MODELS, f"special_{SPECIAL[n]}.glb"), [o])
    # sky
    w = sc.world
    if w and w.use_nodes:
        for n in w.node_tree.nodes:
            if n.type == "TEX_ENVIRONMENT" and n.image:
                im = n.image.copy()
                im.scale(4096, 2048)
                im.save_render(os.path.join(OUT_TEX, "sky.jpg"), scene=sc)
                log("sky saved", n.image.name)
                break
    log("export done")


if "prep" in STAGES:
    prep()
if "bake" in STAGES:
    bake()
if "export" in STAGES:
    export()
log("ALL DONE")
