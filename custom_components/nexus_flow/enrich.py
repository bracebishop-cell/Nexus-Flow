"""Local identity evidence. Only explicitly configured devices receive SNMP reads."""

import asyncio
import re
from collections import Counter
from socket import gethostbyaddr
from time import time
from urllib.parse import urlsplit

from .probes import local
from .sources import mac_key


def clean(value):
    return " ".join(str(value or "").split())[:120]


def targets(raw):
    ips = list(dict.fromkeys(x.strip() for x in raw.split(",") if x.strip()))
    if len(ips) > 8 or any(not local(ip) for ip in ips):
        raise ValueError
    return ips


def reverse(ip):
    try:
        return clean(gethostbyaddr(ip)[0]).rstrip(".") if local(ip) else ""
    except (OSError, UnicodeError):
        return ""


def snmp_read(addresses, community):
    """One bounded query per configured host, no walks, no writes. Worker thread only."""
    from pysnmp.error import PySnmpError
    from pysnmp.hlapi.v3arch import asyncio as api
    from pysnmp.proto.rfc1905 import EndOfMibView, NoSuchInstance, NoSuchObject

    async def run():
        engine = api.SnmpEngine()
        fields = {
            "Description": "1.1.0",
            "Object ID": "1.2.0",
            "Uptime": "1.3.0",
            "System name": "1.5.0",
            "Interfaces": "2.1.0",
        }

        async def read(ip):
            try:
                dest = await api.UdpTransportTarget.create(
                    (ip, 161), timeout=1, retries=0
                )
                async with asyncio.timeout(4):
                    err, status, _, values = await api.get_cmd(
                        engine,
                        api.CommunityData(community, mpModel=1),
                        dest,
                        api.ContextData(),
                        *(
                            api.ObjectType(api.ObjectIdentity("1.3.6.1.2.1." + oid))
                            for oid in fields
                        ),
                        lookupMib=False,
                    )
                if err or status:
                    return {}
                result = {}
                for key, (_, v) in zip(fields, values, strict=False):
                    if isinstance(v, (NoSuchObject, NoSuchInstance, EndOfMibView)):
                        continue
                    result[key] = (
                        f"{int(v) // 6000} min"
                        if key == "Uptime"
                        else clean(v.prettyPrint())
                    )
                return result
            except (PySnmpError, OSError, ValueError, TypeError, TimeoutError):
                return {}

        try:
            return dict(
                zip(
                    addresses,
                    await asyncio.gather(*(read(ip) for ip in addresses)),
                    strict=True,
                )
            )
        finally:
            engine.close_dispatcher()

    return asyncio.run(run())


def observe_ssdp(cache, info, change):
    try:
        ip = urlsplit(info.ssdp_location or "").hostname
        if not ip or not local(ip):
            return
    except (TypeError, ValueError):
        return
    uid = clean(getattr(info, "ssdp_udn", ""))
    if "byebye" in str(change).lower():
        cache.pop((ip, uid), None)
        return
    data = {
        re.sub("[^a-z]", "", str(k).lower()): clean(v)
        for k, v in (info.upnp or {}).items()
        if v
    }
    attrs = {
        k: data[k]
        for k in (
            "modelname",
            "modelnumber",
            "manufacturer",
            "friendlyname",
            "serialnumber",
        )
        if k in data
    }
    if attrs:
        cache[ip, uid] = (time(), attrs)
        if len(cache) > 512:
            cache.pop(next(iter(cache)))


def snapshot(hass, registry):
    """Only consume already loaded discovery providers."""
    dhcp, ble = {}, {}
    if "dhcp" in hass.config.components:
        try:
            from homeassistant.components.dhcp import async_discovered_service_info

            for x in async_discovered_service_info(hass):
                if mac := mac_key(x.macaddress):
                    dhcp[mac] = (x.ip, clean(x.hostname))
        except (ImportError, AttributeError, KeyError, RuntimeError):
            pass
    if "bluetooth" in hass.config.components:
        try:
            from homeassistant.components import bluetooth

            for x in bluetooth.async_discovered_service_info(hass, connectable=False):
                if mac := mac_key(x.address):
                    ble[mac] = {
                        "Bluetooth": clean(x.name),
                        "BLE signal": str(x.rssi) + " dBm",
                        "BLE company IDs": ", ".join(
                            str(i) for i in x.manufacturer_data
                        )[:80],
                    }
        except (ImportError, AttributeError, KeyError, RuntimeError):
            pass
    return dhcp, ble


def hints(v):
    s = v.lower()
    for pattern, name in [
        (r"msft 5|microsoft", "Windows family"),
        ("android", "Android family"),
        ("udhcp|busybox", "Embedded Linux likely"),
        ("dhcpcd", "Unix-like client"),
        ("apple", "Apple family"),
    ]:
        if re.search(pattern, s):
            return name
    return ""


