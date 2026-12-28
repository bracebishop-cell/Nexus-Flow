"""One network per HA instance."""

import voluptuous as vol
from homeassistant import config_entries
from homeassistant.core import callback


class NexusFlowConfigFlow(config_entries.ConfigFlow, domain="nexus_flow"):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        await self.async_set_unique_id("nexus_flow")
        self._abort_if_unique_id_configured()
        if user_input is None:
            return self.async_show_form(step_id="user", data_schema=vol.Schema({}))
        return self.async_create_entry(title="Nexus Flow", data={})

    @staticmethod
    @callback
    def async_get_options_flow(config_entry):
        return RouterOptions()


class RouterOptions(config_entries.OptionsFlowWithReload):
    async def async_step_init(self, user_input=None):
        from .router import fetch, plain_host
        from homeassistant.helpers.selector import (
            TextSelector,
            TextSelectorConfig,
            TextSelectorType,
        )
        import ssl

        errors = {}
        if user_input is not None:
            from .flows import settings

            if user_input.get("collect"):
                try:
                    settings(
                        user_input["bind"],
                        user_input["exporter"],
                        user_input["networks"],
                    )
                except (KeyError, ValueError):
                    errors["base"] = "networks"
            if errors:
                pass
            elif not user_input.get("enabled"):
                return self.async_create_entry(
                    title="",
                    data={
                        k: v
                        for k, v in user_input.items()
                        if k in ("collect", "bind", "exporter", "networks")
                    }
                    if user_input.get("collect")
                    else {},
                )
            elif not all(user_input.get(k) for k in ("host", "username", "password")):
                errors["base"] = "required"
            elif user_input.get("plain_api") and not plain_host(user_input["host"]):
                errors["base"] = "private_host"
            else:
                try:
                    await self.hass.async_add_executor_job(fetch, user_input)
                except ssl.SSLCertVerificationError:
                    errors["base"] = "certificate"
                except Exception:
                    errors["base"] = "cannot_connect"
                else:
                    return self.async_create_entry(title="", data=user_input)
        prev = user_input or self.config_entry.options
        return self.async_show_form(
            step_id="init",
            errors=errors,
            data_schema=vol.Schema(
                {
                    vol.Required("enabled", default=prev.get("enabled", False)): bool,
                    vol.Optional("host", default=prev.get("host", "")): str,
                    vol.Required(
                        "plain_api", default=prev.get("plain_api", False)
                    ): bool,
                    vol.Required("port", default=prev.get("port", 8729)): vol.All(
                        vol.Coerce(int), vol.Range(min=1, max=65535)
                    ),
                    vol.Optional("username", default=prev.get("username", "")): str,
                    vol.Optional("collect", default=prev.get("collect", False)): bool,
                    **{
                        vol.Optional(k, default=prev.get(k, "")): str
                        for k in ("bind", "exporter", "networks")
                    },
                    vol.Optional("password"): TextSelector(
                        TextSelectorConfig(type=TextSelectorType.PASSWORD)
                    ),
                }
            ),
        )
