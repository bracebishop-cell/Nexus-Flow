<div align="center">

<img src="https://raw.githubusercontent.com/bracebishop-cell/Nexus-Flow/main/custom_components/nexus_flow/brand/icon.png" width="88" height="88" alt="Nexus Flow icon">

# Nexus Flow

**Map your network and trace connection problems across routers, mesh nodes and clients.**

[![Latest release](https://img.shields.io/github/v/release/bracebishop-cell/Nexus-Flow?color=14aa95&label=release)](https://github.com/bracebishop-cell/Nexus-Flow/releases/latest)
[![Home Assistant](https://img.shields.io/badge/Home_Assistant-2025.1%2B-168abb)](https://www.home-assistant.io/)
[![Integration checks](https://github.com/bracebishop-cell/Nexus-Flow/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/bracebishop-cell/Nexus-Flow/actions/workflows/release.yml)
[![MIT license](https://img.shields.io/badge/license-MIT-228666)](LICENSE)

[![Install via Home Assistant Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=bracebishop-cell&repository=Nexus-Flow&category=integration)
[![Open in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=bracebishop-cell&repository=Nexus-Flow&category=integration)

[Quick start](#quick-start) · [Setup](docs/setup.md) · [Updates](docs/updates.md) · [Troubleshooting](docs/troubleshooting.md) · [Releases](https://github.com/bracebishop-cell/Nexus-Flow/releases)

</div>

![Nexus Flow Skyline showing a MikroTik gateway, three Deco nodes and four clients](https://raw.githubusercontent.com/bracebishop-cell/Nexus-Flow/main/docs/images/skyline.jpg)

*Skyline view with simulated devices and readings. The dashboard runs locally inside Home Assistant.*

[What changed in recent versions](CHANGELOG.md) · [Connect Nexus Data Hive](https://github.com/bracebishop-cell/Nexus-Data-Hive)

## Quick start

Use [Nexus Data Hive](https://github.com/bracebishop-cell/Nexus-Data-Hive) 1.2.0 or later for shared monitoring and local MikroTik, Deco and Huawei monitoring. See [setup](docs/setup.md) before changing providers.

You need a Home Assistant administrator account and existing network entities. Nexus Flow reads enabled trackers and sensors from [MikroTik Extended](https://github.com/Csontikka/ha-mikrotik-extended) and [TP-Link Deco](https://github.com/dkwolf1/ha-deco). The default setup needs no router credentials. An optional read-only RouterOS connection adds local DHCP, ARP, bridge and radio data.

1. **Install** from [Marketplace](https://my.home-assistant.io/redirect/marketplace_repository/?owner=bracebishop-cell&repository=Nexus-Flow&category=integration) or [HACS](https://my.home-assistant.io/redirect/hacs_repository/?owner=bracebishop-cell&repository=Nexus-Flow&category=integration). This is a custom repository. If asked, select **Integration** and restart Home Assistant.
2. **[Add Nexus Flow](https://my.home-assistant.io/redirect/config_flow_start/?domain=nexus_flow)** under Settings → Devices & services. Refresh your browser and open Nexus Flow in the sidebar.
3. **Map your sensors** in Nexus Flow → Setup → Settings. Review the detected sources. Leave automatically matched fields empty or choose specific entities and save monitoring.
4. **Review the map.** Check the main Deco and satellite uplinks. Leave client uplinks on Automatic to follow roaming.

<details>
<summary>Install by repository URL or manually</summary>

Add the following URL as a custom repository of type **Integration**.

```text
https://github.com/bracebishop-cell/Nexus-Flow
```

For manual installation, extract the [latest release source ZIP](https://github.com/bracebishop-cell/Nexus-Flow/releases/latest) and copy only `custom_components/nexus_flow` into your Home Assistant `config/custom_components` folder. Restart and continue at step 2.

</details>

## Network diagnostics

Trace a device’s path to the ISP, inspect router ports, follow Wi-Fi roaming and review the observations behind a device match. Compare bandwidth and uptime with your plan. [Enable the optional traffic reports](docs/analytics.md#activate-the-110-reports) for conversation paths, bandwidth waterfalls, protocol estimates, the destination globe and unusual IoT traffic.

## Wiring and monitoring

Route cables on separate tracks in Setup, preview 40 models and review detected fields before saving. Use **Analytics → Health** to investigate a problem, **Internet** to print a provider report and **Inventory** to review new clients. The integration exposes monitoring entities for Home Assistant automations.

## [Build your network](docs/network-setup.md)

Open **Setup** to build the network in 3D. Drag a connection from a device to its uplink, reorder branches or enable the client layer. Review suggested models and override them when needed. Record cable endpoints, capacity and addresses. Tap any device on Overview to inspect it in isolation, compare source reports and review its local path measurements. Background path checks are enabled by default. Adjust them in **Setup → Settings → Monitoring**.

## [Network intelligence](docs/analytics.md)

**Analytics → Health** explains the health score and highlights likely causes of network trouble. Check ISP trends, client traffic, mesh links and service health. Replay a roaming event or place devices on a floor plan. Start in **Setup → Settings → Internet** to configure WAN speeds and optional sensors. A separate opt-in NetFlow v5 receiver adds local and external traffic estimates.

## [Device profiles and link health](docs/device-intelligence.md)

Open **More → Links** to find weak Wi-Fi, port errors, drops and link changes. Tap a client for its identity, roaming history and estimated daily usage. Filter by Wi-Fi, Ethernet or link issues while keeping network equipment visible.

## Follow a connection

If the living room TV starts buffering, select it on the map. Its focus view shows which Deco serves it and how that node connects to the gateway. Check the signal and traffic readings, then compare them with the router's WAN rates and internet reachability.


## What the dashboard shows

| View | What you can do |
| --- | --- |
| Overview | Drag to rotate 3D Skyline and pinch to zoom. Select a device to trace its route. |
| Devices | Search clients, inspect mesh equipment and filter by Link issues. Tap the router to see port counters and sensors. |
| Analytics | Choose Health, Internet, Traffic, Events, Services, Replay or Floor plan from the report selector. |
| Setup | Edit wiring, devices, models, web addresses and ping checks. Select Settings for monitoring, provider details, alerts and advanced sources. |

## Huawei 5G in access point mode

[Huawei Router 5G Monitor](https://github.com/PlayFaster/ha-huawei-router-5g-monitor) can supply an AP, local device information and wireless associations alongside MikroTik and Deco. [How matching works](docs/device-intelligence.md#huawei-router-5g-monitor-in-access-point-mode).

## Automatic monitoring

[Connect MikroTik once and check detected readings](docs/network-setup.md#automatic-monitoring). Leave individual sensor overrides blank for automatic matching.

## Reading the map

- **Solid lines** show wired connections. **Dashed lines** show Wi-Fi. Dots indicate an unknown connection type. Violet dotted lines are logical paths to the main Deco or single gateway when tracker data is missing. Select Unassigned to hide a path.
- **Moving particles** show link traffic using reported rates or downstream estimates. A quiet link may have no rate data. Select the device to check.
- **Unknown** means a reading is missing or cannot be interpreted. The health percentage excludes unknown checks, so review the coverage beside it.
- **Optional alerts** group affected devices under a failed upstream node. After two minutes offline, Home Assistant displays a persistent notification.

## Support and privacy

Nexus Flow stores settings, recent samples and event history in Home Assistant. It does not scan your network or change router settings. Device management links open directly in your browser.

Read the [configuration guide](docs/setup.md) or [troubleshooting notes](docs/troubleshooting.md). When [reporting an issue](https://github.com/bracebishop-cell/Nexus-Flow/issues/new/choose), remove credentials, IP addresses, MAC addresses and identifying names from screenshots and logs.

### ISP and WAN address

Select the globe for WAN rates, the current address and its source. Nexus Flow looks for a unique address on the active MikroTik WAN interface. When no matching address is available it can use the public address already reported by MikroTik Cloud. The two addresses can differ behind NAT. The dashboard does not send the address to a lookup service.

In **Setup → Settings → Internet**, enter an ISP display name and an optional WAN IP. Clear the address and save to resume automatic detection. The name defaults to ISP. These settings only affect the dashboard.

### Choose which clients appear

3D Skyline keeps network equipment visible. Use the filter in Overview or Devices. All is the initial view. Online includes idle clients. Active requires a positive upload or download reading. Offline only includes confirmed disconnections. Equipment hides all clients. Narrow by uplink or search by name, IP or MAC. The browser remembers the status, connection and uplink, while searches clear on reload. Zoom for detail and tap for full names. When available, Nexus Flow also reads the local TP-Link Deco client coordinator. This includes online clients without enabled tracker entities. A restored tracker can recover its connection by MAC. Deco discovery adds no polling or tracker creation. If this integration-specific data is unavailable, Nexus Flow uses the Home Assistant entities alone.

### Inspect a link

Tap a line or its downstream device. Mint shows download and blue shows upload. Each direction has its own source. A dash means the rate is unavailable. A zero is a valid reading.

| Source | How to read it |
| --- | --- |
| WAN sensor | Gateway internet traffic, kept separate from LAN estimates |
| Mapped sensor | Your dedicated directional rate sensor from Setup |
| Deco client or MikroTik client | Traffic reported for a tracked device |
| Estimated | Local Deco client subtotal plus the branches below it, each counted once |
| Partial estimate | Some readings or client counts are missing |

For a dedicated **router LAN port** feeding a Deco, map **TX to download** and **RX to upload** on that Deco. Use rate sensors such as kB/s or Mbit/s. Keep shared bridges, mesh-wide totals and cumulative byte counters out of individual link mappings. For WAN, RX is download and TX is upload.

If a node subtotal is missing, Nexus Flow falls back to known clients. Check each uplink in Setup. Unassigned nodes cannot contribute to an upstream estimate. Local transfers, missing devices and polling delays can make estimates differ from physical port readings. Amber highlights a direction reaching 80% of reported negotiated speed, which alone cannot diagnose congestion.

The link chart keeps up to 60 minute samples in memory for the first 256 devices and resets on restart. Peaks are sampled. Rankings use the combined reported rates of online tracked clients. Enable client trackers in your source integration to see names.

**Testing** · Version 0.5.0 was tested with simulated entities on Home Assistant Core 2026.2.3. Live hardware and the iOS companion app still need verification.

## Installation and support

For a manual install, open [Releases](https://github.com/bracebishop-cell/Nexus-Flow/releases) and follow the [installation and rollback guide](docs/updates.md). To register the repository manually, use `https://github.com/bracebishop-cell/Nexus-Flow` with category **Integration**.

[Add Nexus Flow to Home Assistant](https://my.home-assistant.io/redirect/config_flow_start/?domain=nexus_flow) · [Report a problem](https://github.com/bracebishop-cell/Nexus-Flow/issues/new/choose) · [Development checks](AGENTS.md)

## License

[MIT](LICENSE) covers the original project code. Third-party components retain their own licences.
