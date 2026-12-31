import { actionsFor, evidenceConfidence, scoreForLayer, severity } from "./heatwave-model.js";

const AUDIENCE_CONTEXT = Object.freeze({
  residents: {
    impact: "everyday plans and heat-sensitive people",
    groundLabel: "Soil and plants",
    drySubject: "newly planted and shallow-rooted plants"
  },
  farmers: {
    impact: "field work and crop water needs",
    groundLabel: "Field water",
    drySubject: "the selected crop and its root zone"
  },
  gardeners: {
    impact: "the selected ornamental plants and growing place",
    groundLabel: "Plants and root conditions",
    drySubject: "the selected plants and their root area"
  },
  municipal: {
    impact: "local preparedness and public services",
    groundLabel: "Ground and green spaces",
    drySubject: "young trees and heat-sensitive public planting"
  }
});

const LAYER_CONCERN = Object.freeze({
  impact: "the selected decision context",
  heat: "heat exposure",
  dry: "dry soil and water stress",
  wet: "very wet ground and standing water"
});

export const PLAIN_SOURCE_SUMMARY =
  "Based on weather and radar data from Germany's national weather service, soil-water information from the Helmholtz Centre for Environmental Research and the national weather service, and several forecast versions. Exact values, model names, and timestamps are available in Technical detail.";

function roundedTemperature(value) {
  return Number.isFinite(value) ? `${Math.round(value)} °C` : "an unavailable temperature";
}

function heatExplanation(metrics) {
  const feelsLike = roundedTemperature(metrics.apparentMaxC);
  const warmNight = Number.isFinite(metrics.tminC) && metrics.tminC >= 20
    ? " The night may also stay warm, giving people and buildings less time to cool down."
    : "";
  if (metrics.heatScore >= 75) {
    return `Dangerous heat is possible. The hottest part of the day may feel close to ${feelsLike}.${warmNight}`;
  }
  if (metrics.heatScore >= 55) {
    return `It may feel very hot during the warmest hours, reaching about ${feelsLike}. Plan strenuous activity for a cooler time.${warmNight}`;
  }
  if (metrics.heatScore >= 35) {
    return `Afternoon heat may be noticeable, with a peak near ${feelsLike}. Heat-sensitive people may need more breaks and shade.${warmNight}`;
  }
  return `Heat is not the main concern in this view. The warmest period may still feel close to ${feelsLike}.`;
}

function groundExplanation(metrics, audience) {
  const context = AUDIENCE_CONTEXT[audience] || AUDIENCE_CONTEXT.residents;
  if (metrics.wetStressScore >= 75 && metrics.wetStressScore > metrics.dryStressScore) {
    return `The ground may be very wet. Check low spots and poorly drained areas before using or working on them; ${context.drySubject} may be affected by water around the roots.`;
  }
  if (metrics.wetStressScore >= 55 && metrics.wetStressScore > metrics.dryStressScore) {
    return `The ground may stay wetter than usual. Check conditions locally before watering, driving on fields, or scheduling ground work.`;
  }
  if (metrics.dryStressScore >= 75) {
    return `The soil may be extremely dry, including below the surface. Prioritise a local moisture check for ${context.drySubject} before deciding how much water is needed.`;
  }
  if (metrics.dryStressScore >= 55) {
    return `The soil is likely much drier than usual. Check ${context.drySubject} at root depth and focus attention where stress is visible.`;
  }
  if (metrics.dryStressScore >= 35) {
    return `Some dryness is possible. Check below the surface before routine watering because nearby soils can differ.`;
  }
  return "No strong dry-soil or waterlogged-ground signal stands out, but local soil and drainage can still differ.";
}

