extends Node3D
## View and UI for Rootwork. All rules live in Sim.

const MODELS := "res://assets/models/"
const STAGE_TREES: Array[String] = ["tree_small", "tree_thin", "tree_default", "tree_oak", "tree_fat", "tree_detailed"]
const STAGE_SCALE: Array[float] = [0.5, 0.8, 1.0, 1.25, 1.5, 1.8]

var sim := Sim.new(randi())
var cam: Camera3D
var cells: Node3D
var root_vis: Node3D
var surface: Node3D
var tree_holder: Node3D
var hover := Vector2i(-1, -1)
var hover_box: MeshInstance3D
var sap_label: Label
var info_label: Label
var tip_label: Label
var log_label: Label
var upg_box: VBoxContainer
var upg_buttons: Dictionary = {}
var win_panel: Label
var rebuild_timer := 0.0
var shown_stage := -1
var model_cache: Dictionary = {}
var soil_mats: Array[StandardMaterial3D] = []


func _ready() -> void:
	_environment()
	_camera()
	cells = Node3D.new()
	add_child(cells)
	root_vis = Node3D.new()
	add_child(root_vis)
	surface = Node3D.new()
	add_child(surface)
	tree_holder = Node3D.new()
	add_child(tree_holder)
	_build_soil()
	_build_surface()
	_build_ui()
	sim.changed.connect(_on_changed)
	sim.message.connect(_on_message)
	_rebuild_roots()
	_on_changed()


func _environment() -> void:
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.32, 0.55, 0.85)
	sky_mat.sky_horizon_color = Color(0.75, 0.85, 0.92)
	sky_mat.ground_horizon_color = Color(0.45, 0.4, 0.35)
	sky_mat.ground_bottom_color = Color(0.12, 0.09, 0.07)
	var sky := Sky.new()
	sky.sky_material = sky_mat
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = 0.9
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.fog_enabled = true
	env.fog_light_color = Color(0.55, 0.62, 0.7)
	env.fog_density = 0.004
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-50, 25, 0)
	sun.light_energy = 1.2
	sun.shadow_enabled = true
	add_child(sun)


func _camera() -> void:
	cam = Camera3D.new()
	cam.fov = 38.0
	cam.position = Vector3(5.0, 0.2, 21.0)
	add_child(cam)
	cam.look_at(Vector3(5.0, -0.6, 0.0))


func _model(name: String) -> Node3D:
	if not model_cache.has(name):
		model_cache[name] = load(MODELS + name + ".glb")
	var scene: PackedScene = model_cache[name]
	var inst: Node3D = scene.instantiate()
	_recolor(inst)
	return inst


const PALETTE := {
	"grass": Color(0.33, 0.6, 0.22), "leafsGreen": Color(0.28, 0.58, 0.2), "leafsDark": Color(0.14, 0.38, 0.2),
	"leafsFall": Color(0.85, 0.45, 0.14), "stone": Color(0.5, 0.5, 0.52), "dirt": Color(0.4, 0.26, 0.15),
	"woodBark": Color(0.4, 0.26, 0.15), "woodBarkDark": Color(0.28, 0.18, 0.11), "woodBirch": Color(0.9, 0.88, 0.8),
	"woodDark": Color(0.28, 0.18, 0.11), "woodInner": Color(0.75, 0.6, 0.4), "colorRed": Color(0.8, 0.15, 0.12),
	"colorTan": Color(0.8, 0.65, 0.45), "colorPurple": Color(0.6, 0.3, 0.8), "colorYellow": Color(0.95, 0.8, 0.2),
	"colorWhite": Color(0.92, 0.92, 0.9), "_defaultMat": Color(0.6, 0.6, 0.6),
}


func _recolor(node: Node) -> void:
	if node is MeshInstance3D:
		var mi := node as MeshInstance3D
		for s in mi.mesh.get_surface_count():
			var old := mi.mesh.surface_get_material(s)
			var nm := StandardMaterial3D.new()
			nm.albedo_color = PALETTE.get(old.resource_name if old else "", Color(0.6, 0.6, 0.6))
			nm.roughness = 0.9
			mi.set_surface_override_material(s, nm)
	for c in node.get_children():
		_recolor(c)


