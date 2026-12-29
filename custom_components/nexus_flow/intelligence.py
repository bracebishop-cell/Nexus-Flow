"""Passive network observations, optional external checks and offline geography."""

import asyncio
from collections import Counter, defaultdict
from statistics import median

from .profiles import classify
from .sources import mac_key


def locate(path, addresses):
    """Run only on an executor thread. Never send addresses to a web service."""
    if not path.is_file():
        return {}, "Add GeoLite2-City.mmdb to your Home Assistant config directory"
    import maxminddb
    from maxminddb.errors import InvalidDatabaseError

    result = {}
    try:
        with maxminddb.open_database(str(path)) as reader:
            for ip in addresses:
                row = reader.get(ip) or {}
                country = row.get("country", {}).get("iso_code")
                location = row.get("location", {})
                if country and "latitude" in location and "longitude" in location:
                    result[ip] = (
                        country,
                        round(location["latitude"], 1),
                        round(location["longitude"], 1),
                    )
    except (OSError, ValueError, TypeError, InvalidDatabaseError, AttributeError):
        return {}, "Cannot read city database"
    return result, "Offline city lookup · approximate"


async def watchdog():
    async def probe(name, ip):
        loop = asyncio.get_running_loop()
        start = loop.time()
        try:
            async with asyncio.timeout(4):
                _, writer = await asyncio.open_connection(ip, 443)
                writer.close()
                return [name, round((loop.time() - start) * 1000, 1)]
        except (OSError, TimeoutError):
            return [name, None]

    return await asyncio.gather(
        probe("Cloudflare", "1.1.1.1"),
        probe("Google", "8.8.8.8"),
        probe("Quad9", "9.9.9.9"),
    )


def neighbor_roles(nodes, tables, overrides):
    """Promote only unambiguous product signatures on RouterOS observations."""
    import re

    bymac = defaultdict(list)
    for r in tables.get("neighbors", []):
        if mac := mac_key(r.get("mac-address")):
            bymac[mac].append(r)
    for n in nodes[1:]:
        rows = bymac.get(mac_key(n.get("mac")), [])
        if (
            len(rows) != 1
            or n["role"] != "client"
            or overrides.get(n["id"], {}).get("role")
        ):
            continue
        r = rows[0]
        model = " ".join(str(r.get(k) or "") for k in ("platform", "board"))
        if re.search(r"\b(?:CRS|CSS|TL-SG|USW)[- ]?\d|\bswitch\b", model, re.I):
            n["role"] = "switch"
        elif re.search(r"\b(?:EAP|UAP|cAP)[- ]?\d|access point|unifi ap", model, re.I):
            n["role"] = "ap"


def topology(nodes, tables, hosts, cfg):
    """Use unambiguous neighbour matches. Never infer a cable from a shared MAC table."""
    seen = defaultdict(list)
    ports = {
        x["name"]
        for x in tables.get("ports", [])
        if x.get("name") and x.get("type") == "ether"
    }
    sightings = Counter()
    for r in tables.get("neighbors", []):
        mac = mac_key(r.get("mac-address"))
        if mac:
            seen[mac].append(r)
            if "lldp" in str(r.get("discovered-by", "")).lower():
                sightings.update(
                    ports.intersection(
                        x.strip() for x in str(r.get("interface", "")).split(",")
                    )
                )
    for n in nodes[1:]:
        mac = mac_key(n.get("mac"))
        rows = seen.get(mac, [])
        if len(rows) != 1:
            continue
        row = rows[0]
        interface = str(row.get("interface") or "")
        n["neighbor"] = {
            k: str(row.get(k) or "")[:90]
            for k in (
                "identity",
                "platform",
                "board",
                "discovered-by",
                "interface-name",
                "interface",
            )
        }
        if not n.get("model"):
            n["model"] = n["neighbor"]["board"]
        opt = cfg.get("devices", {}).get(n["id"], {})
        match = ports.intersection(x.strip() for x in interface.split(","))
        if len(match) != 1 or "lldp" not in n["neighbor"]["discovered-by"].lower():
            continue
        port = match.pop()
        learned = hosts.get(mac, {}).get("bridge_port")
        if sightings[port] != 1 or (learned is not None and learned != port):
            continue
        n["neighbor_port"] = port
        if (
            opt.get("parent")
            or n["parent"] not in ("", "gateway")
            or n.get("hive", {}).get("parent")
        ):
            continue
        if not n.get("link"):
            n["link"] = "Ethernet"
        n["parent"] = "gateway"
        n["inferred"] = "LLDP neighbour · " + port
        n["evidence"] = n["inferred"]


