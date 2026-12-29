"""Derive current, reversible settings without persisting inferred selections."""

from collections import defaultdict
from ipaddress import ip_address, ip_interface
import re
from .probes import local


def private_host(hass):
    hosts = set()
    for domain in ("mikrotik_extended", "mikrotik_router", "mikrotik"):
        for e in hass.config_entries.async_entries(domain):
            value = e.options.get("host") or e.data.get("host")
            if value and local(value):
                hosts.add(value)
    return next(iter(hosts)) if len(hosts) == 1 else ""


def network_defaults(router, adapters):
    if not router or not local(router):
        return {}
    result = {"host": router, "exporter": router}
    matches = set()
    for a in adapters:
        if not a.get("enabled"):
            continue
        for item in a.get("ipv4", []):
            try:
                iface = ip_interface(f"{item['address']}/{item['network_prefix']}")
            except (KeyError, ValueError, TypeError):
                continue
            if (
                local(str(iface.ip))
                and str(iface.ip) != router
                and ip_address(router) in iface.network
            ):
                matches.add((str(iface.ip), str(iface.network)))
    if len(matches) == 1:
        result["bind"], result["networks"] = matches.pop()
    return result


def external_ping(rows):
    byhost = defaultdict(lambda: defaultdict(list))
    for r in rows:
        if r.get("source") != "ping" or r["a"].get("restored"):
            continue
        try:
            address = ip_address(r.get("ping_host"))
        except ValueError:
            continue
        if not address.is_global or address.is_multicast:
            continue
        k = r.get("ping_key")
        if r["id"].startswith("binary_sensor."):
            field = "internet"
        elif k == "round_trip_time_avg" and r["a"].get("unit_of_measurement") == "ms":
            field = "latency"
        elif k in ("loss", "packet_loss") and r["a"].get("unit_of_measurement") == "%":
            field = "loss"
        else:
            continue
        byhost[address][field].append(r["id"])
    if len(byhost) != 1:
        return {}
    return {k: v[0] for k, v in next(iter(byhost.values())).items() if len(v) == 1}


def slug(s):
    return re.sub("[^a-z0-9]+", "_", str(s or "").lower()).strip("_")


def resolve(rows, nodes, cfg):
    manual = cfg.get("intel", {})
    auto = {}
    if not manual.get("auto", True):
        return cfg, auto
    sets = defaultdict(set)
    devices = defaultdict(set)
    cameras = defaultdict(list)
    routes = defaultdict(list)
    for n in nodes:
        if n["role"] == "client":
            cameras[slug(n["name"])].append(n["id"])
    for r in rows:
        if r.get("ha_device"):
            devices[r["id"]].add(r["ha_device"])
        key = r["id"]
        if r["a"].get("restored") or not key.startswith(("sensor.", "binary_sensor.")):
            continue
        src = r["source"]
        name = key.partition(".")[2]
        if (
            src == "frigate"
            and key.startswith("sensor.")
            and name.endswith("_camera_fps")
        ):
            sets["Camera"].add(key)
            routes[name.removesuffix("_camera_fps")].append(key)
        if src in ("mikrotik_extended", "mikrotik_router", "wireguard") and re.search(
            r"(?:wireguard|ovpn|vpn|ipsec|ppp).*?(?:connected|handshake|status|active|running)",
            name,
        ):
            sets["VPN"].add(key)
        if re.search(
            r"(?:^|_)(?:grid_status|grid_connected|grid_available|inverter_mode)$", name
        ):
            sets["Power"].add(key)
        if (
            key.startswith("binary_sensor.")
            and src in ("ping", "mikrotik_extended")
            and (src == "ping" or "netwatch" in name)
        ):
            sets["targets"].add(key)
        if r.get("ha_device") and src in (
            "tplink_deco",
            "nexus_data_hive",
            "huawei_router_5g",
            "mikrotik_extended",
            "mikrotik_router",
        ):
            for k in ("channel", "channel_utilization"):
                if name.endswith("_" + k):
                    sets[(r["ha_device"], k)].add(key)
    streams = {}
    if not manual.get("Camera"):
        for label, keys in routes.items():
            ids = set(cameras[label] + cameras[label + "_camera"])
            if label and len(ids) == len(keys) == 1:
                target = next(iter(ids))
                if not manual.get("streams", {}).get(target):
                    streams[target] = keys[0]
    if streams:
        auto["streams"] = streams
    sets["Camera"].difference_update(
        [*streams.values(), *manual.get("streams", {}).values()]
    )
    for k in ("targets", "VPN", "Power", "Camera"):
        if not manual.get(k) and sets[k]:
            auto[k] = sorted(sets[k])[: 8 if k == "targets" else 32]
    radio = {}
    for n in nodes:
        if n["role"] == "client":
            continue
        ids = set().union(
            *(devices.get(n.get(ref), set()) for ref in ("entity", "id", "also"))
        )
        for k in ("channel", "channel_utilization"):
            matches = set().union(*(sets[(id_, k)] for id_ in ids))
            if len(matches) == 1 and not manual.get("radio", {}).get(n["id"], {}).get(
                k
            ):
                radio.setdefault(n["id"], {})[k] = next(iter(matches))
    if radio:
        auto["radio"] = radio
    result = {**manual, **auto}
    result["streams"] = {**manual.get("streams", {}), **streams}
    result["radio"] = {**manual.get("radio", {})}
    for id_, values in radio.items():
        result["radio"][id_] = {**result["radio"].get(id_, {}), **values}
    return dict(cfg, intel=result), auto
