# Set up Nexus Flow

Nexus Flow adds an administrator-only Home Assistant sidebar panel for a MikroTik gateway and TP-Link Deco mesh. Start with existing Home Assistant entities. Optional direct connections and background checks are described in the [monitoring guide](../README.md#automatic-monitoring).


## Select a Data Hive gateway

In Flow → Settings → Data sources, select the MikroTik entry under Data Hive gateway and save. Automatic uses a single eligible router or a matching direct IP. A manual gateway overrides direct polling. Individual sensors and trackers can come from the fresh Hive cache even if they are missing from the Home Assistant entity list. Registered IDs and custom gateway names are preserved.

## Use Nexus Data Hive 1.2.0 or later

Check the sources panel for Monitoring → Nexus Data Hive and the age of each reading. Hive runs the network checks while the Flow integration is loaded. Flow keeps the visual interface, history and settings. Standalone Flow remains supported.

Add one entry for your MikroTik and one for the main Deco under Devices & services → Nexus Data Hive. Disable duplicate polling. Flow reads one Hive router automatically and skips direct polling for a matching router IP. With multiple routers, configure the direct router explicitly. Check manual mappings and confirm the mesh parent links in Setup.

## Install through Home Assistant Marketplace

[![Open Nexus Flow in Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=bracebishop-cell&repository=Nexus-Flow&category=integration)

1. Open the badge in an administrator account with GitHub connected to Marketplace. Review the custom repository and install **Nexus Flow**.
2. Restart Home Assistant if prompted.
3. [Start Nexus Flow setup](https://my.home-assistant.io/redirect/config_flow_start/?domain=nexus_flow) or open **Settings → Devices & services → Add integration → Nexus Flow**.
4. Open **Nexus Flow → Setup → Settings** from the sidebar. Save monitoring before changing individual devices. Each save refreshes both forms.

For older installations with HACS, [open the HACS repository](https://my.home-assistant.io/redirect/hacs_repository/?owner=bracebishop-cell&repository=Nexus-Flow&category=integration) or add `https://github.com/bracebishop-cell/Nexus-Flow` as a custom repository of type **Integration**.

## Connect your existing integrations

Open Nexus Flow → Setup → Settings. The source cards count the enabled sensor, binary sensor and tracker states for each supported integration. Counts represent entities, not unique devices. The dashboard uses registry identifiers and keeps working when an entity is renamed. The code was checked against [dkwolf1/ha-deco 4.9.1](https://github.com/dkwolf1/ha-deco/tree/1cd62f53b01828e6e5544ed5a989a85c668d1c74) and [Csontikka/ha-mikrotik-extended 0.19.0-beta.1](https://github.com/Csontikka/ha-mikrotik-extended/tree/afe3ba5140b8f367c592cad581748be4c8a3da3e). These versions are reference points, not minimum requirements.

### MikroTik Extended

- For a single router, CPU load, memory usage, temperature and uptime are matched automatically. Uptime may be a boot timestamp. System telemetry indicates that the router is reporting. Use an explicit connectivity sensor for independent reachability.
- Enable Active WAN and port traffic RX and TX on the WAN interfaces. A single matching active route selects the WAN rates. For multiple active interfaces, routers or missing route data, map sensors manually.
- Enable host trackers and optional client traffic sensors to see individual hosts. RX and TX link speeds are displayed separately from measured usage. Router-only clients appear under their logical gateway. This does not establish a direct cable connection.
- Netwatch connectivity can be selected manually when it monitors an appropriate external target.

### TP-Link Deco

- Enable node and client trackers. A node availability binary sensor can represent a missing node tracker. Active operating mode or mesh total sensors can identify the main Deco. Violet dotted paths represent inferred connections. Confirm physical paths in Device mapping.
- Enable optional node diagnostics for backhaul speed, maximum speed, CPU, memory, client count and node totals. Radio levels retain their source scale.
- Matching client MACs appear once. Deco supplies the preferred attachment and client rates. MikroTik supplies additional interface and traffic details. The rates are not added together. A manual uplink overrides association changes.
- By default, internet status can use the main Deco reading. An independent external probe is preferable if the Deco operates as an access point.

### Manual overrides

Clear a source field and save monitoring to restore automatic detection. Existing overrides survive upgrades.

## Connect the readings

| Field | Select |
|---|---|
| Gateway connectivity | A binary sensor or tracker that reports router reachability. An Ethernet link sensor only measures its own port. |
| Internet reachability | A separate external reachability binary sensor. When blank, the main Deco internet reading is used if available. |
| WAN download / upload | MikroTik WAN receive / transmit rates on the same internet-facing interface. Pick rates such as bit/s, Mbps, kB/s or MiB/s. Cumulative byte counters are ignored. |
| Latency / packet loss | External probe sensors in ms and %. |
| CPU, memory, temperature, uptime | Existing MikroTik sensor readings with their original units. |

Nexus Flow discovers enabled device trackers from supported MikroTik and Deco platforms. Devices with the same MAC are combined, normally preferring Deco association data. Randomised addresses may appear as different clients. Only online/offline style states are interpreted as connectivity. Unknown stays unknown.

In Setup, choose a device or Link or restore an entity. Set the main Deco role first and save. Set satellite Deco roles and verify each parent. Leave the parent on Automatic for roaming clients. Set Unassigned for an uncertain connection. An explicit parent overrides roaming. The main Deco defaults to the gateway. Explicitly unassigned devices have no line. A dotted line means the uplink is known but the medium is unclear. Give generic clients a recognisable name and icon. Use Hide for devices you don't want displayed. Reset override removes manual settings for the selected entity.

## Use the dashboard

- Overview opens in 3D Skyline with 3D models. Drag to rotate, shift-drag or use two fingers to pan, pinch or scroll to zoom. Use Reset after zooming or changing orientation. Select the filter in Overview or Devices. Choose Active to show clients reporting traffic or Online to include idle connections. Clear filters restores every detected device except those explicitly hidden in Setup. Network equipment stays on the map. Pinch to zoom for crowded labels. Unassigned clients stay visible without a guessed line.
- Select a name or device to highlight its path. Click devices in the path to inspect upstream equipment. If a label is crowded, use Devices to search by name, IP, entity or MAC.
- When a registry configuration URL is available, inspect it before opening. Otherwise expand Edit in setup → Address and management and enter a verified http or https address including the port and path if needed. Never embed credentials. Open web interface launches the address directly from your browser. Your phone or laptop needs a working route to the device. Some Deco models use one shared page or an app. Nexus Flow cannot create a web interface on such devices.
- Animated traffic uses reported client rates. The animation shows direction and relative intensity, not individual packets. Devices without supported rate measurements have static links. The overall WAN reading is independent of per-client readings.
- Open Devices and select the router for interface counters and sensors. Analytics → Events keeps up to 150 recent transitions. Analytics → Health shows the score breakdown and recent readings.
- Notifications are off initially. Enable them in Settings to get a persistent Home Assistant notification after two minutes offline for infrastructure, mapped internet or clients marked critical. An offline ancestor groups downstream faults. This release does not send mobile push messages.
- The dashboard refreshes about every 10 seconds while visible. The backend checks state changes every 15 seconds. Short transitions may not be captured. A stale source still reporting Online cannot be distinguished from an unchanged healthy source. No independent internet probes run inside Nexus Flow.

## Troubleshooting and privacy

If a tab looks empty, confirm the original integration has enabled entities in Developer tools → States. Add a tracker manually if its platform or attributes differ. Missing or unsupported metrics display a dash. Home Assistant administrator access is required. Refresh after updates. For setup problems check Settings → System → Logs for nexus_flow.

All shared settings, recent samples, device names and events are stored locally in Home Assistant storage. Removing the integration through Devices & services clears its storage. To uninstall, remove the entry first, then the nexus_flow directory and restart. This leaves the existing MikroTik and Deco integrations intact.

## Validation

Tested in an isolated Home Assistant Core 2026.2.3 environment with simulated entity data, loopback networking and a stub for local adapter detection. The tests used a 3.13 Python environment with a compatible newer lru-dict dependency and a Chromium browser at desktop and mobile widths. Live hardware, the iOS companion app, and other Core versions were not tested. The tests folder contains standalone mapping tests. Run them with `python -m unittest discover -s tests` from the extracted project root. Only the nexus_flow folder is required on the server.


## Internet provider

Enable **Interface entities**, **Port traffic sensors** and **Route sensors** in MikroTik Extended. Check that Active WAN and the IP Address entity for that interface are enabled. A manual WAN IP or ISP name can be saved under Settings → Internet. Clear the IP to resume detection. Manual IP entry does not select traffic sensors. Use Source mappings for that.

The globe uses the same WAN measurements as the gateway. Tap it for the full IP and data source. Open More to reach Router, Mesh and Events. Analytics contains the health details. Use Reset to return to the default viewing angle if a rotated view puts links behind devices.

## Automatic setup

Review **Setup → Settings → Data sources** first. Leave sensor overrides blank to use automatic matching. With a single identifiable MikroTik entry and matching enabled LAN adapter, the optional integration options form suggests the router and exporter address, local receiver address and subnet. Confirm them against the actual export source. Enter credentials locally. Listener activation and scheduled checks remain explicit choices.

## Backup and restore

Save your edits, then open **Setup → Settings → Backup & restore → Download backup**. Keep the JSON private. It includes configured equipment, links, addresses, dashboard positions, overrides, monitoring preferences and management URLs. Integration credentials and connection options, observed history and browser-local floor plans are separate. Keep a Home Assistant backup for those server-side settings.

Use **Choose backup** with a trusted Nexus Flow JSON file up to 8 MB. Review the device counts and enabled checks. **Restore shared settings** replaces settings for all users after confirmation. **Undo last restore** keeps one previous configuration and replaces subsequent changes when applied. After moving to a new installation, check entity IDs and network addresses. Automatic mappings are recalculated against available sources.

With Hive 1.2.1 and Flow 1.5.1 a matching enabled Hive entry owns the router connection during startup and reconnects. Open link details for the last recorded reply and repeated attempts.

### Reading the inventory

Open Devices to compare equipment, clients and previously seen trackers. Select Show all clients on Overview to clear saved filters. Active requires measured traffic. Settings → Data sources shows per-hub records and Deco location coverage. One device can appear in several sources.

### Wireless clients

With Hive 1.3.0, open Devices and look for AP or Radio beside a wireless client. Open the AP and expand Device information for associated clients. Search by AP name to narrow the list. The ARP reply age is measured when the dashboard refreshes.

### Reading client paths

Settings → Data sources shows online paths and the number of Deco nodes that replied. Dashed inferred paths can represent mesh membership, a recent node or a route through the gateway. Devices shows the evidence for each path.
