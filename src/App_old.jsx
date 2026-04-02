import React, { useState, useEffect, useRef } from 'react';
import DeckGL from '@deck.gl/react';
import { GeoJsonLayer, PathLayer, ScatterplotLayer } from '@deck.gl/layers';
import { Map } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';

const INITIAL_VIEW_STATE = { longitude: 80.1275, latitude: 12.9229, zoom: 13.4, pitch: 45, bearing: 20 };
const MAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

const API_BASE = 'http://127.0.0.1:8000';

export default function App() {
  const [roadData, setRoadData] = useState(null);
  const [agents, setAgents] = useState([]);
  const [traffic, setTraffic] = useState({ total_edges: 0, jammed_edges: 0, jams: [] });
  const [lights, setLights] = useState({});
  const [running, setRunning] = useState(false);
  const [timeStep, setTimeStep] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [showLayers, setShowLayers] = useState({ skeleton: true, heat: true, agents: true, lights: true });
  const [clickMode, setClickMode] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mapError, setMapError] = useState('');
  const [routingMode, setRoutingMode] = useState('dijkstra');
  const [prediction, setPrediction] = useState(null);
  const dropdownRef = useRef(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Load map data on mount
  useEffect(() => {
    setLoading(true);
    setMapError('');
    fetch(`${API_BASE}/map-data`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        console.log('✅ Map data loaded:', data);
        setRoadData(data);
        setMapError('');
      })
      .catch((err) => {
        console.error('❌ Map load error:', err);
        setMapError(`Cannot load map: ${err.message}`);
        setRoadData({ type: 'FeatureCollection', features: [] });
      })
      .finally(() => setLoading(false));
  }, []);

  const fetchSimState = () => {
    fetch(`${API_BASE}/simulation-step`, { method: 'POST' })
      .then((res) => res.json())
      .then((data) => {
        setAgents(data.agents || []);
        setTraffic(data.traffic || {});
        setLights(data.lights || {});
        setTimeStep(data.time_step || 0);
      })
      .catch((err) => console.error('❌ Step error:', err));
  };

  // Auto-step when running
  useEffect(() => {
    if (!running) return;
    const interval = setInterval(() => fetchSimState(), 400);
    return () => clearInterval(interval);
  }, [running]);

  const onRushHourSim = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/run-monte-carlo?count=250&routing_mode=${routingMode}`, { method: 'POST' });
      if (!res.ok) throw new Error(`Server error: ${res.status}`);
      const data = await res.json();
      setAgents(data.agents || []);
      setTraffic(data.traffic || {});
      setLights(data.lights || {});
      setRunning(true);
      setError('');
    } catch (err) {
      console.error('❌ Rush hour error:', err);
      setError(`Simulation failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const triggerDisaster = async () => {
    if (traffic.jams.length === 0) {
      setError('No traffic jams to target');
      return;
    }
    const topJam = traffic.jams.sort((a, b) => b.load - a.load)[0];
    try {
      const res = await fetch(`${API_BASE}/sever-node/${topJam.u}`, { method: 'POST' });
      if (!res.ok) throw new Error(`Server error`);
      await new Promise((r) => setTimeout(r, 300));
      fetchSimState();
    } catch (err) {
      console.error('❌ Disaster error:', err);
      setError(`Disaster trigger failed`);
    }
  };

  const toggleClickMode = (mode) => {
    setClickMode(clickMode === mode ? null : mode);
  };

  const onMapClick = async (info) => {
    if (!clickMode || !info.object) return;
    const obj = info.object;
    if (obj.properties?.u !== undefined && obj.properties?.v !== undefined) {
      try {
        const res = await fetch(`${API_BASE}/block-edge?u=${obj.properties.u}&v=${obj.properties.v}`, { method: 'POST' });
        if (!res.ok) throw new Error('Block failed');
        fetchSimState();
        setError('');
      } catch (err) {
        setError('Could not block road');
      }
    }
  };

  const getPrediction = async () => {
    try {
      const res = await fetch(`${API_BASE}/predict-next-jams?steps=10`, { method: 'GET' });
      if (res.ok) {
        const data = await res.json();
        setPrediction(data);
      }
    } catch (err) {
      console.error('Prediction error:', err);
    }
  };

  const agentPoints = agents.map((a) => ({ ...a, position: a.position || a.route?.[0] || [0, 0] }));

  const skeletonLayer = showLayers.skeleton && new GeoJsonLayer({
    id: 'roads',
    data: roadData || { type: 'FeatureCollection', features: [] },
    pickable: true,
    opacity: 0.8,
    stroked: true,
    filled: false,
    getLineColor: [100, 140, 255],
    getLineWidth: 1,
  });

  const heatLayer = showLayers.heat && new PathLayer({
    id: 'congestion',
    data: traffic.jams || [],
    getPath: (d) => {
      const u_coord = roadData?.features?.find((f) => f.properties?.u === d.u)?.[`geometry`]?.coordinates?.[0];
      const v_coord = roadData?.features?.find((f) => f.properties?.v === d.v)?.[`geometry`]?.coordinates?.[1];
      return u_coord && v_coord ? [u_coord, v_coord] : [];
    },
    getColor: (d) => d.load > 12 ? [255, 50, 30, 220] : d.load > 6 ? [250, 180, 20, 200] : [80, 200, 100, 120],
    getWidth: (d) => Math.min(Math.max(d.load, 1), 5),
    widthMinPixels: 1,
    opacity: 0.85,
  });

  const agentLayer = showLayers.agents && new ScatterplotLayer({
    id: 'moving-agents',
    data: agentPoints,
    getPosition: (d) => d.position,
    getFillColor: (d) => d.color,
    getRadius: (d) => d.type === 'HEAVY_FREIGHT' ? 50 : d.type === 'EMERGENCY' ? 35 : 18,
    radiusMinPixels: 2,
    radiusMaxPixels: 20,
    opacity: 0.95,
  });

  const lightLayer = showLayers.lights && new ScatterplotLayer({
    id: 'traffic-signals',
    data: Object.entries(lights).map(([node, info]) => ({
      id: Number(node),
      position: [info.x || 0, info.y || 0],
      state: info.state
    })),
    getPosition: (d) => d.position,
    getRadius: 22,
    getFillColor: (d) => 
      d.state === 'GREEN' ? [50, 220, 40, 255] : 
      d.state === 'YELLOW' ? [240, 220, 50, 255] : 
      [240, 40, 50, 255],
    opacity: 0.98,
  });

  const layers = [skeletonLayer, heatLayer, agentLayer, lightLayer].filter(Boolean);

  const agentsActive = agents.filter((a) => a.status !== 'arrived').length;
  const avgSpeed = agents.length ? (agents.reduce((acc, a) => acc + a.speed, 0) / agents.length).toFixed(2) : 0;

  return (
    <div className="w-screen h-screen flex bg-gray-900 text-gray-100 relative font-sans">
      {/* SIDEBAR */}
      <div
        className={`fixed left-0 top-0 h-full w-80 bg-gradient-to-br from-gray-950 to-gray-900 border-r border-cyan-900/30 transition-all duration-300 z-40 overflow-y-auto ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{ backdropFilter: 'blur(10px)' }}
      >
        <div className="p-5">
          <div className="mb-6">
            <h1 className="text-2xl font-bold text-cyan-400 mb-1">City Traffic Hub</h1>
            <p className="text-xs text-gray-500">Tambaram Live</p>
          </div>

          {error && (
            <div className="mb-4 p-2 bg-red-900/20 border border-red-700/50 rounded text-red-300 text-xs">
              ⚠️ {error}
            </div>
          )}
          {mapError && (
            <div className="mb-4 p-2 bg-yellow-900/20 border border-yellow-700/50 rounded text-yellow-300 text-xs">
              ⚠️ {mapError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 mb-6">
            <div className="bg-gray-900/60 border border-cyan-700/30 rounded-lg p-3">
              <div className="text-xs text-gray-400">Total Vehicles</div>
              <div className="text-xl font-bold text-cyan-300">{agents.length}</div>
            </div>
            <div className="bg-gray-900/60 border border-red-700/30 rounded-lg p-3">
              <div className="text-xs text-gray-400">Traffic Jams</div>
              <div className="text-xl font-bold text-red-400">{traffic.jammed_edges || 0}</div>
            </div>
            <div className="bg-gray-900/60 border border-green-700/30 rounded-lg p-3">
              <div className="text-xs text-gray-400">Active</div>
              <div className="text-xl font-bold text-green-300">{agentsActive}</div>
            </div>
            <div className="bg-gray-900/60 border border-blue-700/30 rounded-lg p-3">
              <div className="text-xs text-gray-400">Avg Speed</div>
              <div className="text-xl font-bold text-blue-300">{avgSpeed}</div>
            </div>
          </div>

          <div className="space-y-2 mb-6">
            <button
              onClick={onRushHourSim}
              disabled={loading}
              className="w-full bg-gradient-to-r from-cyan-600 to-cyan-500 hover:from-cyan-500 hover:to-cyan-400 disabled:opacity-50 text-gray-950 font-bold py-2 px-4 rounded-md text-sm transition"
            >
              {loading ? '⏳ Starting...' : '▶ Rush Hour Sim'}
            </button>

            <button
              onClick={() => setRunning((x) => !x)}
              className={`w-full py-2 px-4 rounded-md text-sm font-semibold transition ${
                running
                  ? 'bg-yellow-600 hover:bg-yellow-500'
                  : 'bg-gray-700 hover:bg-gray-600'
              }`}
            >
              {running ? '⏸ Pause' : '▶ Resume'}
            </button>

            <button
              onClick={triggerDisaster}
              className="w-full bg-gradient-to-r from-red-700 to-red-600 hover:from-red-600 hover:to-red-500 text-white font-bold py-2 px-4 rounded-md text-sm transition"
            >
              💥 Trigger Disaster
            </button>

            <button
              onClick={getPrediction}
              className="w-full bg-gradient-to-r from-purple-700 to-purple-600 hover:from-purple-600 hover:to-purple-500 text-white font-bold py-2 px-4 rounded-md text-sm transition"
            >
              🔮 Traffic Forecast
            </button>
          </div>

          <div className="mb-6">
            <h3 className="text-sm font-semibold text-cyan-300 mb-3">Map Layers</h3>
            <div className="space-y-2">
              {['skeleton', 'heat', 'agents', 'lights'].map((layer) => (
                <button
                  key={layer}
                  onClick={() => setShowLayers((s) => ({ ...s, [layer]: !s[layer] }))}
                  className={`w-full text-left px-3 py-2 rounded text-sm transition ${
                    showLayers[layer]
                      ? 'bg-cyan-900/40 border border-cyan-700/60 text-cyan-300'
                      : 'bg-gray-800 border border-gray-700 text-gray-400'
                  }`}
                >
                  {showLayers[layer] ? '✓' : '○'} {layer.charAt(0).toUpperCase() + layer.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="mb-6">
            <h3 className="text-sm font-semibold text-cyan-300 mb-3">Route Planning</h3>
            <div className="space-y-2">
              {[
                { id: 'dijkstra', label: 'Fast Route' },
                { id: 'astar', label: 'Smart Route' },
                { id: 'aco', label: 'Swarm Route' },
              ].map((algo) => (
                <button
                  key={algo.id}
                  onClick={() => setRoutingMode(algo.id)}
                  className={`w-full text-left px-3 py-2 rounded text-sm transition ${
                    routingMode === algo.id
                      ? 'bg-cyan-900/40 border border-cyan-700/60 text-cyan-300'
                      : 'bg-gray-800 border border-gray-700 text-gray-400'
                  }`}
                >
                  {routingMode === algo.id ? '✓' : '○'} {algo.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mb-6">
            <h3 className="text-sm font-semibold text-cyan-300 mb-3">Interactions</h3>
            <div className="space-y-2">
              <button
                onClick={() => toggleClickMode('block')}
                className={`w-full text-left px-3 py-2 rounded text-sm transition ${
                  clickMode === 'block'
                    ? 'bg-orange-900/40 border border-orange-700/60 text-orange-300'
                    : 'bg-gray-800 border border-gray-700 text-gray-400'
                }`}
              >
                {clickMode === 'block' ? '✓' : '○'} Block Roads
              </button>
              <button
                onClick={() => toggleClickMode('monitor')}
                className={`w-full text-left px-3 py-2 rounded text-sm transition ${
                  clickMode === 'monitor'
                    ? 'bg-green-900/40 border border-green-700/60 text-green-300'
                    : 'bg-gray-800 border border-gray-700 text-gray-400'
                }`}
              >
                {clickMode === 'monitor' ? '✓' : '○'} Monitor Mode
              </button>
            </div>
          </div>

          {prediction && (
            <div className="border border-purple-700/40 rounded-lg p-3 bg-purple-900/10 mb-6">
              <h4 className="text-xs font-bold text-purple-300 mb-2">🔮 Traffic Forecast</h4>
              <div className="text-xs text-gray-300 space-y-1">
                {prediction.predicted_jams?.slice(0, 5).map((jam, i) => (
                  <div key={i}>Step {jam.step}: Hotspot {jam.node_id} ({(jam.confidence * 100).toFixed(0)}%)</div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className={`flex-1 transition-all duration-300 ${sidebarOpen ? 'ml-80' : 'ml-0'}`}>
        {mapError && (
          <div className="absolute top-4 left-4 right-4 z-30 bg-yellow-900/80 border border-yellow-600 rounded-lg p-4 text-yellow-100 text-sm">
            ⚠️ {mapError}
          </div>
        )}

        <DeckGL
          initialViewState={INITIAL_VIEW_STATE}
          controller={true}
          layers={layers}
          onClick={onMapClick}
        >
          <Map mapStyle={MAP_STYLE} />
        </DeckGL>
      </div>

      <button
        onClick={() => setSidebarOpen((x) => !x)}
        className="fixed left-0 top-4 z-50 bg-cyan-600 hover:bg-cyan-500 text-white p-2 rounded-r-lg transition"
      >
        {sidebarOpen ? '◀' : '▶'}
      </button>

      <div ref={dropdownRef} className="fixed top-4 right-4 z-40">
        <button
          onClick={() => setSettingsOpen((x) => !x)}
          className="bg-gray-800 hover:bg-gray-700 border border-gray-700 text-gray-300 p-2 rounded-lg transition"
        >
          ⋮
        </button>
        {settingsOpen && (
          <div className="absolute right-0 mt-2 w-48 bg-gray-900 border border-gray-700 rounded-lg shadow-lg z-50">
            <button className="w-full text-left px-4 py-2 hover:bg-gray-800 text-sm text-gray-300 border-b border-gray-700">
              ⚙️ Preferences
            </button>
            <button className="w-full text-left px-4 py-2 hover:bg-gray-800 text-sm text-gray-300 border-b border-gray-700">
              📊 Export Data
            </button>
            <button className="w-full text-left px-4 py-2 hover:bg-gray-800 text-sm text-gray-300 border-b border-gray-700">
              💾 Save Scenario
            </button>
            <button className="w-full text-left px-4 py-2 hover:bg-gray-800 text-sm text-gray-300">
              ❓ Help & Docs
            </button>
          </div>
        )}
      </div>

      <div className="fixed bottom-4 right-4 z-30 w-72 bg-gray-950/90 border border-cyan-900/40 rounded-lg p-4 backdrop-blur-xl">
        <h3 className="text-sm font-bold text-cyan-400 mb-3">📡 Live Incidents</h3>
        <div className="space-y-2 text-xs text-gray-300 max-h-48 overflow-y-auto">
          {traffic.jams && traffic.jams.length > 0 ? (
            traffic.jams.slice(0, 8).map((jam, i) => (
              <div key={i} className="flex items-start gap-2 p-2 bg-red-900/20 border border-red-700/30 rounded">
                <span className="text-red-400 font-bold">!</span>
                <div>
                  <div className="text-red-300">Road Congestion</div>
                  <div className="text-gray-500">Load: {jam.load} vehicles</div>
                </div>
              </div>
            ))
          ) : (
            <div className="text-gray-500 p-2">✓ All clear!</div>
          )}
        </div>
      </div>
    </div>
  );
}