def fingerprint(n):
    proof = []
    votes = Counter()
    peer = n.get("neighbor", {})
    for label, text, weight in [
        ("Product", n.get("model"), 6),
        ("SNMP", n.get("observations", {}).get("SNMP Description"), 5),
        ("Neighbour", peer.get("identity"), 4),
        ("DHCP", n.get("hostname"), 3),
        ("Name", n["name"], 2),
        ("Service", " ".join(n.get("services", [])), 4),
    ]:
        if not text:
            continue
        kind, index = classify(text)
        proof.append([label, str(text)[:90], kind if kind != "Unclassified" else ""])
        if kind != "Unclassified":
            votes[(kind, index)] += weight
    if n.get("vendor"):
        proof.append(["Manufacturer", n["vendor"], ""])
    for protocol, kind, index in [
        ("RTSP video", "Camera", 8),
        ("MQTT", "Smart home", 11),
        ("Possible gaming", "Console", 9),
    ]:
        if protocol in n.get("protocols", []):
            votes[(kind, index)] += 1
            proof.append(["Traffic hint", protocol, kind])
    n["fingerprint"] = proof
    if n["role"] != "client" or n.get("confidence") in ("Manual", "High"):
        return
    ranked = votes.most_common()
    if (
        ranked
        and ranked[0][1] >= 4
        and (len(ranked) == 1 or ranked[0][1] > ranked[1][1])
    ):
        (kind, index), _ = ranked[0]
        n.update(
            kind=kind,
            asset=index,
            confidence="Likely",
            model_reason=" · ".join(r[0] for r in proof if r[2] == kind),
        )


