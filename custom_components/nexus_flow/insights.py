"""Bounded passive measurements and evidence-based suggestions."""

from collections import defaultdict
from statistics import median
from .health import number
from .sources import mac_key


def reading(metrics, key, unit):
    v = metrics.get(key)
    return v[0] if v and v[1] == unit else None


def observe(data, nodes, metrics, rows, now, local, effective=None):
    cfg = (effective or data["cfg"]).get("intel", {})
    store = data.setdefault("memory", {})
    lookup = {r["id"]: r for r in rows}
    byid = {n["id"]: n for n in nodes}
    out = {"findings": [], "watch": [], "new": [], "checks": []}

    def issue(n, title, detail):
        out["findings"].append([n["id"], title, detail])

    def check(label, value, weight):
        if value is not None:
            out["checks"].append([label, value, weight])

    def text(entity):
        r = lookup.get(entity)
        if not r:
            return "unavailable"
        return str(r["state"])[:70]

    def watched(role, entity):
        r = lookup.get(entity, {})
        return [
            role,
            r.get("name", entity),
            text(entity),
            r.get("a", {}).get("unit_of_measurement", ""),
            r.get("last"),
        ]

    for group in ("VPN", "Camera", "Power"):
        for entity in cfg.get(group, []):
            out["watch"].append(watched(group, entity))
    cameras = {}
    for node, entity in cfg.get("streams", {}).items():
        if node in byid and entity:
            row = watched("Camera", entity)
            row[1] = byid[node]["name"] + " · " + row[1]
            cameras[row[1]] = byid[node]
            out["watch"].append(row)
    power = [[x[1], x[2]] for x in out["watch"] if x[0] == "Power"]
    previous = store.get("power", {})
    for label, state in power:
        if label in previous and state != previous[label]:
            store.setdefault("changes", []).insert(0, [now, label, state])
    store["power"] = dict(power)
    out["changes"] = store["changes"] = store.get("changes", [])[:60]
    slot = str((local.weekday() >= 5) * 24 + local.hour)
    minute = now - store.get("sample", 0) >= 60
    day = local.date().isoformat()
    mem = store.setdefault("devices", {})
    deps = defaultdict(list)
    failures = set()
    stats = store.setdefault("days", {})
    wan = metrics["internet"]
    latency = reading(metrics, "latency", "ms")
    loss = reading(metrics, "loss", "%")
    check("Internet", None if wan == "Unknown" else int(wan == "Online"), 4)
    check("Latency", None if latency is None else int(latency <= 100), 1)
    check("Packet loss", None if loss is None else int(loss <= 2), 2)
    usage = []
    for key in ("download", "upload"):
        rate = reading(metrics, key, "Mbps")
        if cfg.get(key) and rate is not None:
            usage.append(100 * rate / cfg[key])
    out["load"] = max(usage, default=None)
    if usage and max(usage) >= 85:
        rates = [
            (sum(v[0] for v in n["flow"]["rates"] if v), n["name"])
            for n in nodes
            if n["status"] == "Online" and n["role"] == "client"
        ]
        top = max(rates, default=(0, ""))
        note = (
            f"Largest observed client is {top[1]} at {top[0]:.2f} Mbps including local traffic. "
            if top[0]
            else ""
        )
        issue(
            nodes[0],
            "WAN near capacity",
            note + "Pause large transfers to compare latency.",
        )
    if minute:
        stats.setdefault(
            day,
            dict(
                up=0,
                down=0,
                unknown=0,
                latency=[0, 0],
                loss=[0, 0],
                jitter=[0, 0],
                idle=[0, 0],
                busy=[0, 0],
            ),
        )
        d = stats[day]
        d[{"Online": "up", "Offline": "down"}.get(wan, "unknown")] += 1

        def add(k, v):
            if v is not None:
                d[k][0] += v
                d[k][1] += 1

        add("latency", latency)
        add("loss", loss)
        if latency is not None:
            if store.get("latency") is not None and now - store["sample"] < 100:
                add("jitter", abs(latency - store["latency"]))
            if usage and max(usage) >= 80:
                add("busy", latency)
            elif len(usage) == 2 and max(usage) <= 15:
                add("idle", latency)
        store["latency"] = latency
        for key in list(stats):
            if (local.date() - local.date().fromisoformat(key)).days >= 30:
                del stats[key]
    out["days"] = stats
    for k in ("busy", "idle"):
        count = sum(d[k][1] for d in stats.values())
        out[k] = (
            round(sum(d[k][0] for d in stats.values()) / count, 1)
            if count >= 5
            else None
        )
    if (
        out["busy"] is not None
        and out["idle"] is not None
        and out["busy"] - out["idle"] >= 30
    ):
        issue(
            nodes[0],
            "Possible bufferbloat",
            "Mean loaded latency exceeds idle latency by at least 30 ms. Compare with a quiet period.",
        )
    outages = store.setdefault("outages", [])
    if (
        outages
        and not outages[0]["end"]
        and (wan != "Offline" or now - store.get("last", 0) > 60)
    ):
        outages[0]["end"] = (
            now if wan == "Online" and now - store["last"] <= 60 else store["last"]
        )
        outages[0]["gap"] = outages[0]["end"] != now
    if wan == "Offline" and (not outages or outages[0]["end"]):
        outages.insert(
            0,
            dict(
                start=now,
                end=None,
                cause="Gateway unavailable"
                if nodes[0]["status"] == "Offline"
                else "Internet reachability failed",
                power=power,
                affected=sum(
                    n["status"] == "Online" and n["role"] == "client" for n in nodes
                ),
            ),
        )
    store["last"] = now
    out["outages"] = store["outages"] = [
        o for o in outages if not o["end"] or now - o["end"] < 2592000
    ][:128]
    if wan == "Offline":
        issue(
            nodes[0],
            outages[0]["cause"],
            "Check gateway power and WAN state before troubleshooting clients.",
        )
    for n in nodes:
        parent = n["parent"]
        while parent and parent in byid and n["id"] not in deps[parent]:
            deps[parent].append(n["id"])
            parent = byid[parent]["parent"]
        h = n["health"]
        if n["status"] == "Offline" or (
            h["grade"] == "Down"
            and (n["role"] != "router" or "Port down" in h["issues"])
        ):
            failures.add(n["id"])
        if n["role"] != "client" or n.get("critical"):
            check(
                n["name"],
                0
                if n["id"] in failures
                else None
                if n["status"] == "Unknown"
                else 0.5
                if h["grade"] == "Warning"
                else 1,
                3 if n["role"] == "router" else 2,
            )
        a = lookup.get(n["id"], {}).get("a", {})
        mapping = cfg.get("radio", {}).get(n["id"], {})

        def radio(k):
            return text(mapping[k]) if mapping.get(k) else a.get(k)

        signal = number(n.get("router_signal") or n.get("signal"))
        if signal is not None and not -130 <= signal < 0:
            signal = None
        util = number(radio("channel_utilization"))
        if util is not None and not 0 <= util <= 100:
            util = None
        channel = radio("channel")
        n["radio"] = [str(channel)[:50] if channel is not None else None, util, signal]
        if util is not None and util >= 75:
            issue(
                n,
                "Busy channel",
                f"{util:g}% channel use. Compare nearby channels before changing settings.",
            )
        key = mac_key(n.get("mac")) or n["id"]
        if key not in mem and len(mem) >= 1024:
            continue
        p = mem.setdefault(key, {"first": now})
        p["seen"] = now
        live = n["status"] == "Online"
        if live and n["role"] == "client" and not p.get("known"):
            if store.get("started"):
                out["new"].append(n["name"])
            p["known"] = True
        if not minute:
            continue
        hist = p.setdefault("trend", [])
        hist[:] = [x for x in hist if now - x[0] < 1800]
        if hist and now - hist[-1][0] > 120:
            hist.clear()
        hist.append(
            [
                now,
                n["parent"],
                signal if live else None,
                n["status"],
                any("new errors" in x for x in h["issues"]),
            ]
        )
        signals = [x[2] for x in hist if x[1] == n["parent"] and x[2] is not None]
        if (
            live
            and signal is not None
            and len(signals) >= 6
            and median(signals[:3]) - median(signals[-3:]) >= 10
        ):
            issue(
                n,
                "Signal deteriorating",
                "Signal fell by at least 10 dB on the same uplink. Check obstructions and placement.",
            )
        if (
            sum(x[3] == "Offline" and y[3] == "Online" for x, y in zip(hist[1:], hist))
            >= 2
            or sum(x[4] and not y[4] for x, y in zip(hist[1:], hist)) >= 2
        ):
            issue(
                n,
                "Repeated link instability",
                "Multiple disconnects or error bursts in 30 minutes. Inspect this uplink.",
            )
        if (
            live
            and n["medium"] == "Wi-Fi"
            and len(hist) >= 5
            and all(
                x[2] is not None and x[2] <= -75 and x[1] == n["parent"]
                for x in hist[-5:]
            )
        ):
            if n["role"] == "client":
                issue(
                    n,
                    "Possible sticky client",
                    "Five weak samples on one access point. Compare a closer node before reconnecting.",
                )
            else:
                issue(
                    n,
                    "Weak mesh backhaul",
                    "Move this node closer to its parent or test Ethernet backhaul.",
                )
        if not live or n["role"] != "client":
            continue
        rates = [x[0] if x else None for x in n["flow"]["rates"]]
        if not any(x is not None for x in rates):
            continue
        bucket = p.setdefault("baseline", {}).setdefault(slot, [[0, 0, 0], [0, 0, 0]])
        if (
            any(x is not None and x >= 0.1 for x in rates)
            and bucket[0][0] >= 120
            and bucket[0][1] < 0.01
            and bucket[1][1] < 0.01
        ):
            issue(
                n,
                "Activity in a quiet hour",
                "Traffic in a normally quiet time slot. Check the device history.",
            )
        for i, v in enumerate(rates):
            if v is None:
                continue
            count, avg, dev = bucket[i]
            if count >= 30 and v > max(1, avg * 3, avg + 5 * dev):
                issue(
                    n,
                    ["Unusual download", "Unusual upload"][i],
                    f"{v:g} Mbps compared with {avg:.2f} Mbps for this hour.",
                )
            alpha = 1 / min(120, count + 1)
            bucket[i] = [
                count + 1,
                round(avg + alpha * (v - avg), 4),
                round(dev + alpha * (abs(v - avg) - dev), 4),
            ]
    if minute:
        store["started"] = True
        store["sample"] = now
        for k in list(mem):
            if now - mem[k]["seen"] > 2592000:
                del mem[k]
        store["trends"] = list(out["findings"])
        frame = [
            [
                n["id"],
                n["name"],
                n["parent"],
                n["status"],
                n["medium"],
                n["health"]["grade"],
                bool(n.get("inferred")),
            ]
            for n in nodes[:256]
        ]
        frames = store.setdefault("frames", [])
        if not frames or frame != frames[-1][1] or now - frames[-1][0] >= 900:
            frames.append([now, frame])
        store["frames"] = [x for x in frames if now - x[0] < 86400][-96:]
    else:
        for item in store.get("trends", []):
            if (
                item[1]
                in (
                    "Unusual download",
                    "Unusual upload",
                    "Activity in a quiet hour",
                    "Signal deteriorating",
                    "Repeated link instability",
                    "Possible sticky client",
                    "Weak mesh backhaul",
                )
                and item[0] in byid
            ):
                out["findings"].append(item)
    out["deps"] = dict(deps)
    out["faults"] = {}
    for key in failures:
        if any(key in deps[root] for root in failures):
            continue
        out["faults"][key] = deps[key]
        if byid[key]["role"] != "client" or byid[key].get("critical"):
            issue(
                byid[key],
                "Check upstream equipment",
                f"{len(deps[key])} downstream devices may be affected.",
            )
    for n in nodes:
        if n["health"]["grade"] == "Warning":
            issue(
                n,
                " · ".join(n["health"]["issues"]),
                "Inspect the upstream link and compare other devices on the same path.",
            )
    for group, label, state, unit, last in out["watch"]:
        if group == "Camera" and (
            state in ("off", "unavailable", "unknown")
            or (
                (str(unit).lower() in ("fps", "frames/s") or "fps" in label.lower())
                and number(state) == 0
            )
        ):
            target = cameras.get(label)
            note = "Check camera availability and Frigate input."
            if target:
                parent = byid.get(target["parent"])
                note = (
                    "Camera link "
                    + target["health"]["grade"]
                    + (
                        ". Upstream "
                        + parent["name"]
                        + " · "
                        + parent["health"]["grade"]
                        if parent
                        else ""
                    )
                    + ". Check camera availability and Frigate input."
                )
            issue(target or nodes[0], label + " · check stream", note)
    weight = sum(c[2] for c in out["checks"])
    out["score"] = (
        round(100 * sum(c[1] * c[2] for c in out["checks"]) / weight)
        if weight
        else None
    )
    return out
