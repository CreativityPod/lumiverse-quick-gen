// QuickGen 0.4.4 — generated from src/.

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
function livingCastSettings(raw) {
  const { connectionId, useCustomLivingCastUrl, customLivingCastUrl } = raw ?? {};
  if (typeof connectionId !== "string" || !connectionId || typeof useCustomLivingCastUrl !== "boolean" || typeof customLivingCastUrl !== "string")
    return;
  const origin = livingCastOrigin(customLivingCastUrl);
  if (!origin && (useCustomLivingCastUrl || customLivingCastUrl))
    return;
  return { connectionId, useCustomLivingCastUrl, customLivingCastUrl: origin ?? "" };
}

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
function normalizeRecipe(raw) {
  const r = raw;
  if (!r || typeof r.id !== "string" || typeof r.name !== "string" || !r.name.trim())
    throw new Error("Recipe needs an ID and name.");
  const normalizeStep = (raw, kind) => {
    const step = raw;
    const result = emptyStep(kind);
    for (const key of ["connectionId", "workflowId", "presetId", "prompt", "negativePrompt", "source", "outputNodeId"]) {
      if (typeof step?.[key] === "string")
        result[key] = step[key];
    }
    result.bypassLoras = typeof step?.bypassLoras === "boolean" ? step.bypassLoras : result.bypassLoras;
    result.timeoutSeconds = Math.max(15, Math.min(3600, Number(step?.timeoutSeconds) || result.timeoutSeconds));
    for (const [key, value] of Object.entries(step?.fields ?? {})) {
      if (typeof value === "number" && Number.isFinite(value) || typeof value === "string" || typeof value === "boolean")
        result.fields[key] = value;
    }
    return result;
  };
  return { id: r.id, name: r.name.trim().slice(0, 100), image: normalizeStep(r.image, "image"), video: normalizeStep(r.video, "video") };
}
var portraitFolder = "LivingCast/portraits/";
var isPortraitFile = (value) => typeof value === "string" && /^LivingCast\/portraits\/[a-f0-9]{64}(?: \(\d+\))?\.(?:png|jpe?g|webp)$/.test(value);
function withoutPortraits(step) {
  return { ...step, fields: Object.fromEntries(Object.entries(step.fields).filter(([, v]) => !isPortraitFile(v))) };
}
function buildInput(step, kind, catalog, context) {
  const connection = catalog.connections.find((c) => c.id === step.connectionId);
  if (!connection || connection.provider !== "comfyui")
    throw new Error("Choose an available ComfyUI connection.");
  const workflow = workflows(connection).find((w) => w.id === step.workflowId);
  if (!workflow)
    throw new Error(`Select a saved ${kind} workflow.`);
  const presetId = step.presetId || catalog.activeId;
  if (presetId && !catalog.presets.some((p) => p.id === presetId))
    throw new Error("Selected Main Preset is no longer available.");
  if (!presetId && !step.prompt.trim())
    throw new Error("Select a Main Preset or enter a prompt override.");
  const mappings = workflow.config.field_mappings;
  if (!mappings.some((m) => m.mappedAs === "positive_prompt"))
    throw new Error("Map a positive prompt field in this workflow in ImgGen first.");
  const acceptsSource = supportsSourceImage(workflow);
  const sourceImageId = acceptsSource ? context.sourceImageId : undefined;
  if (acceptsSource && step.source !== "none" && !sourceImageId)
    throw new Error("Choose a source image or generate an image first.");
  const patch = { custom: {}, node_fields: {} };
  for (const field of fieldControls(workflow, connection.inputImages)) {
    if (field.semantic.startsWith("lora_") && !step.bypassLoras)
      continue;
    if (field.semantic === "init_image" && sourceImageId)
      continue;
    const value = Object.hasOwn(step.fields, field.key) ? step.fields[field.key] : field.value;
    if (typeof value !== typeof field.value || typeof value === "number" && !Number.isFinite(value))
      throw new Error(`Invalid value for ${field.label}.`);
    const portrait = field.inputImage && String(value).startsWith(portraitFolder);
    if (portrait && !connection.verifiedPortraits?.includes(String(value)))
      throw new Error("Portrait unavailable. Refresh Saved Portraits and choose another image.");
    if (!portrait && field.inputImage && connection.inputImages !== undefined && !field.options.length)
      throw new Error("ComfyUI has no input images. Add an image and refresh the list.");
    if (!portrait && field.options.length && !field.options.includes(String(value)))
      throw new Error(`Choose an available value for ${field.label}.`);
    if (field.semantic === "custom")
      patch.custom[field.key] = value;
    else if (field.semantic === "init_image")
      patch.init_image = value;
    else
      patch.node_fields[field.key] = value;
  }
  return {
    chat_id: context.chatId,
    connection_id: connection.id,
    promptPresetId: presetId || undefined,
    prompt: step.prompt.trim() ? step.prompt : undefined,
    negativePrompt: step.negativePrompt.trim() ? step.negativePrompt : undefined,
    promptMode: presetId ? catalog.presets.find((p) => p.id === presetId).mode : "custom",
    source_image_id: sourceImageId,
    output_media_type: kind,
    output_node_id: step.outputNodeId || undefined,
    clientJobId: context.jobId,
    includeDataUrl: false,
    forceGeneration: true,
    generationTimeoutSeconds: step.timeoutSeconds,
    characterLora: step.bypassLoras ? { source: "none" } : undefined,
    bypassActiveLoraPreset: step.bypassLoras,
    parameters: { workflow_id: workflow.id === "__legacy__" ? undefined : workflow.id, comfyui_field_values: patch }
  };
}
function normalizeSettings(raw) {
  const input = raw;
  if (input?.kind !== "image" && input?.kind !== "video")
    throw new Error("Choose image or video output.");
  const recipe = normalizeRecipe({ id: "launcher", name: "QuickGen", [input.kind]: input.step });
  const workflowImages = [];
  for (const entry of Array.isArray(input.workflowImages) ? input.workflowImages : []) {
    if (!entry || typeof entry.connectionId !== "string" || !entry.connectionId || typeof entry.workflowId !== "string" || !entry.workflowId)
      continue;
    const fields = Object.fromEntries(Object.entries(entry.fields ?? {}).filter(([, value]) => typeof value === "string"));
    const source = typeof entry.source === "string" && entry.source ? entry.source : "none";
    workflowImages.push({ connectionId: entry.connectionId, workflowId: entry.workflowId, source, fields });
  }
  return {
    kind: input.kind,
    step: recipe[input.kind],
    outputTarget: input.outputTarget === "chat_attachment" || input.outputTarget === "attach_to_message" ? input.outputTarget : "preview",
    ...workflowImages.length ? { workflowImages } : {}
  };
}
function chatContent(result) {
  const url = `/api/v1/images/${encodeURIComponent(result.imageId)}`;
  return result.mediaType === "video" ? `<video src="${url}" controls playsinline preload="metadata"></video>` : `<img src="${url}" alt="QuickGen image" />`;
}
function migrateSettings(legacy) {
  const recipe = legacy?.recipes.find((entry) => entry.id === legacy.selectedId) ?? legacy?.recipes[0];
  const kind = recipe?.video.workflowId ? "video" : recipe?.image.workflowId ? "image" : "video";
  return normalizeSettings({ kind, step: recipe?.[kind] ?? emptyStep(kind) });
}
function portraitInput(raw, catalog, chatId, jobId, scene = false) {
  const { step } = normalizeSettings({ kind: "image", step: raw });
  const composition = raw?.composition;
  if (typeof composition !== "string" || !step.prompt.trim())
    throw new Error(scene ? "Enter a positive scene prompt." : "Enter a positive prompt for this portrait.");
  if (/\{\{|<(?:user|char|bot)>/i.test([step.prompt, composition, step.negativePrompt].join(`
`))) {
    throw new Error(scene ? "Replace live macros with plain text before generating the scene." : "Replace macros with plain text before generating a portrait.");
  }
  const { connectionId, workflowId, outputNodeId, timeoutSeconds } = step;
  const connection = catalog.connections.find((c) => c.id === connectionId);
  const workflow = workflows(connection).find((w) => w.id === workflowId);
  const sourceImageId = step.source === "none" ? undefined : step.source;
  if (sourceImageId !== undefined && (!sourceImageId || sourceImageId === "last" || !supportsSourceImage(workflow))) {
    throw new Error("Choose a workflow with a mapped initial image and select a valid reference.");
  }
  const negativePrompt = workflow?.config.field_mappings.some((m) => m.mappedAs === "negative_prompt") ? step.negativePrompt : "";
  if (outputNodeId && !Object.hasOwn(workflow?.config.workflow_api_json ?? {}, outputNodeId)) {
    throw new Error("Choose an available output node.");
  }
  const fields = Object.fromEntries(fieldControls(workflow, connection?.inputImages).filter((field) => Object.hasOwn(step.fields, field.key)).map((field) => [field.key, step.fields[field.key]]));
  const preferences = { connectionId, workflowId, negativePrompt, outputNodeId, timeoutSeconds, fields, composition };
  const input = buildInput({
    ...step,
    presetId: "",
    bypassLoras: true,
    prompt: [composition.trim(), step.prompt.trim()].filter(Boolean).join(`
`)
  }, "image", { ...catalog, activeId: null }, { chatId, jobId, sourceImageId });
  return {
    preferences,
    input: {
      ...input,
      skipParse: true,
      negativePrompt,
      parameters: {
        ...input.parameters,
        negativePrompt,
        referenceImages: [],
        resolvedSourceImages: [],
        comfyui_field_values: { ...input.parameters.comfyui_field_values, negative_prompt: negativePrompt },
        includeCharacterAvatar: false,
        includePersonaAvatar: false
      }
    }
  };
}

// src/backend.ts
var portraitJobs = new Map;
var portraitPath = "portrait-workflows.json";
var jobs = new Map;
var locks = new Map;
var activeIds = new Map;
var insertions = new Map;
var STATE_PATH = "selection.json";
var LAST_PATH = "last-job.json";
var inputImagesPath = (connectionId) => `comfy-input-images-${encodeURIComponent(connectionId)}.json`;
var supported = () => typeof spindle.imageGen.getPromptPresets === "function" && typeof spindle.imageGen.cancelNative === "function";
function send(userId, payload) {
  spindle.sendToFrontend(payload, userId);
}
async function settings(userId) {
  const stored = await spindle.userStorage.getJson(STATE_PATH, { userId, fallback: null });
  if (stored)
    return normalizeSettings(stored);
  const legacy = await spindle.userStorage.getJson("quickgen.json", { userId, fallback: null });
  return migrateSettings(legacy);
}
function withSettings(userId, work) {
  const pending = (locks.get(userId) ?? Promise.resolve()).catch(() => {}).then(work);
  locks.set(userId, pending);
  return pending.finally(() => {
    if (locks.get(userId) === pending)
      locks.delete(userId);
  });
}
async function pruneMissingWorkflows(userId) {
  const selection = await settings(userId);
  const step = selection.step;
  const remembered = selection.workflowImages ?? [];
  const ids = new Set(remembered.map((entry) => entry.connectionId));
  if (step.connectionId)
    ids.add(step.connectionId);
  const connections = new Map(await Promise.all([...ids].map(async (id) => [id, await spindle.imageGen.getConnection(id, userId)])));
  const hasWorkflow = (connectionId, workflowId) => workflows(connections.get(connectionId) ?? undefined).some((workflow) => workflow.id === workflowId);
  const kept = remembered.filter((entry) => hasWorkflow(entry.connectionId, entry.workflowId));
  const connectionMissing = !!step.connectionId && !connections.get(step.connectionId);
  const workflowMissing = !!step.connectionId && !!step.workflowId && !hasWorkflow(step.connectionId, step.workflowId);
  if (kept.length === remembered.length && !connectionMissing && !workflowMissing)
    return selection;
  if (kept.length)
    selection.workflowImages = kept;
  else
    delete selection.workflowImages;
  if (connectionMissing || workflowMissing) {
    selection.step = { ...step, connectionId: connectionMissing ? "" : step.connectionId, workflowId: "", fields: {}, source: "none", outputNodeId: "" };
  }
  await spindle.userStorage.setJson(STATE_PATH, selection, { userId });
  return selection;
}
async function catalog(userId) {
  if (!supported())
    throw new Error("QuickGen requires Lumiverse v1.2.4 or newer with the QuickGen APIs. Use a build containing those changes and restart Lumiverse.");
  const [presets, connections] = await Promise.all([
    spindle.imageGen.getPromptPresets(userId),
    spindle.imageGen.listConnections(userId)
  ]);
  const comfyConnections = connections.filter((connection) => connection.provider === "comfyui");
  return { ...presets, connections: await Promise.all(comfyConnections.map(async ({ id, name, provider, metadata, api_url }) => {
    const connection = { id, name, provider, metadata };
    try {
      const url = new URL(api_url || "http://localhost:8188");
      if (url.pathname === "/")
        connection.portraitOrigin = url.origin;
    } catch {}
    if (!spindle.permissions.has("cors_proxy"))
      return { ...connection, canPreviewInputs: false };
    const cached = await spindle.userStorage.getJson(inputImagesPath(id), { userId, fallback: null });
    return cached && cached.apiUrl === api_url ? { ...connection, inputImages: cached.files } : connection;
  })) };
}
async function inputWorkflow(userId, connectionId, workflowId) {
  if (!spindle.permissions.has("image_gen"))
    throw new Error("Grant QuickGen the Image Generation permission in Spindle.");
  if (!spindle.permissions.has("cors_proxy"))
    throw new Error("A Lumiverse admin must grant QuickGen the CORS Proxy permission to preview or refresh ComfyUI images.");
  if (typeof connectionId !== "string" || typeof workflowId !== "string")
    throw new Error("Choose a ComfyUI connection and workflow.");
  const connection = await spindle.imageGen.getConnection(connectionId, userId);
  if (connection?.provider !== "comfyui")
    throw new Error("Choose an available ComfyUI connection.");
  const workflow = workflows(connection).find((entry) => entry.id === workflowId);
  if (!fieldControls(workflow).some((field) => field.inputImage))
    throw new Error("This workflow has no Load Image input exposed as a custom field.");
  const baseUrl = (connection.api_url || "http://localhost:8188").replace(/\/+$/, "");
  return { baseUrl, connection, workflow };
}
var portraitLists = new Map;
async function listPortraits(userId, baseUrl, preview = false) {
  const cached = portraitLists.get(userId);
  if (preview && cached?.baseUrl === baseUrl && cached.expires > Date.now())
    return cached.files;
  const response = await spindle.cors(baseUrl + "/api/livingcast/portraits", { headers: { "Cache-Control": "no-cache" } });
  if (response.status !== 200)
    throw new Error("Saved Portraits unavailable. Check ComfyUI-LivingCast on this server.");
  const names = JSON.parse(response.body)?.portraits;
  if (!Array.isArray(names) || !names.every((name) => typeof name === "string" && isPortraitFile(portraitFolder + name))) {
    throw new Error("ComfyUI returned an invalid portrait list.");
  }
  const files = names.map((name) => portraitFolder + name);
  portraitLists.set(userId, { baseUrl, files, expires: Date.now() + 30000 });
  return files;
}
async function verifyPortraits(userId, catalog, step) {
  const connection = catalog.connections.find((c) => c.id === step.connectionId);
  const workflow = workflows(connection).find((w) => w.id === step.workflowId);
  if (!connection || !fieldControls(workflow).some((f) => f.inputImage && !(f.semantic === "init_image" && step.source !== "none") && String(step.fields[f.key] ?? f.value).startsWith(portraitFolder)))
    return;
  const { baseUrl } = await inputWorkflow(userId, step.connectionId, step.workflowId);
  connection.verifiedPortraits = await listPortraits(userId, baseUrl);
}
async function previewInputImage(userId, connectionId, workflowId, key, file) {
  const { baseUrl, connection, workflow } = await inputWorkflow(userId, connectionId, workflowId);
  const cached = await spindle.userStorage.getJson(inputImagesPath(connection.id), { userId, fallback: null });
  const files = cached && cached.apiUrl === connection.api_url ? cached.files : undefined;
  const field = fieldControls(workflow, files).find((entry) => entry.inputImage && entry.key === key);
  if (!field || typeof file !== "string" || (file.startsWith(portraitFolder) ? !isPortraitFile(file) || !(await listPortraits(userId, baseUrl, true)).includes(file) : !field.options.includes(file)))
    throw new Error("Refresh ComfyUI images to update this list.");
  const parts = file.replaceAll("\\", "/").split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || /[:\x00-\x1f]/.test(part)) || /\[(?:input|output|temp)\]$/i.test(file))
    throw new Error("Unsupported ComfyUI input path.");
  const filename = encodeURIComponent(parts.pop());
  const subfolder = encodeURIComponent(parts.join("/"));
  const response = await spindle.cors(`${baseUrl}/view?type=input&filename=${filename}&subfolder=${subfolder}&preview=jpeg%3B55`, { responseType: "arraybuffer", mediaType: "image" }).catch(() => null);
  if (response?.status !== 200 || response.encoding !== "base64" || !/^image\/jpeg(?:;|$)/i.test(response.headers?.["content-type"] ?? "") || !response.body || response.body.length > 2000000)
    throw new Error("Preview unavailable. Try refreshing ComfyUI images.");
  return "data:image/jpeg;base64," + response.body;
}
async function refreshInputImages(userId, connectionId, workflowId) {
  const { baseUrl, connection } = await inputWorkflow(userId, connectionId, workflowId);
  const response = await spindle.cors(`${baseUrl}/object_info/LoadImage`, { headers: { "Cache-Control": "no-cache" } }).catch(() => {
    throw new Error("Could not reach ComfyUI to refresh its input images.");
  });
  if (response.status < 200 || response.status >= 300)
    throw new Error(`ComfyUI returned HTTP ${response.status} while refreshing input images.`);
  let info;
  try {
    info = JSON.parse(response.body);
  } catch {
    throw new Error("ComfyUI returned an invalid Load Image response.");
  }
  const schema = info?.LoadImage?.input?.required?.image;
  const options = Array.isArray(schema) && (schema[0] === "COMBO" ? schema[1]?.options : schema[0]);
  if (!Array.isArray(options) || !options.every((file) => typeof file === "string"))
    throw new Error("ComfyUI did not return a Load Image file list.");
  const files = [...new Set(options)];
  await spindle.userStorage.setJson(inputImagesPath(connection.id), { apiUrl: connection.api_url, files }, { userId });
  return files;
}
async function assets(userId) {
  if (!spindle.permissions.has("images"))
    return [];
  const generated = [];
  let offset = 0;
  do {
    const list = await spindle.images.list({ limit: 200, offset, userId });
    for (const asset of list.data) {
      if (asset.mime_type.startsWith("image/") && asset.original_filename?.toLowerCase().startsWith("image-gen-"))
        generated.push(asset);
      if (generated.length === 100)
        return generated;
    }
    offset += list.data.length;
    if (!list.data.length || offset >= (list.total ?? offset))
      break;
  } while (true);
  return generated;
}
async function sourceImage(imageId, userId) {
  if (!spindle.permissions.has("images"))
    throw new Error("Grant QuickGen the Images permission to choose a source image.");
  if (typeof imageId !== "string" || !imageId || imageId.length > 256)
    throw new Error("Choose a valid source image.");
  const image = await spindle.images.get(imageId, { specificity: "sm", userId });
  if (!image || !image.mime_type.startsWith("image/"))
    throw new Error("This source image is unavailable. Choose another image.");
  return image;
}
async function lastJob(userId) {
  if (jobs.has(userId))
    return jobs.get(userId);
  const stored = await spindle.userStorage.getJson(LAST_PATH, { userId, fallback: null });
  if (stored?.status === "running" || stored?.status === "cancelling") {
    return { ...stored, status: "failed", error: "QuickGen restarted before completion. Check ComfyUI before retrying; completed assets remain in Lumiverse." };
  }
  return stored;
}
async function insertResult(userId, job, kind, target = "chat_attachment") {
  if (!spindle.permissions.has("chat_mutation"))
    throw new Error("Grant QuickGen the Chat Mutation permission to insert into chat.");
  const result = job[kind];
  if (!result?.imageId)
    throw new Error("No saved result is available to insert.");
  if (result.chatMessageId)
    return;
  const key = `${userId}:${result.imageId}`;
  if ([...insertions.keys()].some((entry) => entry.startsWith(`${userId}:`) && entry !== key))
    throw new Error("Wait for the current chat output to finish.");
  let pending = insertions.get(key);
  if (!pending) {
    pending = (async () => {
      const chatId = result.chatId ?? job.chatId;
      const content = chatContent(result);
      if (target === "attach_to_message") {
        const messages = await spindle.chat.getMessages(chatId);
        const message = result.attachToMessageId ? messages.find((entry) => entry.id === result.attachToMessageId) : messages.at(-1);
        if (!message)
          throw new Error(result.attachToMessageId ? "The target message no longer exists." : "No message to attach to. Send a message first.");
        result.attachToMessageId = message.id;
        if (!message.content.includes(content)) {
          await spindle.chat.updateMessage(chatId, message.id, { content: `${message.content}${message.content ? `

` : ""}${content}` });
        }
        return { id: message.id, target };
      }
      return { ...await spindle.chat.appendMessage(chatId, {
        role: "assistant",
        content,
        metadata: { quickGen: { jobId: job.id, imageId: result.imageId, mediaType: result.mediaType } }
      }), target };
    })();
    insertions.set(key, pending);
  }
  try {
    const posted = await pending;
    result.chatMessageId = posted.id;
    result.chatOutputTarget = posted.target;
    delete result.chatError;
  } catch (error) {
    result.chatError = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    if (insertions.get(key) === pending)
      insertions.delete(key);
  }
}
var livingCastPath = "scene-living-cast.json";
async function livingCastPreferences(userId) {
  const saved = await spindle.userStorage.getJson(livingCastPath, { userId, fallback: [] });
  return Array.isArray(saved) ? saved.map(livingCastSettings).filter((s) => !!s) : [];
}
function sceneCardPath(cardId) {
  if (typeof cardId !== "string" || !cardId.trim() || encodeURIComponent(cardId).length > 200) {
    throw new Error("No valid active character card.");
  }
  return "scene-card-" + encodeURIComponent(cardId) + ".json";
}
function sceneContextCount(input) {
  return typeof input === "number" && Number.isInteger(input) && input >= 1 && input <= 10 ? input : undefined;
}
function sceneSelection(input) {
  const { connectionId, workflowId, presetId } = input ?? {};
  if (typeof connectionId !== "string" || !connectionId || typeof workflowId !== "string" || !workflowId || typeof presetId !== "string")
    return null;
  return { connectionId, workflowId, presetId };
}
async function portraitPreferences(userId) {
  return spindle.userStorage.getJson(portraitPath, { userId, fallback: [] });
}
var sceneResults = new Map;
async function generateReview(userId, raw, chatId, jobId, scene) {
  if (!spindle.permissions.has("image_gen"))
    throw new Error("Grant QuickGen the Image Generation permission.");
  if (typeof chatId !== "string" || !chatId || typeof jobId !== "string" || !jobId || jobId.length > 128) {
    throw new Error("Open the chat and try again.");
  }
  const drawer = jobs.get(userId);
  if (portraitJobs.has(userId) || drawer?.status === "running" || drawer?.status === "cancelling") {
    throw new Error("Wait for the current QuickGen job or cancel it.");
  }
  const job = { id: jobId, cancelled: false };
  portraitJobs.set(userId, job);
  try {
    const options = await catalog(userId);
    await verifyPortraits(userId, options, normalizeSettings({ kind: "image", step: raw }).step);
    const { input, preferences } = portraitInput(raw, options, chatId, jobId, scene);
    if (input.source_image_id)
      await sourceImage(input.source_image_id, userId);
    if (!scene) {
      const saved = await portraitPreferences(userId);
      const others = saved.filter((entry) => entry.connectionId !== preferences.connectionId || entry.workflowId !== preferences.workflowId);
      if (job.cancelled)
        throw new Error("Generation cancelled.");
      await spindle.userStorage.setJson(portraitPath, [withoutPortraits(preferences), ...others], { userId });
    }
    if (job.cancelled)
      throw new Error("Generation cancelled.");
    const result = await spindle.imageGen.generateNative({ ...input, userId });
    if (job.cancelled)
      throw new Error("Generation cancelled.");
    if (!result.generated || !result.imageId || result.mediaType && result.mediaType !== "image") {
      throw new Error(result.reason || "The workflow returned no saved image. Check the final output node.");
    }
    if (scene)
      sceneResults.set(userId, {
        id: jobId,
        chatId,
        recipeName: "Scene",
        mode: "image",
        phase: "image",
        status: "complete",
        startedAt: Date.now(),
        image: {
          imageId: result.imageId,
          mediaType: "image",
          mimeType: result.mimeType || "image/png",
          mediaUrl: "/api/v1/images/" + result.imageId,
          prompt: input.prompt,
          chatId
        }
      });
    return { imageId: result.imageId };
  } finally {
    portraitJobs.delete(userId);
  }
}
async function start(userId, raw, chatId) {
  if (!spindle.permissions.has("image_gen"))
    throw new Error("Grant QuickGen the Image Generation permission in Spindle.");
  if (typeof chatId !== "string" || !chatId)
    throw new Error("Open a chat before generating.");
  if (jobs.get(userId)?.status === "running" || jobs.get(userId)?.status === "cancelling")
    throw new Error("Wait for the current QuickGen job or cancel it.");
  const selection = normalizeSettings(raw);
  if (selection.outputTarget !== "preview" && !spindle.permissions.has("chat_mutation"))
    throw new Error("Grant QuickGen the Chat Mutation permission or choose Preview Only.");
  const { kind, step } = selection;
  const previous = await lastJob(userId);
  if ([...insertions.keys()].some((entry) => entry.startsWith(`${userId}:`)))
    throw new Error("Wait for the current chat output to finish.");
  if (portraitJobs.has(userId) || jobs.get(userId)?.status === "running" || jobs.get(userId)?.status === "cancelling")
    throw new Error("QuickGen is already running.");
  const previousImage = previous?.image ? { ...previous.image, chatId: previous.image.chatId ?? previous.chatId } : undefined;
  const job = { id: crypto.randomUUID(), chatId, recipeName: "QuickGen", mode: kind, phase: kind, status: "running", startedAt: Date.now(), image: kind === "video" ? previousImage : undefined };
  jobs.set(userId, job);
  const cancelled = () => job.status === "cancelling";
  try {
    if (selection.outputTarget === "attach_to_message") {
      const messages = await spindle.chat.getMessages(chatId);
      const last = messages.at(-1);
      if (!last)
        throw new Error("No message to attach to. Send a message first.");
      job.attachToMessageId = last.id;
    }
    const options = await catalog(userId);
    const connection = options.connections.find((entry) => entry.id === step.connectionId);
    const workflow = workflows(connection).find((entry) => entry.id === step.workflowId);
    const selectedSource = !supportsSourceImage(workflow) ? undefined : step.source === "last" ? previous?.image?.imageId : step.source === "none" ? undefined : step.source;
    await verifyPortraits(userId, options, step);
    const input = buildInput(step, kind, options, { chatId, jobId: drawerAssetId(job), sourceImageId: selectedSource });
    job.recipeName = connection?.name ?? "QuickGen";
    await spindle.userStorage.setJson(LAST_PATH, job, { userId });
    send(userId, { type: "qg_job", job });
    (async () => {
      try {
        if (job.status !== "running")
          throw new Error("Generation cancelled");
        activeIds.set(userId, input.clientJobId);
        const generated = await spindle.imageGen.generateNative({ ...input, userId });
        if (!generated.generated || !generated.imageId)
          throw new Error(generated.reason || "The workflow returned no saved output.");
        const result = { imageId: generated.imageId, mediaUrl: generated.mediaUrl ?? generated.imageUrl, mediaType: generated.mediaType ?? kind, mimeType: generated.mimeType ?? (kind === "video" ? "video/mp4" : "image/png"), prompt: generated.prompt, jobId: generated.jobId, chatId, attachToMessageId: job.attachToMessageId };
        job[kind] = result;
        if (!cancelled() && selection.outputTarget !== "preview") {
          try {
            await insertResult(userId, job, kind, selection.outputTarget);
          } catch (error) {
            result.chatError = error instanceof Error ? error.message : String(error);
          }
        }
        job.status = cancelled() ? "cancelled" : "complete";
      } catch (error) {
        job.error = error instanceof Error ? error.message : String(error);
        job.status = cancelled() ? "cancelled" : "failed";
      } finally {
        activeIds.delete(userId);
        await spindle.userStorage.setJson(LAST_PATH, job, { userId });
        send(userId, { type: "qg_job", job });
      }
    })().catch((error) => spindle.log.error(String(error)));
    return job;
  } catch (error) {
    job.status = "failed";
    job.error = error instanceof Error ? error.message : String(error);
    jobs.set(userId, previous ?? job);
    throw error;
  }
}
spindle.onFrontendMessage(async (payload, userId, frontendSessionId) => {
  const message = payload;
  if (!userId || !message?.type?.startsWith("qg_") || !message.requestId)
    return;
  try {
    let result;
    switch (message.type) {
      case "qg_scene_catalog": {
        if (!spindle.permissions.has("image_gen"))
          throw new Error("Grant QuickGen the Image Generation permission.");
        const path = message.cardId ? sceneCardPath(message.cardId) : null;
        const [options, [preferences, livingCast]] = await Promise.all([
          catalog(userId),
          withSettings(userId, () => Promise.all([
            path ? spindle.userStorage.getJson(path, { userId, fallback: null }) : null,
            livingCastPreferences(userId)
          ]))
        ]);
        result = {
          catalog: options,
          selection: sceneSelection(preferences),
          livingCast: livingCast.filter((s) => options.connections.some((c) => c.id === s.connectionId)),
          contextMessages: sceneContextCount(preferences?.contextMessages),
          canReadImages: spindle.permissions.has("images")
        };
        break;
      }
      case "qg_scene_living_cast_save": {
        if (!spindle.permissions.has("image_gen"))
          throw new Error("Grant QuickGen the Image Generation permission.");
        const settings = livingCastSettings(message.selection);
        if (!settings)
          throw new Error("Invalid Living Cast URL or connection.");
        await withSettings(userId, async () => {
          const connection = await spindle.imageGen.getConnection(settings.connectionId, userId);
          if (connection?.provider !== "comfyui")
            throw new Error("Choose an available ComfyUI connection.");
          const saved = await livingCastPreferences(userId);
          const others = saved.filter((s) => s.connectionId !== settings.connectionId);
          await spindle.userStorage.setJson(livingCastPath, [settings, ...others], { userId });
        });
        result = true;
        break;
      }
      case "qg_scene_save": {
        if (!spindle.permissions.has("image_gen"))
          throw new Error("Grant QuickGen the Image Generation permission.");
        const path = sceneCardPath(message.cardId);
        const selection = sceneSelection(message.selection);
        const count = sceneContextCount(message.contextMessages);
        if (message.contextMessages !== undefined && !count)
          throw new Error("Choose between 1 and 10 context messages.");
        if (!selection && !count)
          throw new Error("Choose a connection, workflow and prompt mode first.");
        await withSettings(userId, async () => {
          const saved = await spindle.userStorage.getJson(path, { userId, fallback: null });
          const contextMessages = count ?? sceneContextCount(saved?.contextMessages);
          await spindle.userStorage.setJson(path, {
            ...selection ?? sceneSelection(saved),
            ...contextMessages ? { contextMessages } : {}
          }, { userId });
        });
        result = true;
        break;
      }
      case "qg_portrait_catalog": {
        if (!spindle.permissions.has("image_gen"))
          throw new Error("Grant QuickGen the Image Generation permission.");
        result = { catalog: await catalog(userId), preferences: await portraitPreferences(userId), canReadImages: spindle.permissions.has("images") };
        break;
      }
      case "qg_saved_portraits": {
        const { baseUrl } = await inputWorkflow(userId, message.connectionId, message.workflowId);
        result = await listPortraits(userId, baseUrl);
        break;
      }
      case "qg_scene_insert": {
        const job = sceneResults.get(userId);
        if (!job || job.id !== message.jobId || job.chatId !== message.chatId)
          throw new Error("Scene preview expired.");
        await insertResult(userId, job, "image");
        result = true;
        break;
      }
      case "qg_scene_generate":
      case "qg_portrait_generate":
        result = await generateReview(userId, message.selection, message.chatId, message.jobId, message.type === "qg_scene_generate");
        break;
      case "qg_scene_cancel":
      case "qg_portrait_cancel": {
        const job = portraitJobs.get(userId);
        if (!job || job.id !== message.jobId) {
          result = false;
          break;
        }
        job.cancelled = true;
        result = await spindle.imageGen.cancelNative(job.id, userId);
        break;
      }
      case "qg_bootstrap": {
        const available = spindle.permissions.has("image_gen") && supported() ? await catalog(userId) : null;
        const selection = message.pruneMissingWorkflows === true && available ? await withSettings(userId, () => pruneMissingWorkflows(userId)) : await settings(userId);
        const selectedSource = ["none", "last"].includes(selection.step.source) ? null : await sourceImage(selection.step.source, userId).catch(() => null);
        result = { supported: supported(), settings: selection, catalog: available, assets: await assets(userId), selectedSource, job: await lastJob(userId) };
        break;
      }
      case "qg_source_image":
        result = await sourceImage(message.imageId, userId);
        break;
      case "qg_preview_input_image":
        result = await previewInputImage(userId, message.connectionId, message.workflowId, message.fieldKey, message.filename);
        spindle.sendToFrontend({ requestId: message.requestId, ok: true, result }, userId, { frontendSessionId });
        return;
      case "qg_refresh_input_images":
        result = await refreshInputImages(userId, message.connectionId, message.workflowId);
        break;
      case "qg_save":
        result = await withSettings(userId, async () => {
          const state = normalizeSettings(message.selection);
          await spindle.userStorage.setJson(STATE_PATH, {
            ...state,
            step: withoutPortraits(state.step),
            workflowImages: state.workflowImages?.map((entry) => withoutPortraits(entry))
          }, { userId });
          return state;
        });
        break;
      case "qg_start":
        result = await start(userId, message.selection, message.chatId);
        break;
      case "qg_insert": {
        const job = await lastJob(userId);
        if (!job || job.id !== message.jobId)
          throw new Error("This result is no longer current. Refresh QuickGen.");
        if (message.kind !== "image" && message.kind !== "video")
          throw new Error("Choose an image or video result.");
        if (job.status === "running" || job.status === "cancelling")
          throw new Error("Wait for this generation to finish before inserting.");
        const target = message.outputTarget ?? "chat_attachment";
        if (target !== "chat_attachment" && target !== "attach_to_message")
          throw new Error("Choose a valid chat output.");
        jobs.set(userId, job);
        try {
          await insertResult(userId, job, message.kind, target);
        } finally {
          if (jobs.get(userId)?.id === job.id) {
            await spindle.userStorage.setJson(LAST_PATH, job, { userId });
            send(userId, { type: "qg_job", job });
          }
        }
        result = job;
        break;
      }
      case "qg_cancel": {
        const job = jobs.get(userId);
        if (!job || job.status !== "running") {
          result = false;
          break;
        }
        job.status = "cancelling";
        send(userId, { type: "qg_job", job });
        const id = activeIds.get(userId);
        result = id ? await spindle.imageGen.cancelNative(id, userId) : true;
        break;
      }
      default:
        return;
    }
    send(userId, { requestId: message.requestId, ok: true, result });
  } catch (error) {
    send(userId, { requestId: message.requestId, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});
spindle.log.info("QuickGen loaded.");