function rainExplanation(metrics) {
  if (metrics.wetStressScore >= 75) {
    return "Heavy rain or already wet ground could make water collect quickly. Avoid low routes and follow official flood or rain instructions.";
  }
  if (metrics.wetStressScore >= 55) {
    return "Standing water is possible in low or poorly drained places. Check local drains, fields, and access routes before acting.";
  }
  if (metrics.wetStressScore >= 35) {
    return "Some low spots may become wet. Watch places that drain slowly and delay unnecessary watering.";
  }
  if (metrics.dryStressScore >= 55 && Number.isFinite(metrics.precipitationMm) && metrics.precipitationMm < 3) {
    return "Little useful rain is expected, so current dryness is unlikely to ease quickly.";
  }
  if (Number.isFinite(metrics.precipitationMm) && metrics.precipitationMm >= 10) {
    return "A useful amount of rain may fall, although water can still collect in poorly drained places.";
  }
  return "No strong excess-water signal stands out. Check the local forecast because short showers can vary over small distances.";
}

function reviewHeatExplanation(metrics) {
  const level = severity(metrics.heatScore).label.toLowerCase();
  const warmNight = Number.isFinite(metrics.tminC) && metrics.tminC >= 20
    ? " The snapshot also showed a warm night with limited cooling."
    : "";
  return `The snapshot recorded a ${level} heat signal, with the warmest conditions feeling close to ${roundedTemperature(metrics.apparentMaxC)}.${warmNight}`;
}

function reviewGroundExplanation(metrics, audience) {
  const context = AUDIENCE_CONTEXT[audience] || AUDIENCE_CONTEXT.residents;
  if (metrics.wetStressScore >= 55 && metrics.wetStressScore > metrics.dryStressScore) {
    return metrics.wetStressScore >= 75
      ? `The snapshot indicated very wet ground and possible water around the roots of ${context.drySubject}.`
      : `The snapshot indicated wetter-than-usual ground and possible water around the roots of ${context.drySubject}.`;
  }
  if (metrics.dryStressScore >= 75) {
    return `The snapshot indicated extremely dry soil, including below the surface, with possible stress for ${context.drySubject}.`;
  }
  if (metrics.dryStressScore >= 55) {
    return `The snapshot indicated much drier-than-usual soil and possible stress for ${context.drySubject}.`;
  }
  if (metrics.dryStressScore >= 35) {
    return "The snapshot indicated some soil dryness, with likely differences between nearby places.";
  }
  return "The snapshot did not show a strong dry-soil or waterlogged-ground signal, although local conditions may have differed.";
}

function reviewRainExplanation(metrics) {
  if (metrics.wetStressScore >= 75) {
    return "The snapshot indicated heavy rain or very wet ground, with a strong possibility of water collecting in low places.";
  }
  if (metrics.wetStressScore >= 55) {
    return "The snapshot indicated possible standing water in low or poorly drained places.";
  }
  if (metrics.wetStressScore >= 35) {
    return "The snapshot indicated that some low or slowly drained places may have become wet.";
  }
  if (metrics.dryStressScore >= 55 && Number.isFinite(metrics.precipitationMm) && metrics.precipitationMm < 3) {
    return "The snapshot showed little useful rain, so the dry conditions were unlikely to ease quickly.";
  }
  return "The snapshot did not show a strong excess-water signal, though short showers may have varied locally.";
}

export function plainConfidenceLabel(metrics, options = {}) {
  if (options.isRetrospective && !options.dateKind) return "Past-date view - for review only";
  if (options.stale && !options.isRetrospective) return "Out-of-date data - actions paused";
  return evidenceConfidence(metrics, options).label;
}

function pauseReason({ sourceStale, dateChanged }) {
  if (sourceStale) return "One or more sources are too old for current guidance.";
  if (dateChanged) return "The forecast day has changed in Berlin. This snapshot belongs to a different day.";
  return "This snapshot is too old for current guidance.";
}

function confidenceExplanation(metrics, dateKind) {
  const { comparison, hasSpread } = evidenceConfidence(metrics, { dateKind });
  const partial = metrics.quarantine?.length ? "The assessment covers only part of the area. " : "";
  const explanation = {
    forecast: hasSpread ? "Forecasts can differ. The day has not yet been checked against measurements."
      : "Measurements are not yet available for this forecast. The range between forecasts is also unavailable.",
    preliminary: "Only part of the day has been observed. The final daily high can still change.",
    matched: "Nearby stations provide a check on the daily high. This comparison does not verify soil or rainfall conditions.",
    unmatched: "No matching daily temperature observation is available. The local result remains unverified."
  };
  return partial + explanation[comparison];
}

