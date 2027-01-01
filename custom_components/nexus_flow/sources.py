"""Read HA entities and the local Deco coordinator without calling any device API."""

import re
from collections import defaultdict

MIK = "mikrotik_extended"
DECO = "tplink_deco"


def mac_key(value):
    v = re.sub(r"[:._ -]", "", str(value or "").lower())
    return (
        v
        if re.fullmatch("[0-9a-f]{12}", v) and v not in {"000000000000", "ffffffffffff"}
        else ""
    )


def _mik_key(r):
    # The config entry prefix survives renaming of HA entity IDs.
    uid = r.get("uid", "")
    prefix = r.get("entry", "") + "-"
    uid = uid.removeprefix(prefix)
    return uid.lower().replace("-", "_")


def unique(items):
    return items[0] if len(items) == 1 else None


def available(r):
    return bool(r) and str(r["state"]).lower() not in {
        "",
        "none",
        "unavailable",
        "unknown",
    }


def resolve(records, cfg):
    rows = []
    diagnostics = defaultdict(dict)
    mt = defaultdict(list)
    sources = {MIK: 0, DECO: 0}
    groups = set()
    hosts = {}
    clients = defaultdict(dict)
    for rec in records:
        src = rec["source"]
        r = rec
        if src in sources:
            sources[src] += 1
            r = {**rec, "a": dict(rec["a"])}
        rows.append(r)
        a = r["a"]
        if src == MIK:
            groups.add(r.get("entry", ""))
            k = _mik_key(r)
            if r["id"].startswith("device_tracker."):
                m = mac_key(
                    a.get("mac")
                    or a.get("mac_address")
                    or r.get("mac")
                    or k.removeprefix("host_")
                )
                if m:
                    r["mac"] = m
                    hosts[m] = r
            elif r["id"].startswith("sensor."):
                match = re.fullmatch(r"client_traffic_(rx|tx)_(.+)", k)
                if match:
                    m = mac_key(a.get("mac_address") or match[2])
                    if m:
                        clients[m][match[1]] = r
                else:
                    mt[k].append(r)
        elif src == DECO:
            uid = r.get("uid", "")
            if r["id"].startswith("device_tracker."):
                if not a.get("mac") and mac_key(uid):
                    a["mac"] = uid
                continue
            match = re.fullmatch(
                r"((?:[0-9a-fA-F]{2}[:-]?){5}[0-9a-fA-F]{2})_(.+)", uid
            )
            if match:
                m = mac_key(match[1])
                if m:
                    diagnostics[m][match[2]] = r
    # A per-node availability sensor is a fallback only when a tracker is missing.
    trackers = {
        mac_key(x["a"].get("mac") or x["a"].get("mac_address") or x.get("mac"))
        for x in rows
        if x["source"] == DECO and x["id"].startswith("device_tracker.")
    }
    for m, fields in diagnostics.items():
        if m not in trackers and "online" in fields:
            r = fields["online"]
            r["a"].update(mac=m, device_type="deco", device_class="connectivity")
            r["name"] = r.get("device_name") or r["name"]
    # Only the main Deco owns the active mesh-wide sensors. A tracker
    # with an explicit master flag takes precedence over this fallback.
    main_macs = {
        mac
        for mac, fields in diagnostics.items()
        if any(
            available(fields.get(k))
            for k in ("operating_mode", "total_down", "total_up")
        )
    }
    for r in rows:
        if r["source"] != DECO:
            continue
        a = r["a"]
        mac = mac_key(a.get("mac") or r.get("mac"))
        if r["id"].startswith("device_tracker.") and "online" in diagnostics.get(
            mac, {}
        ):
            # Restored trackers can temporarily lose all their attributes.
            a["device_type"] = "deco"
        if mac in main_macs and (
            r["id"].startswith("device_tracker.") or diagnostics[mac].get("online") is r
        ):
            if a.get("master") is None:
                a.update(master=True, device_type="deco")
    candidates = {}
    active = None
    if len(groups) == 1:
        for target, ks in {
            "cpu": ["system_cpu_load"],
            "memory": ["system_memory_usage"],
            "temperature": [
                "system_temperature",
                "system_cpu_temperature",
                "system_board_temperature1",
            ],
            "uptime": ["system_uptime"],
        }.items():
            for k in ks:
                if item := unique(mt[k]):
                    candidates[target] = item["id"]
                    break
        wan = unique(mt["active_wan"])
        if available(wan):
            active = str(wan["state"]).strip()
            if "," not in active and active.lower() != "none":
                slug = re.sub(r"[^a-z0-9]+", "_", active.lower()).strip("_")
                for direction, target in (("rx", "download"), ("tx", "upload")):
                    prefix = "traffic_" + direction + "_"
                    opts = [
                        r
                        for k, values in mt.items()
                        if k.startswith(prefix)
                        for r in values
                    ]
                    matches = [
                        r
                        for r in opts
                        if any(
                            str(r["a"].get(a, "")).casefold() == active.casefold()
                            for a in ("name", "default_name")
                        )
                    ]
                    item = unique(matches) if matches else unique(mt[prefix + slug])
                    if item:
                        candidates[target] = item["id"]
    mains = [
        r
        for r in rows
        if r["source"] == DECO
        and r["id"].startswith(("device_tracker.", "binary_sensor."))
        and str(r["a"].get("master")).lower() in ("true", "1")
    ]
    main = unique([r for r in mains if r.get("hive_cached")] or mains)
    if main and available(main):
        mac = mac_key(main["a"].get("mac") or main.get("mac"))
        internet = diagnostics.get(mac, {}).get("internet_online")
        if available(internet):
            candidates["internet"] = internet["id"]
    if cfg.get("intel", {}).get("auto", True):
        from .automatic import external_ping

        for field, value in external_ping(rows).items():
            candidates.setdefault(field, value)
    mappings = {**candidates, **{k: v for k, v in cfg.get("map", {}).items() if v}}
    return (
        rows,
        mappings,
        {
            "counts": sources,
            "wan": active,
            "automatic": candidates,
            "routerCount": len(groups),
            "isp": isp_details(cfg, active, mt, len(groups) == 1),
        },
        (diagnostics, hosts, clients, main),
    )


