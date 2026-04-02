import random
import networkx as nx
from functools import lru_cache
from .graph import estimate_haversine


def dijkstra_route(G, source, target):
    return nx.shortest_path(G, source, target, weight='dynamic_weight', method='dijkstra')


def astar_route(G, source, target):
    @lru_cache(maxsize=1024)
    def heuristic(u, v):
        return estimate_haversine(u, v, G)

    return nx.astar_path(G, source, target, heuristic=heuristic, weight='dynamic_weight')


def ant_colony_route(G, source, target, iterations=20, ants=20, alpha=1.0, beta=2.0, rho=0.15):
    # Basic ACO path-finding on road network edges.
    pheromone = {(u, v, k): 1.0 for u, v, k in G.edges(keys=True)}
    best_path = None
    best_cost = float('inf')

    def edge_weight(u, v, k):
        data = G[u][v][k]
        return data.get('dynamic_weight', data.get('length', 1.0))

    for _ in range(iterations):
        for _ in range(ants):
            path = [source]
            visited = {source}
            current = source
            while current != target and len(path) < 400:
                neighbors = list(G.successors(current))
                if not neighbors:
                    break

                scores = []
                for n in neighbors:
                    if n in visited:
                        continue
                    best_edge = min(G[current][n].keys(), key=lambda k: edge_weight(current, n, k))
                    tau = pheromone[(current, n, best_edge)] ** alpha
                    eta = (1.0 / (edge_weight(current, n, best_edge) + 1e-6)) ** beta
                    scores.append((n, best_edge, tau * eta))

                if not scores:
                    break

                total = sum(score for _, _, score in scores)
                if total <= 0:
                    break

                r = random.random() * total
                acc = 0.0
                for node, best_edge, score in scores:
                    acc += score
                    if acc >= r:
                        path.append(node)
                        visited.add(node)
                        current = node
                        break

            if path[-1] != target:
                continue

            cost = sum(edge_weight(path[i], path[i+1], min(G[path[i]][path[i+1]].keys(), key=lambda k: edge_weight(path[i], path[i+1], k))) for i in range(len(path)-1))
            if cost < best_cost:
                best_cost = cost
                best_path = path

            # pheromone update local
            for i in range(len(path)-1):
                u, v = path[i], path[i+1]
                k = min(G[u][v].keys(), key=lambda k: edge_weight(u, v, k))
                pheromone[(u, v, k)] = (1 - rho) * pheromone[(u, v, k)] + rho * (1.0 / (cost + 1e-9))

    if best_path is None:
        raise nx.NetworkXNoPath(f"No route from {source} to {target}")

    return best_path
