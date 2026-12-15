"""Local SUMO backend for the compatible 3×3 CLEAR_PATH pilot."""
from __future__ import annotations

from collections import Counter
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from uuid import uuid4
from xml.etree import ElementTree as ET

from clearpath.sim.simulator import Simulator
from clearpath.sim.vehicles import Vehicle


def executable(name: str) -> str:
    suffix = ".exe" if os.name == "nt" else ""
    candidates = [Path(sys.executable).parent / f"{name}{suffix}"]
    if os.environ.get("SUMO_HOME"):
        candidates.append(Path(os.environ["SUMO_HOME"]) / "bin" / f"{name}{suffix}")
    found = shutil.which(name) or next((str(path) for path in candidates if path.is_file()), None)
    if found is None:
        raise FileNotFoundError(f"SUMO tool '{name}' not found. See docs/SUMO.md.")
    return found


def build_network(network, directory: Path) -> Path:
    """Build the team-authored grid and short, signal-controlled destination exits."""
    nodes = ET.Element("nodes")
    edges = ET.Element("edges")
    for node, data in network.graph.nodes(data=True):
        ET.SubElement(nodes, "node", id=node, x=str(data["x"]), y=str(data["y"]), type="traffic_light")
        ET.SubElement(nodes, "node", id=f"end_{node}", x=str(data["x"] + 28), y=str(data["y"] + 28))
        ET.SubElement(edges, "edge", id=f"exit_{node}", attrib={"from": node, "to": f"end_{node}"},
                      speed="11.1", numLanes="1")
    for u, v, data in network.graph.edges(data=True):
        ET.SubElement(edges, "edge", id=f"{u}__{v}", attrib={"from": u, "to": v},
                      speed=str(data["speed_limit_mps"]), numLanes=str(data["lanes"]))
    nodes_path, edges_path, net_path = (
        directory / "pilot.nod.xml", directory / "pilot.edg.xml", directory / "pilot.net.xml",
    )
    ET.ElementTree(nodes).write(nodes_path, encoding="utf-8")
    ET.ElementTree(edges).write(edges_path, encoding="utf-8")
    result = subprocess.run([
        executable("netconvert"), "--node-files", str(nodes_path), "--edge-files", str(edges_path),
        "--output-file", str(net_path), "--no-turnarounds", "true",
    ], capture_output=True, text=True, timeout=60)
    if result.returncode:
        raise RuntimeError(f"SUMO netconvert failed: {result.stderr.strip()}")
    return net_path