def enrich(devices, metrics, ctx, byid, mappings, metric, online, first):
    diag, hosts, clients, main = ctx
    gw = devices[0]
    if (
        not mappings.get("internet")
        and available(main)
        and online(main["state"]) == "Online"
    ):
        metrics["internet"] = online(main["a"].get("internet_online"))
        if metrics["internet"] != "Unknown":
            metrics["sources"]["automatic"]["internet"] = (
                main["id"] + " · internet_online"
            )
    if not gw["entity"] and not mappings.get("router"):
        # A reporting system sensor is positive evidence. Missing telemetry is inconclusive.
        for k in ("uptime", "cpu", "memory"):
            r = byid.get(metrics["sources"]["automatic"].get(k))
            if available(r):
                gw.update(
                    status="Online",
                    entity=r["id"],
                    model=r.get("model"),
                    last=r["last"],
                    evidence="MikroTik system telemetry",
                )
                break
    for d in devices[1:]:
        r = byid[d["id"]]
        mac = mac_key(d["mac"])
        d["provider"] = r["source"]
        if r["source"] == DECO:
            a = r["a"]
            d.update(
                uplink_source=first(a, "uplink_source"),
                reserved=first(a, "reserved_ip"),
                hardware=first(a, "hw_version"),
                radio24=first(a, "signal_band2_4"),
                radio5=first(a, "signal_band5"),
            )
            if d.get("radio24") or d.get("radio5"):
                d["signal"] = ""
            if d["role"] in ("main", "deco"):
                sensors = diag.get(mac, {})
                for source, field in [
                    ("backhaul_speed", "backhaul"),
                    ("backhaul_max_speed", "capacity"),
                    ("cpu_usage", "cpu"),
                    ("mem_usage", "memory"),
                    ("client_count", "reported_clients"),
                ]:
                    if v := metric(sensors.get(source)):
                        d[field] = v
                    elif r.get("hive_cached") and source in ("cpu_usage", "mem_usage") and a.get(source):
                        d[field] = a[source]
                    elif source == "backhaul_speed" and a.get(source) is not None:
                        d[field] = [a[source], ""]
                for source, field in [
                    ("connection_type", "link"),
                    ("ip_address", "ip"),
                ]:
                    if available(sensors.get(source)) and not d[field]:
                        d[field] = sensors[source]["state"]
                d["rates"] = [metric(sensors.get(k), True) for k in ("down", "up")]
                d["rate_source"] = "Deco node totals"
                if d["status"] == "Unknown" and "online" in sensors:
                    d["status"] = online(sensors["online"]["state"])
            elif any(d["rates"]):
                d["rate_source"] = "Deco client"
        host = hosts.get(mac)
        if host:
            a = host["a"]
            d.update(
                port=first(a, "interface"),
                router_seen=first(a, "last_seen"),
                router_status=online(host["state"]),
                router_signal=first(a, "signal_strength"),
                tx_link=first(a, "tx_rate"),
                rx_link=first(a, "rx_rate"),
            )
            if d["status"] == "Unknown" and d["role"] == "client":
                d["status"] = d["router_status"]
        if d["role"] == "client" and mac in clients:
            pair = [metric(clients[mac].get(k), True) for k in ("rx", "tx")]
            if any(pair):
                d["router_rates"] = pair
                if not any(d["rates"]):
                    d.update(rates=pair, rate_source="MikroTik client")


