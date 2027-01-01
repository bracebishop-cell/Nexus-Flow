"""Optional local RouterOS API reader. No writes or remote commands."""

import ssl
from functools import partial

from .sources import mac_key

TABLES = {
    "neighbors": (
        "/ip/neighbor/print",
        "interface,mac-address,identity,platform,board,discovered-by,interface-name,age",
    ),
    "leases": (
        "/ip/dhcp-server/lease/print",
        "mac-address,address,active-address,host-name,status,expires-after,last-seen,server,disabled,active-client-id,client-id,class-id,vendor-class-id,dynamic",
    ),
    "arp": ("/ip/arp/print", "mac-address,address,interface,status,complete,disabled"),
    "bridge": (
        "/interface/bridge/host/print",
        "mac-address,on-interface,bridge,local,vid",
    ),
    "capsman": (
        "/caps-man/registration-table/print",
        "mac-address,interface,rx-signal,tx-rate,rx-rate,uptime",
    ),
    "wifi": (
        "/interface/wifi/registration-table/print",
        "mac-address,interface,signal,tx-rate,rx-rate,uptime",
    ),
    "wireless": (
        "/interface/wireless/registration-table/print",
        "mac-address,interface,signal-strength,tx-ccq,tx-rate,rx-rate,uptime",
    ),
    "ports": (
        "/interface/print",
        "name,default-name,running,type,rx-byte,tx-byte,rx-error,tx-error,rx-drop,tx-drop,mac-address",
    ),
}


def sample_rates(previous, current, seconds):
    """Router perspective, measured once per poll, never once per page load."""
    if not 0 < seconds <= 120:
        return
    last = {p["name"]: p for p in previous.get("ports", []) if p.get("name")}
    for p in current.get("ports", []):
        old = last.get(p.get("name"))
        if not old or old.get("mac-address") != p.get("mac-address"):
            continue
        for direction in ("rx", "tx"):
            key = direction + "-byte"
            if str(p.get(key)).isdigit() and str(old.get(key)).isdigit():
                delta = int(p[key]) - int(old[key])
                if delta >= 0:
                    p[direction + "_rate"] = [
                        round(delta * 8 / seconds / 1e6, 3),
                        "Mbps",
                    ]


def read_tables(api, trap):
    result = {}
    for name, (path, fields) in TABLES.items():
        try:
            result[name] = list(api(path, **{".proplist": fields}))
        except trap:
            continue
    if not result:
        raise ValueError("No readable tables")
    return result


def plain_host(host):
    """Accept only literal RFC 1918 addresses for unencrypted connections."""
    from ipaddress import IPv4Address, IPv4Network

    try:
        addr = IPv4Address(host)
    except ValueError:
        return False
    return str(addr) == host and any(
        addr in IPv4Network(net)
        for net in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
    )


def fetch(options):
    from librouteros import connect
    from librouteros.exceptions import MultiTrapError, TrapError

    host = options["host"]
    transport = {}
    if options.get("plain_api") is True:
        if not plain_host(host):
            raise ValueError("Standard API requires a private IPv4 address")
        port = 8728
    else:
        port = options.get("port", 8729)
        ctx = ssl.create_default_context()
        transport["ssl_wrapper"] = partial(ctx.wrap_socket, server_hostname=host)
    api = connect(
        host,
        options["username"],
        options["password"],
        port=port,
        timeout=5,
        encoding="utf-8",
        **transport,
    )
    try:
        tables = read_tables(api, (TrapError, MultiTrapError))
        ethernet = {
            p["name"]: p
            for p in tables.get("ports", [])
            if p.get("type") == "ether" and p.get("name") and "," not in p["name"]
        }
        if ethernet:
            for path in (
                "/interface/ethernet/monitor",
                "/interface/ethernet/poe/monitor",
            ):
                try:
                    for row in api(
                        path, numbers=",".join(list(ethernet)[:48]), once=""
                    ):
                        if row.get("name") in ethernet:
                            ethernet[row["name"]].update(
                                {
                                    k: row[k]
                                    for k in (
                                        "rate",
                                        "full-duplex",
                                        "poe-out-status",
                                        "poe-out-power",
                                        "poe-out-voltage",
                                        "poe-out-current",
                                    )
                                    if k in row
                                }
                            )
                except (TrapError, MultiTrapError):
                    continue
        return tables
    finally:
        api.close()


