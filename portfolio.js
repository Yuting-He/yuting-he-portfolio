(() => {
  const list = document.querySelector("#project-list");
  const controls = document.querySelector("#focus-choices");
  const buttons = controls.querySelectorAll("button");
  const contact = document.querySelector("#contact-title");
  const heatlens = document.querySelector("#heatlens");
  const gridscout = document.querySelector("#gridscout");
  const drought = document.querySelector("#drought");

  // Enlarged text can wrap the navigation without changing the viewport.
  // A multi-row header must scroll away so it cannot hide a fragment target.
  const header = document.querySelector(".header-inner");
  function fitHeader() {
    const wrapped = header.offsetHeight > parseFloat(getComputedStyle(header).minHeight) + 1;
    document.body.classList.toggle("wrapped-nav", wrapped);
  }
  if ("ResizeObserver" in window) {
    fitHeader();
    new ResizeObserver(fitHeader).observe(header);
  }

  const paths = {
    overview: { projects: [heatlens, gridscout, drought], invitation: contact.textContent },
    risk: { projects: [heatlens, drought, gridscout], invitation: "Let’s talk about hydrology and spatial risk" },
    ml: { projects: [drought, gridscout, heatlens], invitation: "Let’s talk about forecasting and validation" },
    tools: { projects: [gridscout, heatlens, drought], invitation: "Let’s talk about decision tools" }
  };

  // Capture the static copy once so the default view also works without JavaScript.
  const munich = heatlens.querySelector("#munich-demo").getAttribute("href");
  const replay = heatlens.querySelector('a[href="./heatlens-case.html"]');
  const spatialMethod = heatlens.querySelector("#spatial-method").getAttribute("href");
  const screen = heatlens.querySelector("#heatlens-screen");
  const map = heatlens.querySelector("#munich-map");
  const example = map.parentElement;
  const variants = [
    [".eyebrow", "textContent", "Climate risk & GIS · HeatLens Germany"],
    ["h3", "textContent", "Rivers across borders"],
    [".question", "textContent", "A river basin crosses several districts. How much of its signal belongs in each district?"],
    [".evidence", "textContent", "I calculated where hydrological and administrative boundaries overlap. HeatLens uses the shared area to combine basin signals for 400 districts and keeps state warnings separate."],
    [".limit", "textContent", "Regional screening cannot predict damage to a specific property."],
    [".primary span", "textContent", "Explore Munich"],
    [".primary", "href", munich],
    [".secondary span", "textContent", "Read the spatial method"],
    [".secondary span:last-child", "textContent", "↗"],
    [".secondary", "href", spatialMethod]
  ].map(([selector, key, risk]) => {
    const node = heatlens.querySelector(selector);
    const original = key === "textContent" ? node.textContent : node.getAttribute(key);
    return spatial => {
      const value = spatial ? risk : original;
      if (key === "textContent") node.textContent = value;
      else node.setAttribute(key, value);
    };
  });

  function readFocus() {
    const value = new URL(location.href).searchParams.get("focus");
    return Object.hasOwn(paths, value) ? value : "overview";
  }

  let current;
  function render(focus) {
    if (focus === current) return;
    const { projects, invitation } = paths[focus];
    replay.setAttribute("href", "./heatlens-case.html" + (focus === "overview" ? "" : "?focus=" + focus));
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.focus === focus));
    if ((current === "risk") !== (focus === "risk")) {
      for (const update of variants) update(focus === "risk");
      heatlens.insertBefore(focus === "risk" ? map : screen, heatlens.querySelector(".case"));
      example.append(focus === "risk" ? screen : map);
    }
    // Move the existing articles so tab order, reading order and visual order agree.
    projects.forEach((project, index) => {
      if (list.children[index] !== project) list.insertBefore(project, list.children[index]);
    });
    contact.textContent = invitation;
    if (current !== undefined) {
      document.querySelector("#focus-status").textContent = projects[0].querySelector("h3").textContent + " is now first.";
    }
    current = focus;
  }

  function revealNote() {
    const target = document.getElementById(location.hash.slice(1));
    if (target?.classList.contains("note")) target.closest("details").open = true;
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      const focus = button.dataset.focus;
      const url = new URL(location.href);
      if (focus === "overview") url.searchParams.delete("focus");
      else url.searchParams.set("focus", focus);
      if (focus === current && (focus !== "overview" || url.href === location.href)) return;
      // Local file previews may disallow changes to the query via pushState.
      if (url.protocol === "file:") {
        location.assign(url.href);
        return;
      }
      history.pushState(null, "", url);
      render(focus);
    });
  }
  window.addEventListener("popstate", () => render(readFocus()));
  window.addEventListener("hashchange", revealNote);
  render(readFocus());
  document.querySelector("#projects-title").textContent = "Explore by interest";
  controls.removeAttribute("inert");
  revealNote();
})();
