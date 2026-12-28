"""Boolean network events."""

from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
)

from .entities import DOMAIN, SnapshotEntity


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities(
        [
            Flag(hass.data[DOMAIN], k, name)
            for k, name in (
                ("outage", "ISP outage"),
                ("degraded", "Network degraded"),
                ("new", "New device"),
                ("camera", "Camera network fault"),
                ("dns_failed", "DNS failure"),
                ("watchdog","External checks failed"),
                ("saturation","WAN saturation"),
                ("iot","Unusual IoT traffic"),
            )
        ]
    )


class Flag(SnapshotEntity, BinarySensorEntity):
    @property
    def device_class(self):
        return None if self._key == "new" else BinarySensorDeviceClass.PROBLEM

    @property
    def is_on(self):
        return self._app.outputs.get(self._key)
