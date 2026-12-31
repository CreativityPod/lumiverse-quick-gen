// QuickGen 0.4.4 — generated from src/.

// src/model.ts
var drawerAssetId = (job) => job.id + ":" + job.phase;
var emptyStep = (kind) => ({
  connectionId: "",
  workflowId: "",
  presetId: "",
  prompt: "",
  negativePrompt: "",
  fields: {},
  source: "none",
  outputNodeId: "",
  bypassLoras: kind === "video",
  timeoutSeconds: kind === "video" ? 1800 : 300
});
function workflows(connection) {
  const entries = connection?.metadata.comfyui_workflows;
  if (Array.isArray(entries) && entries.length)
    return entries.filter((entry) => !!entry?.id && !!entry?.config?.workflow_api_json);
  const config = connection?.metadata.comfyui;
  return config?.workflow_api_json ? [{ id: "__legacy__", name: "Imported workflow", config }] : [];
}
function sceneWorkflow(connection, preferredId) {
  const list = workflows(connection).filter((w) => w.config.field_mappings?.some((m) => m.mappedAs === "positive_prompt"));
  return list.find((w) => w.id === preferredId) ?? list.find((w) => w.id === connection?.metadata.comfyui_active_workflow_id) ?? list[0];
}
function sceneDefaults(catalog, saved) {
  const { connections, presets } = catalog;
  const preferred = connections.find((c) => c.id === saved?.connectionId);
  const active = connections.find((c) => c.id === catalog.activeConnectionId);
  const connection = [preferred, active, ...connections].find((c) => sceneWorkflow(c)) ?? active ?? connections[0];
  const workflow = sceneWorkflow(connection, connection === preferred ? saved?.workflowId : undefined);
  const preset = presets.find((p) => p.id === saved?.presetId) ?? presets.find((p) => p.id === catalog.activeId) ?? presets[0];
  return {
    connectionId: connection?.id ?? "",
    workflowId: workflow?.id ?? "",
    presetId: saved?.presetId === "" ? "" : preset?.id ?? ""
  };
}
function supportsSourceImage(workflow) {
  return workflow?.config.field_mappings.some((mapping) => {
    const node = workflow.config.workflow_api_json?.[mapping.nodeId];
    return mapping.mappedAs === "init_image" && !!node?.inputs && Object.hasOwn(node.inputs, mapping.fieldName);
  }) ?? false;
}
function fieldControls(workflow, inputImages) {
  if (!workflow)
    return [];
  const customKeys = new Set(workflow.config.field_mappings.filter((mapping) => mapping.mappedAs === "custom").map((mapping) => `${mapping.nodeId}:${mapping.fieldName}`));
  const unique = new Map;
  for (const mapping of workflow.config.field_mappings) {
    const key = `${mapping.nodeId}:${mapping.fieldName}`;
    const previous = unique.get(key);
    if (!previous || previous.mappedAs === "custom" && mapping.mappedAs !== "custom")
      unique.set(key, mapping);
  }
  return [...unique.values()].filter((mapping) => !["positive_prompt", "negative_prompt"].includes(mapping.mappedAs)).flatMap((mapping) => {
    if (mapping.mappedAs === "init_image" && !customKeys.has(`${mapping.nodeId}:${mapping.fieldName}`))
      return [];
    const node = workflow.config.workflow_api_json?.[mapping.nodeId];
    const value = node?.inputs[mapping.fieldName];
    if (!["string", "number", "boolean"].includes(typeof value))
      return [];
    const key = `${mapping.nodeId}:${mapping.fieldName}`;
    const imageField = customKeys.has(key) && mapping.fieldName === "image" && typeof value === "string";
    const inputImage = imageField && node?.class_type === "LoadImage";
    const options = (inputImage ? inputImages : undefined) ?? workflow.config.field_options?.[key] ?? [];
    const imageChoice = imageField && (inputImage || options.length > 0);
    return [{ key, semantic: mapping.mappedAs, label: `${mapping.fieldName.replaceAll("_", " ")} · ${node?._meta?.title || node?.class_type || mapping.nodeId} (${mapping.nodeId})`, value, options, inputImage, imageChoice }];
  });
}
function inputImageValues(workflow, fields) {
  const files = {};
  for (const field of fieldControls(workflow)) {
    const value = fields[field.key];
    if (field.imageChoice && typeof value === "string")
      files[field.key] = value;
  }
  return files;
}
var portraitFolder = "LivingCast/portraits/";
var isPortraitFile = (value) => typeof value === "string" && /^LivingCast\/portraits\/[a-f0-9]{64}(?: \(\d+\))?\.(?:png|jpe?g|webp)$/.test(value);
function withoutPortraits(step) {
  return { ...step, fields: Object.fromEntries(Object.entries(step.fields).filter(([, v]) => !isPortraitFile(v))) };
}
var portraitComposition = "Solo upper-body portrait, facing the camera, relaxed neutral expression, centered at eye level. Full head and shoulders in frame with room around the face, soft even lighting, plain background.";
var portraitReferencePrompt = "Create a portrait of the same person shown in the reference image. Preserve their identity, facial structure, facial features, eye color, skin tone, hairstyle, hair color, and distinctive characteristics. Maintain a faithful resemblance to the reference image.";
var portraitNegative = "multiple people, cropped head, obstructed face, text, watermark";
function hasLiveMacro(text) {
  return /\{\{|<(?:user|char|bot)>/i.test(text);
}

// src/controls.ts
var el = (tag, text = "", className = "") => {
  const node = document.createElement(tag);
  if (text)
    node.textContent = text;
  if (className)
    node.className = className;
  return node;
};
function control(label, node) {
  const wrapper = el("label");
  wrapper.append(el("span", label), node);
  return wrapper;
}
function select(items, value, changed) {
  const node = el("select");
  for (const item of items) {
    const option = el("option", item.label);
    option.value = item.value;
    option.disabled = item.disabled ?? false;
    node.append(option);
  }
  if (value && !items.some((item) => item.value === value)) {
    const missing = el("option", `Unavailable selection (${value})`);
    missing.value = value;
    node.append(missing);
  }
  node.value = value;
  node.onchange = () => changed(node.value);
  const wrapper = el("span", "", "qg-select");
  wrapper.append(node);
  return wrapper;
}
function defaultSelection(step, catalog) {
  if (!catalog)
    return;
  if (!step.connectionId)
    step.connectionId = catalog.connections.find((c) => c.id === catalog.activeConnectionId)?.id || catalog.connections[0]?.id || "";
  const connection = catalog.connections.find((c) => c.id === step.connectionId);
  if (!step.workflowId)
    step.workflowId = String(connection?.metadata.comfyui_active_workflow_id || workflows(connection)[0]?.id || "");
}
function workflowSelectors(panel, step, catalog, changeWorkflow) {
  const list = workflows(catalog?.connections.find((c) => c.id === step.connectionId));
  const connections = catalog?.connections ?? [];
  panel.append(control("ComfyUI connection", select([{ value: "", label: "Choose a connection" }, ...connections.map((c) => ({ value: c.id, label: c.name }))], step.connectionId, (value) => changeWorkflow(value, ""))));
  panel.append(control("Workflow", select([{ value: "", label: "Choose a saved workflow" }, ...list.map((w) => ({ value: w.id, label: w.name }))], step.workflowId, (value) => changeWorkflow(step.connectionId, value))));
}
function workflowFields(step, connection, workflow, changed, gallery, separateImages = false) {
  const controls = fieldControls(workflow, connection?.inputImages).filter((field) => step.bypassLoras || !field.semantic.startsWith("lora_"));
  const imageRows = [];
  const fields = el("details");
  fields.open = true;
  const count = separateImages ? controls.filter((field) => !field.inputImage).length : controls.length;
  fields.append(el("summary", `Workflow fields · ${count}`));
  if (!count)
    fields.append(el("small", "Map CUSTOM FIELDS in ImgGen when importing the workflow to expose more controls here."));
  for (const field of controls) {
    const value = Object.hasOwn(step.fields, field.key) ? step.fields[field.key] : field.value;
    if (field.inputImage && (connection?.inputImages !== undefined || field.options.length) && isPortraitFile(value) && !field.options.includes(value)) {
      field.options = [value, ...field.options];
    }
    const update = (value) => {
      step.fields[field.key] = value;
      changed(field.imageChoice);
    };
    let node;
    if (field.inputImage && connection?.inputImages !== undefined) {
      const items = field.options.map((name) => ({ value: name, label: name }));
      const available = field.options.includes(String(value));
      if (!available)
        items.unshift({ value: "", label: items.length ? "Choose a ComfyUI input image" : "No ComfyUI input images", disabled: true });
      node = select(items, available ? String(value) : "", update);
    } else if (field.options.length) {
      node = select(field.options.map((value) => ({ value, label: value })), String(value), (value) => update(typeof field.value === "number" ? Number(value) : typeof field.value === "boolean" ? value === "true" : value));
    } else if (typeof field.value === "boolean") {
      const input = el("input");
      input.type = "checkbox";
      input.checked = Boolean(value);
      input.onchange = () => update(input.checked);
      node = input;
    } else {
      const input = el("input");
      input.type = typeof field.value === "number" ? "number" : "text";
      input.step = "any";
      input.required = input.type === "number";
      input.value = String(value);
      input.onchange = () => update(typeof field.value === "number" ? Number(input.value) : input.value);
      node = input;
    }
    if (field.semantic === "init_image" && step.source !== "none")
      (node.querySelector("select") ?? node).disabled = true;
    const label = control(field.label, node);
    if (!field.inputImage) {
      fields.append(label);
      continue;
    }
    const group = el("div", "", "qg-image-field");
    const row = el("div", "", "qg-load-image");
    row.append(label);
    const dropdown = node.querySelector("select");
    if (dropdown) {
      const button = el("button", "", "qg-preview-button");
      button.type = "button";
      button.title = connection?.canPreviewInputs === false ? "Grant QuickGen the CORS Proxy permission to preview ComfyUI images" : dropdown.disabled ? "A source image overrides this input" : !field.options.length ? "No input images to preview" : "Preview ComfyUI input images";
      button.setAttribute("aria-label", button.title + " for " + field.label);
      button.setAttribute("aria-haspopup", "dialog");
      button.disabled = dropdown.disabled || !field.options.length || connection?.canPreviewInputs === false;
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS(svg.namespaceURI, "path");
      path.setAttribute("d", "M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l5-5 4 4 4-5 5 6M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0");
      svg.append(path);
      button.append(svg);
      button.onclick = () => gallery.open(step, field, dropdown, button, update);
      row.append(button);
    }
    group.append(row);
    if (!separateImages)
      fields.append(group);
    imageRows.push({ field, group });
  }
  return { fields, imageRows, count };
}
function runOptions(advanced, step, kind, workflow, changed) {
  const nodes = Object.entries(workflow?.config.workflow_api_json ?? {}).filter(([, node]) => /save|combine|preview|output/i.test(node.class_type));
  advanced.append(control("Final output node", select([{ value: "", label: `Auto · saved ${kind} output` }, ...nodes.map(([id, node]) => ({ value: id, label: `${node._meta?.title || node.class_type} (${id})` }))], step.outputNodeId, (value) => {
    step.outputNodeId = value;
    changed();
  })));
  const timeout = el("input");
  timeout.type = "number";
  timeout.required = true;
  timeout.min = "15";
  timeout.max = "3600";
  timeout.value = String(step.timeoutSeconds);
  timeout.onchange = () => {
    step.timeoutSeconds = Number(timeout.value);
    changed();
  };
  advanced.append(control("Generation timeout · seconds", timeout));
}

// src/portrait-files.ts
function portraitFiles(step, connection, rows, gallery, request, changed, source) {
  if (connection.canPreviewInputs === false)
    return;
  const ids = { connectionId: connection.id, workflowId: step.workflowId };
  const previews = new Map;
  for (const { field, group } of rows) {
    let apply = function(file) {
      if (!group.isConnected)
        return;
      if (override)
        step.source = "none";
      if (file)
        step.fields[field.key] = file;
      else
        delete step.fields[field.key];
      changed();
    }, button = function(label, fn) {
      const b = el("button", label, "qg-outline");
      b.type = "button";
      b.setAttribute("aria-label", label + " for " + field.label);
      b.onclick = async () => {
        b.disabled = true;
        try {
          await fn();
        } catch (error) {
          hint.textContent = error instanceof Error ? error.message : String(error);
        } finally {
          b.disabled = false;
        }
      };
      buttons.append(b);
      return b;
    }, clearButton = function() {
      button("Clear portrait", () => apply(""));
    }, preview = function(filename, title, use) {
      const img = el("img");
      img.alt = title;
      section.prepend(img);
      info.prepend(el("strong", title));
      if (use)
        use.disabled = true;
      if (!previews.has(filename))
        previews.set(filename, request("qg_preview_input_image", { ...ids, fieldKey: field.key, filename }));
      previews.get(filename).then((src) => {
        img.src = src;
        if (use)
          use.disabled = false;
      }).catch(() => {
        img.remove();
        hint.textContent = "Portrait unavailable. Choose a saved portrait or refresh ComfyUI.";
      });
    }, showCurrent = function() {
      if (!current)
        return;
      clearButton();
      preview(current, "Selected portrait");
    };
    const section = el("div", "", "qg-files");
    const info = el("div");
    const buttons = el("div", "", "qg-reference-buttons");
    const hint = el("small");
    hint.setAttribute("role", "status");
    const override = field.semantic === "init_image" && step.source !== "none";
    const value = step.fields[field.key] ?? field.value;
    const current = !override && isPortraitFile(value) ? value : "";
    const browse = button("Saved Portraits", async () => {
      hint.textContent = "Loading portraits…";
      const files = await request("qg_saved_portraits", ids);
      if (!browse.isConnected)
        return;
      hint.textContent = files.length ? override ? "Use image replaces the source override." : "" : "No saved portraits on this server.";
      if (files.length)
        gallery.open(step, { ...field, options: files }, undefined, browse, apply);
    });
    browse.setAttribute("aria-haspopup", "dialog");
    const scene = source && "load" in source ? source : undefined;
    if (override)
      hint.textContent = "Choosing a portrait replaces the source override.";
    info.append(buttons, hint);
    section.append(info);
    group.append(section);
    if (!scene?.automatic)
      showCurrent();
    if (scene) {
      const input = group.querySelector(".qg-load-image input, .qg-load-image select");
      const initial = input.value;
      const status = el("small");
      status.setAttribute("role", "status");
      info.append(status);
      if (scene.automatic)
        status.textContent = "Checking Living Cast portrait…";
      scene.load.then((portrait) => {
        if (!group.isConnected)
          return;
        status.textContent = "";
        if (!portrait) {
          if (scene.automatic) {
            showCurrent();
            status.textContent = "No Living Cast portrait assigned on this server. Using the workflow input.";
          }
          scene.accept();
          return;
        }
        if (!scene.automatic || input.value !== initial) {
          button("Restore Living Cast portrait", scene.restore);
          scene.accept();
          return;
        }
        const { filename, name, preview: src } = portrait;
        if (input.tagName === "SELECT" && ![...input.options].some((o) => o.value === filename)) {
          const option = el("option", filename);
          option.value = filename;
          input.prepend(option);
        }
        input.value = filename;
        const image = el("img");
        image.alt = name + " · Living Cast portrait";
        image.src = src;
        section.prepend(image);
        info.prepend(el("strong", image.alt));
        clearButton();
        scene.accept(filename);
      }).catch(() => {
        if (!group.isConnected)
          return;
        if (scene.automatic)
          showCurrent();
        status.textContent = "Living Cast portrait unavailable. Choose a reference manually.";
        scene.accept();
      });
    } else if (!current && source && "origin" in source)
      Promise.resolve(source).then((assigned) => {
        if (!assigned || assigned.origin !== connection.portraitOrigin || !group.isConnected)
          return;
        const file = portraitFolder + assigned.image;
        if (!isPortraitFile(file))
          return;
        const use = button((override ? "Replace override with " : "Use ") + assigned.name + "’s portrait", () => apply(file));
        buttons.prepend(use);
        preview(file, assigned.name + " · current Living Cast portrait", use);
      });
  }
}

// src/living-cast.ts
var loopback = ["localhost", "127.0.0.1", "[::1]"];
function livingCastOrigin(input) {
  try {
    const value = input.trim();
    if (!/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value))
      return;
    const url = new URL(value);
    const host = url.hostname;
    const lan = /^\d+\.\d+\.\d+\.\d+$/.test(host) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
    if (loopback.includes(host) || lan)
      return url.origin;
  } catch {}
}
function portraitOrigins(origin, settings) {
  if (settings?.useCustomLivingCastUrl)
    return [settings.customLivingCastUrl];
  if (!origin)
    return [];
  const url = new URL(origin);
  if (!loopback.includes(url.hostname))
    return [origin];
  return [origin, ...loopback.filter((host) => host !== url.hostname).map((host) => url.protocol + "//" + host + (url.port ? ":" + url.port : ""))];
}

// src/living-cast-control.ts
function livingCastControl(connection, saved, request, redraw, refresh) {
  const root = el("div", "", "qg-living-cast");
  const label = el("label", "", "qg-check");
  const toggle = el("input");
  toggle.type = "checkbox";
  toggle.checked = saved?.useCustomLivingCastUrl ?? false;
  label.append(toggle, document.createTextNode("Use custom ComfyUI Living Cast URL"));
  const row = el("div", "", "qg-living-address");
  const input = el("input");
  input.type = "url";
  input.placeholder = "http://127.0.0.1:8188";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("aria-label", "ComfyUI Living Cast URL");
  const button = el("button", "Refresh portraits", "qg-outline");
  button.type = "button";
  row.append(input, button, el("small", "Enter the ComfyUI URL configured in SCE Living Cast."));
  const status = el("small");
  status.setAttribute("role", "status");
  root.append(label, row, status);
  let settings = saved ?? {
    connectionId: connection.id,
    useCustomLivingCastUrl: false,
    customLivingCastUrl: ""
  };
  function display() {
    row.hidden = input.disabled = !toggle.checked;
    input.value = settings.customLivingCastUrl;
    input.setCustomValidity("");
    input.removeAttribute("aria-invalid");
  }
  display();
  let revision = 0;
  function commit() {
    const url = toggle.checked ? livingCastOrigin(input.value) : settings.customLivingCastUrl;
    if (toggle.checked && !url) {
      const reason = "Enter an HTTP or HTTPS address for localhost or a private LAN IP, with no path.";
      input.setCustomValidity(reason);
      input.setAttribute("aria-invalid", "true");
      status.textContent = reason;
      return false;
    }
    const changed = settings.useCustomLivingCastUrl !== toggle.checked || settings.customLivingCastUrl !== url;
    settings = { ...settings, useCustomLivingCastUrl: toggle.checked, customLivingCastUrl: url ?? "" };
    display();
    if (!changed)
      return true;
    const id = ++revision;
    status.textContent = "Saving…";
    request("qg_scene_living_cast_save", { selection: settings }).then(() => {
      if (revision === id)
        status.textContent = "";
    }).catch(() => {
      if (revision === id)
        status.textContent = "Could not save this setting. It applies only to this dialog.";
    });
    redraw();
    return true;
  }
  toggle.onchange = () => {
    display();
    if (toggle.checked && !input.value)
      input.value = livingCastOrigin(connection.portraitOrigin ?? "") ?? "";
    commit();
    if (toggle.checked) {
      input.focus();
      input.select();
    }
  };
  input.oninput = () => {
    input.setCustomValidity("");
    input.removeAttribute("aria-invalid");
    status.textContent = "";
  };
  input.onchange = commit;
  input.onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (commit())
        input.blur();
    }
  };
  button.onclick = () => {
    if (commit())
      refresh();
  };
  return { root, origins: () => portraitOrigins(connection.portraitOrigin, settings) };
}

