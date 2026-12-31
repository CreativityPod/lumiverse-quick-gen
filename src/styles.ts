export const styles = `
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
`
