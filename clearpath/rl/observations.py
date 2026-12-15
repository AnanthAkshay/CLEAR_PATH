"""Versioned, local RL observations shared by training and inference."""
from __future__ import annotations

from typing import NamedTuple

import numpy as np


LEGACY_SCHEMA = 1
OBSERVATION_SCHEMA = 2
SCHEMA_DIMENSIONS = {LEGACY_SCHEMA: 11, OBSERVATION_SCHEMA: 36}
OBS_DIM = SCHEMA_DIMENSIONS[OBSERVATION_SCHEMA]


class AmbulanceApproach(NamedTuple):
    distance_m: float
    eta_s: float
    axis: str


def ambulance_approach(network, config, junction_id, edge, offset_m, speed_mps, remaining):
    """Estimate from current telemetry and the announced remaining route."""
    upcoming = [edge[1], *remaining]
    if junction_id not in upcoming:
        return None
    index = upcoming.index(junction_id)
    graph = network.graph
    distance = max(0.0, graph.edges[edge]["length_m"] - offset_m)
    for u, v in zip(upcoming[:index], upcoming[1:index + 1]):
        if not graph.has_edge(u, v):
            return None
        distance += graph[u][v]["length_m"]
    previous = upcoming[index - 1] if index else edge[0]
    axis = "NS" if previous.split("_")[2] == junction_id.split("_")[2] else "EW"
    return AmbulanceApproach(distance, distance / max(speed_mps, config.min_speed_mps), axis)


def _fraction(value, scale):
    return min(1.0, max(0.0, value / scale))


def _phase(name):
    return (
        float(name == "NS_GREEN"),
        float(name == "EW_GREEN"),
        float(name in {"NS_YELLOW", "EW_YELLOW", "ALL_RED_TO_NS", "ALL_RED_TO_EW"}),
    )


def encode_observation(network, config, junction_id, world, ambulance=None, *, include_neighbors=True):
    """Encode the local signal and a one-hop snapshot in fixed N/S/E/W order."""
    graph = network.graph
    _, row, col = junction_id.split("_")
    row, col = int(row), int(col)
    spacing = config.vehicle_length_m + config.avg_gap_m
    elapsed = getattr(world, "signal_elapsed_s", {}).get(junction_id, 0.0)
    features = [
        *_phase(world.signals.get(junction_id)),
        _fraction(elapsed, max(config.max_preemption_hold_s, 1.0)),
        float(ambulance is not None),
        _fraction(ambulance.distance_m, 4 * config.block_length_m) if ambulance else 0.0,
        _fraction(ambulance.eta_s, max(config.window_s, 1.0)) if ambulance else 0.0,
    ]

    def capacity(edge):
        data = graph.edges[edge]
        return max(1.0, data["length_m"] * data.get("lanes", 1) / spacing)

    def density(edge):
        data = graph.edges[edge]
        occupied = world.densities.get(edge, 0.0) * max(0.01, data["length_m"] / 1000)
        return _fraction(occupied, capacity(edge))

    context = []
    clearance_s = 0.0
    for r, c in ((row + 1, col), (row - 1, col), (row, col + 1), (row, col - 1)):
        neighbour = f"j_{r}_{c}"
        incoming = (neighbour, junction_id)
        outgoing = (junction_id, neighbour)
        has_in = graph.has_edge(*incoming)
        has_out = graph.has_edge(*outgoing)
        if has_in:
            edge = graph.edges[incoming]
            discharge_headway_s = 2.0
            clearance_s = max(
                clearance_s, world.queues.get(incoming, 0) * discharge_headway_s / edge.get("lanes", 1),
            )
        neighbour_edges = list(graph.in_edges(neighbour)) if has_out and include_neighbors else []
        queue = sum(world.queues.get(edge, 0) for edge in neighbour_edges)
        queue_capacity = sum(capacity(edge) for edge in neighbour_edges)
        downstream_capacity = capacity(outgoing) if has_out else 0.0
        context.extend((
            density(incoming) if has_in else 0.0,
            density(outgoing) if has_out else 0.0,
            downstream_capacity / (downstream_capacity + 32.0),
            *_phase(world.signals.get(neighbour) if has_out and include_neighbors else None),
            _fraction(queue, queue_capacity) if queue_capacity else 0.0,
        ))
    features.append(_fraction(clearance_s, max(config.max_preemption_hold_s, 1.0)))
    return np.asarray(features + context, dtype=np.float32)