// src/scene-portraits.ts
function scenePortraits(step, request, assignment) {
  const cleared = new Map;
  const lookups = new Map;
  let origins = [];
  let automatic = {};
  let pending = 0;
  async function lookup(connection, key, characterId, candidates) {
    const workflowId = step.workflowId;
    let assigned = null;
    for (const origin of candidates) {
      assigned = await assignment(characterId, origin);
      if (origins !== candidates || lookups.get(key)?.characterId !== characterId || connection.id !== step.connectionId || workflowId !== step.workflowId)
        return null;
      if (assigned && assigned.origin !== origin)
        return null;
      if (assigned)
        break;
    }
    if (!assigned)
      return null;
    const filename = portraitFolder + assigned.image;
    if (!isPortraitFile(filename))
      throw new Error("Invalid Living Cast portrait.");
    const preview = await request("qg_preview_input_image", { connectionId: connection.id, workflowId, fieldKey: key, filename }, 1e4);
    return { filename, name: assigned.name, preview };
  }
  return {
    reset() {
      cleared.clear();
      lookups.clear();
    },
    refresh() {
      lookups.clear();
    },
    beginRender(next) {
      if (origins.length !== next.length || next.some((origin, i) => origins[i] !== origin)) {
        origins = next;
        lookups.clear();
      }
      automatic = {};
      pending = 0;
    },
    get pending() {
      return pending > 0;
    },
    selection() {
      return { ...step, fields: { ...automatic, ...step.fields } };
    },
    clear(key, characterId) {
      cleared.set(key, characterId);
    },
    reference(connection, key, characterId, override, restore, update) {
      if (cleared.get(key) !== characterId)
        cleared.delete(key);
      if (lookups.get(key)?.characterId !== characterId)
        lookups.delete(key);
      if (!origins.length || !characterId || connection.canPreviewInputs === false)
        return;
      const auto = !override && !cleared.has(key) && !Object.hasOwn(step.fields, key);
      const fields = automatic;
      if (auto)
        pending++;
      let entry = lookups.get(key);
      if (!entry) {
        entry = { characterId, load: lookup(connection, key, characterId, origins) };
        lookups.set(key, entry);
      }
      return {
        automatic: auto,
        load: entry.load,
        accept(filename) {
          if (!auto || fields !== automatic)
            return;
          if (filename)
            fields[key] = filename;
          pending--;
          update();
        },
        restore() {
          if (fields !== automatic)
            return;
          cleared.delete(key);
          delete step.fields[key];
          restore();
        }
      };
    }
  };
}

// src/scene-references.ts
function sceneReferences(workflow, rows, subjects, cast) {
  const entries = [];
  const initial = rows.find((row) => row.field.semantic === "init_image");
  function add(browser, row) {
    const key = row?.field.key ?? "init_image";
    const assigned = subjects.get(key) ?? (entries.length ? "" : [...cast][0] ?? "");
    const characterId = cast.has(assigned) ? assigned : "";
    subjects.set(key, characterId);
    entries.push({ key, row, browser, characterId });
  }
  if (supportsSourceImage(workflow))
    add(true, initial);
  for (const row of rows)
    if (row !== initial)
      add(false, row);
  return entries;
}
function sceneGuidance(entries, step, characters, guide, directions) {
  const active = entries.flatMap(({ browser, row, characterId }, i) => {
    const field = row?.field;
    const file = field && String(step.fields[field.key] ?? field.value).trim();
    const populated = browser && step.source !== "none" || field && file && (isPortraitFile(file) || !field.options.length || field.options.includes(file));
    return populated ? [{ number: i + 1, character: characters.find((c) => c.id === characterId) }] : [];
  });
  const single = entries.length === 1 && active[0];
  const guidance = guide && entries.length > 1 && active.some((ref) => ref.character) ? [
    ...active.map((ref) => "Reference " + ref.number + " is for " + (ref.character?.name ?? "the scene, not a character") + "."),
    "Preserve each referenced facial identity separately. Follow the scene for clothing, action and surroundings."
  ].join(" ") : "";
  return {
    hasReference: !!active.length,
    referenceCharacterId: single ? single.character?.id : undefined,
    guideReference: guide && !!single && (!!single.character || !characters.length),
    extra: [guidance, directions].filter(Boolean).join(`
`)
  };
}

// src/input-gallery.ts
var pageSize = 12;
function inputGallery(ctx, request, failed) {
  let active;
  function open(step, field, select, trigger, apply) {
    if (active || select?.disabled || !field.options.length)
      return;
    try {
      active = ctx.ui.showModal({ title: select ? "ComfyUI input images" : "Saved Portraits · newest first", width: 760, maxHeight: 830 });
    } catch (error) {
      failed(error);
      return;
    }
    const modal = active;
    const filenames = field.options;
    const initial = select?.value ?? String(step.fields[field.key] ?? "");
    let chosen = filenames.includes(initial) ? initial : "";
    let page = Math.max(0, Math.floor(filenames.indexOf(chosen) / pageSize));
    const root = el("div", "", "qg qg-gallery");
    const search = el("input");
    search.type = "search";
    search.placeholder = "Search filenames and folders";
    search.setAttribute("aria-label", search.placeholder);
    const grid = el("div", "", "qg-gallery-grid");
    const status = el("small");
    status.setAttribute("role", "status");
    const previous = el("button", "Previous");
    const next = el("button", "Next");
    const pageInfo = el("small");
    const pages = el("div", "", "qg-gallery-pages");
    pages.append(previous, pageInfo, next);
    const actions = el("div", "", "qg-gallery-actions");
    const selected = el("small");
    const cancel = el("button", "Cancel");
    const use = el("button", "Use image", "qg-primary");
    actions.append(selected, cancel, use);
    root.append(search, pages, status, grid, actions);
    modal.root.append(root);
    modal.onDismiss(() => {
      active = undefined;
      queue = [];
      if (trigger.isConnected)
        trigger.focus({ preventScroll: true });
    });
    cancel.onclick = () => modal.dismiss();
    root.onkeydown = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        modal.dismiss();
      }
    };
    use.onclick = () => {
      if (active !== modal || !chosen || !(select ?? trigger).isConnected || select?.disabled)
        return;
      modal.dismiss();
      if (select)
        select.value = chosen;
      apply(chosen);
    };
    let queue = [];
    let running = 0;
    function load() {
      while (active === modal && running < 3 && queue.length) {
        const { filename, frame } = queue.shift();
        running++;
        request("qg_preview_input_image", {
          connectionId: step.connectionId,
          workflowId: step.workflowId,
          fieldKey: field.key,
          filename
        }).then((src) => {
          if (!grid.contains(frame) || active !== modal)
            return;
          const image = el("img");
          image.alt = "";
          image.decoding = "async";
          image.onerror = () => {
            frame.textContent = "Preview unavailable";
          };
          image.src = src;
          frame.replaceChildren(image);
        }).catch((error) => {
          if (!grid.contains(frame) || active !== modal)
            return;
          frame.textContent = "Preview unavailable";
          status.textContent = error instanceof Error ? error.message : "Could not load previews.";
        }).finally(() => {
          running--;
          load();
        });
      }
    }
    function highlight() {
      for (const tile of grid.querySelectorAll("button"))
        tile.setAttribute("aria-pressed", String(tile.value === chosen));
      selected.textContent = chosen || "Select an image";
      use.disabled = !chosen;
    }
    function render() {
      const query = search.value.trim().toLowerCase();
      const matches = query ? filenames.filter((file) => file.toLowerCase().includes(query)) : filenames;
      const total = Math.ceil(matches.length / pageSize);
      previous.disabled = page === 0;
      next.disabled = page + 1 >= total;
      pages.hidden = total < 2;
      pageInfo.textContent = `${page + 1} / ${total}`;
      status.textContent = matches.length ? `${matches.length} image${matches.length === 1 ? "" : "s"}` : "No matching images";
      queue = [];
      grid.replaceChildren();
      grid.scrollTop = 0;
      for (const filename of matches.slice(page * pageSize, (page + 1) * pageSize)) {
        const tile = el("button");
        tile.title = tile.value = filename;
        tile.setAttribute("aria-label", filename);
        const frame = el("span", "Loading…");
        tile.append(frame, el("small", filename));
        tile.onclick = () => {
          chosen = filename;
          highlight();
        };
        grid.append(tile);
        queue.push({ filename, frame });
      }
      highlight();
      load();
    }
    search.oninput = () => {
      page = 0;
      render();
    };
    previous.onclick = () => {
      page--;
      render();
    };
    next.onclick = () => {
      page++;
      render();
    };
    render();
    search.focus({ preventScroll: true });
  }
  return { open, close: () => active?.dismiss() };
}