func _build_soil() -> void:
	for y in Sim.H:
		var t := float(y) / float(Sim.H - 1)
		var m := StandardMaterial3D.new()
		m.albedo_color = Color(0.42, 0.28, 0.17).lerp(Color(0.2, 0.14, 0.12), t)
		m.roughness = 1.0
		soil_mats.append(m)
	for x in Sim.W:
		for y in Sim.H:
			var p := Vector2i(x, y)
			var box := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = Vector3(0.96, 0.96, 1.0)
			box.mesh = bm
			box.material_override = soil_mats[y]
			box.position = Vector3(x, -y, 0)
			cells.add_child(box)
			_decorate(p)
	hover_box = MeshInstance3D.new()
	var hm := BoxMesh.new()
	hm.size = Vector3(1.0, 1.0, 1.04)
	hover_box.mesh = hm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(1, 1, 1, 0.25)
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	hover_box.material_override = mat
	hover_box.visible = false
	add_child(hover_box)


func _tint(node: Node, color: Color) -> void:
	for c in node.get_children():
		if c is MeshInstance3D:
			var mm := StandardMaterial3D.new()
			mm.albedo_color = color
			mm.emission_enabled = true
			mm.emission = color
			mm.emission_energy_multiplier = 0.6
			mm.roughness = 0.35
			(c as MeshInstance3D).material_override = mm
		_tint(c, color)


func _decorate(p: Vector2i) -> void:
	var k := sim.kind_at(p)
	var node: Node3D = null
	match k:
		Sim.C.ROCK:
			node = _model("rock_largeA")
			node.scale = Vector3.ONE * 1.5
		Sim.C.WATER:
			node = _model("stone_smallA") if false else _model("rock_smallA")
			_tint(node, Color(0.25, 0.6, 1.0))
			node.scale = Vector3.ONE * 2.3
		Sim.C.MINERAL:
			node = _model("rock_smallB")
			_tint(node, Color(1.0, 0.75, 0.2))
			node.scale = Vector3.ONE * 1.9
		Sim.C.CRYSTAL:
			node = _model("rock_tallA")
			_tint(node, Color(0.85, 0.3, 1.0))
			node.scale = Vector3.ONE * 1.1
	if node:
		node.position = Vector3(p.x, -p.y - 0.35, 0.55)
		node.name = "deco_%d_%d" % [p.x, p.y]
		cells.add_child(node)


func _build_surface() -> void:
	var gm := StandardMaterial3D.new()
	gm.albedo_color = Color(0.3, 0.55, 0.22)
	gm.roughness = 1.0
	var strip := MeshInstance3D.new()
	var sm := BoxMesh.new()
	sm.size = Vector3(Sim.W + 14, 0.3, 6.0)
	strip.mesh = sm
	strip.material_override = gm
	strip.position = Vector3(5.0, 0.65, -2.5)
	surface.add_child(strip)
	var ground := MeshInstance3D.new()
	var gmm := BoxMesh.new()
	gmm.size = Vector3(Sim.W + 14, 0.3, 2.0)
	ground.mesh = gmm
	ground.material_override = gm
	ground.position = Vector3(5.0, 0.65, 0.0)
	surface.add_child(ground)
	var props := ["grass_large", "flower_redA", "flower_yellowB", "mushroom_redGroup", "plant_bushSmall", "grass_leafsLarge", "rock_smallC"]
	var rng := RandomNumberGenerator.new()
	rng.seed = 12
	for i in 26:
		var n := _model(props[rng.randi() % props.size()])
		var x := rng.randf_range(-6.0, 16.0)
		if absf(x - 5.0) < 1.6:
			x += 3.2
		n.position = Vector3(x, 0.8, rng.randf_range(-1.0, 0.5))
		n.rotation.y = rng.randf() * TAU
		n.scale = Vector3.ONE * rng.randf_range(1.0, 1.5)
		surface.add_child(n)
	for i in 8:
		var t := _model(["tree_pineTallA", "tree_pineRoundB", "tree_cone", "tree_default_dark"][i % 4])
		t.position = Vector3(-5.0 + i * 2.7 + rng.randf_range(-0.6, 0.6), 0.8, rng.randf_range(-4.5, -2.0))
		t.scale = Vector3.ONE * rng.randf_range(1.6, 2.4)
		surface.add_child(t)


