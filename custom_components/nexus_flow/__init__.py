"""Nexus Flow admin dashboard."""

import asyncio
from datetime import timedelta
from pathlib import Path
from time import time

import aiooui
import voluptuous as vol
from homeassistant.components import (
    frontend,
    panel_custom,
    persistent_notification,
    websocket_api,
)
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import (
    automatic,
    data_hive,
    discovery,
    enrich,
    flows,
    huawei,
    insights,
    intelligence,
    operations,
    probes,
    profiles,
    router,
)
from .health import Health
from .network import build, metric, url_ok
from .sources import live_clients, wan_address
from .traffic import LinkHistory

DOMAIN = "nexus_flow"
BASE = "/nexus_flow_static"
KEYS = (
    "router",
    "internet",
    "download",
    "upload",
    "latency",
    "loss",
    "cpu",
    "memory",
    "temperature",
    "uptime",
)
DEVICE = vol.Schema(
    {
        vol.Optional("name"): vol.All(str, vol.Length(max=90)),
        vol.Optional("role"): vol.In(
            ["", "main", "deco", "client", "ignore", "switch", "ap", "equipment"]
        ),
        vol.Optional("parent"): str,
        vol.Optional("asset"): vol.All(
            int, vol.Range(min=0, max=len(profiles.MODELS) - 1)
        ),
        vol.Optional("trust"): vol.In(["trusted", "guest", "unknown"]),
        vol.Optional("url"): str,
        vol.Optional("critical"): bool,
        vol.Optional("health_port"): str,
        vol.Optional("static"): bool,
        vol.Optional("ping"): bool,
        vol.Optional("speed"): vol.All(int, vol.Range(min=1, max=1000000)),
        vol.Optional("link"): vol.In(["Ethernet", "Wi-Fi", "Fibre", ""]),
        **{
            vol.Optional(k): vol.All(str, vol.Length(max=255))
            for k in (
                "ip",
                "mac",
                "port_in",
                "port_out",
                "cable",
                "latency_sensor",
                "loss_sensor",
                "tracker",
            )
        },
        vol.Optional("snmp"): vol.All([str], vol.Length(max=12)),
        vol.Optional("down_sensor"): str,
        vol.Optional("up_sensor"): str,
    }
)
SETTINGS = vol.Schema(
    {
        vol.Optional("map"): {vol.In(KEYS): str},
        vol.Optional("devices"): {str: DEVICE},
        vol.Optional("positions"): vol.All(
            {
                str: vol.All(
                    [vol.All(int, vol.Range(min=-20000, max=20000))],
                    vol.Length(min=2, max=2),
                )
            },
            vol.Length(max=2048),
        ),
        vol.Optional("alerts"): bool,
        vol.Optional("intel"): {
            vol.Optional("auto"): bool,
            vol.Optional("auto_ping"): bool,
            vol.Optional("new"): bool,
            vol.Optional("watchdog"): bool,
            vol.Optional("reverse_dns"): bool,
            vol.Optional("uptime_goal"): vol.All(
                vol.Coerce(float), vol.Range(min=1, max=100)
            ),
            vol.Optional("targets"): vol.All([str], vol.Length(max=8)),
            vol.Optional("dns"): vol.All(
                str, vol.Length(max=253), vol.Match(r"^[A-Za-z0-9.-]+$")
            ),
            vol.Optional("speed_entity"): str,
            vol.Optional("speed_hour"): vol.All(int, vol.Range(min=0, max=23)),
            **{
                vol.Optional(k): vol.All(
                    vol.Coerce(float), vol.Range(min=0.01, max=1000000)
                )
                for k in ("download", "upload")
            },
            **{
                vol.Optional(k): vol.All([str], vol.Length(max=32))
                for k in ("VPN", "Power", "Camera")
            },
            vol.Optional("streams"): {str: str},
            vol.Optional("radio"): {
                str: {vol.In(["channel", "channel_utilization"]): str}
            },
        },
        vol.Optional("reviews"): {str: vol.In(["same", "different"])},
        vol.Optional("isp_name"): vol.All(str, vol.Length(max=64)),
        vol.Optional("wan_ip"): vol.All(str, vol.Length(max=64)),
    }
)


