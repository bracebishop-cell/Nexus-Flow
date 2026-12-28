# Device profiles and link health

## Find a problem

Open **Devices → Filter → Link issues** for Down and Warning links. Tap a row for the device, its upstream connection, available measurements and recent history. The router row covers the ISP path. **Router ports** shows port totals, including unmapped ports. An unplugged spare port can show Down.

On Overview, use **Filter → Connection** to isolate Wi-Fi, Ethernet, unknown connections or clients with link warnings and down links. Combine this with Active for clients transferring data. Leave status on All to catch silent or disconnected clients. Equipment stays visible. The full Links list remains independent of client filters.

| Map cue | Meaning |
| --- | --- |
| Blue dashed line and radio icon | Wi-Fi |
| Mint solid line and plug icon | Ethernet |
| Grey dots | Medium unknown |
| Violet dotted line | Inferred path |
| Amber line | Check the measurements |
| Red line | Offline device or down link |

Selected paths are highlighted. A router-side Ethernet port can lead to another access point. Prefer the association reported by Deco for the final wireless hop. A bridge entry alone cannot identify a downstream radio. An unknown medium stays unlabelled.

## Get useful readings

1. In **Settings → Devices & services → MikroTik Extended → Configure**, choose **Custom**. Keep **Interface entities** and **Port traffic sensors** enabled. Enable **Port tracker sensors** and **Port error counters**.
2. Under **Settings → Devices & services → Entities**, include disabled entities and check the relevant ports. Enable RX and TX errors and drops if needed. Check that the entities report numbers. **Track network devices** adds client identities and can create many entities. Port control switches are unnecessary.
3. In Nexus Flow, open **Setup**. For a dedicated wired uplink, select its **Manual sensor overrides → Dedicated router interface** and save. Automatic uses the detected WAN for the router or an unambiguous mapped port traffic sensor for a device. Keep shared uplinks on the upstream equipment. Mapping the same port to every phone would repeat a shared fault on every client.
4. For Wi-Fi, enable client tracking and any available signal readings in the integration serving that radio. MikroTik cannot supply individual signal readings for clients on a separate Deco radio. If only a connection band is available, the map can show Wi-Fi while health stays Unknown.

## How health is evaluated

The first counter sample sets a baseline. A counter decrease resets it. Increases in errors or drops and port state changes stay flagged for five minutes. The latest increase of each type is shown. Check both ends of a cable for recurring errors. Drops can occur during congestion. Neither measurement proves the cause.

Warnings also cover signal at or below −75 dBm, TX quality below 60%, estimated load at or above 80% of known capacity, WAN loss above 2% and WAN latency above 100 ms. These thresholds are diagnostic hints. WAN measurements apply only to the router path. There are no per-client ping probes.

**OK** covers only listed measurements. **Unknown** means none are usable. **Offline** describes a device state. **Down** reflects a down port or offline internet path. Check **Analytics → Events** for changes. Existing offline notifications remain separate.

## Device identity and history

Open a client to inspect available hostname, manufacturer, model, firmware, services, addresses and connection details. The integration uses current Home Assistant entities, the device registry, cached mDNS services and an offline MAC vendor database. Locally administered addresses skip vendor lookup. Models, names and services suggest categories. Correct the name or icon with **Edit device mapping**.

Profiles are keyed by MAC. A private address change may create a new profile. Review similar names in the details panel. Marking a match records your decision and keeps the two traffic histories separate. The device list includes previously seen clients under an unfiltered All view.

Nexus Flow samples presence and traffic every 15 seconds. Online duration starts from observed presence. Daily transfer estimates integrate consecutive Mbps samples and skip missing readings, intervals longer than 60 seconds and day boundaries. Profiles keep up to 14 daily estimates and 40 changes including IP, uplink, status and alert changes. Absent profiles expire after 90 days or sooner under the 1,024-profile limit. Local settings, addresses and history are part of Home Assistant storage. Protect backups accordingly.

## Optional direct MikroTik reader

Existing setups can continue using Home Assistant entities alone. For extra evidence, go to **Settings → Devices & services → Nexus Flow → Configure**. Use a dedicated account with read and API access only. By default the reader uses API-SSL, defaults to port 8729 and verifies the certificate against the Home Assistant environment's trust store. Use a matching hostname. Restrict access to Home Assistant on the trusted LAN. For a trusted private IPv4 network you can explicitly choose **Use standard API without a certificate**. This always uses TCP 8728 and ignores the API-SSL port. Credentials and telemetry travel in cleartext. Restrict the service to authorized hosts and keep it off the WAN. A certificate error never switches modes automatically.

Enter credentials only in Home Assistant. They are saved in the integration's config entry. Turning the option off and submitting clears the connection options. Existing backups may retain earlier values.

Every 45 seconds the reader requests selected fields from DHCP leases, ARP, bridge hosts, Wi-Fi and legacy wireless registrations and interfaces. Unsupported tables are skipped. No router settings are written. A bound lease alone does not establish presence. Reachable ARP or a live registration can provide positive evidence. A failed read clears the direct snapshot and leaves Home Assistant sources available.

## Huawei Router 5G Monitor in access point mode

Nexus Flow reads [Huawei Router 5G Monitor](https://github.com/PlayFaster/ha-huawei-router-5g-monitor) through Home Assistant. It treats each Huawei entry as an access point, leaving the MikroTik as gateway. There is no second login. The adapter reads the existing snapshot and selected sensor states. It does not call Huawei services or import SMS content.

- Open Devices and tap the AP. Device information includes available model, firmware, last boot, reported host counts and Wi-Fi radio status. A Huawei integration warning indicates a problem with data collection. It does not by itself mean that the AP is down.
- In Setup, select the AP to rename it or confirm its actual upstream device and port. Until you assign the cable, its gateway path is inferred. A manual device with a matching MAC can share the detected readings.
- The adapter can use a recent coordinator snapshot even without separate client trackers. It looks for active wireless stations or recent connected trackers marked wireless. Snapshot observations expire after five minutes. Matching MACs share a device. Explicit assignments take precedence.
- A LAN host count can include hosts elsewhere on the same network. Counts alone cannot identify which cameras are connected by Wi-Fi. If the firmware exposes no associations, set the client uplink manually in Setup. Cellular signal and mobile data usage do not describe the AP's Wi-Fi health or broadband usage.
