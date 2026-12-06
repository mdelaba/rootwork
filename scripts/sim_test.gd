extends SceneTree
## Headless balance bot. Run: timeout 120 godot --headless --path . --script res://scripts/sim_test.gd

func _targets(s: Sim) -> Array[Vector2i]:
	var t: Array[Vector2i] = []
	for x in Sim.W:
		for y in Sim.H:
			var p := Vector2i(x, y)
			var k := s.kind_at(p)
			if s.roots.has(p) or s.claimed.has(p):
				continue
			if k == Sim.C.WATER or k == Sim.C.MINERAL or (k == Sim.C.CRYSTAL and s.has("taproot")):
				t.append(p)
	return t


func _init() -> void:
	var s := Sim.new(7)
	var order := ["cap1", "resist", "rocktips", "taproot", "cap2", "storage", "cap3"]
	var dt := 0.5
	var next_report := 300.0
	while not s.won and s.time < 7200.0:
		for id in order:
			if s.can_buy(id):
				s.buy(id)
		# cut rot
		var worst := Vector2i(-1, -1)
		for p in s.roots.keys():
			if s.roots[p]["rot"] and (worst.x < 0 or p.y < worst.y):
				worst = p
		if worst.x >= 0:
			s.cut(worst)
		var tg := _targets(s)
		var best := Vector2i(-1, -1)
		var best_d := 9999
		var best_c := 9999.0
		for x in Sim.W:
			for y in Sim.H:
				var f := Vector2i(x, y)
				if not s.growable(f) or not s.is_frontier(f):
					continue
				var d := 9999
				for t in tg:
					d = mini(d, absi(t.x - f.x) + absi(t.y - f.y))
				var c := s.cost(f)
				if d < best_d or (d == best_d and c < best_c):
					best = f
					best_d = d
					best_c = c
		if best.x >= 0 and s.sap >= best_c:
			s.grow(best)
		s.step(dt)
		if s.time >= next_report:
			next_report += 300.0
			print("t=%d sap=%d total=%d stage=%d roots=%d rot=%.2f inc=%.1f" % [s.time, s.sap, s.total, s.stage(), s.roots.size(), s.rot_fraction(), s.income])
	print("RESULT won=%s time=%d min total=%d stage=%d" % [s.won, s.time / 60.0, s.total, s.stage()])
	quit()
