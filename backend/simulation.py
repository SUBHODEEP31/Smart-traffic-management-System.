import math
import random
from collections import defaultdict
from typing import Dict, List, Optional, Set, Tuple

import networkx as nx
import osmnx as ox

from .graph import load_graph, graph_to_geojson, node_coord
from .agents import build_agent


class MarkovPredictor:
    """Lightweight sparse transition predictor for demo jam forecasting."""

    def __init__(self):
        self.transitions = defaultdict(lambda: defaultdict(float))

    def record_transition(self, from_edge, to_edge, weight: float = 0.1):
        self.transitions[from_edge][to_edge] += weight

    def predict_next_jams(self, current_jams, steps: int = 10):
        frontier = [(jam["u"], jam["v"], jam.get("k", 0)) for jam in current_jams]
        predicted = []

        for step in range(1, steps + 1):
            scored = []
            seen = set()

            for edge in frontier:
                next_candidates = sorted(
                    self.transitions.get(edge, {}).items(),
                    key=lambda item: item[1],
                    reverse=True,
                )[:3]

                for next_edge, score in next_candidates:
                    if next_edge in seen:
                        continue
                    seen.add(next_edge)
                    scored.append((next_edge, score))

            predicted.append(
                {
                    "step": step,
                    "predicted_jams": [{"u": e[0], "v": e[1]} for e, _ in scored[:5]],
                    "confidence": min(0.95, 0.45 + step * 0.05) if scored else 0.25,
                }
            )

            frontier = [edge for edge, _ in scored] or frontier

        return predicted


