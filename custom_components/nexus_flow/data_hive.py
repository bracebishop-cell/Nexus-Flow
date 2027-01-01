"""Bridge local Hive observations to Flow's existing source parsers."""


def adapt(rows, entries):
    by_id = {entry.entry_id: entry for entry in entries}
    aliases = {"mikrotik": "mikrotik_extended", "deco": "tplink_deco"}
    for row in rows:
        if row.get("source") != "nexus_data_hive":
            continue
        entry = by_id.get(row.get("entry"))
        if entry is None:
            continue
        kind = entry.data.get("provider")
        if kind not in aliases:
            continue
        row["source"] = aliases[kind]
        if kind == "mikrotik":
            row["uid"] = row.get("uid", "").removeprefix(entry.entry_id + "_")
    return [entry for entry in entries if entry.data.get("provider", "huawei") == "huawei"]


def router_feed(entries, now, host=None):
    routers = [e for e in entries if e.data.get("provider") == "mikrotik"]
    if host:
        routers = [e for e in routers if e.data.get("host") == host]
    if len(routers) != 1:
        return None
    entry = routers[0]
    co = getattr(entry, "runtime_data", None)
    if co is None:
        return None
    if not getattr(co, "last_update_success", False):
        return ({}, 0, entry.data["host"])
    data = getattr(co, "data", None) or {}
    stamp = data.get("polled_at")
    if not stamp or not 0 <= now - int(stamp.timestamp()) <= 150:
        return ({}, 0, entry.data["host"])
    return data.get("router_tables", {}), int(stamp.timestamp()), entry.data["host"]
