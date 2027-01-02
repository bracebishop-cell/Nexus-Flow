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

    def test_registered_history_deduplicates_by_mac(self):
        def tracker(mac):
            return Box(platform="nexus_data_hive", config_entry_id="mesh",
                       entity_id="device_tracker.test", disabled_by=None, unique_id="mesh_"+mac,
                       name=None, original_name="Lamp")
        one, two = tracker("02:11:22:33:44:55"), tracker("02:11:22:33:44:66")
        archive = []
        feed.add_registered_history(archive, [{"mac":"021122334455"}], [self.mesh], [one,two,two])
        self.assertEqual(len(archive), 1)
        self.assertIsNone(archive[0]["seen"])
        self.assertEqual(archive[0]["mac"], "02:11:22:33:44:66")

    def test_hive_to_flow_topology(self):
        import sys
        from types import ModuleType
        package = ModuleType("flow_test_network")
        package.__path__ = [str(Path(feed.__file__).parent)]
        sys.modules[package.__name__] = package
        from flow_test_network import network

        def station(last, name, **attrs):
            return dict(MacAddress="02:11:22:33:44:"+last, HostName=name, attrs=attrs)
        main = station("01", "Hub", device_type="deco", master=True, internet="connected")
        sat = station("02", "Study", device_type="deco", master=False, parent_mac=main["MacAddress"])
        clients = [station(i, "Camera", device_type="client", parent_mac=None,
                           connection_type="band5", deco_mac=sat["MacAddress"]) for i in ("03","04")]
        self.mesh.title = "Mesh"
        self.mesh.runtime_data = Box(last_update_success=True, data={
            "polled_at":datetime.fromtimestamp(1000, timezone.utc),
            "stations":[main,sat,*clients], "readings":{"cpu_usage":("CPU",22,"%",{})}})
        rows = []
        feed.add_cached_records(rows,[self.mesh],1010)
        feed.adapt(rows,[self.mesh],1010)
        devices, metrics = network.build(rows, {"map":{}, "devices":{}}, now=1010)
        self.assertEqual(metrics["internet"],"Online")
        self.assertEqual(next(d for d in devices if d["role"]=="main")["cpu"],[22,"%"])
        satellite = next(d for d in devices if d["role"]=="deco")
        cameras = [d for d in devices if d["role"]=="client"]
        self.assertEqual(len(cameras),2)
        self.assertTrue(all(d["parent"]==satellite["id"] for d in cameras))

        from flow_test_network.data_hive import apply_associations
        reports = [{"mac":c["mac"], "association":{"name":"Study","source":"Deco",
                    "mac":satellite["mac"],"key":"sat"}} for c in cameras]
        reports[0]["arp_reply_age"] = 0
        cameras[0]["status"] = "Offline"
        apply_associations(devices, {"devices":reports}, {})
        self.assertEqual(cameras[0]["status"], "Online")
        self.assertEqual(cameras[0]["arp_reply_age"], 0)
        self.assertTrue(all(c["ap_name"]=="Study" for c in cameras))
        self.assertTrue(all(c["ap_id"]==satellite["id"] for c in cameras))

        devices, _ = network.build(rows, {"map":{}, "devices":{}}, now=1010)
        cameras = [d for d in devices if d["role"]=="client"]
        conflicts = [{"mac":c["mac"], "ap_conflict":True} for c in cameras]
        apply_associations(devices, {"devices":conflicts}, {cameras[1]["id"]:{"parent":satellite["id"]}})
        self.assertFalse(cameras[0]["parent"])
        self.assertTrue(cameras[0]["ap_conflict"])
        self.assertEqual(cameras[1]["parent"],satellite["id"])
        self.assertNotIn("ap_id", cameras[1])

        # A merged Deco tracker used to hide the router path when its node was missing.
        for r in rows:
            if r["a"].get("device_type") == "client":
                r["a"]["deco_mac"] = None
        first, second = cameras
        router = {"provider":"mikrotik","entry_id":"mt"}
        mesh = {"provider":"deco","mesh":main["MacAddress"]}
        inventory = {"sources":[dict(router,current=True)],"devices":[
            {"mac":first["mac"],"observations":[router,mesh]},
            {"mac":second["mac"],"observations":[router]}]}
        def render(overrides=None):
            result, _ = network.build(rows, {"map":{}, "devices":overrides or {}}, now=1010,
                                      inventory=inventory)
            return {n["id"]:n for n in result}
        result = render()
        hub = next(n for n in result.values() if n["role"]=="main")
        self.assertEqual(result[first["id"]]["parent"], hub["id"])
        self.assertTrue(result[first["id"]]["logical_path"])
        self.assertNotIn("ap_id",result[first["id"]])
        self.assertEqual(result[second["id"]]["parent"], "gateway")
        self.assertEqual(hub["flow"]["tracked"],0)
        mesh.update(last_node=sat["MacAddress"],last_age=80)
        self.assertEqual(render()[first["id"]]["parent"], satellite["id"])
        mesh["last_age"]=180
        self.assertEqual(render()[first["id"]]["parent"], hub["id"])
        self.assertEqual(render({first["id"]:{"parent":"none"}})[first["id"]]["parent"],"")
        self.assertEqual(render({first["id"]:{"parent":"gateway"}})[first["id"]]["parent"],"gateway")
        inventory["devices"][0]["ap_conflict"]=True
        mesh["last_age"]=15
        self.assertEqual(render()[first["id"]]["parent"], hub["id"])
        inventory["devices"][0]["observations"]=[]
        self.assertEqual(render()[first["id"]]["parent"],"")
