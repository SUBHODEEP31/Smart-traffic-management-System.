import React, { useState, useEffect } from 'react';
import DeckGL from '@deck.gl/react';
import { GeoJsonLayer, PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import { Map } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';

import HUDPanel from './components/HUDPanel';
import ControlButton from './components/ControlButton';
import ToggleSwitch from './components/ToggleSwitch';

const INITIAL_VIEW_STATE = { longitude: 80.1275, latitude: 12.9229, zoom: 13.4, pitch: 45, bearing: 20 };
const MAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
const API_BASE = 'http://127.0.0.1:8000';

export default function App() {
  const [roadData, setRoadData] = useState(null);
  const [hotspots, setHotspots] = useState([]);
  const [agents, setAgents] = useState([]);
  const [traffic, setTraffic] = useState({ total_edges: 0, jammed_edges: 0, jams: [] });
  const [lights, setLights] = useState({});
  const [congestedRoutes, setCongestedRoutes] = useState([]);
  const [greenRoutes, setGreenRoutes] = useState([]);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mapError, setMapError] = useState('');
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [viewState, setViewState] = useState(INITIAL_VIEW_STATE);

  const [showLayers, setShowLayers] = useState({ skeleton: true, heat: true, agents: true });
  const [selectMode, setSelectMode] = useState('normal');
  const [vehicleCount, setVehicleCount] = useState(40);

  useEffect(() => {
    const loadMapData = async () => {
      setLoading(true);
      setMapError('');
      try {
        const res = await fetch(`${API_BASE}/map-data`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        setRoadData(data.geojson);
        setHotspots(data.hotspots || []);
        setCongestedRoutes(data.congested_routes || []);
        setGreenRoutes(data.green_routes || []);
        setTraffic(data.traffic || { total_edges: 0, jammed_edges: 0, jams: [] });
        setConnectionStatus('connected');
      } catch (err) {
        setMapError(err.message);
        setRoadData({ type: 'FeatureCollection', features: [] });
        setHotspots([]);
        setConnectionStatus('disconnected');
      } finally {
        setLoading(false);
      }
    };

    loadMapData();
  }, []);

  const fetchSimState = async () => {
    try {
      const res = await fetch(`${API_BASE}/simulation-step`, { method: 'POST' });
      const body = await res.json();
      setAgents(body.agents || []);
      setTraffic(body.traffic || {});
      setLights(body.lights || {});
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => fetchSimState(), 500);
    return () => clearInterval(timer);
  }, [running]);

  const runSimulation = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/run-monte-carlo?count=40&routing_mode=dijkstra`, { method: 'POST' });
      if (!res.ok) throw new Error('run failed');
      const data = await res.json();
      setAgents(data.agents || []);
      setTraffic(data.traffic || {});
      setLights(data.lights || {});
      setRunning(true);
    } catch (err) {
      setError('Simulation start failed');
    } finally {
      setLoading(false);
    }
  };

  const clearMap = () => {
    setRunning(false);
    setAgents([]);
    setTraffic({ total_edges: 0, jammed_edges: 0, jams: [] });
    setLights({});
    setError('');
  };

  const setAppMode = async (mode) => {
    setSelectMode(mode);
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/mode/${mode}?count=${vehicleCount}`, { method: 'POST' });
      if (!res.ok) throw new Error('mode change failed');
      const payload = await res.json();
      setAgents(payload.agents || []);
      setTraffic(payload.traffic || {});
      setLights(payload.lights || {});
      // Re-fetch map-data to refresh routes and zones
      const mapRes = await fetch(`${API_BASE}/map-data`);
      const mapData = await mapRes.json();
      setRoadData(mapData.geojson);
      setHotspots(mapData.hotspots || []);
      setCongestedRoutes(mapData.congested_routes || []);
      setGreenRoutes(mapData.green_routes || []);
    } catch (err) {
      setError('Mode switch failed');
    } finally {
      setLoading(false);
    }
  };

  const startDisaster = async () => {
    await setAppMode('disaster');
  };

  const concertMode = async () => {
    await setAppMode('concert');
  };

  const trafficMode = async () => {
    await setAppMode('traffic');
  };

  const agentsActive = agents.filter((a) => a.status !== 'arrived').length;
  const avgSpeed = agents.length ? (agents.reduce((acc, a) => acc + a.speed, 0) / agents.length).toFixed(1) : 0;
  const activeZones = hotspots.length;

  const roadLayer = showLayers.skeleton && new GeoJsonLayer({
    id: 'roads',
    data: roadData || { type: 'FeatureCollection', features: [] },
    stroked: false,
    filled: false,
    getLineColor: [110, 255, 204],
    getLineWidth: 1,
  });

  const heatLayer = showLayers.heat && new PathLayer({
    id: 'heat',
    data: traffic.jams || [],
    getPath: (d) => {
      const u = roadData?.features?.find((x) => x.properties?.u === d.u)?.geometry?.coordinates?.[0];
      const v = roadData?.features?.find((x) => x.properties?.v === d.v)?.geometry?.coordinates?.[1];
      return u && v ? [u, v] : [];
    },
    getColor: (d) => [255, 0, 0, 220],
    getWidth: 4,
    widthMinPixels: 2,
  });

  const showVehicles = showLayers.agents && viewState.zoom >= 12;

  const vehicleLayer = showVehicles && new ScatterplotLayer({
    id: 'vehicles',
    data: agents.slice(0, 40).map((a) => ({
      position: a.position || [0, 0],
      color: a.type === 'EMERGENCY' ? [255, 0, 0] : [0, 255, 0],
    })),
    getPosition: (d) => d.position,
    getRadius: (d) => (d.color[0] === 255 ? 3 : 2),
    getFillColor: (d) => d.color,
    opacity: 0.85,
    pickable: true,
  });

  const trafficVolumeLayer = showLayers.heat && new PathLayer({
    id: 'congested-routes',
    data: congestedRoutes,
    getPath: (d) => d,
    getColor: [255, 0, 0, 180],
    getWidth: 6,
    widthMinPixels: 2,
    opacity: 0.85,
  });

  const recommendedRouteLayer = new PathLayer({
    id: 'green-routes',
    data: greenRoutes,
    getPath: (d) => d,
    getColor: [0, 255, 0, 180],
    getWidth: 3,
    widthMinPixels: 1,
    opacity: 0.8,
  });

  const layers = [
    roadLayer,
    heatLayer,
    trafficVolumeLayer,
    recommendedRouteLayer,
    vehicleLayer,
  ].filter(Boolean);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-black">
      <DeckGL
        viewState={viewState}
        onViewStateChange={({viewState}) => setViewState(viewState)}
        controller={true}
        layers={layers}
        onClick={() => {}}
        className="absolute inset-0 z-0"
      >
        <Map mapStyle={MAP_STYLE} />
      </DeckGL>

      <HUDPanel
        title="Tambaram City OS"
        subtitle={`Status: ${connectionStatus === 'connected' ? 'Live' : 'Disconnected'}`}
        className="absolute top-4 left-1/2 -translate-x-1/2 z-20 min-w-[280px]"
      >
        <div className="text-xs text-gray-300">Cybercity Fusion Command</div>
      </HUDPanel>

      <HUDPanel className="absolute top-4 right-4 z-20 w-72">
        <div className="space-y-2 text-xs">
          <div className="flex justify-between text-gray-200">Total Vehicles <span className="text-green-300">{agents.length}</span></div>
          <div className="flex justify-between text-gray-200">Active Traffic Zones <span className="text-amber-300">{activeZones}</span></div>
          <div className="flex justify-between text-gray-200">Avg Speed <span className="text-teal-300">{avgSpeed} km/h</span></div>
        </div>
      </HUDPanel>

      <HUDPanel title="Layer Control" className="absolute bottom-24 left-4 z-20 w-64">
        <div className="space-y-2">
          <ToggleSwitch label="Skeleton" checked={showLayers.skeleton} onChange={(value) => setShowLayers((s) => ({...s, skeleton: value}))} />
          <ToggleSwitch label="Traffic Heat" checked={showLayers.heat} onChange={(value) => setShowLayers((s) => ({...s, heat: value}))} />
          <ToggleSwitch label="Vehicles" checked={showLayers.agents} onChange={(value) => setShowLayers((s) => ({...s, agents: value}))} />
        </div>
      </HUDPanel>

      <HUDPanel title="Control Console" className="absolute bottom-8 left-1/2 -translate-x-1/2 z-20 w-[min(88vw,880px)]">
        <div className="mb-4">
          <label className="block text-sm text-gray-300 mb-2">Vehicle Count: {vehicleCount}</label>
          <input
            type="range"
            min="10"
            max="200"
            value={vehicleCount}
            onChange={(e) => setVehicleCount(parseInt(e.target.value))}
            className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer slider"
          />
        </div>
        <div className="flex flex-wrap gap-2 justify-center">
          <ControlButton onClick={runSimulation} disabled={loading} active={running} accent="green">
            Start Simulation
          </ControlButton>
          <ControlButton onClick={trafficMode} active={selectMode === 'traffic'}>
            Traffic Mode
          </ControlButton>
          <ControlButton onClick={concertMode} accent="yellow" active={selectMode === 'concert'}>
            Concert Mode
          </ControlButton>
          <ControlButton onClick={startDisaster} accent="red" active={selectMode === 'disaster'}>
            Disaster Mode
          </ControlButton>
          <ControlButton onClick={clearMap} accent="teal">
            Clear Map
          </ControlButton>
        </div>
      </HUDPanel>

      {(mapError || error) && (
        <HUDPanel className="absolute top-20 left-1/2 -translate-x-1/2 z-20 w-[min(86vw,680px)] bg-rose-900/35 border-rose-400/30">
          <p className="text-sm text-rose-200">{mapError || error}</p>
        </HUDPanel>
      )}
    </div>
  );
}
