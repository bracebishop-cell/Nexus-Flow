"""Calculate directional traffic on each topology edge, independently of the map."""

from collections import defaultdict, deque


def calculate(nodes, metrics, overrides, records, metric):
    children = defaultdict(list)
    lookup = {n["id"]: n for n in nodes}
    for n in nodes:
        children[n["parent"]].append(n)
    # Postorder, including detached trees. Network.build already breaks cycles.
    stack = list(children[""])
    order = []
    while stack:
        n = stack.pop()
        order.append(n)
        stack.extend(children[n["id"]])
    for n in reversed(order):
        key = n["id"]
        parent = lookup.get(n["parent"], {})
        opt = overrides.get(key, overrides.get(n.get("also"), {}))
        online = n["status"] == "Online"
        router = n["role"] == "router"
        client = n["role"] == "client"
        attached = [x for x in children[key] if x["status"] != "Offline"]
        clients = [x for x in attached if x["role"] == "client" and not x.get("logical_path")]
        branches = [x for x in attached if x["role"] != "client"]
        top = [
            x for x in clients if x["status"] == "Online" and any(x["flow"]["rates"])
        ]
        for branch in branches:
            if branch["status"] != "Offline":
                top.extend(lookup[i] for i in branch["flow"]["top"])

        def volume(x):
            return sum(v[0] for v in x["flow"]["rates"] if v)

        ranked = sorted(top, key=volume, reverse=True)
        count = sum(x["status"] == "Online" for x in clients)
        count += sum(x["flow"]["tracked"] for x in branches)
        expected = n.get("reported_clients", [None])[0]
        flow = n["flow"] = dict(
            rates=[],
            sources=[],
            top=[x["id"] for x in ranked[:3] if volume(x) > 0],
            tracked=count,
        )
        for j, field in enumerate(("down_sensor", "up_sensor")):
            value = None
            source = "Unavailable"
            if router:
                value = metrics[("download", "upload")[j]]
                if value:
                    source = "WAN sensor"
            elif (not online and (client or n["status"] == "Offline")) or parent.get(
                "status"
            ) == "Offline":
                source = (
                    "Offline"
                    if "Offline" in (n["status"], parent.get("status"))
                    else "Unknown status"
                )
            elif opt.get(field):
                value = metric(records.get(opt[field]), True)
                source = "Mapped sensor" if value else "Check sensor or unit"
            elif n.get("port_rates") and n["port_rates"][j]:
                value = n["port_rates"][j]
                source = "Router port " + n["dedicated"]
            elif client:
                value = n["rates"][j]
                source = n.get("rate_source", "Client sensor") if value else source
                if value and n.get("hive", {}).get(("down", "up")[j], {}).get(
                    "source", ""
                ).startswith("sensor."):
                    source = "MikroTik client"
                if value is None and n.get("router_rates"):
                    value = n["router_rates"][j]
                    if value:
                        source = "MikroTik client"
            else:
                # Each node's local subtotal replaces its direct clients only.
                local = n["rates"][j]
                parts = [local] if local else [x["flow"]["rates"][j] for x in clients]
                partial = not local and (expected is None or expected != len(clients))
                for x in branches:
                    parts.append(x["flow"]["rates"][j])
                    partial |= x["flow"]["sources"][j] == "Partial estimate"
                if any(parts):
                    value = [round(sum(v[0] for v in parts if v), 3), "Mbps"]
                    source = (
                        "Partial estimate" if partial or not all(parts) else "Estimated"
                    )
            flow["rates"].append(value)
            flow["sources"].append(source)
        speed = n.get("backhaul")
        if speed:
            capacity = metric(
                {"state": speed[0], "a": {"unit_of_measurement": speed[1]}}, True
            )
            known = [v[0] for v in flow["rates"] if v]
            if capacity and capacity[0] and known:
                flow["load"] = round(100 * max(known) / capacity[0], 1)


class LinkHistory:
    """Bounded, in-memory minute snapshots. Reset when the upstream path changes."""

    def __init__(self):
        self.series = {}

    def sample(self, nodes, now):
        active = {}
        for n in nodes[:256]:
            key = (n["id"], n["parent"])
            points = self.series.get(key, deque(maxlen=60))
            points.append([now, *[v[0] if v else None for v in n["flow"]["rates"]]])
            active[key] = points
        self.series = active

    def attach(self, nodes, now):
        for n in nodes:
            points = self.series.get((n["id"], n["parent"]), ())
            n["flow"]["history"] = [p for p in points if p[0] > now - 3600]
