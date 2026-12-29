"""Bounded link telemetry and explainable diagnostics. No active discovery."""

from itertools import pairwise
from statistics import median

from .network import metric
from .sources import available


def annotate(nodes, metrics, rows, cfg, memory, now, commit, hour):
    """Return new observations even between samples without advancing history."""
    intel = metrics["intel"]
    devices = cfg.get("devices", {})
    options = cfg.get("intel", {})
    lookup = {r["id"]: r for r in rows}
    by_id = {n["id"]: n for n in nodes}
    samples = memory.setdefault("quality", {})
    wan = memory.setdefault("addresses", [])
    address = metrics["sources"].get("isp", {}).get("ip")
    if commit and address and (not wan or wan[0][1] != address):
        wan.insert(0, [now, address])
        del wan[30:]
    report = metrics["operations"] = {
        "addresses": wan,
        "incidents": [],
        "targets": [],
        "tests": [],
    }
    for key in options.get("targets", []):
        row = lookup.get(key)
        ok = available(row) and not row["a"].get("restored")
        report["targets"].append(
            [row["name"] if row else key, row["state"] if ok else "unknown"]
        )
    for row in rows:
        if (
            row.get("source") == "speedtestdotnet"
            and available(row)
            and not row["a"].get("restored")
        ):
            report["tests"].append(
                [
                    row["name"],
                    row["state"],
                    row["a"].get("unit_of_measurement", ""),
                    row.get("reported"),
                ]
            )
    hourly = memory.setdefault("wan_hours", {})
    if commit and now - memory.get("wan_ts", 0) >= 60:
        memory["wan_ts"] = now
        for key in ("latency", "loss", "download", "upload"):
            if (
                metrics.get(key)
                and metrics[key][1]
                == {"latency": "ms", "loss": "%", "download": "Mbps", "upload": "Mbps"}[
                    key
                ]
            ):
                bucket = hourly.setdefault(str(hour), {}).setdefault(key, [])
                bucket.append([now, metrics[key][0]])
                del bucket[:-180]
    report["hours"] = {}
    for slot, values in hourly.items():
        summary = {}
        for key, bucket in values.items():
            valid = [v for t, v in bucket if now - t < 2592000]
            if valid:
                summary[key] = round(median(valid), 2)
        if summary:
            report["hours"][slot] = summary
    report["baseline"] = []
    for field, limit in (("latency", 20), ("loss", 2)):
        values = [
            v for t, v in hourly.get(str(hour), {}).get(field, []) if now - t < 2592000
        ]
        if (
            len(values) >= 30
            and metrics.get(field)
            and metrics[field][1] == ("ms" if field == "latency" else "%")
        ):
            base = median(values)
            if metrics[field][0] > max(base * 2, base + limit):
                report["baseline"].append(
                    f"WAN {field} is above its normal level for this hour ({base:g} {metrics[field][1]})."
                )
    for n in nodes:
        key = n["id"]
        opt = devices.get(key, devices.get(n.get("also"), {}))
        health = n["health"]
        n["trust"] = opt.get("trust", "unknown")
        n["management"] = []
        for sid in opt.get("snmp", []):
            row = lookup.get(sid)
            if row and row["source"] == "snmp":
                n["management"].append(
                    [row["name"], row["state"], row["a"].get("unit_of_measurement", "")]
                )
        probe = n.get("probe", {})
        signal = n["radio"][2]
        load = n["flow"].get("load")
        latency, loss = probe.get("latency"), probe.get("loss")
        if n["role"] == "router":
            if metrics.get("latency") and metrics["latency"][1] == "ms":
                latency = metrics["latency"][0]
            if metrics.get("loss") and metrics["loss"][1] == "%":
                loss = metrics["loss"][0]
        util = n["radio"][1]
        port = metrics.get("ports", {}).get(health.get("port"), {})
        speed = None
        if pair := n.get("backhaul"):
            converted = metric(
                {"state": pair[0], "a": {"unit_of_measurement": pair[1]}}, True
            )
            if converted:
                speed = converted[0]
        path = [n.get("parent"), health.get("port")]
        previous = samples.get(key, {})
        if previous.get("path") != path:
            previous = {"path": path, "series": []}
        series = previous["series"]
        if commit and now - previous.get("ts", 0) >= 60:
            series.append([now, signal, latency, loss, load, speed, port.get("up")])
            series[:] = [r for r in series[-60:] if now - r[0] < 3600]
            previous["ts"] = now
            samples[key] = previous
        recent = [r for r in series if now - r[0] < 1800]
        changes = sum(
            a[6] != b[6]
            for a, b in pairwise(recent)
            if None not in (a[6], b[6]) and b[0] - a[0] < 120
        )
        jitter = [
            abs(a[2] - b[2])
            for a, b in pairwise(recent)
            if None not in (a[2], b[2]) and b[0] - a[0] < 120
        ]
        flags = []
        if changes >= 3:
            flags.append("Port flapping")
        if speed and any(x[5] and x[5] >= speed * 2 for x in recent):
            flags.append("Link speed dropped")
        for index, delta, label in (
            (1, -10, "Falling signal"),
            (2, 30, "Rising delay"),
            (3, 5, "Rising loss"),
        ):
            vals = [r[index] for r in recent[-10:] if r[index] is not None]
            if len(vals) >= 6 and (median(vals[-3:]) - median(vals[:3])) / delta >= 1:
                flags.append(label)
        if util is not None and util >= 75:
            flags.append("Busy channel")
        if flags and health["grade"] in ("Unknown", "OK"):
            health["grade"] = "Warning"
        health["issues"].extend(flags)
        evidence = sum(
            x is not None
            for x in (signal, latency, loss, load, port.get("up"), util, n.get("ccq"))
        )
        score = None
        if health["grade"] == "Down" or n["status"] == "Offline":
            score = 0
        elif evidence or health["issues"]:
            penalty = min(55, 2 * (loss or 0)) + min(
                25, max(0, (latency or 0) - 30) * 0.25
            )
            penalty += (
                min(30, max(0, -65 - (signal or 0)) * 1.5)
                + max(0, (load or 0) - 80) * 0.5
            )
            penalty += min(40, len(health["issues"]) * 10)
            score = round(max(1, 100 - penalty))
        n["quality"] = {
            "score": score,
            "signals": evidence,
            "trend": flags,
            "jitter": round(sum(jitter) / len(jitter), 1) if jitter else None,
            "path": "Inferred"
            if n.get("inferred")
            else "Assigned"
            if opt.get("parent")
            else "Reported"
            if n.get("hive", {}).get("parent")
            else "Logical"
            if n["parent"]
            else "Unknown",
            "series": [r[:5] for r in series[-30:]],
        }
    for key in list(samples):
        if now - samples[key]["ts"] > 86400 or len(samples) > 1024:
            samples.pop(key)
    for n in nodes:
        if n["role"] == "client":
            continue
        affected = [
            by_id[d]
            for d in intel["deps"].get(n["id"], [])
            if d in by_id
            and by_id[d]["health"]["grade"] in ("Warning", "Down", "Offline")
        ]
        if n["id"] in intel["faults"] or len(affected) >= 2 or n["quality"]["trend"]:
            reasons = n["health"]["issues"]
            cause = " · ".join(reasons) or (
                "Offline" if n["status"] == "Offline" else "Multiple affected paths"
            )
            advice = "Check power and the upstream cable first."
            if any("channel" in x.lower() or "signal" in x.lower() for x in reasons):
                advice = "Compare channel use and signal with nearby access points."
            elif any("error" in x.lower() or "flapping" in x.lower() for x in reasons):
                advice = "Inspect port errors and try a known-good cable."
            elif n["status"] != "Offline" and not reasons:
                advice = "Compare the affected clients with other branches before blaming this uplink."
            report["incidents"].append(
                [n["id"], cause, advice, len(affected), [d["id"] for d in affected]]
            )
    report["incidents"].sort(
        key=lambda item: (
            item[1] == "Multiple affected paths",
            -len(by_id[item[0]]["health"]["issues"]),
            -item[3],
        )
    )
    report["unknown"] = sum(
        n["role"] == "client" and n["status"] == "Online" and n["trust"] == "unknown"
        for n in nodes
    )


