"""Home Assistant automation outputs derived from the existing monitor tick."""

from homeassistant.core import callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity import DeviceInfo

from . import DOMAIN

SIGNAL = DOMAIN + "_sample"


class SnapshotEntity:
    _attr_should_poll = False
    _attr_has_entity_name = True

    def __init__(self, app, key, name):
        self._app = app
        self._key = key
        self._attr_name = name
        self._attr_unique_id = DOMAIN + "_" + key
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, DOMAIN)},
            name="Nexus Flow",
            manufacturer="Nexus Flow",
            model="Network monitor",
        )

    @property
    def available(self):
        return self._app.outputs.get(self._key) is not None

    async def async_added_to_hass(self):
        await super().async_added_to_hass()
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL, self._refresh))

    @callback
    def _refresh(self):
        self.async_write_ha_state()
