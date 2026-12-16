import bpy, math, sys
from mathutils import Vector

OUT = sys.argv[1]; WHICH = sys.argv[2]; RES = int(sys.argv[3]) if len(sys.argv) > 3 else 512
HDRI = bpy.utils.system_resource('DATAFILES', path='studiolights/world/studio.exr') or sys.argv[4]
FONT = '/usr/share/fonts/opentype/inter/InterDisplay-Bold.otf'

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c) + (1,)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = 160; s.cycles.use_denoising = True
    s.render.resolution_x = s.render.resolution_y = RES; s.render.film_transparent = True
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; nt = w.node_tree
    env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(HDRI)
    nt.links.new(env.outputs[0], nt.nodes['Background'].inputs[0]); nt.nodes['Background'].inputs[1].default_value = 0.7
    return s

def mat(name, col, metal=0.0, rough=0.4, noise=0.0, ns=40.0, coat=0.0, emit=0.0, alpha=1.0, trans=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = col; b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    b.inputs['Coat Weight'].default_value = coat
    if trans: b.inputs['Transmission Weight'].default_value = trans
    if emit: b.inputs['Emission Color'].default_value = col; b.inputs['Emission Strength'].default_value = emit
    if noise:   # grime: darken colour and raise roughness in blotches
        tc = nt.nodes.new('ShaderNodeTexCoord'); n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = ns; n.inputs['Detail'].default_value = 8
        nt.links.new(tc.outputs['Object'], n.inputs['Vector'])
        mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.inputs['Factor'].default_value = noise
        mix.inputs['A'].default_value = col; dark = tuple(c * 0.45 for c in col[:3]) + (1,)
        cr = nt.nodes.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].position = 0.35; cr.color_ramp.elements[1].position = 0.7
        nt.links.new(n.outputs['Fac'], cr.inputs['Fac'])
        mix2 = nt.nodes.new('ShaderNodeMix'); mix2.data_type = 'RGBA'; mix2.inputs['A'].default_value = col; mix2.inputs['B'].default_value = dark
        nt.links.new(cr.outputs['Color'], mix2.inputs['Factor'])
        mix.inputs['Factor'].default_value = noise; nt.links.new(mix2.outputs['Result'], mix.inputs['B'])
        nt.links.new(mix.outputs['Result'], b.inputs['Base Color'])
        bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.25 * noise
        nt.links.new(n.outputs['Fac'], bump.inputs['Height']); nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m

def finish(o, m, bw=0.02, seg=3, smooth=True):
    if bw:
        md = o.modifiers.new('b', 'BEVEL'); md.width = bw; md.segments = seg; md.limit_method = 'ANGLE'; md.harden_normals = True
    bpy.context.view_layer.objects.active = o
    if smooth: bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    if m: o.data.materials.append(m)
    return o

def cyl(r, d, loc=(0,0,0), rot=(0,0,0), v=64, m=None, bw=0.02, r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d, location=loc, rotation=rot, vertices=v, end_fill_type='TRIFAN')
    else:
        bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=d, location=loc, rotation=rot, vertices=v, end_fill_type='TRIFAN')
    return finish(bpy.context.object, m, bw)

def cube(sz, loc, rot=(0,0,0), m=None, bw=0.02):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.scale = sz; bpy.ops.object.transform_apply(scale=True)
    return finish(o, m, bw)

def sphere(r, loc, m=None, scale=(1,1,1)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=48, ring_count=24)
    o = bpy.context.object; o.scale = scale; bpy.ops.object.shade_smooth()
    if m: o.data.materials.append(m)
    return o

def torus(R, r, loc, rot=(0,0,0), m=None):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc, rotation=rot, major_segments=64, minor_segments=16)
    o = bpy.context.object; bpy.ops.object.shade_smooth()
    if m: o.data.materials.append(m)
    return o

def rod(a, b, r, m=None, v=24, bw=0.0, r2=None):
    a, b = Vector(a), Vector(b); d = b - a
    o = cyl(r, d.length, (a + b) / 2, m=m, v=v, bw=bw, r2=r2)
    o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = d.to_track_quat('Z', 'Y')
    return o

def text(t, size, loc, rot, m, depth=0.01):
    bpy.ops.object.text_add(location=loc, rotation=rot); o = bpy.context.object
    o.data.body = t; o.data.font = bpy.data.fonts.load(FONT); o.data.size = size; o.data.extrude = depth
    o.data.align_x = 'CENTER'; o.data.align_y = 'CENTER'; o.data.materials.append(m)
    return o

def aim(o, target): o.rotation_euler = (Vector(target) - o.location).to_track_quat('-Z', 'Y').to_euler()

def lights_cam(s, ortho, target, cam, key=(-2.5, -3, 5), keyE=700):
    bpy.ops.object.light_add(type='AREA', location=key); k = bpy.context.object; k.data.energy = keyE; k.data.size = 2.5; aim(k, target)
    bpy.ops.object.light_add(type='AREA', location=(3, 3.5, 3)); r = bpy.context.object; r.data.energy = 450; r.data.size = 2; r.data.color = (1, .8, .6); aim(r, target)
    bpy.ops.object.camera_add(location=cam); c = bpy.context.object; s.camera = c
    c.data.type = 'ORTHO'; c.data.ortho_scale = ortho
    c.rotation_euler = (Vector(cam) - Vector(target)).to_track_quat('Z', 'Y').to_euler()

