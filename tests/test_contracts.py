import json
import pathlib
import re
import unittest
from datetime import datetime

ROOT = pathlib.Path(__file__).resolve().parents[1]


class ItineraryContractTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((ROOT / "data" / "itinerary.json").read_text(encoding="utf-8"))

    def test_trip_edges_are_exact(self):
        self.assertEqual(self.data["trip"]["arrival"], "2026-08-09T09:15:00+02:00")
        self.assertEqual(self.data["trip"]["departure"], "2026-08-14T22:15:00+02:00")
        self.assertEqual(len(self.data["days"]), 6)

    def test_events_have_unique_ids_and_valid_windows(self):
        ids = []
        for day in self.data["days"]:
            for event in day["events"]:
                ids.append(event["id"])
                start = datetime.fromisoformat(f'{day["date"]}T{event["start"]}:00+02:00')
                end = datetime.fromisoformat(f'{day["date"]}T{event["end"]}:00+02:00')
                self.assertLess(start, end, event["id"])
                self.assertIn("cost", event)
                if event.get("map", True):
                    self.assertIsInstance(event["lat"], (int, float))
                    self.assertIsInstance(event["lon"], (int, float))
            for current, following in zip(day["events"], day["events"][1:]):
                self.assertLessEqual(current["end"], following["start"], f'{day["date"]}: {current["id"]} überschneidet {following["id"]}')
        self.assertEqual(len(ids), len(set(ids)))

    def test_eclipse_anchor_is_total_and_uses_official_times(self):
        eclipse = next(e for d in self.data["days"] for e in d["events"] if e["id"] == "eclipse-totality")
        self.assertEqual(eclipse["start"], "20:31")
        self.assertEqual(eclipse["end"], "20:33")
        self.assertIn("Totalität", eclipse["title"])
        self.assertEqual(eclipse["source"], "https://visualizadores.ign.es/eclipses/2026")

    def test_required_operational_edges_and_buffers_exist(self):
        ids = {e["id"] for d in self.data["days"] for e in d["events"]}
        for required in {"flight-arrival", "flight-departure", "airport-buffer", "eclipse-buffer", "eclipse-return-buffer"}:
            self.assertIn(required, ids)
        free_hours = sum(e["durationMinutes"] for d in self.data["days"] for e in d["events"] if e["type"] == "free") / 60
        self.assertGreaterEqual(free_hours, 8)

    def test_budget_has_per_person_total_and_exclusions(self):
        self.assertGreater(self.data["budget"]["estimatedPerPerson"], 0)
        self.assertIn("Unterkunft", self.data["budget"]["excluded"])

    def test_transport_recommendation_matches_the_planned_paid_journeys(self):
        transport = self.data["transport"]
        breakdown = {item["mode"]: item["journeys"] for item in transport["breakdown"]}
        self.assertEqual(transport["plannedPaidJourneysPerPerson"], 22)
        self.assertEqual(breakdown, {"Cercanías": 15, "Metro / EMT": 7})
        self.assertEqual(sum(breakdown.values()), transport["plannedPaidJourneysPerPerson"])
        self.assertEqual(transport["freeAirportShuttleJourneys"], 2)
        self.assertEqual(transport["possibleExtraGuadalajaraBusJourneys"], 2)
        self.assertIn("Cronos", transport["recommendation"]["title"])
        self.assertIn("10-Fahrten", transport["recommendation"]["title"])
        self.assertAlmostEqual(transport["recommendation"]["estimatedPerPerson"], 32.38)
        self.assertTrue(any("nicht in der Cercanías" in rule for rule in transport["rules"]))

    def test_thursday_keeps_requested_anchors_and_uses_southbound_shopping_route(self):
        thursday = next(day for day in self.data["days"] if day["date"] == "2026-08-13")
        events = thursday["events"]
        self.assertEqual(
            [event["id"] for event in events],
            [
                "day5-free-morning",
                "day5-malasana-commute",
                "day5-lunch-malasana",
                "day5-thrift-route",
                "day5-uniqlo",
                "day5-san-gines",
                "day5-reina-transfer",
                "reina-free",
                "day5-dinner-return",
            ],
        )
        self.assertEqual((events[0]["start"], events[0]["end"], events[0]["title"]), ("10:00", "12:00", "Freier später Vormittag"))
        self.assertEqual((events[5]["start"], events[5]["end"]), ("17:10", "17:50"))
        self.assertIn("San Ginés", events[5]["title"])
        self.assertEqual(events[5]["place"], "Chocolatería San Ginés, Pasadizo de San Ginés 5")
        self.assertEqual((events[7]["start"], events[7]["end"], events[7]["title"]), ("19:00", "21:00", "Reina Sofía – Gratiszeit prüfen"))
        self.assertEqual((events[8]["start"], events[8]["end"], events[8]["title"]), ("21:00", "22:30", "Schnelles Abendessen & Hotel"))
        self.assertIn("Thrift", events[3]["title"])
        self.assertIn("Uniqlo", events[4]["title"])
        self.assertIn("optionale Kleidungseinkäufe", self.data["budget"]["excluded"])
        for current, following in zip(events, events[1:]):
            self.assertLessEqual(current["end"], following["start"])

    def test_sunday_uses_t1_atocha_luggage_storage_and_checks_in_at_three(self):
        sunday = next(day for day in self.data["days"] if day["date"] == "2026-08-09")
        events = sunday["events"]
        self.assertEqual(
            [event["id"] for event in events],
            [
                "flight-arrival",
                "airport-to-atocha",
                "atocha-luggage-drop",
                "arrival-short-break",
                "arrival-free-afternoon",
                "luggage-pickup-hotel-transfer",
                "hotel-checkin-rest",
                "san-bernardo-transfer",
                "san-bernardo-free-window",
                "old-town-first-walk",
                "arrival-dinner",
                "arrival-return",
            ],
        )
        self.assertIn("T1", events[0]["place"])
        self.assertIn("T1", events[1]["title"])
        self.assertIn("T4", events[1]["note"])
        self.assertIn("C1/C10", events[1]["note"])
        self.assertIn("Calle del General Lacy 4", events[2]["place"])
        self.assertEqual(events[2]["source"], "https://www.stowyourbags.com/en/shop/madrid/luggage-storage-atocha-station/")
        self.assertIn("kurze pause", events[3]["title"].lower())
        self.assertEqual(events[4]["title"], "Freie Zeit")
        self.assertEqual(events[4]["type"], "free")
        self.assertEqual((events[4]["start"], events[4]["end"]), ("12:15", "13:45"))
        self.assertEqual((events[6]["start"], events[6]["end"], events[6]["title"]), ("15:00", "15:30", "Check-in & Gepäck abstellen"))
        self.assertEqual((events[7]["start"], events[7]["end"]), ("15:30", "16:30"))
        self.assertIn("San Bernardo", events[7]["title"])
        self.assertEqual((events[8]["start"], events[8]["end"], events[8]["type"]), ("16:30", "18:30", "free"))
        self.assertIn("zwei Stunden", events[8]["note"])
        paella = next(event for event in events if event["id"] == "arrival-dinner")
        self.assertEqual(paella["title"], "Paella-Abendessen")
        self.assertEqual((paella["start"], paella["end"]), ("20:00", "21:00"))
        self.assertIn("frisch zubereitet", paella["note"])
        self.assertEqual(paella["cost"], 18)
        self.assertFalse(any(event["start"] < "15:00" and "Gepäck abstellen" in event["title"] for event in events))
        self.assertFalse(any("club" in event["id"].lower() + event["title"].lower() + event["note"].lower() for event in events))
        self.assertFalse(any("BOE-A-2015-3442" in source["url"] for source in self.data["sources"]))

    def test_monday_adds_mercadona_and_free_culture_before_the_mercado(self):
        monday = next(day for day in self.data["days"] if day["date"] == "2026-08-10")
        events = monday["events"]
        self.assertNotIn("prado-free", [event["id"] for event in events])
        mercadona = next(event for event in events if event["id"] == "day2-mercadona")
        self.assertEqual((mercadona["start"], mercadona["end"]), ("09:00", "09:25"))
        self.assertEqual(mercadona["place"], "Mercadona, Calle de San Dalmacio 2")
        thyssen = next(event for event in events if event["id"] == "day2-thyssen-free")
        self.assertEqual((thyssen["start"], thyssen["end"], thyssen["cost"]), ("13:15", "15:45", 0))
        self.assertIn("kostenlos", thyssen["title"].lower())
        culture_window = [event for event in events if "13:15" <= event["start"] and event["end"] <= "18:00"]
        self.assertEqual(culture_window[0]["start"], "13:15")
        self.assertEqual(culture_window[-1]["end"], "18:00")
        self.assertTrue(all(event["cost"] == 0 for event in culture_window))
        market = next(event for event in events if event["id"] == "mercado-san-miguel")
        self.assertEqual((market["start"], market["end"]), ("18:00", "19:30"))
        self.assertEqual(market["type"], "food")
        self.assertEqual(market["source"], "https://mercadodesanmiguel.es/")
        self.assertIn("Hauptmahlzeit", market["note"])

    def test_tuesday_replaces_casa_de_campo_with_budget_flash_tattoo_and_aftercare_route(self):
        tuesday = next(day for day in self.data["days"] if day["date"] == "2026-08-11")
        events = tuesday["events"]
        self.assertNotIn("casa-campo", [event["id"] for event in events])
        los_gatos = next(event for event in events if event["id"] == "day3-lunch")
        self.assertIn("Los Gatos", los_gatos["title"])
        self.assertEqual(los_gatos["place"], "Los Gatos, Calle de Jesús 2, Centro")
        self.assertIn("keinen Alkohol", los_gatos["note"])
        tattoo = next(event for event in events if event["id"] == "sinkply-flash-tattoo")
        self.assertEqual((tattoo["start"], tattoo["end"]), ("17:00", "19:00"))
        self.assertEqual(tattoo["cost"], 39)
        self.assertEqual(tattoo["source"], "https://www.sinkply.com/en/mini-tattoos-flash-madrid")
        self.assertIn("vorher reservieren", tattoo["note"].lower())
        dinner = next(event for event in events if event["id"] == "day3-dinner")
        self.assertEqual(dinner["place"], "Villaverde / nahe Unterkunft")
        self.assertLessEqual(dinner["end"], next(event for event in events if event["id"] == "eclipse-prep")["start"])
        for current, following in zip(events, events[1:]):
            self.assertLessEqual(current["end"], following["start"])

    def test_independent_tattoo_tour_has_confirmed_walk_ins_and_duration_only(self):
        tour = self.data["tattooTour"]
        self.assertEqual(tour["filterId"], "tattoo")
        self.assertEqual(
            [stop["id"] for stop in tour["stops"]],
            [
                "tattoo-sinkply",
                "tattoo-magic",
                "tattoo-crane",
                "tattoo-sorry-mom",
                "tattoo-aloha",
                "tattoo-eterna-locura",
                "tattoo-cuchi-cuchi",
                "tattoo-kult",
                "tattoo-cobra",
                "tattoo-black-vibora",
                "tattoo-ink-sweet",
            ],
        )
        self.assertEqual(tour["totalWalkingMinutes"], sum(stop["walkFromPreviousMinutes"] for stop in tour["stops"]))
        self.assertEqual(tour["stops"][0]["walkFromPreviousMinutes"], 0)
        self.assertTrue(all(stop["walkFromPreviousMinutes"] > 0 for stop in tour["stops"][1:]))
        ids = []
        official_walk_ins = 0
        studio_count = 0
        for stop in tour["stops"]:
            ids.append(stop["id"])
            if stop["kind"] == "studio":
                studio_count += 1
                self.assertIn(stop["walkInStatus"], {"official", "reported"})
                official_walk_ins += stop["walkInStatus"] == "official"
                self.assertIn("Walk-in", stop["walkInNote"])
            else:
                self.assertEqual(stop["kind"], "shop")
                self.assertEqual(stop["id"], "tattoo-cuchi-cuchi")
                self.assertEqual(stop["address"], "Calle de Bravo Murillo 105")
                self.assertIn("Geschenkladen", stop["note"])
            self.assertTrue(stop["source"].startswith("https://"))
            self.assertIsInstance(stop["lat"], (int, float))
            self.assertIsInstance(stop["lon"], (int, float))
            self.assertTrue(40.3 <= stop["lat"] <= 40.5)
            self.assertTrue(-3.8 <= stop["lon"] <= -3.6)
            self.assertNotIn("start", stop)
            self.assertNotIn("end", stop)
        self.assertEqual(len(ids), len(set(ids)))
        scheduled_ids = {event["id"] for day in self.data["days"] for event in day["events"]}
        self.assertTrue(set(ids).isdisjoint(scheduled_ids))
        self.assertEqual(studio_count, 10)
        self.assertEqual(official_walk_ins, studio_count)

    def test_tattoo_filter_is_inserted_after_tuesday_and_has_its_own_renderer(self):
        app = (ROOT / "app.js").read_text(encoding="utf-8")
        self.assertIn("const TATTOO_FILTER = 'tattoo'", app)
        self.assertIn("day.date === '2026-08-11'", app)
        self.assertIn("function renderTattooTour()", app)
        self.assertIn("`${stop.walkFromPreviousMinutes} Min.`", app)
        self.assertIn("tour.totalWalkingMinutes", app)
        self.assertIn("stop.kind === 'studio'", app)
        self.assertIn("studioCount", app)

    def test_cuchi_cuchi_is_removed_from_thursday_and_added_to_tattoo_route(self):
        thursday = next(day for day in self.data["days"] if day["date"] == "2026-08-13")
        self.assertFalse(any("cuchi" in event["id"] for event in thursday["events"]))
        tour = self.data["tattooTour"]
        cuchi_index = next(index for index, stop in enumerate(tour["stops"]) if stop["id"] == "tattoo-cuchi-cuchi")
        cuchi = tour["stops"][cuchi_index]
        self.assertEqual(cuchi["kind"], "shop")
        self.assertEqual(cuchi["title"], "Regalos Cuchi Cuchi")
        self.assertAlmostEqual(cuchi["lat"], 40.447873, places=5)
        self.assertAlmostEqual(cuchi["lon"], -3.7040102, places=5)
        self.assertEqual(tour["stops"][cuchi_index - 1]["id"], "tattoo-eterna-locura")
        self.assertEqual(tour["stops"][cuchi_index + 1]["id"], "tattoo-kult")
        self.assertNotIn("start", cuchi)
        self.assertNotIn("end", cuchi)

    def test_budget_includes_flash_tattoo_and_item_sum_matches_estimate(self):
        budget = self.data["budget"]
        tattoo_item = next(item for item in budget["items"] if item["label"] == "Mini-Flash-Tattoo")
        self.assertEqual(tattoo_item["amount"], 39)
        self.assertEqual(sum(item["amount"] for item in budget["items"]), budget["estimatedPerPerson"])
        self.assertNotIn("optionale Club-/Mitgliedskosten", budget["excluded"])