def live_clients(rows, integrations):
    """Read the existing Deco coordinator snapshot without polling or changing HA."""
    if not isinstance(integrations, dict):
        return
    trackers = {}
    for row in rows:
        if row["source"] == DECO and row["id"].startswith("device_tracker."):
            mac = mac_key(row["a"].get("mac")) or mac_key(row.get("uid"))
            if mac:
                trackers[row.get("entry", ""), mac] = row
    for entry, data in integrations.items():
        if not isinstance(data, dict):
            continue
        coordinator = data.get("clients")
        clients = getattr(coordinator, "data", None)
        if not getattr(coordinator, "last_update_success", False) or not isinstance(
            clients, dict
        ):
            continue
        for address, client in clients.items():
            mac = mac_key(address)
            if not mac or getattr(client, "online", None) is not True:
                continue
            row = trackers.get((entry, mac))
            if row is None:
                row = dict(
                    id=f"deco_client.{entry}_{mac}",
                    source=DECO,
                    entry=entry,
                    name=str(getattr(client, "name", None) or f"Client {mac[-4:]}"),
                    a={},
                    last=None,
                    state="unknown",
                    uid=mac,
                    virtual=True,
                )
                rows.append(row)
            a = row["a"] = dict(row["a"])
            if not available(row):
                row.update(state="home", live_fallback=True)
            a.update(mac=str(address), device_type="client")
            if getattr(client, "ambiguous_deco_macs", None):
                a.pop("deco_mac", None)
                a.pop("deco_device", None)
            elif parent := mac_key(getattr(client, "deco_mac", None)):
                a["deco_mac"] = parent
            for key in (
                "ip_address",
                "connection_type",
                "rssi",
                "signal_strength",
                "band",
                "link_speed",
                "tx_rate",
                "rx_rate",
                "connection_time",
                "ssid",
                "bssid",
                "down_kilobytes_per_s",
                "up_kilobytes_per_s",
            ):
                value = getattr(client, key, None)
                if isinstance(value, (str, float, int)):
                    a[key] = value


def wan_address(value):
    """Accept host addresses with optional interface prefix lengths."""
    from ipaddress import ip_interface

    try:
        ip = ip_interface(str(value).strip()).ip
    except ValueError:
        return ""
    if ip.is_multicast or ip.is_unspecified or ip.is_loopback or ip.is_link_local:
        return ""
    return str(ip)


def isp_details(cfg, active, mt, single):
    result = {
        "name": cfg.get("isp_name", "").strip() or "ISP",
        "ip": "",
        "source": "No unique WAN IP",
    }
    if manual := wan_address(cfg.get("wan_ip")):
        return dict(result, ip=manual, source="Manual")
    if not single or (active and "," in active):
        return result
    addresses = set()
    if active:
        for key, rows in mt.items():
            if key == "ip_address" or key.startswith("ip_address_"):
                for row in rows:
                    attrs = row["a"]
                    if (
                        available(row)
                        and str(attrs.get("interface", "")).casefold()
                        == active.casefold()
                        and str(attrs.get("disabled", "")).lower()
                        not in {"1", "true", "yes", "on"}
                    ):
                        if ip := wan_address(row["state"]):
                            addresses.add(ip)
    if len(addresses) == 1:
        return dict(result, ip=addresses.pop(), source="MikroTik interface")
    if not addresses and available(public := unique(mt["cloud_public_address"])):
        if ip := wan_address(public["state"]):
            return dict(result, ip=ip, source="MikroTik Cloud public address")
    return result
