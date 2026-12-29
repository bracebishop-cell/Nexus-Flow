"""Only report wireless associations, never every host on a bridged LAN."""

from homeassistant.components.device_tracker import ScannerEntity, SourceType
from homeassistant.core import callback
from homeassistant.helpers.update_coordinator import CoordinatorEntity


async def async_setup_entry(hass, entry, async_add_entities):
    co = entry.runtime_data
    known = set()

    @callback
    def discover():
        additions = []
        for item in co.data["stations"]:
            address = item["MacAddress"]
            if address not in known:
                known.add(address)
                additions.append(Client(co, item))
        if additions:
            async_add_entities(additions)

    entry.async_on_unload(co.async_add_listener(discover))
    discover()


class Client(CoordinatorEntity, ScannerEntity):
    _attr_source_type = SourceType.ROUTER
    _attr_has_entity_name = False

    def __init__(self, co, item):
        super().__init__(co)
        self.address = item["MacAddress"]
        self._attr_unique_id = co.entry.entry_id + "_" + self.address
        self._attr_name = item.get("HostName") or self.address

    @property
    def entity_registry_enabled_default(self):
        return True

    @property
    def unique_id(self):
        return self._attr_unique_id

    @property
    def current(self):
        return next(
            (
                x
                for x in self.coordinator.data["stations"]
                if x["MacAddress"] == self.address
            ),
            {},
        )

    @property
    def available(self):
        return super().available and (
            bool(self.current) or "wlan" in self.coordinator.data["tables"]
        )

    @property
    def source_type(self):
        return SourceType.ROUTER

    @property
    def mac_address(self):
        return self.address

    @property
    def ip_address(self):
        return self.current.get("IpAddress")

    @property
    def hostname(self):
        return self.current.get("HostName")

    @property
    def is_connected(self):
        return bool(self.current)

    @property
    def extra_state_attributes(self):
        x = self.current
        return {
            "interface_type": "Wireless",
            "associated_ssid": x.get("AssociatedSsid"),
            "rssi": x.get("Rssi"),
            "band": x.get("Band"),
            "evidence": x.get("Evidence"),
        }