ORANGE = lin('#ff7a3d')

# ---------------------------------------------------------------- manhole cover
def sewer(s):
    iron = mat('iron', lin('#5b5f5c'), metal=0.7, rough=0.55, noise=0.8, ns=18)
    iron_hi = mat('ironhi', lin('#8d918d'), metal=0.75, rough=0.35, noise=0.4, ns=30)
    rust = mat('rust', lin('#7a4a2e'), metal=0.2, rough=0.8, noise=0.7, ns=12)
    conc = mat('conc', lin('#8a877f'), rough=0.9, noise=0.6, ns=25)
    org = mat('org', ORANGE, rough=0.4, coat=0.3)
    cyl(1.22, 0.16, (0, 0, -0.07), m=conc, bw=0.05, v=96)           # concrete collar
    cyl(1.0, 0.14, (0, 0, 0), m=rust, bw=0.02, v=96)                 # frame
    cyl(0.98, 0.15, (0, 0, 0.005), m=iron, bw=0.03, v=96)            # frame top
    cyl(0.86, 0.15, (0, 0, 0.01), m=lin and mat('gap', lin('#151716'), rough=0.9), bw=0.0, v=96)  # dark seating gap
    cyl(0.84, 0.16, (0, 0, 0.02), m=iron, bw=0.02, v=96)             # lid
    # outer raised rim + lettering band
    torus(0.8, 0.025, (0, 0, 0.1), m=iron_hi)
    torus(0.56, 0.022, (0, 0, 0.1), m=iron_hi)
    word = 'SANITARY • SEWER • '
    n = len(word); R = 0.68
    for i, ch in enumerate(word):
        if ch == ' ': continue
        a = math.pi / 2 - i * 2 * math.pi / n
        text(ch, 0.15, (R * math.cos(a), R * math.sin(a), 0.1), (0, 0, a - math.pi / 2), iron_hi, depth=0.018)
    # diamond tread pattern inside the inner ring
    st = 0.1
    for ix in range(-6, 7):
        for iy in range(-6, 7):
            x, y = ix * st, iy * st
            if x * x + y * y > 0.49 ** 2: continue
            cube((0.062, 0.062, 0.04), (x, y, 0.105), rot=(0, 0, math.pi / 4), m=iron_hi, bw=0.012)
    # pick holes
    for x in (-0.47, 0.47):
        cube((0.09, 0.035, 0.05), (x, 0, 0.09), m=mat('hole', lin('#0c0d0c'), rough=1), bw=0.008)
    # small orange paint mark (survey mark on the rim, brand accent)
    cube((0.16, 0.05, 0.01), (0.0, -0.92, 0.086), m=org, bw=0.004)
    cube((0.05, 0.16, 0.01), (0.0, -0.92, 0.086), m=org, bw=0.004)
    lights_cam(s, ortho=2.65, target=(0, 0, 0), cam=(1.6, -2.9, 4.4))

# ---------------------------------------------------------------- tripod (shared)
def tripod(top_z, spread=0.85, foot_z=-1.6, cut=None):
    wood = mat('wood', lin('#c99a5b'), rough=0.55, noise=0.35, ns=60)
    alum = mat('alum', lin('#b9bdbf'), metal=0.9, rough=0.3)
    blk = mat('blk', lin('#1b1d1c'), rough=0.5)
    cyl(0.42, 0.09, (0, 0, top_z), m=alum, bw=0.02)
    for a in (90, 210, 330):
        t = math.radians(a); c, sn = math.cos(t), math.sin(t)
        top = Vector((0.33 * c, 0.33 * sn, top_z - 0.06)); foot = Vector((spread * c, spread * sn, foot_z))
        mid = top.lerp(foot, 0.55)
        for off in (-0.045, 0.045):   # twin wooden upper legs
            o = Vector((-sn * off, c * off, 0))
            rod(top + o, mid + o, 0.032, m=wood)
        rod(top, top.lerp(foot, 0.12), 0.06, m=blk)                   # hinge cap
        rod(mid, foot, 0.028, m=alum)                                 # sliding lower leg
        rod(top.lerp(foot, 0.5), top.lerp(foot, 0.58), 0.065, m=blk)  # clamp
        rod(foot, foot + (foot - mid).normalized() * 0.12, 0.028, m=alum, r2=0.004)  # shoe

def leveling_base(z, m_body, m_knob):
    cyl(0.36, 0.08, (0, 0, z), v=3, m=m_body, bw=0.05).rotation_euler[2] = math.pi / 6
    for a in (90, 210, 330):
        t = math.radians(a); cyl(0.07, 0.1, (0.27 * math.cos(t), 0.27 * math.sin(t), z + 0.09), m=m_knob, bw=0.01)
    cyl(0.3, 0.06, (0, 0, z + 0.16), m=m_body, bw=0.02)

