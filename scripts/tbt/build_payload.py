"""Builds the one-off Toolbox Talks copy payload (brief, Phase 8) from the programme export
and a read-only snapshot of today's talks. Writes supabase/functions/tbt-migrate/payload.ts.
Usage: python3 scripts/tbt/build_payload.py <legacy.json> <templates.json>"""
import json, re, sys, html, uuid, collections

NS = uuid.UUID("6f0c7a52-1d1b-4a8e-9f55-0c1e5a7b7b01")
uid = lambda *parts: str(uuid.uuid5(NS, ":".join(map(str, parts))))
export = json.load(open("scripts/tbt/tbt_export.json"))
legacy = {t["reference_code"]: t for t in json.load(open(sys.argv[1]))}
templates = {t["source_ref"]: t for t in json.load(open(sys.argv[2]))}

def text(fragment):
    s = re.sub(r"<img[^>]*>", "", fragment)
    s = re.sub(r"<br\s*/?>", "\n", s)
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"[ \t\u00a0]+", " ", html.unescape(s)).strip()

def blocks(doc):
    """Flat list of (kind, text): h2, h3, p, li."""
    out = []
    doc = re.sub(r"<img[^>]*>", "", doc or "")
    for m in re.finditer(r"<(h[1-4]|li|p)\b[^>]*>(.*?)</\1>", doc, re.S):
        tag, inner = m.group(1), m.group(2)
        if tag == "p" and re.search(r"<li\b", inner): continue
        t = text(inner)
        if not t: continue
        kind = "h2" if tag in ("h1", "h2") else "h3" if tag in ("h3", "h4") else tag
        # a paragraph inside a list item is the item itself
        if tag == "p" and out and out[-1] == ("li", t): continue
        out.append((kind, t))
    # drop paragraphs that only repeat the list item that contains them
    seen_li = {t for k, t in out if k == "li"}
    return [(k, t) for k, t in out if not (k == "p" and t in seen_li)]

KEYS = [(r"why (we|we're|we are)", "why"), (r"key hazards|the dangers", "key_hazards"), (r"what we expect", "expectations"),
        (r"key messages|key takeaways|quick safety reminders", "key_messages"), (r"discussion|close-out questions|talk it through", "discussion_questions"),
        (r"declaration", "skip")]
def key_for(heading):
    for pattern, key in KEYS:
        if re.search(pattern, heading, re.I): return key
    return None

def convert(doc, heading_keys=None):
    """Split a talk into the house sections. Anything under a heading that is not a house section stays in 'why'."""
    c = {"why": [], "key_hazards": [], "key_messages": [], "discussion_questions": [],
         "expectations": {"shared": [], "drivers": [], "yard": [], "emergency_steps": []}}
    unmatched, key, bucket, h2_index = [], "why", "shared", 0
    for kind, t in blocks(doc):
        if kind == "h2":
            key = heading_keys[h2_index] if heading_keys and h2_index < len(heading_keys) else key_for(t)
            h2_index += 1
            if key is None:
                unmatched.append(t); c["why"].append(""); c["why"].append(t); key = "why"
            bucket = "shared"
            continue
        if re.match(r"(duration|audience|czas trwania|grupa docelowa|тривалість|аудиторія|durat[aă]|public)\b", t, re.I) and kind == "p" and key == "why" and not c["why"]:
            continue
        if key == "skip": continue
        if key == "why":
            c["why"].append(("- " if kind == "li" else "") + t)
        elif key == "expectations":
            if kind == "h3":
                bucket = "drivers" if re.match(r"drivers?\b", t, re.I) else "yard" if re.match(r"yard\b", t, re.I) \
                    else "emergency_steps" if re.match(r"(if |in an emergency|emergency)", t, re.I) else "shared"
                if not re.fullmatch(r"(drivers?|yard( staff)?)", t, re.I): c["expectations"][bucket].append(t.rstrip(":") + ":")
            else:
                c["expectations"][bucket].append(t)
        else:
            if kind == "h3": c[key].append(t.rstrip(":") + ":")
            else: c[key].append(re.sub(r"^\d+[.)]\s*", "", t))
    c["why"] = re.sub(r"\n{3,}", "\n\n", "\n".join(c["why"])).strip()
    return c, unmatched

