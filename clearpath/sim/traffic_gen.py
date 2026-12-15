"""Synthetic traffic generation module driven by deterministic Poisson processes.

Spawns civilian vehicles at network boundary intersections and plans origin-destination
routes across the urban grid.
"""

from __future__ import annotations

from typing import Collection, Dict, List, Optional, Tuple

import networkx as nx
import numpy as np

from clearpath.config import SimConfig
from clearpath.sim.network import RoadNetwork
from clearpath.sim.vehicles import Vehicle


class TrafficGenerator:
    """Spawns vehicles deterministically at perimeter boundary junctions.

    Attributes:
        config: Simulation parameters.
        network: RoadNetwork topological reference.
        demand_level: Traffic demand scale ('low', 'med', 'high').
        rng: Deterministic numpy random generator.
    """

    DEMAND_RATES = {
        "low": 0.04,
        "med": 0.10,
        "high": 0.20,
    }

    def __init__(
        self,
        config: SimConfig,
        network: RoadNetwork,
        demand_level: str = "med",
        rng: Optional[np.random.Generator] = None,
    ) -> None:
        """Initialize traffic generator with network and deterministic RNG."""
        self.config = config
        self.network = network
        self.demand_level = demand_level.lower()
        self.rng = rng or np.random.default_rng(config.seed)
        self._car_counter: int = 0
        self.rejected_arrivals = 0
        self.arrival_schedule = None
        self._rate_per_boundary: float = self.DEMAND_RATES.get(self.demand_level, 0.10)
        bias = config.traffic_direction_bias
        boundary = network.boundary_nodes
        self._origin_weights = {
            node: 1 + bias if network.graph.nodes[node]["x"] == 0 else 1.0 for node in boundary
        }
        self._origin_scale = len(boundary) / sum(self._origin_weights.values()) if boundary else 1.0
        x_max = max(data["x"] for _, data in network.graph.nodes(data=True))
        weights = np.asarray([
            1 + bias * data["x"] / max(x_max, 1.0) for _, data in network.graph.nodes(data=True)
        ])
        self._destination_probabilities = weights / weights.sum() if bias else None
        # Precompute static shortest paths for all (origin, destination) pairs
        try:
            self._path_cache: Dict[str, Dict[str, List[str]]] = dict(
                nx.all_pairs_dijkstra_path(self.network.graph, weight="free_flow_time_s")
            )
        except Exception:
            self._path_cache = {}

    def set_demand_level(self, level: str) -> None:
        """Update traffic arrival demand intensity ('low', 'med', 'high')."""
        self.demand_level = level.lower()
        self._rate_per_boundary = self.DEMAND_RATES.get(self.demand_level, 0.10)

    def offered_paths(self):
        """Draw one tick of routes independently of vehicle admission."""
        boundary_nodes = self.network.boundary_nodes
        all_nodes = list(self.network.graph.nodes)
        for origin in boundary_nodes:
            # Poisson arrivals at this boundary node
            arrivals = int(self.rng.poisson(self._rate_per_boundary * self._origin_weights[origin] * self._origin_scale))
            if arrivals <= 0:
                continue

            for _ in range(arrivals):
                # Pick a random destination node distinct from origin
                dest = str(self.rng.choice(all_nodes, p=self._destination_probabilities))
                if dest == origin:
                    continue

                path = self._path_cache.get(origin, {}).get(dest)
                if not path:
                    try:
                        path = nx.shortest_path(
                            self.network.graph,
                            origin,
                            dest,
                            weight="free_flow_time_s",
                        )
                    except (nx.NetworkXNoPath, nx.NodeNotFound):
                        continue

                if len(path) < 2:
                    continue

                yield tuple(path)

    def freeze_arrivals(self, ticks):
        """Draw an immutable exogenous schedule before executing any policy."""
        return tuple(tuple(self.offered_paths()) for _ in range(ticks))

    def generate_step(
        self, current_tick: int, active_vehicles: List[Vehicle],
        closed_edges: Collection[Tuple[str, str]] = (),
    ) -> List[Vehicle]:
        """Generate new vehicles arriving during the current tick at boundary nodes.

        Args:
            current_tick: Current simulation tick.
            active_vehicles: List of all currently active vehicles in the simulator.

        Returns:
            List of newly spawned Vehicle instances ready to be injected.
        """
        spawned: List[Vehicle] = []
        # Build index of minimum offset per (edge, lane) to ensure headway on spawn
        min_offset_by_lane: dict[tuple[tuple[str, str], int], float] = {}
        for v in active_vehicles:
            key = (v.edge, v.lane)
            if key not in min_offset_by_lane or v.offset_m < min_offset_by_lane[key]:
                min_offset_by_lane[key] = v.offset_m

        paths = self.offered_paths() if self.arrival_schedule is None else self.arrival_schedule[current_tick - 1]
        for path in paths:
            first_edge = (path[0], path[1])
            if first_edge in closed_edges:
                self._car_counter += 1
                self.rejected_arrivals += 1
                continue
            edge_data = self.network.graph[path[0]][path[1]]
            lanes = edge_data.get("lanes", 1)
            speed_limit = edge_data.get("speed_limit_mps", self.config.residential_mps)

            # Find a lane with sufficient headway at entrance (>= vehicle_length + 10m)
            safe_spawn_headway = self.config.vehicle_length_m + 10.0
            placed_lane: Optional[int] = None

            for lane_idx in range(lanes):
                cur_min = min_offset_by_lane.get((first_edge, lane_idx), float("inf"))
                if cur_min >= safe_spawn_headway:
                    placed_lane = lane_idx
                    # Reserve this spot so multiple cars don't spawn in same tick on same spot
                    min_offset_by_lane[(first_edge, lane_idx)] = 0.0
                    break

            self._car_counter += 1
            if placed_lane is None:
                self.rejected_arrivals += 1
                # Entry point blocked, drop arrival to preserve safety invariant
                continue

            vehicle_id = f"car_{self._car_counter}"

            car = Vehicle(
                id=vehicle_id,
                kind="car",
                edge=first_edge,
                offset_m=0.0,
                speed=speed_limit * 0.75,
                lane=placed_lane,
                route=list(path[2:]),  # Nodes remaining after path[1]
                is_stopped=False,
                wait_time=0.0,
                length_m=self.config.vehicle_length_m,
                max_speed=speed_limit,
                max_accel=2.5,
            )
            spawned.append(car)

        return spawned
