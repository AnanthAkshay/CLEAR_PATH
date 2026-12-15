"""Traffic-only max-pressure baseline for the simulator's two-axis signals."""
from clearpath.sim.signals import SignalPhase


def select_phase(network, config, junction_id, world, current):
    """Choose the axis with greater incoming minus outgoing occupancy."""
    graph = network.graph
    spacing = config.vehicle_length_m + config.avg_gap_m

    def occupancy(edge, downstream=False):
        if downstream and edge in world.closed_edges:
            return 1.0
        return min(1.0, world.densities.get(edge, 0.0) * spacing / (1000 * graph.edges[edge]["lanes"]))

    pressure = {}
    for axis, coordinate in (("NS", "x"), ("EW", "y")):
        incoming = [edge for edge in graph.in_edges(junction_id)
                    if graph.nodes[edge[0]][coordinate] == graph.nodes[junction_id][coordinate]]
        outgoing = [edge for edge in graph.out_edges(junction_id)
                    if graph.nodes[edge[1]][coordinate] == graph.nodes[junction_id][coordinate]]
        if incoming:
            pressure[axis] = sum(map(occupancy, incoming)) - sum(occupancy(edge, downstream=True) for edge in outgoing)
    current_axis = "NS" if current == SignalPhase.NS_GREEN else "EW"
    target = max(pressure, key=pressure.get, default=current_axis)
    if target != current_axis and pressure.get(target, 0) > pressure.get(current_axis, 0) + config.pressure_hysteresis:
        return target
    return current_axis


def apply_max_pressure(sim, world, protected_junctions):
    for node, signal in sim.signals.items():
        if node in protected_junctions or signal.is_preempted:
            continue
        if signal.phase not in (SignalPhase.NS_GREEN, SignalPhase.EW_GREEN):
            continue
        if signal.time_in_phase_s < sim.config.min_green_for_cross_s:
            continue
        target = select_phase(sim.network, sim.config, node, world, signal.phase)
        signal.request_normal_phase(target)
