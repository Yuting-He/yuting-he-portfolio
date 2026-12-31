// Select once for the view and JSON export. Language and detail never change priority.
export const RECOMMENDATION_POLICY_VERSION = "0.9.0";
const priorities = {
  residents: ["wet", "heat", "dry"],
  farmers: ["wet", "dry", "heat"],
  gardeners: ["dry", "wet", "heat"],
  municipal: ["wet", "heat", "dry"]
};

export function guidancePlan(metrics, audience, options = {}) {
  const values = { heat: metrics.heatScore, dry: metrics.dryStressScore, wet: metrics.wetStressScore };
  const status = metrics.available === false || !Object.values(values).every(Number.isFinite) ? "unavailable"
    : options.dateKind === "past" || options.isRetrospective ? "historical" : options.stale ? "paused" : "current";
  const policyVersion = RECOMMENDATION_POLICY_VERSION;
  if (status !== "current") return { status, policyVersion, actionIds: [], focusId: null, reason: status, signal: null };

  const heat = options.heatWarningCount > 0;
  const rain = options.rainWarningCount > 0;
  const official = heat && rain ? "warning.both" : heat ? "warning.heat" : rain ? "warning.rain" : "official";
  const priority = priorities[audience];
  if (!priority) throw new RangeError("Unknown decision lens");
  const high = Math.max(...Object.values(values));
  // A two-point band avoids arbitrary changes between nearly equal screening indices.
  // Never bring a low signal into the moderate band to break a tie.
  const leaders = priority.filter(key => values[key] >= 35 && high - values[key] <= 2);
  const signal = leaders[0] || "routine";
  const reason = heat || rain ? "warning" : audience === "municipal" ? "jurisdiction"
    : signal === "routine" ? "routine" : leaders.length > 1 ? "close" : "leading";
  let ids, focusId = null;
  if (audience === "farmers") {
    const goal = metrics.farmGoal || "overview";
    focusId = "farm." + goal;
    const check = { heat: "farm.workTiming", dry: "farm.irrigation", wet: "farm.fieldAccess" }[signal];
    ids = [focusId];
    if (check && check !== focusId) ids.push(check);
    ids.push("farm.visit", official, "farm.limit");
  } else if (audience === "gardeners") {
    const goal = metrics.gardenGoal || "overview";
    focusId = "garden." + goal;
    const second = { heat: "heatProtection", dry: "watering", wet: "waterlogging", routine: "overview" }[signal];
    ids = [...new Set([focusId, "garden.roots", "garden." + second, "garden.watering", "garden.waterlogging"])]
      .slice(0, 4).concat(official);
  } else {
    const signals = signal === "routine" ? ["routine"] : [
      signal, ...priority.filter(key => values[key] >= 35 && key !== signal).sort((a, b) => values[b] - values[a])
    ];
    ids = signals.map(key => audience + "." + key);
    if (audience === "municipal") ids = [official, ...ids, "municipal.limit"];
    else ids.push(official);
  }
  if (heat || rain) ids = [official, ...ids.filter(id => id !== official)];
  return { status, policyVersion, actionIds: ids, focusId, reason, signal };
}

