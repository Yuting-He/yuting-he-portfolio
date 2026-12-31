import { actionsFor, evidenceConfidence, scoreForLayer, severity } from "./heatwave-model.js";
import { confidenceLabel, severityLabel } from "./heatwave-i18n.js";

const CONTEXT = Object.freeze({
  residents: {
    impact: "Alltagsplanung und hitzeempfindliche Personen",
    groundLabel: "Boden und Pflanzen",
    drySubject: "neu gepflanzte und flach wurzelnde Pflanzen"
  },
  farmers: {
    impact: "Feldarbeiten und Wasserbedarf der Kultur",
    groundLabel: "Wasser im Feld",
    drySubject: "die ausgewählte Kultur und ihren Wurzelraum"
  },
  gardeners: {
    impact: "die ausgewählten Zierpflanzen und ihren Standort",
    groundLabel: "Pflanzen und Wurzelraum",
    drySubject: "die ausgewählten Pflanzen und ihren Wurzelraum"
  },
  municipal: {
    impact: "kommunale Vorsorge und öffentliche Dienste",
    groundLabel: "Boden und Grünflächen",
    drySubject: "Jungbäume und hitzeempfindliche öffentliche Pflanzungen"
  }
});

const LAYER_CONCERN = Object.freeze({
  impact: "den ausgewählten Entscheidungskontext",
  heat: "Hitzebelastung",
  dry: "trockenen Boden und Wasserstress",
  wet: "sehr nassen Boden und stehendes Wasser"
});

export const PLAIN_SOURCE_SUMMARY_DE =
  "Grundlage sind Wetter- und Radardaten des Deutschen Wetterdienstes, Bodenwasserinformationen von UFZ und DWD sowie mehrere Prognosevarianten. Exakte Werte, Modellnamen und Zeitstempel stehen unter Technische Details.";

function levelFor(score) {
  return severityLabel("de", severity(score)).toLowerCase();
}

function roundedTemperature(value) {
  return Number.isFinite(value) ? `${Math.round(value)} °C` : "eine nicht verfügbare Temperatur";
}

function heatExplanation(metrics) {
  const feelsLike = roundedTemperature(metrics.apparentMaxC);
  const warmNight = Number.isFinite(metrics.tminC) && metrics.tminC >= 20
    ? " Auch die Nacht kann warm bleiben, sodass sich Menschen und Gebäude weniger erholen beziehungsweise abkühlen können."
    : "";
  if (metrics.heatScore >= 75) {
    return `Gefährliche Hitze ist möglich. In der heißesten Tagesphase kann es sich annähernd wie ${feelsLike} anfühlen.${warmNight}`;
  }
  if (metrics.heatScore >= 55) {
    return `In den wärmsten Stunden kann es sich sehr heiß anfühlen, mit einem Spitzenwert um ${feelsLike}. Anstrengende Tätigkeiten möglichst in kühlere Zeiten legen.${warmNight}`;
  }
  if (metrics.heatScore >= 35) {
    return `Die Nachmittagshitze kann deutlich spürbar sein; der Spitzenwert liegt etwa bei ${feelsLike}. Hitzeempfindliche Personen benötigen gegebenenfalls mehr Pausen und Schatten.${warmNight}`;
  }
  return `Hitze ist in dieser Ansicht nicht das Hauptthema. In der wärmsten Phase kann es sich dennoch wie etwa ${feelsLike} anfühlen.`;
}

function groundExplanation(metrics, audience) {
  const context = CONTEXT[audience] || CONTEXT.residents;
  if (metrics.wetStressScore >= 75 && metrics.wetStressScore > metrics.dryStressScore) {
    return `Der Boden kann sehr nass sein. Senken und schlecht entwässerte Bereiche vor Nutzung oder Bearbeitung prüfen; Wasser im Wurzelraum kann ${context.drySubject} beeinträchtigen.`;
  }
  if (metrics.wetStressScore >= 55 && metrics.wetStressScore > metrics.dryStressScore) {
    return "Der Boden kann nasser als üblich bleiben. Vor dem Gießen, Befahren von Flächen oder Bodenarbeiten die Bedingungen vor Ort prüfen.";
  }
  if (metrics.dryStressScore >= 75) {
    return `Der Boden kann bis in tiefere Schichten extrem trocken sein. Vor einer Bewässerungsentscheidung die Feuchte bei ${context.drySubject} im Wurzelraum prüfen.`;
  }
  if (metrics.dryStressScore >= 55) {
    return `Der Boden ist wahrscheinlich deutlich trockener als üblich. ${context.drySubject} im Wurzelraum prüfen und sichtbare Stressstellen priorisieren.`;
  }
  if (metrics.dryStressScore >= 35) {
    return "Eine gewisse Trockenheit ist möglich. Vor routinemäßigem Gießen unterhalb der Oberfläche prüfen, da benachbarte Böden unterschiedlich sein können.";
  }
  return "Es fällt kein starkes Signal für Trockenheit oder Vernässung auf. Boden und Entwässerung können lokal trotzdem abweichen.";
}

