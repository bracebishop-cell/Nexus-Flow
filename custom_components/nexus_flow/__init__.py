"""Nexus Flow admin dashboard."""

from datetime import timedelta
from pathlib import Path
from time import time

import voluptuous as vol
from homeassistant.components import (
    frontend,
    panel_custom,
    persistent_notification,
    websocket_api,
)
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import callback
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store

from .sources import live_clients, wan_address
from .traffic import LinkHistory
from .network import build, url_ok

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
        vol.Optional("role"): vol.In(["", "main", "deco", "client", "ignore"]),
        vol.Optional("parent"): str,
        vol.Optional("asset"): vol.All(int, vol.Range(min=0, max=8)),
        vol.Optional("url"): str,
        vol.Optional("critical"): bool,
        vol.Optional("down_sensor"): str,
        vol.Optional("up_sensor"): str,
    }
)
SETTINGS = vol.Schema(
    {
        vol.Optional("map"): {vol.In(KEYS): str},
        vol.Optional("devices"): {str: DEVICE},
        vol.Optional("alerts"): bool,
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
        dev = devices.async_get(ent.device_id) if ent and ent.device_id else None
        rows.append(
            {
                "id": key,
                "state": st.state,
                "a": st.attributes,
                "name": st.name,
                "source": ent.platform if ent else "",
                "uid": ent.unique_id if ent else "",
                "entry": (ent.config_entry_id or "") if ent else "",
                "device_name": (dev.name_by_user or dev.name) if dev else "",
                "last": int(st.last_changed.timestamp()),
                "model": dev.model if dev else "",
                "mac": next((v for k, v in dev.connections if k == "mac"), "")
                if dev and key.startswith("device_tracker.")
                else "",
                "url": dev.configuration_url if dev and dev.configuration_url else "",
            }
        )
    live_clients(rows, hass.data.get("tplink_deco"))
    return rows


class Monitor:
    def __init__(self, hass):
        self.hass = hass
        self.store = Store(hass, 1, DOMAIN)
        self.old = {}
        self.pending = {}
        self.last_sample = 0
        self.links = LinkHistory()
        self.last_saved = 0

    def capture(self, catalog=False):
        rows = records(self.hass)
        cfg = self.data["cfg"]
        nodes, metrics = build(rows, cfg)
        result = {"nodes": nodes, "metrics": metrics, **self.data}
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
        res = self.capture()
        nodes = res["nodes"]
        metrics = res["metrics"]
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
            if reason:
                events.insert(0, [now, n["name"], reason])
                changed = True
            if n["status"] == "Offline" and (
                n.get("critical") or n.get("role") in ("router", "deco", "main")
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
        vol.Required("type"): "nexus_flow/read",
        vol.Optional("catalog", default=False): bool,
    }
)
@websocket_api.require_admin
@callback
def read(hass, connection, msg):
    if not (app := hass.data.get(DOMAIN)):
        connection.send_error(msg["id"], "unavailable", "Integration not loaded")
        return
    result = app.capture(msg["catalog"])
    app.links.attach(result["nodes"], int(time()))
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "nexus_flow/save",
        vol.Required("cfg"): SETTINGS,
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
    for handler in (read, save):
        websocket_api.async_register_command(hass, handler)
    return True


async def async_setup_entry(hass, entry):
    app = Monitor(hass)
    app.data = await app.store.async_load() or {
        "cfg": {"devices": {}, "map": {}},
        "revision": 0,
        "events": [],
        "samples": [],
    }
    hass.data[DOMAIN] = app
    await panel_custom.async_register_panel(
        hass,
        "nexus-flow",
        "nexus-flow-panel",
        sidebar_title="Nexus Flow",
        sidebar_icon="mdi:lan",
        module_url=BASE + "/panel.js?v=040",
        require_admin=True,
    )
    app.tick()
    entry.async_on_unload(
        async_track_time_interval(hass, app.tick, timedelta(seconds=15))
    )
    return True


async def async_unload_entry(hass, entry):
    frontend.async_remove_panel(hass, "nexus-flow")
    app = hass.data.pop(DOMAIN)
    await app.store.async_save(app.data)
    return True


async def async_remove_entry(hass, entry):
    await Store(hass, 1, DOMAIN).async_remove()
    persistent_notification.async_dismiss(hass, DOMAIN)
