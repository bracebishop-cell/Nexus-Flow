"""Consume cached Hive observations without starting a second device session."""


import re


def _view(entry, now):
    co = getattr(entry, "runtime_data", None)
    snapshot = getattr(co, "network_snapshot", None)
    if callable(snapshot):
        return snapshot(now)

    # Compatibility with Data Hive through 1.2.0.
    data = getattr(co, "data", None) or {}
    stamp = data.get("polled_at") or data.get("last_updated")
    age = now - int(stamp.timestamp()) if stamp else None
    state = getattr(entry, "state", "loaded")
    limit = 300 if entry.data.get("provider", "huawei") == "huawei" else 150
    current = bool(
        getattr(state, "name", state) in ("loaded", "LOADED")
        and not getattr(entry, "disabled_by", None)
        and getattr(co, "last_update_success", False)
        and age is not None and 0 <= age <= limit
    )
    return {"age": age, "current": current,
            "router_tables": data.get("router_tables", {}) if current else {}}


def adapt(rows, entries, now=None):
    by_id = {entry.entry_id: entry for entry in entries}
    aliases = {"mikrotik": "mikrotik_extended", "deco": "tplink_deco"}
    views = {key: _view(entry, now) for key, entry in by_id.items()} if now is not None else {}
    for row in rows:
        if row.get("source") != "nexus_data_hive":
            continue
        entry = by_id.get(row.get("entry"))
        if entry is None:
            continue
        kind = entry.data.get("provider")
        if row.get("id", "").startswith("device_tracker."):
            suffix = row.get("uid", "").removeprefix(entry.entry_id + "_")
            if re.fullmatch(r"(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}", suffix):
                row["mac"] = suffix
        view = views.get(entry.entry_id)
        if view and not view["current"]:
            # Keep identity and role for saved layouts. Never reuse stale signal,
            # IP, port, rates or ping targets as current observations.
            attrs = row.get("a", {})
            row["state"] = "unavailable"
            row["a"] = {k: attrs[k] for k in ("mac", "mac_address", "master", "device_type") if k in attrs}
            row["reported"] = 0
        elif kind == "deco" and row.get("id", "").startswith("device_tracker."):
            attrs = dict(row.get("a", {}))
            if attrs.get("master") and attrs.get("internet") is not None:
                value = attrs["internet"]
                attrs["internet_online"] = {"0": False, "1": True}.get(str(value), value)
            if attrs.get("deco_model"):
                attrs["device_model"] = attrs["deco_model"]
            if attrs.get("firmware"):
                attrs["sw_version"] = attrs["firmware"]
            row["a"] = attrs
        if kind in aliases:
            row["source"] = aliases[kind]
        if kind == "mikrotik":
            row["uid"] = row.get("uid", "").removeprefix(entry.entry_id + "_")
    return [entry for entry in entries if entry.data.get("provider", "huawei") == "huawei"
            and not getattr(entry, "disabled_by", None)]


def router_feed(entries, now, host=None, selected=None):
    """An enabled matching entry owns polling even during startup and reconnect."""
    routers = [e for e in entries if e.data.get("provider") == "mikrotik"
               and not getattr(e, "disabled_by", None)]
    if selected and selected.startswith("hive_router."):
        routers = [e for e in routers if _gateway_id(e) == selected]
    elif host:
        routers = [e for e in routers if e.data.get("host") == host]
    if len(routers) != 1:
        return None
    entry = routers[0]
    view = _view(entry, now)
    if not view["current"]:
        return ({}, 0, entry.data["host"])
    return view["router_tables"], now - view["age"], entry.data["host"]


def source_status(entries, now):
    """Only return display labels and freshness, never connection settings."""
    result = []
    for entry in entries:
        view = _view(entry, now)
        status = {"title": entry.title, "age": view["age"], "current": view["current"]}
        if view["current"] and "stations" in view:
            status["stations"] = len(view["stations"])
            readings = (getattr(entry.runtime_data, "data", None) or {}).get("readings", {})
            if "coverage" in readings:
                status["coverage"] = readings["coverage"][1]
                info = readings["coverage"][3] or {}
                if "nodes_online" in info:
                    status["coverage"] += (f" · {info['nodes_queried_successfully']}/{info['nodes_online']} nodes replied"
                                           f" · {info['located']}/{info['total_clients']} located")
        result.append(status)
    return result


def _gateway_id(entry):
    return "hive_router." + entry.entry_id


