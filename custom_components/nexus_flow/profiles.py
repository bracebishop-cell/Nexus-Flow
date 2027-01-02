"""Local device identity, history and traffic estimates."""

import re
from collections import Counter, defaultdict

from .sources import mac_key

MODELS = [
    "Router",
    "Deco S4 / E4",
    "Laptop",
    "Phone",
    "TV",
    "Streaming box",
    "Tablet",
    "Server",
    "Camera",
    "Console",
    "Printer",
    "Smart home",
    "Switch",
    "Access point",
    "Desktop",
    "Speaker",
    "Generic",
    "MikroTik hAP ax³",
    "Outdoor AP",
    "Huawei 5G CPE",
    "PoE switch",
    "NVR / DVR",
    "Fibre ONT",
    "NAS",
    "UPS",
    "Solar inverter",
    "Dome camera",
    "Video doorbell",
    "Mini PC",
    "IoT board",
    "Server rack",
    "Wireless bridge",
    "MacBook Pro",
    "iPhone",
    "Galaxy phone",
    "ESP32 DevKit",
    "Bullet camera",
    "1U rack server",
    "MikroTik CRS",
    "Wall inverter",
]
RULES = [
    ("Dome camera", 26, r"dome.?cam"),
    ("Video doorbell", 27, r"doorbell"),
    ("Solar inverter", 25, r"inverter|sunsynk|deye"),
    ("Mini PC", 28, r"mini.?pc|intel.?nuc"),
    ("IoT board", 29, r"esp32|esp8266|btt.?cb1"),
    ("Recorder", 21, r"\b(?:nvr|dvr)\b"),
    ("NAS", 23, r"synology|qnap|diskstation"),
    ("UPS", 24, r"\bups\b|smart.?ups"),
    ("Desktop", 14, r"desktop|workstation|optiplex|thinkcentre|mac.?mini|imac"),
    ("Speaker", 15, r"speaker|sonos|homepod|echo.?dot|nest.?audio"),
    ("Switch", 12, r"ethernet.?switch|network.?switch|tl-sg[0-9]+"),
    ("Access point", 13, r"access.?point|unifi.?ap|omada.?eap"),
    ("Printer", 10, r"printer|laserjet|officejet|deskjet|brother|_ipp"),
    ("Console", 9, r"xbox|playstation|steam.?deck|nintendo|\bps[345]\b"),
    ("Camera", 8, r"camera|ipcam|nvr|onvif|hikvision|reolink|dahua|_rtsp"),
    ("Tablet", 6, r"tablet|ipad|galaxy.?tab|sm-[tx][0-9]|pixel.?tab"),
    (
        "Streaming box",
        5,
        r"tv.?box|apple.?tv|chromecast|roku|fire.?stick|shield.?tv|set.?top|\bstb\b",
    ),
    ("TV", 4, r"television|smart.?tv|\btv\b|webos|bravia|android.?tv|fire.?tv|qled"),
    (
        "Server / VM",
        7,
        r"server|proxmox|hyper.?v|vmware|virtualbox|\bnas\b|synology|truenas",
    ),
    ("Computer", 2, r"desktop|macbook|laptop|thinkpad|notebook|imac|workstation"),
    (
        "Phone",
        3,
        r"phone|galaxy|pixel|redmi|oneplus|samsung.?sm-|sm-[agsmf][0-9]|hotwav|ulefone|oukitel",
    ),
    (
        "Smart home",
        11,
        r"esp32|esp8266|esphome|shelly|tasmota|tuya|sonoff|smart.?plug|_hap",
    ),
    ("Network equipment", 0, r"router|mikrotik|ethernet.?switch"),
]


def classify(*texts):
    for text in texts:
        for label, asset, pattern in RULES:
            if text and re.search(
                pattern, (str(text) + " " + str(text).replace("_", " ")), re.I
            ):
                return label, asset
    return "Unclassified", 5


# Prefix ownership is only a hint. Multi-product vendors require other evidence.
VENDOR_HINTS = [
    (r"reolink|hikvision|dahua|axis communications|ezviz", "Camera", 8),
    (r"espressif|shelly|itead|tuya|sonoff|hangzhou broadlink", "Smart home", 11),
    (r"roku|shenzhen skyworth digital", "Streaming box", 5),
    (r"nintendo|sony interactive entertainment", "Console", 9),
    (r"brother industries|lexmark|zebra technologies", "Printer", 10),
    (r"synology|qnap|vmware", "Server / VM", 7),
    (r"\bsonos\b", "Speaker", 15),
]


