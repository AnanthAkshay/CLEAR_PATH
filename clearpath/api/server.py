"""FastAPI application providing REST endpoints for simulation control and telemetry.

Wraps the ClearPath simulation engine (Orchestrator) with a thin HTTP API so that
external clients and test suites can drive the simulation, submit emergency
preemption requests, and query live state without coupling to Python internals.
"""

from __future__ import annotations

import asyncio
import dataclasses
import hashlib
import html as html_lib
import json
import logging
import os
import re
import uuid
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field, field_validator

from clearpath.bus.messages import PreemptionRequest, Telemetry
from clearpath.config import SimConfig, load_config
from clearpath.engine.orchestrator import ClearPathEngine

logger = logging.getLogger("clearpath.api.server")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _msg_to_dict(msg: Any) -> Dict[str, Any]:
    """Serialise a Message (or any dataclass) to a plain dict.

    Always includes the canonical base fields; extra type-specific fields are
    included via ``dataclasses.asdict`` when available.
    """
    if msg is None:
        return {}
    if dataclasses.is_dataclass(msg):
        raw = dataclasses.asdict(msg)
    else:
        raw = vars(msg) if hasattr(msg, "__dict__") else {}
    # Guarantee the base fields are present.
    return {
        "id": raw.get("id", ""),
        "ts": raw.get("ts", 0.0),
        "sender": raw.get("sender", ""),
        "recipient": raw.get("recipient", ""),
        "type": raw.get("type", type(msg).__name__),
        **{k: v for k, v in raw.items() if k not in {"id", "ts", "sender", "recipient", "type"}},
    }


def _dispatch_to_dict(dispatch: Any) -> Optional[Dict[str, Any]]:
    """Convert a dispatcher result to a JSON-serialisable dict."""
    if dispatch is None:
        return None
    if isinstance(dispatch, dict):
        # Recursively serialise any nested dataclasses.
        out: Dict[str, Any] = {}
        for k, v in dispatch.items():
            if dataclasses.is_dataclass(v):
                out[k] = dataclasses.asdict(v)
            elif isinstance(v, list):
                out[k] = [
                    dataclasses.asdict(i) if dataclasses.is_dataclass(i) else i
                    for i in v
                ]
            else:
                out[k] = v
        return out
    if dataclasses.is_dataclass(dispatch):
        return dataclasses.asdict(dispatch)
    return {}


# ---------------------------------------------------------------------------
# Module-level singleton
# ---------------------------------------------------------------------------

_engine: Optional[ClearPathEngine] = None
_engine_lock: Optional[asyncio.Lock] = None


def get_engine_lock() -> asyncio.Lock:
    """Return (or lazily create) the concurrency lock for the engine."""
    global _engine_lock
    if _engine_lock is None:
        _engine_lock = asyncio.Lock()
    return _engine_lock


def get_engine() -> ClearPathEngine:
    """FastAPI dependency that returns (or lazily creates) the global engine."""
    global _engine
    if _engine is None:
        logger.info("Creating default ClearPathEngine singleton.")
        _engine = ClearPathEngine(load_config(), preemption_enabled=True)
    return _engine


def create_engine(
    config: Optional[SimConfig] = None,
    preemption_enabled: bool = True,
) -> ClearPathEngine:
    """Replace the module-level singleton with a custom engine.

    Intended for use in tests or external orchestration so callers can inject
    a pre-configured engine before the first request arrives.

    Args:
        config: Optional simulation configuration; defaults are used if None.
        preemption_enabled: Whether the engine should process preemption requests.

    Returns:
        The newly created :class:`ClearPathEngine` instance (also set globally).
    """
    global _engine, _engine_lock
    _engine = ClearPathEngine(config, preemption_enabled=preemption_enabled)
    _engine_lock = asyncio.Lock()
    return _engine


# ---------------------------------------------------------------------------
# Pydantic request models
# ---------------------------------------------------------------------------


