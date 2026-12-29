"""Read selected Home Assistant Huawei 5G observations in access point mode."""

from collections import defaultdict
from datetime import datetime
from ipaddress import IPv4Address
from urllib.parse import urlsplit

from .sources import mac_key

DOMAIN = "huawei_router_5g"
FIELDS = (
    "model_name",
    "sw_version",
    "uptime_timestamp",
    "uptime",
    "last_updated",
    "total_connected",
    "wired_connected",
    "wifi_users",
    "integration_health",
    "wifi24g_status",
    "wifi5g_status",
)


def timestamp(value):
    try:
        return int(datetime.fromisoformat(str(value)).timestamp())
    except (ValueError, TypeError, OverflowError, OSError):
        return 0


def wireless(value):
    return (
        str(value).lower().startswith(("wireless", "wi-fi", "wifi", "wlan", "802.11"))
    )


def station_list(data):
    for field in ("wlan_host_list", "lan_host_info"):
        section = data.get(field)
        hosts = section.get("Hosts") if isinstance(section, dict) else None
        values = hosts.get("Host") if isinstance(hosts, dict) else None
        if isinstance(values, dict):
            values = [values]
        if not isinstance(values, list):
            continue
        for host in values:
            if not isinstance(host, dict) or str(host.get("Active")) != "1":
                continue
            if field == "wlan_host_list" or wireless(host.get("InterfaceType")):
                yield host


def append_access_points(rows, entries, now, standalone=()):
    """Use only current wireless associations. LAN tables can include the whole LAN."""
    from types import SimpleNamespace

    entries = list(entries)
    native = {}
    for ap in standalone:
        co = getattr(ap, "runtime_data", None)
        state = getattr(co, "data", None)
        if not isinstance(state, dict) or not state.get("last_updated"):
            continue
        mac = mac_key(state.get("mac") or ap.data.get("ap_mac"))
        host = ap.data["host"]
        old = next(
            (
                e
                for e in entries
                if e.entry_id == ap.data.get("map_id")
                or (mac and mac_key(e.unique_id) == mac)
                or (
                    not mac_key(e.unique_id)
                    and str(e.options.get("host") or e.data.get("host", "")).rstrip("/")
                    == host
                )
            ),
            None,
        )
        key = old.entry_id if old else ap.data.get("map_id", ap.entry_id)
        if old:
            entries.remove(old)
        native[key] = state
        adapter = SimpleNamespace(
            data={"wlan_host_list": {"Hosts": {"Host": state.get("stations", [])}}},
            last_update_success=co.last_update_success,
            last_update_success_time=state["last_updated"],
        )
        entries.append(
            SimpleNamespace(
                entry_id=key,
                unique_id=mac,
                title=ap.title,
                options={},
                data={"host": host},
                runtime_data=adapter,
            )
        )
    groups = defaultdict(list)
    for row in rows:
        if row["source"] == DOMAIN:
            groups[row.get("entry")].append(row)
    for entry in entries:
        direct = native.get(entry.entry_id)
        source = [] if direct else groups.get(entry.entry_id, [])
        coordinator = getattr(entry, "runtime_data", None)
        data = getattr(coordinator, "data", None)
        if not source and not isinstance(data, dict):
            continue
        readings = (
            {
                k: direct[k]
                for k in FIELDS
                if k != "last_updated" and direct.get(k) is not None
            }
            if direct
            else {}
        )
        trackers = {}
        key = "huawei_ap." + entry.entry_id
        mac = mac_key(entry.unique_id)
        for r in source:
            if r["a"].get("restored"):
                continue
            if r["id"].startswith("device_tracker."):
                client = mac_key(
                    r["a"].get("mac")
                    or r["a"].get("mac_address")
                    or r["uid"].split("_")[-1]
                )
                if client:
                    trackers[client] = r
                    r["mac"] = client
                    r["model"] = ""
                continue
            if r["state"] in ("unavailable", "unknown", "[hidden]", ""):
                continue
            name = r.get("uid", "").removeprefix(f"{entry.unique_id}_")
            if name in FIELDS:
                readings[name] = r["state"]
        updated = getattr(coordinator, "last_update_success_time", None)
        seen = timestamp(updated or readings.get("last_updated"))
        fresh = 0 <= now - seen <= 300 and getattr(
            coordinator, "last_update_success", True
        )

        try:
            host = str(entry.options.get("host") or entry.data.get("host", "")).strip()
            address = urlsplit(host if "://" in host else "http://" + host)
            ip = str(IPv4Address(address.hostname))
        except ValueError:
            ip = ""
        url = ""
        if (
            ip
            and address.scheme in ("http", "https")
            and not address.username
            and not address.password
        ):
            url = f"{address.scheme}://{address.netloc}"
        info = dict(readings, updated=seen, fresh=bool(fresh))
        if direct:
            info.update(
                coverage=direct.get("coverage"),
                tables=direct.get("tables"),
                native=True,
            )
        rows.append(
            dict(
                id=key,
                entry=entry.entry_id,
                virtual=True,
                source="nexus_data_hive" if direct else DOMAIN,
                name=entry.title or "Huawei 5G",
                model=readings.get("model_name", ""),
                url=url,
                state="online" if fresh else "unknown",
                last=seen,
                reported=seen,
                a={"mac": mac, "ip": ip, "sw_version": readings.get("sw_version", "")},
                huawei=info,
            )
        )
        if not fresh:
            continue
        stations = {}
        for host in station_list(data if isinstance(data, dict) else {}):
            client = mac_key(host.get("MacAddress"))
            if client and client != mac:
                stations.setdefault(client, host)
        for client, r in trackers.items():
            if (
                r["state"] == "home"
                and wireless(r["a"].get("interface_type"))
                and 0 <= now - r.get("reported", 0) <= 300
                and client != mac
            ):
                stations.setdefault(
                    client,
                    {
                        "HostName": r["a"].get("host_name") or r["name"],
                        "IpAddress": r["a"].get("ip"),
                        "AssociatedSsid": r["a"].get("associated_ssid"),
                    },
                )
        info["stations"] = len(stations)
        for client, host in stations.items():
            name = str(host.get("HostName") or client)[:100]
            try:
                addr = str(IPv4Address(str(host.get("IpAddress")).split(";")[0]))
                if addr == "0.0.0.0":
                    addr = ""
            except ValueError:
                addr = ""
            rows.append(
                dict(
                    id=key + "_" + client,
                    source="nexus_data_hive" if direct else DOMAIN,
                    entry=entry.entry_id,
                    name=name,
                    virtual=True,
                    state="home",
                    last=seen,
                    reported=seen,
                    huawei_parent=key,
                    a={
                        **{
                            key: str(host[field])[:64]
                            for field, key in (
                                ("Rssi", "rssi"),
                                ("RSSI", "rssi"),
                                ("SignalStrength", "signal_strength"),
                                ("Band", "band"),
                                ("WifiBand", "band"),
                                ("BSSID", "bssid"),
                                ("TxRate", "tx_rate"),
                                ("RxRate", "rx_rate"),
                                ("AssociatedTime", "connection_time"),
                                ("Speed", "link_speed"),
                            )
                            if host.get(field) is not None
                        },
                        "mac": client,
                        "ip": addr,
                        "host_name": name,
                        "ssid": str(host.get("AssociatedSsid") or "")[:80],
                    },
                )
            )


