# Lumiverse QuickGen

**Current version:** 0.4.4

QuickGen is a Lumiverse extension for generating images and videos from saved ComfyUI workflows. Choose an ImgGen Main Preset, adjust the workflow settings, and preview the result or add it to a chat.

## Installation

Before installing, use a Lumiverse v1.2.4 or later build that includes QuickGen support. Configure your ComfyUI connection and save your workflows in ImgGen.

1. Copy the QuickGen folder to `<Lumiverse data directory>/extensions/quick_gen`.
2. In Lumiverse, open **Extensions (Spindle)** and select **Import local extensions**.
3. Enable QuickGen and grant the **Image Generation** and **Images** permissions. To add results to chat, also grant **Chat Mutation**.

To update QuickGen, replace the installed extension files with the latest version, then reload the extension and refresh Lumiverse. Preserve the extension's saved user data when updating.

## Generate a scene from chat

With Story Continuity Engine 1.12.0 or later enabled, click **Generate Scene with QuickGen** on an assistant reply. Review the selected message and swipe, choose a workflow and Main Preset, then select a reference if needed.

QuickGen remembers your **ComfyUI connection**, **Workflow**, **Main Preset** (including **Manual prompt**) and **Context messages** count for the active character card on your Lumiverse account. The count saves independently as soon as you change it. Tracked replies use 1–10 messages, with a default of 3. Message-only generation uses the selected reply and leaves your saved count unchanged. Other chats with that card share the choices. Choosing a different reference character keeps the settings tied to the chat’s active card. Without an active card, changes apply only to this scene.

If a saved choice is unavailable, Scene tries your active ImgGen defaults and then the first compatible option. Review any replacements before generating. Scene keeps drafts, extra instructions and reference selections only while the dialog is open.

**Selected reply** shows a one-line preview. Expand it to read the full reply. When SCE reports more than one swipe, the heading shows the active variation and total. The hint under **Context messages** updates with your selection and the history available at that reply.

Click **Additional instructions**, **Positive prompt** or **Negative prompt** to expand or collapse that section. Only Positive prompt starts open. It opens again when you generate or apply a prompt. Chat-aware presets show the additional instructions field. Workflows with a negative prompt mapping show the negative prompt editor.

Under **Reference images**, each workflow input appears once. The initial image accepts **Image Browser**. Each custom **Load Image** input has its own ComfyUI file control and supports **Saved Portraits** when configured. Mapping both roles to the same input puts both choices together. Clearing the browser image restores the file control.

For workflows with multiple references, choose a character for each input or leave **No character** for a pose or background. The first reference starts with the first cast member and additional inputs start unassigned. Changing a character updates their automatic Living Cast portrait and keeps any image you selected manually. With identity guidance enabled, **Generate Prompt** includes the assignments in the instructions for a chat-aware preset. The workflow determines how the images affect the output.

- **Generate Prompt** uses chat-aware Main Preset instructions with SCE's tracking connection. The message count includes the selected reply and stops there. Adjust the cast, tracked details and directions before generating.
- **Apply Prompt** fills a Custom preset without an LLM call. **Manual prompt** lets you enter the prompt yourself. Scene supports the SCE visual macro at the selected checkpoint. A red warning appears under the prompt editors if the draft contains live macros. You can edit the prompt or generate the image with the warning present. Lumiverse may expand live macros during image generation.
- **Generate Image** submits the reviewed text with native rewriting disabled. **Regenerate** retains your edits. Save the preview or use **Insert into chat** to append a new message. The original reply stays unchanged.

While Scene generates a prompt or image, select **×**, **Cancel** or press **Escape** to review your choice. Generation continues until you confirm **Cancel generation**. Choose **Continue generating** to return to progress. If the result arrives first, Scene shows the prompt or image for review. Outside clicks leave Scene open during review and generation. Use **×**, **Cancel**, or **Close** to dismiss the review.

### Saved Portraits

In the drawer, Portrait and Scene, expose a standard ComfyUI Load Image node's image input as a custom field. Grant QuickGen CORS Proxy access and install ComfyUI-LivingCast on that server. Open **Reference images** in Scene or **Workflow fields** in Portrait and the drawer. Click **Saved Portraits** directly below the Load Image input you want to fill. Select a thumbnail and confirm **Use image**. The preview and **Clear portrait** appear under that same input. Other image fields keep their values. QuickGen verifies the server-relative path before submission. Saved portrait choices are temporary and do not become defaults for other subjects.