class TelemetryBody(BaseModel):
    """Kinematic snapshot of the requesting emergency vehicle."""

    x: float = 0.0
    y: float = 0.0
    speed_mps: float = 0.0
    accel_mps2: float = 0.0
    heading_deg: float = 0.0
    edge_id: str = "j_0_0_j_0_1"
    lane: int = 0
    vehicle_id: str = "AMB_1"


class EmergencyRequestBody(BaseModel):
    """Payload for POST /emergency."""

    vehicle_id: str = Field(..., examples=["AMB_1"])
    token: str = Field(..., examples=["<hmac-token>"])
    nonce: str = Field(..., examples=["AMB_1-0"])
    incident_loc: List[float] = Field(default=[0.0, 0.0], min_length=2, max_length=2)
    severity: str = Field(default="HIGH", examples=["HIGH"])
    telemetry: TelemetryBody = Field(default_factory=TelemetryBody)


_EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class ContactRequestBody(BaseModel):
    """Payload for POST /contact."""

    name: str = Field(..., min_length=1, max_length=100)
    email: str = Field(..., min_length=3, max_length=200)
    message: str = Field(..., min_length=5, max_length=5000)
    utm_source: Optional[str] = None
    utm_medium: Optional[str] = None
    utm_campaign: Optional[str] = None
    utm_term: Optional[str] = None
    utm_content: Optional[str] = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Name cannot be blank")
        return s

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        s = v.strip()
        if not _EMAIL_REGEX.match(s):
            raise ValueError("Invalid email address format")
        return s

    @field_validator("message")
    @classmethod
    def validate_message(cls, v: str) -> str:
        s = v.strip()
        if len(s) < 5:
            raise ValueError("Message must be at least 5 characters long")
        return s


# ---------------------------------------------------------------------------
# FastAPI application
# ---------------------------------------------------------------------------

_DEFAULT_CORS_ORIGINS = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
)


def _get_cors_origins() -> List[str]:
    """Return local development origins merged with comma-separated ALLOWED_ORIGINS."""
    raw = os.environ.get("ALLOWED_ORIGINS", "")
    extra = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    seen: set[str] = set()
    origins: List[str] = []
    for origin in (*_DEFAULT_CORS_ORIGINS, *extra):
        if origin not in seen:
            seen.add(origin)
            origins.append(origin)
    return origins


app = FastAPI(
    title="ClearPath-lite API",
    description="Emergency ambulance preemption & urban traffic management system",
    version="0.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_get_cors_origins(),
    allow_origin_regex=os.environ.get("ALLOWED_ORIGIN_REGEX") or None,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=500)


# ------------------------------------------------------------------
# GET /
# ------------------------------------------------------------------


