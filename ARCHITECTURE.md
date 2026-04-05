# 🏗️ SYSTEM ARCHITECTURE - City OS v2.0

## SYSTEM DIAGRAM

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         CITY OS PANIC ZONE SYSTEM                           │
└─────────────────────────────────────────────────────────────────────────────┘

┌─ FRONTEND (React + Deck.gl) ───────────────────────────────────────────┐
│                                                                        │
│  ┌─────────────────────────────────────────────────────────────────┐  │
│  │                   INTERACTIVE MAP (Deck.gl)                    │  │
│  │                                                                  │  │
│  │  Layer Stack (Bottom to Top):                                  │  │
│  │  ├─ 1. Road Network (GeoJsonLayer) - Grid structure           │  │
│  │  ├─ 2. Heat/Jams (PathLayer) - Red jammed edges              │  │
│  │  ├─ 3. Safe Routes (PathLayer) - Green recommended paths     │  │
│  │  ├─ 4. PANIC CIRCLES (GeoJsonLayer) - Glowing red zones ⭐    │  │
│  │  ├─ 5. VEHICLES (ScatterplotLayer) - Dots with pulsing ⭐     │  │
│  │  ├─ 6. TRAFFIC LIGHTS (ScatterplotLayer) - R/Y/G circles ⭐   │  │
│  │  ├─ 7. PANIC TEXT (TextLayer) - "⚠️ EMERGENCY" ⭐             │  │
│  │  └─ 8. TRAFFIC LIGHT TEXT (TextLayer) - R/Y/G letters ⭐      │  │
│  │                                                                  │
│  │  Click Handler:                                                 │
│  │  onClick → extract [lon,lat] → handleMapClick()              │  │
│  │                                                                  │
│  └─────────────────────────────────────────────────────────────────┘  │
│                                                                        │
│  ┌─ STATE MANAGEMENT ────────────────────────────────────────────┐  │
│  │                                                                │  │
│  │  panicZones: [{                                              │  │
│  │    id, lon, lat, timestamp, status,                          │  │
│  │    vehiclesFrozen, affectedEdges, gridPenalty               │  │
│  │  }, ...]                                                     │  │
│  │                                                                │  │
│  │  selectedPanicZone: {...}                                    │  │
│  │  trafficLightStates: {nodeId: 'RED'|'YELLOW'|'GREEN', ...}   │  │
│  │  floatingInfo: [...] // auto-dismiss after 10s               │  │
│  │  pulseFrame: 0-19 // animation counter                       │  │
│  │  hoveredVehicle: {...}                                       │  │
│  │                                                                │  │
│  └─────────────────────────────────────────────────────────────────┘  │
│                                                                        │
│  ┌─ UI PANELS ───────────────────────────────────────────────────┐   │
│  │                                                                │   │
│  │  Top-Center HUD:              Top-Right:                      │   │
│  │  • Status (Live/Disc)         • Traffic Light Status          │   │
│  │  • Vehicle Count              • R/Y/G indicators              │   │
│  │  • Active Zones               • Node IDs                      │   │
│  │  • Avg Speed                                                  │   │
│  │                                                                │   │
│  │  Bottom-Left:                 Bottom-Right:                   │   │
│  │  • Layer Toggles              • Panic Zone List               │   │
│  │  • Skeleton                   • Frozen Vehicle Count          │   │
│  │  • Traffic Heat               • Coordinates                   │   │
│  │  • Vehicles                   • Zone Status                   │   │
│  │  • Traffic Lights                                             │   │
│  │                                                                │   │
│  │  Hover Tooltips:                                              │   │
│  │  • Vehicle ID, Type, Speed     (on hover over vehicle)        │   │
│  │                                                                │   │
│  │  Floating Panels:                                             │   │
│  │  • Icon + Message + Subtitle   (above panic zones)            │   │
│  │  • Auto-dismiss 10s                                           │   │
│  │                                                                │   │
│  └─────────────────────────────────────────────────────────────────┘  │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘


┌─ BACKEND (FastAPI + NetworkX) ─────────────────────────────────────────┐
│                                                                        │
│  ┌──────────────────────────────────────────────────────────────────┐ │
│  │              HTTP ENDPOINT: POST /trigger-panic                 │ │
│  │                                                                  │ │
│  │  Request:                                                       │ │
│  │  {                                                              │ │
│  │    "longitude": 80.1275,                                        │ │
│  │    "latitude": 12.9229                                          │ │
│  │  }                                                              │ │
│  │                                                                  │ │
│  │  Response (Success):                                            │ │
│  │  {                                                              │ │
│  │    "status": "ok",                                              │ │
│  │    "closest_node": 12345,                                       │ │
│  │    "affected_edges": 8,                                         │ │
│  │    "vehicles_frozen": 3,                                        │ │
│  │    "emergency_vehicles_nearby": 1,                              │ │
│  │    "grid_penalty": 10000,                                       │ │
│  │    "distance_to_nearest_node": 45.2                            │ │
│  │  }                                                              │ │
│  │                                                                  │ │
│  └──────────────────────────────────────────────────────────────────┘ │
│                                                                        │
│  ┌─ sim.trigger_panic() Method ──────────────────────────────────┐   │
│  │                                                                │   │
│  │  INPUT: longitude, latitude                                   │   │
│  │                                                                │   │
│  │  STEP 1: Find Nearest Node                                    │   │
│  │  ┌────────────────────────────────────────────────┐           │   │
│  │  │ for each node in graph.nodes():                │           │   │
│  │  │   calculate haversine_distance(click, node)   │           │   │
│  │  │   if distance < min_distance:                 │           │   │
│  │  │     closest_node = node                        │           │   │
│  │  │     min_distance = distance                    │           │   │
│  │  │                                                 │           │   │
│  │  │ Formula:                                        │           │   │
│  │  │ dlat = radians(lat2 - lat1)                    │           │   │
│  │  │ dlon = radians(lon2 - lon1)                    │           │   │
│  │  │ a = sin²(dlat/2) + cos(lat1)·cos(lat2)·sin²... │           │   │
│  │  │ distance = 6371000 * 2 * asin(√a)  [meters]   │           │   │
│  │  └────────────────────────────────────────────────┘           │   │
│  │                                                                │   │
│  │  STEP 2: Discover Affected Edges                              │   │
│  │  ┌────────────────────────────────────────────────┐           │   │
│  │  │ affected_edges = []                            │           │   │
│  │  │ for neighbor in graph.neighbors(closest_node): │           │   │
│  │  │   for key in graph[closest_node][neighbor]:   │           │   │
│  │  │     affected_edges.append((closest_node,      │           │   │
│  │  │                             neighbor, key))    │           │   │
│  │  │     if reverse edge exists:                   │           │   │
│  │  │       affected_edges.append((neighbor,        │           │   │
│  │  │                               closest_node,   │           │   │
│  │  │                               key))            │           │   │
│  │  │                                                 │           │   │
│  │  │ Result: List of edge tuples (u, v, key)       │           │   │
│  │  └────────────────────────────────────────────────┘           │   │
│  │                                                                │   │
│  │  STEP 3: Freeze Normal Vehicles                               │   │
│  │  ┌────────────────────────────────────────────────┐           │   │
│  │  │ vehicles_frozen = 0                            │           │   │
│  │  │ for agent in self.agents:                      │           │   │
│  │  │   if agent.type == 'NORMAL':                  │           │   │
│  │  │     node_idx = int(agent.progress)            │           │   │
│  │  │     current_edge = (route_nodes[idx],         │           │   │
│  │  │                     route_nodes[idx+1])       │           │   │
│  │  │     if current_edge in affected_edges:        │           │   │
│  │  │       agent.speed = 0  ← FROZEN               │           │   │
│  │  │       vehicles_frozen += 1                     │           │   │
│  │  │                                                 │           │   │
│  │  │ NOTE: Emergency vehicles unaffected            │           │   │
│  │  └────────────────────────────────────────────────┘           │   │
│  │                                                                │   │
│  │  STEP 4: Apply Weight Penalties                               │   │
│  │  ┌────────────────────────────────────────────────┐           │   │
│  │  │ for (u, v, k) in affected_edges:             │           │   │
│  │  │   original_weight = graph[u][v][k]['length']  │           │   │
│  │  │   graph[u][v][k]['dynamic_weight'] =          │           │   │
│  │  │     original_weight × 10000  ← PENALTY         │           │   │
│  │  │                                                 │           │   │
│  │  │ Effect: Routing avoids these edges             │           │   │
│  │  │ Example: 1 second edge → 10,000 seconds        │           │   │
│  │  └────────────────────────────────────────────────┘           │   │
│  │                                                                │   │
│  │  STEP 5: Count Emergency Vehicles Nearby                      │   │
│  │  ┌────────────────────────────────────────────────┐           │   │
│  │  │ emergency_count = 0                            │           │   │
│  │  │ for agent in self.agents:                      │           │   │
│  │  │   if agent.type == 'EMERGENCY':               │           │   │
│  │  │     distance_to_zone = haversine(...)          │           │   │
│  │  │     if distance < 400m:                        │           │   │
│  │  │       emergency_count += 1                     │           │   │
│  │  │                                                 │           │   │
│  │  │ Result: Emergency vehicles in 400m radius      │           │   │
│  │  └────────────────────────────────────────────────┘           │   │
│  │                                                                │   │
│  │  OUTPUT: {                                                    │   │
│  │    "status": "ok",                                            │   │
│  │    "closest_node": closest_node,                              │   │
│  │    "affected_edges": len(affected_edges),                     │   │
│  │    "vehicles_frozen": vehicles_frozen,                        │   │
│  │    "emergency_vehicles_nearby": emergency_count,              │   │
│  │    "grid_penalty": 10000,                                     │   │
│  │    "distance_to_nearest_node": min_distance                   │   │
│  │  }                                                            │   │
│  │                                                                │   │
│  └─────────────────────────────────────────────────────────────────┘   │
│                                                                        │
│  ┌─ Graph Data Structure ────────────────────────────────────────┐   │
│  │                                                                │   │
│  │  Nodes: lat/lon intersections                                 │   │
│  │  Edges: Roads with dynamic weights                            │   │
│  │  Attributes per edge:                                         │   │
│  │  • length: physical distance in meters                        │   │
│  │  • base_travel_time: standard travel time                     │   │
│  │  • dynamic_weight: current weight (modified by penalties)     │   │
│  │  • speed_kph: road speed limit                                │   │
│  │                                                                │   │
│  └─────────────────────────────────────────────────────────────────┘   │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘


┌─ DATA FLOW DIAGRAM ───────────────────────────────────────────────────┐
│                                                                       │
│                                                                       │
│  USER INTERACTION                                                    │
│  │                                                                   │
│  ├─→ Click on Map                                                   │
│      │                                                               │
│      ├─→ onClick event fires in Deck.gl                            │
│          │                                                           │
│          ├─→ Extract [lon, lat] coordinates                        │
│              │                                                       │
│              ├─→ handleMapClick() function                         │
│                  │                                                   │
│                  ├─→ Create panic zone object:                    │
│                  │   {id, lon, lat, timestamp, status}             │
│                  │                                                   │
│                  ├─→ Update React state: setPanicZones()           │
│                  │   (triggers re-render)                          │
│                  │                                                   │
│                  ├─→ Render red circle (GeoJsonLayer)              │
│                  ├─→ Render warning text (TextLayer)               │
│                  ├─→ Show floating info panel                      │
│                  │                                                   │
│                  └─→ POST /trigger-panic (async)                   │
│                      │                                               │
│                      ├─→ FastAPI receives request                  │
│                          │                                           │
│                          ├─→ Call sim.trigger_panic()              │
│                              │                                       │
│                              ├─→ Find nearest node                  │
│                              ├─→ Discover edges                    │
│                              ├─→ Freeze vehicles                   │
│                              ├─→ Apply penalties                   │
│                              ├─→ Count emergencies                 │
│                              │                                       │
│                              └─→ Return metrics                     │
│                          │                                           │
│                          └─→ Response sent to frontend             │
│                              │                                       │
│                              ├─→ Update panic zone state           │
│                              │   (vehiclesFrozen, etc)             │
│                              │                                       │
│                              └─→ UI re-renders with data           │
│                                  (reflected in panel)              │
│                                                                       │
│  SIMULATION LOOP (Every 500ms)                                      │
│  │                                                                   │
│  ├─→ POST /simulation-step                                          │
│      │                                                               │
│      ├─→ Backend processes:                                         │
│      │   • Vehicle movement                                         │
│      │   • Traffic light cycling                                    │
│      │   • Collision detection                                      │
│      │   • Weight recalculation                                     │
│      │                                                               │
│      └─→ Returns agents[], traffic, lights                         │
│          │                                                           │
│          └─→ Frontend state updated                                │
│              • setAgents() → vehicles move                          │
│              • setTraffic() → heat updates                          │
│              • setLights() → colors change                          │
│                                                                       │
│  RENDERING LOOP (60 FPS)                                            │
│  │                                                                   │
│  └─→ React renders all layers                                       │
│      • Red circles (panic zones)                                    │
│      • Pulsing vehicle dots                                         │
│      • Color-coded traffic lights                                   │
│      • Floating panels with metrics                                 │
│                                                                       │
└────────────────────────────────────────────────────────────────────────┘