def analyze(nodes, m, cfg, mem, now, commit, checks, rows=()):
    opts = cfg.get("intel", {})
    out = m["analysis"] = {"checks": checks, "alerts": [], "sla": [], "saturation": []}
    if checks:
        good = sum(row[1] is not None for row in checks)
        out["reach"] = (
            "Reachable" if good == len(checks) else "Partial" if good else "Unreachable"
        )
        if not good and nodes[0]["status"] == "Offline":
            out["reach"] = "Gateway offline"
        if good and m["operations"].get("dns", {}).get("failed"):
            out["reach"] = "Reachable · DNS failed"
    export = m["exports"]
    ips = Counter(n["ip"] for n in nodes if n.get("ip") and n["status"] == "Online")
    byip = {
        n["ip"]: n
        for n in nodes
        if n.get("ip") and n["status"] == "Online" and ips[n["ip"]] == 1
    }
    traffic = defaultdict(Counter)
    for a, b, label, size in export.get("pairs", []):
        if b.startswith("@"):
            traffic[a]["upload"] += size
            traffic[a][label] += size
        if a.startswith("@"):
            traffic[b]["download"] += size
    history = mem.setdefault("observations", {})
    for n in nodes:
        fingerprint(n)
        specialize(n)
        if n["role"] != "client":
            continue
        key = mac_key(n.get("mac")) or n["id"]
        if key not in history and len(history) >= 1024:
            continue
        h = history.setdefault(key, {"moves": [], "samples": []})
        if commit:
            h["seen"] = now
            parent = n.get("parent")
            if (
                parent
                and n["medium"] == "Wi-Fi"
                and n["status"] == "Online"
                and not n.get("inferred")
                and not cfg.get("devices", {}).get(n["id"], {}).get("parent")
            ):
                if h.get("ap") and h["ap"] != parent and now - h["last"] < 300:
                    h["moves"].insert(0, [now, h["ap"], parent, n["radio"][2]])
                    del h["moves"][40:]
                h["ap"], h["last"] = parent, now
            else:
                h.pop("ap", None)
        n["roams"] = h["moves"]
        if byip.get(n.get("ip")) is not n:
            continue
        rates = traffic[n["ip"]]
        n["external"] = [rates["download"], rates["upload"]]
        if n["asset"] not in (8, 11, 25, 26, 27, 29, 35, 36, 39):
            continue
        samples = h["samples"]
        if not samples or now - samples[-1][0] >= 300:
            if (
                commit
                and export.get("state") == "Receiving"
                and not export.get("partial")
            ):
                labels = [k for k in rates if k not in ("download", "upload")]
                samples.append([now, rates["upload"], labels])
                del samples[:-288]
        previous = [x for x in samples if 300 <= now - x[0] <= 86400]
        n["learned"] = len(previous)
        if (
            len(previous) < 12
            or export.get("partial")
            or export.get("state") != "Receiving"
        ):
            continue
        typical = median(x[1] for x in previous)
        unusual = (
            set(rates) - {"download", "upload"} - {k for x in previous for k in x[2]}
        )
        if rates["upload"] > max(5000000, typical * 4):
            out["alerts"].append(
                [
                    n["id"],
                    "Unusual external upload",
                    f"{rates['upload'] / 1e6:.1f} MB vs {typical / 1e6:.1f} MB typical",
                ]
            )
        for label in sorted(unusual):
            if rates[label] >= 100000:
                out["alerts"].append([n["id"], "New outbound traffic class", label])
    if commit:
        for key in list(history):
            if now - history[key].get("seen", 0) > 604800:
                del history[key]
    days = list(m["intel"]["days"].values())
    up = sum(x["up"] for x in days)
    known = up + sum(x["down"] for x in days)
    out["sla"].append(
        [
            "Uptime",
            100 * up / known if known else None,
            opts.get("uptime_goal", 99.9),
            "%",
            known,
        ]
    )
    speed = mem.setdefault("speed_samples", {})
    if speed.get("source") != opts.get("speed_entity"):
        speed = {"source": opts.get("speed_entity")}
        if commit:
            mem["speed_samples"] = speed
    for key in ("download", "upload"):
        plan = opts.get(key)
        if not plan:
            continue
        items = speed.setdefault(key, [])
        sid = opts.get("speed_entity")
        if sid and commit:
            entry = next(
                (
                    r.get("entry")
                    for r in rows
                    if r["id"] == sid and r.get("source") == "speedtestdotnet"
                ),
                None,
            )
            for row in rows:
                if (
                    not entry
                    or row.get("source") != "speedtestdotnet"
                    or row.get("entry") != entry
                    or key
                    not in str(row.get("uid", "")).lower() + " " + row["id"].lower()
                ):
                    continue
                from .network import metric

                pair = metric(row, True)
                ts = row.get("reported")
                if (
                    pair
                    and ts
                    and (not items or items[-1][0] < ts)
                    and not row["a"].get("restored")
                ):
                    items.append([ts, pair[0]])
                    del items[:-256]
        past = [v for ts, v in items if now - ts < 2592000]
        out["sla"].append(
            [key.title(), median(past) if past else None, plan, "Mbps", len(past)]
        )
        pair = m.get(key)
        if pair and pair[1] == "Mbps" and pair[0] >= plan * 0.85:
            top = sorted(
                (
                    [n["id"], traffic[ip][key]]
                    for ip, n in byip.items()
                    if traffic[ip][key] and n["role"] == "client"
                ),
                key=lambda x: -x[1],
            )
            out["saturation"].append([key, round(100 * pair[0] / plan), top[:4]])


def specialize(n):
    import re

    from .profiles import MODELS

    if n.get("confidence") == "Manual":
        return
    for source, txt in [
        ("Model", n.get("model")),
        ("Reported product", n.get("observations", {}).get("UPnP model")),
        ("SNMP", n.get("observations", {}).get("SNMP Description")),
        ("Service", " ".join(n.get("services", []))),
        ("Host", n.get("hostname")),
        ("Label", n["name"]),
    ]:
        if not txt:
            continue
        for asset, pattern in [
            (32, r"macbook[ _-]*pro"),
            (33, r"iphone"),
            (34, r"galaxy[ _-]*(?:[asmzf]\d|note|flip|fold)|sm-[asg]\d"),
            (35, r"esp32"),
            (36, r"bullet.?cam|ds-2cd2t"),
            (37, r"poweredge.?r[36]|proliant.?dl3|1u.?server"),
            (38, r"crs[1235]\d\d"),
            (39, r"sunsynk|deye|pv35.?pro"),
        ]:
            if re.search(pattern, str(txt), re.I):
                n.update(
                    kind=MODELS[asset],
                    asset=asset,
                    confidence="High" if source == "Model" else "Likely",
                    model_reason=source + " · " + str(txt)[:80],
                )
                return
