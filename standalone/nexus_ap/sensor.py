from homeassistant.components.sensor import SensorDeviceClass, SensorEntity
from homeassistant.helpers.update_coordinator import CoordinatorEntity

FIELDS = {
    "station_count": "Identified Wi-Fi clients",
    "wifi_users": "Reported Wi-Fi users",
    "total_connected": "Active LAN records",
    "coverage": "Association data",
    "wifi24g_status": "2.4 GHz radio",
    "wifi5g_status": "5 GHz radio",
    "uptime": "Uptime",
    "last_updated": "Last successful poll",
    "model_name": "Model",
    "sw_version": "Firmware",
}


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities(Reading(entry.runtime_data, k) for k in FIELDS)


class Reading(CoordinatorEntity, SensorEntity):
    _attr_has_entity_name = True

    def __init__(self, coordinator, key):
        super().__init__(coordinator)
        self.key = key
        self._attr_name = FIELDS[key]
        self._attr_unique_id = f"{coordinator.entry.entry_id}_{key}"
        self._attr_device_info = coordinator.info
        if key == "last_updated":
            self._attr_device_class = SensorDeviceClass.TIMESTAMP
        if key == "uptime":
            self._attr_device_class = SensorDeviceClass.DURATION
            self._attr_native_unit_of_measurement = "s"

    @property
    def native_value(self):
        return self.coordinator.data.get(self.key)

    @property
    def extra_state_attributes(self):
        if self.key == "coverage":
            return {"readable_tables": self.coordinator.data["tables"]}
        return None
