"""Consume cached Hive observations without starting a second device session."""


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


def router_feed(entries, now, host=None):
    """An enabled matching entry owns polling even during startup and reconnect."""
    routers = [e for e in entries if e.data.get("provider") == "mikrotik"
               and not getattr(e, "disabled_by", None)]
    if host:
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
        result.append({"title": entry.title, "age": view["age"], "current": view["current"]})
    return result
