"""Normalise Home Assistant records without contacting any network device."""

import math
import re
from urllib.parse import urlsplit

from . import hive
from .sources import enrich, mac_key, resolve
from .traffic import calculate

SOURCES = {
    "manual",
    "huawei_router_5g",
    "nexus_data_hive",
    "routeros_local",
    "mikrotik_extended",
    "mikrotik_router",
    "mikrotik",
    "tplink_deco",
    "deco",
    "tp_link_deco",
}


def norm(v):
    return re.sub("[^a-z0-9]", "", str(v).lower())


def url_ok(url):
    try:
        u = urlsplit(url)
        return bool(
            u.scheme in {"http", "https"}
            and u.hostname
            and not u.username
            and not u.password
            and not u.netloc.endswith(":")
            and (u.port or u.port is None)
            and not re.search(r"[\s\\]", url)
        )
    except (ValueError, TypeError):
        return False


def first(a, *keys):
    return next(
        (
            str(a[k])[:160]
            for k in keys
            if a.get(k) not in (None, "", "unknown", "unavailable", "none", "None")
        ),
        "",
    )


def online(state):
    v = str(state).lower()
    if v in ("home", "on", "online", "connected", "up", "true", "reachable"):
        return "Online"
    if v in (
        "not_home",
        "off",
        "offline",
        "disconnected",
        "down",
        "false",
        "unreachable",
    ):
        return "Offline"
    return "Unknown"


def metric(rec, rate=False):
    if not rec:
        return None
    try:
        n = float(rec["state"])
        if not math.isfinite(n) or n < 0:
            return None
    except (ValueError, TypeError):
        return None
    unit = rec["a"].get("unit_of_measurement") or ""
    if rate:
        m = re.fullmatch(r"([kKMGT]?)(i?)(B|b|bit|byte|bytes)(?:/s|ps)", unit)
        if not m:
            return None
        n *= (
            (1024 if m[2] else 1000) ** (" KMGT".index(m[1].upper() or " "))
            * (8 if m[3] in ("B", "byte", "bytes") else 1)
            / 1e6
        )
        unit = "Mbps"
    return [round(n, 3), unit]