// src/image-picker.ts
var prefix = "image_browser:picker:";
var requester = "quick_gen";
function imagePicker(ctx, uid, lookup, changed) {
  let available = false;
  let pending;
  const emit = (event, data = {}) => ctx.events.emit?.(prefix + event, { version: 1, requester, ...data });
  function finish(selection, asset, error) {
    if (selection !== pending)
      return;
    clearTimeout(selection.timer);
    pending = undefined;
    if (error)
      selection.reject(error);
    else
      selection.resolve(asset);
    changed();
  }
  function cancel(error) {
    const selection = pending;
    if (!selection)
      return;
    finish(selection, undefined, error);
    if (!selection.validating) {
      try {
        emit("cancel", { requestId: selection.requestId });
      } catch {}
    }
  }
  function availability(value) {
    available = value;
    if (!value && pending)
      cancel();
    else
      changed();
  }
  const off = [
    ctx.events.on(prefix + "availability", (payload) => {
      const event = payload;
      if (event?.provider !== "image_browser" || event.version !== 1)
        return;
      availability(event.available === true && (!Array.isArray(event.requesters) || event.requesters.includes(requester)));
    }),
    ctx.events.on("SPINDLE_EXTENSION_UNLOADED", (payload) => {
      if (payload?.identifier === "image_browser")
        availability(false);
    }),
    ctx.events.on(prefix + "result", (payload) => {
      const event = payload;
      const selection = pending;
      if (!selection || selection.validating || event?.provider !== "image_browser" || event.version !== 1 || event.requester !== requester || event.requestId !== selection.requestId)
        return;
      clearTimeout(selection.timer);
      if (event.status === "opened")
        return;
      if (event.status === "error")
        return finish(selection, undefined, new Error(event.error || "Image Browser could not open."));
      if (event.status !== "selected" || ctx.getActiveChat().chatId !== selection.chatId)
        return finish(selection);
      selection.validating = true;
      changed();
      lookup(event.imageId).then((asset) => {
        if (pending === selection)
          finish(selection, ctx.getActiveChat().chatId === selection.chatId ? asset : undefined);
      }, (error) => finish(selection, undefined, error));
    })
  ];
  return {
    probe() {
      availability(false);
      emit("probe");
    },
    get busy() {
      return !!pending;
    },
    get validating() {
      return !!pending?.validating;
    },
    update(button, hint) {
      button.disabled = !available || !!pending;
      button.title = available ? "Choose one source image" : "Image Browser extension required";
      hint.textContent = !available ? "Image Browser extension v0.1.9 or later must be enabled with Images permission." : pending?.validating ? "Loading selected image…" : pending ? "Choose one image in Image Browser." : "Browse all stored images, including uploads.";
    },
    async pick(source) {
      if (!available || pending)
        return;
      const requestId = uid();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          available = false;
          cancel(new Error("Image Browser did not open. Enable Image Browser v0.1.9 or later, then refresh QuickGen."));
        }, 3000);
        pending = { requestId, chatId: ctx.getActiveChat().chatId, timer, validating: false, resolve, reject };
        changed();
        try {
          emit("request", { requestId, ...source && !["none", "last"].includes(source) ? { selectedImageId: source } : {} });
        } catch (error) {
          cancel(new Error(String(error)));
        }
      });
    },
    cancel,
    destroy() {
      for (const unsubscribe of off)
        unsubscribe?.();
      cancel();
    }
  };
}

// src/generation-dialog.ts
function generationDialog(ctx, { title, maxHeight, root, status, onDismiss }) {
  let modal;
  let running = false;
  const reviewClose = el("button", "×", "qg-portrait-close");
  reviewClose.type = "button";
  reviewClose.setAttribute("aria-label", "Close review");
  reviewClose.onclick = () => {
    if (!running)
      modal?.dismiss();
  };
  const closeRow = el("div", "", "qg-review-close-row");
  closeRow.append(reviewClose);
  root.prepend(closeRow);
  const review = Array.from(root.childNodes);
  function mount(width) {
    const previous = modal;
    const next = ctx.ui.showModal({ title, width, maxHeight, persistent: true });
    modal = next;
    next.onDismiss(() => {
      if (modal !== next)
        return;
      modal = undefined;
      running = false;
      onDismiss();
    });
    next.root.append(root);
    previous?.dismiss();
  }
  function start(kind) {
    mount(460);
    running = true;
    const close = el("button", "×", "qg-portrait-close");
    close.setAttribute("aria-label", "Close " + kind + " generation");
    const stop = el("button", kind === "portrait" ? "Cancel generation" : "Cancel");
    const confirm = el("button", "Cancel generation", "qg-danger");
    const resume = el("button", "Continue generating", "qg-primary");
    const actions = el("div", "", "qg-actions");
    const question = el("div", "", "qg-cancel-question");
    question.setAttribute("role", "alert");
    question.append(el("strong", "Cancel " + kind + " generation?"), el("p", kind === "portrait" ? "Closing this window will request cancellation of the current portrait." : "Generation continues while you decide. Cancelling closes Scene and discards your draft."));
    function showProgress(asking) {
      if (!running)
        return;
      if (asking) {
        root.replaceChildren(status, question, actions);
        actions.replaceChildren(confirm, resume);
        resume.focus();
      } else {
        root.replaceChildren(close, status, actions);
        actions.replaceChildren(stop);
        stop.focus();
      }
    }
    close.onclick = stop.onclick = () => showProgress(true);
    resume.onclick = () => showProgress(false);
    confirm.onclick = () => {
      if (running && root.contains(confirm))
        modal?.dismiss();
    };
    root.onkeydown = (event) => {
      const asking = root.contains(question);
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat)
          showProgress(!asking);
      } else if (event.key === "Tab") {
        event.preventDefault();
        const [first, second] = asking ? [confirm, resume] : [close, stop];
        if (event.target === first)
          second.focus();
        else
          first.focus();
      }
    };
    showProgress(false);
  }
  function finish() {
    if (!running)
      return;
    running = false;
    root.onkeydown = null;
    root.replaceChildren(...review);
    try {
      mount(680);
    } catch {}
  }
  return { open: () => mount(680), start, finish, close: () => modal?.dismiss() };
}

// src/progress.ts
function generationProgress(ctx) {
  const label = el("div");
  const bar = el("progress");
  bar.setAttribute("aria-label", "Generation progress");
  let active;
  let unsubscribe;
  function clear() {
    active = undefined;
    unsubscribe?.();
    unsubscribe = undefined;
    label.remove();
    bar.remove();
    label.textContent = "";
    bar.removeAttribute("value");
    bar.removeAttribute("max");
  }
  function show(parent, assetId, chatId) {
    if (active?.assetId !== assetId || active?.chatId !== chatId) {
      clear();
      if (assetId && chatId) {
        const job = { assetId, chatId };
        active = job;
        let node = "";
        let steps = "";
        unsubscribe = ctx.events.on("IMAGE_GEN_PROGRESS", (payload) => {
          const event = payload;
          if (active !== job || event?.assetId !== assetId || event.chatId !== chatId)
            return;
          const { nodeId, step, totalSteps } = event;
          if (typeof nodeId === "string" && nodeId)
            node = "Node " + nodeId;
          if (typeof totalSteps === "number" && Number.isFinite(totalSteps) && totalSteps > 0 && typeof step === "number" && Number.isFinite(step)) {
            bar.max = totalSteps;
            bar.value = Math.min(totalSteps, Math.max(0, step));
            steps = "Step " + bar.value + "/" + bar.max;
          }
          const text = [node, steps].filter(Boolean).join(" · ");
          if (label.textContent !== text)
            label.textContent = text;
        });
      }
    }
    parent.append(label, bar);
  }
  return { show, clear };
}