def changes(old, new, now):
    result = []
    for section in sorted(set(old) | set(new)):
        if old.get(section) == new.get(section):
            continue
        if section == "devices":
            before = old.get(section, {})
            after = new.get(section, {})
            for key in sorted(set(before) | set(after)):
                fields = [
                    k
                    for k in sorted(set(before.get(key, {})) | set(after.get(key, {})))
                    if before.get(key, {}).get(k) != after.get(key, {}).get(k)
                ]
                if fields:
                    result.append(
                        [
                            now,
                            after.get(key, {}).get("name") or key,
                            "Configuration · " + ", ".join(fields),
                        ]
                    )
        else:
            result.append([now, "Network", "Configuration · " + section])
    return result


def outputs(nodes, m):
    clients = [n for n in nodes if n["role"] == "client" and n["status"] == "Online"]
    intel = m["intel"]
    days = list(intel["days"].values())
    up = sum(x["up"] for x in days)
    total = up + sum(x["down"] for x in days)
    cameras = [n for n in nodes if n["asset"] in (8, 26, 27, 36)]

    def bad(n):
        return n["health"]["grade"] in ("Down", "Warning", "Offline")

    data = {
        "health": intel["score"],
        "active": sum(any(v and v[0] > 0 for v in n["flow"]["rates"]) for n in clients),
        "connected": len(clients),
        "unreviewed": m["operations"]["unknown"],
        "load": round(intel["load"], 1) if intel["load"] is not None else None,
        "uptime": round(100 * up / total, 3) if total else None,
        "weakest": min(
            (
                n["quality"]["score"]
                for n in nodes
                if n["status"] == "Online" and n["quality"]["score"] is not None
            ),
            default=None,
        ),
        "outage": m["internet"] == "Offline"
        if m["internet"] in ("Online", "Offline")
        else None,
        "degraded": any(
            bad(n) for n in nodes if n["role"] != "client" or n.get("critical")
        )
        or bool(m["operations"]["baseline"]),
        "new": bool(intel["new"]),
        "camera": any(bad(n) for n in cameras) if cameras else None,
        "dns": m["operations"].get("dns", {}).get("ms"),
        "dns_failed": m["operations"].get("dns", {}).get("failed"),
    }
    for key in ("latency", "loss", "download", "upload"):
        data[key] = (
            m[key][0]
            if m.get(key)
            and m[key][1]
            == {"latency": "ms", "loss": "%", "download": "Mbps", "upload": "Mbps"}[key]
            else None
        )
    return data