def build(records, cfg, hosts=None, now=0, tables=None, inventory=None):
    records = hive.prepare(records, cfg)
    records, mappings, report, ctx = resolve(records, cfg)
    byid = {r["id"]: r for r in records}
    overrides = cfg.get("devices", {})
    metrics = {"sources": report}
    for key in (
        "download",
        "upload",
        "latency",
        "loss",
        "cpu",
        "memory",
        "temperature",
        "uptime",
    ):
        r = byid.get(mappings.get(key))
        if r and key == "uptime":
            metrics[key] = [r["state"], r["a"].get("unit_of_measurement", "")]
        else:
            metrics[key] = metric(r, key in ("download", "upload"))
    metrics["internet"] = online(byid.get(mappings.get("internet"), {}).get("state"))
    router = byid.get(mappings.get("router"))
    if not router and not mappings.get("router"):
        router = next(
            (
                r
                for r in records
                if r["source"] in ("mikrotik", "mikrotik_router")
                and r["id"].startswith("binary_sensor.")
                and any(
                    x in r["id"]
                    for x in ("router_status", "router_connected", "router_online")
                )
            ),
            None,
        )
    router = router or {}
    gateway = {
        "id": "gateway",
        "name": "MikroTik",
        "role": "router",
        "status": online(router.get("state")),
        "entity": router.get("id", ""),
        "parent": "",
        "asset": 0,
        "url": router.get("url", ""),
        "ip": first(router.get("a", {}), "ip", "ip_address"),
        "mac": "",
        "link": "",
        "signal": "",
        "last": router.get("last", ""),
    }
    devices = [gateway]
    gateway["mac"] = overrides.get("gateway", {}).get("mac", "")
    seen = {mac_key(gateway["mac"]): gateway}
    for r in sorted(
        records,
        key=lambda x: (
            x["source"] != "manual",
            "huawei" not in x,
            not (x.get("hive_cached") and x["a"].get("device_type") == "deco"),
            "deco" not in x["source"],
            not x.get("hive_cached"),
            "huawei_parent" in x,
            x["id"] not in overrides,
            not x["id"].startswith("device_tracker."),
            x["id"],
        ),
    ):
        key = r["id"]
        if key == gateway["entity"]:
            continue
        source = r["source"]
        deco = "deco" in source
        a = r["a"]
        auto = source in SOURCES and (
            key.startswith("device_tracker.") or r.get("virtual")
        )
        # Import network-presence trackers from other vendors, excluding GPS-only devices.
        if (
            key.startswith("device_tracker.")
            and (
                a.get("source_type") == "router"
                or a.get("tracking_type") == "connection"
            )
            and hive.address(r)
        ):
            auto = True
        node = deco and a.get("device_type") != "client" and (
            any(
                k in a
                for k in (
                    "master",
                    "is_master",
                    "is_main",
                    "bssid_5g",
                    "signal_level_5g",
                    "parent_mac",
                    "deco_model",
                    "is_deco_node",
                )
            )
            or str(a.get("device_type", "")).lower() == "deco"
            or a.get("is_deco") is True
            or "deco" in str(r.get("model", "")).lower()
            and not any(k in a for k in ("deco_mac", "deco_device", "connection_type"))
        )
        if (
            not auto
            and not (
                node
                and key.startswith("binary_sensor.")
                and a.get("device_class") == "connectivity"
            )
            and key not in overrides
        ):
            continue
        mac = first(a, "mac", "mac_address", "mac-address", "hwaddr") or r.get(
            "mac", ""
        )
        ip = first(a, "ip", "ip_address", "address", "ip-address")
        mac = overrides.get(key, {}).get("mac") or mac
        ident = mac_key(mac)
        if len(ident) == 12 and ident in seen:
            d = seen[ident]
            if not d["ip"]:
                d["ip"] = ip
            if not d["url"]:
                d["url"] = r.get("url", "")
            d["also"] = key
            continue
        name = r["name"]
        if node and any(
            a.get(k) in (True, "true", "True", "1")
            for k in ("master", "is_master", "is_main")
        ):
            role = "main"
        elif node:
            role = "deco"
        else:
            role = "client"
        if role == "client" and deco:
            prefix = r.get("device_name", "")
            if prefix and name.casefold().startswith(prefix.casefold() + " "):
                name = name[len(prefix) :].strip() or name
            else:
                name = re.sub(r"^.+? Deco +(?=\S)", "", name, flags=re.I)
        hint = first(
            a,
            "parent_mac",
            "parent_deco_mac",
            "parent_deco",
            "parent_device",
            "parent",
            "upstream_mac",
            "linked_deco_mac",
            "deco_mac",
            "deco_device",
            "deco_name",
            "deco",
            "access_point",
            "ap_mac",
            "connected_to",
        )
        link = first(
            a,
            "connection_type",
            "connect_type",
            "connection",
            "band",
            "interface",
            "last_interface",
            "link_type",
        )
        link = {
            "band5": "5 GHz Wi-Fi",
            "band2_4": "2.4 GHz Wi-Fi",
            "band6": "6 GHz Wi-Fi",
            "wired": "Ethernet",
        }.get(link, link)
        signal = first(
            a,
            "signal_strength",
            "rssi",
            "signal",
            "signal_level",
            "signal_level_5g",
            "signal_band5",
            "signal_band2_4",
        )
        rates = [
            metric({"state": a.get(k), "a": {"unit_of_measurement": "kB/s"}}, True)
            for k in ("down_kilobytes_per_s", "up_kilobytes_per_s")
        ]
        icon = next(
            (
                v
                for k, v in [
                    ("camera", 8),
                    ("cam_", 8),
                    ("tablet", 6),
                    ("ipad", 6),
                    ("galaxy tab", 6),
                    ("galaxy", 3),
                    ("phone", 3),
                    ("android", 3),
                    ("tv box", 5),
                    ("tv", 4),
                    ("laptop", 2),
                    ("macbook", 2),
                    ("server", 7),
                    ("nas", 7),
                ]
                if k in name.lower()
            ),
            5,
        )
        d = {
            "id": key,
            "name": name,
            "role": role,
            "status": online(r["state"]),
            "entity": key,
            "parent": "",
            "hint": hint,
            "asset": icon,
            "ip": ip,
            "mac": mac,
            "link": link,
            "signal": signal,
            "last": r["last"],
            "url": r.get("url", ""),
        }
        d.update(
            rates=rates,
            model=first(a, "device_model") or r.get("model", ""),
            firmware=first(a, "sw_version"),
            ssid=first(a, "ssid", "interface"),
        )
        if r.get("live_fallback"):
            d["evidence"] = "Live Deco client list"
        if r.get("virtual"):
            d["entity"] = ""
        if deco and role == "client":
            d["model"] = first(a, "device_model")
        devices.append(d)
        if len(ident) == 12:
            seen[ident] = d
    for r in records:
        if "huawei" not in r:
            continue
        ap = (
            seen.get(mac_key(r["a"]["mac"])) if mac_key(r["a"]["mac"]) else None
        ) or next((x for x in devices if x["id"] == r["id"]), None)
        if ap and ap is not gateway:
            ap.update(
                huawei=r["huawei"],
                huawei_key=r["id"],
                role="ap",
                model=r["model"] or ap.get("model"),
                url=r["url"] or ap.get("url"),
                firmware=r["a"]["sw_version"],
            )
    for d in devices:
        opt = overrides.get(d["id"], overrides.get(d.get("also"), {}))
        d["name"] = opt.get("name") or d["name"]
        if d is not gateway:
            d["role"] = opt.get("role") or d["role"]
        d["asset"] = opt.get(
            "asset", 1 if d["role"] in ("main", "deco") else d["asset"]
        )
        d["url"] = opt.get("url", d["url"])
        d["critical"] = opt.get("critical", False)
        if not url_ok(d["url"]):
            d["url"] = ""
    devices = [d for d in devices if d["role"] != "ignore"]
    from .intelligence import neighbor_roles, topology

    neighbor_roles(devices, tables or {}, overrides)
    network = {d["id"]: d for d in devices if d["role"] != "client"}
    aliases = {}
    for key, d in network.items():
        for field in ("entity", "name", "mac", "ip"):
            if v := norm(d[field]):
                aliases.setdefault(v, set()).add(key)
        if d["entity"]:
            aliases.setdefault(norm(d["entity"].split(".")[-1]), set()).add(key)
    roots = {}
    for node in devices[1:]:
        if node["role"] == "main":
            roots.setdefault(byid[node["id"]].get("entry", ""), []).append(node["id"])
    for d in devices[1:]:
        p = overrides.get(d["id"], overrides.get(d.get("also"), {})).get("parent", "")
        ids = aliases.get(norm(d["hint"]), set()) - {d["id"]}
        if not ids and d["role"] == "client":
            a = byid[d["id"]]["a"]
            for field in ("deco_mac", "deco_device"):
                ids = aliases.get(norm(a.get(field, "")), set())
                if ids:
                    break
        if not p and len(ids) == 1:
            p = next(iter(ids))
        if (
            not p
            and d["role"] == "client"
            and "capsman" not in (hosts or {}).get(mac_key(d["mac"]), {}).get("sources", [])
            and byid[d["id"]]["source"] in ("mikrotik_extended", "routeros_local")
            and (
                metrics["sources"]["routerCount"] == 1
                or byid[d["id"]]["source"] == "routeros_local"
            )
        ):
            p = "gateway"
            d["evidence"] = "Logical gateway link · intermediate switches unknown"
            d["inferred"] = d["evidence"]
        if not p and d.get("huawei_key") and d["role"] == "ap":
            p = "gateway"
            d["inferred"] = "Logical gateway path · physical uplink unknown"
        if not p and d["role"] == "main":
            p = "gateway"
            d["inferred"] = "Logical gateway path · physical uplink unknown"
        if not p and d["role"] == "deco" and not d["hint"]:
            row = byid[d["id"]]
            mains = roots.get(row.get("entry", ""), [])
            if len(mains) == 1:
                p = mains[0]
                d["inferred"] = "Logical mesh path · physical uplink unknown"
            elif not mains and (
                metrics["sources"]["routerCount"] == 1
                or byid[d["id"]]["source"] == "routeros_local"
            ):
                p = "gateway"
                d["inferred"] = "Logical gateway path · main Deco unknown"
        d["parent"] = p if p in network and p != d["id"] else ""
    for d in devices:
        visited = {d["id"]}
        p = d["parent"]
        while p:
            if p in visited:
                d["parent"] = ""
                break
            visited.add(p)
            p = network[p]["parent"]
    enrich(devices, metrics, ctx, byid, mappings, metric, online, first)
    for d in devices[1:]:
        r = byid[d.get("also", d["id"])]
        d["ccq"] = r["a"].get("tx_ccq")
        host = (hosts or {}).get(mac_key(d["mac"]), {})
        if d["role"] == "client" and d["status"] == "Unknown" and host.get("online"):
            d["status"] = "Online"
        if host.get("signal") is not None:
            d["router_signal"] = host["signal"]
        if host.get("ccq") is not None:
            d["ccq"] = host["ccq"]
    hive.fuse(devices, records, hosts or {}, overrides, now, online, metric)
    topology(devices, tables or {}, hosts or {}, cfg)
    for d in devices:
        visited = {d["id"]}
        parent = d["parent"]
        while parent:
            if parent in visited or parent not in network:
                d["parent"] = ""
                d["evidence"] = "Conflicting uplink"
                break
            visited.add(parent)
            parent = network[parent]["parent"]
    from .health import interfaces

    ports, aliases = interfaces(records, tables or {})
    for n in devices:
        opt = overrides.get(n["id"], overrides.get(n.get("also"), {}))
        observed = (hosts or {}).get(mac_key(n.get("mac")), {}).get("bridge_port")
        if observed:
            n["observed_port"] = observed
        if n["role"] == "router":
            key = report.get("wan")
            port = ports.get(aliases.get(key, key), {})
            for field, direction in (("download", "rx"), ("upload", "tx")):
                if (
                    metrics[field] is None
                    and not cfg.get("map", {}).get(field)
                    and port.get(direction + "_rate")
                ):
                    metrics[field] = port[direction + "_rate"]
            continue
        # A learned bridge MAC can be several hops away. Require an explicit
        # direct cable or a dedicated interface before using aggregate rates.
        key = opt.get("health_port") or (
            opt.get("port_out")
            if opt.get("parent") == "gateway" and n["parent"] == "gateway"
            else None
        )
        name = aliases.get(key, key)
        if name in ports and n["role"] != "client":
            n["dedicated"] = name
            n["port_rates"] = [
                ports[name].get(direction + "_rate") for direction in ("tx", "rx")
            ]
    from .huawei import bridge_paths

    bridge_paths(devices, hosts or {}, overrides, now)
    if inventory:
        from .data_hive import apply_associations, recover_paths
        metrics['hiveAssociations'] = True
        apply_associations(devices, inventory, overrides)
        selected = cfg.get("map", {}).get("router") or ""
        recover_paths(devices, inventory, overrides, hosts or {},
                      selected.removeprefix("hive_router.") if selected.startswith("hive_router.") else None)
    calculate(devices, metrics, overrides, byid, metric)
    return devices, metrics