// src/scene.ts
var channel = "quick_gen:scene:";
var fromSCE = (e) => e?.version === 1 && e.requester === "story_continuity_engine";
function details(title, content, open = false) {
  const group = el("details", "", "qg-scene-info");
  group.open = open;
  const body = typeof content === "string" ? el("div", content) : content;
  if (typeof content !== "string")
    content.setAttribute("aria-label", title);
  group.append(el("summary", title), body);
  return group;
}
function selectedReply(source) {
  const group = details("Selected reply", source.text);
  const summary = group.querySelector("summary");
  const { swipeId, swipeCount } = source;
  if (swipeCount && swipeCount > 1 && swipeId >= 0 && swipeId < swipeCount) {
    summary.append(el("small", `Swipe ${swipeId + 1} of ${swipeCount}`, "qg-reply-swipe"));
  }
  const line = source.text.trim().replace(/\s+/g, " ");
  const preview = Array.from(line).slice(0, 120).join("");
  summary.append(el("span", preview + (preview.length < line.length ? "…" : ""), "qg-reply-snippet"));
  return group;
}
function contextHint(limit, available) {
  if (limit === 1)
    return "Includes only this reply.";
  const prior = limit - 1;
  if (!available)
    return `Includes this reply and up to ${prior} preceding ${prior === 1 ? "message" : "messages"}.`;
  if (available === 1)
    return "Only this reply is available.";
  if (available < limit)
    return `Only ${available} messages are available, including this reply.`;
  if (prior === 1)
    return "Includes this reply and the preceding message.";
  return `Includes this reply and the ${prior} preceding messages.`;
}
function sceneDialog(ctx, request, uid) {
  let enabled = false;
  let active;
  const inChat = (session) => {
    const chat = ctx.getActiveChat();
    return chat.chatId === session.chatId && chat.characterId === session.cardId;
  };
  const emit = (event, data) => ctx.events.emit?.(channel + event, { version: 1, provider: "quick_gen", ...data });
  function open(event) {
    if (!fromSCE(event) || !event.source || !Array.isArray(event.source.characters) || !event.requestId)
      return;
    const { chatId, requestId, source } = event;
    const reply = (status, error) => emit("result", { chatId, requestId, status, error });
    const { characterId: cardId, chatId: activeChatId } = ctx.getActiveChat();
    if (!enabled || active || !chatId || chatId !== activeChatId)
      return reply("error", "Reopen Scene in the active chat.");
    const session = { chatId, cardId, requestId, close: () => dialog.close() };
    const current = () => active === session && inChat(session);
    const pending = new Map;
    function action(action, data = {}) {
      const actionId = uid();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => pending.get(actionId)?.({ data: null, error: "SCE did not respond. Reopen Scene." }), action === "prompt" ? 305000 : 25000);
        pending.set(actionId, (response) => {
          clearTimeout(timer);
          pending.delete(actionId);
          if (response.error)
            reject(new Error(response.error));
          else
            resolve(response.data);
        });
        emit("action", { requestId, chatId, actionId, action, ...data });
      });
    }
    const offResponse = ctx.events.on(channel + "response", (value) => {
      const response = value;
      if (current() && fromSCE(response) && response.requestId === requestId && response.chatId === chatId)
        pending.get(response.actionId)?.(response);
    });
    const root = el("div", "", "qg qg-portrait qg-scene");
    const form = el("fieldset");
    const status = el("div", "Loading workflows…", "qg-status");
    const actions = el("div", "", "qg-actions");
    const preview = el("div", "", "qg-scene-preview");
    const cancel = el("button", "Cancel");
    const generate = el("button", "Generate Image", "qg-primary");
    generate.disabled = true;
    actions.append(cancel, generate);
    root.append(form, status, preview, actions);
    const message = (text, error = false) => {
      status.setAttribute("role", error ? "alert" : "status");
      status.textContent = text;
      status.hidden = !text;
    };
    const failed = (reason) => {
      if (current())
        message(reason instanceof Error ? reason.message : String(reason), true);
    };
    const progress = generationProgress(ctx);
    const gallery = inputGallery(ctx, request, failed);
    let update = () => {};
    const picker = imagePicker(ctx, uid, (imageId) => request("qg_source_image", { imageId }), () => update());
    let jobId = "";
    let busy = false;
    function stop() {
      progress.clear();
      if (jobId)
        request("qg_scene_cancel", { jobId }).catch(() => {});
      jobId = "";
    }
    function onDismiss() {
      if (active !== session)
        return;
      active = undefined;
      stop();
      offResponse();
      for (const finish of pending.values())
        finish({ data: null, error: "Scene closed." });
      gallery.close();
      picker.destroy();
      reply("closed");
    }
    const dialog = generationDialog(ctx, { title: "QuickGen · Scene", maxHeight: 850, root, status, onDismiss });
    try {
      dialog.open();
    } catch (reason) {
      offResponse();
      picker.destroy();
      reply("error", String(reason));
      return;
    }
    active = session;
    cancel.onclick = session.close;
    reply("opened");
    picker.probe();
    const step = { ...emptyStep("image"), bypassLoras: true };
    let data;
    const preferenceHint = el("small", "", "qg-scene-preferences");
    preferenceHint.setAttribute("role", "status");
    let saveRevision = 0;
    async function remember(contextOnly = false) {
      if (!current() || !cardId)
        return;
      const revision = ++saveRevision;
      const { connectionId, workflowId, presetId } = step;
      const connection = data.catalog.connections.find((c) => c.id === connectionId);
      const workflow = workflows(connection).find((w) => w.id === workflowId);
      if (!contextOnly && !workflow?.config.field_mappings.some((m) => m.mappedAs === "positive_prompt")) {
        preferenceHint.textContent = "Select a compatible workflow to save these choices.";
        return;
      }
      preferenceHint.textContent = "Saving choices for this character…";
      try {
        await request("qg_scene_save", contextOnly ? { cardId, contextMessages: limit } : { cardId, selection: { connectionId, workflowId, presetId } });
        if (current() && saveRevision === revision)
          preferenceHint.textContent = contextOnly ? "Context message count saved for this character." : "Connection, workflow and preset saved for this character.";
      } catch {
        if (current() && saveRevision === revision)
          preferenceHint.textContent = "Could not save these choices. You can still use them in this scene.";
      }
    }
    let asset;
    let fieldsOpen;
    let referencesOpen = true;
    const portraits = scenePortraits(step, request, (characterId, origin) => action("assignment", { characterId, origin }));
    const livingControls = new Map;
    const subjectsByInput = new Map;
    const cast = new Set(source.characters.map((c) => c.id));
    let limit = source.tracked ? 3 : 1;
    let includeVisual = source.tracked;
    let confirmed = source.tracked;
    let guide = true;
    let dirty = false;
    const excerpt = selectedReply(source);
    const directions = el("textarea");
    directions.placeholder = "Framing, camera angle, lighting…";
    const instructions = details("Additional instructions", directions);
    const positive = el("textarea");
    positive.rows = 5;
    positive.placeholder = "Generate a draft or enter your own image prompt.";
    positive.oninput = () => {
      step.prompt = positive.value;
      dirty = true;
      update();
    };
    const negative = el("textarea");
    negative.oninput = () => {
      step.negativePrompt = negative.value;
      dirty = true;
      update();
    };
    const positiveGroup = details("Positive prompt", positive, true);
    const negativeGroup = details("Negative prompt", negative);
    const macroWarning = el("p", "", "qg-scene-macro-warning");
    macroWarning.setAttribute("role", "status");
    macroWarning.hidden = true;
    const build = el("button", "Generate Prompt", "qg-outline");
    const controls = el("div", "", "qg-reference-buttons");
    controls.append(build);
    function checkbox(label, checked, set) {
      const wrapper = el("label", "", "qg-check");
      const box = el("input");
      box.type = "checkbox";
      box.checked = checked;
      box.onchange = () => {
        set(box.checked);
        update();
      };
      wrapper.append(box, document.createTextNode(label));
      return wrapper;
    }
    async function run(label, task, generation) {
      if (busy || !current())
        return;
      busy = true;
      cancel.textContent = "Cancel";
      update();
      message(label);
      try {
        if (generation)
          dialog.start(generation);
        await task();
      } catch (error) {
        stop();
        failed(error);
      } finally {
        busy = false;
        if (current()) {
          if (generation)
            dialog.finish();
          cancel.textContent = preview.childElementCount ? "Close" : "Cancel";
          update();
          if (generation === "prompt")
            positive.focus();
          if (generation === "scene") {
            generate.focus();
            preview.querySelector("img")?.scrollIntoView?.({ block: "nearest" });
          }
        }
      }
    }
    function choose(connectionId, workflowId) {
      Object.assign(step, { connectionId, workflowId, fields: {}, source: "none", outputNodeId: "" });
      if (!workflowId) {
        const connection = data.catalog.connections.find((c) => c.id === connectionId);
        step.workflowId = sceneWorkflow(connection)?.id ?? "";
      }
      asset = undefined;
      fieldsOpen = undefined;
      subjectsByInput.clear();
      portraits.reset();
      referencesOpen = true;
      render();
      remember();
    }
    function render() {
      gallery.close();
      form.replaceChildren();
      const { catalog } = data;
      const connection = catalog.connections.find((c) => c.id === step.connectionId);
      const workflow = workflows(connection).find((w) => w.id === step.workflowId);
      const preset = catalog.presets.find((p) => p.id === step.presetId);
      const selectors = el("div", "", "qg-pair");
      workflowSelectors(selectors, step, catalog, choose);
      form.append(selectors, control("Main Preset", select([
        { value: "", label: "Manual prompt" },
        ...catalog.presets.map((p) => ({ value: p.id, label: p.name }))
      ], step.presetId, (id) => {
        step.presetId = id;
        if (!dirty) {
          step.prompt = "";
          step.negativePrompt = catalog.presets.find((p) => p.id === id)?.negativePrompt ?? "";
        }
        render();
        remember();
      })));
      form.append(preferenceHint);
      if (preset)
        form.append(details("View preset instructions", preset.prompt || "Empty preset"));
      form.append(excerpt);
      if (source.warning)
        form.append(el("p", source.warning));
      if (source.tracked) {
        const hint = el("small", contextHint(limit, source.availableContext), "qg-context-hint");
        hint.setAttribute("role", "status");
        const context = control("Context messages", select([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ value: String(n), label: String(n) })), String(limit), (v) => {
          limit = Number(v);
          hint.textContent = contextHint(limit, source.availableContext);
          remember(true);
        }));
        context.className = "qg-scene-context";
        form.append(context, hint);
        form.append(checkbox("Include tracked scene details", includeVisual, (v) => {
          includeVisual = v;
        }));
        const subjects = el("div", "", "qg-reference-buttons");
        for (const c of source.characters)
          subjects.append(checkbox(c.name, cast.has(c.id), (selected) => {
            if (selected) {
              cast.add(c.id);
              if (source.characters.length === 1 && subjectsByInput.size === 1)
                subjectsByInput.clear();
            } else
              cast.delete(c.id);
            render();
          }));
        form.append(subjects, details("Tracked scene details", source.visual));
      } else
        form.append(checkbox("Use this message only", confirmed, (v) => {
          confirmed = v;
        }));
      const mapped = workflowFields(step, connection, workflow, (changed) => {
        if (changed)
          render();
      }, gallery, true);
      mapped.fields.open = fieldsOpen ?? false;
      mapped.fields.ontoggle = () => {
        if (mapped.fields.isConnected)
          fieldsOpen = mapped.fields.open;
      };
      const references = sceneReferences(workflow, mapped.imageRows, subjectsByInput, cast);
      let living;
      if (connection && mapped.imageRows.length && connection.canPreviewInputs !== false) {
        living = livingControls.get(connection.id);
        if (!living) {
          const saved = data.livingCast.find((s) => s.connectionId === connection.id);
          living = livingCastControl(connection, saved, request, () => {
            portraits.refresh();
            render();
          }, () => run("Refreshing portraits…", async () => {
            await request("qg_saved_portraits", { connectionId: connection.id, workflowId: step.workflowId });
            if (current()) {
              portraits.refresh();
              render();
            }
          }));
          livingControls.set(connection.id, living);
        }
      }
      portraits.beginRender(living?.origins() ?? []);
      let browser;
      const hint = el("small");
      if (references.length && connection && workflow) {
        const section = el("details", "", "qg-scene-references");
        section.open = referencesOpen;
        section.ontoggle = () => {
          if (section.isConnected)
            referencesOpen = section.open;
        };
        section.append(el("summary", "Reference images · " + references.length));
        if (living)
          section.append(living.root);
        const people = source.characters.filter((c) => cast.has(c.id));
        for (const [index, ref] of references.entries()) {
          const card = el("div", "", "qg-scene-slot");
          const title = "Reference " + (index + 1);
          card.setAttribute("role", "group");
          card.setAttribute("aria-label", title);
          const header = el("div", "", "qg-slot-heading");
          const heading = el("strong", title);
          header.append(heading);
          if (source.characters.length === 1 && references.length === 1 && ref.characterId)
            header.append(el("span", people[0].name));
          else if (people.length) {
            const subject = select([{ value: "", label: "No character" }, ...people.map((c) => ({ value: c.id, label: c.name }))], ref.characterId, (id) => {
              subjectsByInput.set(ref.key, id);
              render();
            });
            subject.querySelector("select").setAttribute("aria-label", title + " character");
            header.append(control("Character", subject));
          }
          card.append(header);
          if (ref.browser) {
            const bar = el("div", "", "qg-reference-row");
            browser = el("button", "Image Browser", "qg-outline");
            browser.onclick = async () => {
              try {
                const result = await picker.pick(step.source);
                if (result && current()) {
                  asset = result;
                  step.source = result.id;
                  render();
                }
              } catch (e) {
                failed(e);
              }
            };
            if (asset) {
              const img = el("img");
              img.src = "/api/v1/images/" + encodeURIComponent(asset.id) + "?size=sm";
              img.alt = "Image Browser reference";
              const clear = el("button", "Clear");
              clear.onclick = () => {
                portraits.clear(ref.key, ref.characterId);
                step.source = "none";
                asset = undefined;
                render();
              };
              bar.append(img, clear);
            }
            bar.append(browser, hint);
            card.append(bar);
          }
          if (ref.row) {
            const { group } = ref.row;
            const override = ref.browser && !!asset;
            if (override) {
              group.querySelector(".qg-load-image").hidden = true;
              heading.textContent = title + " · " + ref.row.field.label;
            }
            const portrait = portraits.reference(connection, ref.key, ref.characterId, override, () => {
              if (ref.browser) {
                step.source = "none";
                asset = undefined;
              }
              render();
            }, () => update());
            portraitFiles(step, connection, [ref.row], gallery, request, () => {
              if (!Object.hasOwn(step.fields, ref.key))
                portraits.clear(ref.key, ref.characterId);
              if (step.source === "none")
                asset = undefined;
              render();
            }, portrait);
            card.append(group);
          }
          section.append(card);
        }
        if (mapped.imageRows.length) {
          const refresh = el("button", "Refresh ComfyUI images", "qg-outline");
          refresh.onclick = () => run("Refreshing images…", async () => {
            connection.inputImages = await request("qg_refresh_input_images", { connectionId: connection.id, workflowId: workflow.id }, 40000);
            if (current()) {
              portraits.refresh();
              render();
            }
          });
          section.append(refresh);
        }
        section.append(checkbox("Use references for identity and the scene for clothing and pose", guide, (v) => {
          guide = v;
        }));
        form.append(section);
      }
      if (preset?.mode === "parsed_custom")
        form.append(instructions);
      build.textContent = preset?.mode === "custom" ? "Apply Prompt" : "Generate Prompt";
      controls.hidden = !preset;
      if (preset && !preset.prompt?.trim())
        form.append(el("p", "This preset has no instructions. Choose another or enter a manual prompt."));
      positive.value = step.prompt;
      form.append(controls, positiveGroup);
      const hasNegativePrompt = workflow?.config.field_mappings.some((m) => m.mappedAs === "negative_prompt");
      if (hasNegativePrompt) {
        negative.value = step.negativePrompt;
        form.append(negativeGroup);
      }
      form.append(macroWarning);
      const options = el("details");
      options.append(el("summary", "Run options"));
      runOptions(options, step, "image", workflow, () => {});
      if (mapped.count)
        form.append(mapped.fields);
      form.append(options);
      const problem = !workflow ? "Choose a saved ComfyUI workflow." : !workflow.config.field_mappings.some((m) => m.mappedAs === "positive_prompt") ? "Map a positive prompt in ImgGen." : "";
      message(problem || (step.prompt ? "Review the draft before generating. Changes to scene inputs require a new prompt." : "Preview only · The original reply stays unchanged."), !!problem);
      update = () => {
        form.disabled = busy || picker.busy;
        generate.disabled = portraits.pending || !!problem || !confirmed || !step.prompt.trim() || form.disabled;
        build.disabled = portraits.pending || !confirmed || !preset?.prompt?.trim() || form.disabled;
        const fieldsWithMacros = [
          hasLiveMacro(step.prompt) && "Positive prompt",
          hasNegativePrompt && hasLiveMacro(step.negativePrompt) && "Negative prompt"
        ].filter(Boolean);
        const warning = fieldsWithMacros.length ? "Live macros in " + fieldsWithMacros.join(" and ") + " may expand during image generation." : "";
        if (macroWarning.textContent !== warning)
          macroWarning.textContent = warning;
        macroWarning.hidden = !warning;
        if (browser) {
          picker.update(browser, hint);
          if (!data.canReadImages) {
            browser.disabled = true;
            hint.textContent = "Grant QuickGen Images permission.";
          } else if (!browser.disabled && asset)
            hint.textContent = asset.original_filename;
          else if (!browser.disabled && mapped.imageRows.some((r) => r.field.semantic === "init_image"))
            hint.textContent = "Choose a library image to replace the ComfyUI input below.";
        }
      };
      update();
      build.onclick = () => run(preset?.mode === "custom" ? "Resolving preset…" : "Generating prompt with SCE…", async () => {
        const result = await action("prompt", { input: {
          instructions: preset?.prompt,
          negativePrompt: preset?.negativePrompt,
          mode: preset?.mode,
          characterIds: [...cast],
          limit,
          includeVisual,
          messageOnly: !source.tracked,
          ...sceneGuidance(references, portraits.selection(), source.characters, guide, preset?.mode === "parsed_custom" ? directions.value : "")
        } });
        if (!current())
          return;
        positive.value = step.prompt = result.prompt;
        positiveGroup.open = true;
        negative.value = step.negativePrompt = result.negativePrompt;
        dirty = false;
        message("Review the prompt before generating your preview.");
      }, preset?.mode === "custom" ? undefined : "prompt");
    }
    generate.onclick = () => {
      for (const input of form.querySelectorAll("input")) {
        if (!input.checkValidity()) {
          const group = input.closest("details");
          if (group)
            group.open = true;
          input.reportValidity();
          return;
        }
      }
      run("Checking selected reply…", async () => {
        await action("check");
        if (!current())
          return;
        jobId = uid();
        message("Generating scene…");
        progress.show(status, jobId, chatId);
        const result = await request("qg_scene_generate", { jobId, chatId, selection: { ...portraits.selection(), composition: "" } }, (step.timeoutSeconds + 60) * 1000);
        if (!current())
          return;
        progress.clear();
        const completed = jobId;
        jobId = "";
        const img = el("img");
        img.alt = "Generated scene";
        img.src = "/api/v1/images/" + encodeURIComponent(result.imageId);
        const save = el("a", "Save image");
        save.href = img.src;
        save.download = "scene-" + result.imageId;
        const insert = el("button", "Insert into chat");
        insert.onclick = () => run("Inserting…", async () => {
          if (!(await ctx.permissions.getGranted()).includes("chat_mutation") && !(await ctx.permissions.request(["chat_mutation"])).includes("chat_mutation"))
            throw new Error("Grant Chat Mutation permission to insert.");
          if (!current())
            return;
          await request("qg_scene_insert", { jobId: completed, chatId });
          insert.disabled = true;
          message("Inserted as a new message.");
        });
        preview.replaceChildren(img, save, insert);
        message("Preview saved to Lumiverse. Insert adds a new message at the end of this chat.");
        generate.textContent = "Regenerate";
      }, "scene");
    };
    request("qg_scene_catalog", { cardId }).then((result) => {
      if (!current())
        return;
      data = result;
      const { catalog, selection } = data;
      if (source.tracked)
        limit = data.contextMessages ?? 3;
      Object.assign(step, sceneDefaults(catalog, selection));
      step.negativePrompt = catalog.presets.find((p) => p.id === step.presetId)?.negativePrompt ?? "";
      preferenceHint.textContent = !cardId ? "No active character card. Choices apply to this scene only." : !selection ? "Connection, workflow, preset and context count are saved for this character." : selection.connectionId !== step.connectionId || selection.workflowId !== step.workflowId || selection.presetId !== step.presetId ? "Some saved choices are unavailable. Review the replacements before generating." : "Using this character’s saved connection, workflow and preset.";
      render();
    }).catch(failed);
  }
  const off = [
    ctx.events.on(channel + "probe", () => emit("availability", { available: enabled })),
    ctx.events.on(channel + "request", (event) => open(event)),
    ctx.events.on(channel + "cancel", (event) => {
      const m = event;
      if (fromSCE(m) && active && m.requestId === active.requestId && m.chatId === active.chatId)
        active.close();
    }),
    ctx.events.on("SPINDLE_EXTENSION_UNLOADED", (e) => {
      if (e?.identifier === "story_continuity_engine")
        active?.close();
    })
  ];
  return {
    ready(value) {
      enabled = value && !!ctx.ui.showModal;
    },
    chatChanged() {
      if (active && !inChat(active))
        active.close();
    },
    destroy() {
      active?.close();
      off.forEach((remove) => remove?.());
    }
  };
}

