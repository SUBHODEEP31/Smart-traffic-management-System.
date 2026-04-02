import pytest
from fastapi.testclient import TestClient
from backend.main import app
from backend import graph


@pytest.fixture(scope="module")
def client():
    """FastAPI TestClient fixture for sync tests."""
    with TestClient(app) as client:
        yield client


def assert_valid_geojson(payload):
    assert isinstance(payload, dict), "Map data must be a JSON object"
    assert payload.get("type") == "FeatureCollection", "GeoJSON must have type FeatureCollection"
    assert "features" in payload, "GeoJSON must include features"
    assert isinstance(payload["features"], list), "features must be an array"
    assert len(payload["features"]) > 0, "features array must not be empty"

    for f in payload["features"]:
        assert isinstance(f, dict)
        assert f.get("type") == "Feature"
        assert "geometry" in f
        assert "type" in f["geometry"]
        assert "coordinates" in f["geometry"]


def test_map_data_endpoint(client):
    print("Testing the /map-data endpoint...")
    response = client.get("/map-data")

    # 1. Did the server respond without crashing?
    assert response.status_code == 200

    # 2. Did it send valid data with geojson and hotspots?
    data = response.json()
    assert "geojson" in data
    assert "hotspots" in data
    assert isinstance(data["hotspots"], list)
    assert len(data["hotspots"]) == 3  # 3 hotspots
    assert_valid_geojson(data["geojson"])
    print(f"Success! Found {len(data['geojson']['features'])} roads and {len(data['hotspots'])} hotspots.")


def test_map_data_endpoint_integration_with_graph_module(client):
    # This verifies backend/main.py returns the same output shape as graph.graph_to_geojson
    # and ensures load_graph+graph_to_geojson can produce non-empty features.
    graph_g = graph.load_graph()
    graph_payload = graph.graph_to_geojson(graph_g)
    assert_valid_geojson(graph_payload)

    response = client.get("/map-data")
    assert response.status_code == 200
    endpoint_payload = response.json()

    assert "geojson" in endpoint_payload
    assert len(endpoint_payload["geojson"]["features"]) == len(graph_payload["features"])

    # spot-check actual feature contents
    first_ep = endpoint_payload["geojson"]["features"][0]
    first_graph = graph_payload["features"][0]
    assert first_ep["type"] == first_graph["type"] == "Feature"
    assert first_ep["geometry"]["type"] == first_graph["geometry"]["type"]