function rainExplanation(metrics) {
  if (metrics.wetStressScore >= 75) {
    return "Starker Regen oder bereits nasser Boden können Wasser rasch aufstauen. Tiefliegende Wege meiden und amtliche Hochwasser- oder Regenhinweise befolgen.";
  }
  if (metrics.wetStressScore >= 55) {
    return "In tiefen oder schlecht entwässerten Bereichen ist stehendes Wasser möglich. Entwässerung, Flächen und Zugangswege vor Ort prüfen.";
  }
  if (metrics.wetStressScore >= 35) {
    return "Einzelne Senken können nass werden. Langsam entwässernde Stellen beobachten und unnötiges Gießen verschieben.";
  }
  if (metrics.dryStressScore >= 55 && Number.isFinite(metrics.precipitationMm) && metrics.precipitationMm < 3) {
    return "Es wird kaum nutzbarer Niederschlag erwartet; die Trockenheit dürfte sich daher nicht schnell entspannen.";
  }
  if (Number.isFinite(metrics.precipitationMm) && metrics.precipitationMm >= 10) {
    return "Es kann eine nutzbare Regenmenge fallen. In schlecht entwässerten Bereichen kann sich dennoch Wasser sammeln.";
  }
  return "Es fällt kein starkes Signal für überschüssiges Wasser auf. Kurze Schauer können kleinräumig variieren; deshalb die lokale Prognose prüfen.";
}

function reviewHeat(metrics) {
  const warmNight = Number.isFinite(metrics.tminC) && metrics.tminC >= 20
    ? " Der Datenstand zeigte außerdem eine warme Nacht mit geringer Abkühlung."
    : "";
  return `Der Datenstand zeigte ein Hitzesignal der Stufe ${levelFor(metrics.heatScore)}; die wärmsten Bedingungen fühlten sich annähernd wie ${roundedTemperature(metrics.apparentMaxC)} an.${warmNight}`;
}

function reviewGround(metrics, audience) {
  const context = CONTEXT[audience] || CONTEXT.residents;
  if (metrics.wetStressScore >= 55 && metrics.wetStressScore > metrics.dryStressScore) {
    return metrics.wetStressScore >= 75
      ? `Der Datenstand zeigte sehr nassen Boden und mögliches Wasser im Wurzelraum für ${context.drySubject}.`
      : `Der Datenstand zeigte überdurchschnittlich nassen Boden und mögliches Wasser im Wurzelraum für ${context.drySubject}.`;
  }
  if (metrics.dryStressScore >= 75) return `Der Datenstand zeigte extrem trockenen Boden mit möglichem Stress für ${context.drySubject}.`;
  if (metrics.dryStressScore >= 55) return `Der Datenstand zeigte deutlich trockeneren Boden als üblich mit möglichem Stress für ${context.drySubject}.`;
  if (metrics.dryStressScore >= 35) return "Der Datenstand zeigte eine gewisse Bodentrockenheit und wahrscheinliche Unterschiede zwischen nahe gelegenen Orten.";
  return "Der Datenstand zeigte kein starkes Trockenheits- oder Vernässungssignal; lokal können die Bedingungen abgewichen sein.";
}

