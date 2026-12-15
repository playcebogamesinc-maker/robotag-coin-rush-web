"""Export the Coin Rush track from the engine game repo into src/data/track.json.

    python3 tools/export_track.py <path to robotag-coin-rush checkout>

Reads content/scenes/main.rails.json (baked with the game's tools/rail_curves.py, the same
curves the engine draws), the coins layer and the spawn/home spots of the maze layer.
"""
import json, math, sys, os

game = sys.argv[1]
sys.path.insert(0, os.path.join(game, "tools"))
from rail_curves import load_rails, port_direction  # noqa: E402

rails_path = os.path.join(game, "content/scenes/main.rails.json")
doc = json.load(open(rails_path))
curves = load_rails(rails_path)
names = {}
src = open(os.path.join(game, "tools/track_layout.py")).read()
# Node names in NODES order map to ids n_8e71{index+1:04x}.
import ast
block = src[src.index("NODES = {"):]
block = block[: block.index("}") + 1]
node_names = list(ast.literal_eval(block.split("=", 1)[1]).keys())
for i, n in enumerate(node_names):
    names["n_8e71{:04x}".format(i + 1)] = n

r = lambda v: round(float(v), 3)
nodes = []
index = {}
for i, n in enumerate(doc["nodes"]):
    index[n["id"]] = i
    nodes.append({
        "id": n["id"], "name": names.get(n["id"], n["id"]),
        "pos": [r(v) for v in n["position"]],
        "ports": [[r(d[0]), r(d[1]), r(d[2])] for d in (port_direction(n, p) for p in range(len(n["ports"])))],
    })
edges = []
for e in doc["edges"]:
    c = curves[e["id"]]
    step = 0.5
    pts = [[r(p[0]), r(p[1]), r(p[2])] for (_, p, _, _) in c.sample(step)]
    edges.append({"id": e["id"], "from": [index[e["from"][0]], e["from"][1]], "to": [index[e["to"][0]], e["to"][1]],
                  "length": r(c.length), "pts": pts})
coins = []
for ent in json.load(open(os.path.join(game, "content/scenes/main.coins.layer.json")))["entities"]:
    t = ent.get("components", {}).get("Transform")
    if ent.get("prefab", "").endswith("coin.prefab.json") and t:
        coins.append([r(v) for v in t["position"]])
spawns, homes = [], {}
for ent in json.load(open(os.path.join(game, "content/scenes/main.maze.layer.json")))["entities"]:
    s = ent.get("components", {}).get("MazeSpot")
    if not s:
        continue
    if s.get("role"):
        homes[s["role"]] = index[s["node"]]
    else:
        spawns.append(index[s["node"]])
out = {"source": "robotag-coin-rush content/scenes (Dec 13 2026 track)", "junctionRadius": 4.0,
       "nodes": nodes, "edges": edges, "coins": coins, "spawns": spawns, "botHome": homes.get("blinky")}
path = os.path.join(os.path.dirname(__file__), "..", "src", "data", "track.json")
json.dump(out, open(path, "w"), separators=(",", ":"))
print(len(nodes), "nodes", len(edges), "edges", len(coins), "coins", "spawns", spawns,
      "length", round(sum(e["length"] for e in edges)), "m", os.path.getsize(path) // 1024, "KB")
