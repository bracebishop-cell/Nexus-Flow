"""Check adapter routing and stale data without Home Assistant."""
from datetime import datetime, timezone
import importlib.util
from pathlib import Path
from types import SimpleNamespace as Box
import unittest

spec = importlib.util.spec_from_file_location("hive_feed", Path(__file__).resolve().parents[1] / "custom_components/nexus_flow/data_hive.py")
feed = importlib.util.module_from_spec(spec)
spec.loader.exec_module(feed)


class TestHiveFeed(unittest.TestCase):
    def setUp(self):
        self.ap = Box(entry_id="old", data={})
        self.mesh = Box(entry_id="mesh", data={"provider":"deco"})
        self.router = Box(entry_id="mt", data={"provider":"mikrotik", "host":"192.168.1.1"},
                          runtime_data=Box(last_update_success=True, data={
                              "polled_at":datetime.fromtimestamp(1000, timezone.utc),
                              "router_tables":{"ports":[]}}))

    def test_adapt(self):
        entries = [self.ap, self.mesh, self.router]
        rows = [dict(entry=e.entry_id, source="nexus_data_hive", uid="mt_system_cpu_load") for e in entries]
        self.assertEqual(feed.adapt(rows, entries), [self.ap])
        self.assertEqual([r["source"] for r in rows], ["nexus_data_hive", "tplink_deco", "mikrotik_extended"])
        self.assertEqual(rows[-1]["uid"], "system_cpu_load")

    def test_source(self):
        self.assertEqual(feed.router_feed([self.mesh,self.router], 1010)[0], {"ports":[]})
        self.assertIsNone(feed.router_feed([self.router,self.router], 1010))
        self.assertEqual(feed.router_feed([self.router], 1151)[0], {})
        self.assertIsNone(feed.router_feed([self.router], 1010, "192.168.1.2"))
        self.router.runtime_data.last_update_success = False
        self.assertEqual(feed.router_feed([self.router], 1010)[0], {})

    def test_status_redaction(self):
        self.router.title = "Gateway"
        self.router.data["password"] = "never expose"
        self.assertEqual(feed.source_status([self.router], 1015),
                         [{"title":"Gateway", "current":True, "age":15}])
        self.assertFalse(feed.source_status([self.router], 1151)[0]["current"])

    def test_startup_reserves_router(self):
        del self.router.runtime_data
        self.assertEqual(feed.router_feed([self.router],1010,"192.168.1.1"),({},0,"192.168.1.1"))
        self.router.disabled_by = "user"
        self.assertIsNone(feed.router_feed([self.router],1010))

    def test_hive_owns_freshness(self):
        row = dict(source="nexus_data_hive", entry="mesh", state="home",
                   id="device_tracker.mesh", a={"master":True,"ip":"192.168.1.2",
                                                "deco_model":"S4","firmware":"test"})
        self.mesh.runtime_data = Box(network_snapshot=lambda now: {"current":now < 30})
        fresh, stale = dict(row), dict(row)
        feed.adapt([fresh], [self.mesh], 20)
        feed.adapt([stale], [self.mesh], 31)
        self.assertEqual(fresh["a"]["device_model"],"S4")
        self.assertEqual(fresh["a"]["sw_version"],"test")
        self.assertEqual(stale["state"],"unavailable")
        self.assertEqual(stale["a"],{"master":True})

    def test_empty_registry_and_existing_ids(self):
        self.router.title = "MikroTik"
        self.router.runtime_data.data.update(
            router_tables={"resource":[{"board-name":"Test board","version":"7"}],
                           "identity":[{"name":"Lab router"}]},
            readings={"system_cpu_load":("CPU",23,"%",{})},
            stations=[{"MacAddress":"02:11:22:33:44:55","IpAddress":"192.168.1.42"}],
        )
        for rows in ([], [dict(id="sensor.renamed", source="nexus_data_hive",
                               uid="mt_system_cpu_load",entry="mt",name="Custom CPU")]):
            original = bool(rows)
            feed.add_cached_records(rows,[self.router],1001)
            feed.adapt(rows,[self.router],1001)
            self.assertEqual(len(rows),3)
            sensor = next(r for r in rows if r["id"].startswith("sensor."))
            self.assertEqual(sensor["state"],"23")
            self.assertEqual(sensor["uid"],"system_cpu_load")
            if original:
                self.assertEqual(sensor["id"],"sensor.renamed")
            node = {"id":"gateway"}
            feed.apply_gateway(node,rows,{"sources":{"automatic":{}}},{},"192.168.1.1")
            self.assertEqual((node["name"],node["model"],node["status"]),
                             ("Lab router","Test board","Online"))
            self.assertEqual(node["firmware"],"7")

    def test_select_and_stale_gateway(self):
        self.router.title = "Router"
        other = Box(entry_id="second",title="Backup",
                    data={"provider":"mikrotik","host":"192.168.1.2"})
        entries = [other, self.router]
        self.assertIsNone(feed.router_feed(entries,1001))
        self.assertEqual(feed.router_feed(entries,1001,"192.168.1.2","hive_router.mt")[2],
                         "192.168.1.1")
        rows = []
        feed.add_cached_records(rows,entries,1200)
        self.assertEqual([r["state"] for r in rows],["unknown","unknown"])
        self.assertFalse(any(r.get("hive_cached") for r in rows))

    def test_direct_deco(self):
        self.mesh.title = "Mesh"
        self.mesh.runtime_data = Box(last_update_success=True,data={
            "polled_at":datetime.fromtimestamp(1000,timezone.utc),
            "stations":[{"MacAddress":"02:11:22:33:44:56","attrs":{
                "device_type":"deco","master":True,"deco_model":"S4"}}]})
        rows=[]
        feed.add_cached_records(rows,[self.mesh],1020)
        feed.adapt(rows,[self.mesh],1020)
        self.assertEqual(rows[0]["source"],"tplink_deco")
        self.assertEqual(rows[0]["a"]["device_model"],"S4")