@callback
def records(hass):
    entities = er.async_get(hass)
    devices = dr.async_get(hass)
    rows = []
    for st in hass.states.async_all():
        key = st.entity_id
        if not key.startswith(
            (
                "device_tracker.",
                "sensor.",
                "binary_sensor.",
                "input_boolean.",
                "input_number.",
            )
        ):
            continue
        ent = entities.async_get(key)
        if ent and ent.platform == DOMAIN:
            continue
        dev = devices.async_get(ent.device_id) if ent and ent.device_id else None
        ping = (
            hass.config_entries.async_get_entry(ent.config_entry_id)
            if ent and ent.platform == "ping" and ent.config_entry_id
            else None
        )
        rows.append(
            {
                "ha_device": ent.device_id if ent else None,
                "ping_host": (ping.options.get("host") or ping.data.get("host"))
                if ping
                else None,
                "ping_key": ent.translation_key if ping else None,
                "id": key,
                "state": st.state,
                "a": st.attributes,
                "name": st.name,
                "user_name": bool(ent and getattr(ent, "name", None) or dev and dev.name_by_user),
                "source": ent.platform if ent else "",
                "uid": ent.unique_id if ent else "",
                "entry": (ent.config_entry_id or "") if ent else "",
                "device_name": (dev.name_by_user or dev.name) if dev else "",
                "last": int(st.last_changed.timestamp()),
                "reported": int(st.last_reported.timestamp()),
                "model": dev.model if dev else "",
                "mac": next((v for k, v in dev.connections if k == "mac"), "")
                if dev and key.startswith("device_tracker.")
                else "",
                "url": dev.configuration_url if dev and dev.configuration_url else "",
            }
        )
    entries = hass.config_entries.async_entries("nexus_data_hive")
    now = int(time())
    data_hive.add_cached_records(rows, entries, now)
    aps = data_hive.adapt(rows, entries, now)
    live_clients(rows, hass.data.get("tplink_deco"))
    huawei.append_access_points(
        rows,
        hass.config_entries.async_entries(huawei.DOMAIN),
        int(time()),
        aps,
    )
    return rows