Scene automatically loads the selected character’s Living Cast portrait for each eligible input, including the first character when Scene opens. The assignment comes from the current chat in this browser. QuickGen first checks the exact address of the selected ComfyUI connection. For local connections, if no assignment is found, it also checks `localhost`, `127.0.0.1` and `[::1]` with the same protocol and port.

If Living Cast uses a different address, enable **Use custom ComfyUI Living Cast URL** under **Reference images**. Enter the URL from SCE Living Cast, then press Enter or leave the field. Use HTTP or HTTPS with a loopback host or private LAN IP, an optional port and no path. QuickGen saves the checkbox and URL per account and ComfyUI connection, across character cards. Unchecking restores automatic lookup and retains the last valid URL.

The custom address identifies the assignment in SCE. QuickGen still previews, verifies and generates on the ComfyUI connection selected at the top of Scene. That server must contain the assigned portrait file. **Refresh portraits** checks the current assignments again and preserves manual choices. If the portrait is missing or unavailable, check the workflow input or choose an image manually.

**Clear portrait** returns to the workflow input and pauses automatic selection for that character on that input. **No character** removes an automatic portrait. **Restore Living Cast portrait** replaces a manual selection or restores a cleared portrait when the character has a valid assignment. These changes apply only to this Scene dialog.

Portrait also offers the current Living Cast assignment when its server address matches. Map `init_image` to enable Image Browser instead or alongside the custom field. A library override takes precedence on the mapped input. Selecting a portrait for the same field removes the override.

## Features

- **Image and video generation:** Run one saved ComfyUI workflow at a time with your chosen Main Preset.
- **Workflow controls:** Adjust field values and optionally override the prompt. QuickGen saves the ComfyUI filename and source image override as you choose them and restores them when you return to that workflow and connection.
- **Refresh QuickGen:** The top-level **Refresh** button saves your current selection, reloads connections, workflows, Main Presets, source images, and job status, and removes QuickGen preferences for deleted workflows or connections.
- **Preview ComfyUI inputs** with the picture icon next to a Load Image dropdown in the drawer, Portrait or Scene. Search by filename or folder, select a tile and click **Use image**. **Cancel** leaves the field unchanged. The gallery opens on the current selection and loads up to 12 files per page. The existing CORS Proxy permission is required for previews.
- **ComfyUI input images:** In **Reference images** (Scene) or **Workflow fields** (drawer and Portrait), click **Refresh ComfyUI images** to reload the filenames for `LoadImage` inputs exposed as custom fields. This requires the **CORS Proxy** permission from a Lumiverse admin and a ComfyUI endpoint that the host can reach without separate credentials. Refreshing keeps your saved workflow and field mappings intact.
- **Source images:** Choose from up to 100 recent generated images from ImgGen and QuickGen, or select **Previous QuickGen image**, when the workflow supports an image source. Click **Refresh** to update the list.
- **Image Browser integration:** Select **Image Browser** to browse generated images and uploads, search the full library, and choose one source image. Select **Use image** to confirm or **Cancel** to keep the current source. Image Browser v0.1.9 or later must be enabled with its **Images** permission; otherwise, the button is disabled.
- **Find the current source:** Reopen **Image Browser** to reveal your selected source on its current page. Uploaded images open in Non-generated. With no specific source image, or if the selected image is unavailable, the picker starts on Generated page 1.
- **Chat output:** Preview a result, insert it as a new chat message, or attach it to the last message. Unposted image previews can also be added to chat afterward. For videos, select the chat output before generating.
- **Progress and cancellation:** The drawer, Portrait and Scene show a progress bar as soon as generation starts. It animates while waiting for step counts and shows the current node and sampling steps when available. Step counts apply to the current sampling stage. You can cancel an active run and open completed images or videos.
- **Result status:** See whether a result has been inserted or attached. Unavailable media displays an explanatory message. Prompt details are hidden during generation and when the corresponding result is unavailable.

### Generate a result

1. Open a chat, then open **QuickGen** from the drawer or the input bar's **Extras** menu.
2. Select a connection, workflow, Main Preset, and media type.
3. Adjust the workflow fields and choose an **Output** option: **Preview only**, **Insert into chat**, or **Attach to last message**.
4. Select **Generate image** or **Generate video**.

Generation is available only while a chat is open. If no chat is active, the Generate button is disabled and **Open a chat to generate.** appears beside it.

### Review a Living Cast portrait