// src/portrait.ts
var channel2 = "quick_gen:portrait:";
var requester2 = "story_continuity_engine";
function portraitDialog(ctx, request, uid) {
  let active;
  let disposed = false;
  let availability = "loading";
  function emit(event, data) {
    try {
      ctx.events.emit?.(channel2 + event, { version: 1, provider: "quick_gen", ...data });
    } catch (error) {
      if (!disposed)
        throw error;
    }
  }
  function announce() {
    emit("availability", { requesters: [requester2], available: !availability, reason: availability });
  }
  function open(payload) {
    const incoming = payload;
    if (disposed || incoming?.version !== 1 || incoming.requester !== requester2 || typeof incoming.requestId !== "string" || !incoming.requestId || incoming.requestId.length > 256 || typeof incoming.name !== "string" || typeof incoming.prompt !== "string")
      return;
    const { chatId, requestId, name, prompt } = incoming;
    const reply = (status, extra = {}) => emit("result", { requester: requester2, requestId, chatId, status, ...extra });
    if (active || availability || !chatId || ctx.getActiveChat().chatId !== chatId) {
      reply("error", { error: active ? "Close the current portrait review first." : "Reopen Living Cast in the active chat." });
      return;
    }
    const root = el("div", "", "qg qg-portrait");
    const form = el("fieldset");
    const status = el("div", "Loading saved ComfyUI workflows…", "qg-status");
    status.setAttribute("role", "status");
    const actions = el("div", "", "qg-actions");
    const cancel = el("button", "Cancel");
    const generate = el("button", "Generate image", "qg-primary");
    cancel.type = generate.type = "button";
    generate.disabled = true;
    actions.append(cancel, generate);
    root.append(form, status, actions);
    let jobId;
    let loading = true;
    let data;
    let step;
    let composition = portraitComposition;
    let description = typeof incoming.editedPrompt === "string" ? incoming.editedPrompt : prompt;
    const restored = incoming.reference;
    let referenceId = typeof restored?.imageId === "string" ? restored.imageId : "";
    let referencePrompt = typeof restored?.prompt === "string" ? restored.prompt : portraitReferencePrompt;
    let reference;
    let updatePicker = () => {};
    let referenceMode = false;
    const positiveText = () => referenceMode ? referencePrompt : description;
    const gallery = inputGallery(ctx, request, failed);
    const drafts = new Map;
    const key = (value) => JSON.stringify([value.connectionId, value.workflowId]);
    const current = () => active === session && !disposed && ctx.getActiveChat().chatId === chatId;
    const session = { id: requestId, chatId, close: () => dialog.close() };
    const progress = generationProgress(ctx);
    function stopJob() {
      progress.clear();
      if (jobId)
        request("qg_portrait_cancel", { jobId }).catch(() => {});
      jobId = undefined;
    }
    const lookup = (imageId) => request("qg_source_image", { imageId });
    const picker = imagePicker(ctx, uid, lookup, () => {
      if (current())
        updatePicker();
    });
    const dialog = generationDialog(ctx, {
      title: "QuickGen · Portrait — " + name,
      maxHeight: 820,
      root,
      status,
      onDismiss() {
        if (active !== session)
          return;
        active = undefined;
        gallery.close();
        picker.destroy();
        stopJob();
        reply("cancelled");
      }
    });
    try {
      dialog.open();
    } catch (reason) {
      picker.destroy();
      reply("error", { error: String(reason) });
      return;
    }
    active = session;
    picker.probe();
    cancel.onclick = session.close;
    reply("opened");
    cancel.focus();
    function message(text, error = false) {
      status.setAttribute("role", error ? "alert" : "status");
      status.textContent = text;
      status.hidden = !text;
    }
    function failed(reason) {
      if (current())
        message(reason instanceof Error ? reason.message : String(reason), true);
    }
    function choose(connectionId, workflowId) {
      picker.cancel();
      if (step)
        drafts.set(key(step), { step, composition });
      const next = { ...emptyStep("image"), connectionId, workflowId, bypassLoras: true, negativePrompt: portraitNegative };
      defaultSelection(next, data.catalog);
      const draft = drafts.get(key(next));
      const saved = data.preferences.find((p) => p.connectionId === next.connectionId && p.workflowId === next.workflowId);
      step = draft?.step ?? { ...next, ...saved, fields: { ...saved?.fields } };
      if (!draft && restored?.connectionId === step.connectionId && restored.workflowId === step.workflowId) {
        for (const [k, v] of Object.entries(restored.files ?? {}))
          if (isPortraitFile(v))
            step.fields[k] = v;
      }
      composition = draft?.composition ?? saved?.composition ?? portraitComposition;
      render();
    }
    function render() {
      gallery.close();
      form.replaceChildren();
      const { catalog } = data;
      const connection = catalog.connections.find((c) => c.id === step.connectionId);
      const workflow = workflows(connection).find((w) => w.id === step.workflowId);
      const selectors = el("div", "", "qg-pair");
      workflowSelectors(selectors, step, catalog, choose);
      form.append(selectors);
      const acceptsSource = supportsSourceImage(workflow);
      const usingReference = acceptsSource && !!referenceId;
      step.source = usingReference ? referenceId : "none";
      const positive = el("textarea");
      positive.rows = 4;
      const reset = el("button");
      reset.type = "button";
      const promptControl = control("", positive);
      const imageFields = fieldControls(workflow, connection?.inputImages).filter((field) => field.inputImage);
      function syncPrompt() {
        referenceMode = usingReference || imageFields.some((field) => {
          const value = step.fields[field.key] ?? field.value;
          if (typeof value !== "string" || !value.trim())
            return false;
          if (isPortraitFile(value))
            return true;
          if (connection?.inputImages !== undefined || field.options.length)
            return field.options.includes(value);
          return true;
        });
        positive.value = positiveText();
        positive.placeholder = referenceMode ? "Describe how to use the reference image." : "Enter visible character details to generate a portrait.";
        promptControl.firstElementChild.textContent = referenceMode ? "Positive prompt · reference" : "Positive prompt · character";
        reset.textContent = referenceMode ? "Reset to default" : "Reset from SCE";
      }
      function editPrompt(value) {
        if (referenceMode)
          referencePrompt = value;
        else
          description = value;
        validate();
      }
      positive.oninput = () => editPrompt(positive.value);
      reset.onclick = () => {
        positive.value = referenceMode ? portraitReferencePrompt : prompt;
        editPrompt(positive.value);
        positive.focus();
      };
      syncPrompt();
      form.append(reset, promptControl);
      const framing = el("textarea");
      framing.value = composition;
      framing.oninput = () => {
        composition = framing.value;
      };
      const negative = el("textarea");
      negative.disabled = !workflow?.config.field_mappings.some((m) => m.mappedAs === "negative_prompt");
      negative.value = negative.disabled ? "" : step.negativePrompt;
      negative.placeholder = negative.disabled ? "No negative prompt mapping in this workflow." : "";
      negative.oninput = () => {
        step.negativePrompt = negative.value;
      };
      form.append(control("Composition · added before the positive prompt", framing), control("Negative prompt", negative));
      updatePicker = () => {};
      if (acceptsSource) {
        let setReference = function(asset) {
          reference = asset;
          referenceId = asset?.id ?? "";
          render();
          form.querySelector(".qg-reference button")?.focus({ preventScroll: true });
        };
        const section = el("section", "", "qg-reference");
        section.setAttribute("aria-label", "Reference image");
        section.append(el("span", "Reference image"));
        const row = el("div", "", "qg-reference-row");
        const info = el("div");
        const browse = el("button", "Image Browser", "qg-outline");
        browse.type = "button";
        const hint = el("small");
        hint.id = "qg-portrait-browser-hint";
        browse.setAttribute("aria-describedby", hint.id);
        const buttons = el("div", "", "qg-reference-buttons");
        buttons.append(browse);
        browse.onclick = async () => {
          const target = step;
          try {
            const asset = await picker.pick(referenceId);
            if (asset && current() && step === target)
              setReference(asset);
          } catch (reason) {
            failed(reason);
          }
          if (current() && step === target && browse.isConnected)
            browse.focus({ preventScroll: true });
        };
        if (usingReference) {
          if (reference) {
            const thumbnail = el("img");
            thumbnail.alt = "Selected reference";
            thumbnail.src = "/api/v1/images/" + encodeURIComponent(reference.id) + "?size=sm";
            thumbnail.onerror = () => thumbnail.remove();
            row.append(thumbnail);
            info.append(el("strong", reference.original_filename || reference.id));
          }
          const clear = el("button", "Clear");
          clear.type = "button";
          clear.onclick = () => setReference();
          buttons.append(clear);
        }
        info.append(buttons, hint);
        row.append(info);
        section.append(row);
        form.append(section);
        updatePicker = () => {
          picker.update(browse, hint);
          if (!data.canReadImages) {
            browse.disabled = true;
            browse.title = "QuickGen needs the Images permission";
            hint.textContent = "Grant QuickGen the Images permission and reopen this review.";
          } else if (reference && !browse.disabled) {
            hint.textContent = "The reference replaces the workflow image and supplies the character’s appearance.";
          }
          form.disabled = loading || picker.busy;
          validate();
        };
      }
      const { fields, imageRows } = workflowFields(step, connection, workflow, (imageChanged) => {
        if (imageChanged) {
          syncPrompt();
          validate();
          if (form.querySelector(".qg-files img"))
            render();
        }
      }, gallery);
      if (connection && workflow && imageRows.length) {
        portraitFiles(step, connection, imageRows, gallery, request, () => {
          if (step.source === "none") {
            referenceId = "";
            reference = undefined;
          }
          render();
        }, incoming.assignment);
        const refresh = el("button", "Refresh ComfyUI images");
        refresh.type = "button";
        refresh.onclick = async () => {
          loading = form.disabled = generate.disabled = true;
          message("Refreshing images…");
          try {
            connection.inputImages = await request("qg_refresh_input_images", { connectionId: connection.id, workflowId: workflow.id }, 40000);
            if (current())
              render();
          } catch (reason) {
            failed(reason);
          } finally {
            loading = form.disabled = false;
            if (current())
              validate();
          }
        };
        fields.append(refresh);
      }
      const advanced = el("details");
      advanced.append(el("summary", "Run options"));
      runOptions(advanced, step, "image", workflow, () => {});
      form.append(fields, advanced);
      const problem = !catalog.connections.length ? "Save a ComfyUI connection in ImgGen first." : !workflow ? "Choose a saved image workflow." : !workflow.config.field_mappings.some((m) => m.mappedAs === "positive_prompt") ? "Map a positive prompt in ImgGen for this workflow." : usingReference && !reference ? "Reference unavailable. Choose another image or clear the reference." : "";
      function validate() {
        generate.disabled = !!problem || !positiveText().trim() || loading || picker.busy || !!jobId;
      }
      message(problem, !!problem);
      updatePicker();
      validate();
    }
    generate.onclick = async () => {
      if (jobId || loading || !current() || generate.disabled)
        return;
      for (const input of form.querySelectorAll("input,select")) {
        if (input.checkValidity())
          continue;
        const group = input.closest("details");
        if (group)
          group.open = true;
        input.reportValidity();
        return;
      }
      gallery.close();
      try {
        dialog.start("portrait");
      } catch (reason) {
        failed(reason);
        return;
      }
      jobId = uid();
      message("Generating portrait…");
      try {
        progress.show(status, jobId, chatId);
        const result = await request("qg_portrait_generate", {
          jobId,
          chatId,
          selection: { ...step, prompt: positiveText(), composition }
        }, (step.timeoutSeconds + 60) * 1000);
        if (!current())
          return;
        progress.clear();
        jobId = undefined;
        active = undefined;
        picker.destroy();
        dialog.close();
        const files = Object.fromEntries(Object.entries(step.fields).filter(([, value]) => isPortraitFile(value)));
        reply("selected", {
          imageId: result.imageId,
          editedPrompt: description,
          ...referenceMode && { reference: {
            ...Object.keys(files).length && { files },
            ...step.source !== "none" && { imageId: step.source },
            prompt: referencePrompt,
            connectionId: step.connectionId,
            workflowId: step.workflowId
          } }
        });
      } catch (reason) {
        if (!current())
          return;
        stopJob();
        dialog.finish();
        updatePicker();
        failed(reason);
        generate.focus();
      }
    };
    request("qg_portrait_catalog").then(async (result) => {
      if (!current())
        return;
      data = result;
      if (referenceId && data.canReadImages) {
        reference = await lookup(referenceId).catch(() => {
          return;
        });
        if (!current())
          return;
      }
      loading = false;
      const last = restored ?? data.preferences[0];
      choose(last?.connectionId ?? "", last?.workflowId ?? "");
      form.querySelector("textarea")?.focus({ preventScroll: true });
    }).catch(failed);
  }
  const off = [
    ctx.events.on(channel2 + "probe", announce),
    ctx.events.on(channel2 + "request", open),
    ctx.events.on(channel2 + "cancel", (payload) => {
      const event = payload;
      if (event?.version === 1 && event.requester === requester2 && active && active.id === event.requestId && active.chatId === event.chatId)
        active.close();
    }),
    ctx.events.on("SPINDLE_EXTENSION_UNLOADED", (payload) => {
      if (payload?.identifier === requester2)
        active?.close();
    })
  ];
  return {
    ready(supported, permitted) {
      availability = !supported || !ctx.ui.showModal ? "unsupported" : !permitted ? "permission" : "";
      announce();
    },
    chatChanged() {
      if (active && active.chatId !== ctx.getActiveChat().chatId)
        active.close();
    },
    destroy() {
      disposed = true;
      active?.close();
      availability = "unloaded";
      announce();
      for (const unsubscribe of off)
        unsubscribe?.();
    }
  };
}

