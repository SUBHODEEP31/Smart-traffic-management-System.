import random
from dataclasses import dataclass, field
from typing import List
from .graph import node_coord


@dataclass
class Agent:
    id: int
    type: str
    speed: float
    route_nodes: List[int]
    route_coords: List[List[float]]
    progress: float = 0.0
    status: str = 'moving'
    color: List[int] = field(default_factory=lambda: [200,200,255])

    def current_position(self):
        if not self.route_coords:
            return None
        idx = int(self.progress)
        t = self.progress - idx
        if idx >= len(self.route_coords)-1:
            return self.route_coords[-1]
        a = self.route_coords[idx]
        b = self.route_coords[idx+1]
        return [a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t]


def build_agent(agent_id, kind, route_nodes, G):
    if kind == 'EMERGENCY':
        speed = 2.0
        color = [255, 0, 0]  # Red
    elif kind == 'NORMAL':
        speed = 1.0
        color = [0, 255, 0]  # Green
    else:
        speed = 1.0
        color = [70, 210, 255]  # Default

    coords = [node_coord(G, n) for n in route_nodes]
    return Agent(id=agent_id, type=kind, speed=speed, route_nodes=route_nodes, route_coords=coords, color=color)


def choose_vehicle_type():
    r = random.random()
    if r < 0.05:
        return 'EMERGENCY'
    if r < 0.2:
        return 'HEAVY_FREIGHT'
    return 'COMMUTER'
