"""Validate a single AP locally before saving."""

from urllib.parse import urlsplit

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.helpers.selector import (
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from . import DOMAIN
from .reader import LoginFailed, endpoint, read


class NexusAPFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        return await self.form("user", user_input)

    async def async_step_reauth(self, entry_data):
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input=None):
        return await self.form("reauth_confirm", user_input, self._get_reauth_entry())

    async def async_step_reconfigure(self, user_input=None):
        return await self.form("reconfigure", user_input, self._get_reconfigure_entry())

    async def form(self, step, values, entry=None):
        errors = {}
        if values is not None:
            try:
                values["host"] = endpoint(values["host"])
            except ValueError:
                errors["base"] = "address"
            else:
                try:
                    data = await self.hass.async_add_executor_job(read, values)
                except LoginFailed:
                    errors["base"] = "invalid_auth"
                except Exception:
                    errors["base"] = "cannot_connect"
                else:
                    ip = urlsplit(values["host"]).hostname
                    uid = data["mac"] or ip
                    if any(
                        e.entry_id != getattr(entry, "entry_id", None)
                        and urlsplit(e.data["host"]).hostname == ip
                        for e in self._async_current_entries()
                    ):
                        return self.async_abort(reason="already_configured")
                    if entry:
                        if (
                            entry.data.get("ap_mac")
                            and data["mac"]
                            and data["mac"] != entry.data["ap_mac"]
                        ):
                            return self.async_abort(reason="different_device")
                        return self.async_update_reload_and_abort(
                            entry, data_updates=values
                        )
                    await self.async_set_unique_id(uid)
                    self._abort_if_unique_id_configured()
                    values["ap_mac"] = data["mac"]
                    # Carry the original map key across removal of an older provider.
                    from .reader import mac

                    for old in self.hass.config_entries.async_entries(
                        "huawei_router_5g"
                    ):
                        if (data["mac"] and mac(old.unique_id) == data["mac"]) or (
                            not mac(old.unique_id)
                            and urlsplit(
                                str(old.options.get("host") or old.data.get("host", ""))
                            ).hostname
                            == ip
                        ):
                            values["map_id"] = old.entry_id
                            break
                    return self.async_create_entry(
                        title=(data["model_name"] or "Huawei AP") + " · " + ip,
                        data=values,
                    )
        prev = values or (entry.data if entry else {})
        return self.async_show_form(
            step_id=step,
            errors=errors,
            data_schema=vol.Schema(
                {
                    vol.Required("host", default=prev.get("host", "")): str,
                    vol.Required(
                        "username", default=prev.get("username", "admin")
                    ): vol.All(str, vol.Length(min=1)),
                    vol.Required("password"): TextSelector(
                        TextSelectorConfig(type=TextSelectorType.PASSWORD)
                    ),
                }
            ),
        )