def add_cached_records(rows, entries, now):
    """Read the coordinator directly. Reuse registered entity IDs for saved layouts."""
    existing = {(r.get("entry"), r.get("uid")): r for r in rows
                if r.get("source") == "nexus_data_hive"}
    for entry in entries:
        kind = entry.data.get("provider")
        if kind not in ("mikrotik", "deco") or getattr(entry, "disabled_by", None):
            continue
        view = _view(entry, now)
        co = getattr(entry, "runtime_data", None)
        data = getattr(co, "data", None) or {}
        updated = now - view["age"] if view.get("age") is not None else 0
        prefix = entry.entry_id + "_"
        base = {"entry": entry.entry_id, "last": updated, "reported": updated,
                "source": "nexus_data_hive", "url": "", "device_name": entry.title}
        if kind == "mikrotik":
            tables = view.get("router_tables", {})
            identity = (tables.get("identity") or [{}])[0].get("name")
            resource = (tables.get("resource") or [{}])[0]
            rows.append(dict(base, id=_gateway_id(entry), uid=entry.entry_id,
                             name=entry.title, source="hive_gateway",
                             state="online" if view["current"] else "unknown",
                             a={"ip":entry.data["host"], "identity":identity,
                                "sw_version":resource.get("version") or data.get("sw_version")},
                             model=resource.get("board-name") or data.get("model_name")))
        if not view["current"]:
            continue
        for item in view.get("stations", data.get("stations", [])):
            address = item.get("MacAddress")
            if not address:
                continue
            uid = prefix + address
            row = existing.get((entry.entry_id, uid))
            if row is None:
                row = dict(base, id="device_tracker.hive_" + uid.replace(":", "").lower(),
                           uid=uid, name=item.get("HostName") or address, virtual=True)
                rows.append(row)
            attrs = dict(item.get("attrs", {}), mac=address, ip=item.get("IpAddress"),
                         rssi=item.get("Rssi"), host_name=item.get("HostName"))
            if kind == "deco" and attrs.get("master"):
                for field in ("cpu_usage", "mem_usage"):
                    if reading := data.get("readings", {}).get(field):
                        attrs[field] = [reading[1], reading[2] or ""]
            if item.get("HostName") and not row.get("user_name"):
                row["name"] = item["HostName"]
            row.update(hive_cached=True, a=attrs, state="home" if item.get("connected", True) else "not_home",
                       reported=updated, mac=address)
        for key, (label, value, unit, attrs) in data.get("readings", {}).items():
            uid = prefix + key
            row = existing.get((entry.entry_id, uid))
            if row is None:
                suffix = re.sub("[^a-z0-9_]", "_", uid.lower())
                row = dict(base, id="sensor.hive_" + suffix, uid=uid, name=entry.title + " " + label)
                rows.append(row)
            fields = dict(attrs)
            if unit:
                fields["unit_of_measurement"] = unit
            row.update(hive_cached=True, a=fields, state=str(value), reported=updated)


def apply_gateway(node, rows, metrics, cfg, host):
    """Keep the stable gateway ID and any explicit user name or connectivity sensor."""
    gateway = next((r for r in rows if r.get("source") == "hive_gateway"
                    and r["a"]["ip"] == host), None)
    if not gateway:
        return
    attrs = gateway["a"]
    model = gateway.get("model")
    if not cfg.get("devices", {}).get("gateway", {}).get("name"):
        name = attrs.get("identity") or "MikroTik"
        if name.lower() == "mikrotik" and model:
            name += " " + str(model)
        node["name"] = name
    node["model"] = model or node.get("model") or ""
    node["firmware"] = attrs.get("sw_version") or ""
    node["provider"] = "Nexus Data Hive"
    selected = cfg.get("map", {}).get("router")
    if not selected or selected == gateway["id"]:
        node.update(ip=host, entity=gateway["id"], last=gateway["reported"],
                    status="Online" if gateway["state"] == "online" else "Unknown",
                    evidence="Nexus Data Hive · RouterOS")
        metrics["sources"]["automatic"]["router"] = gateway["id"]


def add_registered_history(archive, nodes, entries, registry):
    """Keep known trackers searchable after a restart without inventing live links."""
    enabled = {e.entry_id for e in entries if not getattr(e, "disabled_by", None)}
    seen = {re.sub("[:-]", "", str(n.get("mac") or "")).lower() for n in nodes + archive}
    for ent in registry:
        entry = ent.config_entry_id
        if (entry not in enabled or ent.platform != "nexus_data_hive"
                or not ent.entity_id.startswith("device_tracker.") or ent.disabled_by):
            continue
        uid = ent.unique_id
        if not uid.startswith(entry + "_"):
            continue
        address = uid[len(entry) + 1:].lower()
        key = re.sub("[:-]", "", address)
        if key in seen or not re.fullmatch("[0-9a-f]{12}", key):
            continue
        seen.add(key)
        archive.append(dict(mac=address, name=ent.name or ent.original_name or address,
                            seen=None, ip=None, kind="Registered tracker"))