# ---------------------------------------------------------------- auto level
def level(s):
    org = mat('org', ORANGE, rough=0.35, coat=0.6)
    white = mat('wht', lin('#e9ebe7'), rough=0.35, coat=0.4)
    dk = mat('dk', lin('#202322'), rough=0.45)
    rub = mat('rub', lin('#111312'), rough=0.85)
    glass = mat('gl', lin('#7fb0d8'), metal=0.0, rough=0.02, coat=1.0); glass.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = lin('#1c3550')
    bub = mat('bub', lin('#c9f06a'), rough=0.05, emit=0.4)
    tripod(-0.62, spread=0.72, foot_z=-1.2)
    leveling_base(-0.5, dk, dk)
    cyl(0.32, 0.08, (0, 0, -0.27), m=white, bw=0.02)                  # horizontal circle
    # body: lower white housing + orange telescope shell
    cube((1.05, 0.52, 0.22), (0, 0, -0.12), m=white, bw=0.08)
    cyl(0.25, 1.25, (0.02, 0, 0.12), rot=(0, math.pi / 2, 0), m=org, bw=0.04)
    cube((1.0, 0.44, 0.22), (0, 0, 0.02), m=org, bw=0.08)
    cyl(0.29, 0.2, (0.7, 0, 0.12), rot=(0, math.pi / 2, 0), m=dk, bw=0.03)   # objective hood
    cyl(0.23, 0.02, (0.8, 0, 0.12), rot=(0, math.pi / 2, 0), m=glass, bw=0.0)
    torus(0.25, 0.02, (0.8, 0, 0.12), rot=(0, math.pi / 2, 0), m=dk)
    cyl(0.15, 0.12, (-0.66, 0, 0.12), rot=(0, math.pi / 2, 0), m=dk, bw=0.02)  # eyepiece
    cyl(0.13, 0.16, (-0.79, 0, 0.12), rot=(0, math.pi / 2, 0), m=rub, bw=0.03)
    for x in (-0.84, -0.8, -0.76): torus(0.13, 0.012, (x, 0, 0.12), rot=(0, math.pi / 2, 0), m=rub)
    cyl(0.1, 0.1, (0.15, -0.31, 0.1), rot=(math.pi / 2, 0, 0), m=dk, bw=0.02)  # focus knob
    for k in range(12):
        a = k * math.pi / 6; cube((0.02, 0.1, 0.03), (0.15 + 0.1 * math.cos(a), -0.31, 0.1 + 0.1 * math.sin(a)), rot=(0, -a, 0), m=dk, bw=0.005)
    cyl(0.07, 0.07, (-0.25, -0.3, -0.12), rot=(math.pi / 2, 0, 0), m=dk, bw=0.01)  # tangent screw
    cube((0.42, 0.08, 0.05), (0.0, 0, 0.39), m=dk, bw=0.015)            # gun sight
    cube((0.05, 0.08, 0.08), (0.19, 0, 0.43), m=dk, bw=0.01)
    cyl(0.09, 0.05, (-0.25, -0.22, 0.29), m=dk, bw=0.01)                # circular bubble
    cyl(0.065, 0.02, (-0.25, -0.22, 0.315), m=glass, bw=0.0)
    sphere(0.025, (-0.25, -0.22, 0.32), m=bub, scale=(1, 1, .4))
    text('AL-32', 0.09, (0.25, -0.225, 0.02), (math.pi / 2, 0, 0), white, depth=0.004)
    lights_cam(s, ortho=3.1, target=(0, 0, -0.75), cam=(3.2, -4.2, 1.6))

# ---------------------------------------------------------------- total station (traverse)
def station(s):
    org = mat('org', ORANGE, rough=0.35, coat=0.6)
    white = mat('wht', lin('#e9ebe7'), rough=0.35, coat=0.4)
    dk = mat('dk', lin('#202322'), rough=0.45)
    glass = mat('gl', lin('#1c3550'), rough=0.02, coat=1.0)
    scr = mat('scr', lin('#2f6d5a'), rough=0.1, emit=1.2)
    tripod(-0.62, spread=0.72, foot_z=-1.2)
    leveling_base(-0.5, dk, dk)
    cyl(0.4, 0.22, (0, 0, -0.18), m=white, bw=0.04)                   # alidade base
    cube((0.9, 0.78, 0.18), (0, 0, 0.0), m=white, bw=0.06)            # lower housing
    # display + keypad facing the viewer (-y side)
    cube((0.56, 0.06, 0.32), (-0.05, -0.42, -0.02), rot=(math.radians(-12), 0, 0), m=dk, bw=0.02)
    cube((0.34, 0.02, 0.15), (-0.05, -0.455, 0.04), rot=(math.radians(-12), 0, 0), m=scr, bw=0.0)
    for i in range(4):
        for j in range(2):
            cube((0.06, 0.02, 0.035), (-0.2 + i * 0.1, -0.46, -0.1 - j * 0.055), rot=(math.radians(-12), 0, 0), m=white, bw=0.004)
    # standards (uprights)
    for y in (-0.3, 0.3):
        cube((0.42, 0.16, 0.7), (0, y, 0.42), m=org, bw=0.05)
        cyl(0.11, 0.06, (0, y * 1.32, 0.48), rot=(math.pi / 2, 0, 0), m=dk, bw=0.015)  # trunnion knob
    # telescope between standards
    cube((0.55, 0.42, 0.34), (0.05, 0, 0.48), m=white, bw=0.07)
    cyl(0.17, 0.3, (0.42, 0, 0.48), rot=(0, math.pi / 2, 0), m=dk, bw=0.03)
    cyl(0.14, 0.02, (0.575, 0, 0.48), rot=(0, math.pi / 2, 0), m=glass, bw=0.0)
    cyl(0.08, 0.14, (-0.3, 0, 0.48), rot=(0, math.pi / 2, 0), m=dk, bw=0.02)
    # carry handle
    for x in (-0.18, 0.18):
        cube((0.07, 0.1, 0.16), (x, 0, 0.84), m=dk, bw=0.02)
    cube((0.5, 0.1, 0.07), (0, 0, 0.93), m=dk, bw=0.03)
    lights_cam(s, ortho=3.1, target=(0, 0, -0.55), cam=(2.8, -4.4, 1.9))