In Story Continuity Engine 1.11.0 or later, open **Manage Living Cast** and choose **Generate** on a character. QuickGen opens a separate dialog with your saved ImgGen ComfyUI connections and workflows. Choose an image workflow with a mapped positive prompt. Review the character description, composition, negative prompt and workflow fields. **Reset from SCE** restores the tracked description. Use plain text without chat macros.

For a **reference portrait**, map the workflow's image input to `init_image` in ImgGen. Mapping it only as a custom field exposes a filename control. The **Reference image** section appears between **Negative prompt** and **Workflow fields** when the workflow accepts a source. Enable Image Browser 0.1.9 or later and grant **Images** to both extensions.

1. Select **Image Browser**, choose one image and confirm **Use image**. QuickGen shows a preview and replaces the character description with an editable instruction to preserve the person's appearance. The composition still comes first. No tracked appearance is required.
2. Edit the prompt or use **Reset to default**. Replacing the image preserves this draft. **Clear** removes the override. The character draft returns when no Load Image reference remains.
3. With SCE 1.11.3 or later, **Regenerate** restores the selected reference and both prompt drafts for the current portrait. Starting a new portrait clears them.

You can also select a ComfyUI filename directly in **Workflow fields**. A populated **Load Image** control switches Portrait to the reference prompt, including a valid default or saved choice. The selection stays in the workflow field. No Image Browser permission is needed for this route. Check the filename when changing characters because workflow fields are remembered. SCE 1.11.4 keeps edits to this reference prompt on **Regenerate**.

**Generate image** runs one native image job and returns the Lumiverse image to SCE for cropping. The dialog remembers the last portrait workflow and saves composition, negative prompt, fields and run options per workflow when you generate. Each new character starts with their own description. Portraits leave your drawer settings, previous result and chat messages alone. The drawer and dialog can run one job at a time per account.

Outside clicks leave Portrait open during review and generation. To dismiss the review, select **×** or **Cancel**. During generation, select **×** or **Cancel generation** to review your choice. **Continue generating** keeps the job running. Confirming **Cancel generation** asks Lumiverse to stop it. Switching chats cancels automatically. If the image finishes while you are deciding, it opens in the crop editor.

## Version history

- **0.4.4** — Scene finds Living Cast assignments across local loopback addresses and supports a custom lookup URL for each ComfyUI connection.
- **0.4.3** — Scene loads the assigned Living Cast portrait per reference and lets you clear, override or restore it independently.
- **0.4.2** — Scene groups reference images by workflow input and remembers your connection, workflow, Main Preset and context count per character card on your account. Collapse the selected reply, instructions and prompt editors independently.
- **0.4.1** — Moved Saved Portraits under each Load Image input in Workflow fields and removed the duplicate label and Target field selector.
- **0.4.0** — Generate a scene from a selected reply with SCE 1.12.0. Added Saved Portraits to compatible workflows in the drawer, Portrait and Scene.
- **0.3.1** — Added a searchable thumbnail gallery beside Load Image dropdowns in the drawer and Portrait. Portrait uses the reference prompt when a Load Image field supplies an image.

- **0.3.0** — Added Image Browser references to Living Cast portraits, separate character and reference prompts, and reference restoration on Regenerate with SCE 1.11.3.

- **0.2.2** — Restored drawer and portrait progress on Lumiverse builds that restrict backend event subscriptions. Both views use the frontend progress event for the active job and chat.

- **0.2.1** — Protected portrait generation from accidental dismissal and added cancellation confirmation.

- **0.2.0** — Added the optional Living Cast portrait review dialog with shared ComfyUI controls.

- **0.1.9** — Saves image selections as you make them and restores both picks for each workflow. Refresh cleans up preferences for deleted workflows and connections.
- **0.1.8** — Added live refresh for ComfyUI input image dropdowns in QuickGen.
- **0.1.7** — Limited the source dropdown to 100 recent generated images. Added an optional Image Browser picker with full-library search, single-image selection, and cancellation.
- **0.1.6** — Disabled generation without an active chat and added an explanation that updates as chats open or close. Hid previous prompts during generation and prompts for unavailable results. Simplified the README.
- **0.1.5** — Replaced broken previews with messages for unavailable media. Limited posting actions to unposted image previews and replaced selected actions with posting and completion statuses.
- **0.1.4** — Added **Preview only**, **Insert into chat**, and **Attach to last message** output options for images and videos.
- **0.1.3** — Aligned source image and filename controls with the saved workflow settings.
- **0.1.2** — Removed duplicate workflow fields while preserving saved values and choices.
- **0.1.1** — Introduced a single workflow panel for generating one image or video at a time.