class Monitor:
    def __init__(self, hass):
        self.hass = hass
        self.store = Store(hass, 1, DOMAIN)
        self.old = {}
        self.outputs = {}
        self.equipment = {}
        self.dns = {}
        self.checks = []
        self.checked = 0
        self.pending = {}
        self.last_sample = 0
        self.links = LinkHistory()
        self.last_saved = 0
        self.health = Health()
        self.tables = {}
        self.router_state = "Disabled"
        self.polling = False
        self.services = {}
        self.probes = probes.Probes()
        self.focus = probes.FocusChecks()
        self.table_time = 0
        self.collector = None
        self.insight = {}
        self.registry = {}
        self.backend = None
        self.identity = enrich.Sources()
        self.last_discovery = 0

    def hive_router(self, now):
        return data_hive.router_feed(
            self.hass.config_entries.async_entries("nexus_data_hive"), now,
            self.options.get("host") if self.options.get("enabled") else None,
            self.data["cfg"].get("map", {}).get("router"),
        )

    async def poll(self, unused=None):
        if self.polling or self.hive_router(int(time())) is not None:
            return
        self.polling = True
        try:
            tables = await self.hass.async_add_executor_job(router.fetch, self.options)
            sampled = int(time())
            router.sample_rates(self.tables, tables, sampled - self.table_time)
            self.tables = tables
            self.table_time = sampled
            self.router_state = "Connected"
        except Exception:
            self.tables = {}
            self.router_state = "Unavailable"
        finally:
            self.polling = False

    def capture(self, catalog=False, commit=False):
        rows = records(self.hass)
        cfg = self.data["cfg"]
        now = int(time())
        hive_ip = None
        feed = self.hive_router(now)
        if feed:
            self.tables, self.table_time, hive_ip = feed
            self.router_state = "Nexus Data Hive" if self.table_time else "Hive unavailable"
        elif not self.options.get("enabled") or self.router_state in ("Nexus Data Hive", "Hive unavailable"):
            self.tables, self.table_time = {}, 0
            self.router_state = "Disabled" if not self.options.get("enabled") else "Connecting"
        hosts = router.normalize(self.tables)
        for h in hosts.values():
            h["observed"] = self.table_time
        router.append_hosts(rows, hosts)
        book = self.data.setdefault("profiles", {})
        # Carry user assignments to a replacement tracker only for a matching MAC.
        overrides = cfg.get("devices", {}).copy()
        from .sources import mac_key

        for row in rows:
            if not (row["id"].startswith("device_tracker.") or row.get("virtual")):
                continue
            mac = mac_key(
                row["a"].get("mac")
                or row["a"].get("mac_address")
                or row.get("mac")
                or row.get("uid")
            )
            if (
                mac
                and mac in book
                and (prev := book[mac].get("entity"))
                and prev in overrides
            ):
                overrides.setdefault(row["id"], overrides[prev])
        effective = dict(cfg, devices=overrides)
        reports = self.hass.data.get("nexus_data_hive.inventory.v1")
        nodes, metrics = build(rows, effective, hosts, now, self.tables,
                               inventory=reports(now) if callable(reports) else None)
        if (
            self.router_state == "Connected"
            and not nodes[0].get("ip")
            and probes.local(self.options.get("host"))
        ):
            nodes[0]["ip"] = self.options["host"]
        if hive_ip:
            data_hive.apply_gateway(nodes[0], rows, metrics, effective, hive_ip)
        if hive_ip and not nodes[0].get("ip"):
            nodes[0]["ip"] = hive_ip
            if self.table_time and nodes[0].get("status") == "Unknown":
                nodes[0]["status"] = "Online"
        effective, metrics["auto_settings"] = automatic.resolve(rows, nodes, effective)
        if not nodes[0].get("ip") and cfg.get("intel", {}).get("auto", True):
            nodes[0]["ip"] = automatic.private_host(self.hass)
        if self.backend:
            self.backend.discover(now)
            self.registry = self.backend.registry
            self.services = self.backend.services
            self.dns = self.backend.dns
            self.checks = self.backend.checks
            self.checked = self.backend.checked
        elif now - self.last_discovery >= 30:
            from homeassistant.helpers import area_registry

            self.registry = discovery.registry_info(
                dr.async_get(self.hass), area_registry.async_get(self.hass)
            )
            self.identity.dhcp, self.identity.ble = enrich.snapshot(
                self.hass, self.registry
            )
            self.services = discovery.cached_services(self.hass, self.identity.zc)
            self.last_discovery = now
        metrics["discovery"] = self.identity.apply(
            nodes, hosts, self.registry, effective, book, now, commit, rows
        )
        metrics["discovery"].update(
            {
                "mDNS": len(self.services),
                "SNMP": sum(bool(v) for v in self.identity.snmp.values()),
                "SNMP targets": len(self.identity.snmp),
            }
        )
        # Resolve the same RouterOS fallback as the profile view before
        # duplicate address checks and path sampling.
        for node in nodes:
            if not node.get("ip"):
                node["ip"] = hosts.get(mac_key(node.get("mac")), {}).get("ip") or ""
        probes.match_addresses(nodes, self.tables, now - self.table_time)
        self.health.assess(nodes, metrics, effective, rows, self.tables, now, commit)
        self.probes.attach(
            nodes,
            overrides,
            rows,
            now,
            metric,
            cfg.get("intel", {}).get("auto_ping", True),
        )
        metrics["archive"] = profiles.identify(
            nodes,
            rows,
            hosts,
            self.registry,
            self.services,
            aiooui.get_vendor,
            effective,
            book,
            dt_util.now().date().isoformat(),
            now,
            commit,
        )
        data_hive.add_registered_history(
            metrics["archive"], nodes, self.hass.config_entries.async_entries("nexus_data_hive"),
            er.async_get(self.hass).entities.values(),
        )
        if commit:
            for n in nodes:
                mac = mac_key(n["mac"])
                if mac in book and n["id"] in cfg.get("devices", {}):
                    book[mac]["entity"] = n["id"]
        if commit:
            enrich.retain(nodes, book, now)
        metrics["direct"] = {
            "cached_clients": sum(r["id"].startswith("device_tracker.") and r.get("hive_cached", False) for r in rows),
            "cached_readings": sum(r["id"].startswith("sensor.") and r.get("hive_cached", False) for r in rows),
            "monitoring": "Nexus Data Hive" if self.backend else "Nexus Flow",
            "hive": data_hive.source_status(
                self.hass.config_entries.async_entries("nexus_data_hive"), now
            ),
            "status": self.router_state,
            "tables": list(self.tables),
            "transport": "Nexus Data Hive" if hive_ip else "Standard API · unencrypted"
            if self.options.get("plain_api")
            else "API-SSL",
        }
        if commit:
            self.insight = insights.observe(
                self.data, nodes, metrics, rows, now, dt_util.now(), effective
            )
            self.radios = {n["id"]: n["radio"] for n in nodes}
            if self.insight["new"] and cfg.get("intel", {}).get("new"):
                persistent_notification.async_create(
                    self.hass,
                    ", ".join(self.insight["new"][:20]),
                    title="New network clients",
                    notification_id="nexus_flow_new",
                )
        for n in nodes:
            n["radio"] = self.radios.get(n["id"], [None, None, None])
        metrics["intel"] = self.insight
        operations.annotate(
            nodes,
            metrics,
            rows,
            effective,
            self.data.setdefault("memory", {}),
            now,
            commit,
            dt_util.now().hour,
        )
        if self.dns.get("host") and self.dns["host"] == cfg.get("intel", {}).get("dns"):
            metrics["operations"]["dns"] = self.dns
        metrics["operations"]["speed_status"] = self.data.get("memory", {}).get(
            "speed_status"
        )
        metrics["exports"] = (
            self.collector.report()
            if self.collector
            else {"state": "Disabled", "totals": {}}
        )
        hints = metrics["exports"].get("hints", {})
        if hints:
            from collections import Counter

            counts = Counter(n["ip"] for n in nodes if n["status"] == "Online")
            for n in nodes:
                if (
                    n["role"] != "client"
                    or n["status"] != "Online"
                    or counts[n["ip"]] != 1
                ):
                    continue
                labels = hints.get(n["ip"], [])
                n["protocols"] = labels
                if n.get("kind") == "Unclassified":
                    for label, kind, icon in [
                        ("RTSP video", "Video endpoint", 8),
                        ("MQTT", "Smart home endpoint", 11),
                    ]:
                        if label in labels:
                            n.update(
                                kind=kind,
                                asset=icon,
                                confidence="Port hint only",
                                model_reason=label + " traffic",
                            )
                            break
        checks = (
            self.checks
            if effective.get("intel", {}).get("watchdog") and now - self.checked < 130
            else []
        )
        if (metrics["internet"] == "Unknown" and not effective.get("map", {}).get("internet")
                and any(ms is not None for _, ms in checks)):
            metrics["internet"] = "Online"
            metrics["sources"]["automatic"]["internet"] = "Internet watchdog"
        intelligence.analyze(
            nodes, metrics, effective, self.data["memory"], now, commit, checks, rows
        )
        result = {
            "nodes": nodes,
            "metrics": metrics,
            **{k: v for k, v in self.data.items() if k not in ("profiles", "memory")},
        }
        self.focus.refresh(nodes)
        if catalog:
            result["catalog"] = [
                [
                    r["id"],
                    r["name"],
                    r["source"],
                    r["state"],
                    r["a"].get("unit_of_measurement", ""),
                ]
                for r in rows
            ]
        return result

    @callback
    def tick(self, unused=None):
        now = int(time())
        res = self.capture(commit=True)
        nodes = res["nodes"]
        metrics = res["metrics"]
        self.outputs = operations.outputs(nodes, metrics)
        analysis = metrics["analysis"]
        self.outputs["iot"] = (
            bool(analysis["alerts"])
            if metrics["exports"]["state"] == "Receiving"
            else None
        )
        self.outputs["saturation"] = (
            bool(analysis["saturation"])
            if metrics["intel"]["load"] is not None
            else None
        )
        self.outputs["watchdog"] = (
            not any(ms is not None for _, ms in analysis["checks"])
            if analysis["checks"]
            else None
        )
        self.equipment = {n["id"]: n["name"] for n in nodes if n["role"] != "client"}
        self.outputs.update(
            {
                "link_" + n["id"]: n["quality"]["score"]
                for n in nodes
                if n["role"] != "client"
            }
        )
        async_dispatcher_send(self.hass, DOMAIN + "_sample")
        events = self.data["events"]
        cfg = res["cfg"]
        changed = False
        all_nodes = nodes + [
            {
                "id": "internet",
                "status": metrics["internet"],
                "name": "Internet",
                "parent": "",
                "critical": True,
            }
        ]
        current = {n["id"]: n for n in all_nodes}
        for k, n in current.items():
            old = self.old.get(k)
            reason = None
            if old:
                if n["status"] != old["status"]:
                    reason = n["status"]
                elif n["parent"] and old["parent"] != n["parent"] and old["parent"]:
                    reason = "Moved to " + current[n["parent"]]["name"]
            elif self.old and n.get("role") == "client":
                reason = "New device"
            grade = n.get("health", {}).get("grade")
            if (
                grade in ("Warning", "Down")
                and old
                and old.get("health", {}).get("grade") != grade
            ):
                events.insert(
                    0,
                    [
                        now,
                        n["name"],
                        "Link "
                        + grade
                        + " · "
                        + (", ".join(n["health"]["issues"]) or "Internet down"),
                    ],
                )
                changed = True
            if reason:
                events.insert(0, [now, n["name"], reason])
                changed = True
            if n["status"] == "Offline" and (
                n.get("critical")
                or n.get("role")
                in ("router", "deco", "main", "ap", "switch", "equipment")
            ):
                self.pending.setdefault(k, now)
            else:
                self.pending.pop(k, None)
        self.old = current
        del events[150:]
        if cfg.get("alerts"):
            faults = {
                k for k in current if k in self.pending and now - self.pending[k] >= 120
            }
            roots = []
            for k in faults:
                p = current[k]["parent"]
                while p and p not in faults:
                    p = current[p]["parent"]
                if not p:
                    roots.append(current[k]["name"])
            if roots:
                names = ", ".join(sorted(roots))
                if self.data.get("notified") != names:
                    persistent_notification.async_create(
                        self.hass,
                        "Offline for at least 2 minutes: " + names,
                        title="Nexus Flow",
                        notification_id=DOMAIN,
                    )
                    self.data["notified"] = names
                    changed = True
            elif self.data.pop("notified", None):
                persistent_notification.async_dismiss(self.hass, DOMAIN)
                changed = True
        if now - self.last_sample >= 60:
            self.last_sample = now
            self.links.sample(nodes, now)
            samples = self.data["samples"]
            samples.append(
                [
                    now,
                    metrics["internet"],
                    *[
                        metrics[x][0] if metrics.get(x) else None
                        for x in ("download", "upload", "latency", "loss")
                    ],
                ]
            )
            samples[:] = [x for x in samples if x[0] > now - 86400][-1440:]
            if now - self.last_saved >= 300:
                changed = True
        if changed:
            self.last_saved = now
            self.store.async_delay_save(lambda: self.data, 5)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "nexus_flow/focus_ping",
        vol.Required("device"): vol.All(str, vol.Length(min=1, max=512)),
        vol.Required("expected"): vol.All(str, vol.Length(min=1, max=15)),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def focus_ping(hass, connection, msg):
    if not (app := hass.data.get(DOMAIN)):
        connection.send_error(msg["id"], "unavailable", "Integration not loaded")
        return
    result = await app.focus.once(msg["device"], msg["expected"])
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "nexus_flow/read",
        vol.Optional("catalog", default=False): bool,
        vol.Optional("history", default=False): bool,
    }
)
@websocket_api.require_admin
@callback
def read(hass, connection, msg):
    if not (app := hass.data.get(DOMAIN)):
        connection.send_error(msg["id"], "unavailable", "Integration not loaded")
        return
    if msg["history"]:
        connection.send_result(msg["id"], app.data.get("memory", {}).get("frames", []))
        return
    result = app.capture(msg["catalog"])
    app.links.attach(result["nodes"], int(time()))
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "nexus_flow/save",
        vol.Required("cfg"): SETTINGS,
        vol.Optional("restore", default=False): bool,
        vol.Required("revision"): int,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def save(hass, connection, msg):
    app = hass.data.get(DOMAIN)
    if not app or msg["revision"] != app.data["revision"]:
        connection.send_error(
            msg["id"], "conflict", "Settings changed. Refresh this page before saving."
        )
        return
    cfg = msg["cfg"]
    if cfg.get("wan_ip") and not wan_address(cfg["wan_ip"]):
        connection.send_error(
            msg["id"],
            "invalid_ip",
            "Enter a valid WAN IP address or leave it blank for automatic detection.",
        )
        return
    if any(
        v.get("url") and not url_ok(v["url"]) for v in cfg.get("devices", {}).values()
    ):
        connection.send_error(
            msg["id"], "invalid_url", "Use HTTP or HTTPS without embedded credentials."
        )
        return
    try:
        probes.validate(cfg, app.capture()["nodes"])
    except ValueError as err:
        connection.send_error(msg["id"], "invalid_network", str(err))
        return
    if msg["restore"]:
        if not {"devices", "map"} <= cfg.keys():
            connection.send_error(
                msg["id"], "invalid_backup", "Missing device or sensor configuration"
            )
            return
        app.data["before_restore"] = app.data["cfg"]
    app.data["events"][:0] = operations.changes(app.data["cfg"], cfg, int(time()))
    app.data["cfg"] = cfg
    app.data["revision"] += 1
    app.pending.clear()
    app.old = {}
    if not cfg.get("alerts") and app.data.pop("notified", None):
        persistent_notification.async_dismiss(hass, DOMAIN)
    app.tick()
    await app.store.async_save(app.data)
    result = app.capture(True)
    app.links.attach(result["nodes"], int(time()))
    connection.send_result(msg["id"], result)