class Sources:
    def __init__(self):
        self.ssdp = {}
        self.ble = {}
        self.dhcp = {}
        self.snmp = {}
        self.ptr = {}
        self.live = {}
        self.busy = False
        self.zc = None

    async def poll(self, hass, options, config):
        if self.busy:
            return
        self.busy = True
        try:
            addresses = targets(options.get("snmp_hosts", ""))
            if addresses and options.get("snmp_secret"):
                self.snmp = await hass.async_add_executor_job(
                    snmp_read, addresses, options["snmp_secret"]
                )
            if config.get("reverse_dns"):
                self.ptr = {
                    k: v
                    for k, v in self.ptr.items()
                    if time() - v[0] < 900 and self.live.get(k) == v[1]
                }
                for ip, identity in [
                    (ip, identity)
                    for ip, identity in self.live.items()
                    if ip not in self.ptr
                ][:8]:
                    try:
                        async with asyncio.timeout(3):
                            name = await hass.async_add_executor_job(reverse, ip)
                    except TimeoutError:
                        name = ""
                    self.ptr[ip] = (time(), identity, name)
            else:
                self.ptr = {}
        finally:
            self.busy = False

    def apply(self, nodes, hosts, registry, cfg, book, now, commit, rows=()):
        radio = {}
        for row in rows:
            prefix = (
                "Huawei"
                if row.get("huawei_parent")
                else "Deco"
                if row.get("source") == "tplink_deco"
                else None
            )
            if not prefix or row.get("state") not in ("home", "on", "online"):
                continue
            a = row["a"]
            key = mac_key(a.get("mac"))
            if not key:
                continue
            for field, label in (
                ("rssi", "RSSI"),
                ("signal_strength", "signal"),
                ("band", "band"),
                ("bssid", "BSSID"),
                ("tx_rate", "TX link"),
                ("rx_rate", "RX link"),
                ("connection_time", "association time"),
                ("link_speed", "link speed"),
            ):
                if a.get(field) is not None:
                    radio.setdefault(key, {})[prefix + " " + label] = str(a[field])[:64]
        counts = Counter(n.get("ip") for n in nodes)
        self.live = {
            n["ip"]: mac_key(n.get("mac")) or n["id"]
            for n in nodes
            if n.get("ip")
            and local(n["ip"])
            and counts[n["ip"]] == 1
            and n.get("status") == "Online"
        }
        upnp = {}
        for key, (ts, info) in list(self.ssdp.items()):
            if now - ts > 1800:
                self.ssdp.pop(key, None)
            else:
                upnp.setdefault(key[0], []).append(info)
        totals = Counter()
        for n in nodes:
            mac = mac_key(n.get("mac"))
            ip = n.get("ip")
            host = hosts.get(mac, {})
            reg = registry.get(mac, {})
            opts = cfg.get("devices", {})
            opt = opts.get(n["id"], opts.get(n.get("also"), {}))
            details = n["observations"] = (
                radio.get(mac, {}).copy() if n.get("status") == "Online" else {}
            )
            if reg:
                totals["Registry"] += 1
                for field, label in [
                    ("area", "Area"),
                    ("serial", "Serial"),
                    ("hardware", "Revision"),
                ]:
                    if reg.get(field):
                        details[label] = reg[field]
                for b in reg.get("bluetooth", []):
                    if b in self.ble:
                        details.update(self.ble[b])
                        totals["Bluetooth"] += 1
                        break
            lease = self.dhcp.get(mac)
            if lease and lease[0] == ip and lease[1]:
                details["DHCP hostname"] = lease[1]
                if not n.get("hostname"):
                    n["hostname"] = lease[1]
            if host.get("dhcp_vendor"):
                details["DHCP class"] = host["dhcp_vendor"]
                details["OS hint"] = hints(host["dhcp_vendor"])
            if host.get("lease_kind"):
                details["Lease"] = host["lease_kind"]
            if host.get("client_id"):
                details["DHCP client ID"] = host["client_id"]
            if host.get("vlan") is not None:
                details["VLAN"] = host["vlan"]
            if (lease and lease[0] == ip) or host.get("lease_kind"):
                totals["DHCP"] += 1
            if ip in self.live:
                candidates = upnp.get(ip, [])
                for key, field, label in [
                    ("manufacturer", "vendor", "UPnP vendor"),
                    ("modelname", "model", "UPnP model"),
                    ("friendlyname", "hostname", "UPnP name"),
                    ("modelnumber", None, "Product code"),
                    ("serialnumber", None, "UPnP serial"),
                ]:
                    vals = {v[key] for v in candidates if v.get(key)}
                    if len(vals) == 1:
                        details[label] = vals.pop()
                        if field and not n.get(field) and not reg.get(field):
                            n[field] = details[label]
                if candidates:
                    totals["SSDP"] += 1
                ptr = self.ptr.get(ip)
                if (
                    cfg.get("intel", {}).get("reverse_dns")
                    and ptr
                    and ptr[1] == self.live[ip]
                    and ptr[2]
                    and now - ptr[0] < 900
                ):
                    details["Reverse DNS"] = ptr[2]
                    totals["Reverse DNS"] += 1
                    if not n.get("hostname"):
                        n["hostname"] = ptr[2]
            if ip and counts[ip] == 1 and self.snmp.get(ip):
                details.update({"SNMP " + k: v for k, v in self.snmp[ip].items()})
                if not n.get("hostname"):
                    n["hostname"] = self.snmp[ip].get("System name")
            if (
                n.get("hostname")
                and not opt.get("name")
                and (
                    n["name"] == ip
                    or mac_key(n["name"])
                    or n["name"].lower().startswith(("unknown", "network device"))
                )
            ):
                n["name"] = n["hostname"]
            if mac and not (int(mac[:2], 16) & 2):
                prev = book.get(mac, {}).get("identity", {})
                for field in ("model", "vendor", "firmware"):
                    if (
                        not n.get(field)
                        and not reg.get(field)
                        and field in prev
                        and now - prev[field][0] < 2592000
                    ):
                        n[field] = prev[field][1]
                        details["Remembered " + field] = n[field]
        return dict(totals)


def retain(nodes, book, now):
    for n in nodes:
        mac = mac_key(n.get("mac"))
        if not mac or mac not in book or int(mac[:2], 16) & 2:
            continue
        saved = book[mac].setdefault("identity", {})
        for k in ("model", "vendor", "firmware"):
            if n.get(k) and "Remembered " + k not in n["observations"]:
                saved[k] = [now, clean(n[k])]