def infer_model(n, info, attrs, previous, vendor_origin):
    """Prefer a specific product, then service/class clues, then vendor hints."""
    if n["confidence"] == "Manual":
        n["model_reason"] = "Selected in Setup"
        return

    def choose(kind, asset, confidence, reason):
        n.update(kind=kind, asset=asset, confidence=confidence, model_reason=reason)

    for label, value in (
        ("Model", n["model"]),
        ("Registry model", info.get("model")),
        ("Reported type", attrs.get("device_type")),
        ("Device icon", attrs.get("icon")),
        ("Hostname", n.get("hostname")),
        ("Device name", n["name"]),
        ("Registry", info.get("name")),
    ):
        kind, icon = classify(value)
        if kind != "Unclassified":
            choose(
                kind,
                icon,
                "High" if "model" in label.lower() else "Likely",
                label + " · " + str(value)[:90],
            )
            return
    for service in n["services"]:
        kind, icon = classify(service)
        if kind != "Unclassified":
            choose(kind, icon, "Likely", "Local service · " + service)
            return
    if previous.get("detected"):
        kind, icon = previous["detected"]
        choose(kind, icon, "Previous match", "Last observed for this MAC")
        return
    for pattern, kind, icon in VENDOR_HINTS:
        if re.search(pattern, n["vendor"], re.I):
            choose(kind, icon, "Vendor hint", vendor_origin + " · " + n["vendor"])
            return
    choose(
        "Unclassified",
        16,
        "Unknown",
        "No reliable type match. Choose a model in Setup.",
    )


def medium(n, host):
    link = str(n.get("link", "")).lower()
    if link == "fibre":
        return "Fibre"
    if link == "ethernet":
        return "Ethernet"
    if re.search(r"wi-?fi|wireless|ghz|wlan|band[256]", link) or host.get("wifi"):
        return "Wi-Fi"
    if re.match(r"^(ethernet|wired|ether\d+|sfp\d*)$", link):
        return "Ethernet"
    return "Unknown"


def remember(book, n, now, day, names):
    mac = mac_key(n["mac"])
    p = book.setdefault(mac, dict(first=now, history=[], daily={}))
    gap = now - p.get("sample", 0)
    live = n["status"] == "Online"
    parent = "" if n.get("logical_path") else names.get(n["parent"], "")
    changes = []
    if not p.get("sample"):
        changes.append("First detected")
    if p.get("name") and p["name"] != n["name"]:
        changes.append("Renamed from " + p["name"] + " to " + n["name"])
    if n["status"] != p.get("status"):
        changes.append(n["status"])
    if live:
        if p.get("status") != "Online" or gap > 60:
            p["since"] = now
        p["seen"] = now
        if parent and parent != p.get("parent"):
            if p.get("parent"):
                p["previous"] = p["parent"]
                changes.append("Moved from " + p["parent"] + " to " + parent)
            p["parent"] = parent
        if n["ip"] and n["ip"] != p.get("ip"):
            if p.get("ip"):
                changes.append("IP " + p["ip"] + " → " + n["ip"])
            p["ip"] = n["ip"]
        if 0 < gap <= 60 and p.get("status") == "Online" and p.get("day") == day:
            for j, rate in enumerate(n["flow"]["rates"]):
                last = p.get("rates", [None, None])[j]
                if rate and last is not None:
                    values = p["daily"].setdefault(day, [0.0, 0.0, 0, 0])
                    values[j] += gap * (last + rate[0]) / 16
                    values[j + 2] += gap
    else:
        p.pop("since", None)
    health = n["health"]
    issue = " · ".join(health["issues"])
    if issue != p.get("issue") and (issue or p.get("issue")):
        changes.append(issue or "Link alert cleared")
    for change in changes:
        p["history"].insert(0, [now, change])
    del p["history"][40:]
    for d in sorted(p["daily"])[:-14]:
        del p["daily"][d]
    p.update(
        sample=now,
        day=day,
        status=n["status"],
        name=n["name"],
        kind=n["kind"],
        issue=issue,
        rates=[v[0] if v else None for v in n["flow"]["rates"]],
    )
    if n.get("confidence") in ("High", "Likely"):
        p["detected"] = [n["kind"], n["asset"]]
    if n.get("vendor"):
        p["vendor"] = n["vendor"]
    return p


