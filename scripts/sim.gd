class_name Sim
extends RefCounted
## Pure game logic for Rootwork. No nodes, so it can be tested headless.

signal changed
signal message(text: String)

const W := 11
const H := 8
const TRUNK := Vector2i(5, 0)
const LEAF_INCOME := 0.4  # passive trickle so a bad start can never soft-lock
enum C { SOIL, ROCK, WATER, MINERAL, CRYSTAL }
const STAGES: Array[float] = [0.0, 120.0, 600.0, 2200.0, 6500.0, 15000.0]
const DIRS: Array[Vector2i] = [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]
const YIELD := {C.WATER: 0.8, C.MINERAL: 1.6, C.CRYSTAL: 6.0}
const UPG := {
	"rocktips": {"name": "Rock Tips", "cost": 120.0, "desc": "Roots can grow through rock (cost x2.5)."},
	"cap1": {"name": "Thick Roots I", "cost": 80.0, "desc": "Segment capacity 2.5 to 4."},
	"cap2": {"name": "Thick Roots II", "cost": 300.0, "req": "cap1", "desc": "Segment capacity to 6."},
	"cap3": {"name": "Thick Roots III", "cost": 1100.0, "req": "cap2", "desc": "Segment capacity to 9."},
	"fungal": {"name": "Fungal Web", "cost": 260.0, "excl": "taproot", "desc": "Minerals within 2 cells feed you at 40%. Excludes Taproot."},
	"taproot": {"name": "Taproot", "cost": 420.0, "excl": "fungal", "desc": "Unlocks crystal veins, deep roots 35% cheaper. Excludes Fungal Web."},
	"resist": {"name": "Rot Resistance", "cost": 200.0, "desc": "Rot starts later and spreads less."},
	"storage": {"name": "Drought Storage", "cost": 380.0, "desc": "Dry season costs less flow."},
}

var rng := RandomNumberGenerator.new()
var grid: Array = []
var water_left: Dictionary = {}
var water_max: Dictionary = {}
var claimed: Dictionary = {}
var eta: Dictionary = {}
var roots: Dictionary = {}  # Vector2i -> {"p": Vector2i, "rot": bool}
var flow: Dictionary = {}
var owned: Dictionary = {}
var sap := 30.0
var total := 0.0
var income := 0.0
var time := 0.0
var won := false
var rot_timer := 0.0
var spread_timer := 0.0
var rot_dmg_timer := 0.0


func _init(seed_value: int = 1) -> void:
	rng.seed = seed_value
	_generate()
	roots[TRUNK] = {"p": Vector2i(-1, -1), "rot": false}


func _generate() -> void:
	for x in W:
		var col: Array = []
		for y in H:
			col.append(C.SOIL)
		grid.append(col)
	var used: Dictionary = {}
	for dx in range(-1, 2):
		for dy in range(0, 2):
			used[TRUNK + Vector2i(dx, dy)] = true
	_place(C.WATER, 6, 2, 6, used)
	_place(C.MINERAL, 7, 1, 6, used)
	_place(C.CRYSTAL, 3, 6, 7, used)
	_place(C.ROCK, 14, 1, 7, used)
	for p in water_left.keys():
		eta[p] = rng.randf_range(100.0, 280.0)


func _place(kind: int, count: int, y0: int, y1: int, used: Dictionary) -> void:
	var placed := 0
	var guard := 0
	while placed < count and guard < 500:
		guard += 1
		var p := Vector2i(rng.randi_range(0, W - 1), rng.randi_range(y0, y1))
		if used.has(p):
			continue
		used[p] = true
		grid[p.x][p.y] = kind
		if kind == C.WATER:
			var amt := rng.randf_range(120.0, 220.0)
			water_left[p] = amt
			water_max[p] = amt
		elif kind == C.CRYSTAL:
			water_left[p] = 150.0
			water_max[p] = 150.0
		placed += 1


func has(id: String) -> bool:
	return owned.has(id)


func in_bounds(p: Vector2i) -> bool:
	return p.x >= 0 and p.y >= 0 and p.x < W and p.y < H


func kind_at(p: Vector2i) -> int:
	return grid[p.x][p.y]


func is_frontier(p: Vector2i) -> bool:
	for d in DIRS:
		if roots.has(p + d):
			return true
	return false


func growable(p: Vector2i) -> bool:
	if not in_bounds(p) or roots.has(p) or claimed.has(p):
		return false
	var k := kind_at(p)
	if k == C.ROCK and not has("rocktips"):
		return false
	if k == C.CRYSTAL and not has("taproot"):
		return false
	return true


func cost(p: Vector2i) -> float:
	var base := 5.0 * (1.0 + 0.55 * p.y)
	if has("taproot") and p.y >= 4:
		base *= 0.65
	if in_bounds(p) and kind_at(p) == C.ROCK:
		base *= 2.5
	return base * (1.0 + 0.05 * roots.size())


func can_grow(p: Vector2i) -> bool:
	return growable(p) and is_frontier(p) and sap >= cost(p)


func grow(p: Vector2i) -> bool:
	if not growable(p) or not is_frontier(p):
		return false
	var c := cost(p)
	if sap < c:
		message.emit("Not enough sap (%d needed)." % ceil(c))
		return false
	sap -= c
	var parent := TRUNK
	for d in DIRS:
		if roots.has(p + d):
			parent = p + d
			break
	roots[p] = {"p": parent, "rot": false}
	changed.emit()
	return true


