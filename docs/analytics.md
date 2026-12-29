# Network intelligence

Update Nexus Flow through HACS, restart Home Assistant and refresh the dashboard. Existing mappings continue to work. The new history starts when the update loads. New notifications and the optional UDP receiver start disabled.

## Where to look

| View | What to do |
| --- | --- |
| Overview | Tap a device to isolate its model. Expand Device information to see downstream devices. Filter → Traffic heatmap changes line width and colour using known capacity. Grey indicates missing utilisation. Warnings, selection and outages take priority. |
| Analytics → Health | Expand the health score, inspect possible causes or tap an affected path. A failed upstream node lists devices that might depend on it. Inferred connections can overstate impact. |
| Internet | Review sampled availability, latency, loss, jitter, outage durations and power readings at outage onset. A failed internet check can also mean local equipment or the check itself failed. |
| Traffic | Rank online clients by combined upload and download. Client rates can include local traffic. Compare with WAN saturation and optional flow exports. |
| Devices | Check signal, backhaul, dependencies and channel utilisation for each monitored node. |
| Services | Follow VPN peers, camera streams, critical devices and power state transitions. |
| Replay | Play historical connections, scrub through observations or select one client to follow changes of parent. Inferred paths remain estimates. |
| Floor plan | Choose an image up to 12 MB and place pins by selecting a device and tapping the image. Tap a pin to inspect the live device. Images and pins stay in this browser's local storage. Clear the plan on shared devices. |
| Setup → Settings → Internet | Set ISP speeds and uptime goal. Use Monitoring for alerts and optional sensors. Data sources contains sensor overrides. |

## Set up the data

1. Confirm internet reachability, WAN rates, latency in ms and packet loss in percent under **Setup → Settings → Data sources → Sensor overrides**. See [device and port monitoring](device-intelligence.md). Set both subscribed speeds in Mbps under **Setup → Settings → Internet**. A negotiated Ethernet rate may exceed your internet plan.
2. Add VPN tunnel or peer status, handshake age and upload or download sensors to VPN. For power, choose discrete grid availability, Solar Sentinel or inverter mode sensors. Use comma-separated entity IDs for multiple readings. Power snapshots and recent transitions provide timing evidence only.
3. Add Frigate camera FPS or stream availability. Map a stream directly to its camera under **Link Frigate streams to devices** to include network and upstream health in the alert. Use camera input FPS rather than event detection FPS, which can be zero on a quiet scene.
4. Assign channel numbers and percentage utilisation per radio node where the integration provides them. A busy channel can mean legitimate traffic. Missing data stays unknown. Placement advice depends on actual signal readings. A weak association cannot prove another access point would be better.
5. Mark important clients critical under device mapping and enable existing offline alerts in Settings. These use observed offline states and a two-minute delay. The new-client option creates a Home Assistant persistent notification when a new identity first appears online after initial learning. Private or changed MAC addresses can trigger this.

## Optional MikroTik Traffic Flow

Home Assistant entities alone are sufficient for the rest of Analytics. The optional receiver accepts **IPv4 NetFlow v5**. It is independent of the RouterOS API reader.

- Under **Settings → Devices & services → Nexus Flow → Configure**, enable the receiver. Enter the private Home Assistant IPv4 address on which to listen, the exact MikroTik export source address and all private LAN networks in CIDR notation separated by commas. Include both addresses. The bind address must exist in Home Assistant's network environment.
- In MikroTik Traffic Flow, send version 5 exports to that Home Assistant address on UDP 2055. Choose the relevant routed interfaces. Allow only the exporter on the trusted LAN. UDP exports have no authentication or encryption. Do not expose the port to the internet. The integration never reconfigures the router.
- Check **Analytics → Traffic** for reception. The report covers roughly five minutes of arriving exports. It counts local-to-local records once in LAN totals, and records with one local address under External. An omitted local subnet can appear external. Per-host totals count both local endpoints. Exports can be delayed, sampled, obscured by NAT, duplicated across observation points or absent for switched and accelerated traffic.
- Port numbers suggest a protocol category. Encrypted traffic generally cannot identify a particular application. For a unique online address, MQTT or RTSP can suggest a device type if it is still unclassified. These hints are provisional. Packet payloads are never collected. Remote IPs are held briefly in receiver memory for local aggregation. The receiver discards malformed packets, other source addresses and unsupported versions.

## How to interpret the findings