func _show_tree() -> void:
	var s := sim.stage()
	if s == shown_stage:
		return
	shown_stage = s
	for c in tree_holder.get_children():
		c.queue_free()
	var t := _model(STAGE_TREES[s])
	t.position = Vector3(5.0, 0.8, 0.2)
	t.scale = Vector3.ONE * STAGE_SCALE[s] * 2.0
	tree_holder.add_child(t)


func _build_ui() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	var top := PanelContainer.new()
	top.position = Vector2(12, 12)
	layer.add_child(top)
	var tv := VBoxContainer.new()
	top.add_child(tv)
	sap_label = Label.new()
	sap_label.add_theme_font_size_override("font_size", 26)
	tv.add_child(sap_label)
	info_label = Label.new()
	tv.add_child(info_label)
	tip_label = Label.new()
	tip_label.position = Vector2(12, 620)
	layer.add_child(tip_label)
	log_label = Label.new()
	log_label.position = Vector2(12, 660)
	log_label.add_theme_color_override("font_color", Color(1, 0.85, 0.4))
	layer.add_child(log_label)
	var side := PanelContainer.new()
	side.anchor_left = 1.0
	side.anchor_right = 1.0
	side.offset_left = -330
	side.offset_right = -12
	side.offset_top = 12
	layer.add_child(side)
	upg_box = VBoxContainer.new()
	side.add_child(upg_box)
	var head := Label.new()
	head.text = "Upgrades"
	head.add_theme_font_size_override("font_size", 22)
	upg_box.add_child(head)
	for id in Sim.UPG.keys():
		var b := Button.new()
		b.custom_minimum_size = Vector2(300, 0)
		b.tooltip_text = Sim.UPG[id]["desc"]
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.pressed.connect(func() -> void: sim.buy(id))
		upg_box.add_child(b)
		upg_buttons[id] = b
	var help := Label.new()
	help.text = "Left click: grow root   Right click: cut branch"
	help.position = Vector2(12, 700)
	layer.add_child(help)
	win_panel = Label.new()
	win_panel.text = "FULL GROWTH. THE TREE STANDS."
	win_panel.add_theme_font_size_override("font_size", 44)
	win_panel.position = Vector2(240, 300)
	win_panel.visible = false
	layer.add_child(win_panel)


func _on_message(text: String) -> void:
	log_label.text = text


func _on_changed() -> void:
	_show_tree()
	sap_label.text = "Sap  %d   (+%.1f/s)" % [sim.sap, sim.income]
	var next := ""
	var s := sim.stage()
	if s < Sim.STAGES.size() - 1:
		next = "   next stage at %d" % Sim.STAGES[s + 1]
	info_label.text = "Stage %d / %d   total %d%s\nSeason: %s   Rot: %d%%   Roots: %d" % [
		s, Sim.STAGES.size() - 1, sim.total, next,
		"DRY" if sim.is_dry() else "wet", sim.rot_fraction() * 100.0, sim.roots.size()]
	for id in upg_buttons.keys():
		var b: Button = upg_buttons[id]
		var u: Dictionary = Sim.UPG[id]
		var state := ""
		if sim.has(id):
			state = "  (owned)"
		elif u.has("excl") and sim.has(u["excl"]):
			state = "  (locked)"
		elif u.has("req") and not sim.has(u["req"]):
			state = "  (needs %s)" % Sim.UPG[u["req"]]["name"]
		b.text = "%s  %d%s" % [u["name"], u["cost"], state]
		b.disabled = not sim.can_buy(id)
	win_panel.visible = sim.won


