# Build your network

**Setup** edits the shared network in Home Assistant. **Overview** displays the saved result. The editor changes the dashboard only. It never reconfigures an address, switch port or access point on your equipment.

## Automatic monitoring

Start with **Setup → Automatic data**. Existing Home Assistant entities work without router credentials. To read additional tables, open **Settings → Devices & services → Nexus Flow → Configure**, enable **Read RouterOS directly** and enter the host and dedicated read-only credentials in Home Assistant. Choose verified API-SSL (default 8729) or enable **Use standard API without a certificate** for a private IPv4 address (unencrypted TCP 8728). See [connection requirements](device-intelligence.md). A connected reader shows the accessible tables. Allow two successful polls for port speeds.

Select a device to see a snapshot of its readings. Reopen it to refresh. Leave **Manual sensor overrides** blank unless you want to select a specific source. If the bridge learned a MAC on a port, the editor shows that port and its total traffic when available. This can include many devices. For directly attached network equipment, select the router as the upstream device and pick its actual interface from the port suggestions to use its rates and health. LAN transmit is downstream. WAN receive is download. A port behind another switch requires evidence from that switch or a manual connection.

Home Assistant Ping average round-trip time and loss sensors are matched by exact private IPv4 address when a single node uses it and the sensor reported within 150 seconds. Enable the desired Ping entities if disabled. Alternatively, check **Ping** to copy the detected address into the fixed override. Only do this for a reserved or static IP. Clear the fixed override under **Address and management** to return to automatic addressing.

## Work in 3D

The editor starts with equipment visible. Turn on **Clients** for endpoints or find a device by name, IP or MAC in the list.

- **Select** a model, its label or a cable to edit. Swipe up or down to browse. A horizontal drag rotates the models or pans a zoomed canvas. Use the zoom buttons or Ctrl + wheel. **Reset** returns to the start.
- **Connect** starts at the downstream device. Tap it and then tap its upstream equipment, or drag from the first device to the second. When editing a device, use **Pick uplink on map**. Check the highlighted path, choose the medium, enter the port on each end and select **Save network**. Choose Unassigned in the uplink field to disconnect.
- **Move** reorders devices with the same parent. Drag to another sibling to move the whole branch. Older saved positions determine order. Connections share endpoints at devices. Separate tracks keep them clear of unrelated branches. **Undo** steps back through position changes. **Auto layout** clears manual positions. Select **Save layout** to share positions across Home Assistant. While a device is open, **Save network** also saves layout edits. Cancel discards edits to that device.
- **Overview** uses the saved connections and arranges its own paths to fit the display. Moving a model in Setup alone never changes physical or logical connectivity.

## Identify a client

In Setup select a client and check **Device type & 3D model**. The preview updates as you select a manual model. Save the device to apply the override. Select Automatic to resume detection. In Overview, open **Device information** for the model evidence.

Specific model names, reported types, icons, hostnames, device names and current service announcements guide identification. A previously identified MAC can retain its last match. The offline MAC vendor database provides lower-confidence hints for selected manufacturers. Broad vendors such as Apple and Samsung alone leave the model unclassified. Locally administered MACs skip vendor prefix lookup. A vendor hint can be wrong, especially with replacement adapters and virtual machines. Device type and network role are separate. Assign a network role before using a client as an uplink.

## Example

1. Open **Setup → + Equipment**. Name the switch, choose Switch, select the gateway and enter the upstream port, such as ether3. Enter the switch port used for this cable, such as 1. Add a label and capacity in Mbps if known. Save.
2. Add a second device as **Access point**. Select the switch as its upstream device. For example, use port 4 on the switch, LAN on the access point and Cat6 as the cable description.
3. Select an existing client. For a stationary wireless camera, select the access point and Wi-Fi. Leave port and cable fields empty. For a wired client select Ethernet or Fibre and enter both ends. Leave roaming clients on Automatic to follow reported associations.
4. Return to Overview. Tap a device to isolate its 3D model. Drag to rotate, use the wheel or pinch to zoom, and open device information, source conflicts or history. Follow a connection by selecting another device along the path. Close returns to the network.

The 3D workspace shows each incoming link. Edit the downstream device to change that link. Ports are free-text labels, unique per device. Use consistent spelling. An equipment name is sufficient for an unmanaged switch. Optional fields include a management URL, fixed IPv4, MAC, tracker, capacity, traffic sensors and dedicated router health interface. Blank fields use available evidence. A static node may show Unknown while still displaying estimates from its children. Assigning a port label does not provide a counter reading.

One upstream path per node is supported. Cycles and conflicting port assignments are rejected. Parallel cables, redundant links and VLAN topology are outside this model. Reassign children before deleting a static parent. Reset overrides to restore automatic handling for a discovered node. Use **Setup → Settings** for WAN, advanced mappings and alerts.

## Source decisions

The Hive module considers individual fields from matching Home Assistant trackers, the Deco coordinator, MikroTik Extended client sensors and the optional RouterOS reader. Other integrations can contribute through a matching MAC or an explicitly mapped presence entity. Network trackers reporting a MAC and router or connection tracking can also appear independently. Matching names or IPs alone never merge clients.

