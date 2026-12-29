"""Automatic settings must be reversible and conservative."""

import unittest
from test_network import build
from nf_test.automatic import network_defaults, resolve, external_ping


def sensor(key, source="ping", **fields):
    return dict(id=key, source=source, state="on", a={}, name=key, last=0, **fields)


class Automatic(unittest.TestCase):
    def test_local_network(self):
        adapters = [
            dict(enabled=True, ipv4=[dict(address="192.168.15.2", network_prefix=23)])
        ]
        self.assertEqual(
            network_defaults("192.168.14.1", adapters),
            dict(
                host="192.168.14.1",
                exporter="192.168.14.1",
                bind="192.168.15.2",
                networks="192.168.14.0/23",
            ),
        )
        adapters[0]["ipv4"].append(dict(address="192.168.14.22", network_prefix=24))
        self.assertNotIn("bind", network_defaults("192.168.14.1", adapters))
        self.assertEqual(network_defaults("example.org", adapters), {})

    def test_ping(self):
        one = sensor("binary_sensor.wan", ping_host="1.1.1.1")
        lat = sensor("sensor.lat", ping_host="1.1.1.1", ping_key="round_trip_time_avg")
        lat.update(state="13", a={"unit_of_measurement": "ms"})
        rows = [one, lat, sensor("binary_sensor.local", ping_host="192.168.1.1")]
        self.assertEqual(
            external_ping(rows), dict(internet=one["id"], latency=lat["id"])
        )
        self.assertEqual(build(rows, {})[1]["latency"], [13, "ms"])
        self.assertEqual(
            build(rows, {"map": {"internet": "binary_sensor.local"}})[1]["internet"],
            "Online",
        )
        self.assertIsNone(build(rows, {"intel": {"auto": False}})[1]["latency"])
        rows.append(sensor("binary_sensor.other", ping_host="8.8.8.8"))
        self.assertEqual(external_ping(rows), {})

    def test_services(self):
        rows = [
            sensor("sensor.gate_camera_fps", "frigate"),
            sensor("sensor.deck_channel", "tplink_deco", ha_device="unit"),
            sensor("device_tracker.deck", "tplink_deco", ha_device="unit"),
            sensor("binary_sensor.grid_connected", "test"),
        ]
        nodes = [
            dict(id="cam", role="client", name="Gate"),
            dict(id="device_tracker.deck", role="deco"),
        ]
        cfg = {"intel": {"Power": ["sensor.manual"]}}
        effective, a = resolve(rows, nodes, cfg)
        self.assertEqual(effective["intel"]["Power"], ["sensor.manual"])
        self.assertNotIn("Camera", a)
        self.assertEqual(a["streams"], {"cam": rows[0]["id"]})
        self.assertEqual(a["radio"][nodes[1]["id"]]["channel"], rows[1]["id"])
        self.assertEqual(cfg, {"intel": {"Power": ["sensor.manual"]}})
        rows.append(sensor("sensor.second_channel", "tplink_deco", ha_device="unit"))
        nodes.append(dict(id="cam2", role="client", name="Gate"))
        self.assertEqual(resolve(rows, nodes, cfg)[1], {"Camera": [rows[0]["id"]]})


class AddressEvidence(unittest.TestCase):
    def test_confirmed_and_ambiguous_arp(self):
        from nf_test.probes import match_addresses, FocusChecks

        node = dict(id="phone", mac="aa-bb-cc-11-22-33")
        row = {"address": "10.0.0.20", "mac-address": "AA:BB:CC:11:22:33", "status": "reachable"}
        tables = {"arp": [row]}
        match_addresses([node], tables, 91)
        self.assertNotIn("ip", node)
        match_addresses([node], tables, 45)
        self.assertTrue(node.pop("arp_match"))
        self.assertEqual(node["ip"], row["address"])
        tables["arp"].append({**row, "mac-address": "00:11:22:33:44:55"})
        match_addresses([node], tables, 1)
        self.assertTrue(node["address_conflict"])
        focus = FocusChecks()
        focus.refresh([node])
        self.assertFalse(focus.targets)