def h2_keys(doc):
    return [key_for(t) for k, t in blocks(doc) if k == "h2"]

GROUPS = {"Drivers": "driver", "Yard": "yard", "Office": "office", "Management": "management"}
def fmt(groups):
    g = set(groups)
    return "drivers_only" if g == {"driver"} else "yard_only" if g == {"yard"} else "shared" if g == {"driver", "yard"} else "all_staff"
IDEA_FORMAT = {"Shared": "shared", "Drivers only": "drivers_only", "Yard only": "yard_only", "Separate versions": "separate", "All staff": "all_staff"}
SEASONS = {2: ["winter"], 3: ["winter"], 7: ["summer"], 11: ["winter"], 12: ["winter"]}

ideas_by_talk = collections.defaultdict(list)
for i in export["ideas"]:
    if i.get("talk_number"): ideas_by_talk[int(i["talk_number"].split("-")[1])].append(i)

talks = []
for t in export["talks"]:
    n, code = t["number"], t["code"]
    linked = ideas_by_talk.get(n, [])
    if code in legacy:
        src = legacy[code]
        groups = [g for g in src["user_types"] if g in GROUPS.values()]
        content, unmatched = convert(src["content"])
        published = bool(src["is_published"])
        translations = []
        for lang in ("pl", "uk", "ro"):
            body = src.get(f"content_{lang}")
            if not body: continue
            en_keys = h2_keys(src["content"])
            keys = en_keys if len(h2_keys(body)) == len(en_keys) else None
            tc, _ = convert(body, [k or "why" for k in keys] if keys else [None] * 99 and None)
            translations.append({"language": lang, "content": {"title": re.sub(r"^TBT[\s-]*\d+[\s:–-]*", "", src.get(f"title_{lang}") or "").strip(), **tc}})
        flags = []
        if unmatched: flags.append("Headings that are not house sections were kept inside 'Why we are talking about this': " + "; ".join(unmatched))
        if not content["key_hazards"]: flags.append("No key hazards section was found.")
        if len(content["key_messages"]) != 5: flags.append(f"{len(content['key_messages'])} key messages found; the standard needs 5.")
        if len(content["discussion_questions"]) != 5: flags.append(f"{len(content['discussion_questions'])} discussion questions found; the standard needs 5.")
        if "<img" in src["content"]: flags.append("A picture in the original talk was not copied; it is still on the earlier page.")
        talk = {"legacy_id": src["id"], "audience_groups": groups, "mandatory": bool(src["is_mandatory"]),
                "status": "published" if published else "drafting", "approved_at": src["updated_at"] if published else None,
                "author_type": "human", "area": linked[0]["area"] if linked else None, "translations": translations,
                "change_note": "Copied from the earlier Toolbox Talks page" + (", where it was already published" if published else ""),
                "audience_format": fmt(groups)}
    else:
        src = templates[code]
        groups = src["suggested_audience"]
        content, unmatched = convert(src["body"])
        flags = [] if (len(content["key_messages"]) == 5 and len(content["discussion_questions"]) == 5 and 5 <= len(content["key_hazards"]) <= 7) else ["Section counts do not meet the standard; check against the original document."]
        talk = {"legacy_id": None, "audience_groups": groups, "mandatory": False, "status": "in_review", "approved_at": None,
                "author_type": "claude", "area": linked[0]["area"] if linked else src.get("category"), "translations": [],
                "change_note": "Copied from the talk bank document " + code,
                "audience_format": IDEA_FORMAT.get(linked[0]["format"], fmt(groups)) if linked else fmt(groups)}
    assert not re.search(r"TBT[\s-]*\d", t["title"]), t["title"]
    talks.append({**talk, "id": uid("talk", n), "version_id": uid("version", n), "number": n, "title": t["title"].strip(),
                  "season_tags": SEASONS.get(n, ["all_year"]), "content": content,
                  "review": {"copied": True, "needs_review": bool(flags), "notes": flags},
                  "source_idea_code": linked[0]["code"] if linked else None})

by_number = {t["number"]: t for t in talks}
plan_month = {}
for m in export["seasonal_plan"]:
    for item in m["items"]: plan_month.setdefault(item["code"], m["month"] + "-01")