Explicit identity and wiring overrides win. For competing telemetry, the engine scores the source for the field and subtracts a point per 15 seconds of report age, up to 90. Home Assistant report times reflect what Home Assistant received. A provider can still report cached information. Restored tracker snapshots are excluded from comparisons. A single old report can remain the only available evidence. Inspect **Sources and conflicts** for the selected values, timestamps and disagreements. Prefer automatic addressing for changing DHCP leases. Use fixed assignments for managed infrastructure.

## Measure one device

The gateway's WAN latency and loss describe the internet path. Local paths require their own measurements. Under **Setup → device → Path monitoring** choose one or both options.

- Map numeric Home Assistant sensors reporting milliseconds and percent. Confirm the sensors measure the intended endpoint.
- Enter a private IPv4 address you control, reserve it for this device and enable ping. The receiver uses that fixed address until you change or disable it. The integration sends three ICMP echo requests approximately every minute from Home Assistant. Allow up to two minutes after saving for the first reading. Fixed checks start disabled and support 48 selected addresses with four concurrent tests. The address guard accepts RFC 1918 addresses except those ending in .0 or .255. No subnet sweeps are performed.

Explicit sensors take priority over automatic probes. Other readings use the newest usable result per metric. Native ping results expire after 150 seconds. Loss is measured over the latest three requests, so one missed reply is 33.3%. No replies means no measured latency. A sleeping client or firewall may suppress replies. A socket permission error produces an unavailable measurement. Use mapped sensors if your Home Assistant host cannot send ICMP. A ping measures the whole path, including intermediate switches and wireless hops. Use interface counters and radio readings to narrow down the cause.

## Detected values

Fields marked **Detected** follow live sources until edited. Clear a saved override to return to automatic detection on the next refresh. A detected IP becomes fixed when you enable Ping. A learned bridge port may lead to a switch serving multiple clients. Confirm a direct connection only when you know the cable. Choose a dedicated port for aggregate measurements only when it serves that branch. New equipment gets a suggested network role from the selected model. Choose the role manually to override it.

## Monitor a path

Open a device and expand **Link quality**. The score is a heuristic based on available delay, loss, signal, load and warnings. It can be unavailable. A low score or shared failure is a troubleshooting lead. A ping measures the entire route from Home Assistant and cannot isolate one cable. Short outages between minute samples can be missed. Changing the parent or monitored interface starts a new series.

- **Analytics → Health** ranks equipment to check first. Three observed port transitions within 30 minutes flag a possible flap. Signal, latency and loss changes compare the first and last three of up to ten recent readings. A loaded connection can increase delay.
- **Analytics → Internet** shows coverage and outages. Print or save a PDF in a browser supporting print. WAN address history retains up to 30 changes. Hourly medians use up to 180 minute samples per hour of day over 30 days. The anomaly check starts after 30 readings in that hour.
- **Analytics → Inventory** lists firmware when reported. Mark clients Trusted or Guest in Setup. Approval records your review and has no effect on network access. Events records changed sections and device field names.
- **Setup → Settings → Internet** accepts up to eight existing reachability binary sensors. A DNS hostname enables one resolver check each minute. Caching can affect timing. Selecting a Speedtest.net sensor requests a refresh once a day at the chosen local hour. Home Assistant must be running then. This can use significant bandwidth. The source integration can have its own schedule.
- **Setup → device → Manual sensor overrides** can attach up to 12 existing Home Assistant SNMP sensor readings. Configure SNMP in Home Assistant first.

Under **Settings → Devices & services → Nexus Flow**, find network health, online, active and unreviewed clients, WAN throughput, latency, loss, utilisation, sampled uptime, DNS timing, weakest measured link and per-equipment quality sensors. Binary sensors cover outage, degraded network, newly observed clients, camera trouble and DNS failure. For example, trigger an automation when a monitored AP quality score stays below 60 for five minutes. Check for unavailable readings separately.


## Live ping in focus mode

Tap a device in Overview or Devices to start an immediate check from Home Assistant. The latest ten attempts determine loss. Only replies contribute to mean ping. The device needs a unique private IPv4 address. No replies may indicate ICMP filtering or a sleeping device. A host permission error is shown separately.

The faster focus checks stop on exit, cable trace or when the panel is hidden. Focus readings are temporary. The separate per-minute Ping checkbox remains available for ongoing monitoring of reserved addresses.

## Automatic link health

**Setup → Settings → Monitoring → Automatic link health** is enabled by default. Home Assistant runs the checks once for all dashboards, including when no dashboard is open. Turning it off leaves fixed checks, sensor readings and focus mode available.

Every 15 seconds the scheduler selects up to 12 due paths, oldest first, with up to four automatic tests in parallel. Each test uses three ICMP requests. A typical network with up to 48 paths refreshes in about a minute. Larger networks can take longer. The open Overview reads the latest results every ten seconds. Automatic results expire after 150 seconds and are discarded when a device changes address or path.

Eligible targets are known equipment and clients reported online or confirmed by recent ARP data. A unique private IPv4 address is required. Addresses ending in .0 or .255, address conflicts, separately scheduled devices and devices with both manual path sensors assigned are skipped. No subnet scan is performed.

A failed reply can indicate filtering or sleep. Inspect the device to compare the faster live test with the background readings and port evidence. A successful ping measures the path from Home Assistant. It cannot isolate a cable fault.
