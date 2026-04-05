import React, { useEffect, useMemo, useRef, useState } from 'react';
import DeckGL from '@deck.gl/react';
import { GeoJsonLayer, PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import { Map } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';

import HUDPanel from './components/HUDPanel';
import ControlButton from './components/ControlButton';
import ToggleSwitch from './components/ToggleSwitch';

const INITIAL_VIEW_STATE = {
  longitude: 80.1275,
  latitude: 12.9229,
  zoom: 13.4,
  pitch: 45,
  bearing: 20,
};

const MAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
const API_BASE = import.meta.env.VITE_API_BASE || 'http://127.0.0.1:8000';

const DEFAULT_MISSION_DURATION = 35;
const TICK_MS = 700;
const MAX_LOG_ITEMS = 16;

const EMPTY_TRAFFIC = { total_edges: 0, jammed_edges: 0, jams: [] };
const EMPTY_TELEMETRY = {
  total_vehicles: 0,
  moving_vehicles: 0,
  arrived_vehicles: 0,
  frozen_vehicles: 0,
  emergency_vehicles: 0,
  active_panic_zones: 0,
  avg_speed: 0,
  jammed_edges: 0,
  escorted_emergency_vehicles: 0,
  escort_vehicle_id: null,
};

const MODE_META = {
  traffic: {
    label: 'Traffic Balancer',
    tone: 'cyan',
    description: 'Balanced background flow. Best for general smart-city demo.',
  },
  concert: {
    label: 'Event Crowd Exit',
    tone: 'yellow',
    description: 'High exit pressure after a public event or stadium dispersal.',
  },
  disaster: {
    label: 'Disaster Response',
    tone: 'rose',
    description: 'Emergency-heavy routing with stronger crisis narrative.',
  },
  normal: {
    label: 'Normal City',
    tone: 'green',
    description: 'Low-pressure baseline city mode for comparison.',
  },
};

function formatTime() {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function toneClasses(tone) {
  const map = {
    cyan: 'border-cyan-400/40 bg-cyan-500/10 text-cyan-200',
    green: 'border-emerald-400/40 bg-emerald-500/10 text-emerald-200',
    yellow: 'border-amber-400/40 bg-amber-500/10 text-amber-200',
    rose: 'border-rose-400/40 bg-rose-500/10 text-rose-200',
    blue: 'border-blue-400/40 bg-blue-500/10 text-blue-200',
    purple: 'border-purple-400/40 bg-purple-500/10 text-purple-200',
    gray: 'border-white/15 bg-white/5 text-gray-200',
  };
  return map[tone] || map.gray;
}

function normalizeZone(zone) {
  return {
    id: zone?.id ?? Date.now(),
    lon: zone?.lon ?? zone?.longitude ?? 0,
    lat: zone?.lat ?? zone?.latitude ?? 0,
    status: zone?.status ?? 'ACTIVE',
    vehiclesFrozen: zone?.vehiclesFrozen ?? zone?.vehicles_frozen ?? 0,
    emergencyNearby: zone?.emergencyNearby ?? zone?.emergency_vehicles_nearby ?? 0,
    affectedEdges: zone?.affectedEdges ?? zone?.affected_edges ?? 0,
    closestNode: zone?.closestNode ?? zone?.closest_node ?? null,
    gridPenalty: zone?.gridPenalty ?? zone?.grid_penalty ?? 10000,
    escortVehicleId: zone?.escortVehicleId ?? zone?.escort_vehicle_id ?? null,
  };
}

function buildLegacyJamPath(roadData, jam) {
  if (!roadData?.features?.length) return [];
  const feature =
    roadData.features.find((f) => {
      const p = f.properties || {};
      return p.u === jam.u && p.v === jam.v;
    }) ||
    roadData.features.find((f) => {
      const p = f.properties || {};
      return p.u === jam.v && p.v === jam.u;
    });

  if (!feature?.geometry?.coordinates) return [];
  return feature.geometry.coordinates;
}

function createReport({ mode, telemetry, panicZones, eventLog, missionDuration }) {
  const modeLabel = MODE_META[mode]?.label || 'Prototype Run';
  const incidentCount = panicZones.length;
  const frozen = telemetry?.frozen_vehicles ?? 0;
  const arrived = telemetry?.arrived_vehicles ?? 0;
  const avgSpeed = telemetry?.avg_speed ?? 0;
  const escorted = telemetry?.escorted_emergency_vehicles ?? 0;

  return {
    title: `${modeLabel} - After Action Report`,
    success: incidentCount > 0,
    lines: [
      `Mission duration: ${missionDuration} seconds.`,
      `Detected ${incidentCount} incident zone${incidentCount === 1 ? '' : 's'}.`,
      `Held ${frozen} vehicle${frozen === 1 ? '' : 's'} to protect the emergency corridor.`,
      `Escorted ${escorted} emergency vehicle${escorted === 1 ? '' : 's'}.`,
      `Maintained average city speed of ${avgSpeed}.`,
      `Resolved simulation window with ${arrived} vehicle${arrived === 1 ? '' : 's'} arriving successfully.`,
      eventLog[0]?.detail ? `Latest system note: ${eventLog[0].detail}` : 'System completed the escort cycle.',
    ],
  };
}

export default function App() {
  const [roadData, setRoadData] = useState({ type: 'FeatureCollection', features: [] });
  const [agents, setAgents] = useState([]);
  const [traffic, setTraffic] = useState(EMPTY_TRAFFIC);
  const [lights, setLights] = useState({});
  const [panicZones, setPanicZones] = useState([]);
  const [telemetry, setTelemetry] = useState(EMPTY_TELEMETRY);
  const [congestedRoutes, setCongestedRoutes] = useState([]);
  const [greenRoutes, setGreenRoutes] = useState([]);

  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [mapError, setMapError] = useState('');
  const [error, setError] = useState('');
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [viewState, setViewState] = useState(INITIAL_VIEW_STATE);

  const [showLayers, setShowLayers] = useState({
    roads: true,
    jams: true,
    vehicles: true,
    escort: true,
    trafficLights: true,
  });

  const [selectedMode, setSelectedMode] = useState('traffic');
  const [selectedPanel, setSelectedPanel] = useState('control');
  const [vehicleCount, setVehicleCount] = useState(24);
  const [chaosLevel, setChaosLevel] = useState(2);
  const [missionDuration, setMissionDuration] = useState(DEFAULT_MISSION_DURATION);
  const [pulseFrame, setPulseFrame] = useState(0);
  const [hoveredVehicle, setHoveredVehicle] = useState(null);
  const [selectedIncidentId, setSelectedIncidentId] = useState(null);
  const [missionSecondsLeft, setMissionSecondsLeft] = useState(DEFAULT_MISSION_DURATION);
  const [report, setReport] = useState(null);

  const [eventLog, setEventLog] = useState([
    {
      id: 1,
      time: formatTime(),
      title: 'System Ready',
      detail: 'Load the backend, choose a scenario, then click Start Demo.',
      tone: 'cyan',
    },
  ]);

  const missionStartRef = useRef(null);

  const addLog = (title, detail, tone = 'gray') => {
    setEventLog((prev) => [
      {
        id: Date.now() + Math.random(),
        time: formatTime(),
        title,
        detail,
        tone,
      },
      ...prev,
    ].slice(0, MAX_LOG_ITEMS));
  };

  const applySnapshot = (body = {}) => {
    if (Array.isArray(body.agents)) setAgents(body.agents);
    if (body.traffic) setTraffic(body.traffic);
    if (body.lights) setLights(body.lights);
    if (body.telemetry) setTelemetry((prev) => ({ ...prev, ...body.telemetry }));
    if (Array.isArray(body.panic_zones)) {
      setPanicZones(body.panic_zones.map(normalizeZone));
    }
  };

  const loadMapData = async () => {
    setLoading(true);
    setMapError('');
    try {
      const res = await fetch(`${API_BASE}/map-data`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      setRoadData(data.geojson || { type: 'FeatureCollection', features: [] });
      setCongestedRoutes(data.congested_routes || []);
      setGreenRoutes(data.green_routes || []);
      if (data.traffic) setTraffic(data.traffic);
      if (data.lights) setLights(data.lights);
      if (data.telemetry) setTelemetry((prev) => ({ ...prev, ...data.telemetry }));
      if (Array.isArray(data.panic_zones)) {
        setPanicZones(data.panic_zones.map(normalizeZone));
      }

      setConnectionStatus('connected');
      setMapError('');
    } catch (err) {
      setConnectionStatus('disconnected');
      setMapError(`Backend not reachable: ${err.message}`);
      setRoadData({ type: 'FeatureCollection', features: [] });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMapData();
  }, []);

  useEffect(() => {
    const pulseTimer = setInterval(() => {
      setPulseFrame((prev) => (prev + 1) % 30);
    }, 60);
    return () => clearInterval(pulseTimer);
  }, []);

  const finishMission = (body) => {
    const finalTelemetry = { ...telemetry, ...(body?.telemetry || {}) };
    const finalZones = body?.panic_zones?.map(normalizeZone) || panicZones;
    const nextReport = createReport({
      mode: selectedMode,
      telemetry: finalTelemetry,
      panicZones: finalZones,
      eventLog,
      missionDuration,
    });

    setReport(nextReport);
    setSelectedPanel('report');
    setRunning(false);
    setMissionSecondsLeft(0);

    addLog(
      'Mission Complete',
      finalZones.length > 0
        ? 'Escort window closed. Review the after-action report.'
        : 'Run ended without a triggered incident zone.',
      'green'
    );
  };

  useEffect(() => {
    if (!running) return;

    missionStartRef.current = Date.now();
    setMissionSecondsLeft(missionDuration);

    const timer = setInterval(async () => {
      const elapsed = Math.floor((Date.now() - missionStartRef.current) / 1000);
      const remaining = Math.max(0, missionDuration - elapsed);
      setMissionSecondsLeft(remaining);

      try {
        const res = await fetch(`${API_BASE}/simulation-step`, { method: 'POST' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json();

        applySnapshot(body);
        setConnectionStatus('connected');
        setError('');

        if (Date.now() - missionStartRef.current >= missionDuration * 1000) {
          finishMission(body);
        }
      } catch (err) {
        setRunning(false);
        setConnectionStatus('disconnected');
        setError(`Simulation tick failed: ${err.message}`);
        addLog('Backend Error', 'Live simulation tick failed. Backend needs fixing next.', 'rose');
      }
    }, TICK_MS);

    return () => clearInterval(timer);
  }, [running, missionDuration]);

  const startDemo = async (modeToRun = selectedMode) => {
    setLoading(true);
    setError('');
    setReport(null);
    setSelectedMode(modeToRun);
    setSelectedPanel('control');
    setMissionSecondsLeft(missionDuration);

    addLog(
      'Scenario Armed',
      `${MODE_META[modeToRun]?.label || modeToRun} started with ${vehicleCount} vehicles, chaos level ${chaosLevel}, mission ${missionDuration}s.`,
      MODE_META[modeToRun]?.tone || 'cyan'
    );

    try {
      const res = await fetch(`${API_BASE}/mode/${modeToRun}?count=${vehicleCount}`, {
        method: 'POST',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const body = await res.json();
      applySnapshot(body);
      setRunning(true);
      setConnectionStatus('connected');

      const mapRes = await fetch(`${API_BASE}/map-data`);
      if (mapRes.ok) {
        const mapData = await mapRes.json();
        setRoadData(mapData.geojson || { type: 'FeatureCollection', features: [] });
        setCongestedRoutes(mapData.congested_routes || []);
        setGreenRoutes(mapData.green_routes || []);
      }

      addLog('Simulation Live', 'Click anywhere on the map to create a panic zone and trigger escort mode.', 'green');
    } catch (err) {
      setRunning(false);
      setConnectionStatus('disconnected');
      setError(`Start failed: ${err.message}`);
      addLog('Launch Failed', 'Frontend is ready, but backend is still not serving the requested endpoint.', 'rose');
    } finally {
      setLoading(false);
    }
  };

  const clearMission = () => {
    setRunning(false);
    setAgents([]);
    setTraffic(EMPTY_TRAFFIC);
    setLights({});
    setPanicZones([]);
    setTelemetry(EMPTY_TELEMETRY);
    setCongestedRoutes([]);
    setGreenRoutes([]);
    setSelectedIncidentId(null);
    setHoveredVehicle(null);
    setMissionSecondsLeft(missionDuration);
    setReport(null);
    setError('');
    addLog('Map Cleared', 'Prototype state reset. Start a new scenario when ready.', 'blue');
  };

  const handleMapClick = async (info) => {
    if (info.object) return;
    if (!info.coordinate) return;

    if (!running) {
      addLog('Action Blocked', 'Start the simulation first, then drop a panic zone.', 'yellow');
      return;
    }

    const [lon, lat] = info.coordinate;
    const tempId = Date.now();

    const localZone = normalizeZone({
      id: tempId,
      lon,
      lat,
      status: 'ACTIVE',
      vehiclesFrozen: 0,
      emergencyNearby: 0,
      affectedEdges: 0,
    });

    setPanicZones((prev) => [...prev, localZone]);
    setSelectedIncidentId(tempId);
    setSelectedPanel('incidents');

    addLog(
      'Panic Zone Dropped',
      `Incident created near ${lat.toFixed(4)}, ${lon.toFixed(4)}. Crowd-control protocol started.`,
      'rose'
    );

    try {
      const response = await fetch(`${API_BASE}/trigger-panic`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ longitude: lon, latitude: lat }),
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const result = await response.json();
      const zoneFromBackend = normalizeZone(result);

      setPanicZones((prev) => prev.map((z) => (z.id === tempId ? zoneFromBackend : z)));
      setSelectedIncidentId(zoneFromBackend.id);

      if (result.traffic) setTraffic(result.traffic);
      if (result.lights) setLights(result.lights);
      if (result.telemetry) setTelemetry((prev) => ({ ...prev, ...result.telemetry }));

      const mapRes = await fetch(`${API_BASE}/map-data`);
      if (mapRes.ok) {
        const mapData = await mapRes.json();
        setCongestedRoutes(mapData.congested_routes || []);
        setGreenRoutes(mapData.green_routes || []);
      }

      addLog(
        'Escort Protocol Active',
        `${zoneFromBackend.vehiclesFrozen} vehicles held. ${zoneFromBackend.affectedEdges} road edges penalized for emergency movement.`,
        'yellow'
      );
    } catch (err) {
      setError(`Panic call failed: ${err.message}`);
      addLog('Incident Backend Failed', 'Zone marker was placed, but backend panic handling failed.', 'rose');
    }
  };

  const trafficLightPins = useMemo(() => {
    return Object.entries(lights)
      .slice(0, 2)
      .map(([nodeId, light]) => ({
        nodeId,
        state: light?.state || 'GREEN',
        label: light?.label || `Signal ${nodeId}`,
        position: [light?.x, light?.y],
      }))
      .filter((d) => Array.isArray(d.position) && d.position[0] != null && d.position[1] != null);
  }, [lights]);

  const trafficLightBulbs = useMemo(() => {
    const latGap = 0.00012;

    return trafficLightPins.flatMap((pin) => [
      {
        id: `${pin.nodeId}-red`,
        position: [pin.position[0], pin.position[1] + latGap],
        active: pin.state === 'RED',
        color: [255, 70, 70],
      },
      {
        id: `${pin.nodeId}-yellow`,
        position: [pin.position[0], pin.position[1]],
        active: pin.state === 'YELLOW',
        color: [255, 210, 60],
      },
      {
        id: `${pin.nodeId}-green`,
        position: [pin.position[0], pin.position[1] - latGap],
        active: pin.state === 'GREEN',
        color: [60, 255, 150],
      },
    ]);
  }, [trafficLightPins]);

  const selectedIncident =
    panicZones.find((zone) => zone.id === selectedIncidentId) || panicZones[panicZones.length - 1] || null;

  const avgSpeed =
    telemetry.avg_speed ||
    (agents.length ? (agents.reduce((sum, a) => sum + (a.speed || 0), 0) / agents.length).toFixed(1) : 0);

  const missionProgress = missionDuration > 0 ? (missionSecondsLeft / missionDuration) * 100 : 0;

  const roadLayer =
    showLayers.roads &&
    new GeoJsonLayer({
      id: 'roads',
      data: roadData || { type: 'FeatureCollection', features: [] },
      stroked: false,
      filled: false,
      getLineColor: [105, 140, 190, 120],
      getLineWidth: 1.2,
      lineWidthMinPixels: 1,
      pickable: false,
    });

  const jamLayer =
    showLayers.jams &&
    new PathLayer({
      id: 'jams',
      data: (traffic.jams || []).map((jam) => ({
        ...jam,
        drawPath: jam.path || buildLegacyJamPath(roadData, jam),
      })),
      getPath: (d) => d.drawPath || [],
      getColor: (d) => {
        const load = d.load || 0;
        if (load >= 20) return [255, 40, 40, 235];
        if (load >= 12) return [255, 110, 40, 220];
        return [255, 190, 60, 210];
      },
      getWidth: (d) => Math.min(10, 2 + (d.load || 0) * 0.25),
      widthMinPixels: 2,
      rounded: true,
      opacity: 0.95,
    });

  const escortLayer =
    showLayers.escort &&
    new PathLayer({
      id: 'escort-routes',
      data: greenRoutes || [],
      getPath: (d) => d,
      getColor: [20, 255, 170, 210],
      getWidth: 5,
      widthMinPixels: 2,
      rounded: true,
      opacity: 0.85,
    });

  const vehicleLayer =
    showLayers.vehicles &&
    viewState.zoom >= 12 &&
    new ScatterplotLayer({
      id: 'vehicles',
      data: agents.filter((a) => Array.isArray(a.position)),
      getPosition: (d) => d.position,
      radiusUnits: 'pixels',
      radiusMinPixels: 3,
      radiusMaxPixels: 12,
      getRadius: (d) => {
        if (d.type === 'EMERGENCY') {
          const pulse = 1.5 * Math.sin((pulseFrame / 30) * Math.PI * 2);
          return 7 + pulse;
        }
        return 5;
      },
      getFillColor: (d) => (d.type === 'EMERGENCY' ? [255, 75, 75, 240] : [60, 220, 120, 220]),
      getLineColor: (d) => (d.type === 'EMERGENCY' ? [255, 220, 120, 255] : [180, 255, 200, 220]),
      getLineWidth: (d) => (d.type === 'EMERGENCY' ? 2 : 1),
      pickable: true,
      autoHighlight: true,
      opacity: 0.95,
      onHover: ({ object }) => setHoveredVehicle(object || null),
    });

  const panicRingLayer =
    panicZones.length > 0 &&
    new ScatterplotLayer({
      id: 'panic-rings',
      data: panicZones,
      getPosition: (d) => [d.lon, d.lat],
      radiusUnits: 'meters',
      getRadius: 180,
      filled: true,
      stroked: true,
      getFillColor: [255, 0, 0, 45],
      getLineColor: [255, 90, 90, 250],
      lineWidthMinPixels: 2,
      pickable: false,
    });

  const panicTextLayer =
    panicZones.length > 0 &&
    new TextLayer({
      id: 'panic-text',
      data: panicZones,
      getPosition: (d) => [d.lon, d.lat + 0.00018],
      getText: () => 'ESCORT REQUIRED',
      getSize: 14,
      sizeUnits: 'pixels',
      getColor: [255, 120, 120, 255],
      getTextAnchor: 'middle',
      getAlignmentBaseline: 'bottom',
      pickable: false,
    });

  const trafficLightHousingLayer =
    showLayers.trafficLights &&
    trafficLightPins.length > 0 &&
    new ScatterplotLayer({
      id: 'traffic-light-housing',
      data: trafficLightPins,
      getPosition: (d) => d.position,
      radiusUnits: 'pixels',
      getRadius: 14,
      getFillColor: [20, 24, 32, 230],
      stroked: true,
      getLineColor: [200, 220, 255, 220],
      lineWidthMinPixels: 1.5,
      pickable: false,
    });

  const trafficLightBulbLayer =
    showLayers.trafficLights &&
    trafficLightBulbs.length > 0 &&
    new ScatterplotLayer({
      id: 'traffic-light-bulbs',
      data: trafficLightBulbs,
      getPosition: (d) => d.position,
      radiusUnits: 'pixels',
      getRadius: 4.2,
      getFillColor: (d) => (d.active ? [...d.color, 255] : [70, 70, 70, 180]),
      stroked: true,
      getLineColor: [250, 250, 250, 150],
      lineWidthMinPixels: 0.8,
      pickable: false,
    });

  const trafficLightLabelLayer =
    showLayers.trafficLights &&
    trafficLightPins.length > 0 &&
    new TextLayer({
      id: 'traffic-light-labels',
      data: trafficLightPins,
      getPosition: (d) => [d.position[0], d.position[1] - 0.00028],
      getText: (d) => d.state,
      getSize: 11,
      sizeUnits: 'pixels',
      getColor: [220, 240, 255, 255],
      getTextAnchor: 'middle',
      getAlignmentBaseline: 'top',
      pickable: false,
    });

  const layers = [
    roadLayer,
    jamLayer,
    escortLayer,
    panicRingLayer,
    vehicleLayer,
    trafficLightHousingLayer,
    trafficLightBulbLayer,
    trafficLightLabelLayer,
    panicTextLayer,
  ].filter(Boolean);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-black text-white">
      <DeckGL
        viewState={viewState}
        controller={true}
        layers={layers}
        onViewStateChange={({ viewState: nextViewState }) => setViewState(nextViewState)}
        onClick={handleMapClick}
        className="absolute inset-0 z-0"
      >
        <Map mapStyle={MAP_STYLE} />
      </DeckGL>

      <HUDPanel
        title="Tambaram City OS"
        subtitle={`${MODE_META[selectedMode]?.label || 'Prototype'} • ${connectionStatus === 'connected' ? 'Backend Live' : 'Backend Disconnected'}`}
        className="absolute top-4 left-1/2 z-20 min-w-[360px] -translate-x-1/2"
      >
        <div className="text-xs text-gray-300">Crowd Control + Disaster Escort Prototype</div>
      </HUDPanel>

      <HUDPanel className="absolute top-4 right-4 z-20 w-96">
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-gray-400">Total Vehicles</div>
            <div className="mt-1 text-xl font-semibold text-emerald-300">{telemetry.total_vehicles || agents.length}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-gray-400">Active Incidents</div>
            <div className="mt-1 text-xl font-semibold text-rose-300">{panicZones.length}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-gray-400">Frozen Vehicles</div>
            <div className="mt-1 text-xl font-semibold text-amber-300">{telemetry.frozen_vehicles || 0}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-gray-400">Avg Speed</div>
            <div className="mt-1 text-xl font-semibold text-cyan-300">{avgSpeed}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-gray-400">Escorted EVs</div>
            <div className="mt-1 text-xl font-semibold text-fuchsia-300">{telemetry.escorted_emergency_vehicles || 0}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-gray-400">Escort Vehicle</div>
            <div className="mt-1 text-xl font-semibold text-blue-300">
              {telemetry.escort_vehicle_id ?? '--'}
            </div>
          </div>
        </div>

        <div className="mt-3 rounded-xl border border-white/10 bg-white/5 p-3 text-xs">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-gray-400">Mission Window</span>
            <span className="font-semibold text-white">{missionSecondsLeft}s / {missionDuration}s</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-cyan-400 transition-all duration-300"
              style={{ width: `${missionProgress}%` }}
            />
          </div>
        </div>
      </HUDPanel>

      <HUDPanel className="absolute top-24 left-4 z-20 w-56">
        <div className="mb-3 text-sm font-semibold text-cyan-300">Operator Panels</div>
        <div className="flex flex-col gap-2">
          <button
            onClick={() => setSelectedPanel('control')}
            className={`rounded-xl border px-3 py-2 text-left text-sm transition ${
              selectedPanel === 'control' ? 'border-cyan-400/60 bg-cyan-500/10 text-cyan-200' : 'border-white/10 bg-white/5 text-gray-200'
            }`}
          >
            Control Deck
          </button>
          <button
            onClick={() => setSelectedPanel('incidents')}
            className={`rounded-xl border px-3 py-2 text-left text-sm transition ${
              selectedPanel === 'incidents' ? 'border-rose-400/60 bg-rose-500/10 text-rose-200' : 'border-white/10 bg-white/5 text-gray-200'
            }`}
          >
            Incident View
          </button>
          <button
            onClick={() => setSelectedPanel('chaos')}
            className={`rounded-xl border px-3 py-2 text-left text-sm transition ${
              selectedPanel === 'chaos' ? 'border-amber-400/60 bg-amber-500/10 text-amber-200' : 'border-white/10 bg-white/5 text-gray-200'
            }`}
          >
            Chaos Controls
          </button>
          <button
            onClick={() => setSelectedPanel('report')}
            className={`rounded-xl border px-3 py-2 text-left text-sm transition ${
              selectedPanel === 'report' ? 'border-emerald-400/60 bg-emerald-500/10 text-emerald-200' : 'border-white/10 bg-white/5 text-gray-200'
            }`}
          >
            After Action
          </button>
        </div>
      </HUDPanel>

      <HUDPanel className="absolute left-4 top-[330px] z-20 w-[340px]">
        {selectedPanel === 'control' && (
          <>
            <div className="mb-2 text-sm font-semibold text-cyan-300">Control Deck</div>
            <div className="mb-3 text-xs text-gray-300">{MODE_META[selectedMode]?.description}</div>

            <div className="space-y-2">
              <ToggleSwitch
                label="Road Skeleton"
                checked={showLayers.roads}
                onChange={(value) => setShowLayers((prev) => ({ ...prev, roads: value }))}
              />
              <ToggleSwitch
                label="Jam Overlay"
                checked={showLayers.jams}
                onChange={(value) => setShowLayers((prev) => ({ ...prev, jams: value }))}
              />
              <ToggleSwitch
                label="Vehicle Dots"
                checked={showLayers.vehicles}
                onChange={(value) => setShowLayers((prev) => ({ ...prev, vehicles: value }))}
              />
              <ToggleSwitch
                label="Escort Corridor"
                checked={showLayers.escort}
                onChange={(value) => setShowLayers((prev) => ({ ...prev, escort: value }))}
              />
              <ToggleSwitch
                label="Traffic Light Icons"
                checked={showLayers.trafficLights}
                onChange={(value) => setShowLayers((prev) => ({ ...prev, trafficLights: value }))}
              />
            </div>

            <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-3 text-xs">
              <div className="mb-1 text-gray-400">What the system is doing</div>
              <div className="space-y-1 text-gray-200">
                <div>• red zone = incident area</div>
                <div>• green path = preferred escort route</div>
                <div>• signal icons = simplified smart lights</div>
                <div>• command feed = narrated traffic management actions</div>
              </div>
            </div>
          </>
        )}

        {selectedPanel === 'incidents' && (
          <>
            <div className="mb-2 text-sm font-semibold text-rose-300">Incident View</div>

            {selectedIncident ? (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3">
                  <div className="font-semibold text-rose-200">Selected Incident</div>
                  <div className="mt-2 text-gray-200">
                    Lat/Lon: {selectedIncident.lat.toFixed(4)}, {selectedIncident.lon.toFixed(4)}
                  </div>
                  <div className="mt-1 text-gray-200">Vehicles Frozen: {selectedIncident.vehiclesFrozen}</div>
                  <div className="mt-1 text-gray-200">Affected Edges: {selectedIncident.affectedEdges}</div>
                  <div className="mt-1 text-gray-200">Emergency Nearby: {selectedIncident.emergencyNearby}</div>
                  <div className="mt-1 text-gray-200">Escort Vehicle ID: {selectedIncident.escortVehicleId ?? '--'}</div>
                  <div className="mt-1 text-gray-200">Status: {selectedIncident.status}</div>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="font-semibold text-gray-200">Operator Message</div>
                  <div className="mt-2 text-gray-300">
                    System halted nearby flow, opened escort conditions, and prioritized the emergency corridor.
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-gray-300">
                No incident selected yet. Start the demo and click a location on the map.
              </div>
            )}

            {panicZones.length > 0 && (
              <div className="mt-3 space-y-2">
                {panicZones.map((zone) => (
                  <button
                    key={zone.id}
                    onClick={() => setSelectedIncidentId(zone.id)}
                    className={`w-full rounded-xl border px-3 py-2 text-left text-xs transition ${
                      selectedIncidentId === zone.id
                        ? 'border-rose-400/50 bg-rose-500/10 text-rose-200'
                        : 'border-white/10 bg-white/5 text-gray-200'
                    }`}
                  >
                    Incident #{zone.id} • Frozen: {zone.vehiclesFrozen}
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {selectedPanel === 'chaos' && (
          <>
            <div className="mb-2 text-sm font-semibold text-amber-300">Chaos Controls</div>

            <div className="mb-4 text-xs text-gray-300">
              This is demo-level scenario pressure. You can also now change the mission duration here.
            </div>

            <div className="mb-4">
              <label className="mb-2 block text-xs text-gray-300">Vehicle Count: {vehicleCount}</label>
              <input
                type="range"
                min="10"
                max="60"
                value={vehicleCount}
                onChange={(e) => setVehicleCount(parseInt(e.target.value, 10))}
                className="w-full cursor-pointer"
              />
            </div>

            <div className="mb-4">
              <label className="mb-2 block text-xs text-gray-300">Chaos Level: {chaosLevel}</label>
              <input
                type="range"
                min="1"
                max="5"
                value={chaosLevel}
                onChange={(e) => setChaosLevel(parseInt(e.target.value, 10))}
                className="w-full cursor-pointer"
              />
            </div>

            <div className="mb-4">
              <label className="mb-2 block text-xs text-gray-300">Mission Duration: {missionDuration}s</label>
              <input
                type="range"
                min="20"
                max="90"
                step="5"
                value={missionDuration}
                onChange={(e) => {
                  const next = parseInt(e.target.value, 10);
                  setMissionDuration(next);
                  if (!running) setMissionSecondsLeft(next);
                }}
                className="w-full cursor-pointer"
              />
            </div>

            <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-gray-200">
              <div>20–30 sec: fast demo</div>
              <div>35–50 sec: balanced demo</div>
              <div>60–90 sec: slower showcase</div>
            </div>
          </>
        )}

        {selectedPanel === 'report' && (
          <>
            <div className="mb-2 text-sm font-semibold text-emerald-300">After Action</div>

            {report ? (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3">
                  <div className="font-semibold text-emerald-200">{report.title}</div>
                  <div className="mt-2 text-gray-200">
                    {report.success ? 'Mission produced a valid escort incident.' : 'No valid incident was triggered during the run.'}
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="space-y-2">
                    {report.lines.map((line, idx) => (
                      <div key={idx} className="text-gray-200">
                        • {line}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-gray-300">
                No report yet. Run a scenario, trigger a panic zone, then come back here.
              </div>
            )}
          </>
        )}
      </HUDPanel>

      <HUDPanel className="absolute right-4 top-96 z-20 w-[380px]">
        <div className="mb-3 flex items-center justify-between">
          <div className="text-sm font-semibold text-cyan-300">Command Feed</div>
          <div className="text-[11px] text-gray-400">Live operator narration</div>
        </div>

        <div className="max-h-[320px] space-y-2 overflow-y-auto pr-1">
          {eventLog.map((item) => (
            <div key={item.id} className={`rounded-xl border p-3 text-xs ${toneClasses(item.tone)}`}>
              <div className="flex items-center justify-between">
                <div className="font-semibold">{item.title}</div>
                <div className="text-[10px] opacity-80">{item.time}</div>
              </div>
              <div className="mt-1 opacity-90">{item.detail}</div>
            </div>
          ))}
        </div>
      </HUDPanel>

      {showLayers.trafficLights && trafficLightPins.length > 0 && (
        <HUDPanel className="absolute bottom-40 right-4 z-20 w-72">
          <div className="mb-3 text-sm font-semibold text-blue-300">Smart Signal View</div>
          <div className="space-y-3">
            {trafficLightPins.map((light) => (
              <div key={light.nodeId} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <div className="mb-2 text-xs font-semibold text-gray-200">{light.label}</div>
                <div className="flex items-center gap-3">
                  <div className="flex flex-col gap-1 rounded-lg border border-white/10 bg-black/50 px-2 py-2">
                    <div className={`h-3 w-3 rounded-full ${light.state === 'RED' ? 'bg-red-500 shadow-[0_0_10px_rgba(255,0,0,0.8)]' : 'bg-zinc-700'}`} />
                    <div className={`h-3 w-3 rounded-full ${light.state === 'YELLOW' ? 'bg-yellow-400 shadow-[0_0_10px_rgba(255,210,0,0.8)]' : 'bg-zinc-700'}`} />
                    <div className={`h-3 w-3 rounded-full ${light.state === 'GREEN' ? 'bg-emerald-400 shadow-[0_0_10px_rgba(0,255,140,0.8)]' : 'bg-zinc-700'}`} />
                  </div>
                  <div className="text-xs text-gray-200">
                    <div className="font-semibold">{light.state}</div>
                    <div className="text-gray-400">Prototype priority signal</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </HUDPanel>
      )}

      {hoveredVehicle && (
        <HUDPanel className="absolute bottom-36 right-80 z-20 w-72">
          <div className="text-sm font-semibold text-blue-300">Vehicle Detail</div>
          <div className="mt-2 space-y-1 text-xs text-gray-200">
            <div>ID: {hoveredVehicle.id}</div>
            <div>Type: {hoveredVehicle.type}</div>
            <div>Status: {hoveredVehicle.status}</div>
            <div>Speed: {hoveredVehicle.speed}</div>
            <div>Escort Vehicle: {hoveredVehicle.is_escort ? 'YES' : 'NO'}</div>
          </div>
        </HUDPanel>
      )}

      <HUDPanel title="Prototype Console" className="absolute bottom-6 left-1/2 z-20 w-[min(92vw,1040px)] -translate-x-1/2">
        <div className="mb-4 grid gap-2 md:grid-cols-4">
          <button
            onClick={() => setSelectedMode('traffic')}
            className={`rounded-xl border px-3 py-2 text-sm transition ${
              selectedMode === 'traffic' ? 'border-cyan-400/60 bg-cyan-500/10 text-cyan-200' : 'border-white/10 bg-white/5 text-gray-200'
            }`}
          >
            Traffic Mode
          </button>
          <button
            onClick={() => setSelectedMode('concert')}
            className={`rounded-xl border px-3 py-2 text-sm transition ${
              selectedMode === 'concert' ? 'border-amber-400/60 bg-amber-500/10 text-amber-200' : 'border-white/10 bg-white/5 text-gray-200'
            }`}
          >
            Event Crowd Mode
          </button>
          <button
            onClick={() => setSelectedMode('disaster')}
            className={`rounded-xl border px-3 py-2 text-sm transition ${
              selectedMode === 'disaster' ? 'border-rose-400/60 bg-rose-500/10 text-rose-200' : 'border-white/10 bg-white/5 text-gray-200'
            }`}
          >
            Disaster Mode
          </button>
          <button
            onClick={() => setSelectedMode('normal')}
            className={`rounded-xl border px-3 py-2 text-sm transition ${
              selectedMode === 'normal' ? 'border-emerald-400/60 bg-emerald-500/10 text-emerald-200' : 'border-white/10 bg-white/5 text-gray-200'
            }`}
          >
            Normal City
          </button>
        </div>

        <div className="mb-4 grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-gray-200">
            <div className="mb-1 text-gray-400">Mission Duration</div>
            <div className="text-xl font-semibold text-cyan-300">{missionDuration}s</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-gray-200">
            <div className="mb-1 text-gray-400">Vehicle Count</div>
            <div className="text-xl font-semibold text-emerald-300">{vehicleCount}</div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-gray-200">
            <div className="mb-1 text-gray-400">Chaos Level</div>
            <div className="text-xl font-semibold text-amber-300">{chaosLevel}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <ControlButton onClick={() => startDemo(selectedMode)} disabled={loading} active={running} accent="green">
            Start Demo
          </ControlButton>
          <ControlButton onClick={clearMission} accent="teal">
            Clear Map
          </ControlButton>
          <ControlButton onClick={loadMapData} accent="blue">
            Retry Backend
          </ControlButton>
        </div>
      </HUDPanel>

      {(mapError || error) && (
        <HUDPanel className="absolute top-20 left-1/2 z-30 w-[min(88vw,760px)] -translate-x-1/2 border-rose-400/40 bg-rose-900/25">
          <div className="text-sm text-rose-200">{mapError || error}</div>
          <div className="mt-2 text-xs text-rose-100/80">
            Frontend is polished now. If something fails again, it is almost surely backend/runtime related.
          </div>
        </HUDPanel>
      )}
    </div>
  );
}