function actionCopy(id, m, de, technical, signal) {
  const say = (en, german) => de ? german : en;
  const pair = (en, german, text, translation) => ({ category: say(en, german), text: say(text, translation) });
  const wetAccess = say(
    "Check soft ground and drainage. Keep heavy machinery off waterlogged fields until conditions are checked locally.",
    "Weiche Böden und Entwässerung prüfen. Bis zur Kontrolle vor Ort keine schweren Maschinen auf vernässten Flächen einsetzen.");
  const firstCheck = {
    heat: say("Heat leads. Check exposed sites first.", "Hitze steht im Vordergrund. Zuerst exponierte Standorte prüfen."),
    dry: say("Dry soil leads. Check moisture around the roots.", "Trockenheit steht im Vordergrund. Feuchte im Wurzelraum prüfen."),
    wet: say("Excess water leads. Check drainage and low spots.", "Nässe steht im Vordergrund. Entwässerung und Senken prüfen."),
    routine: say("No strong signal stands out. Make a routine local check.", "Kein deutliches Signal. Eine Routinekontrolle vor Ort genügt als erster Schritt.")
  }[signal];

  switch (id) {
    case "warning.both": return pair("Official warnings", "Amtliche Warnungen",
      technical ? "Active DWD heat and rain warnings affect parts of the state. Check the areas and times in the official notices."
        : "Heat and rain warnings are active in parts of the state. Check which places and times they cover.",
      "In Teilen des Bundeslands gelten Hitze- und Regenwarnungen. Betroffene Orte und Zeiten in den amtlichen Meldungen prüfen.");
    case "warning.heat": return pair("Heat warning", "Hitzewarnung",
      "Check the official heat warning for the affected parts of the state and its validity period.",
      "Die amtliche Hitzewarnung für die betroffenen Teile des Bundeslands und ihren Gültigkeitszeitraum prüfen.");
    case "warning.rain": return pair("Rain warning", "Regenwarnung",
      "Check the official rain warning for the affected parts of the state and the regional flood service.",
      "Die amtliche Regenwarnung für die betroffenen Teile des Bundeslands und die Hochwasserzentrale prüfen.");
    case "official": return pair("Official check", "Amtliche Hinweise prüfen",
      "Check warnings for your location and date. For river conditions, consult the state flood service.",
      "Warnungen für den gewählten Ort und Tag prüfen. Für Flusspegel die Hochwasserzentrale des Landes nutzen.");
    case "residents.routine": return pair("Routine check", "Routinekontrolle",
      "No single signal stands out. Check local conditions before making outdoor plans.",
      "Kein Signal sticht hervor. Vor der Planung im Freien die Bedingungen vor Ort prüfen.");
    case "residents.wet": return pair("Local rainfall", "Regen vor Ort",
      "Check local rainfall and official warnings. Look for reports of standing water on your route.",
      "Prüfen Sie den lokalen Niederschlag und die amtlichen Warnungen. Achten Sie auf Meldungen zu stehendem Wasser auf Ihrer Strecke.");
    case "residents.dry": return pair("Dry ground", "Trockener Boden",
      "Check soil around newly planted and shallow-rooted plants. Review local watering rules.",
      "Boden bei Neupflanzungen und Flachwurzlern prüfen. Örtliche Gießregeln beachten.");
    case "residents.heat": return pair("Heat", "Hitze",
      "Check local daytime and overnight temperatures and official heat advice before planning outdoor activities.",
      "Vor Aktivitäten im Freien die Temperaturen am Tag und in der Nacht sowie die amtlichen Hitzehinweise prüfen.");
    case "municipal.routine": return pair("Local procedures", "Örtliche Abläufe",
      "No strong signal stands out. Check the routine local reports and the responsible authority’s procedures.",
      "Kein deutliches Signal. Lokale Routinemeldungen und Abläufe der zuständigen Stelle prüfen.");
    case "municipal.wet": return pair("Drainage", "Entwässerung",
      "Compare local water levels and drainage reports with known underpass hotspots.",
      "Lokale Pegelstände und Entwässerungsmeldungen mit bekannten Problemstellen an Unterführungen abgleichen.");
    case "municipal.heat": return pair("Heat plan", "Hitzeaktionsplan",
      "Review the local heat plan, outreach contacts and readiness of cool spaces.",
      "Örtlichen Hitzeaktionsplan, Ansprechpersonen und Verfügbarkeit kühler Räume prüfen.");
    case "municipal.dry": return pair("Green spaces", "Grünflächen",
      "Check reports from parks and newly planted sites against local water restrictions.",
      "Meldungen aus Parks und von Neupflanzungen mit örtlichen Wasserauflagen abgleichen.");
    case "municipal.limit": return pair("Activation gate", "Zuständigkeit",
      "Follow the responsible authority’s procedures. Only authorised teams may decide road closures, pumping or emergency deployment.",
      "Die Verfahren der zuständigen Behörde einhalten. Nur befugte Stellen entscheiden über Sperrungen, Pumpen oder Einsätze.");
    case "farm.overview": return { category: say("Field priorities", "Schwerpunkte im Feld"), text: firstCheck };
    case "farm.irrigation": {
      const dry = m.dryStressScore >= 35 ? say("Check dry patches and sensitive crop stages first. ",
        "Zuerst trockene Stellen und empfindliche Entwicklungsstadien prüfen. ") : "";
      const moisture = m.precipitationMm >= 8
        ? say("Rain is forecast. Recheck root-zone moisture after rain before revising the irrigation plan.",
          "Regen ist vorhergesagt. Nach dem Regen die Feuchte im Wurzelraum erneut prüfen, bevor der Bewässerungsplan angepasst wird.")
        : say("Compare measured root-zone moisture with crop condition, expected rain and the farm’s own trigger.",
          "Gemessene Wurzelfeuchte mit Pflanzenzustand, erwartetem Regen und betrieblichem Schwellenwert abgleichen.");
      return { category: say("Irrigation check", "Bewässerung prüfen"), text: dry + moisture };
    }
    case "farm.fieldAccess": return { category: say("Field access", "Befahrbarkeit"),
      text: m.wetStressScore >= 55 ? wetAccess : m.wetStressScore >= 35
        ? say("Check low spots and drainage outlets for standing water before machinery access.",
          "Vor dem Befahren Senken und Drainageauslässe auf stehendes Wasser prüfen.")
        : say("Check the least-drained field and headlands for soft ground and rutting before machinery access.",
          "Vor dem Befahren schwach entwässerte Flächen und Vorgewende auf weichen Boden und Spurrinnen prüfen.") };
    case "farm.workTiming": return pair("Outdoor work", "Feldarbeit",
      m.heatScore >= 35
        ? "Check the hottest hours in the local forecast, workers’ heat exposure and livestock access to water and shade before scheduling work."
        : "Check the hourly forecast, access conditions and local work rules before fixing the work window.",
      m.heatScore >= 35
        ? "Vor der Einsatzplanung die heißesten Stunden der örtlichen Prognose, die Hitzebelastung der Beschäftigten sowie Wasser und Schatten für Tiere prüfen."
        : "Vor der Einsatzplanung stündliche Wetterprognose, Befahrbarkeit und örtliche Arbeitsregeln prüfen.");
    case "farm.visit": {
      const stage = m.stageAuto ? say("Verify the estimated stage.", "Geschätztes Entwicklungsstadium prüfen.")
        : say("Confirm the selected growth stage.", "Gewähltes Entwicklungsstadium abgleichen.");
      const visit = say("Check representative fields for crop symptoms, recent rain and root-zone moisture.",
        "Auf repräsentativen Schlägen Pflanzenzustand, jüngsten Regen und Feuchte im Wurzelraum prüfen.");
      // Retain the access check when another signal leads and the focus is elsewhere.
      const access = m.wetStressScore >= 55 && signal !== "wet" && m.farmGoal !== "fieldAccess" ? wetAccess : "";
      return { category: say("Verify", "Feldkontrolle"), text: [visit, stage, access].filter(Boolean).join(" ") };
    }
    case "farm.limit": return pair("Do not automate", "Betriebliche Entscheidung",
      "Do not change harvest timing, irrigation amount or treatments on this regional signal alone. Check local rules and seek qualified advice.",
      "Erntezeitpunkt, Bewässerungsmenge oder Behandlung nicht allein anhand des Gebietssignals ändern. Örtliche Regeln und qualifizierte Beratung einbeziehen.");
    case "garden.overview": return { category: say("Plant priorities", "Pflanzenkontrolle"), text: firstCheck };
    case "garden.roots": {
      const roots = {
        seasonalFlowers: say("Check the top 2-3 cm around the roots.", "Die oberen 2–3 cm im Wurzelbereich prüfen."),
        herbaceousPerennials: say("Check moisture below the surface around the crown.", "Feuchte unter der Oberfläche am Wurzelstock prüfen."),
        newlyPlantedWoody: say("Check the root ball separately from the surrounding soil.", "Wurzelballen und umgebenden Boden getrennt prüfen."),
        establishedWoody: say("A dry surface alone says little about deeper roots. Check deeper soil.", "Eine trockene Oberfläche sagt wenig über tiefe Wurzeln aus. Tiefere Bodenschichten prüfen."),
        rosesShrubs: say("Check soil near the roots below any mulch.", "Boden im Wurzelbereich unter der Mulchschicht prüfen."),
        droughtTolerant: say("Check for persistent moisture and slow drainage around the roots.", "Auf anhaltende Nässe und langsamen Abfluss an den Wurzeln achten.")
      };
      const setting = m.gardenSetting === "container" ? say(" Compare pot weight and drainage.", " Topfgewicht und Wasserabfluss vergleichen.")
        : m.gardenSetting === "rainShadow" ? say(" Plants under eaves may still be dry.", " Unter Dachvorsprüngen kann es trocken bleiben.") : "";
      return { category: say("Root check", "Wurzelkontrolle"), text: (roots[m.plant] || roots.seasonalFlowers) + setting };
    }
    case "garden.watering": return pair("Watering", "Gießen",
      m.precipitationMm >= 8 ? "Rain is forecast. Check how much reaches the roots before watering."
        : m.gardenSeason === "dormant" ? "In the dormant season, check frost and root moisture before any routine watering."
        : "Check root moisture, signs of stress and local watering rules before watering.",
      m.precipitationMm >= 8 ? "Regen ist vorhergesagt. Vor dem Gießen prüfen, wie viel Wasser die Wurzeln erreicht."
        : m.gardenSeason === "dormant" ? "Während der Winterruhe vor dem Gießen Frost und Wurzelfeuchte prüfen."
        : "Vor dem Gießen Wurzelfeuchte, Stresszeichen und örtliche Regeln prüfen.");
    case "garden.heatProtection": return pair("Heat exposure", "Hitzebelastung",
      "Check plants in afternoon sun and compare exposed leaves with shaded ones.",
      "Pflanzen in der Nachmittagssonne prüfen und exponierte mit beschatteten Blättern vergleichen.");
    case "garden.waterlogging": return pair("Drainage", "Entwässerung",
      "Check for standing water in saucers and poorly drained beds, especially after rain.",
      "Vor allem nach Regen auf stehendes Wasser in Untersetzern und schlecht entwässerten Beeten achten.");
    default: throw new Error("Missing action wording for " + id);
  }
}

const notes = {
  farmers: "Confirm the field conditions, local rules and qualified advice before changing farm operations.",
  gardeners: "Check the actual plant, bed or container. Regional soil information cannot resolve individual pots.",
  municipal: "Local authorities decide whether to activate a response. These screening signals only help prioritise checks.",
  residents: "Official weather, health and flood guidance takes precedence over regional screening signals."
};

export function actionsFor(metrics, audience, options = {}) {
  const plan = guidancePlan(metrics, audience, options);
  return {
    ...plan, note: notes[audience], dominantHazard: plan.signal,
    actions: plan.actionIds.map(id => ({
      id, focus: id === plan.focusId,
      ...actionCopy(id, metrics, options.language === "de", !options.plain, plan.signal)
    }))
  };
}
