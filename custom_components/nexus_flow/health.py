"""Link observations. Never attribute a shared port's errors to a client."""

import re
from collections import defaultdict

from .router import yes
from .sources import _mik_key, available

COUNTERS = ("rx-error", "tx-error", "rx-drop", "tx-drop")


def number(value):
    match = re.match(r"^\s*(-?\d+(?:\.\d+)?)", str(value))
    return float(match[1]) if match else None


def interfaces(records, tables):
    ports = defaultdict(dict)
    aliases = {}
    for port in tables.get("ports", []):
        name = port.get("name")
        if not name:
            continue
        for alias in (name, port.get("default-name")):
            if alias:
                aliases[alias] = name
        if "running" in port:
            ports[name]["up"] = yes(port["running"])
        ports[name]["type"] = port.get("type")
        for field, label in (
            ("rate", "speed"),
            ("full-duplex", "duplex"),
            ("poe-out-status", "PoE"),
            ("poe-out-power", "Power"),
            ("poe-out-voltage", "Voltage"),
            ("poe-out-current", "Current"),
        ):
            if field in port:
                ports[name][label] = str(port[field])[:60]
        for key in ("rx_rate", "tx_rate"):
            if key in port:
                ports[name][key] = port[key]
        for k in COUNTERS:
            if str(port.get(k)).isdigit():
                ports[name][k] = int(port[k])
    entries = {r.get("entry") for r in records if r["source"] == "mikrotik_extended"}
    if len(entries) == 1:
        for r in records:
            if (
                r["source"] != "mikrotik_extended"
                or not available(r)
                or r["a"].get("restored")
            ):
                continue
            m = re.match(
                r"^(rx_error|tx_error|rx_drop|tx_drop|interface_connection|traffic_rx|traffic_tx)_(.+)$",
                _mik_key(r),
            )
            if not m:
                continue
            a = r["a"]
            name = a.get("name") or a.get("default_name") or m[2]
            name = aliases.get(name, name)
            for alias in (m[2], name, a.get("default_name"), r["id"]):
                if alias:
                    aliases[alias] = name
            if m[1] == "interface_connection":
                ports[name].setdefault("up", yes(r["state"]))
                for field in (
                    "rate",
                    "link_rate",
                    "speed",
                    "full_duplex",
                    "full-duplex",
                ):
                    if field in a:
                        ports[name]["duplex" if "duplex" in field else "speed"] = str(
                            a[field]
                        )[:40]
            elif m[1].startswith("traffic"):
                from .network import metric

                if pair := metric(r, True):
                    ports[name].setdefault(m[1][-2:] + "_rate", pair)
                    ports[name].setdefault(m[1][-2:] + "_entity", r["id"])
            else:
                try:
                    ports[name].setdefault(m[1].replace("_", "-"), int(r["state"]))
                except (TypeError, ValueError):
                    pass
    return ports, aliases


class Health:
    def __init__(self):
        self.previous = {}
        self.recent = {}
        self.history = {}

    def assess(self, nodes, metrics, cfg, records, tables, now, commit):
        ports, aliases = interfaces(records, tables)
        if commit:
            for name, r in ports.items():
                old = self.previous.get(name, {})
                delta = [
                    max(0, r[k] - old[k]) if k in old and k in r else 0
                    for k in COUNTERS
                ]
                messages = []
                if sum(delta[:2]):
                    messages.append(f"{sum(delta[:2])} new errors")
                if sum(delta[2:]):
                    messages.append(f"{sum(delta[2:])} new drops")
                if (
                    old.get("up") is not None
                    and r.get("up") is not None
                    and r["up"] != old["up"]
                ):
                    messages.append("Port state changed")
                alerts = self.recent.setdefault(name, {})
                for message in messages:
                    alerts[message.split()[-1]] = (now, message)
                if messages:
                    self.history[name] = [
                        (now, ", ".join(messages)),
                        *self.history.get(name, []),
                    ][:12]
            self.history = {
                name: h for name, h in self.history.items() if name in ports
            }
            self.previous = ports
            self.recent = {
                k: {kind: item for kind, item in alerts.items() if now - item[0] < 300}
                for k, alerts in self.recent.items()
                if k in ports
            }
        for name, r in ports.items():
            r["history"] = self.history.get(name, [])
            r["issues"] = [msg for _, msg in self.recent.get(name, {}).values()]
            if r.get("up") is False:
                r["issues"] = ["Port down"] + r["issues"]
        metrics["ports"] = ports
        for n in nodes:
            devices = cfg.get("devices", {})
            opt = devices.get(n["id"], devices.get(n.get("also"), {}))
            refs = [
                aliases[k]
                for k in (opt.get("down_sensor"), opt.get("up_sensor"))
                if k in aliases
            ]
            if n["role"] == "router":
                key = metrics["sources"].get("wan")
                port = aliases.get(key, key)
            else:
                port = opt.get("health_port") or (
                    refs[0] if len(set(refs)) == 1 else None
                )
            port = aliases.get(port or n.get("dedicated"), port)
            r = ports.get(port, {})
            h = {"port": port, "issues": list(r.get("issues", [])), "data": []}
            if "up" in r:
                h["data"].append("Port up" if r["up"] else "Port down")
            if any(k in r for k in COUNTERS):
                h["data"].append("Error counters")
            signal = number(n.get("router_signal") or n.get("signal"))
            if signal is not None and -130 <= signal < 0:
                h["data"].append(f"{signal:g} dBm")
                if signal <= -75:
                    h["issues"].append("Weak Wi-Fi signal")
            ccq = number(n.get("ccq"))
            if ccq is not None and 0 <= ccq <= 100:
                h["data"].append(f"TX quality {ccq:g}%")
                if ccq < 60:
                    h["issues"].append("Low TX quality")
            if n["flow"].get("load", 0) >= 80:
                h["issues"].append("High estimated load")
            if n["role"] == "router":
                for key, unit, threshold, label in (
                    ("loss", "%", 2, "Packet loss"),
                    ("latency", "ms", 100, "Latency"),
                ):
                    pair = metrics.get(key)
                    if pair and pair[1] == unit:
                        h["data"].append(f"{label} {pair[0]} {unit}")
                        if pair[0] > threshold:
                            h["issues"].append("High " + label.lower())
            if (
                r.get("up") is False
                or n["role"] == "router"
                and metrics.get("internet") == "Offline"
            ):
                grade = "Down"
            elif n["status"] == "Offline":
                grade = "Offline"
            elif h["issues"]:
                grade = "Warning"
            elif h["data"]:
                grade = "OK"
            else:
                grade = "Unknown"
            h["grade"] = grade
            n["health"] = h
