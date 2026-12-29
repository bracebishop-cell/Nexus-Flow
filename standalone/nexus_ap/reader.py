"""Huawei HiLink AP observations, without a dependency on another HA integration."""

import re
from datetime import datetime, timezone
from ipaddress import IPv4Address, IPv4Network
from urllib.parse import urlsplit


class LoginFailed(Exception):
    pass


def endpoint(value):
    value = value.strip()
    addr = urlsplit(value if "://" in value else "http://" + value)
    ip = IPv4Address(addr.hostname or "")
    if (
        addr.scheme not in ("http", "https")
        or addr.username is not None
        or addr.path not in ("", "/")
        or addr.query
        or addr.fragment
        or addr.port == 0
        or not any(
            ip in IPv4Network(net)
            for net in ("192.168.0.0/16", "172.16.0.0/12", "10.0.0.0/8")
        )
    ):
        raise ValueError
    return f"{addr.scheme}://{ip}" + (f":{addr.port}" if addr.port else "")


def mac(value):
    raw = re.sub("[:-]", "", str(value or "").lower())
    if re.fullmatch("[0-9a-f]{12}", raw) and int(raw, 16) and not int(raw[:2], 16) & 1:
        return ":".join(raw[i : i + 2] for i in range(0, 12, 2))
    return ""


def clean(x):
    return str(x).strip()[:96] if isinstance(x, (int, str, float)) else ""


def hosts(table):
    if not isinstance(table, dict):
        return []
    values = table.get("Hosts", table)
    if isinstance(values, dict):
        values = values.get("Host", values)
    if isinstance(values, dict):
        values = [values]
    return (
        [h for h in values if isinstance(h, dict)] if isinstance(values, list) else []
    )


def count(x):
    return int(str(x)) if re.fullmatch(r"\d{1,9}", str(x)) else None


def parse(tables):
    dev = tables.get("device") or tables.get("basic") or {}
    status = tables.get("status", {})
    own = mac(dev.get("MacAddress1")) or mac(dev.get("WanMacAddress"))
    clients = {}
    lan = set()
    for source in ("wlan", "lan"):
        for host in hosts(tables.get(source)):
            attrs = {str(k).lower(): clean(v) for k, v in host.items()}
            m = mac(attrs.get("macaddress") or attrs.get("mac"))
            if not m or m == own:
                continue
            active = attrs.get("active", attrs.get("online", "")).lower()
            if active not in ("1", "true", "yes", "online", "connected") and not (
                source == "wlan" and not active
            ):
                continue
            kind = attrs.get("interfacetype", "").lower()
            if source == "lan":
                lan.add(m)
                if not kind.startswith(
                    (
                        "wireless",
                        "wlan",
                        "802.11",
                        "wi-fi",
                        "wifi",
                        "ssid",
                        "ra0",
                        "ra1",
                    )
                ):
                    continue
            ip = ""
            for value in attrs.get("ipaddress", attrs.get("ip", "")).split(";"):
                try:
                    addr = IPv4Address(value.strip())
                except ValueError:
                    continue
                if not addr.is_unspecified and not addr.is_multicast:
                    ip = str(addr)
                    break
            station = clients.setdefault(
                m,
                {
                    "MacAddress": m,
                    "Active": "1",
                    "InterfaceType": "Wireless",
                    "Evidence": source,
                },
            )
            for key, value in {
                "IpAddress": ip,
                "HostName": attrs.get("hostname") or attrs.get("devicename"),
                "AssociatedSsid": attrs.get("associatedssid") or attrs.get("ssid"),
                "Rssi": attrs.get("rssi"),
                "Band": attrs.get("band") or attrs.get("wifiband"),
                "TxRate": attrs.get("txrate"),
                "RxRate": attrs.get("rxrate"),
                "AssociatedTime": attrs.get("associatedtime"),
                "SignalStrength": attrs.get("signalstrength"),
            }.items():
                if value:
                    station.setdefault(key, value)
    flags = {}
    ssids = tables.get("radios", {}).get("Ssids")
    radios = ssids.get("Ssid") if isinstance(ssids, dict) else ssids
    if isinstance(radios, dict):
        radios = [radios]
    for r in radios if isinstance(radios, list) else []:
        if not isinstance(r, dict):
            continue
        band = str(r.get("WifiBand", "")).lower()
        field = {
            "2.4ghz": "wifi24g_status",
            "2.4g": "wifi24g_status",
            "5g": "wifi5g_status",
            "5ghz": "wifi5g_status",
        }.get(band)
        path = str(r.get("ID", ""))
        if not field and "Radio.1.Ssid.1" in path:
            field = "wifi24g_status"
        if not field and "Radio.2.Ssid.1" in path:
            field = "wifi5g_status"
        if field and str(r.get("WifiEnable")) in ("0", "1"):
            flags[field] = (
                "on"
                if str(r["WifiEnable"]) == "1" or flags.get(field) == "on"
                else "off"
            )
    report = count(status.get("CurrentWifiUser"))
    result = {
        "mac": own,
        "model_name": clean(
            dev.get("DeviceName") or dev.get("ProductFamily") or dev.get("devicename")
        ),
        "sw_version": clean(dev.get("SoftwareVersion")),
        "uptime": count(dev.get("uptime")),
        "wifi_users": report,
        "total_connected": len(lan) if "lan" in tables else None,
        "stations": list(clients.values()),
        "station_count": len(clients) if "wlan" in tables or clients else None,
        "tables": sorted(tables),
        "last_updated": datetime.now(timezone.utc),
        **flags,
    }
    result["coverage"] = (
        "Count mismatch"
        if clients and report is not None and len(clients) != report
        else "Wi-Fi clients identified"
        if clients
        else "No identified stations"
        if "wlan" in tables
        else "Station list unavailable"
    )
    return result