- Health weights internet by 4, gateway by 3, mesh nodes and critical clients by 2 each, packet loss by 2 and latency by 1. Known equipment warnings receive half credit. Unknown checks are excluded. An excellent score with few measurements has limited coverage.
- A WAN direction reaching 85% of its configured speed triggers a capacity warning. The passive bufferbloat indicator compares mean latency at 80% or higher load with latency at 15% or lower in both directions. It requires five samples in each band and a difference of at least 30 ms. Other factors can also raise latency. Jitter is the mean absolute change between adjacent latency samples.
- Traffic baselines learn by client, direction, local hour and weekday versus weekend. After 30 readings, the alert threshold is the largest of 1 Mbps, three times the adaptive average and five mean absolute deviations above that average. Long quiet periods can trigger a separate activity hint. These findings are statistical clues, not security verdicts.
- A fall of 10 dB between the first and last three signal readings on one parent, repeated disconnections or separate error bursts can flag instability. Five weak readings at or below −75 dBm on one wireless uplink prompt a placement or roaming check. Channel use at 75% raises a warning. These rules cannot predict an exact failure time.
- The local store retains up to 30 calendar days of daily ISP summaries, 128 recent outages, 60 power changes, 96 topology frames from the past 24 hours with up to 256 devices per frame, and learning records for up to 1,024 identities. Frames record changes at minute checks and periodic snapshots. Short events between checks can be missed. A gap ends the observed outage interval. Historical records can include local names and identifiers. Protect Home Assistant backups.

## Activate the 1.1.0 reports

1. In **Setup → Settings → Internet**, enter your subscribed WAN download and upload speeds in Mbps. In the same section, enter the uptime goal. Optionally enable the independent watchdog. Home Assistant tries TCP port 443 on 1.1.1.1, 8.8.8.8 and 9.9.9.9 once per minute, with a four-second timeout. Filtering or routing can affect these results. The separate DNS lookup can help identify resolver trouble.
2. For speed comparisons, choose a Speedtest.net entity. This also requests a daily refresh at the selected local hour. Compare the median of the latest 256 reported readings within 30 days against each configured speed. Sampled availability excludes unknown minutes. These numbers are troubleshooting aids and cannot establish a contractual breach.
3. Enable [Traffic Flow](#optional-mikrotik-traffic-flow) for the four traffic views. Include every internal subnet. Use a short export timeout for timely updates. With a long timeout, active transfers can appear much later. No router settings change during installation.
4. For the globe, supply a licensed GeoLite2 City database from [MaxMind](https://dev.maxmind.com/geoip/geolite2-free-geolocation-data/). Extract the file as `GeoLite2-City.mmdb` beside `configuration.yaml`. Keep the file outside the public www folder and update it periodically. Lookups refresh locally each minute for the largest 512 observed pairs. The globe plots up to 100 approximate outbound destinations. Tap a country to rotate to it. Hosting providers, VPNs, anycast and proxies can obscure the true location. The other traffic views work without this file.
5. For topology enrichment, use the existing optional RouterOS connection. The integration reads the neighbour table and matches exact MAC addresses. A single LLDP match on a physical Ethernet port can supply a provisional uplink. Bridge learning alone does not establish a direct cable. Explicit parent choices take precedence. Managed switch port tiles show assigned ports. Router port speed and duplex display when supplied by interface entities.

**Reading the reports.** A conversation shows the direction of exported records. External endpoints are grouped by country or marked External. Waterfall bars show shares of observed bytes over roughly five minutes. Protocol classes are port hints. WAN usage reaching 85% in either direction triggers the saturation indicator. The largest recent external contributors are candidates to check. They may be delayed relative to the live WAN rate.

**History and privacy.** Raw IPv4 pairs stay in bounded receiver memory for the rolling window, with at most 1,024 pairs per 30-second bucket. Remote addresses are omitted from the panel and persistent storage. The busiest 512 grouped paths are shown. An incomplete window pauses IoT learning. Identified cameras, doorbells, smart home devices, inverters and IoT boards learn from up to 288 five-minute samples over 24 hours. After 12 qualifying samples, uploads above both 5 MB and four times the median or a previously unseen class reaching 100 kB prompt review. Investigate a change before drawing conclusions about its cause.

**Roaming.** A client keeps up to 40 observed AP changes. Only online Wi-Fi observations less than five minutes apart count. Inferred, pinned or disconnected paths break the sequence. Monitoring history is limited to 1,024 client identities and drops observations for clients unseen for seven days.

**Automations.** Use the binary sensors **External checks failed**, **WAN saturation** and **Unusual IoT traffic**. Consider a sustained failure condition before notifying. Inspect the Analytics reports for evidence.

## Automatic matches

Nexus Flow checks available entities at runtime. A single public numeric Ping target can supply internet reachability, average latency and packet loss where those sensors exist. A uniquely named Frigate stream can supply camera FPS. Radio metrics require a matching Home Assistant device. Existing local Ping, Netwatch, VPN and power entities can supply additional observations. Review the matches under **Setup → Settings → Data sources**. A saved assignment takes precedence. Clear the assignment to allow matching again.