def yes(v):
    return str(v).lower() in ("true", "yes", "1", "on")


def normalize(tables):
    hosts = {}
    own = {mac_key(r.get("mac-address")) for r in tables.get("ports", [])}
    for group in ("leases", "arp", "bridge", "capsman", "wifi", "wireless", "neighbors"):
        for r in tables.get(group, []):
            mac = mac_key(r.get("mac-address"))
            if (
                not mac
                or mac in own
                or yes(r.get("local"))
                or yes(r.get("disabled"))
                or int(mac[:2], 16) & 1
            ):
                continue
            if group == "leases" and r.get("status") != "bound":
                continue
            if group == "arp" and r.get("status") in ("failed", "incomplete"):
                continue
            h = hosts.setdefault(mac, {"sources": []})
            if group not in h["sources"]:
                h["sources"].append(group)
            if group == "neighbors" and not h.get("hostname"):
                h["hostname"] = r.get("identity") or r.get("board")
            if group == "leases":
                h.update(
                    dhcp_vendor=str(
                        r.get("vendor-class-id") or r.get("class-id") or ""
                    )[:90],
                    client_id=str(
                        r.get("active-client-id") or r.get("client-id") or ""
                    )[:80],
                    lease_kind=("Dynamic" if yes(r.get("dynamic")) else "Reserved")
                    if "dynamic" in r
                    else "",
                    hostname=r.get("host-name"),
                    ip=r.get("active-address") or r.get("address"),
                    lease=r.get("expires-after"),
                    dhcp_server=r.get("server"),
                    lease_seen=r.get("last-seen"),
                )
            if group == "arp":
                if not h.get("ip"):
                    h["ip"] = r.get("address")
                h.update(arp=r.get("status"), arp_interface=r.get("interface"))
                if r.get("status") == "reachable":
                    h["online"] = True
            if group == "bridge":
                port = r.get("on-interface")
                if port and "bridge_port" in h and h["bridge_port"] != port:
                    h["bridge_port"] = ""
                elif port:
                    h["bridge_port"] = port
                h.update(bridge=r.get("bridge"), vlan=r.get("vid"))
            if group in ("wifi", "wireless", "capsman"):
                h.update(
                    wifi=r.get("interface"),
                    signal=r.get("signal") or r.get("signal-strength") or r.get("rx-signal"),
                    ccq=r.get("tx-ccq"),
                    rx=r.get("rx-rate"),
                    tx=r.get("tx-rate"),
                    uptime=r.get("uptime"),
                    online=True,
                )
    return hosts


def append_hosts(rows, hosts):
    existing = {
        mac_key(
            r["a"].get("mac")
            or r["a"].get("mac_address")
            or r.get("mac")
            or r.get("uid")
        )
        for r in rows
        if r["id"].startswith(("device_tracker.", "deco_client."))
        and r["source"]
        in ("mikrotik_extended", "tplink_deco", "mikrotik_router", "mikrotik")
    }
    for mac, h in hosts.items():
        if mac in existing:
            continue
        rows.append(
            dict(
                id="router_client." + mac,
                source="routeros_local",
                virtual=True,
                uid=mac,
                name=h.get("hostname") or h.get("ip") or mac,
                last=None,
                state="home" if h.get("online") else "unknown",
                a={
                    "mac": mac,
                    "ip": h.get("ip"),
                    "interface": h.get("wifi") or h.get("bridge_port"),
                },
            )
        )