async def async_setup(hass, config):
    await hass.http.async_register_static_paths(
        [StaticPathConfig(BASE, str(Path(__file__).parent / "www"), False)]
    )
    for handler in (read, save, focus_ping):
        websocket_api.async_register_command(hass, handler)
    return True


async def _standalone_monitoring(hass, entry, app):
    """Keep existing installations working without a configured Hive."""
    if entry.options.get("collect"):
        opts = entry.options
        app.collector = flows.Collector(
            opts["exporter"],
            flows.settings(opts["bind"], opts["exporter"], opts["networks"]),
        )
        try:
            transport, _ = await asyncio.get_running_loop().create_datagram_endpoint(
                lambda: app.collector, local_addr=(opts["bind"], 2055)
            )
            entry.async_on_unload(transport.close)
        except OSError:
            app.collector.state = "Cannot bind UDP 2055"
    if "zeroconf" in hass.config.components:
        from homeassistant.components import zeroconf

        app.identity.zc = await zeroconf.async_get_instance(hass)
    if "ssdp" in hass.config.components:
        from homeassistant.components import ssdp

        @callback
        def observed(info, change):
            enrich.observe_ssdp(app.identity.ssdp, info, change)

        entry.async_on_unload(await ssdp.async_register_callback(hass, observed))

    async def refresh_identity(unused=None):
        await app.identity.poll(hass, app.options, app.data["cfg"].get("intel", {}))

    entry.async_on_unload(
        async_track_time_interval(hass, refresh_identity, timedelta(seconds=60))
    )
    entry.async_create_background_task(
        hass, refresh_identity(), "Nexus Flow device metadata"
    )

    async def run_extra(unused=None):
        opts = app.data["cfg"].get("intel", {})
        if opts.get("watchdog"):
            app.checks = await intelligence.watchdog()
            app.checked = int(time())
        if app.collector:
            addresses = app.collector.lookups()
            db = Path(hass.config.path("GeoLite2-City.mmdb"))
            (
                app.collector.locations,
                app.collector.geo_status,
            ) = await hass.async_add_executor_job(intelligence.locate, db, addresses)
        if host := opts.get("dns"):
            loop = asyncio.get_running_loop()
            start = loop.time()
            try:
                async with asyncio.timeout(5):
                    await loop.getaddrinfo(host, None)
                app.dns = {
                    "host": host,
                    "failed": False,
                    "ms": round(1000 * (loop.time() - start), 2),
                }
            except (TimeoutError, OSError, UnicodeError, ValueError):
                app.dns = {"host": host, "failed": True}
        now = dt_util.now()
        memory = app.data.setdefault("memory", {})
        today = now.date().isoformat()
        if (
            opts.get("speed_hour") == now.hour
            and now.minute == 0
            and (entity := opts.get("speed_entity"))
            and memory.get("speed_day") != today
        ):
            reg = er.async_get(hass).async_get(entity)
            if (
                reg
                and reg.platform == "speedtestdotnet"
                and entity.startswith("sensor.")
            ):
                memory["speed_day"] = today
                try:
                    await hass.services.async_call(
                        "homeassistant",
                        "update_entity",
                        {"entity_id": entity},
                        blocking=True,
                    )
                    memory["speed_status"] = [int(time()), "Refresh requested"]
                except (HomeAssistantError, TimeoutError, ValueError):
                    memory["speed_status"] = [int(time()), "Refresh failed"]

    entry.async_on_unload(
        async_track_time_interval(hass, run_extra, timedelta(seconds=60))
    )
    entry.async_create_background_task(hass, run_extra(), "Nexus Flow optional checks")

    async def run_probes(unused=None):
        await app.probes.run(app.data["cfg"].get("devices", {}))

    entry.async_on_unload(
        async_track_time_interval(hass, run_probes, timedelta(seconds=60))
    )
    entry.async_create_background_task(hass, run_probes(), "Network path measurements")
    async def automatic_paths(unused=None):
        await app.probes.run_auto()

    entry.async_on_unload(
        async_track_time_interval(hass, automatic_paths, timedelta(seconds=15))
    )
    entry.async_create_background_task(
        hass, automatic_paths(), "Nexus Flow link health"
    )