class CitySimulator:
    def __init__(self):
        self.G = load_graph()
        self.geojson = graph_to_geojson(self.G)

        self.traffic_load = {(u, v, k): 0 for u, v, k in self.G.edges(keys=True)}
        self.blocked_nodes: Set[int] = set()
        self.blocked_edges: Set[tuple] = set()
        self.upgraded_edges: Set[tuple] = set()
        self.panic_edges: Dict[Tuple[int, int, int], float] = {}

        self.agents: List = []
        self.agent_id_counter = 1
        self.time_step = 0

        self.markov = MarkovPredictor()
        self.collision_grid = {}

        self.panic_zones = []
        self.escort_vehicle_id: Optional[int] = None
        self.escorted_emergency_vehicles = 0

        nodes = list(self.G.nodes())
        self.hotspots = random.sample(nodes, min(3, len(nodes)))
        self.hotspot_coords = [node_coord(self.G, h) for h in self.hotspots]

        self.demo_light_nodes = self._select_demo_light_nodes()
        self.traffic_lights = self._init_traffic_lights()

        self.congested_routes = []
        self.safe_routes = []

        self._set_dynamic_weights()
        self._update_route_annotations()

    # ---------------------------
    # Utility helpers
    # ---------------------------

    def _distance_m(self, lon1, lat1, lon2, lat2):
        dlat = math.radians(lat2 - lat1)
        dlon = math.radians(lon2 - lon1)
        a = (
            math.sin(dlat / 2) ** 2
            + math.cos(math.radians(lat1))
            * math.cos(math.radians(lat2))
            * math.sin(dlon / 2) ** 2
        )
        return 6371000 * 2 * math.asin(math.sqrt(a))

    def _point_distance_m(self, a, b):
        if not a or not b:
            return float("inf")
        return self._distance_m(a[0], a[1], b[0], b[1])

    def _heuristic(self, a, b):
        an = self.G.nodes[a]
        bn = self.G.nodes[b]
        return self._distance_m(an["x"], an["y"], bn["x"], bn["y"])

    def _best_key(self, u, v):
        if not self.G.has_edge(u, v):
            return None
        return min(
            self.G[u][v].keys(),
            key=lambda kk: self.G[u][v][kk].get(
                "dynamic_weight",
                self.G[u][v][kk].get("length", 1.0),
            ),
        )

    def _edge_path(self, u, v, k):
        if not self.G.has_edge(u, v):
            return []
        data = self.G[u][v][k]
        geom = data.get("geometry")
        if geom is not None:
            return [[x, y] for x, y in geom.coords]
        return [node_coord(self.G, u), node_coord(self.G, v)]

    def _select_demo_light_nodes(self):
        ranked = sorted(self.G.degree(), key=lambda item: item[1], reverse=True)
        chosen = []

        for node, deg in ranked:
            if deg >= 3:
                chosen.append(node)
            if len(chosen) == 2:
                break

        if len(chosen) < 2:
            for node, _ in ranked:
                if node not in chosen:
                    chosen.append(node)
                if len(chosen) == 2:
                    break

        return chosen[:2]

    def _init_traffic_lights(self):
        lights = {}
        for idx, node in enumerate(self.demo_light_nodes):
            lights[node] = {
                "state": "GREEN" if idx == 0 else "RED",
                "mode": "AUTO",
                "offset": idx,
                "label": f"SIGNAL-{idx + 1}",
            }
        return lights

    def _get_agent_by_id(self, agent_id: Optional[int]):
        if agent_id is None:
            return None
        for agent in self.agents:
            if agent.id == agent_id:
                return agent
        return None

    def _current_segment(self, agent):
        if not getattr(agent, "route_nodes", None):
            return None
        if len(agent.route_nodes) < 2:
            return None

        idx = max(0, min(int(agent.progress), len(agent.route_nodes) - 2))
        u = agent.route_nodes[idx]
        v = agent.route_nodes[idx + 1]

        if self.G.has_edge(u, v):
            key = self._best_key(u, v)
            if key is not None:
                return (u, v, key)

        if self.G.has_edge(v, u):
            key = self._best_key(v, u)
            if key is not None:
                return (v, u, key)

        return None

    def _remaining_route_segments(self, agent, max_segments: int = 14):
        if not getattr(agent, "route_nodes", None):
            return []
        if len(agent.route_nodes) < 2:
            return []

        idx = max(0, min(int(agent.progress), len(agent.route_nodes) - 2))
        segments = []

        for i in range(idx, min(len(agent.route_nodes) - 1, idx + max_segments)):
            u = agent.route_nodes[i]
            v = agent.route_nodes[i + 1]
            key = self._best_key(u, v)
            if key is not None:
                segments.append(self._edge_path(u, v, key))
            else:
                segments.append([node_coord(self.G, u), node_coord(self.G, v)])

        return segments

    def _freeze_agent(self, agent):
        agent.status = "frozen"
        agent.speed = 0.0

    def _thaw_agent(self, agent):
        agent.status = "moving"
        agent.speed = getattr(agent, "base_speed", 1.0)

    def _select_escort_vehicle(self, longitude: float, latitude: float):
        best_agent = None
        best_distance = float("inf")

        for agent in self.agents:
            if agent.type != "EMERGENCY":
                continue
            if agent.status == "arrived":
                continue

            pos = agent.current_position()
            if not pos:
                continue

            dist = self._distance_m(longitude, latitude, pos[0], pos[1])
            if dist < best_distance:
                best_distance = dist
                best_agent = agent

        return best_agent.id if best_agent else None

    def _release_some_frozen(self, limit: int = 3):
        released = 0
        for agent in self.agents:
            if released >= limit:
                break
            if agent.type == "NORMAL" and agent.status == "frozen":
                self._thaw_agent(agent)
                released += 1

    def _rebuild_traffic_load(self):
        self.traffic_load = {(u, v, k): 0 for u, v, k in self.G.edges(keys=True)}

        for agent in self.agents:
            if agent.status == "arrived":
                continue

            seg = self._current_segment(agent)
            if not seg:
                continue

            self.traffic_load[seg] += 2 if agent.status == "frozen" else 1

    def _set_dynamic_weights(self):
        for u, v, k, data in self.G.edges(keys=True, data=True):
            load = self.traffic_load.get((u, v, k), 0)
            multiplier = 1 + min(load / 5.0, 4.0)

            if (u, v, k) in self.upgraded_edges:
                multiplier *= 0.75

            if (u, v, k) in self.blocked_edges:
                multiplier *= 25.0

            if (u, v, k) in self.panic_edges:
                multiplier *= self.panic_edges[(u, v, k)]

            base = data.get("base_travel_time", data.get("length", 1.0))
            data["dynamic_weight"] = max(base * multiplier, 0.01)

    def _is_path_valid(self, path):
        return path and not any(node in self.blocked_nodes for node in path)

    def _pick_best_route(self, source, target, mode: str = "dijkstra"):
        if source == target:
            return [source]

        if source in self.blocked_nodes or target in self.blocked_nodes:
            raise nx.NetworkXNoPath("Source or target blocked")

        if mode == "astar":
            path = nx.astar_path(
                self.G,
                source,
                target,
                heuristic=self._heuristic,
                weight="dynamic_weight",
            )
        else:
            # For this prototype, keep dijkstra as the default reliable path solver.
            path = nx.shortest_path(
                self.G,
                source,
                target,
                weight="dynamic_weight",
                method="dijkstra",
            )

        if not self._is_path_valid(path):
            raise nx.NetworkXNoPath("Blocked nodes on path")

        return path

    def _update_collision_grid(self):
        grid_size = 0.001
        self.collision_grid = {}

        for agent in self.agents:
            pos = agent.current_position()
            if not pos:
                continue

            cell_key = (int(pos[0] / grid_size), int(pos[1] / grid_size))
            self.collision_grid.setdefault(cell_key, []).append(agent)

    def _check_nearby_agents(self, agent, radius: float = 0.00045):
        pos = agent.current_position()
        if not pos:
            return []

        grid_size = 0.001
        cell_key = (int(pos[0] / grid_size), int(pos[1] / grid_size))
        nearby = []

        for dx in [-1, 0, 1]:
            for dy in [-1, 0, 1]:
                check_key = (cell_key[0] + dx, cell_key[1] + dy)
                nearby.extend(self.collision_grid.get(check_key, []))

        result = []
        for other in nearby:
            if other.id == agent.id:
                continue
            other_pos = other.current_position()
            if other_pos and math.dist(pos, other_pos) < radius:
                result.append(other)

        return result

    def _update_traffic_lights(self):
        if not self.traffic_lights:
            return

        escort_agent = self._get_agent_by_id(self.escort_vehicle_id)
        escort_pos = escort_agent.current_position() if escort_agent else None

        if escort_pos:
            ordered = sorted(
                self.traffic_lights.items(),
                key=lambda item: self._distance_m(
                    escort_pos[0],
                    escort_pos[1],
                    self.G.nodes[item[0]]["x"],
                    self.G.nodes[item[0]]["y"],
                ),
            )

            for idx, (node, light) in enumerate(ordered):
                light["mode"] = "AUTO"
                if idx == 0:
                    light["state"] = "GREEN"
                elif idx == 1:
                    light["state"] = "RED" if (self.time_step // 3) % 2 == 0 else "YELLOW"
                else:
                    light["state"] = "RED"
            return

        # No escort active -> alternate the two demo lights instead of syncing them together.
        for node, light in self.traffic_lights.items():
            offset = light.get("offset", 0)
            phase = (self.time_step // 4 + offset * 2) % 6

            if phase in (0, 1):
                light["state"] = "GREEN"
            elif phase == 2:
                light["state"] = "YELLOW"
            elif phase in (3, 4):
                light["state"] = "RED"
            else:
                light["state"] = "YELLOW"

    def _update_route_annotations(self):
        scored_edges = []
        for edge, load in self.traffic_load.items():
            score = load
            if edge in self.panic_edges:
                score += 15
            scored_edges.append((edge, score))

        scored_edges.sort(key=lambda item: item[1], reverse=True)

        self.congested_routes = []
        for (u, v, k), score in scored_edges[:18]:
            if score <= 0:
                continue
            self.congested_routes.append(self._edge_path(u, v, k))

        escort_agent = self._get_agent_by_id(self.escort_vehicle_id)
        if escort_agent and escort_agent.status != "arrived":
            self.safe_routes = self._remaining_route_segments(escort_agent, max_segments=16)
        else:
            self.safe_routes = []
            quiet_edges = sorted(self.traffic_load.items(), key=lambda item: item[1])[:10]
            for (u, v, k), _ in quiet_edges:
                self.safe_routes.append(self._edge_path(u, v, k))

    # ---------------------------
    # Agent lifecycle
    # ---------------------------

    def spawn_agents(self, total_vehicles: int = 24, routing_mode: str = "dijkstra", mode: str = "normal"):
        total_vehicles = max(10, min(60, total_vehicles))

        if mode == "concert":
            normal_ratio = 0.82
        elif mode == "disaster":
            normal_ratio = 0.55
        elif mode == "traffic":
            normal_ratio = 0.75
        else:
            normal_ratio = 0.70

        normal_count = int(total_vehicles * normal_ratio)
        emergency_count = total_vehicles - normal_count

        self.traffic_load = {(u, v, k): 0 for u, v, k in self.G.edges(keys=True)}
        self.panic_edges = {}
        self.panic_zones = []
        self.escort_vehicle_id = None
        self.escorted_emergency_vehicles = 0
        self.time_step = 0

        self.traffic_lights = self._init_traffic_lights()

        nodes = list(self.G.nodes())
        agents = []

        def make_agent(agent_type: str):
            attempts = 0
            while attempts < 30:
                attempts += 1
                source = random.choice(nodes)
                target = random.choice(nodes)
                if source == target:
                    continue

                try:
                    path = self._pick_best_route(source, target, mode=routing_mode)
                except nx.NetworkXNoPath:
                    continue

                agent = build_agent(self.agent_id_counter, agent_type, path, self.G)
                self.agent_id_counter += 1

                agent.base_speed = max(getattr(agent, "speed", 1.0), 0.4)
                agent.speed = agent.base_speed
                agent.status = getattr(agent, "status", "moving") or "moving"
                agent.progress = float(getattr(agent, "progress", 0.0))

                if agent_type == "EMERGENCY":
                    agent.base_speed *= 1.2
                    agent.speed = agent.base_speed

                return agent

            return None

        for _ in range(normal_count):
            agent = make_agent("NORMAL")
            if agent:
                agents.append(agent)

        for _ in range(emergency_count):
            agent = make_agent("EMERGENCY")
            if agent:
                agents.append(agent)

        self.agents = agents
        self._rebuild_traffic_load()
        self._set_dynamic_weights()
        self._update_route_annotations()
        return agents

    def set_mode(self, mode: str = "normal", total_vehicles: int = 24):
        return self.spawn_agents(total_vehicles=total_vehicles, routing_mode="dijkstra", mode=mode)

    def simulate_tick(self):
        self.time_step += 1
        self._update_traffic_lights()
        self._update_collision_grid()

        escort_agent = self._get_agent_by_id(self.escort_vehicle_id)
        escort_pos = escort_agent.current_position() if escort_agent else None

        updated_agents = []

        for agent in self.agents:
            is_escort = agent.id == self.escort_vehicle_id

            if agent.status == "arrived":
                updated_agents.append(agent)
                continue

            if agent.status == "frozen" and not is_escort:
                updated_agents.append(agent)
                continue

            if agent.status == "frozen" and is_escort:
                self._thaw_agent(agent)

            old_progress = float(agent.progress)
            base_speed = getattr(agent, "base_speed", max(getattr(agent, "speed", 1.0), 0.4))

            move_amount = base_speed * (0.34 if is_escort else 0.18)

            nearby = self._check_nearby_agents(agent)
            if nearby and not is_escort:
                move_amount *= max(0.35, 1 - len(nearby) * 0.08)

            if is_escort:
                move_amount *= 1.25

            node_index = min(int(agent.progress), len(agent.route_nodes) - 1)
            current_node = agent.route_nodes[node_index]

            if current_node in self.traffic_lights:
                signal_state = self.traffic_lights[current_node]["state"]
                if signal_state == "RED" and not is_escort:
                    move_amount = 0.0
                elif signal_state == "YELLOW" and not is_escort:
                    move_amount *= 0.35

            current_pos = agent.current_position()

            # Hold nearby normal traffic when an escort is active.
            if (
                escort_pos
                and not is_escort
                and agent.type == "NORMAL"
                and current_pos
                and self._point_distance_m(current_pos, escort_pos) < 120
            ):
                self._freeze_agent(agent)
                updated_agents.append(agent)
                continue

            agent.progress += move_amount
            agent.speed = 0.0 if agent.status == "frozen" else round(base_speed, 2)

            new_node_index = min(int(agent.progress), len(agent.route_nodes) - 1)

            if 0 < new_node_index < len(agent.route_nodes) - 1:
                prev_u = agent.route_nodes[new_node_index - 1]
                prev_v = agent.route_nodes[new_node_index]
                next_u = agent.route_nodes[new_node_index]
                next_v = agent.route_nodes[new_node_index + 1]

                prev_k = self._best_key(prev_u, prev_v) or 0
                next_k = self._best_key(next_u, next_v) or 0
                self.markov.record_transition(
                    (prev_u, prev_v, prev_k),
                    (next_u, next_v, next_k),
                    weight=0.2 if is_escort else 0.1,
                )

            if agent.progress >= len(agent.route_coords) - 1:
                agent.progress = len(agent.route_coords) - 1
                agent.status = "arrived"
                agent.speed = 0.0

                if is_escort:
                    self.escorted_emergency_vehicles += 1
                    self.escort_vehicle_id = None
                    self._release_some_frozen(limit=999)

                    for zone in reversed(self.panic_zones):
                        if zone.get("status") == "ACTIVE":
                            zone["status"] = "RESOLVED"
                            zone["escort_completed"] = True
                            break

            updated_agents.append(agent)

        self.agents = updated_agents

        # If escort is over, slowly release vehicles even if some remain frozen.
        if self.escort_vehicle_id is None and any(a.status == "frozen" for a in self.agents):
            self._release_some_frozen(limit=3)

        self._rebuild_traffic_load()
        self._set_dynamic_weights()
        self._update_route_annotations()

    # ---------------------------
    # Public data / API helpers
    # ---------------------------

    def get_agent_states(self):
        return [
            {
                "id": agent.id,
                "type": agent.type,
                "position": agent.current_position(),
                "route": agent.route_coords,
                "status": agent.status,
                "color": getattr(agent, "color", [255, 255, 255]),
                "speed": 0.0 if agent.status == "frozen" else round(getattr(agent, "base_speed", agent.speed), 2),
                "is_escort": agent.id == self.escort_vehicle_id,
            }
            for agent in self.agents
        ]

    def get_traffic_matrix(self):
        jams = []

        for (u, v, k), load in self.traffic_load.items():
            if load >= 2 or (u, v, k) in self.panic_edges:
                jams.append(
                    {
                        "u": u,
                        "v": v,
                        "k": k,
                        "load": load + (8 if (u, v, k) in self.panic_edges else 0),
                        "path": self._edge_path(u, v, k),
                    }
                )

        return {
            "total_edges": len(self.traffic_load),
            "jammed_edges": len(jams),
            "jams": jams,
        }

    def predict_next_jams(self, steps: int = 10):
        current_jams = self.get_traffic_matrix()["jams"]
        predictions = self.markov.predict_next_jams(current_jams, steps)
        return {
            "predicted_jams": [
                {
                    "step": p["step"],
                    "node_id": p["predicted_jams"][0]["u"] if p["predicted_jams"] else 0,
                    "confidence": p["confidence"],
                }
                for p in predictions
            ]
        }

    def sever_node(self, node_id: int):
        if node_id not in self.G.nodes:
            return False
        self.blocked_nodes.add(node_id)
        self._set_dynamic_weights()
        return True

    def upgrade_edge(self, u: int, v: int):
        if not self.G.has_edge(u, v):
            return False
        for k in self.G[u][v].keys():
            self.upgraded_edges.add((u, v, k))
        self._set_dynamic_weights()
        return True

    def block_edge(self, u: int, v: int):
        if not self.G.has_edge(u, v):
            return False
        for k in self.G[u][v].keys():
            self.blocked_edges.add((u, v, k))
        self._set_dynamic_weights()
        return True

    def get_panic_zones(self):
        return self.panic_zones

    def get_telemetry(self):
        moving = sum(1 for a in self.agents if a.status == "moving")
        arrived = sum(1 for a in self.agents if a.status == "arrived")
        frozen = sum(1 for a in self.agents if a.status == "frozen")
        emergency = sum(1 for a in self.agents if a.type == "EMERGENCY")

        avg_speed = 0.0
        if self.agents:
            avg_speed = round(
                sum(0.0 if a.status == "frozen" else getattr(a, "base_speed", a.speed) for a in self.agents)
                / len(self.agents),
                2,
            )

        return {
            "total_vehicles": len(self.agents),
            "moving_vehicles": moving,
            "arrived_vehicles": arrived,
            "frozen_vehicles": frozen,
            "emergency_vehicles": emergency,
            "active_panic_zones": len([z for z in self.panic_zones if z.get("status") == "ACTIVE"]),
            "avg_speed": avg_speed,
            "jammed_edges": self.get_traffic_matrix()["jammed_edges"],
            "escort_vehicle_id": self.escort_vehicle_id,
            "escorted_emergency_vehicles": self.escorted_emergency_vehicles,
        }

    def trigger_panic(self, longitude: float, latitude: float):
        closest_node = ox.distance.nearest_nodes(self.G, X=longitude, Y=latitude)
        if closest_node is None:
            return {"status": "error", "message": "No suitable graph node found"}

        focus_nodes = {closest_node}
        focus_nodes.update(list(self.G.neighbors(closest_node)))

        affected_edges = set()
        grid_penalty = 200.0

        for node in focus_nodes:
            for neighbor in self.G.neighbors(node):
                if self.G.has_edge(node, neighbor):
                    for key in self.G[node][neighbor].keys():
                        edge_key = (node, neighbor, key)
                        affected_edges.add(edge_key)
                        self.panic_edges[edge_key] = grid_penalty

                if self.G.has_edge(neighbor, node):
                    for key in self.G[neighbor][node].keys():
                        edge_key = (neighbor, node, key)
                        affected_edges.add(edge_key)
                        self.panic_edges[edge_key] = grid_penalty

        vehicles_frozen = 0
        emergency_nearby = 0

        for agent in self.agents:
            pos = agent.current_position()
            if not pos:
                continue

            dist = self._distance_m(longitude, latitude, pos[0], pos[1])

            if agent.type == "EMERGENCY" and agent.status != "arrived" and dist < 450:
                emergency_nearby += 1

            if agent.type == "NORMAL" and agent.status == "moving" and dist < 220:
                self._freeze_agent(agent)
                vehicles_frozen += 1

        escort_id = self._select_escort_vehicle(longitude, latitude)
        self.escort_vehicle_id = escort_id

        escort_agent = self._get_agent_by_id(escort_id)
        if escort_agent:
            self._thaw_agent(escort_agent)
            escort_agent.base_speed *= 1.15
            escort_agent.speed = escort_agent.base_speed

        zone = {
            "id": len(self.panic_zones) + 1,
            "longitude": longitude,
            "latitude": latitude,
            "closest_node": closest_node,
            "affected_edges": len(affected_edges),
            "vehicles_frozen": vehicles_frozen,
            "emergency_vehicles_nearby": emergency_nearby,
            "escort_vehicle_id": escort_id,
            "grid_penalty": grid_penalty,
            "status": "ACTIVE",
        }

        self.panic_zones.append(zone)

        self._rebuild_traffic_load()
        self._set_dynamic_weights()
        self._update_route_annotations()

        return {
            "status": "ok",
            **zone,
            "traffic": self.get_traffic_matrix(),
            "lights": self.get_traffic_lights(),
            "telemetry": self.get_telemetry(),
            "message": "panic zone created and escort protocol activated",
        }

    def get_traffic_lights(self):
        payload = {}
        for node, info in self.traffic_lights.items():
            payload[node] = {
                "state": info["state"],
                "x": self.G.nodes[node]["x"],
                "y": self.G.nodes[node]["y"],
                "mode": info.get("mode", "AUTO"),
                "label": info.get("label", ""),
            }
        return payload


sim = CitySimulator()