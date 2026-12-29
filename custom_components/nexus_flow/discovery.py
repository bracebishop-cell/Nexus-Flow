"""Passive discovery from existing Home Assistant records only."""

from ipaddress import ip_address
from time import monotonic

from .sources import mac_key


def registry_info(devices, areas=None):
    found = {}
    for device in devices.devices.values():
        if device.disabled_by is not None:
            continue
        for kind, value in device.connections:
            m = mac_key(value)
            if kind != "mac" or not m:
                continue
            data = found.setdefault(m, {})
            data["bluetooth"] = [
                mac_key(b) for k, b in device.connections if k == "bluetooth"
            ]
            if (
                areas
                and device.area_id
                and (area := areas.async_get_area(device.area_id))
            ):
                data["area"] = area.name
            for key, v in (
                ("name", device.name),
                ("alias", device.name_by_user),
                ("vendor", device.manufacturer),
                ("model", device.model),
                ("firmware", device.sw_version),
                ("serial", getattr(device, "serial_number", None)),
                ("hardware", getattr(device, "hw_version", None)),
            ):
                if v:
                    data.setdefault(key, str(v))
    return found


def cached_services(hass, zc=None):
    """Associate current mDNS service records with an address. No queries."""
    result = {}
    zc = zc or getattr(hass.data.get("zeroconf"), "zeroconf", None)
    cache = getattr(zc, "cache", None)
    if not cache:
        return result
    now = monotonic() * 1000
    try:
        for key in cache.names():
            if "._tcp." not in key and "._udp." not in key:
                continue
            for record in cache.async_entries_with_name(key):
                server = getattr(record, "server", None)
                if not server or record.is_expired(now):
                    continue
                for r in cache.async_entries_with_name(server):
                    address = getattr(r, "address", None)
                    if (
                        not isinstance(address, bytes)
                        or len(address) not in (4, 16)
                        or r.is_expired(now)
                    ):
                        continue
                    name = str(record.name).removesuffix(".local.")[:100]
                    for txt in cache.async_entries_with_name(key):
                        payload = getattr(txt, "text", b"")
                        if not isinstance(payload, bytes) or txt.is_expired(now):
                            continue
                        while payload:
                            length = payload[0]
                            item, payload = (
                                payload[1 : 1 + length],
                                payload[1 + length :],
                            )
                            field, _, v = item.partition(b"=")
                            if (
                                field.lower()
                                in (b"model", b"md", b"ty", b"am", b"manufacturer")
                                and v
                            ):
                                name = (
                                    name + " · " + v.decode("utf8", "replace")[:40]
                                )[:160]
                    bucket = result.setdefault(str(ip_address(address)), [])
                    if len(bucket) < 8 and name not in bucket:
                        bucket.append(name)
    except (AttributeError, TypeError, ValueError):
        return {}
    return result