┌─ VEHICLE STATE MACHINE ───────────────────────────────────────────────┐
│                                                                       │
│                                                                       │
│           BEFORE PANIC ZONE                                          │
│           ┌─────────────────┐                                        │
│           │   NORMAL STATE  │                                        │
│           │ Speed: 1.0-2.0  │                                        │
│           │ Color: GREEN    │                                        │
│           │ Movement: Free  │                                        │
│           └────────┬────────┘                                        │
│                    │                                                 │
│           User clicks on map                                         │
│                    ↓                                                 │
│           PANIC ZONE TRIGGERED                                       │
│                    ↓                                                 │
│   ┌───────────────────────────────┐                                 │
│   │  IF ON AFFECTED EDGE:         │                                 │
│   │  └─→ FROZEN STATE             │                                 │
│   │      Speed: 0                 │                                 │
│   │      Color: GREEN (frozen)    │                                 │
│   │      Movement: STOPPED        │                                 │
│   │                                │                                 │
│   │  IF NOT ON AFFECTED EDGE:     │                                 │
│   │  └─→ REROUTE STATE            │                                 │
│   │      Speed: 1.0-2.0           │                                 │
│   │      Color: GREEN (rerouting) │                                 │
│   │      Movement: Avoids zone    │                                 │
│   │                                │                                 │
│   │  IF EMERGENCY (RED):          │                                 │
│   │  └─→ PRIORITY STATE           │                                 │
│   │      Speed: 2.0 (unchanged)   │                                 │
│   │      Color: RED (pulsing)     │                                 │
│   │      Movement: Direct path    │                                 │
│   └───────────────────────────────┘                                 │
│                    ↓                                                 │
│      Panic zone expires / cleared                                    │
│                    ↓                                                 │
│           ┌─────────────────┐                                        │
│           │   NORMAL STATE  │                                        │
│           │ (Resume normal) │                                        │
│           └─────────────────┘                                        │
│                                                                       │
└────────────────────────────────────────────────────────────────────────┘


┌─ FILE STRUCTURE ──────────────────────────────────────────────────────┐
│                                                                       │
│  Frontend:                          Backend:                         │
│  src/                              backend/                          │
│  ├─ App.jsx ← MODIFIED             ├─ main.py ← MODIFIED           │
│  │   (400+ lines added)            │   (trigger-panic endpoint)     │
│  │   • Panic zone state            ├─ simulation.py ← MODIFIED     │
│  │   • Click handler               │   (trigger_panic method)       │
│  │   • New layers                  ├─ agents.py                    │
│  │   • UI panels                   ├─ routing.py                   │
│  │   • Animation loop              ├─ graph.py                     │
│  ├─ index.css                      └─ __init__.py                  │
│  ├─ main.jsx                                                        │
│  └─ components/                                                      │
│      ├─ HUDPanel.jsx                                                │
│      ├─ ControlButton.jsx                                           │
│      └─ ToggleSwitch.jsx                                            │
│                                                                       │
│  New Documentation:                                                  │
│  ├─ PANIC_ZONES_SYSTEM.md                                           │
│  ├─ FEATURE_QUICK_START.md                                          │
│  ├─ IMPLEMENTATION_SUMMARY.md                                       │
│  └─ ARCHITECTURE.md (this file)                                     │
│                                                                       │
└────────────────────────────────────────────────────────────────────────┘
```

---

## SEQUENCE DIAGRAM

```
User          Browser          Frontend         Backend          Graph
 │              │                 │                │               │
 ├─ Click Map ──→│                 │                │               │
 │              │─ onClick ────→  │                │               │
 │              │   Event        │                │               │
 │              │                 │                │               │
 │              │                 ├─ Extract       │               │
 │              │                 │  [lon,lat]     │               │
 │              │                 │                │               │
 │              │                 ├─ Create Zone   │               │
 │              │                 │  Object        │               │
 │              │                 │                │               │
 │              │                 ├─ Update State  │               │
 │              │    Render       │  panicZones    │               │
 │              │ ← Circles+Text  │  Panel         │               │
 │              │   Floating      │                │               │
 │              │                 │                │               │
 │              │                 ├─ POST Request ─→              │
 │              │                 │  /trigger-panic               │
 │              │                 │  {lon, lat}    │               │
 │              │                 │                │              Find Node
 │              │                 │                ├─ Haversine   Process
 │              │                 │                │ Distance     (140+ lines)
 │              │                 │                │               │
 │              │                 │                │  Neighbors ──→│
 │              │                 │                │  Discovery    │
 │              │                 │                │               │
 │              │                 │                │  Freeze ──────│
 │              │                 │                │  Vehicles     │
 │              │                 │                │               │
 │              │                 │                │  Apply ───────│
 │              │                 │                │  Penalties    │
 │              │                 │                │               │
 │              │                 │                │  Count ───────│
 │              │                 │                │  Emergency    │
 │              │                 │                │               │
 │              │                 │                │ ← Response    │
 │              │   Response     │ ← Response─────│  (metrics)    │
 │              │ ← JSON Metrics  │ Received       │               │
 │              │                 │                │               │
 │              │ Panel Updates   │ Update State   │               │
 │ ← See Frozen │ ← Display Info  │ selectedZone   │               │
 │   Vehicles   │ ← Show Metrics  │ update         │               │
 │              │                 │                │               │
 │              │                 ├─ Next Tick     │               │
 │              │                 ├─ POST /sim...─→│               │
 │              │                 │   step         │               │
 │              │                 │                │  Update ──────│
 │              │                 │                │  Weights      │
 │              │                 │                │  Fetch ───────│
 │              │                 │                │  Status       │
 │              │                 │                │ ← agents[]    │
 │              │   Simulation  │ ← agents[]─────│  lights{}     │
 │              │   Update        │ setAgents()    │               │
 │              │ ← Re-render     │ setLights()    │               │
 │ ← See Red    │                 │                │               │
 │   Vehicles   │                 │                │               │
 │   Moving     │                 │                │               │
 │   Through    │                 │                │               │
 │   Zone       │                 │                │               │
 │              │                 │                │               │
