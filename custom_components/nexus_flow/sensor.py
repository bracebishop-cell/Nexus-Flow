"""Numeric Nexus Flow readings."""

from homeassistant.components.sensor import SensorEntity, SensorStateClass
from homeassistant.core import callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .entities import DOMAIN, SIGNAL, SnapshotEntity

FIELDS = {
    "health": ("Network health", "%"),
    "active": ("Active clients", None),
    "connected": ("Online clients", None),
    "unreviewed": ("Unreviewed clients", None),
    "latency": ("WAN latency", "ms"),
    "loss": ("Packet loss", "%"),
    "download": ("WAN download", "Mbit/s"),
    "upload": ("WAN upload", "Mbit/s"),
    "load": ("Bandwidth utilisation", "%"),
    "uptime": ("ISP uptime", "%"),
    "dns": ("DNS resolution time", "ms"),
    "weakest": ("Lowest measured link quality", "%"),
}


async def async_setup_entry(hass, entry, async_add_entities):
    app = hass.data[DOMAIN]
    async_add_entities(
        [Reading(app, k, name, unit) for k, (name, unit) in FIELDS.items()]
    )
    seen = set()

    @callback
    def discover():
        added = []
        for key, name in app.equipment.items():
            if key not in seen:
                added.append(Reading(app, "link_" + key, name + " link quality", "%"))
                seen.add(key)
        if added:
            async_add_entities(added)

    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL, discover))
    discover()


class Reading(SnapshotEntity, SensorEntity):
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, app, key, name, unit):
        super().__init__(app, key, name)
        self._attr_native_unit_of_measurement = unit

    @property
    def native_value(self):
        return self._app.outputs.get(self._key)
