import random
import math
import numpy as np
from typing import List, Dict, Set
from .graph import load_graph, graph_to_geojson, node_coord
from .routing import dijkstra_route, astar_route, ant_colony_route
from .agents import build_agent, choose_vehicle_type
import networkx as nx


class MarkovPredicttor:
    """Predict next jams using traffic state transitions."""
    def __init__(self, num_edges):
        self.transition_matrix = np.ones((num_edges, num_edges)) * 0.01
        self.edge_to_idx = {}
        self.idx_to_edge = {}
        self.edge_count = 0

    def record_edge(self, edge):
        if edge not in self.edge_to_idx:
            self.edge_to_idx[edge] = self.edge_count
            self.idx_to_edge[self.edge_count] = edge
            self.edge_count += 1

    def update_transition(self, from_edge, to_edge, weight=0.1):
        if from_edge in self.edge_to_idx and to_edge in self.edge_to_idx:
            i, j = self.edge_to_idx[from_edge], self.edge_to_idx[to_edge]
            self.transition_matrix[i, j] += weight

    def predict_next_jams(self, current_jams, steps=10, threshold=0.3):
        predicted = []
        for step in range(1, steps + 1):
            next_jams = set()
            for jam in current_jams:
                edge = (jam['u'], jam['v'], jam.get('k', 0))
                if edge in self.edge_to_idx:
                    idx = self.edge_to_idx[edge]
                    probs = self.transition_matrix[idx]
                    candidates = np.argsort(probs)[-3:]
                    for cand_idx in candidates:
                        if probs[cand_idx] > threshold:
                            cand_edge = self.idx_to_edge.get(cand_idx)
                            if cand_edge:
                                next_jams.add(cand_edge)
            predicted.append({
                'step': step,
                'predicted_jams': [{'u': e[0], 'v': e[1]} for e in list(next_jams)[:5]],
                'confidence': min(0.95, 0.5 + step * 0.05)
            })
        return predicted


