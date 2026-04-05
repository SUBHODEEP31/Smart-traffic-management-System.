from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from backend.simulation import sim

app = FastAPI(
    title="City-OS Traffic Simulator",
    version="0.4",
    description="Crowd-control and disaster escort prototype backend",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class PanicRequest(BaseModel):
    longitude: float
    latitude: float


def build_snapshot(mode: str | None = None):
    payload = {
        "status": "ok",
        "agents": sim.get_agent_states(),
        "traffic": sim.get_traffic_matrix(),
        "lights": sim.get_traffic_lights(),
        "panic_zones": sim.get_panic_zones(),
        "telemetry": sim.get_telemetry(),
    }
    if mode is not None:
        payload["mode"] = mode
    return payload


@app.get("/")
def root():
    return {
        "status": "ok",
        "service": "City-OS Traffic Simulator",
        "version": "0.4",
        "message": "Backend is running",
        "routes": [
            "/health",
            "/map-data",
            "/mode/{mode_name}",
            "/simulation-step",
            "/trigger-panic",
            "/traffic-lights",
            "/traffic-matrix",
            "/telemetry",
        ],
    }


@app.get("/health")
def health():
    try:
        telemetry = sim.get_telemetry()
        return {
            "status": "ok",
            "service": "City-OS Traffic Simulator",
            "time_step": sim.time_step,
            "vehicles": telemetry.get("total_vehicles", 0),
            "panic_zones": telemetry.get("active_panic_zones", 0),
            "avg_speed": telemetry.get("avg_speed", 0),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"health failed: {exc}")


@app.get("/map-data")
def map_data():
    try:
        return {
            "status": "ok",
            "geojson": sim.geojson,
            "hotspots": sim.hotspot_coords,
            "congested_routes": sim.congested_routes,
            "green_routes": sim.safe_routes,
            "traffic": sim.get_traffic_matrix(),
            "lights": sim.get_traffic_lights(),
            "panic_zones": sim.get_panic_zones(),
            "telemetry": sim.get_telemetry(),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"map-data failed: {exc}")


@app.post("/run-monte-carlo")
def run_monte_carlo(count: int = 24, routing_mode: str = "dijkstra"):
    count = max(10, min(60, count))
    try:
        sim.spawn_agents(total_vehicles=count, routing_mode=routing_mode, mode="normal")
        return build_snapshot(mode="normal")
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"run-monte-carlo failed: {exc}")


@app.post("/mode/{mode_name}")
def set_mode(mode_name: str, count: int = 24):
    mode = mode_name.lower()
    if mode not in {"normal", "concert", "disaster", "traffic", "panic"}:
        raise HTTPException(status_code=400, detail="invalid mode")

    count = max(10, min(60, count))

    try:
        sim.set_mode("traffic" if mode == "traffic" else mode, total_vehicles=count)
        payload = build_snapshot(mode=mode)
        payload["message"] = f"{mode} mode started"
        return payload
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"mode switch failed: {exc}")


@app.post("/simulation-step")
def simulation_step():
    try:
        sim.simulate_tick()
        payload = build_snapshot()
        payload["time_step"] = sim.time_step
        return payload
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"simulation-step failed: {exc}")


@app.get("/predict-next-jams")
def predict_next_jams(steps: int = 10):
    try:
        steps = max(1, min(20, steps))
        return {
            "status": "ok",
            "predictions": sim.predict_next_jams(steps),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"predict-next-jams failed: {exc}")


@app.post("/sever-node/{node_id}")
def sever_node(node_id: int):
    try:
        if not sim.sever_node(node_id):
            raise HTTPException(status_code=404, detail="node not found")
        return {
            "status": "ok",
            "blocked_nodes": list(sim.blocked_nodes),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"sever-node failed: {exc}")


@app.post("/upgrade-edge")
def upgrade_edge(u: int, v: int):
    try:
        if not sim.upgrade_edge(u, v):
            raise HTTPException(status_code=404, detail="edge not found")
        return {"status": "ok"}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"upgrade-edge failed: {exc}")


@app.post("/block-edge")
def block_edge(u: int, v: int):
    try:
        if not sim.block_edge(u, v):
            raise HTTPException(status_code=404, detail="edge not found")
        return {"status": "ok"}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"block-edge failed: {exc}")


@app.post("/trigger-panic")
def trigger_panic(payload: PanicRequest):
    try:
        result = sim.trigger_panic(payload.longitude, payload.latitude)
        if not isinstance(result, dict):
            raise HTTPException(status_code=500, detail="trigger-panic returned invalid response")
        return result
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"trigger-panic failed: {exc}")


@app.get("/traffic-lights")
def traffic_lights():
    try:
        return {
            "status": "ok",
            "lights": sim.get_traffic_lights(),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"traffic-lights failed: {exc}")


@app.get("/traffic-matrix")
def traffic_matrix():
    try:
        return {
            "status": "ok",
            "traffic": sim.get_traffic_matrix(),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"traffic-matrix failed: {exc}")


@app.get("/telemetry")
def telemetry():
    try:
        return {
            "status": "ok",
            "telemetry": sim.get_telemetry(),
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"telemetry failed: {exc}")