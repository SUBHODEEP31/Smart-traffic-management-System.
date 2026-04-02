import os
import osmnx as ox
import networkx as nx
import json

GRAPH_CACHE_FILE = "tambaram_graph.graphml"
DEFAULT_POINT = (12.9229, 80.1275)
DEFAULT_DIST = 1000


def load_graph(point=DEFAULT_POINT, dist=DEFAULT_DIST):
    """Load Tambaram drive graph with clean attributes, using local cache."""
    if os.path.exists(GRAPH_CACHE_FILE):
        G = ox.load_graphml(GRAPH_CACHE_FILE)
    else:
        # shorter dist for initial setup and to avoid long blocking downloads
        G = ox.graph_from_point(point, dist=dist, network_type='drive', simplify=True)
        ox.save_graphml(G, GRAPH_CACHE_FILE)

    # Ensure all edges have required attributes
    for u, v, k, data in G.edges(keys=True, data=True):
        if 'length' not in data:
            data['length'] = 1.0

        if 'speed_kph' not in data:
            data['speed_kph'] = 30.0

        data['base_travel_time'] = (data['length'] / (data['speed_kph'] / 3.6)) if data['speed_kph'] > 0 else 1.0
        data['dynamic_factor'] = 1.0

    return G


def graph_to_geojson(G):
    edges = ox.graph_to_gdfs(G, nodes=False)

    # Extract u, v from the index
    edges = edges.reset_index()

    # Select available columns
    cols = ['geometry', 'length']
    if 'u' in edges.columns:
        cols.insert(1, 'u')
    if 'v' in edges.columns:
        cols.insert(2, 'v')

    edges = edges[cols]
    payload = json.loads(edges.to_json())
    return payload


def node_coord(G, node_id):
    node = G.nodes[node_id]
    return [node['x'], node['y']]


def estimate_haversine(u, v, G):
    a = G.nodes[u]
    b = G.nodes[v]
    return ox.distance.great_circle_vec(a['y'], a['x'], b['y'], b['x'])


def estimate_haversine(u, v, G):
    a = G.nodes[u]
    b = G.nodes[v]
    return ox.distance.great_circle_vec(a['y'], a['x'], b['y'], b['x'])