WOOD = lambda: mat('wd', lin('#d8b07a'), rough=0.7, noise=0.5, ns=8)
def flag(x, y, z, m, k=1.0):   # orange flagging tied round a stake, two tails blowing out
    cube((0.15 * k, 0.15 * k, 0.07 * k), (x, y, z), m=m, bw=0.01)
    for i, (ang, L) in enumerate(((35, 0.42), (55, 0.34))):
        a = math.radians(ang); L *= k
        cube((0.07 * k, 0.012, L), (x + 0.06 * k + math.sin(a) * L / 2, y - 0.02 * i, z - math.cos(a) * L / 2), rot=(0, a, math.radians(-15 * i)), m=m, bw=0.004)

def cogo(s):   # protractor on a drafting triangle, pencil
    clear = mat('clr', lin('#cfe3dd'), rough=0.1, trans=0.6, coat=1)
    tri = mat('tri', ORANGE, rough=0.15, trans=0.35, coat=1)
    ink = mat('ink', lin('#1b1d1c'), rough=0.5)
    # 45° set square, a thick triangle with a cut-out
    bpy.ops.mesh.primitive_cylinder_add(vertices=3, radius=1.15, depth=0.07, location=(0.15, 0.1, 0.0), rotation=(0, 0, math.radians(15)))
    o = bpy.context.object; o.scale = (1, 0.75, 1); bpy.ops.object.transform_apply(scale=True); finish(o, tri, 0.02)
    # half-disc protractor
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=0.95, depth=0.05, location=(-0.1, -0.2, 0.08))
    pr = bpy.context.object
    bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.1, -0.2 - 0.6, 0.08)); cut = bpy.context.object; cut.scale = (2.2, 1.2, 0.5)
    b = pr.modifiers.new('cut', 'BOOLEAN'); b.object = cut; b.operation = 'DIFFERENCE'
    bpy.context.view_layer.objects.active = pr; bpy.ops.object.modifier_apply(modifier='cut'); bpy.data.objects.remove(cut)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=0.55, depth=0.2, location=(-0.1, -0.2, 0.08)); hole = bpy.context.object
    bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.1, -0.2 - 0.6, 0.08)); cut = bpy.context.object; cut.scale = (2.2, 1.2, 0.5)
    b = hole.modifiers.new('cut', 'BOOLEAN'); b.object = cut; b.operation = 'DIFFERENCE'
    bpy.context.view_layer.objects.active = hole; bpy.ops.object.modifier_apply(modifier='cut'); bpy.data.objects.remove(cut)
    b = pr.modifiers.new('h', 'BOOLEAN'); b.object = hole; b.operation = 'DIFFERENCE'
    bpy.context.view_layer.objects.active = pr; bpy.ops.object.modifier_apply(modifier='h'); bpy.data.objects.remove(hole)
    finish(pr, clear, 0.01)
    for d in range(0, 181, 10):   # degree ticks
        a = math.radians(d); L = 0.16 if d % 30 == 0 else 0.09
        r0 = 0.93 - L
        cube((L, 0.014, 0.006), (-0.1 + (r0 + L / 2) * math.cos(a), -0.2 + (r0 + L / 2) * math.sin(a), 0.108), rot=(0, 0, a), m=ink, bw=0)
    cube((0.025, 0.12, 0.006), (-0.1, -0.15, 0.108), m=ink, bw=0)
    # pencil
    yel = mat('pyl', lin('#f2b632'), rough=0.4, coat=0.4)
    a, b2 = Vector((-0.9, 0.55, 0.15)), Vector((0.75, 0.95, 0.15)); d = (b2 - a).normalized()
    rod(a, b2, 0.06, m=yel, v=6, bw=0.01)
    rod(b2, b2 + d * 0.22, 0.06, m=WOOD(), r2=0.012, v=6)
    rod(b2 + d * 0.2, b2 + d * 0.24, 0.014, m=ink, r2=0.002)
    rod(a - d * 0.12, a, 0.062, m=mat('fer', lin('#b9bdbf'), metal=0.9, rough=0.3))
    rod(a - d * 0.22, a - d * 0.12, 0.06, m=mat('ers', lin('#e88a8a'), rough=0.8))
    lights_cam(s, ortho=2.6, target=(0, 0.1, 0.05), cam=(1.4, -3.0, 4.0))