def read(config):
    from xml.parsers.expat import ExpatError

    import requests
    from huawei_lte_api.api.Device import Device
    from huawei_lte_api.api.Lan import Lan
    from huawei_lte_api.api.Monitoring import Monitoring
    from huawei_lte_api.api.User import User
    from huawei_lte_api.api.WLan import WLan
    from huawei_lte_api.exceptions import (
        LoginErrorInvalidCredentialsException,
        LoginErrorUsernamePasswordOverrunException,
        ResponseErrorException,
    )
    from huawei_lte_api.Session import Session

    class Local(requests.Session):
        def send(self, request, **kwargs):
            origin = urlsplit(endpoint(config["host"]))
            target = urlsplit(request.url)
            if (
                origin.scheme,
                origin.hostname,
                origin.port or (443 if origin.scheme == "https" else 80),
            ) != (
                target.scheme,
                target.hostname,
                target.port or (443 if target.scheme == "https" else 80),
            ):
                raise ValueError("Unexpected origin")
            kwargs["allow_redirects"] = False
            response = super().send(request, **kwargs)
            if response.is_redirect:
                raise ValueError("Use the final address")
            return response

    with Local() as http:
        http.trust_env = False
        with Session(
            endpoint(config["host"]), timeout=(4, 6), requests_session=http
        ) as session:
            user = User(session)
            try:
                if not user.login(config["username"], config["password"]):
                    raise LoginFailed
            except (
                LoginErrorInvalidCredentialsException,
                LoginErrorUsernamePasswordOverrunException,
            ) as err:
                raise LoginFailed from err
            try:
                tables = {}
                wlan = WLan(session)
                device = Device(session)
                for name, group, attr in [
                    ("device", device, "information"),
                    ("basic", device, "basic_information"),
                    ("status", Monitoring(session), "status"),
                    ("wlan", wlan, "host_list"),
                    ("lan", Lan(session), "host_info"),
                    ("radios", wlan, "multi_basic_settings"),
                ]:
                    if name == "basic" and tables.get("device"):
                        continue
                    method = getattr(group, attr, None)
                    if not method:
                        continue
                    try:
                        value = method()
                    except (
                        ResponseErrorException,
                        ValueError,
                        TypeError,
                        KeyError,
                        AttributeError,
                        requests.HTTPError,
                        ExpatError,
                    ):
                        continue
                    if isinstance(value, dict):
                        if name in ("wlan", "lan") and not any(
                            k in value for k in ("Hosts", "Host", "MacAddress")
                        ):
                            continue
                        tables[name] = value
                if not any(
                    tables.get(k) for k in ("device", "basic", "status", "wlan", "lan")
                ):
                    raise ValueError("No supported observations")
                return parse(tables)
            finally:
                try:
                    user.logout()
                except (ResponseErrorException, requests.RequestException, ValueError):
                    pass
