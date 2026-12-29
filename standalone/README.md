# Nexus AP 1.0.0

A standalone local Home Assistant integration for Huawei / TD Tech access points using the HiLink web API. It works without Nexus Flow and without Huawei Router 5G Monitor. The intended use is LAN monitoring in access point mode. Firmware support varies. The IC5980 test used simulated responses.

## Install

1. [Download Nexus AP 1.0.0](https://github.com/bracebishop-cell/Nexus-Flow/raw/main/standalone/Nexus-AP-1.0.0.zip). Extract the ZIP and copy the entire `nexus_ap` folder into `/config/custom_components/`. Check for `/config/custom_components/nexus_ap/manifest.json`. The Nexus Flow HACS update alone does not install this standalone package.
2. Disable any old Huawei polling entry first to avoid competing logins. Keep it available until you have checked the replacement. Automations using the old entity IDs need updating.
3. Restart Home Assistant. Go to **Settings → Devices & services → Add integration → Nexus AP**. Use the AP's own LAN web address and local web login. Use a fixed private IPv4 address. You can include a port and scheme. A bare IP uses unencrypted HTTP. Prefer HTTPS with a trusted certificate matching the host. Redirects are rejected, so enter the final origin directly.
4. Review **Last successful poll**, **Association data**, **Identified Wi-Fi clients**, **Reported Wi-Fi users** and **Active LAN records**. The association sensor lists the tables that responded. The poll interval is 90 seconds. Clients with wireless evidence get trackers. A tracker describes association with this AP and can go away when a phone roams elsewhere.
5. Optional **Nexus Flow 1.2.1** or later picks up the AP automatically. A previous Huawei entry with the same MAC can supply the saved topology ID during setup. Recheck the uplink and manual assignments. Disable or remove the old entry after verification.

## Reading the results

- The router can include unrelated LAN devices in its host table. Nexus AP only attaches Wi-Fi clients reported by a wireless host list or an active LAN record with a wireless interface. The number of identified clients may differ from the firmware's aggregate Wi-Fi count. Some firmwares omit client identities entirely.
- Nexus Flow lists devices that MikroTik learned on the same bridge port and VLAN. If the cable is dedicated to this AP, set the gateway uplink and dedicated interface in Setup. Unambiguous same-port peers may then appear on an inferred path. This does not establish the final Wi-Fi or Ethernet medium. Leave the dedicated interface blank for a shared switch.
- Login and logout are the only intended session changes. No router settings, SMS or traffic payloads are needed. The integration uses the open-source huawei-lte-api library, and Home Assistant must be able to install it. Some firmware permits one session only. If login fails, close the web UI and disable other pollers before retrying.
- For updates, replace only the nexus_ap folder and restart. Source is in [nexus_ap](nexus_ap). This package is distributed separately from the HACS-managed Nexus Flow folder.
