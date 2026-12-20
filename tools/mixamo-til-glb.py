# Gjør Mixamo-filer (FBX) om til én .glb med figuren og animasjonene, klar for appen (js/figur.js).
#
# Kjør (Windows):
#   "C:\Program Files\Blender Foundation\Blender 3.0\blender.exe" -b -P tools/mixamo-til-glb.py -- kilder/mixamo assets/figurer/soldat.glb
#   ... -- kilder/mixamo ut.glb --alle      (tar med hver FBX-fil i mappa som et eget klipp – for å se på dem)
#
# I kildemappa: soldat.fbx (figuren) og animasjonene for samme figur. Animasjonene kan ha Mixamo-navnene sine
# («Prone Idle.fbx») eller appens navn («ligge.fbx»); KLIPP under sier hvilke filer som prøves for hvert klipp.
# «With Skin» eller «Without Skin» spiller ingen rolle (figuren i animasjonsfilene kastes), og «In Place» trengs
# ikke: løkkene (løp, gange, kryping) gjøres stillestående her, og farten de var laget for lagres i fila.
#
# Skriptet krymper teksturene (maks 1024 px, JPEG), tar bort normal- og glanskart, reduserer meshen til høyst
# MAKS_TREKANTER og legger hver animasjon på sitt eget NLA-spor, så den får riktig navn i .glb-fila.
import bpy
import json
import os
import sys

MAKS_TREKANTER = 20000
MAKS_TEKSTUR = 1024

# Klipp i appen -> filer som prøves (første som finnes), og om klippet er en løkke som skal stå på stedet.
# «Navn@0.2-0.8» tar bare med den delen av klippet (andel av lengden).
KLIPP = {
    "sta":        (["sta", "idle", "Rifle Idle", "idle aiming"], True),
    "sikte":      (["sikte", "idle aiming", "Rifle Aiming Idle"], True),
    "lope":       (["lope", "Rifle Run", "run forward", "Running"], True),
    "ga":         (["ga", "walk forward", "Rifle Walk", "Walking"], True),
    "kaste":      (["kaste", "Rifle Kneel To Prone", "Crouch To Prone", "Stand To Prone"], False),
    "ligge":      (["ligge", "Prone Idle"], True),
    "reise":      (["reise", "Prone To Crouch Transition", "Rifle Prone To Kneel", "Prone To Stand"], False),
    "skyte_ligg": (["skyte_ligg", "Prone Firing", "Prone Fire"], True),
    "skyte_kne":  (["skyte_kne", "idle crouching aiming", "Kneeling Firing", "Rifle Kneel Fire"], True),
    "kne":        (["kne", "idle crouching"], True),
    "falle":      (["falle", "death from the front", "Death From The Front", "Dying"], False),
    "falle_kne":  (["falle_kne", "death crouching headshot front", "Crouch Death"], False),
    "falle_ligg": (["falle_ligg", "Prone Death"], False),
    "krype":      (["krype", "Prone Forward", "Crawling"], True),
}

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(argv) < 2:
    print("Bruk: blender -b -P tools/mixamo-til-glb.py -- <kildemappe> <ut.glb> [--alle]")
    sys.exit(1)
kilde, ut = os.path.abspath(argv[0]), os.path.abspath(argv[1])
alle = "--alle" in argv

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
filer = {f[:-4].lower(): os.path.join(kilde, f) for f in os.listdir(kilde) if f.lower().endswith(".fbx")}


def importer(fil):
    før = set(bpy.data.objects)
    før_akt = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=fil, automatic_bone_orientation=False, ignore_leaf_bones=False)
    return [o for o in bpy.data.objects if o not in før], [a for a in bpy.data.actions if a not in før_akt]


def rydd():
    try:
        bpy.data.orphans_purge(do_local_ids=True, do_linked_ids=True, do_recursive=True)
    except Exception:
        try:
            bpy.ops.outliner.orphans_purge(do_recursive=True)
        except Exception:
            pass