func cut(p: Vector2i) -> bool:
	if p == TRUNK or not roots.has(p):
		return false
	var doomed: Array[Vector2i] = [p]
	var i := 0
	while i < doomed.size():
		var cur := doomed[i]
		i += 1
		for q in roots.keys():
			if roots[q]["p"] == cur:
				doomed.append(q)
	for q in doomed:
		roots.erase(q)
	changed.emit()
	return true


func can_buy(id: String) -> bool:
	var u: Dictionary = UPG[id]
	if owned.has(id) or sap < u["cost"]:
		return false
	if u.has("req") and not owned.has(u["req"]):
		return false
	if u.has("excl") and owned.has(u["excl"]):
		return false
	return true


func buy(id: String) -> bool:
	if not can_buy(id):
		return false
	sap -= UPG[id]["cost"]
	owned[id] = true
	changed.emit()
	return true


func capacity() -> float:
	if has("cap3"):
		return 9.0
	if has("cap2"):
		return 6.0
	if has("cap1"):
		return 4.0
	return 2.5


func is_dry() -> bool:
	return fmod(time, 65.0) >= 40.0


func season_mult() -> float:
	if not is_dry():
		return 1.0
	return 0.65 if has("storage") else 0.35


func stage() -> int:
	var s := 0
	for i in range(STAGES.size()):
		if total >= STAGES[i]:
			s = i
	return s


func rot_fraction() -> float:
	var n := 0
	for p in roots.keys():
		if roots[p]["rot"]:
			n += 1
	return float(n) / float(roots.size())


func _produce_map() -> Dictionary:
	var prod: Dictionary = {}
	for p in roots.keys():
		if roots[p]["rot"]:
			continue
		var k := kind_at(p)
		if YIELD.has(k) and not claimed.has(p):
			if (k == C.WATER or k == C.CRYSTAL) and water_left[p] <= 0.0:
				continue
			prod[p] = YIELD[k]
	if has("fungal"):
		for x in W:
			for y in H:
				var m := Vector2i(x, y)
				if kind_at(m) != C.MINERAL or roots.has(m):
					continue
				for r in roots.keys():
					if not roots[r]["rot"] and absi(r.x - m.x) + absi(r.y - m.y) <= 2:
						prod[r] = prod.get(r, 0.0) + YIELD[C.MINERAL] * 0.4
						break
	return prod


func step(dt: float) -> void:
	if won:
		return
	time += dt
	var prod := _produce_map()
	var order: Array[Vector2i] = [TRUNK]
	var i := 0
	var kids: Dictionary = {}
	for p in roots.keys():
		if p != TRUNK:
			var par: Vector2i = roots[p]["p"]
			if not kids.has(par):
				kids[par] = []
			kids[par].append(p)
	while i < order.size():
		var cur := order[i]
		i += 1
		for q in kids.get(cur, []):
			order.append(q)
	flow.clear()
	var cap := capacity()
	for j in range(order.size() - 1, -1, -1):
		var p := order[j]
		if roots[p]["rot"]:
			flow[p] = 0.0
			continue
		var f: float = prod.get(p, 0.0)
		for q in kids.get(p, []):
			f += flow[q]
		flow[p] = f if p == TRUNK else minf(f, cap)
	income = flow[TRUNK] * season_mult() + LEAF_INCOME
	for p in prod.keys():
		if water_left.has(p):
			water_left[p] = maxf(0.0, water_left[p] - prod[p] * dt)
	for p in water_left.keys():
		if not (roots.has(p) and prod.has(p)):
			water_left[p] = minf(water_max[p], water_left[p] + (0.2 if kind_at(p) == C.WATER else 0.1) * dt)
	var rotted := 0
	for p in roots.keys():
		if roots[p]["rot"]:
			rotted += 1
	var gain := income * dt - 0.25 * rotted * dt
	sap = maxf(0.0, sap + gain)
	if gain > 0.0:
		total += gain
	_rot(dt)
	_rivals()
	if total >= STAGES[STAGES.size() - 1]:
		won = true
		message.emit("The tree has reached full height. You win.")
	changed.emit()


func _rot(dt: float) -> void:
	var interval := 45.0 / (1.0 + roots.size() / 30.0)
	if has("resist"):
		interval *= 1.5
	rot_timer += dt
	if rot_timer >= interval and roots.size() > 8:
		rot_timer = 0.0
		var keys := roots.keys()
		var pick: Vector2i = keys[rng.randi() % keys.size()]
		if pick != TRUNK and not roots[pick]["rot"]:
			roots[pick]["rot"] = true
			message.emit("Rot has appeared in your roots. Cut it off.")
	spread_timer += dt
	if spread_timer >= 5.0:
		spread_timer = 0.0
		var chance := 0.15 if has("resist") else 0.35
		var infect: Array[Vector2i] = []
		for p in roots.keys():
			if roots[p]["rot"]:
				for d in DIRS:
					var q: Vector2i = p + d
					if roots.has(q) and q != TRUNK and not roots[q]["rot"] and rng.randf() < chance:
						infect.append(q)
		for q in infect:
			roots[q]["rot"] = true
	if rot_fraction() > 0.35:
		rot_dmg_timer += dt
		if rot_dmg_timer >= 10.0:
			rot_dmg_timer = 0.0
			total *= 0.92
			message.emit("Rot is killing the tree. Progress lost.")
	else:
		rot_dmg_timer = 0.0


func _rivals() -> void:
	for p in water_left.keys():
		if grid[p.x][p.y] != C.WATER or claimed.has(p) or roots.has(p):
			continue
		if time >= eta[p]:
			claimed[p] = true
			message.emit("A rival tree took the water pocket at depth %d." % p.y)