```

---

## COMPONENT HIERARCHY

```
App
├─ useState (panicZones, selectedPanicZone, etc.)
├─ useEffect (animation loop, simulation fetch)
│
├─ DeckGL
│  ├─ Layers
│  │  ├─ GeoJsonLayer (roads - skeleton)
│  │  ├─ PathLayer (heat - jams)
│  │  ├─ PathLayer (traffic volume - congested routes)
│  │  ├─ PathLayer (recommended routes - green)
│  │  ├─ GeoJsonLayer (panic circles) ⭐ NEW
│  │  ├─ ScatterplotLayer (vehicles) ⭐ MODIFIED
│  │  ├─ ScatterplotLayer (traffic lights) ⭐ NEW
│  │  ├─ TextLayer (panic text) ⭐ NEW
│  │  └─ TextLayer (traffic light labels) ⭐ NEW
│  │
│  ├─ Map
│  │  └─ Maplibre GL style
│  │
│  └─ onClick
│     └─ handleMapClick() ⭐ NEW
│
├─ HUDPanel (top-center)
│  └─ Status & Stats
│
├─ HUDPanel (top-right)
│  └─ Traffic Light Status ⭐ NEW
│
├─ HUDPanel (bottom-left)
│  └─ Layer Controls (+ Traffic Lights toggle) ⭐ MODIFIED
│
├─ HUDPanel (bottom-center)
│  └─ Simulation Controls
│
├─ HUDPanel (bottom-right)
│  └─ Panic Zone Management ⭐ NEW
│
├─ Floating Info Panels ⭐ NEW
│  └─ Map each floatingInfo item
│
├─ Vehicle Hover Tooltip ⭐ NEW
│  └─ Show on selectedVehicle
│
└─ Error Panel
   └─ Show errors/warnings
```

---

## PERFORMANCE CHARACTERISTICS

```
Operation                     Time Complexity      Space Complexity
─────────────────────────────────────────────────────────────────────
Handle Click                  O(1)                 O(1)
Find Nearest Node             O(n)                 O(1)
                              where n = nodes
                              ~12,000 nodes
                              
Discover Edges                O(k)                 O(k)
                              where k = neighbors
                              avg k = 4-6
                              
Freeze Vehicles               O(a)                 O(1)
                              where a = agents
                              typically 40-200
                              
Apply Penalties               O(e)                 O(e)
                              where e = affected edges
                              typically 6-15 edges
                              
Count Emergency               O(a)                 O(1)
                              where a = agents
                              typically 40-200

Total Panic Trigger           O(n + a)             O(k + e)
                              ≈ 12000 + 200
                              ≈ 12200 operations
                              Time: ~50-100ms


Rendering Frame               O(l)                 O(l)
(60 FPS)                      where l = layers
                              typically 8-10 layers
                              
Simulation Tick               O(a + e)             O(a)
(every 500ms)                 where a = agents
                              where e = edges
                              
```

---

**Architecture Version**: 2.0  
**Last Updated**: April 2, 2026  
**Status**: Production Ready ✅