func _rebuild_roots() -> void:
	for c in root_vis.get_children():
		c.queue_free()
	var healthy := StandardMaterial3D.new()
	healthy.albedo_color = Color(0.95, 0.8, 0.45)
	healthy.emission_enabled = true
	healthy.emission = Color(1.0, 0.7, 0.25)
	healthy.emission_energy_multiplier = 0.9
	var sick := StandardMaterial3D.new()
	sick.albedo_color = Color(0.35, 0.2, 0.4)
	sick.emission_enabled = true
	sick.emission = Color(0.5, 0.1, 0.6)
	sick.emission_energy_multiplier = 0.8
	for p in sim.roots.keys():
		var r: Dictionary = sim.roots[p]
		var m: StandardMaterial3D = sick if r["rot"] else healthy
		var here := Vector3(p.x, -p.y, 0.6)
		var joint := MeshInstance3D.new()
		var sm := SphereMesh.new()
		sm.radius = 0.2
		sm.height = 0.4
		joint.mesh = sm
		joint.material_override = m
		joint.position = here
		root_vis.add_child(joint)
		if p != Sim.TRUNK:
			var q: Vector2i = r["p"]
			var there := Vector3(q.x, -q.y, 0.6)
			var seg := MeshInstance3D.new()
			var cm := CylinderMesh.new()
			cm.top_radius = 0.12
			cm.bottom_radius = 0.12
			cm.height = here.distance_to(there)
			seg.mesh = cm
			seg.material_override = m
			seg.position = (here + there) * 0.5
			seg.look_at_from_position(seg.position, there, Vector3.FORWARD if absf((there - here).normalized().y) > 0.9 else Vector3.UP)
			seg.rotate_object_local(Vector3.RIGHT, PI * 0.5)
			root_vis.add_child(seg)


func _cell_at_mouse() -> Vector2i:
	var mp := get_viewport().get_mouse_position()
	var from := cam.project_ray_origin(mp)
	var dir := cam.project_ray_normal(mp)
	if absf(dir.z) < 0.0001:
		return Vector2i(-1, -1)
	var t := (0.5 - from.z) / dir.z
	var hit := from + dir * t
	var c := Vector2i(roundi(hit.x), roundi(-hit.y))
	return c if sim.in_bounds(c) else Vector2i(-1, -1)


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseButton and event.pressed:
		var c := _cell_at_mouse()
		if c.x < 0:
			return
		if event.button_index == MOUSE_BUTTON_LEFT:
			if sim.grow(c):
				_rebuild_roots()
		elif event.button_index == MOUSE_BUTTON_RIGHT:
			if sim.cut(c):
				_rebuild_roots()


func _process(delta: float) -> void:
	sim.step(delta)
	rebuild_timer += delta
	if rebuild_timer >= 1.0:
		rebuild_timer = 0.0
		_rebuild_roots()
	var c := _cell_at_mouse()
	hover = c
	hover_box.visible = c.x >= 0
	if c.x >= 0:
		hover_box.position = Vector3(c.x, -c.y, 0.0)
		var what: String = ["soil", "rock", "water", "mineral", "crystal"][sim.kind_at(c)]
		var line := "%s  (depth %d)" % [what, c.y]
		if sim.roots.has(c):
			line += "  root, flow %.1f%s" % [sim.flow.get(c, 0.0), "  ROTTING" if sim.roots[c]["rot"] else ""]
		elif sim.claimed.has(c):
			line += "  claimed by rival"
		elif sim.growable(c) and sim.is_frontier(c):
			line += "  grow cost %d" % ceil(sim.cost(c))
		elif sim.kind_at(c) == Sim.C.ROCK and not sim.has("rocktips"):
			line += "  needs Rock Tips"
		elif sim.kind_at(c) == Sim.C.CRYSTAL and not sim.has("taproot"):
			line += "  needs Taproot"
		if sim.water_left.has(c) and not sim.claimed.has(c):
			line += "  left %d" % sim.water_left[c]
		tip_label.text = line
	else:
		tip_label.text = ""
