"""Nexus AP, a stand-alone local access point monitor."""

import logging
from datetime import timedelta

from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .reader import LoginFailed, read

DOMAIN = "nexus_ap"
PLATFORMS = ["sensor", "device_tracker"]


class AccessPoint(DataUpdateCoordinator):
    def __init__(self, hass, entry):
        super().__init__(
            hass,
            logging.getLogger(__name__),
            name=DOMAIN,
            update_interval=timedelta(seconds=90),
        )
        self.entry = entry
        self.last_update_success_time = None

    async def _async_update_data(self):
        try:
            result = await self.hass.async_add_executor_job(read, self.entry.data)
        except LoginFailed:
            raise ConfigEntryAuthFailed("Check the AP login") from None
        except Exception:
            raise UpdateFailed(
                "No readable AP response. Check the address, certificate and web session."
            ) from None
        self.last_update_success_time = result["last_updated"]
        return result

    @property
    def info(self):
        return DeviceInfo(
            identifiers={(DOMAIN, self.entry.entry_id)},
            name=self.entry.title,
            manufacturer="Huawei / TD Tech",
            model=self.data.get("model_name") or None,
            sw_version=self.data.get("sw_version") or None,
            configuration_url=self.entry.data["host"],
        )


async def async_setup_entry(hass, entry):
    coordinator = AccessPoint(hass, entry)
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass, entry):
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