def curves(s):  # curving road with lane lines and a stake at the PC
    asph = mat('asp', lin('#3b3f3e'), rough=0.85, noise=0.6, ns=50)
    grass = mat('gr', lin('#6f9a5a'), rough=0.9, noise=0.5, ns=20)
    paint = mat('pt', lin('#f3f1e8'), rough=0.5); yel = mat('yl', lin('#f2c230'), rough=0.5)
    org = mat('org', ORANGE, rough=0.4, coat=0.3)
    cube((2.2, 2.2, 0.12), (0, 0, -0.08), m=grass, bw=0.04)
    C = Vector((-1.1, -1.1, 0)); R = 1.35
    def arcband(r1, r2, z, h, m, a0=0.0, a1=90.0, n=120):
        verts, faces = [], []
        for i in range(n + 1):
            a = math.radians(a0 + (a1 - a0) * i / n); c, sn = math.cos(a), math.sin(a)
            for r in (r1, r2):
                for zz in (z - h / 2, z + h / 2):
                    verts.append((C.x + r * c, C.y + r * sn, zz))
        for i in range(n):
            b0, b1 = 4 * i, 4 * (i + 1)
            # inner-bottom 0, inner-top 1, outer-bottom 2, outer-top 3
            faces += [(b0 + 1, b0 + 3, b1 + 3, b1 + 1), (b0, b1, b1 + 2, b0 + 2), (b0 + 2, b1 + 2, b1 + 3, b0 + 3), (b0, b0 + 1, b1 + 1, b1)]
        faces += [(0, 2, 3, 1), (4 * n, 4 * n + 1, 4 * n + 3, 4 * n + 2)]
        me = bpy.data.meshes.new('arc'); me.from_pydata(verts, [], faces); me.validate(); me.update()
        o = bpy.data.objects.new('arc', me); bpy.context.collection.objects.link(o)
        bpy.context.view_layer.objects.active = o; o.select_set(True)
        finish(o, m, 0, smooth=False)
    arcband(R - 0.5, R + 0.5, 0.0, 0.06, asph)
    arcband(R - 0.46, R - 0.42, 0.035, 0.015, paint)
    arcband(R + 0.42, R + 0.46, 0.035, 0.015, paint)
    for i in range(0, 90, 12):   # dashed centre line
        mid = math.radians(i + 4); r = R
        cube((0.06, 0.16, 0.015), (C.x + r * math.cos(mid), C.y + r * math.sin(mid), 0.035), rot=(0, 0, mid), m=yel, bw=0)
    # radius point and stake
    x, y = 0.55, 0.9
    cube((0.1, 0.1, 0.8), (x, y, 0.4), m=WOOD(), bw=0.008)
    flag(x, y, 0.7, org, 1.4)
    lights_cam(s, ortho=2.7, target=(0, 0, 0.1), cam=(1.8, -3.0, 3.4))

def points(s):  # prism pole with a prism on top, stood on a point
    org = mat('org', ORANGE, rough=0.35, coat=0.5); wht = mat('w', lin('#f1f2ee'), rough=0.35, coat=0.4)
    dk = mat('dk', lin('#202322'), rough=0.45); alum = mat('al', lin('#c4c8ca'), metal=0.9, rough=0.25)
    glass = mat('gl', lin('#9fd0ff'), metal=0.6, rough=0.02, coat=1)
    H = 1.4
    for i in range(7):   # striped pole
        cyl(0.07, H / 7, (0, 0, i * H / 7 + H / 14), m=(org if i % 2 else wht), v=32, bw=0)
    rod((0, 0, -0.18), (0, 0, 0), 0.07, m=alum, r2=0.002)
    cyl(0.1, 0.06, (0, 0, 0.9), m=dk, bw=0.01)    # bubble ring
    cyl(0.05, 0.03, (0.0, -0.09, 0.94), rot=(math.pi / 2, 0, 0), m=mat('bb', lin('#c9f06a'), emit=0.3), bw=0)
    # prism holder
    cyl(0.08, 0.12, (0, 0, H + 0.06), m=dk, bw=0.01)
    cube((0.8, 0.12, 0.08), (0, 0, H + 0.16), m=dk, bw=0.02)
    for x in (-0.37, 0.37): cube((0.08, 0.12, 0.62), (x, 0, H + 0.47), m=dk, bw=0.015)
    cyl(0.3, 0.26, (0, 0, H + 0.5), rot=(math.pi / 2, 0, 0), m=org, bw=0.04)
    cyl(0.24, 0.02, (0, -0.135, H + 0.5), rot=(math.pi / 2, 0, 0), m=glass, bw=0)
    for a in range(0, 360, 60):
        cube((0.24, 0.006, 0.006), (0.12 * math.cos(math.radians(a)), -0.147, H + 0.5 + 0.12 * math.sin(math.radians(a))), rot=(0, -math.radians(a), 0), m=dk, bw=0)
    cyl(0.07, 0.04, (0.37, 0.0, H + 0.5), rot=(0, math.pi / 2, 0), m=dk, bw=0.005)
    # point it stands on: a hub with a tack
    cube((0.16, 0.16, 0.1), (0, 0, -0.23), m=WOOD(), bw=0.01)
    lights_cam(s, ortho=2.6, target=(0, 0, 0.8), cam=(2.6, -4.0, 2.4))