export function plainLanguageSummary(metrics, audience, layer, {
  regionName = "This area",
  dateLabel = "the selected date",
  stale = false,
  isRetrospective = false
} = {}) {
  const level = severity(scoreForLayer(metrics, layer)).label.toLowerCase();
  const audienceContext = AUDIENCE_CONTEXT[audience] || AUDIENCE_CONTEXT.residents;
  const concern = layer === "impact" ? audienceContext.impact : LAYER_CONCERN[layer];
  if (isRetrospective) {
    return `${regionName} on ${dateLabel}: a past-date reconstruction showed ${level} concern for ${concern}. It is for review, not current action.`;
  }
  if (stale) {
    return `${regionName} on ${dateLabel}: an out-of-date snapshot shows ${level} concern for ${concern}. Use current data before deciding what to do.`;
  }
  return `${regionName} on ${dateLabel}: ${level} concern for ${concern}. Use the points below to decide what to check next.`;
}

export function plainLanguageSignals(metrics, audience, layer, options = {}) {
  const { stale, isRetrospective, dateKind } = options;
  const context = AUDIENCE_CONTEXT[audience] || AUDIENCE_CONTEXT.residents;
  const selectedLevel = severity(scoreForLayer(metrics, layer)).label;
  if (stale || isRetrospective) {
    const viewKind = isRetrospective ? "past-date reconstruction" : "out-of-date snapshot";
    return [
      {
        label: "Overall situation",
        text: `${selectedLevel} concern in this ${viewKind}. It is shown for review and is not a current instruction.`
      },
      { label: "Heat", text: reviewHeatExplanation(metrics) },
      { label: context.groundLabel, text: reviewGroundExplanation(metrics, audience) },
      { label: "Rain and standing water", text: reviewRainExplanation(metrics) },
      {
        label: "How sure we are",
        text: isRetrospective ? confidenceExplanation(metrics, "past") : pauseReason(options)
      }
    ];
  }
  return [
    {
      label: "Overall situation",
      text: `${selectedLevel} concern in the selected view. This is a planning signal, not an official warning or an automatic instruction.`
    },
    { label: "Heat", text: heatExplanation(metrics) },
    { label: context.groundLabel, text: groundExplanation(metrics, audience) },
    { label: "Rain and standing water", text: rainExplanation(metrics) },
    { label: "How sure we are", text: confidenceExplanation(metrics, dateKind) }
  ];
}

export function plainActionCategory(category) {
  if (category === "Official check") return "Check official advice";
  if (category === "Verify" || category === "Validate" || category === "Check locally") return "Check locally";
  if (category === "Do not automate") return "Human decision required";
  if (category === "Activation gate") return "Before activating";
  if (category === "Retrospective") return "Past-date context";
  if (category === "Very high" || category === "High") return "Priority action";
  if (category === "Moderate") return "Worth doing";
  if (category === "Plan") return "Plan ahead";
  return category;
}

export function plainActionsFor(metrics, audience, options = {}) {
  return actionsFor(metrics, audience, { ...options, language: "en", plain: true }).actions;
}

export function plainDecisionNote(audience, options = {}) {
  if (options.isRetrospective) {
    return "This past-date view is for review only. It must not be read as advice for today, and the current official-warning feed may not describe that past date.";
  }
  if (options.stale) {
    return pauseReason(options) + " Action suggestions are paused. Check current official information and local conditions.";
  }
  if (audience === "farmers") {
    return "These suggestions help prioritise field checks. They do not set irrigation amounts, harvest timing, treatments, or other costly operations automatically.";
  }
  if (audience === "gardeners") {
    return "These suggestions help decide what to inspect next. Check the actual pot, bed, plant condition, drainage, and local watering rules before acting.";
  }
  if (audience === "municipal") {
    return "These suggestions help prioritise preparedness checks. Only the responsible authority can activate an official response.";
  }
  return "These are low-regret planning suggestions. Current official health, weather, civil-protection, and local flood instructions take precedence.";
}
