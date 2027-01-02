# Troubleshooting Nexus Flow

[Overview](../README.md) · [Sensor mapping](setup.md) · [Report a problem](https://github.com/bracebishop-cell/Nexus-Flow/issues/new/choose)

| Symptom | First check |
| --- | --- |
| The sidebar item is missing | Sign in as an administrator. Confirm Nexus Flow is loaded under Devices & services, refresh your browser and check the sidebar visibility settings. |
| The sidebar still shows the generic network icon | After updating to 1.3.4 or later, restart Home Assistant and reload the browser tab or reopen the companion app. |
| Only the gateway is visible | In Developer tools → States, look for enabled device trackers. In Nexus Flow → Setup, choose Link or restore an entity for a missing tracker. |
| Internet says Unknown | Select a separate binary sensor that tests an external destination. A WAN port link only describes that port. |
| WAN rates are blank | Use a rate sensor with a unit such as bit/s or Mbps. A total in GB cannot show current throughput. |
| A phone stays on one Deco | Set its parent to Automatic. Check that the source tracker updates its Deco MAC when the phone moves. |
| A device has no line | Check the parent reported by its tracker. Set a manual parent only if you know the route. Cycles are broken automatically. |
| Web interface is missing | Select the device and enter its verified management URL, including the port. Make sure the browser has a route to the device. |
| No chart data appears | Allow time for one-minute samples. The dashboard starts collecting after setup and does not import past recorder data. |
| An alert did not arrive | Enable notifications and mark ordinary clients critical. Check Home Assistant notifications after two minutes. Mobile push is not included. |

## Before reporting an issue

Record your Home Assistant Core version, Nexus Flow release, source integration versions and browser. Include the view name, expected behaviour and exact steps. Only include redacted log lines relevant to `nexus_flow`.

Do not post complete state dumps, tokens, credentials or configuration backups.

## Missing Hive data

Check the last successful poll for each entry in Nexus Data Hive. Router tables older than 150 seconds are ignored. A mesh-wide client list can identify clients without identifying the serving node. Do not assign a physical uplink based on that alone.

If Monitoring shows Nexus Flow, check that Hive 1.2.0 or later is configured and loaded. Restart Home Assistant after updating both integrations. Each configured source has its own freshness indicator.

If a Hive router is reconnecting, Flow waits for that connection. Check credentials in Hive. A stale source can leave a known device visible with unknown status. Confirm that the source has refreshed before checking the physical link.

### Data Hive connection

Check Settings → Data sources for the MikroTik / Deco data received counts. A current source with nonzero counts confirms data reached Flow. An old manual sensor assignment can still override automatic readings. Check sensor overrides and select the intended Data Hive gateway. If no gateway appears, confirm Hive has a configured, enabled MikroTik entry on the same Home Assistant instance.

### Checking a connection

Compare the MAC address and router bridge port in Devices. An inferred path does not confirm a direct cable. A registered-only tracker has no current observation. Check the source age and Deco coverage, then allow two polling intervals after restart. A missing internet report remains unknown unless a configured check confirms connectivity.

### AP unconfirmed or conflicting reports

A shared router bridge port does not identify an access point. Check the Deco location coverage and Huawei client list. A MikroTik radio interface may represent a managed AP. During roaming, inconsistent provider reports leave the automatic path unset. Manual overrides still apply. A positive ARP reply confirms presence only.

### A client has no line

Check its path evidence in Devices. A manually unassigned client remains unlinked. A device without current network evidence may have no path. For an unavailable saved parent, select Automatic or a current device in Setup. Check the counts in Settings → Data sources before resetting anything.
