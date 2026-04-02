from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from backend.simulation import sim

app = FastAPI(title='City-OS Traffic Simulator', version='0.2')
app.add_middleware(CORSMiddleware, allow_origins=['*'], allow_methods=['*'], allow_headers=['*'])


@app.get('/map-data')
def map_data():
    return {
        'geojson': sim.geojson,
        'hotspots': sim.hotspot_coords,
        'congested_routes': sim.congested_routes,
        'green_routes': sim.safe_routes,
        'traffic': sim.get_traffic_matrix(),
    }


@app.post('/run-monte-carlo')
def run_monte_carlo(count: int = 40, routing_mode: str = 'dijkstra'):
    # for standard mode, keep limited total vehicles
    sim.spawn_agents(total_vehicles=count, routing_mode=routing_mode, mode='normal')
    return {'agents': sim.get_agent_states(), 'traffic': sim.get_traffic_matrix(), 'lights': sim.get_traffic_lights()}


@app.post('/mode/{mode_name}')
def set_mode(mode_name: str, count: int = 40):
    mode = mode_name.lower()
    if mode not in {'normal', 'concert', 'disaster', 'traffic'}:
        raise HTTPException(status_code=400, detail='invalid mode')

    sim.set_mode('traffic' if mode == 'traffic' else mode, total_vehicles=count)
    return {'status': 'ok', 'mode': mode, 'agents': sim.get_agent_states(), 'traffic': sim.get_traffic_matrix()}

@app.post('/simulation-step')
def simulation_step():
    sim.simulate_tick()
    return {
        'time_step': sim.time_step,
        'agents': sim.get_agent_states(),
        'traffic': sim.get_traffic_matrix(),
        'lights': sim.get_traffic_lights()
    }


@app.get('/predict-next-jams')
def predict_next_jams(steps: int = 10):
    return sim.predict_next_jams(steps)


@app.post('/sever-node/{node_id}')
def sever_node(node_id: int):
    if not sim.sever_node(node_id):
        raise HTTPException(status_code=404, detail='node not found')
    return {'ok': True, 'blocked_nodes': list(sim.blocked_nodes)}


@app.post('/upgrade-edge')
def upgrade_edge(u: int, v: int):
    if not sim.upgrade_edge(u, v):
        raise HTTPException(status_code=404, detail='edge not found')
    return {'ok': True}


@app.post('/block-edge')
def block_edge(u: int, v: int):
    if not sim.block_edge(u, v):
        raise HTTPException(status_code=404, detail='edge not found')
    return {'ok': True}


@app.get('/traffic-lights')
def traffic_lights():
    return sim.get_traffic_lights()


@app.get('/traffic-matrix')
def traffic_matrix():
    return sim.get_traffic_matrix()