def apply_associations(nodes, inventory, overrides):
    """Use current Hive observations, keeping explicit cabling separate."""
    from .sources import mac_key

    devices = {mac_key(d["mac"]): d for d in inventory.get("devices", [])}
    equipment = {mac_key(n.get("mac")): n for n in nodes
                 if n["role"] in ("main", "deco", "ap", "router") and mac_key(n.get("mac"))}
    infrastructure_ids = {n["id"] for n in nodes if n["role"] != "client"}
    for n in nodes:
        if n["role"] != "client":
            continue
        item = devices.get(mac_key(n.get("mac")))
        if not item:
            continue
        opt = overrides.get(n["id"], overrides.get(n.get("also"), {}))
        age = item.get("arp_reply_age")
        if age is not None and 0 <= age < 120:
            n["arp_reply_age"] = age
            if not opt.get("tracker"):
                n.update(status="Online", evidence="MikroTik ARP reply")
        saved = opt.get("parent")
        locked = saved == "none" or saved in infrastructure_ids
        if item.get("ap_conflict"):
            n["ap_conflict"] = True
            n["ap_reports"] = [a.get("name") or a.get("mac") or a["source"]
                               for a in item.get("associations", [])]
            if not locked:
                n["parent"] = ""
                n.pop("inferred", None)
                n.get("hive", {}).pop("parent", None)
                n["uplink_source"] = "Conflicting AP reports"
            continue
        report = item.get("association")
        if not report:
            continue
        ap = equipment.get(mac_key(report.get("mac")))
        if not ap and report["source"] == "Huawei":
            ap = next((d for d in nodes if d.get("huawei_key") == "huawei_ap." + report["key"]
                       and d["role"] == "ap"), None)
        n["ap_source"] = report["source"]
        n["ap_name"] = ap["name"] if ap else report.get("name") or report.get("mac")
        if not opt.get("tracker"):
            n["status"] = "Online"
        if ap:
            n["ap_id"] = ap["id"]
            if not locked:
                n["parent"] = ap["id"]
                n.pop("inferred", None)
                n["uplink_source"] = report["source"] + " association"
                if not opt.get("link") and "wi-fi" not in str(n.get("link")).lower():
                    n["link"] = "Wi-Fi"


def recover_paths(nodes, inventory, overrides, hosts, gateway_entry=None):
    """Draw logical paths separately from confirmed client attachments."""
    from .sources import mac_key

    equipment = {n["id"]: n for n in nodes if n["role"] != "client"}
    by_mac = {mac_key(n.get("mac")): n for n in equipment.values() if mac_key(n.get("mac"))}
    devices = {mac_key(d["mac"]): d for d in inventory.get("devices", [])}
    routers = {s["entry_id"] for s in inventory.get("sources", [])
               if s["provider"] == "mikrotik" and s["current"]}
    if not gateway_entry and len(routers) == 1:
        gateway_entry = next(iter(routers))

    def attach(n, target, label):
        n.update(parent=target["id"], inferred=label, uplink_source=label, logical_path=True)
        n.get("hive", {}).pop("parent", None)

    for n in nodes:
        if n["role"] != "client":
            continue
        opt = overrides.get(n["id"], overrides.get(n.get("also"), {}))
        saved = opt.get("parent")
        if saved == "none" or saved in equipment:
            continue
        if n["parent"] and not n.get("inferred"):
            continue
        key = mac_key(n.get("mac"))
        observations = devices.get(key, {}).get("observations", [])
        mesh = [r for r in observations if r.get("provider") == "deco"]
        if not n.get("ap_conflict"):
            # Covers wired clients and trackers whose preferred record came from another provider.
            current = {mac_key(r.get("node")) for r in mesh if r.get("node")}
            if len(current) == 1 and (target := by_mac.get(next(iter(current)))):
                n.update(parent=target["id"], uplink_source="Deco client table")
                n.pop("inferred", None)
                continue
            previous = {mac_key(r["last_node"]) for r in mesh
                        if r.get("last_node") and 0 <= r.get("last_age", 180) < 180}
            if len(previous) == 1 and (target := by_mac.get(next(iter(previous)))):
                if target["status"] == "Online":
                    attach(n, target, "Last known Deco · awaiting confirmation")
                    continue
        roots = {mac_key(r["mesh"]) for r in mesh if r.get("mesh")}
        if len(roots) == 1 and (root := by_mac.get(next(iter(roots)))):
            if root["role"] == "main" and root["status"] == "Online":
                attach(n, root, "Deco mesh · serving node unknown")
                continue
        if n["parent"]:
            continue
        host = hosts.get(key, {})
        seen = any(r.get("provider") == "mikrotik" and r.get("entry_id") == gateway_entry
                   for r in observations)
        if seen or host.get("online") or host.get("bridge_port"):
            attach(n, equipment["gateway"], "Router path · physical connection unknown")
        else:
            n["path_reason"] = "Saved uplink unavailable" if saved else "No current uplink report"