// src/styles.ts
var styles = `
.qg { --qg-border:var(--lumiverse-border,rgba(160,174,195,.23)); --qg-muted:var(--lumiverse-text-muted,#9aa6b8); color:var(--lumiverse-text,#e8edf5); font:inherit; padding:16px; box-sizing:border-box; max-width:640px; margin:auto; }
.qg * {box-sizing:border-box} .qg h2 {font-size:18px; margin:0 0 6px} .qg p {margin:0 0 16px; color:var(--qg-muted); font-size:12px; line-height:1.6}
.qg-toolbar,.qg-actions {display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:14px} .qg-toolbar select {flex:1; min-width:150px}
.qg button,.qg input,.qg select,.qg textarea {font:inherit; color:inherit; background:var(--lumiverse-bg,rgba(0,0,0,.2)); border:1px solid var(--qg-border); border-radius:8px; padding:10px 12px; font-size:calc(13px * var(--lumiverse-font-scale,1)); min-height:36px}
.qg input:not([type=checkbox]),.qg select,.qg textarea {width:100%; min-width:0} .qg textarea {min-height:72px; resize:vertical; line-height:1.5} .qg input[type=checkbox] {accent-color:var(--lumiverse-primary,#a78bfa); min-height:0}
.qg button {cursor:pointer; font-weight:500; padding:8px 14px; background:transparent; color:var(--qg-muted); white-space:nowrap} .qg button:hover {background:var(--lumiverse-fill-subtle); color:var(--lumiverse-text)} .qg button:disabled {opacity:.5; cursor:default}
.qg button.qg-outline {border-color:var(--lumiverse-primary-muted,#a78bfa)}
.qg button.qg-outline:enabled:hover {border-color:var(--lumiverse-primary,#a78bfa)}
.qg button.qg-outline:focus-visible {outline:2px solid var(--lumiverse-primary,#a78bfa); outline-offset:2px}
.qg button.qg-primary {background:var(--lumiverse-primary,#237d8e); color:var(--lumiverse-primary-contrast,#fff); border-color:var(--lumiverse-primary,#237d8e)} .qg button.qg-primary:hover {background:var(--lumiverse-primary-hover,var(--lumiverse-primary,#237d8e))} .qg button.qg-danger {color:var(--lumiverse-danger,#f6a6a6)}
.qg-step {border:1px solid var(--qg-border); border-radius:10px; padding:14px; background:var(--lumiverse-fill-subtle,rgba(255,255,255,.025))}
.qg-browser-control {display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:-6px 0 16px} .qg-browser-control small {flex:1 1 180px}

.qg label {display:block; font-size:calc(13px * var(--lumiverse-font-scale,1)); margin:0 0 16px} .qg label>span {display:block; margin-bottom:6px; font-weight:500; color:var(--qg-muted)} .qg small {font-size:calc(11px * var(--lumiverse-font-scale,1)); color:var(--lumiverse-text-dim,var(--qg-muted))}
.qg details {border-top:1px solid var(--qg-border); padding-top:12px; margin-top:12px} .qg summary {font-size:12px; cursor:pointer; margin-bottom:12px} .qg .qg-check {display:flex; gap:8px; align-items:center}
.qg-status {border:1px solid var(--qg-border); border-radius:10px; padding:12px; margin-top:12px; font-size:12px; line-height:1.6} .qg-status[role=alert] {color:#f6a6a6; border-color:rgba(230,110,110,.4)}
.qg progress {width:100%; height:6px; accent-color:var(--lumiverse-primary,#a78bfa); margin-top:8px} .qg-results {display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:12px; margin-top:14px}
.qg-results figure {margin:0; overflow:hidden; border:1px solid var(--qg-border); border-radius:10px} .qg-results img,.qg-results video {width:100%; max-height:360px; object-fit:contain; display:block; background:rgba(0,0,0,.2)} .qg-results figcaption {padding:10px; font-size:12px}
.qg-result-actions {display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:6px} .qg label>small {display:block; margin-top:5px; line-height:1.5}
.qg-post-actions {display:flex; flex-wrap:wrap; gap:8px} .qg-result-posted {color:var(--qg-muted)} .qg p.qg-media-unavailable {padding:16px; margin:0; text-align:center}
.qg a {color:var(--lumiverse-primary,#a78bfa)} .qg footer {margin-top:16px; color:var(--qg-muted); font-size:11px} .qg .qg-saved {color:var(--qg-muted); font-size:11px}
/* Match ImgGen's FormComponents fields using the shared live theme tokens. */
.qg input,.qg textarea {transition:border-color var(--lumiverse-transition-fast,.15s),box-shadow var(--lumiverse-transition-fast,.15s)}
.qg input:focus,.qg textarea:focus {border-color:var(--lumiverse-primary-muted,#a78bfa); box-shadow:0 0 0 3px var(--lumiverse-primary-010,rgba(167,139,250,.1)); outline:none}
.qg select {padding-right:32px; appearance:none; cursor:pointer; transition:border-color var(--lumiverse-transition-fast,.15s)}
.qg select:focus {border-color:var(--lumiverse-primary-muted,#a78bfa); outline:none}
.qg .qg-select {position:relative; margin:0; color:inherit; font-weight:400}
.qg .qg-select::after {content:''; position:absolute; right:14px; top:50%; width:7px; height:7px; border-right:1.5px solid var(--qg-muted); border-bottom:1.5px solid var(--qg-muted); transform:translateY(-70%) rotate(45deg); pointer-events:none}
.qg input:disabled,.qg select:disabled,.qg textarea:disabled {opacity:.5; cursor:not-allowed}
@media(max-width:700px) {.qg{padding:12px}}
.qg-image-field {min-width:0; margin-bottom:16px}
.qg-load-image {display:flex; align-items:flex-end; gap:6px; min-width:0}
.qg-load-image label {min-width:0; flex:1; margin:0}
.qg .qg-preview-button {display:grid; place-items:center; padding:8px; height:38px; width:38px}
.qg-preview-button svg {width:19px; height:19px; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linejoin:round; stroke-linecap:round}
.qg.qg-gallery {display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:10px; padding:0; max-width:none}
.qg-gallery-pages:not([hidden]),.qg-gallery-actions {display:flex; gap:8px; align-items:center; flex-wrap:wrap}
.qg-gallery>small,.qg-gallery-grid,.qg-gallery-actions {grid-column:1/-1}
.qg-gallery-grid {display:grid; grid-template-columns:repeat(auto-fill,minmax(min(138px,100%),1fr)); gap:9px; overflow:auto; max-height:55vh; padding:3px}
.qg-gallery-grid button {display:grid; gap:6px; padding:5px; min-width:0; grid-template-columns:minmax(0,1fr)}
.qg-gallery-grid button[aria-pressed=true] {border-color:var(--lumiverse-primary,#a78bfa); box-shadow:0 0 0 2px var(--lumiverse-primary,#a78bfa); background:var(--lumiverse-primary-010)}
.qg-gallery-grid button span {position:relative; display:grid; place-items:center; aspect-ratio:1; background:var(--lumiverse-fill-subtle); border-radius:5px; font-size:11px; white-space:normal; overflow:hidden}
.qg-gallery-grid img {position:absolute; inset:0; width:100%; height:100%; min-height:0; object-fit:contain}
.qg-gallery-grid small {overflow:hidden; text-overflow:ellipsis}
.qg-gallery-actions {border-top:1px solid var(--qg-border); padding-top:12px; justify-content:flex-end}
.qg-gallery-actions small {flex:1 1 130px; overflow-wrap:anywhere}
@media(max-width:540px) {.qg-gallery>input,.qg-gallery-pages {grid-column:1/-1} .qg-gallery-grid {grid-template-columns:repeat(2,minmax(0,1fr))}}
.qg.qg-portrait {padding:0; max-width:none}
.qg-portrait fieldset {border:0; margin:0; padding:0; min-width:0}
.qg-portrait fieldset>button {float:right; padding:0; min-height:0; font-size:12px; border:0; color:var(--lumiverse-primary)}
.qg-reference {font-size:calc(13px * var(--lumiverse-font-scale,1)); overflow-wrap:anywhere}
.qg-reference>span {color:var(--qg-muted); font-weight:500}
.qg-reference-row {display:flex; align-items:center; flex-wrap:wrap; gap:12px; margin-top:6px; padding:10px 12px; border:1px solid var(--qg-border); border-radius:10px; background:var(--lumiverse-fill-subtle)}
.qg-reference-row img {width:72px; height:84px; border-radius:6px; object-fit:contain; background:var(--lumiverse-bg)}
.qg-reference-row>div {flex:1 1 180px; min-width:0; display:grid; gap:6px}
.qg-reference-row strong {font-weight:500}
.qg-reference-buttons {display:flex; flex-wrap:wrap; gap:8px}
.qg-reference small {line-height:1.5}
.qg-portrait .qg-pair,.qg-portrait details[open] {display:grid; gap:0 14px; grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))}
.qg-portrait summary,.qg-portrait details>button {grid-column:1/-1}
.qg-portrait label {min-width:0; overflow-wrap:anywhere}
.qg-portrait .qg-actions {position:sticky; bottom:0; z-index:1; justify-content:flex-end; padding:12px 0 0; margin:12px 0 0; border-top:1px solid var(--qg-border); background:var(--lumiverse-bg)}
.qg-portrait .qg-status {overflow-wrap:anywhere}
.qg-portrait .qg-portrait-close {float:right; font-size:22px; line-height:1; margin:4px 4px 0 8px; border:0; min-width:36px}
.qg-portrait .qg-portrait-close + .qg-status {margin-top:0; padding-right:52px}
.qg-portrait .qg-review-close-row {position:sticky; top:0; z-index:2; display:flex; justify-content:flex-end; background:var(--lumiverse-bg)}
.qg-portrait .qg-review-close-row .qg-portrait-close {margin:0}
.qg-portrait .qg-cancel-question {margin-top:16px}
.qg-portrait .qg-cancel-question p {margin:5px 0 0}
.qg-portrait .qg-actions button {min-width:92px}
.qg-files {display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-top:7px; font-size:13px; overflow-wrap:anywhere}
.qg-files>div {min-width:0; flex:1 1 160px}
.qg-files img {width:52px; height:62px; object-fit:contain; border-radius:6px; background:var(--lumiverse-bg)}
.qg-files strong,.qg-files small:not(:empty) {display:block; margin:4px 0; font-weight:500}
.qg .qg-files .qg-reference-buttons {margin:0; gap:6px}
.qg .qg-files button {white-space:normal; padding:6px 10px; font-size:12px}
.qg-scene label.qg-scene-context,.qg-slot-heading,.qg-slot-heading label {display:flex;align-items:center;gap:12px;margin:0}
.qg-scene label.qg-scene-context {justify-content:space-between;padding:8px 0 3px}
.qg-scene .qg-context-hint {display:block;line-height:1.5;margin-bottom:10px}
.qg-scene .qg-scene-context>span,.qg-scene .qg-slot-heading label>span {margin:0}
.qg-scene-context .qg-select {flex:0 0 5.2em}
.qg-scene .qg-scene-context select {min-height:32px;padding:6px 28px 6px 10px}
.qg-scene details.qg-scene-references[open] {display:block}
.qg-living-cast {margin-bottom:12px}
.qg-living-address {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.qg-living-address[hidden] {display:none}
.qg-living-address input {flex:1 1 215px}
.qg-living-address small {flex-basis:100%;line-height:1.4}
.qg-living-cast>small:not(:empty) {display:block;margin:6px 0}
.qg-living-cast input[aria-invalid=true] {border-color:var(--lumiverse-danger,#ef7676)}
.qg-scene-references>summary {font-size:13px;font-weight:500}
.qg-scene-slot {border:1px solid var(--qg-border);border-radius:10px;padding:12px;margin-bottom:10px;overflow-wrap:anywhere;background:var(--lumiverse-fill-subtle);font-size:13px}
.qg-slot-heading {flex-wrap:wrap;justify-content:space-between;margin-bottom:9px}
.qg-slot-heading label {flex:0 1 60%;gap:8px;flex-wrap:wrap}
.qg-slot-heading .qg-select {min-width:0;flex:1 1 100px}
.qg-slot-heading select {min-height:32px;padding-block:6px}
.qg-scene-slot .qg-image-field {margin:0}
.qg-scene-slot .qg-load-image[hidden] {display:none}
.qg-scene-slot .qg-reference-row {margin:0;padding:0;border:0;background:none;gap:8px}
.qg-scene-slot .qg-reference-row small {flex:1 1 140px}
.qg-scene-slot .qg-reference-row+.qg-image-field .qg-load-image {margin-top:10px}
.qg-scene-references button:not(.qg-preview-button) {font-size:12px;padding:6px 10px}
.qg .qg-scene-preferences {display:block; margin:-8px 0 12px; line-height:1.5}
.qg-scene-info>div {white-space:pre-wrap;overflow-wrap:anywhere;max-height:170px;overflow:auto;padding:11px 12px;background:var(--lumiverse-fill-subtle);border-radius:8px;font-size:13px;line-height:1.6;margin-bottom:14px}
.qg-scene details.qg-scene-info[open] {display:block}
.qg-scene details.qg-scene-info {padding:0; margin:0}
.qg-scene .qg-scene-info>summary {margin:0; padding:11px 0; color:var(--lumiverse-text); font-size:13px; font-weight:500}
.qg-scene .qg-reply-swipe {float:right;line-height:1.5;margin-left:8px;font-variant-numeric:tabular-nums}
.qg-scene .qg-reply-snippet {display:block;clear:both;margin-top:5px;color:var(--qg-muted);font-size:12px;font-weight:400;line-height:1.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.qg-scene details[open]>summary>.qg-reply-snippet {display:none}
.qg-scene .qg-scene-info>summary::marker {color:var(--lumiverse-primary,#a78bfa)}
.qg-scene .qg-scene-info>summary:hover {color:var(--lumiverse-primary,#a78bfa)}
.qg-scene .qg-scene-info>textarea {display:block; margin:0 0 12px}
.qg-scene p.qg-scene-macro-warning {color:var(--lumiverse-danger,#f6a6a6); margin:0 0 12px}
.qg-scene .qg-scene-info+label:not(.qg-check) {margin-top:5px}
.qg-scene .qg-check {display:flex;align-items:center;gap:6px;margin:10px 0}
.qg-scene .qg-reference-buttons {margin:6px 0 12px}
.qg-scene .qg-reference-buttons[hidden] {display:none}
.qg-scene-preview img {display:block;max-width:100%;max-height:440px;margin:10px auto;object-fit:contain}
.qg-scene-preview a {color:var(--lumiverse-primary);margin-right:16px}
.qg-scene .qg-reference-row {overflow-wrap:anywhere;font-size:13px}
.qg-scene .qg-actions {flex-wrap:wrap}
`;