function reviewRain(metrics) {
  if (metrics.wetStressScore >= 75) return "Der Datenstand zeigte starken Regen oder sehr nassen Boden mit hoher Wahrscheinlichkeit von Wasseransammlungen in Senken.";
  if (metrics.wetStressScore >= 55) return "Der Datenstand zeigte mögliches stehendes Wasser in tiefen oder schlecht entwässerten Bereichen.";
  if (metrics.wetStressScore >= 35) return "Der Datenstand zeigte, dass einzelne Senken oder langsam entwässernde Stellen nass geworden sein könnten.";
  if (metrics.dryStressScore >= 55 && Number.isFinite(metrics.precipitationMm) && metrics.precipitationMm < 3) return "Der Datenstand zeigte wenig nutzbaren Regen; eine schnelle Entspannung der Trockenheit war daher unwahrscheinlich.";
  return "Der Datenstand zeigte kein starkes Nässe-Signal; kurze Schauer können lokal abgewichen sein.";
}

export function plainConfidenceLabelDe(metrics, options = {}) {
  if (options.isRetrospective && !options.dateKind) return "Vergangenes Datum - nur zur Auswertung";
  if (options.stale && !options.isRetrospective) return "Veraltete Daten - Maßnahmen pausiert";
  return confidenceLabel("de", evidenceConfidence(metrics, options));
}

function pauseReason({ sourceStale, dateChanged }) {
  if (sourceStale) return "Mindestens eine Datenquelle ist zu alt.";
  if (dateChanged) return "In Berlin hat der Vorhersagetag gewechselt. Dieser Datenstand gehört zu einem anderen Tag.";
  return "Dieser Datenstand ist für aktuelle Hinweise zu alt.";
}

function confidenceExplanation(metrics, dateKind) {
  const { comparison, hasSpread } = evidenceConfidence(metrics, { dateKind });
  const partial = metrics.quarantine?.length ? "Die Bewertung gilt nur für einen Teil der Fläche. " : "";
  const explanation = {
    forecast: hasSpread ? "Vorhersagen können voneinander abweichen. Ein Messvergleich für diesen Tag steht noch aus."
      : "Für diese Vorhersage fehlen noch Messungen und Angaben zur Streuung.",
    preliminary: "Die Messungen decken erst einen Teil des Tages ab. Das Tagesmaximum kann noch steigen.",
    matched: "Stationen in der Umgebung ermöglichen einen Vergleich der Tageshöchsttemperatur. Boden und Niederschlag bleiben ungeprüft.",
    unmatched: "Für diesen Tag fehlt eine passende Temperaturmessung. Das lokale Ergebnis bleibt ungeprüft."
  };
  return partial + explanation[comparison];
}

export function plainLanguageSummaryDe(metrics, audience, layer, {
  regionName = "Diese Region",
  dateLabel = "das ausgewählte Datum",
  stale = false,
  isRetrospective = false
} = {}) {
  const level = levelFor(scoreForLayer(metrics, layer));
  const context = CONTEXT[audience] || CONTEXT.residents;
  const concern = layer === "impact" ? context.impact : LAYER_CONCERN[layer];
  if (isRetrospective) return `${regionName} am ${dateLabel}: Die Rekonstruktion für ein vergangenes Datum zeigte die Aufmerksamkeitsstufe ${level} für ${concern}. Sie dient der Auswertung, nicht aktuellen Maßnahmen.`;
  if (stale) return `${regionName} am ${dateLabel}: Ein veralteter Datenstand zeigt die Aufmerksamkeitsstufe ${level} für ${concern}. Vor Entscheidungen aktuelle Daten nutzen.`;
  return `${regionName} am ${dateLabel}: Aufmerksamkeitsstufe ${level} für ${concern}. Die folgenden Punkte zeigen, was als Nächstes geprüft werden sollte.`;
}