class StaticSiteContractTests(unittest.TestCase):
    def test_site_shell_has_accessible_map_and_schedule(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        for marker in ('id="map"', 'id="schedule"', 'id="transport"', 'data-day-filter', 'leaflet', 'aria-label="tagesfilter"'):
            self.assertIn(marker, html.lower())

    def test_each_schedule_point_has_a_persistent_checkbox(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        app = (ROOT / "app.js").read_text(encoding="utf-8")
        self.assertIn('class="event-check"', html)
        self.assertIn('type="checkbox"', html)
        self.assertIn("madrid-completed-events", app)
        self.assertIn("checkbox.checked", app)
        self.assertIn("localStorage.setItem", app)

    def test_final_budget_listing_is_not_rendered(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        app = (ROOT / "app.js").read_text(encoding="utf-8")
        self.assertNotIn('id="budget"', html)
        self.assertNotIn("renderBudget", app)
        self.assertNotIn("KOSTENRAHMEN PRO PERSON", app)

    def test_app_module_is_cache_busted_to_prevent_mixed_deploys(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertNotIn('type="module" src="app.js"', html)
        self.assertIn("import(`./app.js?v=${Date.now()}`)", html)

    def test_eclipse_brief_is_the_final_schedule_section(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        schedule_list = html.index('id="schedule-list"')
        transport = html.index('id="transport"')
        sources = html.index('id="sources"')
        eclipse = html.index('id="eclipse-brief"')
        schedule_end = html.index('</aside>')
        self.assertLess(schedule_list, transport)
        self.assertLess(transport, sources)
        self.assertLess(sources, eclipse)
        self.assertLess(eclipse, schedule_end)
        final_fragment = html[eclipse:schedule_end]
        self.assertRegex(final_fragment, r'id="eclipse-brief"[^>]*></section>\s*$')

    def test_small_accent_text_meets_wcag_aa_contrast(self):
        css = (ROOT / "styles.css").read_text(encoding="utf-8")

        def css_color(variable):
            match = re.search(rf"{re.escape(variable)}:\s*(#[0-9a-fA-F]{{6}})", css)
            if match is None:
                self.fail(f"Fehlende CSS-Farbvariable: {variable}")
            return match.group(1)

        def luminance(color):
            channels = [int(color[index:index + 2], 16) / 255 for index in (1, 3, 5)]
            linear = [channel / 12.92 if channel <= 0.04045 else ((channel + 0.055) / 1.055) ** 2.4 for channel in channels]
            return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]

        def contrast(foreground, background):
            lighter, darker = sorted((luminance(foreground), luminance(background)), reverse=True)
            return (lighter + 0.05) / (darker + 0.05)

        accent = css_color("--sun")
        self.assertGreaterEqual(contrast(accent, css_color("--paper")), 4.5)
        self.assertGreaterEqual(contrast(accent, "#ffffff"), 4.5)


if __name__ == "__main__":
    unittest.main()
