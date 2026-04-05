# 🚨 PANIC ZONES - QUICK START GUIDE

## What's New? 
Your City OS now has **interactive panic zone control**. You are now a **TRAFFIC GOD**. 

---

## 🎮 HOW TO USE (3 Steps)

### Step 1: Start the System
```bash
# Terminal 1: Backend
cd backend/
python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2: Frontend
npm run dev
```

### Step 2: Run Simulation
1. Open app in browser (localhost:5173)
2. Click **"Start Simulation"** button
3. Wait for vehicles to appear (green dots = normal, red dots = emergency)

### Step 3: Click Map to Create Panic Zone
1. **Click anywhere on the digital twin map**
2. A **glowing red circle** appears at your click location
3. **All green vehicles freeze** on connected roads
4. **Emergency vehicle gets clear path**
5. Watch the **⚠️ EMERGENCY** warning appear

---

## 🎯 WHAT YOU CAN DO

### Control Traffic in Real-Time
✅ Click on intersection → triggers massive gridlock (10,000x weight penalty)  
✅ Multiple panic zones → create complex traffic patterns  
✅ Watch vehicles reroute → system adapts in real-time  
✅ Emergency vehicles get priority → red cars move freely  

### Monitor Everything
✅ **Floating panels** show panic zone details  
✅ **Traffic light status** displayed in real-time (Red/Yellow/Green)  
✅ **Hover over vehicles** to see type, ID, speed  
✅ **Heat map** shows congested areas  

### Manage Zones
✅ **Bottom-right panel** lists all active panic zones  
✅ Click zone to select  
✅ Auto-disappears after 10 seconds  
✅ Multiple simultaneous zones supported  

---

## 🚦 VEHICLE ICONS

| Icon | Size | Behavior |
|------|------|----------|
| 🟢 **GREEN DOT** | Medium (40px) | Normal vehicle - FREEZES in panic zone |
| 🔴 **RED DOT** (pulsing) | Large (70px) | Emergency vehicle - MOVES FREELY |

**Note**: Vehicles only visible when zoomed in (zoom ≥ 12)

---

## 🚦 TRAFFIC LIGHTS

- **Green circles** = 🟢 GREEN (go)
- **Red circles** = 🔴 RED (stop)
- **Yellow circles** = 🟡 YELLOW (caution)
- **Single letter** on each light (R, Y, G)

**Automatic cycling**: System cycles lights every ~8 simulation ticks (~4 seconds)

---

## 📊 WHAT HAPPENS WHEN YOU CLICK

1. **Map detects your click** ✓
2. **Nearest intersection found** (within 100-500m) ✓
3. **All connected edges weighted 10,000x** = GRIDLOCK ✓
4. **Normal vehicles freeze** (speed = 0) ✓
5. **Backend sends metrics** to frontend ✓
6. **Floating panel appears** with stats ✓
7. **Red circle drawn** on map ✓
8. **⚠️ WARNING TEXT** appears ✓

---

## 🔧 TECHNICAL SUMMARY

### What's Inside

**Frontend Enhancement (App.jsx)**:
- 300+ lines added
- Panic zone state management
- Click handler
- New visualization layers
- Floating info panels
- Traffic light rendering

**Backend Enhancement (simulation.py)**:
- `trigger_panic()` method: 140+ lines
- Graph penalty algorithm
- Distance calculations
- Vehicle freezing logic

**New Endpoint (main.py)**:
- `POST /trigger-panic` 
- Accepts: longitude, latitude
- Returns: metrics and statistics

---

## 🎮 INTERACTIVE CONTROLS

| Action | Result |
|--------|--------|
| **Click on map** | Panic zone triggered |
| **Scroll wheel** | Zoom in/out |
| **Click + drag** | Pan map |
| **Hover on vehicle** | See tooltip (ID, type, speed) |
| **Hover on traffic light** | Highlight intersection |
| **Toggle layers** | Show/hide visualization |

---

## 📈 EXAMPLE SCENARIO

```
1. Click at market intersection
   ↓
2. "Closest node: 5432, Distance: 45m"
   ↓
3. 8 edges affected, 3 vehicles frozen
   ↓
4. Emergency vehicle (red dot) approaching intersection
   ↓
5. Green vehicles part like the Red Sea
   ↓
6. Emergency vehicle zooms through unimpeded
   ↓
7. Click another zone if needed for complex routing
```

---

## 🚀 SYSTEM FEATURES

| Feature | Status |
|---------|--------|
| Vehicle icons | ✅ Sized: 40px (normal), 70px (emergency) |
| Pulsing animation | ✅ Emergency vehicles pulse ±15px |
| Map clicking | ✅ Click to trigger panic zones |
| Red circle | ✅ Glowing circle (200m radius) at click |
| Warning text | ✅ "⚠️ EMERGENCY ESCORT REQUIRED" |
| Graph penalties | ✅ 10,000x weight multiplier |
| Vehicle freezing | ✅ Normal vehicles freeze on affected edges |
| Traffic lights | ✅ Real-time visualization + state tracking |
| Floating panels | ✅ Auto-updating info boxes |
| Multi-zone support | ✅ Multiple panic zones simultaneously |

---

## 🔍 MONITORING DASHBOARD

**Top-center HUD**:
- System Status (Live/Disconnected)
- Total Vehicles Count
- Active Traffic Zones
- Average System Speed

**Bottom-left Panel**:
- Layer visibility toggles
- Enable/disable specific visualizations

**Top-right Panel**:
- Traffic light status
- Real-time state updates
- Node IDs and current light state

**Bottom-right Panel**:
- Active panic zones list
- Frozen vehicle count per zone
- Click to select zone details

**Vehicle Tooltip** (on hover):
- Vehicle type
- Vehicle ID
- Current speed

---

## 🐛 COMMON ISSUES & FIXES

| Issue | Solution |
|-------|----------|
| Vehicles too small | ✅ Already fixed! Now: 40px (normal), 70px (emergency) |
| Panic zone not appearing | Make sure zoom ≥ 12.5 |
| Vehicles not freezing | Only green vehicles freeze; check they're on affected edges |
| Backend not responding | Check `/trigger-panic` endpoint is running |
| Traffic lights not showing | Toggle "Traffic Lights" in Layer Control |

---

## 📊 API REFERENCE

### POST /trigger-panic

**Request:**
```json
{
  "longitude": 80.1275,
  "latitude": 12.9229
}
```

**Success Response (200):**
```json
{
  "status": "ok",
  "closest_node": 12345,
  "affected_edges": 8,
  "vehicles_frozen": 3,
  "emergency_vehicles_nearby": 1,
  "grid_penalty": 10000,
  "distance_to_nearest_node": 45.2
}
```

**Error Response (400):**
```json
{
  "status": "error",
  "message": "No suitable graph node found"
}
```

---

## ⚡ PERFORMANCE TIPS

- **Zoom in for details**: Vehicles only show at zoom ≥ 12
- **Disable heat map**: Turn off "Traffic Heat" for better FPS
- **Clear old zones**: Remove old panic zones if too many active
- **Reduce vehicle count**: Lower slider for smoother performance

---

## 🎓 LEARNING PATH

1. **Beginner**: Click one panic zone, watch system respond
2. **Intermediate**: Create multiple zones, observe traffic patterns
3. **Advanced**: Combine with different simulation modes (Disaster, Concert, Traffic)
4. **Expert**: Analyze route predictions and traffic light coordination

---

**Ready to be the Traffic God? Click that map! 🚨**

For full documentation, see: `PANIC_ZONES_SYSTEM.md`
