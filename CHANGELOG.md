# Release notes

## [1.7.1](releases/v1.7.1.md)

Recover paths for clients shared between MikroTik and Deco, and show live path coverage.

## [1.7.0](releases/v1.7.0.md)

Show wireless associations, conflicting AP reports and recent MikroTik ARP confirmations from Hive.

## [1.6.2](releases/v1.6.2.md)

Publish the inventory and topology changes with updated CAPsMAN validation. Version 1.6.1 was never released.

## [1.6.1 (unreleased)](releases/v1.6.1.md)

Reconcile Hive trackers, show registration history, distinguish inferred paths and read Deco internet and performance data.

## [1.6.0](releases/v1.6.0.md)

Read Hive records directly, select a MikroTik gateway and display received data counts.

## [1.5.1](releases/v1.5.1.md)

Wait for Hive during startup and show the last successful link reply.

## [1.5.0](releases/v1.5.0.md)

Use a shared Hive monitoring session and show source freshness.

## [1.4.0](releases/v1.4.0.md)

Read local RouterOS tables and Deco mesh observations from Nexus Data Hive.

## [1.3.4](releases/v1.3.4.md)

Show the Nexus Flow logo in the Home Assistant sidebar.

## [1.3.3](releases/v1.3.3.md)

Refresh Overview link health automatically from Home Assistant.

## [1.3.2](releases/1.3.2.md)

Include the Nexus Flow logo alongside the integration icon.

## [1.3.1](releases/1.3.1.md)

Inspect affected paths and use live ping, port and address evidence to interpret map colours.

## [1.3.0](releases/1.3.0.md)

Automatic sensor matching, shared settings backup and restore, and Nexus Data Hive support.

## [1.2.1](releases/1.2.1.md)

Add direct support for the standalone Nexus AP integration, Wi-Fi association diagnostics and dedicated bridge paths.

## [1.2.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/1.2.0)

Add local discovery, optional reverse DNS and SNMP, extra port and Wi-Fi evidence, eight models and updated motion. Consolidate settings into three sections. [Upgrade guide](releases/1.2.0.md).

## [1.1.1](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/1.1.1)

Measure live ping and rolling loss while a device is focused. Stop automatic checks on exit.

## [1.1.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/1.1.0)

Add device fingerprints, neighbour discovery, link tracing, fault pulses, interactive ports, Wi-Fi roaming, conversation and traffic reports, local destination mapping, monitoring alerts and plan comparisons. [Activation notes](docs/analytics.md#activate-the-110-reports).

## [1.0.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/1.0.0)

Add adaptive wiring, 32 model choices, live editor defaults, link diagnostics, inventory review, ISP reporting and Home Assistant automation entities. [Upgrade notes](releases/1.0.0.md).

## [0.9.3](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.9.3)

Consolidate the dashboard into four tabs with a single network editor and shared settings form. Add local Huawei 5G access point and Wi-Fi client support.

## [0.9.2](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.9.2)

Add optional standard RouterOS API on private IPv4 networks. Verified API-SSL remains the default.

## [0.9.1](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.9.1)

Show detected readings, match Home Assistant Ping sensors and measure traffic on confirmed router links.

## [0.9.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.9.0)

Add a [3D network editor](docs/network-setup.md) with visual wiring, saved layouts, live model previews and local vendor hints.

## [0.8.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.8.0)

Add [network setup](docs/network-setup.md), static equipment, port and cable mapping, individual path monitoring, source comparison and isolated device focus.

## [0.7.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.7.0)

Add [network intelligence](docs/analytics.md), health explanations, historical replay, heatmaps, service monitoring, a floor plan and optional local NetFlow v5 analytics.

## [0.6.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.6.0)

Add device profiles, connection filters, Wi-Fi and Ethernet icons, individual link health, interface diagnostics and optional read-only RouterOS enrichment. See the [guide](docs/device-intelligence.md).

## [0.5.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.5.0)

Add client filters, device cards, time ranges, a searchable device inventory and a filterable event timeline.

## [0.4.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.4.0)

Add ISP and WAN address settings, separate link paths and a compact Overview with mobile navigation.

## [0.3.4](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.3.4)

Use 3D Skyline and 3D device models exclusively. Remove the view toolbar.

## [0.3.3](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.3.3)

Show clients only during reported traffic. Keep infrastructure visible and the complete inventory available in Devices.

## [0.3.2](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.3.2)

Show all clients on one map, shorten labels and recover live client associations from the existing Deco coordinator when available.

## [0.3.1](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.3.1)

Restore map links on status-only Deco networks. Identify the main node from mesh sensors, label inferred paths and separate reported client counts from tracker availability.

## [0.3.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.3.0)

Added directional traffic calculations, dedicated port mappings, interactive links, hourly charts, sampled peaks, load indicators and client rankings.

## [0.2.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.2.0)

Nexus Flow now reads the existing Home Assistant entities from [dkwolf1/ha-deco](https://github.com/dkwolf1/ha-deco) and [Csontikka/ha-mikrotik-extended](https://github.com/Csontikka/ha-mikrotik-extended).

- See detected entity counts, the active WAN and automatic source selections in Settings.
- Follow a single active WAN across failover when its interface rate sensors are enabled.
- Inspect Deco backhaul speed, radio levels, CPU, memory and connected client counts where reported.
- Merge matching client MACs, preserve the Deco path and inspect MikroTik interface and client traffic details in the same panel.

Update through Marketplace, restart Home Assistant and refresh your browser. Existing manual selections take priority. Clear a mapping and save monitoring to use automatic selection. The integrations must already be configured and their relevant entities enabled.

[Install Nexus Flow](https://my.home-assistant.io/redirect/marketplace_repository/?owner=bracebishop-cell&repository=Nexus-Flow&category=integration) · [Setup guide](https://github.com/bracebishop-cell/Nexus-Flow/blob/main/docs/setup.md)

## [0.1.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.1.0)

First public release for Home Assistant administrators.

- Explore the network in 3D Skyline, 3D Orbit and 2D.
- Merge duplicate device trackers by MAC address and map missing uplinks manually.
- Inspect clients, trace connections and open verified management URLs.
- Track WAN rates, latency, packet loss and recent network changes.
- Group offline notifications by upstream fault and save preferences in Home Assistant.

### Known limitations

The topology depends on the installed integrations and the fields they expose. There is no active network scan. The first release uses persistent Home Assistant notifications and does not send phone push alerts. A tracker that reports a stale online value can still appear healthy.
