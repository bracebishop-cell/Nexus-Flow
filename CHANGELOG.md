# Release notes

## [0.1.0](https://github.com/bracebishop-cell/Nexus-Flow/releases/tag/0.1.0)

First public release for Home Assistant administrators.

- Explore the network in 3D Skyline, 3D Orbit and 2D.
- Merge duplicate device trackers by MAC address and map missing uplinks manually.
- Inspect clients, trace connections and open verified management URLs.
- Track WAN rates, latency, packet loss and recent network changes.
- Group offline notifications by upstream fault and save preferences in Home Assistant.

### Known limitations

The topology depends on the installed integrations and the fields they expose. There is no active network scan. The first release uses persistent Home Assistant notifications and does not send phone push alerts. A tracker that reports a stale online value can still appear healthy.