class CitySimulator:
    def __init__(self):
        self.G = load_graph()
        self.geojson = graph_to_geojson(self.G)
        self.traffic_load = {(u, v, k): 0 for u, v, k in self.G.edges(keys=True)}
        self.blocked_nodes: Set[int] = set()
        self.blocked_edges: Set[tuple] = set()
        self.upgraded_edges: Set[tuple] = set()
        self.agents: List = []
        self.agent_id_counter = 1
        self.time_step = 0
        self.traffic_lights = self._init_traffic_lights()
        self.markov = MarkovPredicttor(len(self.G.edges()))
        self.collision_grid = {}  # spatial hash for nearby agents

        # Select 3 random hotspots
        nodes = list(self.G.nodes())
        self.hotspots = random.sample(nodes, 3)
        self.hotspot_coords = [node_coord(self.G, h) for h in self.hotspots]

        self._set_dynamic_weights()
        self._init_markov()
        self.congested_routes = []
        self.safe_routes = []

    def _init_traffic_lights(self):
        lights = {}
        for node, deg in self.G.degree():
            if deg >= 3:
                lights[node] = {'cycle': 0, 'state': 'GREEN'}
        return lights

    def _init_markov(self):
        for u, v, k in self.G.edges(keys=True):
            self.markov.record_edge((u, v, k))

    def _update_collision_grid(self):
        """Build spatial hash grid for collision detection."""
        grid_size = 0.001  # lat/long grid cells
        self.collision_grid = {}
        for agent in self.agents:
            if not agent.current_position():
                continue
            pos = agent.current_position()
            cell_key = (int(pos[0] / grid_size), int(pos[1] / grid_size))
            if cell_key not in self.collision_grid:
                self.collision_grid[cell_key] = []
            self.collision_grid[cell_key].append(agent)

    def _check_nearby_agents(self, agent, radius=0.0005):
        """Return agents within radius; reduce speed if too close."""
        if not agent.current_position():
            return []
        grid_size = 0.001
        pos = agent.current_position()
        cell_key = (int(pos[0] / grid_size), int(pos[1] / grid_size))
        nearby = []
        for dx in [-1, 0, 1]:
            for dy in [-1, 0, 1]:
                check_key = (cell_key[0] + dx, cell_key[1] + dy)
                nearby.extend(self.collision_grid.get(check_key, []))
        return [a for a in nearby if a.id != agent.id and 
                math.dist(agent.current_position(), a.current_position()) < radius]


    def _set_dynamic_weights(self):
        for u, v, k, data in self.G.edges(keys=True, data=True):
            load = self.traffic_load.get((u, v, k), 0)
            multiplier = 1 + min(load / 20.0, 5.0)
            if (u, v, k) in self.upgraded_edges:
                multiplier *= 0.7
            if (u, v) in [(x, y) for x, y, _ in self.blocked_edges]:
                multiplier *= 10
            data['dynamic_weight'] = data.get('base_travel_time', data.get('length', 1.0)) * multiplier
            data['dynamic_weight'] = max(data['dynamic_weight'], 0.01)

    def _is_path_valid(self, path):
        return not any(n in self.blocked_nodes for n in path)

    def _pick_best_route(self, source, target, mode='dijkstra'):
        if source == target:
            return [source]
        if source in self.blocked_nodes or target in self.blocked_nodes:
            raise nx.NetworkXNoPath('Source or target blocked')

        if mode == 'astar':
            path = astar_route(self.G, source, target)
        elif mode == 'aco':
            path = ant_colony_route(self.G, source, target)
        else:
            path = dijkstra_route(self.G, source, target)

        if not self._is_path_valid(path):
            raise nx.NetworkXNoPath('Blocked nodes on path')
        return path

    def _update_route_annotations(self):
        # compute congested and safe routes from current traffic load
        edge_loads = sorted(self.traffic_load.items(), key=lambda x: x[1], reverse=True)
        self.congested_routes = []
        self.safe_routes = []

        for (u, v, k), load in edge_loads[:20]:
            self.congested_routes.append([node_coord(self.G, u), node_coord(self.G, v)])

        for (u, v, k), load in edge_loads[-20:]:
            self.safe_routes.append([node_coord(self.G, u), node_coord(self.G, v)])

    def spawn_agents(self, total_vehicles=40, routing_mode='dijkstra', mode='normal'):
        total_vehicles = max(10, min(200, total_vehicles))  # clamp between 10 and 200
        
        if mode == 'concert':
            normal_ratio = 0.8
        elif mode == 'disaster':
            normal_ratio = 0.5
        else:  # normal
            normal_ratio = 0.7
        
        normal = int(total_vehicles * normal_ratio)
        emergency = total_vehicles - normal

        self.traffic_load = {(u, v, k): 0 for u, v, k in self.G.edges(keys=True)}
        nodes = list(self.G.nodes())
        agents = []

        # Spawn normal vehicles randomly across the map
        for _ in range(normal):
            source = random.choice(nodes)
            target = random.choice(nodes)
            if source == target:
                continue

            try:
                path = self._pick_best_route(source, target, mode=routing_mode)
            except nx.NetworkXNoPath:
                continue

            agent = build_agent(self.agent_id_counter, 'NORMAL', path, self.G)
            self.agent_id_counter += 1
            agents.append(agent)

            for i in range(len(path) - 1):
                u, v = path[i], path[i + 1]
                key = min(self.G[u][v].keys(), key=lambda k: self.G[u][v][k].get('dynamic_weight', self.G[u][v][k].get('length', 1)))
                self.traffic_load[(u, v, key)] += 1

        # Spawn emergency vehicles randomly
        for _ in range(emergency):
            source = random.choice(nodes)
            target = random.choice(nodes)
            if source == target:
                continue

            try:
                path = self._pick_best_route(source, target, mode=routing_mode)
            except nx.NetworkXNoPath:
                continue

            agent = build_agent(self.agent_id_counter, 'EMERGENCY', path, self.G)
            self.agent_id_counter += 1
            agents.append(agent)

            for i in range(len(path) - 1):
                u, v = path[i], path[i + 1]
                key = min(self.G[u][v].keys(), key=lambda k: self.G[u][v][k].get('dynamic_weight', self.G[u][v][k].get('length', 1)))
                self.traffic_load[(u, v, key)] += 1

        self.agents = agents
        self._set_dynamic_weights()
        self._update_route_annotations()
        return agents

    def set_mode(self, mode='normal', total_vehicles=40):
        return self.spawn_agents(total_vehicles=total_vehicles, routing_mode='dijkstra', mode=mode)

    def simulate_tick(self):
        self.time_step += 1
        for node, light in self.traffic_lights.items():
            phase = (self.time_step // 8) % 3
            light['state'] = ['GREEN', 'YELLOW', 'RED'][phase]

        self._update_collision_grid()

        updated_agents = []
        for agent in self.agents:
            if agent.status != 'moving':
                updated_agents.append(agent)
                continue

            old_progress = agent.progress
            base_speed = agent.speed * 0.2

            # Check nearby agents - reduce speed
            nearby = self._check_nearby_agents(agent)
            if nearby:
                base_speed *= max(0.5, 1 - len(nearby) * 0.1)

            agent.progress += base_speed

            # Traffic light stop
            node_index = min(int(agent.progress), len(agent.route_nodes)-1)
            node = agent.route_nodes[node_index]
            if node in self.traffic_lights and self.traffic_lights[node]['state'] == 'RED':
                agent.progress = old_progress

            # Markov update
            if node_index > 0 and node_index < len(agent.route_nodes) - 1:
                edge = (agent.route_nodes[node_index], agent.route_nodes[node_index+1], 0)
                self.markov.update_transition((agent.route_nodes[node_index-1], agent.route_nodes[node_index], 0), edge)

            if agent.progress >= len(agent.route_coords)-1:
                agent.progress = len(agent.route_coords)-1
                agent.status = 'arrived'

            updated_agents.append(agent)

        self.agents = updated_agents
        self._set_dynamic_weights()

    def get_agent_states(self):
        return [{
            'id': agent.id,
            'type': agent.type,
            'position': agent.current_position(),
            'route': agent.route_coords,
            'status': agent.status,
            'color': agent.color,
            'speed': agent.speed
        } for agent in self.agents]

    def get_traffic_matrix(self):
        jams = []
        for (u,v,k), load in self.traffic_load.items():
            if load > 8:
                jams.append({'u':u,'v':v,'k':k,'load':load})
        return {
            'total_edges': len(self.traffic_load),
            'jammed_edges': len(jams),
            'jams': jams
        }

    def predict_next_jams(self, steps=10):
        current_jams = self.get_traffic_matrix()['jams']
        predictions = self.markov.predict_next_jams(current_jams, steps)
        return {
            'predicted_jams': [
                {'step': p['step'], 'node_id': p['predicted_jams'][0]['u'] if p['predicted_jams'] else 0, 'confidence': p['confidence']}
                for p in predictions
            ]
        }

    def sever_node(self, node_id):
        if node_id not in self.G.nodes:
            return False
        self.blocked_nodes.add(node_id)
        # remove incoming/outgoing edges in weight updates
        self._set_dynamic_weights()
        return True

    def upgrade_edge(self, u, v):
        if not self.G.has_edge(u,v):
            return False
        for k in self.G[u][v].keys():
            self.upgraded_edges.add((u,v,k))
        self._set_dynamic_weights()
        return True

    def block_edge(self, u, v):
        if not self.G.has_edge(u,v):
            return False
        for k in self.G[u][v].keys():
            self.blocked_edges.add((u,v,k))
        self._set_dynamic_weights()
        return True

    def get_traffic_lights(self):
        return {
            node: {
                'state': info['state'],
                'x': self.G.nodes[node]['x'],
                'y': self.G.nodes[node]['y']
            }
            for node, info in self.traffic_lights.items()
        }


sim = CitySimulator()