def notes(s):   # field book with pencil
    cover = mat('cv', ORANGE, rough=0.6, noise=0.25, ns=30); pages = mat('pg', lin('#f3eedc'), rough=0.8)
    ink = mat('ink', lin('#3f5f8a'), rough=0.6); dk = mat('dk', lin('#1b1d1c'), rough=0.6)
    cube((1.3, 1.9, 0.26), (0, 0, 0), m=pages, bw=0.015)
    cube((1.36, 1.96, 0.04), (0.0, 0, 0.15), m=cover, bw=0.02)
    cube((1.36, 1.96, 0.04), (0.0, 0, -0.15), m=cover, bw=0.02)
    cube((0.06, 1.96, 0.34), (-0.68, 0, 0), m=cover, bw=0.02)
    cube((0.8, 0.26, 0.01), (0.08, 0.55, 0.175), m=pages, bw=0.003)   # label
    for i in range(3): cube((0.6, 0.02, 0.005), (0.08, 0.62 - i * 0.07, 0.182), m=dk, bw=0)
    cube((0.06, 1.96, 0.012), (0.5, 0, 0.176), m=dk, bw=0)            # elastic band
    yel = mat('pyl', lin('#f2b632'), rough=0.4, coat=0.4)
    a, b2 = Vector((-0.55, -1.05, 0.25)), Vector((0.75, -0.2, 0.25)); d = (b2 - a).normalized()
    rod(a, b2, 0.065, m=yel, v=6, bw=0.01)
    rod(b2, b2 + d * 0.24, 0.065, m=WOOD(), r2=0.012, v=6)
    rod(a - d * 0.1, a, 0.067, m=mat('fer', lin('#b9bdbf'), metal=0.9, rough=0.3))
    rod(a - d * 0.2, a - d * 0.1, 0.065, m=mat('ers', lin('#e88a8a'), rough=0.8))
    lights_cam(s, ortho=2.7, target=(0, -0.1, 0), cam=(1.6, -2.6, 3.8))

def ties(s):    # brass survey disk set in a concrete monument, tape running off it
    conc = mat('conc', lin('#9c998f'), rough=0.9, noise=0.6, ns=25)
    brass = mat('br', lin('#c9a14a'), metal=1.0, rough=0.28, noise=0.3, ns=40)
    dk = mat('dkb', lin('#6d5320'), metal=1.0, rough=0.4)
    cyl(0.95, 0.5, (0, 0, -0.25), m=conc, bw=0.06, v=96)
    cyl(0.62, 0.08, (0, 0, 0.03), m=brass, bw=0.03, v=96)
    torus(0.55, 0.018, (0, 0, 0.075), m=dk)
    for i, ch in enumerate('SURVEY • MARK • '):
        if ch == ' ': continue
        a = math.pi / 2 - i * 2 * math.pi / 16
        text(ch, 0.11, (0.45 * math.cos(a), 0.45 * math.sin(a), 0.07), (0, 0, a - math.pi / 2), dk, depth=0.008)
    bpy.ops.mesh.primitive_cone_add(vertices=3, radius1=0.22, depth=0.02, location=(0, 0, 0.08)); finish(bpy.context.object, dk, 0)
    cube((0.3, 0.025, 0.012), (0, -0.0, 0.095), m=mat('blk', lin('#141414')), bw=0)
    cube((0.025, 0.3, 0.012), (0, -0.0, 0.095), m=mat('blk2', lin('#141414')), bw=0)
    # measuring tape running off to a tie
    tape = mat('tp', lin('#f2c230'), metal=0.3, rough=0.35)
    cube((1.6, 0.12, 0.01), (0.85, -0.55, 0.01), rot=(0, 0, math.radians(-25)), m=tape, bw=0)
    case = mat('case', ORANGE, rough=0.4, coat=0.5)
    cyl(0.3, 0.2, (1.55, -0.9, 0.1), m=case, bw=0.05)
    cube((0.12, 0.14, 0.22), (1.3, -0.78, 0.1), rot=(0, 0, math.radians(-25)), m=mat('cd', lin('#202322')), bw=0.02)
    for k in range(8):
        t = -0.65 + k * 0.17; a = math.radians(-25)
        cube((0.012, 0.07, 0.004), (0.85 + t * math.cos(a), -0.55 + t * math.sin(a), 0.018), rot=(0, 0, a), m=mat('tk', lin('#111111')), bw=0)
    lights_cam(s, ortho=2.9, target=(0.3, -0.25, 0), cam=(1.6, -3.0, 4.0))