async def async_setup_entry(hass, entry):
    await aiooui.async_load()
    app = Monitor(hass)
    app.options = entry.options
    app.data = await app.store.async_load() or {
        "cfg": {"devices": {}, "map": {}},
        "revision": 0,
        "events": [],
        "samples": [],
    }
    hass.data[DOMAIN] = app
    factory = hass.data.get("nexus_data_hive.monitoring.v1")
    if factory:
        app.backend = factory(hass, entry, app.data)
        app.identity = app.backend.identity
        app.probes = app.backend.probes
        app.focus = app.backend.focus
        await app.backend.start(entry)
        app.collector = app.backend.collector
    else:
        @callback
        def hive_ready():
            hass.config_entries.async_schedule_reload(entry.entry_id)

        entry.async_on_unload(
            async_dispatcher_connect(hass, "nexus_data_hive_ready", hive_ready)
        )
        await _standalone_monitoring(hass, entry, app)
    icon_url = BASE + "/icon.js?v=171"
    frontend.add_extra_js_url(hass, icon_url)
    entry.async_on_unload(lambda: frontend.remove_extra_js_url(hass, icon_url))
    await panel_custom.async_register_panel(
        hass,
        "nexus-flow",
        "nexus-flow-panel",
        sidebar_title="Nexus Flow",
        sidebar_icon="nexus-flow:nodes",
        module_url=BASE + "/panel.js?v=171",
        require_admin=True,
    )
    if entry.options.get("enabled"):
        app.router_state = "Connecting"
        entry.async_create_background_task(hass, app.poll(), "Nexus Flow read")
        entry.async_on_unload(
            async_track_time_interval(hass, app.poll, timedelta(seconds=45))
        )
    app.tick()

    await hass.config_entries.async_forward_entry_setups(
        entry, ["sensor", "binary_sensor"]
    )
    entry.async_on_unload(
        async_track_time_interval(hass, app.tick, timedelta(seconds=15))
    )
    return True


async def async_unload_entry(hass, entry):
    if not await hass.config_entries.async_unload_platforms(
        entry, ["sensor", "binary_sensor"]
    ):
        return False
    frontend.async_remove_panel(hass, "nexus-flow")
    app = hass.data.pop(DOMAIN)
    await app.store.async_save(app.data)
    return True


async def async_remove_entry(hass, entry):
    persistent_notification.async_dismiss(hass, "nexus_flow_new")
    await Store(hass, 1, DOMAIN).async_remove()
    persistent_notification.async_dismiss(hass, DOMAIN)