@app.get("/", summary="API service overview")
def root_overview(
    request: Request,
    engine: ClearPathEngine = Depends(get_engine),
) -> Any:
    """Return an HTML status page for browsers or JSON metadata for API clients."""
    tick = engine.current_tick
    frontend_url = os.environ.get("FRONTEND_URL", "http://localhost:3000")
    safe_frontend = html_lib.escape(frontend_url, quote=True)
    accept = request.headers.get("accept", "")
    if "text/html" in accept:
        html = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>ClearPath-lite API</title>
  <style>
    body {{ background:#0A0C0F; color:#E8E6E1; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; margin:0; padding:48px 24px; }}
    .card {{ max-width:640px; margin:0 auto; border:1px solid rgba(255,255,255,0.12); background:#11141A; padding:28px; }}
    .label {{ color:#8A8F98; font-size:11px; letter-spacing:0.16em; text-transform:uppercase; }}
    h1 {{ font-size:22px; font-weight:600; margin:10px 0 8px; }}
    p {{ color:#8A8F98; font-size:13px; line-height:1.6; }}
    .ok {{ color:#2BE38A; }}
    ul {{ list-style:none; padding:0; margin:20px 0 0; border-top:1px solid rgba(255,255,255,0.08); }}
    li {{ display:flex; justify-content:space-between; padding:10px 0; border-bottom:1px solid rgba(255,255,255,0.08); font-size:13px; }}
    a {{ color:#2BE38A; text-decoration:none; }}
    a:hover {{ text-decoration:underline; }}
  </style>
</head>
<body>
  <div class="card">
    <div class="label">ClearPath-lite / Backend Service</div>
    <h1>API is <span class="ok">running</span> (tick {tick})</h1>
    <p>This port serves the simulation REST API. Open the Next.js web interface or inspect endpoints below.</p>
    <ul>
      <li><span>Web UI Frontend</span><a href="{safe_frontend}">{safe_frontend}</a></li>
      <li><span>Interactive API Docs</span><a href="/docs">/docs</a></li>
      <li><span>Health Check</span><a href="/health">/health</a></li>
      <li><span>Live State Snapshot</span><a href="/state">/state</a></li>
      <li><span>Simulation Metrics</span><a href="/metrics">/metrics</a></li>
      <li><span>Message Bus Log</span><a href="/messages">/messages</a></li>
    </ul>
  </div>
</body>
</html>"""
        return HTMLResponse(content=html)

    return {
        "status": "ok",
        "service": "clearpath-lite",
        "version": app.version,
        "tick": tick,
        "docs": "/docs",
        "frontend": frontend_url,
        "endpoints": ["/health", "/state", "/metrics", "/messages", "/step", "/reset", "/emergency", "/contact"],
    }


# ------------------------------------------------------------------
# GET /health
# ------------------------------------------------------------------


@app.get("/health", summary="Service health check")
def health_check(
    request: Request,
    response: Response,
    engine: ClearPathEngine = Depends(get_engine),
) -> Any:
    """Return service liveness status and current simulation tick."""
    data = {
        "status": "ok",
        "service": "clearpath-lite",
        "tick": engine.current_tick,
    }
    content = json.dumps(data, sort_keys=True)
    etag = f'"{hashlib.sha256(content.encode("utf-8")).hexdigest()[:16]}"'
    response.headers["ETag"] = etag
    response.headers["Cache-Control"] = "no-cache, must-revalidate"
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={"ETag": etag, "Cache-Control": "no-cache, must-revalidate"})
    return data


# ------------------------------------------------------------------
# GET /state
# ------------------------------------------------------------------


@app.get("/state", summary="Full simulation state snapshot")
def get_state(
    fields: Optional[str] = Query(default=None, description="Comma-separated fields to include"),
    engine: ClearPathEngine = Depends(get_engine),
) -> Dict[str, Any]:
    """Return a full JSON snapshot of the current simulation world state."""
    try:
        snap = engine.snapshot()
        if fields:
            allowed_fields = {f.strip() for f in fields.split(",") if f.strip()}
            return {k: v for k, v in snap.items() if k in allowed_fields}
        return snap
    except Exception as exc:
        logger.exception("Failed to build state snapshot")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


# ------------------------------------------------------------------
# GET /metrics
# ------------------------------------------------------------------


@app.get("/inspector", summary="Live decision telemetry for a selected agent")
async def get_inspector(
    kind: Literal["junction", "vehicle", "dispatcher"] = "junction",
    identifier: str = Query(default="j_0_0", max_length=100),
) -> Dict[str, Any]:
    async with get_engine_lock():
        engine = get_engine()
        try:
            return engine.decisions.inspect(engine, kind, identifier)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail="Agent is unavailable in this run") from exc


@app.get("/evaluation", summary="Recorded research benchmark statistics")
def get_evaluation() -> Dict[str, Any]:
    root = Path(__file__).resolve().parents[2]
    directory = Path(os.environ.get("CLEARPATH_BENCHMARK_DIR", root / "experiments" / "phase05-quick"))
    try:
        rows = json.loads((directory / "summary.json").read_text(encoding="utf-8"))
        manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="No saved benchmark is configured") from exc
    except (ValueError, OSError) as exc:
        raise HTTPException(status_code=503, detail="Saved benchmark could not be read") from exc
    if not isinstance(rows, list) or not isinstance(manifest, dict):
        raise HTTPException(status_code=503, detail="Saved benchmark has an invalid format")
    return {
        "source": directory.name, "evaluation_seeds": manifest.get("eval_seeds", []),
        "rows": rows,
    }


@app.get("/metrics", summary="Aggregated simulation metrics")
def get_metrics(
    request: Request,
    response: Response,
    engine: ClearPathEngine = Depends(get_engine),
) -> Any:
    """Return aggregated performance and throughput metrics."""
    try:
        data = engine.metrics.summary()
        content = json.dumps(data, sort_keys=True, default=str)
        etag = f'"{hashlib.sha256(content.encode("utf-8")).hexdigest()[:16]}"'
        response.headers["ETag"] = etag
        response.headers["Cache-Control"] = "no-cache, must-revalidate"
        if request.headers.get("if-none-match") == etag:
            return Response(status_code=304, headers={"ETag": etag, "Cache-Control": "no-cache, must-revalidate"})
        return data
    except Exception as exc:
        logger.exception("Failed to build metrics summary")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


# ------------------------------------------------------------------
# GET /messages
# ------------------------------------------------------------------


@app.get("/messages", summary="Recent bus messages")
def get_messages(
    limit: int = Query(default=50, ge=1, le=1000, description="Maximum messages to return"),
    engine: ClearPathEngine = Depends(get_engine),
) -> List[Dict[str, Any]]:
    """Return the last *limit* messages from the simulation message bus."""
    try:
        log = engine.bus.message_log
        recent = log[-limit:] if len(log) > limit else log
        return [_msg_to_dict(m) for m in recent]
    except Exception as exc:
        logger.exception("Failed to retrieve message log")
        raise HTTPException(status_code=500, detail=str(exc)) from exc


# ------------------------------------------------------------------
# POST /step
# ------------------------------------------------------------------


@app.post("/step", summary="Advance simulation ticks")
async def step_simulation(
    n: int = Query(default=1, ge=1, le=1000, description="Number of ticks to advance"),
) -> Dict[str, Any]:
    """Advance the simulation by *n* ticks and return the new world state."""
    async with get_engine_lock():
        engine = get_engine()
        try:
            for _ in range(n):
                engine.step()
            return engine.snapshot()
        except Exception as exc:
            logger.exception("Failed to advance simulation")
            raise HTTPException(status_code=500, detail=str(exc)) from exc


# ------------------------------------------------------------------
# POST /reset
# ------------------------------------------------------------------


@app.post("/reset", summary="Reset the simulation engine")
async def reset_simulation(
    seed: Optional[int] = Query(default=None, description="Optional RNG seed override"),
    scenario: Optional[str] = Query(default=None, description="Named traffic preset or manual"),
    policy: Optional[Literal["fixed_time", "rule", "rl", "max_pressure", "emergency_max_pressure", "ppo"]] = Query(default=None),
    size: Optional[int] = Query(default=None, ge=3, le=6),
    arbitration: Optional[Literal["legacy", "adaptive"]] = Query(default=None),
) -> Dict[str, Any]:
    """Reset the simulation and optionally select the traffic preset and policy."""
    global _engine
    async with get_engine_lock():
        engine = get_engine()
        try:
            if scenario is None and policy is None and size is None and arbitration is None:
                engine.reset(seed=seed)
            else:
                updates = {"junction_policy": policy or engine.junction_policy}
                if scenario is not None:
                    updates.update(
                        scenario=None if scenario == "manual" else scenario,
                        traffic_direction_bias=0.0, bus_latency_ticks=None, bus_drop_probability=None,
                    )
                if seed is not None:
                    updates["seed"] = seed
                if size is not None:
                    updates.update(grid_rows=size, grid_cols=size)
                if arbitration is not None:
                    updates["emergency_priority"] = replace(engine.config.emergency_priority, mode=arbitration)
                config = replace(engine.config, **updates)
                engine = ClearPathEngine(
                    config, preemption_enabled=engine.preemption_requested,
                    rl_model=engine.rl_model if (policy or engine.junction_policy) == engine.junction_policy else None,
                    demand_level=engine.demand_level if engine.scenario is None else "med",
                )
                previous = _engine
                _engine = engine
                if previous is not None:
                    previous.close()
            return {"status": "reset", "seed": seed, "tick": engine.current_tick}
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Failed to reset simulation")
            raise HTTPException(status_code=500, detail=str(exc)) from exc


# ------------------------------------------------------------------
# POST /emergency
# ------------------------------------------------------------------


@app.post("/emergency", summary="Submit an emergency preemption request")
async def submit_emergency(
    body: EmergencyRequestBody,
) -> Dict[str, Any]:
    """Authenticate an emergency vehicle and compute a corridor route plan.

    Returns the security auth verdict and, when authenticated, the full
    dispatcher result including path nodes and per-junction ETAs.
    """
    async with get_engine_lock():
        engine = get_engine()
        try:
            telemetry = Telemetry(
                x=body.telemetry.x,
                y=body.telemetry.y,
                speed_mps=body.telemetry.speed_mps,
                accel_mps2=body.telemetry.accel_mps2,
                heading_deg=body.telemetry.heading_deg,
                edge_id=body.telemetry.edge_id,
                lane=body.telemetry.lane,
                vehicle_id=body.telemetry.vehicle_id,
                sender=body.vehicle_id,
                recipient="security",
            )
            request = PreemptionRequest(
                vehicle_id=body.vehicle_id,
                token=body.token,
                nonce=body.nonce,
                incident_loc=(body.incident_loc[0], body.incident_loc[1]),
                severity=body.severity,
                telemetry=telemetry,
                sender=body.vehicle_id,
                recipient="security",
            )
            result = engine.submit_emergency_request(request)
            auth = result.get("auth")
            dispatch = result.get("dispatch")
            return {
                "authenticated": result["authenticated"],
                "auth": _msg_to_dict(auth) if auth is not None else None,
                "dispatch": _dispatch_to_dict(dispatch) if dispatch is not None else None,
            }
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Failed to process emergency request for %s", body.vehicle_id)
            raise HTTPException(status_code=500, detail=str(exc)) from exc


# ------------------------------------------------------------------
# POST /contact
# ------------------------------------------------------------------

_ROOT_DIR = Path(__file__).resolve().parent.parent.parent
_CONTACT_LOG = _ROOT_DIR / "data" / "contact.jsonl"


@app.post("/contact", summary="Submit operator contact message")
async def submit_contact(body: ContactRequestBody) -> Dict[str, Any]:
    """Validate operator contact form submission and append to local log."""
    try:
        _CONTACT_LOG.parent.mkdir(parents=True, exist_ok=True)
        submission_id = str(uuid.uuid4())
        record = {
            "id": submission_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "name": body.name,
            "email": body.email,
            "message": body.message,
            "utm_source": body.utm_source,
            "utm_medium": body.utm_medium,
            "utm_campaign": body.utm_campaign,
            "utm_term": body.utm_term,
            "utm_content": body.utm_content,
        }
        with open(_CONTACT_LOG, "a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
        return {
            "status": "ok",
            "id": submission_id,
            "message": "Contact message recorded",
            "received_at": record["timestamp"],
        }
    except Exception as exc:
        logger.exception("Failed to record contact message")
        raise HTTPException(status_code=500, detail="Internal server error") from exc