def photos(s):  # camera
    body = mat('bd', lin('#262928'), rough=0.6, noise=0.2, ns=200); grip = mat('gp', lin('#151716'), rough=0.9, noise=0.3, ns=300)
    metal = mat('mt', lin('#b9bdbf'), metal=0.9, rough=0.3); org = mat('org', ORANGE, rough=0.35, coat=0.6)
    glass = mat('gl', lin('#1c2c50'), rough=0.02, coat=1.0)
    cube((1.5, 0.6, 0.95), (0, 0, 0), m=body, bw=0.1)
    cube((0.55, 0.5, 0.35), (0.0, 0, 0.6), m=body, bw=0.08)          # prism hump
    cube((0.35, 0.75, 1.0), (0.6, -0.08, -0.02), m=grip, bw=0.12)    # grip
    cyl(0.1, 0.06, (0.55, 0.0, 0.5), m=metal, bw=0.02)               # shutter
    cyl(0.14, 0.05, (-0.45, 0.0, 0.5), m=body, bw=0.02)              # dial
    for x, y in ((0, -0.3), (0, -0.48), (0, -0.66), (0, -0.84)):
        pass
    cyl(0.44, 0.1, (0, -0.33, -0.02), rot=(math.pi / 2, 0, 0), m=metal, bw=0.02)   # lens mount
    cyl(0.4, 0.55, (0, -0.65, -0.02), rot=(math.pi / 2, 0, 0), m=body, bw=0.03)
    for y in (-0.55, -0.62, -0.69, -0.76): torus(0.405, 0.012, (0, y, -0.02), rot=(math.pi / 2, 0, 0), m=grip)
    torus(0.38, 0.025, (0, -0.93, -0.02), rot=(math.pi / 2, 0, 0), m=org)          # orange ring
    cyl(0.34, 0.02, (0, -0.93, -0.02), rot=(math.pi / 2, 0, 0), m=glass, bw=0)
    sphere(0.06, (-0.08, -0.94, 0.08), m=mat('hl', (1, 1, 1, 1), emit=0.6), scale=(1, 0.2, 0.6))
    cube((0.12, 0.08, 0.05), (-0.55, -0.3, 0.32), m=mat('led', ORANGE, emit=2.0), bw=0.01)
    lights_cam(s, ortho=2.5, target=(0, -0.3, 0.05), cam=(2.4, -3.8, 2.0))

def grade(s):   # grade lath with cut marking and flagging beside a blue-top hub
    org = mat('org', ORANGE, rough=0.4, coat=0.3); dirt = mat('dt', lin('#8a6a4c'), rough=0.95, noise=0.7, ns=12)
    blue = mat('bl', lin('#2f6fd6'), rough=0.4); ink = mat('ink', lin('#16181a'), rough=0.6)
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=1.0, depth=0.25, location=(0, 0, -0.12)); o = bpy.context.object
    o.scale = (1, 0.75, 1); bpy.ops.object.transform_apply(scale=True); d = o.modifiers.new('d', 'DISPLACE')
    tex = bpy.data.textures.new('t', 'CLOUDS'); tex.noise_scale = 0.4; d.texture = tex; d.strength = 0.06
    finish(o, dirt, 0.05)
    cube((0.22, 0.05, 1.6), (-0.15, 0.1, 0.7), m=WOOD(), bw=0.008)          # lath
    for t, z in (('C', 1.12), ('2.4', 0.88), ('5\'', 0.62)):
        text(t, 0.2, (-0.15, 0.072, z), (math.pi / 2, math.pi / 2, 0), ink, depth=0.004).rotation_euler = (math.pi / 2, 0, math.pi / 2 * 0)
    flag(-0.15, 0.1, 1.38, org, 1.5)
    cube((0.22, 0.22, 0.24), (0.45, -0.25, 0.06), m=WOOD(), bw=0.01)         # hub
    cube((0.225, 0.225, 0.07), (0.45, -0.25, 0.16), m=blue, bw=0.01)         # blue top
    lights_cam(s, ortho=2.5, target=(0.05, 0, 0.55), cam=(1.4, -4.2, 2.4))

def pipes(s):   # concrete pipe with bell end, PVC pipe beside it
    conc = mat('conc', lin('#a7a59d'), rough=0.9, noise=0.6, ns=25); inner = mat('in', lin('#6b6962'), rough=0.95, noise=0.5, ns=25)
    pvc = mat('pvc', lin('#2f8a4a'), rough=0.35, coat=0.5)   # sewer PVC green
    pvc_in = mat('pvi', lin('#e7e4da'), rough=0.6)
    def pipe(r_out, r_in, L, loc, m_out, m_in, bell=None):
        bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=r_out, depth=L, location=loc, rotation=(math.pi / 2, 0, 0)); p = bpy.context.object
        bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=r_in, depth=L + 1, location=loc, rotation=(math.pi / 2, 0, 0)); h = bpy.context.object
        h.data.materials.append(m_in)
        b = p.modifiers.new('h', 'BOOLEAN'); b.object = h; b.operation = 'DIFFERENCE'; b.material_mode = 'TRANSFER'
        bpy.context.view_layer.objects.active = p; p.data.materials.append(m_out); bpy.ops.object.modifier_apply(modifier='h'); bpy.data.objects.remove(h)
        finish(p, None, 0.015)
        if bell:
            bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=bell, depth=0.3, location=(loc[0], loc[1] + L / 2 - 0.15, loc[2]), rotation=(math.pi / 2, 0, 0)); b2 = bpy.context.object
            bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=r_out + 0.01, depth=1, location=(loc[0], loc[1] + L / 2, loc[2]), rotation=(math.pi / 2, 0, 0)); h = bpy.context.object
            h.data.materials.append(m_in)
            b = b2.modifiers.new('h', 'BOOLEAN'); b.object = h; b.operation = 'DIFFERENCE'; b.material_mode = 'TRANSFER'
            bpy.context.view_layer.objects.active = b2; b2.data.materials.append(m_out); bpy.ops.object.modifier_apply(modifier='h'); bpy.data.objects.remove(h)
            finish(b2, None, 0.02)
    pipe(0.62, 0.48, 1.6, (-0.35, 0, 0.62), conc, inner, bell=0.75)
    pipe(0.3, 0.27, 1.8, (0.75, -0.3, 0.3), pvc, pvc_in, bell=0.34)
    lights_cam(s, ortho=3.3, target=(0.2, -0.2, 0.45), cam=(-2.4, -3.6, 2.4))