// src/frontend.ts
var clone = (value) => JSON.parse(JSON.stringify(value));
var uid = () => `qg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
var sameWorkflow = (a, b) => a.connectionId === b.connectionId && a.workflowId === b.workflowId;
function setup(ctx) {
  const tab = ctx.ui.registerDrawerTab({ id: "quickgen", title: "QuickGen", shortName: "QuickGen", description: "Run a saved ComfyUI workflow", keywords: ["image", "video", "comfyui", "workflow", "preset"], iconSvg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/></svg>' });
  const action = ctx.ui.registerInputBarAction({ id: "quickgen", label: "QuickGen", subtitle: "Run a saved workflow" });
  const offAction = action.onClick(() => tab.activate());
  const removeStyle = ctx.dom.addStyle(styles);
  const root = document.createElement("section");
  root.className = "qg";
  tab.root.append(root);
  let state = null;
  let draft = null;
  let statusRoot;
  let savedLabel;
  let error = "";
  let disposed = false;
  let starting = false;
  let refreshingInputImages = false;
  let pickingFor;
  let browserButton;
  let browserHint;
  const inserting = new Set;
  const unavailableMedia = new Set;
  let saveTimer;
  const pending = new Map;
  function request(type, payload = {}, timeout = 30000) {
    const requestId = uid();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error("QuickGen did not respond. Check that its backend is enabled."));
      }, timeout);
      pending.set(requestId, { resolve: (value) => resolve(value), reject, timer });
      try {
        ctx.sendToBackend({ type, requestId, ...payload });
      } catch (reason) {
        clearTimeout(timer);
        pending.delete(requestId);
        reject(reason);
      }
    });
  }
  const progress = generationProgress(ctx);
  const gallery = inputGallery(ctx, request, showError);
  const portraits = portraitDialog(ctx, request, uid);
  const scenes = sceneDialog(ctx, request, uid);
  const offBackend = ctx.onBackendMessage((payload) => {
    const message = payload;
    if (message.requestId) {
      const callback = pending.get(message.requestId);
      if (callback) {
        clearTimeout(callback.timer);
        pending.delete(message.requestId);
        if (message.ok)
          callback.resolve(message.result);
        else
          callback.reject(new Error(message.error || "QuickGen failed."));
      }
    }
    if (message.type === "qg_job" && message.job && state) {
      state.job = message.job;
      renderStatus();
    }
  });
  function button(text, run, className = "") {
    const node = el("button", text, className);
    node.type = "button";
    node.onclick = () => {
      Promise.resolve().then(run).catch(showError);
    };
    return node;
  }
  function showError(reason) {
    error = reason instanceof Error ? reason.message : String(reason);
    renderStatus();
  }
  async function save() {
    if (!draft || !state)
      return;
    clearTimeout(saveTimer);
    state.settings = await request("qg_save", { selection: clone(draft) });
    if (savedLabel)
      savedLabel.textContent = "Saved";
  }
  function changed(saveImmediately = false) {
    if (savedLabel)
      savedLabel.textContent = "Saving…";
    clearTimeout(saveTimer);
    const persist = () => {
      save().catch(showError);
    };
    if (saveImmediately)
      persist();
    else
      saveTimer = setTimeout(persist, 600);
  }
  let pickerBusy = false;
  const picker = imagePicker(ctx, uid, (imageId) => request("qg_source_image", { imageId }), () => {
    updateBrowserControl();
    if (pickerBusy !== picker.busy) {
      pickerBusy = picker.busy;
      renderStatus();
    }
  });
  function updateBrowserControl() {
    if (browserButton && browserHint)
      picker.update(browserButton, browserHint);
  }
  function workflowFor(step) {
    const connection = state?.catalog?.connections.find((entry) => entry.id === step.connectionId);
    return workflows(connection).find((entry) => entry.id === step.workflowId);
  }
  function restoreWorkflowImages(selection, step) {
    const history = selection.workflowImages ?? [];
    const remembered = history.find((entry) => sameWorkflow(entry, step));
    if (!remembered)
      return;
    selection.workflowImages = history.filter((entry) => entry !== remembered);
    const workflow = workflowFor(step);
    step.source = supportsSourceImage(workflow) ? remembered.source : "none";
    step.fields = inputImageValues(workflow, remembered.fields);
  }
  function loadSelectedSource(step) {
    const source = step.source;
    if (!state || source === "none" || source === "last" || state.assets.some((asset) => asset.id === source))
      return;
    request("qg_source_image", { imageId: source }).then((asset) => {
      if (disposed || !state || draft?.step !== step || step.source !== source)
        return;
      state.selectedSource = asset;
      const selectedOption = root.querySelector("#qg-source-image select")?.selectedOptions[0];
      if (selectedOption?.value === asset.id)
        selectedOption.textContent = `Selected image: ${asset.original_filename || asset.id}`;
    }).catch(() => {});
  }
  function changeWorkflow(connectionId, workflowId) {
    if (!draft || !state)
      return;
    const step = draft.step;
    const next = { ...step, connectionId, workflowId, source: "none", fields: {}, outputNodeId: "" };
    defaultSelection(next, state.catalog);
    if (sameWorkflow(step, next)) {
      render();
      return;
    }
    draft.workflowImages = (draft.workflowImages ?? []).filter((entry) => !sameWorkflow(entry, step));
    const fields = inputImageValues(workflowFor(step), step.fields);
    if (step.connectionId && step.workflowId && (step.source !== "none" || Object.keys(fields).length)) {
      draft.workflowImages.push({ connectionId: step.connectionId, workflowId: step.workflowId, source: step.source, fields });
    }
    restoreWorkflowImages(draft, next);
    if (!picker.validating)
      picker.cancel();
    state.selectedSource = null;
    draft.step = next;
    render();
    changed(true);
    loadSelectedSource(next);
  }
  async function openImageBrowser() {
    if (picker.busy || !draft)
      return;
    const selected = pickingFor = { connectionId: draft.step.connectionId, workflowId: draft.step.workflowId };
    const asset = await picker.pick(draft.step.source);
    if (!asset || disposed || !state || selected !== pickingFor || !supportsSourceImage(workflowFor(selected)))
      return;
    if (sameWorkflow(draft.step, selected)) {
      state.selectedSource = asset;
      draft.step.source = asset.id;
      render();
    } else {
      const history = draft.workflowImages ??= [];
      const previous = history.find((entry) => sameWorkflow(entry, selected));
      if (previous)
        previous.source = asset.id;
      else
        history.push({ ...selected, source: asset.id, fields: {} });
    }
    changed(true);
  }
  function renderStep() {
    const { kind, step } = draft;
    const connection = state.catalog?.connections.find((c) => c.id === step.connectionId);
    const list = workflows(connection);
    const workflow = list.find((w) => w.id === step.workflowId);
    const acceptsSource = supportsSourceImage(workflow);
    if (!acceptsSource)
      step.source = "none";
    const panel = el("section", "", "qg-step");
    workflowSelectors(panel, step, state.catalog, changeWorkflow);
    panel.append(control("Main Preset", select([{ value: "", label: "Use active Main Preset" }, ...(state.catalog?.presets ?? []).map((p) => ({ value: p.id, label: p.name }))], step.presetId, (value) => {
      step.presetId = value;
      changed();
    })));
    panel.append(control("Media type", select([{ value: "image", label: "Image" }, { value: "video", label: "Video" }], kind, (value) => {
      draft.kind = value;
      changed();
      render();
    })));
    const output = control("Output", select([
      { value: "chat_attachment", label: "Insert into chat" },
      { value: "attach_to_message", label: "Attach to last message" },
      { value: "preview", label: "Preview only" }
    ], draft.outputTarget ?? "preview", (value) => {
      draft.outputTarget = value;
      changed();
      render();
    }));
    output.append(el("small", draft.outputTarget === "chat_attachment" ? "Insert the generated image or video into the chat where this run starts." : draft.outputTarget === "attach_to_message" ? "Attach to the last message in this chat when generation starts." : kind === "image" ? "Preview the image here. You can insert or attach it afterward." : "Preview the video here."));
    panel.append(output);
    if (acceptsSource) {
      const sourceItems = [{ value: "none", label: "Use workflow image fields / no override" }, { value: "last", label: "Previous QuickGen image" }, ...state.assets.map((asset) => ({ value: asset.id, label: asset.original_filename || asset.id }))];
      if (state.selectedSource?.id === step.source && !state.assets.some((asset) => asset.id === step.source))
        sourceItems.push({ value: step.source, label: `Selected image: ${state.selectedSource.original_filename || step.source}` });
      const sourceControl = select(sourceItems, step.source, (value) => {
        if (pickingFor && sameWorkflow(step, pickingFor)) {
          pickingFor = undefined;
          picker.cancel();
        }
        step.source = value;
        render();
        changed(true);
      });
      sourceControl.id = "qg-source-image";
      panel.append(control("Source image override", sourceControl));
      const browserControl = el("div", "", "qg-browser-control");
      browserButton = button("Image Browser", openImageBrowser, "qg-outline");
      browserHint = el("small");
      browserHint.id = "qg-image-browser-hint";
      browserButton.setAttribute("aria-describedby", browserHint.id);
      browserControl.append(browserButton, browserHint);
      panel.append(browserControl);
      updateBrowserControl();
      if (step.source !== "none")
        panel.append(el("small", "The source image override replaces the workflow’s Load Image value."));
    }
    const { fields, imageRows } = workflowFields(step, connection, workflow, (imageChanged) => {
      changed(imageChanged);
      if (imageChanged && panel.querySelector(".qg-files img"))
        render();
    }, gallery);
    if (connection && workflow && imageRows.length) {
      portraitFiles(step, connection, imageRows, gallery, request, () => {
        render();
        changed(true);
      });
      const refreshImages = button(refreshingInputImages ? "Refreshing ComfyUI images…" : "Refresh ComfyUI images", async () => {
        if (refreshingInputImages)
          return;
        refreshingInputImages = true;
        error = "";
        render();
        try {
          connection.inputImages = await request("qg_refresh_input_images", { connectionId: connection.id, workflowId: workflow.id }, 40000);
        } finally {
          refreshingInputImages = false;
          render();
        }
      }, "qg-outline");
      refreshImages.disabled = refreshingInputImages;
      fields.append(refreshImages);
    }
    panel.append(fields);
    const advanced = el("details");
    advanced.append(el("summary", "Prompt and run options"));
    for (const [key, label] of [["prompt", "Prompt override · optional"], ["negativePrompt", "Negative prompt override · optional"]]) {
      const input = el("textarea");
      input.value = step[key];
      input.onchange = () => {
        step[key] = input.value;
        changed();
      };
      advanced.append(control(label, input));
    }
    runOptions(advanced, step, kind, workflow, changed);
    const bypass = el("input");
    bypass.type = "checkbox";
    bypass.checked = step.bypassLoras;
    bypass.onchange = () => {
      step.bypassLoras = bypass.checked;
      changed();
      render();
    };
    const bypassLabel = control("Skip ImgGen character and active preset LoRAs for this step", bypass);
    bypassLabel.className = "qg-check";
    advanced.append(bypassLabel);
    panel.append(advanced);
    return panel;
  }
  async function generate() {
    if (!draft || !state || picker.busy || refreshingInputImages)
      return;
    const chatId = ctx.getActiveChat().chatId;
    if (!chatId) {
      renderStatus();
      return;
    }
    starting = true;
    error = "";
    renderStatus();
    try {
      if (draft.outputTarget && draft.outputTarget !== "preview")
        await ensureChatPermission();
      await save();
      const activeChatId = ctx.getActiveChat().chatId;
      if (!activeChatId)
        return;
      if (activeChatId !== chatId)
        throw new Error("The active chat changed. Generate again in the chat you want to use.");
      const started = await request("qg_start", { selection: clone(draft), chatId });
      if (state.job?.id !== started.id)
        state.job = started;
    } finally {
      starting = false;
      renderStatus();
    }
  }
  async function ensureChatPermission() {
    if ((await ctx.permissions.getGranted()).includes("chat_mutation"))
      return;
    const granted = await ctx.permissions.request(["chat_mutation"]);
    if (!granted.includes("chat_mutation"))
      throw new Error("Grant QuickGen the Chat Mutation permission or choose Preview only.");
  }
  async function insertIntoChat(job, kind, outputTarget = "chat_attachment") {
    const key = `${job.id}:${kind}`;
    if (inserting.has(key))
      return;
    inserting.add(key);
    error = "";
    renderStatus();
    try {
      await ensureChatPermission();
      const updated = await request("qg_insert", { jobId: job.id, kind, outputTarget });
      if (state?.job?.id === updated.id)
        state.job = updated;
    } finally {
      inserting.delete(key);
      renderStatus();
    }
  }
  function renderStatus() {
    if (!statusRoot || disposed)
      return;
    statusRoot.replaceChildren();
    const job = state?.job;
    const running = job?.status === "running" || job?.status === "cancelling";
    const busy = starting || running;
    const chatId = ctx.getActiveChat().chatId;
    tab.setBadge(busy ? "…" : null);
    const actions = el("div", "", "qg-actions");
    const generateButton = button(`Generate ${draft?.kind ?? "video"}`, generate, "qg-primary");
    generateButton.disabled = !chatId || busy || picker.busy || refreshingInputImages || inserting.size > 0 || !state?.supported || !state.catalog?.connections.length;
    actions.append(generateButton);
    if (!chatId) {
      const hint = el("small", "Open a chat to generate.");
      hint.id = "qg-chat-required";
      generateButton.setAttribute("aria-describedby", hint.id);
      generateButton.title = hint.textContent;
      actions.append(hint);
    }
    if (busy && !starting)
      actions.append(button("Cancel", async () => {
        await request("qg_cancel");
      }, "qg-danger"));
    statusRoot.append(actions);
    const preparing = starting && !running;
    const failure = !preparing && (error || job?.error);
    const description = job ? `${job.recipeName} · ${job.status === "running" ? `Generating ${job.phase}` : job.status}` : "Choose a workflow and Main Preset, then generate.";
    const status = el("div", preparing ? "Preparing generation…" : failure || description, "qg-status");
    status.setAttribute("role", failure ? "alert" : "status");
    status.setAttribute("aria-live", "polite");
    if (running && job.chatId === chatId)
      progress.show(status, drawerAssetId(job), job.chatId);
    else if (busy)
      progress.show(status);
    else
      progress.clear();
    statusRoot.append(status);
    if (job?.chatId && job.chatId !== ctx.getActiveChat().chatId)
      statusRoot.append(el("p", "These results belong to the chat where the job was started."));
    const results = el("div", "", "qg-results");
    for (const kind of ["image", "video"]) {
      const result = job?.[kind];
      if (!result)
        continue;
      const figure = el("figure");
      const caption = el("figcaption");
      const link = el("a", `Open ${kind}`);
      link.href = result.mediaUrl;
      link.target = "_blank";
      link.rel = "noopener";
      const resultActions = el("div", "", "qg-result-actions");
      const postingActions = el("div", "", "qg-post-actions");
      resultActions.append(link);
      if (result.chatMessageId) {
        resultActions.append(el("span", result.chatOutputTarget === "attach_to_message" ? "Attached to message" : "Inserted into chat", "qg-result-posted"));
      } else if (kind === "image" && result.mediaType === "image") {
        if (inserting.has(`${job.id}:${kind}`)) {
          const posting = el("span", "Posting…", "qg-result-posting");
          posting.setAttribute("role", "status");
          postingActions.append(posting);
        } else {
          const insert = button("Insert into chat", () => insertIntoChat(job, kind));
          insert.disabled = inserting.size > 0 || busy;
          const attach = button("Attach to last message", () => insertIntoChat(job, kind, "attach_to_message"));
          attach.disabled = inserting.size > 0 || busy;
          postingActions.append(insert, attach);
        }
        resultActions.append(postingActions);
      }
      caption.append(resultActions);
      const destination = el("small", "Inserts into the original chat.");
      if (!result.chatMessageId && kind === "image" && result.mediaType === "image" && (result.chatId ?? job.chatId) !== ctx.getActiveChat().chatId)
        caption.append(destination);
      if (result.chatError) {
        const warning = el("p", `Generated successfully, but could not post to chat: ${result.chatError}`);
        warning.setAttribute("role", "alert");
        caption.append(warning);
      }
      const prompt = el("details");
      prompt.append(el("summary", "Resolved prompt"), el("p", result.prompt));
      if (!busy && result.prompt)
        caption.append(prompt);
      const unavailable = () => {
        link.remove();
        postingActions.remove();
        destination.remove();
        prompt.remove();
        return el("p", `${kind === "image" ? "Image" : "Video"} unavailable.`, "qg-media-unavailable");
      };
      if (!result.mediaUrl || unavailableMedia.has(result.mediaUrl)) {
        figure.append(unavailable());
      } else {
        const media = result.mediaType === "video" ? el("video") : el("img");
        media.onerror = () => {
          if (disposed || !figure.isConnected)
            return;
          unavailableMedia.add(result.mediaUrl);
          media.replaceWith(unavailable());
        };
        if (media instanceof HTMLVideoElement) {
          media.controls = true;
          media.preload = "metadata";
          media.playsInline = true;
        } else
          media.alt = `QuickGen ${kind} result`;
        media.src = result.mediaUrl;
        figure.append(media);
      }
      figure.append(caption);
      results.append(figure);
    }
    statusRoot.append(results);
  }
  function render() {
    if (disposed)
      return;
    gallery.close();
    browserButton = undefined;
    browserHint = undefined;
    root.replaceChildren();
    root.append(el("h2", "QuickGen"), el("p", "Choose an existing ComfyUI workflow, Main Preset, and field values. Generate one image or video at a time."));
    if (!state || !draft) {
      root.append(el("p", error || "Loading QuickGen…"));
      return;
    }
    if (!state.supported)
      root.append(el("p", "QuickGen requires Lumiverse v1.2.4 or newer with the QuickGen APIs. Use a build containing those changes and restart Lumiverse."));
    else if (!state.catalog)
      root.append(button("Grant generation permissions", async () => {
        await ctx.permissions.request(["image_gen", "images"]);
        await refresh();
      }));
    const toolbar = el("div", "", "qg-toolbar");
    const refreshPanel = button("Refresh", async () => {
      await save();
      await refresh(true);
    });
    refreshPanel.disabled = refreshingInputImages;
    toolbar.append(refreshPanel);
    savedLabel = el("span", "Selection remembered", "qg-saved");
    toolbar.append(savedLabel);
    root.append(toolbar, renderStep());
    statusRoot = el("div");
    root.append(statusRoot);
    renderStatus();
    root.append(el("footer", "Your last selection is remembered in QuickGen. “Use active” is captured when a run starts. ImgGen’s active selections stay unchanged."));
  }
  async function refresh(pruneMissingWorkflows = false) {
    picker.probe();
    error = "";
    const next = await request("qg_bootstrap", { pruneMissingWorkflows });
    if (disposed)
      return;
    state = next;
    portraits.ready(next.supported, !!next.catalog);
    scenes.ready(next.supported && !!next.catalog);
    unavailableMedia.clear();
    draft = clone(state.settings);
    const step = draft.step;
    const { connectionId, workflowId } = step;
    defaultSelection(step, state.catalog);
    const selectedDefault = connectionId !== step.connectionId || workflowId !== step.workflowId;
    if (selectedDefault)
      restoreWorkflowImages(draft, step);
    render();
    if (selectedDefault && state.selectedSource?.id !== step.source)
      loadSelectedSource(step);
  }
  let lastChat = ctx.getActiveChat().chatId;
  function chatChanged() {
    portraits.chatChanged();
    scenes.chatChanged();
    gallery.close();
    picker.cancel();
    const id = ctx.getActiveChat().chatId;
    if (draft && lastChat !== id) {
      draft.step = withoutPortraits(draft.step);
      draft.workflowImages = draft.workflowImages?.map((entry) => withoutPortraits(entry));
      render();
    } else
      renderStatus();
    lastChat = id;
  }
  const offChat = ctx.events.on("CHAT_SWITCHED", chatChanged);
  const offChatState = ctx.state?.subscribe("chat.active", chatChanged);
  const offConnections = ctx.events.on("IMAGE_GEN_CONNECTION_CHANGED", () => {
    if (savedLabel)
      savedLabel.textContent = "Connections changed · click Refresh";
  });
  render();
  refresh().catch((reason) => {
    error = reason instanceof Error ? reason.message : String(reason);
    render();
  });
  return () => {
    disposed = true;
    progress.clear();
    gallery.close();
    portraits.destroy();
    scenes.destroy();
    picker.destroy();
    clearTimeout(saveTimer);
    for (const callback of pending.values()) {
      clearTimeout(callback.timer);
      callback.reject(new Error("QuickGen panel closed."));
    }
    pending.clear();
    offBackend();
    offChat();
    offChatState?.();
    offConnections();
    offAction();
    action.destroy();
    tab.destroy();
    removeStyle();
  };
}
export {
  setup
};