ideas = []
for i in export["ideas"]:
    talk = by_number.get(int(i["talk_number"].split("-")[1])) if i.get("talk_number") else None
    status = {"published": "approved", "in_review": "in_review", "drafting": "drafting"}[talk["status"]] if talk else ("planned" if i["code"] in plan_month else "idea")
    ideas.append({"id": uid("idea", i["code"]), "code": i["code"], "audience": {"Drivers": "drivers", "Yard": "yard", "All staff": "all_staff"}[i["audience"]],
                  "topic": i["topic"], "area": i.get("area"), "covers": i.get("covers"), "why_now": i.get("why_now"), "pairs_with_code": i.get("pairs_with_code"),
                  "priority": i["priority"].lower(), "format": IDEA_FORMAT[i["format"]], "format_reason": i.get("format_reason"),
                  "planned_month": plan_month.get(i["code"]), "status": status, "talk_id": talk["id"] if talk else None})
idea_by_code = {i["code"]: i for i in ideas}
# paired talks: two ideas that pair with each other and were written as separate talks
for i in ideas:
    other = idea_by_code.get(i["pairs_with_code"] or "")
    if other and i["talk_id"] and other["talk_id"] and i["talk_id"] != other["talk_id"]:
        next(t for t in talks if t["id"] == i["talk_id"])["paired_talk_id"] = other["talk_id"]
for t in talks:
    t.setdefault("paired_talk_id", None)
    t["source_idea_id"] = idea_by_code[t.pop("source_idea_code")]["id"] if t["source_idea_code"] else None

LABEL = {"driver": "Drivers", "yard": "Yard", "office": "Office", "management": "Management"}
slots = []
for m in export["seasonal_plan"]:
    for n, item in enumerate(m["items"]):
        code = item["code"]
        if code.startswith("TBT-"):
            talk, idea = by_number[int(code[4:])], None
        else:
            idea = idea_by_code[code]; talk = next((t for t in talks if t["id"] == idea["talk_id"]), None)
        slots.append({"id": uid("slot", m["month"], n), "month": m["month"] + "-01", "season": m["season"].lower(), "theme": m["theme"], "key_dates": m.get("key_dates"),
                      "item_type": "talk" if talk else "idea", "talk_id": talk["id"] if talk else None, "idea_id": idea["id"] if idea else None,
                      "kind": item["kind"], "note": item.get("note"),
                      "audience": ", ".join(LABEL[g] for g in talk["audience_groups"]) if talk else {"drivers": "Drivers", "yard": "Yard", "all_staff": "All staff"}[idea["audience"]]})

def verification(note):
    return "check" if re.search(r"\bcheck\b", note, re.I) else "planned" if re.match(r"planned", note, re.I) else "confirmed"
law = [{"id": uid("law", n), **{k: l.get(k) for k in ("title", "effective", "affects", "meaning", "status_note", "source_url")},
        "linked_idea_codes": l.get("linked_idea_codes") or [], "verification": verification(l.get("status_note") or "")} for n, l in enumerate(export["law_items"])]
std = export["writing_standard"]
standard = {"sections": [{"order": int(r["order"]), "name": r["section"], "rule": r["rule"]} for r in std if r["order"] != "Rule"],
            "rules": [{"name": r["section"], "rule": r["rule"]} for r in std if r["order"] == "Rule"]}

payload = {"talks": talks, "ideas": ideas, "plan_slots": slots, "law_items": law, "standard": standard}
counts = {"talks": len(talks), "published": sum(t["status"] == "published" for t in talks), "drafting": sum(t["status"] == "drafting" for t in talks),
          "in_review": sum(t["status"] == "in_review" for t in talks), "ideas": len(ideas), "ideas_linked": sum(bool(i["talk_id"]) for i in ideas),
          "plan_months": len({s["month"] for s in slots}), "plan_slots": len(slots), "law_items": len(law),
          "standard_rows": len(standard["sections"]) + len(standard["rules"]), "translations": sum(len(t["translations"]) for t in talks),
          "needs_review": sum(t["review"]["needs_review"] for t in talks)}
open("supabase/functions/tbt-migrate/payload.ts", "w").write(
    "// Generated by scripts/tbt/build_payload.py. Do not edit by hand.\nexport const PAYLOAD = " + json.dumps(payload, ensure_ascii=False) + ";\n")
json.dump(payload, open("/tmp/tbt/payload.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps(counts))
