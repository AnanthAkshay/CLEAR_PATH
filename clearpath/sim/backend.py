"""Backend boundary shared by the engine and the optional microscopic adapter."""
from typing import Protocol

from clearpath.sim.network import RoadNetwork
from clearpath.sim.signals import SignalController
from clearpath.sim.simulator import WorldView
from clearpath.sim.traffic_gen import TrafficGenerator
from clearpath.sim.vehicles import Vehicle


class SimulationBackend(Protocol):
    network: RoadNetwork
    current_tick: int
    traffic_gen: TrafficGenerator
    vehicles: dict[str, Vehicle]
    signals: dict[str, SignalController]
    ambulance_starts: dict[str, int]
    completed_ambulances: dict[str, int]
    completed_vehicles: int
    civilian_waits: dict[str, float]
    closed_edges: set[tuple[str, str]]

    def inject_traffic_jam(self, u: str, v: str, num_vehicles: int = 8) -> list[str]: ...
    def clear_traffic_jams(self, u: str | None = None, v: str | None = None) -> int: ...
    def step(self) -> None: ...
    def close(self) -> None: ...
    def get_world_view(self) -> WorldView: ...
    def spawn_ambulance(
        self, origin_node: str, destination_node: str, route: list[str] | None = None,
        *, vehicle_id: str | None = None,
    ) -> str: ...
    def update_route(self, vehicle_id: str, remaining_nodes: list[str]) -> None: ...
    def set_signal_override(self, junction_id: str, target_phase, reason: str = "") -> None: ...
    def clear_signal_override(self, junction_id: str) -> None: ...
    def apply_yield(self, vehicle_ids: list[str], until_t: float) -> None: ...