class SumoSimulator(Simulator):
    """Translate TraCI into the engine's grid snapshots and signal intentions.

    The inherited model supplies topology, signal timing and observation conventions.
    SUMO alone moves vehicles and determines physical trip completion.
    """

    supported_policies = frozenset({"fixed_time", "rule"})

    def __init__(self, config, demand_level="med", *, network_path=None):
        if (config.grid_rows, config.grid_cols, config.tick_seconds) != (3, 3, 1.0):
            raise ValueError("The SUMO pilot requires a 3×3 grid and one-second control ticks")
        if config.scenario or config.emergency_priority.mode != "legacy":
            raise ValueError("Use the standalone SUMO pilot scenario and legacy green-wave protocol")
        try:
            import traci
            from traci import constants
        except ImportError as exc:
            raise RuntimeError("Install optional TraCI dependencies from docs/SUMO.md") from exc
        super().__init__(config, demand_level=demand_level)
        self._workdir = TemporaryDirectory(prefix="clearpath-sumo-")
        self.connection = None
        self._pending: dict[str, tuple[tuple[str, str], str]] = {}
        self.pending_ambulances: set[str] = set()
        self.civilian_departures = 0
        self.collision_vehicle_ticks = 0
        self.teleports = 0
        self._variables = constants
        self.requested_ambulances: set[str] = set()
        self.phase_counts: Counter[str] = Counter()
        self._edge_ids = {f"{u}__{v}": (u, v) for u, v in self.network.graph.edges}
        self._last_states = {}
        self._yielding = {}
        try:
            directory = Path(self._workdir.name)
            net_path = Path(network_path).resolve() if network_path else build_network(self.network, directory)
            route_file = directory / "types.rou.xml"
            routes = ET.Element("routes")
            for name, speed, accel in (
                ("civilian", config.arterial_mps, 2.5),
                ("ambulance", config.ambulance_max_mps, config.ambulance_max_accel),
            ):
                ET.SubElement(routes, "vType", id=name, vClass="passenger", speedFactor="1",
                              maxSpeed=str(speed), accel=str(accel), sigma="0",
                              length=str(config.vehicle_length_m), minGap=str(config.avg_gap_m))
            ET.ElementTree(routes).write(route_file, encoding="utf-8")
            label = uuid4().hex
            traci.start([
                executable("sumo"), "--net-file", str(net_path), "--route-files", str(route_file),
                "--seed", str(config.seed), "--step-length", "1", "--time-to-teleport", "-1",
                "--no-step-log", "true", "--duration-log.disable", "true",
                "--collision.action", "warn",
            ], label=label, doSwitch=False, stdout=subprocess.DEVNULL, numRetries=10)
            self.connection = traci.getConnection(label)
            self.version = self.connection.getVersion()[1]
            lights = self.connection.trafficlight
            if set(lights.getIDList()) != self.signals.keys():
                raise ValueError("SUMO network traffic-light IDs must match the pilot grid")
            self._lanes = {
                lane: self.connection.lane.getLength(lane) for lane in self.connection.lane.getIDList()
                if lane.rsplit("_", 1)[0] in self._edge_ids
            }
            self._signal_axes = {}
            for node in self.signals:
                entries = lights.getControlledLinks(node)
                if any(not links or any(link[0] not in self._lanes for link in links) for links in entries):
                    raise ValueError(f"Unsupported controlled links at {node}")
                axes = [
                    {self._approach_axis(self._edge_ids[link[0].rsplit('_', 1)[0]]) for link in links}
                    for links in entries
                ]
                if any(len(group) != 1 for group in axes) or set().union(*axes) != {"NS", "EW"}:
                    raise ValueError(f"Expected separate NS and EW controlled links at {node}")
                self._signal_axes[node] = [group.pop() for group in axes]
            self._apply_signal_states()
        except BaseException:
            self.close()
            raise

    @staticmethod
    def _approach_axis(edge):
        return "NS" if edge[0].split("_")[2] == edge[1].split("_")[2] else "EW"

    def _apply_signal_states(self):
        for node, controller in self.signals.items():
            phase = controller.phase.value
            axes = self._signal_axes[node]
            # Lowercase green leaves SUMO's junction foe/yield checks enabled.
            state = "".join(
                "g" if phase == f"{axis}_GREEN" else "y" if phase == f"{axis}_YELLOW" else "r"
                for axis in axes
            )
            if state != self._last_states.get(node):
                self.connection.trafficlight.setRedYellowGreenState(node, state)
                self._last_states[node] = state
            green = {axis for axis, color in zip(axes, state) if color in "gG"}
            self.signal_safety_violations += len(green) > 1

    def _add(self, vehicle_id, nodes, kind):
        if len(nodes) < 2:
            raise ValueError("A SUMO trip needs at least one grid link")
        edges = [f"{u}__{v}" for u, v in zip(nodes, nodes[1:])]
        edges.append(f"exit_{nodes[-1]}")
        route_id = f"route_{vehicle_id}"
        self.connection.route.add(route_id, edges)
        self.connection.vehicle.add(vehicle_id, route_id, typeID=kind,
                                    depart="now", departLane="best", departSpeed="0")
        self._pending[vehicle_id] = ((nodes[0], nodes[1]), kind)

    def spawn_ambulance(self, origin_node, destination_node, route=None, *, vehicle_id=None):
        if route is None:
            import networkx as nx
            route = nx.shortest_path(self.network.graph, origin_node, destination_node, weight="free_flow_time_s")
        self._ambulance_counter += 1
        vehicle_id = vehicle_id or f"AMB_{self._ambulance_counter}"
        self._add(vehicle_id, route, "ambulance")
        self.pending_ambulances.add(vehicle_id)
        self.requested_ambulances.add(vehicle_id)
        return vehicle_id

    def update_route(self, vehicle_id, remaining_nodes):
        vehicle = self.vehicles[vehicle_id]
        if vehicle.route == remaining_nodes:
            return
        edge_id = self.connection.vehicle.getRoadID(vehicle_id)
        if edge_id not in self._edge_ids:
            return  # defer changes during an internal connector or destination exit
        if remaining_nodes and remaining_nodes[0] == vehicle.edge[0]:
            return
        nodes = [*vehicle.edge, *remaining_nodes]
        route = [f"{u}__{v}" for u, v in zip(nodes, nodes[1:])] + [f"exit_{nodes[-1]}"]
        self.connection.vehicle.setRoute(vehicle_id, route)
        super().update_route(vehicle_id, remaining_nodes)

    def step(self):
        self.current_tick += 1
        if self.closed_edges:
            raise ValueError("Physical link closure is outside the SUMO pilot")
        schedule = self.traffic_gen.arrival_schedule
        offered = self.traffic_gen.offered_paths() if schedule is None else schedule[self.current_tick - 1]
        for route in offered:
            self.traffic_gen._car_counter += 1
            self._add(f"car_{self.traffic_gen._car_counter}", route, "civilian")
        self._apply_signal_states()
        self.phase_counts.update(controller.phase.value for controller in self.signals.values())
        for vid in list(self._yielding):
            vehicle = self.vehicles.get(vid)
            if vehicle is None:
                self._yielding.pop(vid)
            elif self.current_tick >= vehicle.yield_until_t:
                self.connection.vehicle.setMaxSpeed(vid, self._yielding.pop(vid))
        self.connection.simulationStep()
        self.collision_vehicle_ticks += self.connection.simulation.getCollidingVehiclesNumber()
        self.teleports += self.connection.simulation.getStartingTeleportNumber()
        self._read_vehicles()
        for controller in self.signals.values():
            controller.step(1.0)
        self._apply_signal_states()

    def _read_vehicles(self):
        simulation = self.connection.simulation
        domain = self.connection.vehicle
        self.blocked_exits_this_tick.clear()
        self.ambulance_crossings_this_tick.clear()
        tc = self._variables
        arrivals = set(simulation.getArrivedIDList())
        for vid in simulation.getDepartedIDList():
            edge, kind = self._pending.pop(vid)
            self.vehicles[vid] = Vehicle(
                id=vid, edge=edge, kind="ambulance" if kind == "ambulance" else "car",
                offset_m=0.0, speed=0.0, lane=0, route=[],
            )
            if vid not in arrivals:
                domain.subscribe(vid, (
                    tc.VAR_ROAD_ID, tc.VAR_SPEED, tc.VAR_LANE_ID, tc.VAR_LANE_INDEX,
                    tc.VAR_LANEPOSITION, tc.VAR_ROUTE_INDEX, tc.VAR_EDGES,
                ))
            if vid in self.pending_ambulances:
                self.pending_ambulances.remove(vid)
                self.ambulance_starts[vid] = self.current_tick
            else:
                self.civilian_departures += 1
        observations = domain.getAllSubscriptionResults()
        for vid in self.vehicles.keys() - observations.keys() - arrivals:
            self.vehicles.pop(vid)
        for vid in arrivals:
            self.vehicles.pop(vid, None)
            self.completed_vehicles += 1
            if vid in self.ambulance_starts:
                self.completed_ambulances[vid] = self.current_tick
        for vid, vehicle in self.vehicles.items():
            observed = observations[vid]
            road, speed = observed[tc.VAR_ROAD_ID], observed[tc.VAR_SPEED]
            edge = self._edge_ids.get(road)
            if edge is not None:
                lane_id = observed[tc.VAR_LANE_ID]
                if vehicle.is_ambulance and edge != vehicle.edge:
                    self.ambulance_crossings_this_tick[vid] = [vehicle.edge[1]]
                vehicle.edge = edge
                vehicle.lane = observed[tc.VAR_LANE_INDEX]
                vehicle.offset_m = self.network.graph.edges[edge]["length_m"] * min(
                    1.0, observed[tc.VAR_LANEPOSITION] / self._lanes[lane_id],
                )
                remaining_edges = observed[tc.VAR_EDGES][observed[tc.VAR_ROUTE_INDEX] + 1:]
                vehicle.route = [self._edge_ids[item][1] for item in remaining_edges if item in self._edge_ids]
            else:
                # Internal junction lanes and short egress retain the last grid
                # edge at its downstream end. They are not routable grid edges.
                vehicle.offset_m = self.network.graph.edges[vehicle.edge]["length_m"]
            vehicle.speed = speed
            vehicle.is_stopped = speed < 0.1
            vehicle.wait_time += float(vehicle.is_stopped)
            if not vehicle.is_ambulance:
                self.civilian_waits[vid] = vehicle.wait_time

    def apply_yield(self, vehicle_ids, until_t):
        super().apply_yield(vehicle_ids, until_t)
        for vid in vehicle_ids:
            vehicle = self.vehicles.get(vid)
            if vehicle is None or vehicle.is_ambulance or vid in self._yielding:
                continue
            domain = self.connection.vehicle
            self._yielding[vid] = domain.getMaxSpeed(vid)
            domain.setMaxSpeed(vid, self._yielding[vid] * 0.5)

    def inject_traffic_jam(self, *args, **kwargs):
        raise NotImplementedError("Custom-simulator jam injection has no SUMO equivalent in this pilot")

    def clear_traffic_jams(self, *args, **kwargs):
        raise NotImplementedError("Custom-simulator jam removal has no SUMO equivalent in this pilot")

    def close(self):
        try:
            if self.connection is not None:
                connection, self.connection = self.connection, None
                connection.close()
        finally:
            self._workdir.cleanup()