def identify(
    nodes, records, hosts, registry, services, lookup, cfg, book, day, now, commit
):
    names = {n["id"]: n["name"] for n in nodes}
    byid = {r["id"]: r for r in records}
    byname = defaultdict(list)
    ip_count = Counter(n["ip"] for n in nodes if n["ip"] and n["status"] == "Online")
    seen = set()
    for n in nodes:
        n["medium"] = "Unknown"
        m = mac_key(n["mac"])
        h = hosts.get(m, {})
        source = byid.get(n["id"], {})
        tracker = byid.get(n.get("also"), source)
        a = tracker.get("a", {})
        n["medium"] = medium(n, h)
        n["ccq"] = (
            h["ccq"] if h.get("ccq") is not None else a.get("tx_ccq", n.get("ccq"))
        )
        if h:
            n["direct"] = h
            n["port"] = h.get("bridge_port") or h.get("wifi") or n.get("port")
            if not n["ip"]:
                n["ip"] = h.get("ip") or ""
            for key, attr in (
                ("router_signal", "signal"),
                ("tx_link", "tx"),
                ("rx_link", "rx"),
            ):
                if h.get(attr) is not None:
                    n[key] = h[attr]
        opt = cfg.get("devices", {}).get(
            n["id"], cfg.get("devices", {}).get(n.get("also"), {})
        )
        n["trust"] = opt.get("trust", "unknown")
        if n["role"] != "client":
            info = registry.get(m, {})
            for field in ("model", "vendor", "firmware"):
                if info.get(field) and not n.get(field):
                    n[field] = info[field]
            if m and not n.get("vendor") and not int(m[:2], 16) & 2:
                n["vendor"] = lookup(m) or ""
            hint = (n["name"] + " " + str(n.get("model") or "")).lower()
            if "asset" in opt:
                n.update(asset=opt["asset"], confidence="Manual")
            elif n.get("huawei"):
                n["asset"] = 19
            elif "hap ax3" in hint or "hap ax³" in hint or "c52ig" in hint:
                n["asset"] = 17
            elif "outdoor" in hint and n["role"] == "ap":
                n["asset"] = 18
            elif "poe" in hint and n["role"] == "switch":
                n["asset"] = 20
            elif n["role"] == "equipment":
                for _, asset, pattern in RULES:
                    if re.search(pattern, hint):
                        n["asset"] = asset
                        break
            n["kind"] = MODELS[n["asset"]]
            continue
        p = book.get(m, {})
        info = registry.get(m, {})
        local = bool(m and int(m[:2], 16) & 2)
        n["mac_type"] = (
            "Locally administered" if local else "Global" if m else "Unknown"
        )
        n["vendor"] = (
            info.get("vendor")
            or n.get("vendor")
            or (p.get("vendor") if not local and not p.get("identity") else None)
            or (lookup(m) if m and not local else "")
            or ""
        )
        n["model"] = n.get("model") or info.get("model") or ""
        n["firmware"] = n.get("firmware") or info.get("firmware") or ""
        hostname = (
            n.get("hostname")
            or h.get("hostname")
            or a.get("host_name")
            or a.get("hostname")
        )
        n["hostname"] = hostname
        n["discovery"] = a.get("source") or n.get("provider")
        n["services"] = (
            services.get(n["ip"], [])
            if n["status"] == "Online" and ip_count[n["ip"]] == 1
            else []
        )
        devices = cfg.get("devices", {})
        opt = devices.get(n["id"], devices.get(n.get("also"), {}))
        if not opt.get("name"):
            generic = bool(
                mac_key(n["name"])
                or n["name"] == n["ip"]
                or re.match(r"^(network device|client |unknown)", n["name"], re.I)
            )
            n["name"] = (
                info.get("alias")
                or (hostname or info.get("name") or p.get("name") if generic else None)
                or n["name"]
            )
        n["confidence"] = "Unknown"
        if "asset" not in opt:
            n["asset"] = 16
        else:
            n["kind"] = MODELS[n["asset"]]
            n["confidence"] = "Manual"
        origin = (
            "Registry"
            if info.get("vendor")
            else "UPnP"
            if n.get("observations", {}).get("UPnP vendor")
            else "Saved manufacturer"
            if p.get("vendor")
            else "MAC vendor"
        )
        infer_model(n, info, a, p, origin)
        if not m:
            continue
        seen.add(m)
        if commit:
            p = remember(book, n, now, day, names)
        n["profile"] = {
            k: p[k]
            for k in (
                "first",
                "seen",
                "since",
                "previous",
                "parent",
                "history",
                "daily",
            )
            if k in p
        }
        n["profile"]["today"] = p.get("daily", {}).get(day)
        key = str(hostname or n["name"]).strip().casefold()
        if (
            len(key) > 3
            and not mac_key(key)
            and not key.startswith(("unknown", "network device", "client "))
        ):
            byname[key].append(n)
    for group in byname.values():
        if len(group) > 1:
            for n in group:
                n["similar"] = [
                    dict(name=x["name"], mac=x["mac"]) for x in group if x != n
                ][:5]
    if commit:
        for mac in sorted(book, key=lambda m: book[m]["sample"]):
            if mac not in seen and (
                now - book[mac]["sample"] > 90 * 86400 or len(book) > 1024
            ):
                del book[mac]
    return [
        dict(mac=m, name=p["name"], seen=p.get("seen"), ip=p.get("ip"), kind=p["kind"])
        for m, p in book.items()
        if m not in seen
    ]