def bridge_paths(nodes, hosts, overrides, now):
    """List same-port peers. Only infer a path through a confirmed dedicated AP port."""
    ports = defaultdict(list)
    for node in nodes:
        h = hosts.get(mac_key(node.get("mac")), {})
        if not h.get("bridge_port") or (
            now and h.get("observed") and now - h["observed"] > 120
        ):
            continue
        ports[h.get("bridge"), h["bridge_port"], h.get("vlan")].append(node)
    for (_, port, _), group in ports.items():
        equipment = [x for x in group if x["role"] != "client"]
        for ap in equipment:
            if not ap.get("huawei") or ap["role"] != "ap":
                continue
            peers = [
                x for x in group if x["role"] == "client" and x["status"] == "Online"
            ]
            ap["huawei"]["shared"] = [x["name"] for x in peers][:32]
            if (
                len(equipment) != 1
                or ap.get("dedicated") != port
                or ap["parent"] != "gateway"
                or ap["status"] != "Online"
            ):
                continue
            for n in peers:
                if (
                    n.get("parent") not in ("", "gateway")
                    or n.get("hive", {}).get("parent")
                    or n.get("neighbor_port")
                    or any(
                        overrides.get(k, {}).get("parent")
                        for k in (n["id"], n.get("also"))
                    )
                ):
                    continue
                n["parent"] = ap["id"]
                n["inferred"] = (
                    f"Shared dedicated MikroTik port {port} · medium unconfirmed"
                )
                n["uplink_source"] = n["inferred"]