export function plainLanguageSignalsDe(metrics, audience, layer, options = {}) {
  const { stale, isRetrospective, dateKind } = options;
  const context = CONTEXT[audience] || CONTEXT.residents;
  const selectedLevel = severityLabel("de", severity(scoreForLayer(metrics, layer)));
  if (stale || isRetrospective) {
    const view = isRetrospective ? "Rekonstruktion eines vergangenen Datums" : "veralteten Datenstand";
    return [
      { label: "Gesamtsituation", text: `Aufmerksamkeitsstufe ${selectedLevel} in dieser Ansicht (${view}). Sie dient der Auswertung und ist keine aktuelle Anweisung.` },
      { label: "Hitze", text: reviewHeat(metrics) },
      { label: context.groundLabel, text: reviewGround(metrics, audience) },
      { label: "Regen und stehendes Wasser", text: reviewRain(metrics) },
      { label: "Aussagesicherheit", text: isRetrospective ? confidenceExplanation(metrics, "past") : pauseReason(options) }
    ];
  }
  return [
    { label: "Gesamtsituation", text: `Aufmerksamkeitsstufe ${selectedLevel} in der ausgewählten Ansicht. Dies ist ein Planungssignal, keine amtliche Warnung und keine automatische Anweisung.` },
    { label: "Hitze", text: heatExplanation(metrics) },
    { label: context.groundLabel, text: groundExplanation(metrics, audience) },
    { label: "Regen und stehendes Wasser", text: rainExplanation(metrics) },
    { label: "Aussagesicherheit", text: confidenceExplanation(metrics, dateKind) }
  ];
}

export function plainActionCategoryDe(category) {
  const labels = {
    "Official check": "Amtliche Hinweise prüfen",
    Verify: "Vor Ort prüfen",
    Validate: "Vor Ort prüfen",
    "Check locally": "Vor Ort prüfen",
    "Do not automate": "Menschliche Entscheidung erforderlich",
    "Activation gate": "Vor Aktivierung",
    Retrospective: "Vergangenheitskontext",
    "Very high": "Prioritäre Maßnahme",
    High: "Prioritäre Maßnahme",
    Moderate: "Sinnvoller Schritt",
    Plan: "Vorausplanen"
  };
  return labels[category] || category;
}

export function plainActionsForDe(metrics, audience, options = {}) {
  return actionsFor(metrics, audience, { ...options, language: "de", plain: true }).actions;
}

export function plainDecisionNoteDe(audience, options = {}) {
  if (options.isRetrospective) return "Diese Ansicht eines vergangenen Datums dient nur der Auswertung. Sie ist keine Empfehlung für heute; der aktuelle amtliche Warnfeed beschreibt das vergangene Datum möglicherweise nicht.";
  if (options.stale) return pauseReason(options) + " Handlungsvorschläge sind pausiert. Aktuelle amtliche Informationen und lokale Bedingungen prüfen.";
  if (audience === "farmers") return "Diese Hinweise priorisieren Feldprüfungen. Sie legen weder Bewässerungsmengen noch Erntezeitpunkt, Behandlungen oder andere kostenintensive Maßnahmen automatisch fest.";
  if (audience === "gardeners") return "Diese Hinweise helfen bei der nächsten Prüfung. Vor einer Handlung den tatsächlichen Topf oder das Beet, den Pflanzenzustand, die Entwässerung und lokale Gießregeln beachten.";
  if (audience === "municipal") return "Diese Hinweise priorisieren Vorsorgeprüfungen. Nur die zuständige Behörde kann eine offizielle Reaktion aktivieren.";
  return "Dies sind risikoarme Planungshinweise. Aktuelle amtliche Gesundheits-, Wetter-, Katastrophenschutz- und Hochwasserhinweise haben Vorrang.";
}

export function technicalGuidanceForDe(metrics, audience, options = {}) {
  const notes = {
    farmers: "Die landwirtschaftlichen Hinweise sind eine abgestufte Prüfliste. Feldbeobachtungen, Kultur- und Bodenparameter, amtliche Prognosen, Wasserregeln, Produktvorgaben und qualifizierte Beratung bleiben entscheidend.",
    gardeners: "Die Gartenhinweise übersetzen regionale Wetter- und Bodenwassersignale in beobachtungsbasierte Prüfungen. Pflanzenzustand, Feuchte in Topf oder Beet, Entwässerung, örtliche Regeln und Produktangaben bleiben entscheidend.",
    municipal: "HeatLens ordnet Vorsorgeprüfungen; es gibt keine amtliche Warnung heraus und aktiviert keine kommunale Reaktion.",
    residents: "Hinweise für die Bevölkerung beschränken sich auf risikoarme Handlungen. Amtliche DWD-, Gesundheits-, Katastrophenschutz- und lokale Hochwasserhinweise haben Vorrang."
  };
  return { ...actionsFor(metrics, audience, { ...options, language: "de" }), note: notes[audience] || notes.residents };
}