FUN = {'sewer': sewer, 'level': level, 'traverse': station, 'cogo': cogo, 'curves': curves, 'points': points, 'notes': notes,
       'ties': ties, 'photos': photos, 'grade': grade, 'pipes': pipes}
def ties2(s):   # survey monument: brass cap in a concrete collar, orange witness post, tape tying the two
    grass = mat('gr', lin('#6f9a5a'), rough=0.95, noise=0.6, ns=14)
    dirt = mat('dt', lin('#8a6a4c'), rough=0.95, noise=0.7, ns=10)
    conc = mat('conc', lin('#b3b0a6'), rough=0.9, noise=0.6, ns=30)
    brass = mat('br', lin('#e8c878'), metal=1.0, rough=0.32, noise=0.25, ns=60)
    etch = mat('et', lin('#5a4113'), metal=0.6, rough=0.5)
    org = mat('org', ORANGE, rough=0.35, coat=0.5); wht = mat('w', lin('#f4f4ef'), rough=0.3, coat=0.3)
    ink = mat('ink', lin('#16181a'), rough=0.6)
    # ground patch
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=0.82, depth=0.22, location=(-0.1, 0.05, -0.13)); g = bpy.context.object
    g.scale = (1, 0.85, 1); bpy.ops.object.transform_apply(scale=True); finish(g, grass, 0.06)
    cyl(0.62, 0.2, (0, 0, -0.1), m=dirt, bw=0.03, v=96)                 # dug ring of dirt
    cyl(0.5, 0.24, (0, 0, -0.06), m=conc, bw=0.04, v=96)                # concrete collar
    # brass cap: low dome with rim
    cyl(0.4, 0.06, (0, 0, 0.08), m=brass, bw=0.025, v=96)
    sphere(0.36, (0, 0, 0.06), m=brass, scale=(1, 1, 0.16))
    torus(0.37, 0.018, (0, 0, 0.11), m=brass)
    torus(0.24, 0.01, (0, 0, 0.115), m=etch)
    # triangle and cross-hair on the cap, centre punch
    for k in range(3):
        a0 = math.radians(90 + 120 * k); a1 = math.radians(90 + 120 * (k + 1)); R = 0.17
        p0 = Vector((R * math.cos(a0), R * math.sin(a0), 0.118)); p1 = Vector((R * math.cos(a1), R * math.sin(a1), 0.118))
        rod(p0, p1, 0.012, m=etch)
    cube((0.3, 0.014, 0.01), (0, 0, 0.12), m=etch, bw=0)
    cube((0.014, 0.3, 0.01), (0, 0, 0.12), m=etch, bw=0)
    cyl(0.025, 0.02, (0, 0, 0.125), m=ink, bw=0)
    word = 'CONTROL • POINT • '
    for i, ch in enumerate(word):
        if ch == ' ': continue
        a = math.pi / 2 - i * 2 * math.pi / len(word)
        text(ch, 0.075, (0.305 * math.cos(a), 0.305 * math.sin(a), 0.11), (0, 0, a - math.pi / 2), etch, depth=0.01)
    # witness post (fiberglass marker) behind the cap
    px, py = -0.62, 0.22
    cube((0.22, 0.05, 1.0), (px, py, 0.4), m=org, bw=0.015)
    cube((0.23, 0.052, 0.3), (px, py, 0.72), m=wht, bw=0.01)
    for t, z in (('SURVEY', 0.78), ('MARK', 0.66)):
        o = text(t, 0.062, (px, py - 0.028, z), (math.pi / 2, 0, 0), ink, depth=0.003)
    cube((0.23, 0.052, 0.05), (px, py, 0.5), m=wht, bw=0.005)
    # tape from cap to post, with tick marks, end hook on the post
    tape = mat('tp', lin('#f2c230'), metal=0.3, rough=0.35)
    a = Vector((0.05, -0.02, 0.13)); b = Vector((px + 0.02, py - 0.06, 0.03)); d = b - a
    ang = math.atan2(d.y, d.x); L = Vector((d.x, d.y)).length
    o = cube((L, 0.09, 0.008), ((a + b) / 2), rot=(0, math.atan2(-d.z, L) * 0 + math.atan2(a.z - b.z, L) * 1, ang), m=tape, bw=0)
    for k in range(1, 9):
        t = k / 9; q = a.lerp(b, t)
        cube((0.012, 0.05 if k % 2 else 0.08, 0.004), (q.x, q.y, q.z + 0.006), rot=(0, 0, ang), m=ink, bw=0)
    cube((0.03, 0.1, 0.08), (b.x + 0.0, b.y, b.z + 0.03), rot=(0, 0, ang), m=mat('hk', lin('#b9bdbf'), metal=0.9, rough=0.3), bw=0.005)
    lights_cam(s, ortho=2.1, target=(-0.15, 0.05, 0.25), cam=(1.5, -3.4, 2.7))

FUN['ties'] = ties2
s = reset(); FUN[WHICH](s)
s.render.filepath = OUT; bpy.ops.render.render(write_still=True)