# --- figuren
figurfil = next((filer[n] for n in ("soldat", "figur", "character") if n in filer), None)
if not figurfil:
    print("Fant ikke soldat.fbx i", kilde)
    sys.exit(1)
objekter, aksjoner = importer(figurfil)
arm = next((o for o in objekter if o.type == "ARMATURE"), None)
mesher = [o for o in objekter if o.type == "MESH"]
if not arm or not mesher:
    print(figurfil, "mangler skjelett eller mesh")
    sys.exit(1)
for a in aksjoner:  # T-posen
    bpy.data.actions.remove(a)
arm.animation_data_create()
arm.animation_data.action = None
hofte = next((pb for pb in arm.pose.bones if pb.name.endswith("Hips")), None)
print("Figur:", arm.name, "ledd:", len(arm.data.bones), "mesher:", [m.name for m in mesher])


def hvile():
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0); pb.scale = (1, 1, 1)


def på_stedet(akt, f0, f1):
    """Fjerner hoftas vannrette forflytning (start i origo, uten drift) og gir farten (m/s) klippet var laget for."""
    if not hofte:
        return 0
    arm.animation_data.action = akt
    pos = {}
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        p = arm.matrix_world @ hofte.head
        pos[f] = (p.x, p.y)
    arm.animation_data.action = None
    d = (pos[f1][0] - pos[f0][0], pos[f1][1] - pos[f0][1])
    fart = (d[0] ** 2 + d[1] ** 2) ** 0.5 / max(1e-3, (f1 - f0) / scene.render.fps)
    tilbake = (arm.matrix_world.to_3x3() @ hofte.bone.matrix_local.to_3x3()).inverted()
    from mathutils import Vector
    sti = 'pose.bones["%s"].location' % hofte.name
    kurver = {fc.array_index: fc for fc in akt.fcurves if fc.data_path == sti}
    for fc in kurver.values():
        for kp in fc.keyframe_points:
            f = int(round(kp.co[0]))
            f = min(f1, max(f0, f))
            u = (f - f0) / max(1, f1 - f0)
            dw = Vector((pos[f0][0] + d[0] * u, pos[f0][1] + d[1] * u, 0))
            dl = tilbake @ dw
            kp.co[1] -= dl[fc.array_index]
            kp.handle_left[1] -= dl[fc.array_index]
            kp.handle_right[1] -= dl[fc.array_index]
    return round(fart, 2)


