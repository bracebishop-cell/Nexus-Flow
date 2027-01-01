"""Reconcile field-level observations without joining devices by IP or name."""

import re
from collections import defaultdict
from ipaddress import ip_address

from .sources import _mik_key, mac_key

EQUIPMENT = {
    "switch": (12, "Switch"),
    "ap": (13, "Access point"),
    "equipment": (0, "Network equipment"),
}


def address(row):
    a = row["a"]
    return mac_key(
        a.get("mac")
        or a.get("mac_address")
        or a.get("mac-address")
        or a.get("hwaddr")
        or mac_key(row.get("uid"))
        or row.get("mac")
    )


def prepare(records, cfg):
    records = list(records)
    for key, opt in cfg.get("devices", {}).items():
        if opt.get("static"):
            records.append(
                dict(
                    id=key,
                    name=opt["name"],
                    source="manual",
                    virtual=True,
                    state="unknown",
                    last=None,
                    a={"mac": opt.get("mac", ""), "ip": opt.get("ip", "")},
                )
            )
    return records


def fuse(nodes, records, hosts, devices, now, online, metric):
    bymac = defaultdict(list)
    byid = {r["id"]: r for r in records}
    traffic = defaultdict(list)
    for r in records:
        if r["source"] == "mikrotik_extended" and r["id"].startswith("sensor."):
            match = re.fullmatch(r"client_traffic_(rx|tx)_(.+)", _mik_key(r))
            if match and (key := mac_key(r["a"].get("mac_address") or match[2])):
                traffic[key].append(("down" if match[1] == "rx" else "up", r))
        if r["id"].startswith("device_tracker.") or r.get("virtual"):
            if m := address(r):
                bymac[m].append(r)
    infrastructure = {
        mac_key(d["mac"]): d["id"]
        for d in nodes
        if d["role"] != "client" and mac_key(d["mac"])
    }
    aps = {
        n["huawei_key"]: n["id"]
        for n in nodes
        if n.get("huawei_key") and n["role"] == "ap"
    }
    for n in nodes:
        opt = devices.get(n["id"], devices.get(n.get("also"), {}))
        m = mac_key(n["mac"])
        h = hosts.get(m, {})
        choices = defaultdict(list)

        def offer(field, value, priority, source, ts=None):
            if value is None or str(value).strip().lower() in (
                "",
                "unknown",
                "unavailable",
                "none" if field != "parent" else "null",
                "not_home",
            ):
                return
            ts = int(ts or 0)
            age = max(0, now - ts) if now and ts else 0
            weight = priority - min(90, age // 15)
            choices[field].append((weight, ts, source, value))

        candidates = {r["id"]: r for r in bymac.get(m, [])}
        for k in (n.get("entity"), opt.get("tracker")):
            if k and k in byid:
                candidates[k] = byid[k]
        for r in candidates.values():
            a = r["a"]
            if a.get("restored") or r["source"] in ("manual", "routeros_local"):
                continue
            src = r["id"]
            ts = r.get("reported") or r.get("last")
            status = online(r["state"])
            deco = "deco" in r["source"]
            explicit = src == opt.get("tracker")
            if n["role"] != "router" or explicit:
                offer("status", status, 95 if explicit else 88 if deco else 78, src, ts)
            if n["role"] == "client":
                label = r.get("name")
                if label and not mac_key(label) and label != a.get("ip"):
                    offer("identity", label, 85 if deco else 78, src, ts)
            if status != "Online":
                continue
            for k in ("ip_address", "ip", "address", "ip-address"):
                try:
                    ip = str(ip_address(str(a.get(k))))
                except ValueError:
                    continue
                offer("ip", ip, 92 if explicit else 82, src, ts)
                break
            offer("hostname", a.get("host_name") or a.get("hostname"), 85, src, ts)
            if n["role"] == "client":
                if (ap := aps.get(r.get("huawei_parent"))) and ap != n["id"]:
                    offer("parent", ap, 97, src, ts)
                    offer("link", "Wi-Fi", 97, src, ts)
                    offer("ssid", a.get("ssid"), 90, src, ts)
                parent = infrastructure.get(
                    mac_key(a.get("deco_mac") or a.get("ap_mac") or a.get("bssid"))
                )
                offer("parent", parent, 97 if deco else 83, src, ts)
                offer(
                    "link",
                    a.get("connection_type") or a.get("band"),
                    94 if deco else 74,
                    src,
                    ts,
                )
                offer(
                    "signal",
                    a.get("rssi") or a.get("signal_strength"),
                    90 if deco else 75,
                    src,
                    ts,
                )
                for field, key in (
                    ("down", "down_kilobytes_per_s"),
                    ("up", "up_kilobytes_per_s"),
                ):
                    offer(
                        field,
                        metric(
                            dict(state=a.get(key), a={"unit_of_measurement": "kB/s"}),
                            True,
                        ),
                        90,
                        src,
                        ts,
                    )
        if n["role"] == "client":
            for direction, r in traffic.get(m, []):
                if not r["a"].get("restored"):
                    offer(
                        direction,
                        metric(r, True),
                        85,
                        r["id"],
                        r.get("reported") or r.get("last"),
                    )
        if h:
            ts = h.get("observed")
            if h.get("online"):
                offer("status", "Online", 94, "RouterOS", ts)
            offer("ip", h.get("ip"), 90 if h.get("online") else 65, "RouterOS", ts)
            offer("hostname", h.get("hostname"), 88, "RouterOS", ts)
            if h.get("wifi"):
                offer("link", "Wi-Fi", 96, "RouterOS radio", ts)
                offer("signal", h.get("signal"), 96, "RouterOS radio", ts)
                if n["role"] == "client" and "capsman" not in h.get("sources", []):
                    offer("parent", "gateway", 96, "RouterOS radio", ts)
        for field in ("name", "ip", "mac", "link", "parent"):
            offer(field, opt.get(field), 200, "Network setup")
        evidence = {}
        for field, values in choices.items():
            values.sort(key=lambda x: x[:2], reverse=True)
            weight, ts, source, value = values[0]
            evidence[field] = dict(
                value=value,
                source=source,
                ts=ts,
                other=[(r[2], r[3], r[1]) for r in values[1:] if r[3] != value][:3],
            )
            if field == "identity":
                if not opt.get("name") and (
                    mac_key(n["name"])
                    or n["name"]
                    .lower()
                    .startswith(("network device", "unknown", "client "))
                ):
                    n["name"] = str(value)
            elif field == "parent":
                if value == "none":
                    n["parent"] = ""
                elif (
                    value in infrastructure.values()
                    or value in aps.values()
                    or value == "gateway"
                ):
                    n["parent"] = value
                if n["parent"] == value:
                    n.pop("inferred", None)
                    n["evidence"] = source
            elif field in ("down", "up"):
                n["rates"][int(field == "up")] = value
                if source.startswith("sensor."):
                    n["rate_source"] = "MikroTik client"
            elif field == "link":
                n[field] = {
                    "wired": "Ethernet",
                    "band5": "5 GHz Wi-Fi",
                    "band2_4": "2.4 GHz Wi-Fi",
                    "band6": "6 GHz Wi-Fi",
                }.get(str(value), str(value))
            else:
                n[field] = value
        n["hive"] = evidence
        if n["role"] in EQUIPMENT:
            n["asset"], n["kind"] = EQUIPMENT[n["role"]]
            n["asset"] = opt.get("asset", n["asset"])
        n["cable"] = {
            k: opt[k] for k in ("port_in", "port_out", "cable", "speed") if opt.get(k)
        }
        if opt.get("speed"):
            n["backhaul"] = [opt["speed"], "Mbps"]