# --- animasjonene: overføres ledd for ledd i verdensrommet (Copy Transforms + baking), så det spiller ingen rolle
# om animasjonsfila har en annen hvilestilling enn figuren. Hver animasjon legges på sitt eget NLA-spor.
def overfør(kilde_arm, akt, navn, løkke, del_):
    kilde_arm.animation_data_create()
    kilde_arm.animation_data.action = akt
    a0, a1 = akt.frame_range
    f0, f1 = int(round(a0 + (a1 - a0) * del_[0])), int(round(a0 + (a1 - a0) * del_[1]))
    for pb in arm.pose.bones:
        if pb.name in kilde_arm.pose.bones:
            c = pb.constraints.new("COPY_TRANSFORMS")
            c.name = "_mgoy"
            c.target = kilde_arm
            c.subtarget = pb.name
    for o in bpy.context.view_layer.objects:
        o.select_set(o == arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    arm.animation_data.action = None
    bpy.ops.nla.bake(frame_start=f0, frame_end=f1, only_selected=False, visual_keying=True, clear_constraints=True,
                     use_current_action=False, bake_types={"POSE"})
    bpy.ops.object.mode_set(mode="OBJECT")
    ny = arm.animation_data.action
    arm.animation_data.action = None
    hvile()
    fart = på_stedet(ny, f0, f1) if løkke else 0
    hvile()
    ny.name = navn
    ny.use_fake_user = True
    spor = arm.animation_data.nla_tracks.new()
    spor.name = navn
    spor.strips.new(navn, f0, ny)
    return round((f1 - f0) / scene.render.fps, 2), fart


def finn(kandidater):
    for k in kandidater:
        navn, _, del_ = k.partition("@")
        if navn.lower() in filer:
            d = tuple(float(x) for x in del_.split("-")) if del_ else (0.0, 1.0)
            return filer[navn.lower()], d
    return None, None


if alle:
    liste = [(n.replace(" ", "_"), (f, (0.0, 1.0)), True) for n, f in sorted(filer.items()) if f != figurfil]
else:
    liste = [(navn, finn(kand), løkke) for navn, (kand, løkke) in KLIPP.items()]

funnet, farter = [], {}
for navn, (fil, del_), løkke in liste:
    if not fil:
        print("Mangler (hoppes over):", navn)
        continue
    nye_obj, nye_akt = importer(fil)
    kilde_arm = next((o for o in nye_obj if o.type == "ARMATURE"), None)
    if not kilde_arm or not nye_akt:
        print("Ingen animasjon i", fil)
    else:
        akt = max(nye_akt, key=lambda a: len(a.fcurves))
        sek, fart = overfør(kilde_arm, akt, navn, løkke, del_)
        funnet.append((navn, os.path.basename(fil), sek, fart))
        if fart > 0.05:
            farter[navn] = fart
    for o in nye_obj:
        bpy.data.objects.remove(o, do_unlink=True)
    rydd()
for f in funnet:
    print("Klipp: %-11s <- %-36s %5.2f s  %s" % (f[0], f[1], f[2], ("%.2f m/s" % f[3]) if f[3] else ""))
scene["mgoy"] = json.dumps({"fart": farter})

# --- teksturer: krymp, og bare grunnfargen
for img in bpy.data.images:
    try:
        if img.size[0] > MAKS_TEKSTUR or img.size[1] > MAKS_TEKSTUR:
            k = MAKS_TEKSTUR / max(img.size[0], img.size[1])
            img.scale(max(1, int(img.size[0] * k)), max(1, int(img.size[1] * k)))
    except Exception as e:
        print("Tekstur", img.name, e)
for mat in bpy.data.materials:
    if not mat.use_nodes:
        continue
    for lenke in list(mat.node_tree.links):
        if lenke.to_socket.name in ("Normal", "Specular", "Roughness", "Metallic", "Emission"):
            mat.node_tree.links.remove(lenke)

# --- færre trekanter
totalt = 0
for m in mesher:
    m.data.calc_loop_triangles()
    totalt += len(m.data.loop_triangles)
print("Trekanter:", totalt)
if totalt > MAKS_TREKANTER:
    forhold = MAKS_TREKANTER / totalt
    for m in mesher:
        bpy.context.view_layer.objects.active = m
        mod = m.modifiers.new("Reduser", "DECIMATE")
        mod.ratio = forhold
        while m.modifiers[0] != mod:
            bpy.ops.object.modifier_move_up(modifier=mod.name)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    print("Redusert til ca.", MAKS_TREKANTER)

# --- eksport
os.makedirs(os.path.dirname(ut), exist_ok=True)
valg = dict(filepath=ut, export_format="GLB", export_animations=True, export_nla_strips=True, export_skins=True,
            export_morph=False, export_image_format="JPEG", export_yup=True, export_force_sampling=True,
            export_extras=True, export_cameras=False, export_lights=False, export_all_influences=False,
            export_def_bones=True)
try:
    bpy.ops.export_scene.gltf(**valg)
except TypeError as e:
    print("Eksportvalg:", e)
    for k in ("export_def_bones", "export_all_influences", "export_lights", "export_cameras", "export_force_sampling"):
        valg.pop(k, None)
    bpy.ops.export_scene.gltf(**valg)
print("Skrev", ut, round(os.path.getsize(ut) / 1e6, 2), "MB")
