/* Shared Settings dialog for Fizz and Fizz DEV: General, AI, Connections, Tools, Skills, Plan, Account. */
(function () {
  "use strict";
  const F = window.FIZZ;
  const { esc } = F;

  const CONN = [
    { id: "github", name: "GitHub", desc: "Import repositories and push your projects as commits.", icon: '<svg viewBox="0 0 24 24" class="i" aria-hidden="true"><path fill="currentColor" stroke="none" d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.46-1.16-1.11-1.47-1.11-1.47-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.64 0 0 .84-.27 2.75 1.02a9.6 9.6 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.37.2 2.39.1 2.64.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10 10 0 0 0 12 2z"/></svg>' },
    { id: "vercel", name: "Vercel", desc: "Deploy projects and get a live URL.", icon: '<svg viewBox="0 0 24 24" class="i conn-logo logo-vercel" aria-hidden="true"><path fill="currentColor" stroke="none" d="M12 3l10 18H2z"/></svg>' },
    { id: "canva", name: "Canva", desc: "Connect Canva to prepare design workflows in Fizz DEV.", icon: F.logoImg("Canva", ["https://cdn.simpleicons.org/canva/00C4CC", ...F.faviconUrls("canva.com")], "i conn-logo app-mark") },
    { id: "shopify", name: "Shopify store", desc: "Connect your Shopify store — Fizz Code can read and update products, orders, inventory and pages.", icon: F.logoImg("Shopify", ["https://cdn.simpleicons.org/shopify/7AB55C", ...F.faviconUrls("shopify.com")], "i conn-logo app-mark") },
    { id: "google", name: "Google Workspace", desc: "Gmail, Calendar, Docs, Sheets, Slides, Drive, Tasks and Contacts — Fizz Code can use them for you.", icon: '<svg viewBox="0 0 24 24" class="i conn-logo logo-google" aria-hidden="true"><path fill="#4285F4" stroke="none" d="M21.6 12.23c0-.72-.06-1.42-.18-2.09H12v3.95h5.38a4.6 4.6 0 0 1-2 3.02v2.56h3.23c1.89-1.74 2.99-4.3 2.99-7.44z"/><path fill="#34A853" stroke="none" d="M12 22c2.7 0 4.97-.9 6.62-2.43l-3.23-2.56c-.9.6-2.05.96-3.39.96-2.6 0-4.8-1.75-5.59-4.1H3.08v2.64A10 10 0 0 0 12 22z"/><path fill="#FBBC05" stroke="none" d="M6.41 13.87a6 6 0 0 1 0-3.74V7.49H3.08a10 10 0 0 0 0 9.02z"/><path fill="#EA4335" stroke="none" d="M12 6.03c1.47 0 2.79.5 3.82 1.5l2.86-2.86A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.92 5.49l3.33 2.64C7.2 7.78 9.4 6.03 12 6.03z"/></svg>' },
  ];

  function ensureDialog() {
    let d = document.getElementById("fizz-settings");
    if (d) return d;
    d = document.createElement("dialog");
    d.id = "fizz-settings";
    d.className = "dlg settings-dlg";
    d.innerHTML = `<form method="dialog" class="dlg-body">
      <div class="settings-heading"><div><span class="settings-kicker">Fizz PREFERENCES</span><h2>Settings</h2><p>Customize your workspace, AI models and connected tools.</p></div><button type="button" class="settings-close" aria-label="Close settings" data-settings-close>×</button></div>
      <div class="dlg-tabs" role="tablist">
        <button type="button" data-tab="general"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg><span>General</span></button><button type="button" data-tab="ai"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg><span>AI</span></button>
        <button type="button" data-tab="connections"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0z"/><path d="M12 16v5"/></svg><span>Connections</span></button><button type="button" data-tab="tools"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg><span>Tools</span></button><button type="button" data-tab="skills"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2.5z"/><path d="M8 7h7M8 11h5"/></svg><span>Skills</span></button><button type="button" data-tab="plan"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/></svg><span>Plan</span></button><button type="button" data-tab="account"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg><span>Account</span></button>
      </div>
      <div data-pane="general" class="form" data-title="General">
        <label class="field"><span>Name</span><input class="input" name="name" maxlength="80" /></label>
        <label class="field"><span>Theme</span><select class="select" name="theme"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
        <label class="field"><span>Response style</span><select class="select" name="style"><option value="balanced">Balanced</option><option value="concise">Concise</option><option value="detailed">Detailed</option></select></label>
        <label class="field"><span>Custom instructions</span><textarea class="textarea" name="instructions" maxlength="2000" rows="3" placeholder="Anything Fizz should know about you or how to respond"></textarea></label>
        <label class="field"><span>What Fizz remembers about you</span><textarea class="textarea" name="memory" maxlength="12000" rows="4" placeholder="One fact per line. Fizz adds things here when you tell it to remember them; edit or delete freely."></textarea><small class="muted-sm">Kept in this browser. Never put passwords or card numbers here.</small></label>
      </div>
      <div data-pane="ai" class="form" data-title="AI">
        <div class="provider-list" role="radiogroup" aria-label="AI provider">
          <label class="provider"><input type="radio" name="provider" value="fizz" /><span><b>Fizz AI</b><small data-ai-status>Checking…</small></span></label>
          <label class="provider"><input type="radio" name="provider" value="openrouter" /><span><b>Your OpenRouter account</b><small>Hundreds of models (GLM, Qwen, DeepSeek, Llama, Claude, GPT…). Usage is billed to your OpenRouter account; free models available.</small></span></label>
          <label class="provider"><input type="radio" name="provider" value="gemini" /><span><b>Your Google AI Studio key</b><small>Gemini models with your own key from aistudio.google.com — there's a free tier.</small></span></label>
          <label class="provider"><input type="radio" name="provider" value="anthropic" /><span><b>Your Anthropic API key</b><small>Use Claude models directly with your own key.</small></span></label>
          <label class="provider"><input type="radio" name="provider" value="groq" /><span><b>Groq</b><small>Fast inference for supported open models.</small></span></label>
          <label class="provider"><input type="radio" name="provider" value="zai" /><span><b>Z.AI (GLM)</b><small>Connect your GLM API key.</small></span></label>
          <label class="provider"><input type="radio" name="provider" value="requesty" /><span><b>Requesty AI</b><small>One API key for models across many providers.</small></span></label>
          <label class="provider"><input type="radio" name="provider" value="deepseek" /><span><b>DeepSeek</b><small>Use DeepSeek models directly.</small></span></label>
          <label class="provider"><input type="radio" name="provider" value="cerebras" /><span><b>Cerebras</b><small>Fast inference on supported models.</small></span></label>
          <label class="provider"><input type="radio" name="provider" value="together" /><span><b>Together AI</b><small>Hosted open-source models.</small></span></label>
          <label class="provider"><input type="radio" name="provider" value="custom-openai" /><span><b>Other OpenAI-compatible provider</b><small>Add a custom API key, base URL and model ID.</small></span></label>
        </div>
        <div data-sub="openrouter" class="form">
          <div class="row-inline"><button type="button" class="btn btn-sm" data-or-connect>Connect OpenRouter</button><span class="muted-sm" data-or-state></span></div>
          <label class="field"><span>Or paste an OpenRouter key</span><input class="input" name="openrouterKey" type="password" autocomplete="off" placeholder="sk-or-…" /></label>
          <label class="field"><span>Model</span><input class="input mono" name="openrouterModel" list="or-models" placeholder="z-ai/glm-4.6" /><datalist id="or-models"></datalist>
            <small>Any model ID from openrouter.ai/models. <button type="button" class="link" data-or-models>Load model list</button></small></label>
        </div>
        <div data-sub="gemini" class="form">
          <label class="field"><span>Google AI Studio API key</span><input class="input" name="geminiKey" type="password" autocomplete="off" placeholder="AIza…" /><small>Get one at aistudio.google.com → Get API key. Stored only in this browser and sent only to Google.</small></label>
          <label class="field"><span>Model</span><input class="input mono" name="geminiModel" list="gemini-models" placeholder="gemini-3.8-flash" /><datalist id="gemini-models"></datalist>
            <small><button type="button" class="link" data-gemini-models>Load my models</button> <span data-gemini-state class="muted-sm"></span></small></label>
        </div>
        <div data-sub="anthropic" class="form">
          <label class="field"><span>Anthropic API key</span><input class="input" name="apiKey" type="password" autocomplete="off" placeholder="sk-ant-…" /><small>Stored only in this browser and sent only to api.anthropic.com.</small></label>
          <label class="field"><span>Model</span><select class="select" name="model"></select></label>
        </div>
        <div data-sub="groq" class="form">
          <label class="field"><span>Groq API key</span><input class="input" name="groqKey" type="password" autocomplete="off" placeholder="gsk_…" /><small>Saved in this browser only. Fizz sends it to Groq when you use this provider.</small></label>
          <label class="field"><span>Model ID</span><input class="input mono" name="groqModel" placeholder="llama-3.3-70b-versatile" /><small>Use a model ID available in your Groq account.</small></label>
        </div>
        <div data-sub="zai" class="form">
          <label class="field"><span>Z.AI API key</span><input class="input" name="zaiKey" type="password" autocomplete="off" placeholder="…" /><small>Saved in this browser only. Fizz sends it to Z.AI when you use this provider.</small></label>
          <label class="field"><span>Base URL</span><input class="input mono" name="zaiBaseUrl" type="url" placeholder="https://api.z.ai/api/paas/v4" /><small>Global endpoint: api.z.ai/api/paas/v4. For Coding Plan use api.z.ai/api/coding/paas/v4.</small></label>
          <label class="field"><span>Model ID</span><input class="input mono" name="zaiModel" placeholder="glm-4.6" /></label>
        </div>
        <div data-sub="requesty" class="form">
          <label class="field"><span>Requesty AI API key</span><input class="input" name="requestyKey" type="password" autocomplete="off" placeholder="…" /><small>Saved in this browser only. Fizz sends it to Requesty AI when you use this provider.</small></label>
          <label class="field"><span>Model ID</span><input class="input mono" name="requestyModel" placeholder="openai/gpt-4o-mini" /><small>Use a model ID available in Requesty's model catalog.</small></label>
        </div>
        <div data-sub="deepseek" class="form">
          <label class="field"><span>DeepSeek API key</span><input class="input" name="deepseekKey" type="password" autocomplete="off" placeholder="sk-…" /><small>Saved in this browser only. Fizz sends it to DeepSeek when you use this provider.</small></label>
          <label class="field"><span>Model ID</span><input class="input mono" name="deepseekModel" placeholder="deepseek-chat" /><small>Use a model ID enabled for your account.</small></label>
        </div>
        <div data-sub="cerebras" class="form">
          <label class="field"><span>Cerebras API key</span><input class="input" name="cerebrasKey" type="password" autocomplete="off" placeholder="csk-…" /><small>Saved in this browser only. Fizz sends it to Cerebras when you use this provider.</small></label>
          <label class="field"><span>Model ID</span><input class="input mono" name="cerebrasModel" placeholder="llama-3.3-70b" /><small>Use a model ID available in your Cerebras account.</small></label>
        </div>
        <div data-sub="together" class="form">
          <label class="field"><span>Together AI API key</span><input class="input" name="togetherKey" type="password" autocomplete="off" placeholder="…" /><small>Saved in this browser only. Fizz sends it to Together AI when you use this provider.</small></label>
          <label class="field"><span>Model ID</span><input class="input mono" name="togetherModel" placeholder="meta-llama/Llama-3.3-70B-Instruct-Turbo" /><small>Use a model ID available in Together AI.</small></label>
        </div>
        <div data-sub="custom-openai" class="form">
          <label class="field"><span>API key</span><input class="input" name="customOpenAIKey" type="password" autocomplete="off" placeholder="Your provider API key" /><small>Stored in this browser only.</small></label>
          <label class="field"><span>Base URL</span><input class="input mono" name="customOpenAIBaseUrl" type="url" placeholder="https://api.example.com/v1" /><small>Use the provider's OpenAI-compatible base URL (not the full chat-completions URL).</small></label>
          <label class="field"><span>Model ID</span><input class="input mono" name="customOpenAIModel" placeholder="provider/model-name" /></label>
        </div>
        <div class="row-inline" style="justify-content:space-between;align-items:center;gap:12px;margin-top:12px">
          <button type="button" class="btn btn-outline btn-sm" data-test-ai>Test connection</button>
          <span class="muted-sm" data-ai-test-state role="status" aria-live="polite"></span>
        </div>
        <p class="muted-sm">Tests the selected provider with one short request using the values currently in this form. It doesn't save your settings.</p>
      </div>
      <div data-pane="connections" class="form" data-title="Connections"><div class="conn-list" data-conn-list></div>
        <p class="muted-sm">Connected services use scoped access where supported. App tokens are stored by the Fizz server in secure, HttpOnly cookies; Fizz does not display saved secrets. You can disconnect an integration at any time. Google access is temporary and stays in this tab only.</p></div>
      <div data-pane="tools" class="form" data-title="Tools">
        <div class="conn-list" data-tools></div>
        <label class="check"><input type="checkbox" name="cloudSync" /><span>Sync chats and projects to my RanEddie ID<small>Use them on every device. Images and PDFs stay in the browser that made them.</small></span></label>
        <label class="check"><input type="checkbox" name="autoFixBuilds" /><span>Fix failed app builds automatically<small>When an APK, AAB or desktop build fails, Fizz Code reads the log on GitHub, fixes the project and builds again (up to 6 attempts). Keep Fizz DEV open while it works.</small></span></label>
        <div class="conn" data-tg-row><div class="conn-body"><b>Telegram updates</b><small>Get a Telegram message when Fizz finishes a task or needs you. Connect your Telegram bot (Connections → Apps), send it any message, then press Link.</small><small class="conn-state" data-tg-state></small></div><button type="button" class="btn btn-outline btn-sm" data-tg-link>Link</button></div>
        <label class="check"><input type="checkbox" name="autoVerify" /><span>Check Fizz Code's work automatically<small>After every change Fizz DEV runs 5 checks — code, every page, phone layout, pressing every button, and an AI code review — and has Fizz Code fix what they find.</small></span></label>
        <label class="check"><input type="checkbox" name="aiReview" /><span>Include the AI code review<small>The fifth check: a second AI pass that reads the changed files for real bugs. Uses one extra AI message per task.</small></span></label>
        <label class="field"><span>Steps per task</span><input class="input" type="number" name="agentSteps" min="5" max="200" step="1" /><small class="muted-sm">How many rounds Fizz Code may work on its own before it pauses with Keep going (5–200, default 40).</small></label>
        <label class="field"><span>Context size</span><input class="input" type="number" name="contextWindow" min="2000" step="1000" placeholder="Automatic" /><small class="muted-sm">How many tokens the model can read at once. Leave it empty and Fizz works it out from the model. Fizz DEV summarises a chat when it reaches 70% of this, and keeps the last six messages as they are.</small></label>
        <label class="check"><input type="checkbox" name="reviewChanges" /><span>Review file changes before they're applied</span></label>
        ${F.perm.settingsHtml()}
        <label class="check"><input type="checkbox" name="autoActions" /><span>Allow automatic GitHub Push and Vercel deploys<small>When enabled, Fizz DEV can publish the current project after you request it, without an extra confirmation dialog. It still must be connected and must report the real result.</small></span></label>

      </div>
      <div data-pane="skills" class="form" data-title="Skills"><div data-skills-box></div></div>
      <div data-pane="plan" class="form" data-title="Plan"><div data-plan-box class="pl-box"></div></div>
      <div data-pane="account" class="form" data-title="Account"><div data-acct></div></div>
      <p class="err" data-err style="color:var(--danger);margin:0;font-size:14px"></p>
      <div class="dlg-actions"><button class="btn btn-outline" value="cancel" formnovalidate>Cancel</button><button class="btn" value="save" data-save>Save</button></div>
    </form>`;
    document.body.appendChild(d);
    return d;
  }

  function connCard(c, st) {
    let state, action;
    if (c.id === "google") {
      const ok = st.google?.configured;
      const on = F.conn.google.connected();
      state = !ok ? "Not available yet" : on ? `Connected · ${esc(F.conn.google.account())}` : "Not connected";
      action = !ok ? "" : on ? `<button type="button" class="btn btn-outline btn-sm" data-disconnect="google">Disconnect</button>` : `<button type="button" class="btn btn-sm" data-connect="google">Connect</button>`;
    } else {
      const s = st.connections?.[c.id] || {};
      const ready = c.id === "canva" || c.id === "shopify" ? Boolean(s.oauth) : Boolean(s.configured);
      state = !ready ? "Not available yet" : s.connected ? `Connected · ${esc(s.account || "")}` : "Not connected";
      action = !ready ? "" : s.connected ? `<button type="button" class="btn btn-outline btn-sm" data-disconnect="${c.id}">Disconnect</button>` : `<button type="button" class="btn btn-sm" data-connect="${c.id}">Connect</button>`;
      if (s.connected && s.scopes?.length) state += ` <span class="mono muted-sm">(${esc(s.scopes.join(", "))})</span>`;
      if ((c.id === "vercel" || c.id === "github") && s.configured && !s.connected) {
        const help = c.id === "github" ? `<a href="https://github.com/settings/tokens/new?scopes=repo,workflow&description=FIZZ%20DEV" target="_blank" rel="noopener">Create a GitHub token</a> with <b>repo</b> and <b>workflow</b> ticked` : `Create one at <a href="https://vercel.com/account/settings/tokens" target="_blank" rel="noopener">vercel.com/account/settings/tokens</a>. Choose the correct personal account or team.`;
        action = s.oauth ? `<button type="button" class="btn btn-outline btn-sm" data-connect="${c.id}">Sign in</button>` : "";
        return `<div class="conn">${c.icon}<div class="conn-body"><b>${c.name}</b><small>${c.desc}</small><small class="conn-state">${state}</small>
          <div class="vtoken"><input class="input mono" type="password" data-token="${c.id}" placeholder="Paste a ${c.name} token" autocomplete="off" spellcheck="false" /><button type="button" class="btn btn-sm" data-token-save="${c.id}">Connect</button></div>
          <small>${help} — kept encrypted.</small></div>${action}</div>`;
      }
    }
    return `<div class="conn">${c.icon}<div class="conn-body"><b>${c.name}</b><small>${c.desc}</small><small class="conn-state">${state}</small></div>${action}</div>`;
  }

  function accountPane(user) {
    const esc = F.esc;
    const signIn = `<a class="btn btn-sm rid-signin-btn" href="${esc(F.auth.url("signin"))}"><img src="assets/raneddie-logo.png" alt="" />Sign in with RanEddie ID</a>`;
    const exp = `<button type="button" class="btn btn-outline btn-sm" data-export>Export my data</button>`;
    if (user.rid) return `<div class="conn"><span class="avatar">${esc(user.name.slice(0, 1).toUpperCase())}</span><div class="conn-body"><b>${esc(user.name)}</b><small>${esc(user.email)}</small><small class="conn-state">Signed in with RanEddie ID</small></div></div>
      <p class="muted-sm">Your theme, response style, model and Fizz DEV mode are saved to your RanEddie ID. API keys stay in this browser. Chats and projects sync to your account when cloud sync is on (Settings → Tools).</p>
      <div class="row-inline">${exp}<button type="button" class="btn btn-outline btn-sm" data-signout>Sign out</button></div>`;
    if (user.legacy) return `<p class="muted-sm">You're using an older Fizz account saved only in this browser (${esc(user.email)}). Sign in with RanEddie ID to keep your settings on every device — your chats and projects stay here.</p>
      <div class="row-inline">${signIn}${exp}<button type="button" class="btn btn-outline btn-sm" data-signout>Sign out</button></div>`;
    return `<p class="muted-sm">You're using Fizz without an account. Everything is saved in this browser. Sign in with your RanEddie ID — one account for Fizz and RanEddie games — to keep your settings on every device.</p>
      <div class="row-inline">${signIn}<a class="btn btn-outline btn-sm" href="${esc(F.auth.url("signup"))}">Create a RanEddie ID</a>${exp}</div>`;
  }

  const TOOLS = [
    { k: "search", name: "Web search & reading pages", on: (st) => Boolean(st.tools), state: (st) => (st.tools?.search === "wikipedia" ? "On — Wikipedia only" : st.tools?.search ? `On — ${st.tools.search}` : "Off"), hint: "For results from the whole web, the site owner adds BROWSERBASE_API_KEY, BRAVE_SEARCH_API_KEY or TAVILY_API_KEY." },
    { k: "browser", name: "Cloud browser", on: (st) => Boolean(st.tools?.browser), state: (st) => (st.tools?.browser ? `On — ${st.tools.browserEngine === "browserbase" ? "Browserbase" : "Vercel Sandbox"}. Press Test it to check.` : "Off"), hint: "Lets Fizz Code open any site, click, type and sign in with you. On by default on Vercel (Vercel Sandbox); FIZZ_SANDBOX=off turns it off. Without it, Fizz Code opens the site for you and you paste what it needs." },
    { k: "sandbox", name: "Cloud sandbox", on: (st) => Boolean(st.tools?.sandbox), hint: "Fizz Code's own Linux computer (npm, git, Python). On by default on Vercel; FIZZ_SANDBOX=off turns it off." },
    { k: "builds", name: "Android & desktop apps", on: (st) => Boolean(st.connections?.github?.connected), state: (st) => (st.connections?.github?.connected ? "On — builds run in your GitHub" : st.connections?.github?.configured ? "Connect GitHub to turn on" : "Off"), hint: "APK, AAB, .exe, .dmg and AppImage, built by GitHub Actions in your repository." },
    { k: "sync", name: "Cloud sync", on: (st) => Boolean(st.tools?.sync), hint: "Needs RanEddie ID and Upstash Redis on the server." },
  ];
  async function renderTools(d) {
    const st = await F.serverStatus().catch(() => ({}));
    d.querySelector("[data-tools]").innerHTML = TOOLS.map((t) => {
      const on = t.on(st);
      const test = t.k === "browser" && on ? `<button type="button" class="btn btn-outline btn-sm" data-test-browser>Test it</button>` : "";
      return `<div class="conn"><span class="tool-dot ${on ? "on" : ""}" aria-hidden="true"></span><div class="conn-body"><b>${t.name}</b><small>${esc(t.hint)}</small><small class="conn-state" ${t.k === "browser" ? "data-browser-state" : ""}>${esc(t.state ? t.state(st) : on ? "On" : "Off")}</small></div>${test}</div>`;
    }).join("");
    d.querySelector("[name=cloudSync]").closest("label").classList.toggle("hidden", !st.tools?.sync);
  }

  async function renderConnections(d) {
    const box = d.querySelector("[data-conn-list]");
    box.innerHTML = `<p class="muted-sm">Checking connections…</p>`;
    const st = await F.serverStatus(true);
    const appLogo = (a) => {
      // simpleicons first (crisp, brand colour), then the site's own favicon, then the first letter.
      const brands = {
        notion: ["notion", "000000"], trello: ["trello", "0052CC"], linear: ["linear", "5E6AD2"],
        airtable: ["airtable", "18BFFF"], figma: ["figma", "F24E1E"], netlify: ["netlify", "00C7B7"],
        cloudflare: ["cloudflare", "F38020"], discord: ["discord", "5865F2"], telegram: ["telegram", "26A5E4"], supabase: ["supabase", "3FCF8E"], brandfetch: ["brandfetch", "FF6B35"],
        dropbox: ["dropbox", "0061FF"], asana: ["asana", "F06A6A"],
        clickup: ["clickup", "7B68EE"], todoist: ["todoist", "E44332"], hubspot: ["hubspot", "FF7A59"],
        intercom: ["intercom", "1F8DED"], resend: ["resend", "000000"], algolia: ["algolia", "003DFF"],
        huggingface: ["huggingface", "FFD21E"], replicate: ["replicate", "000000"], elevenlabs: ["elevenlabs", "000000"],
        shopify: ["shopify", "7AB55C"], jira: ["jira", "0052CC"], paypal: ["paypal", "003087"],
        stripe: ["stripe", "635BFF"], pusher: ["pusher", "300D4F"], googlemaps: ["googlemaps", "4285F4"],
      };
      const domains = {
        notion: "notion.so", trello: "trello.com", linear: "linear.app", airtable: "airtable.com", figma: "figma.com", netlify: "netlify.com",
        cloudflare: "cloudflare.com", discord: "discord.com", telegram: "telegram.org", slack: "slack.com", brandfetch: "brandfetch.com",
        dropbox: "dropbox.com", asana: "asana.com", monday: "monday.com", clickup: "clickup.com", todoist: "todoist.com", hubspot: "hubspot.com",
        intercom: "intercom.com", sendgrid: "sendgrid.com", resend: "resend.com", postmark: "postmarkapp.com", algolia: "algolia.com",
        openai: "openai.com", huggingface: "huggingface.co", replicate: "replicate.com", elevenlabs: "elevenlabs.io", shopify: "shopify.com",
        jira: "atlassian.com", paypal: "paypal.com", stripe: "stripe.com", pusher: "pusher.com", googlemaps: "maps.google.com", supabase: "supabase.com",
      };
      return F.logoImg(a.name, [brands[a.id] && `https://cdn.simpleicons.org/${brands[a.id][0]}/${brands[a.id][1]}`, ...F.faviconUrls(domains[a.id] || (a.help ? new URL(a.help).hostname.replace(/^(www|app|api|dashboard|developers?|account|platform|console)\./, "") : ""))]);
    };
    const apps = (st.apps || []).map((a) => `<div class="conn">${appLogo(a)}<div class="conn-body"><b>${esc(a.name)}</b><small>${esc(a.desc)}</small><small class="conn-state">${a.connected ? `Connected · ${esc(a.account || "")}` : "Not connected"}</small>
      ${a.connected ? "" : `<div class="vtoken"><input class="input mono" type="password" data-app-token="${a.id}" placeholder="Paste your ${esc(a.name)} token" autocomplete="off" spellcheck="false" /><button type="button" class="btn btn-sm" data-app-save="${a.id}">Connect</button></div><small><a href="${esc(a.help)}" target="_blank" rel="noopener">Get a token</a> — ${esc(a.how)}</small>`}</div>${a.connected ? `<button type="button" class="btn btn-outline btn-sm" data-app-off="${a.id}">Disconnect</button>` : ""}</div>`).join("");
    box.innerHTML = (st.server ? "" : `<div class="alert alert-info"><div><strong>Connections need the Fizz server</strong><p>Deploy this site from GitHub to Netlify (with the environment variables from the README) to enable GitHub, Vercel, Canva and Google.</p></div></div>`) + CONN.map((c) => connCard(c, st)).join("") + (F.customConnectors ? `<div data-cc-list><p class="muted-sm">Loading custom connectors…</p></div>` : "") + (apps ? `<h3 class="conn-group">Apps Fizz can use</h3><p class="muted-sm">Connect an app with your own token. Fizz only uses connected apps when you ask. Actions that send, publish, or delete should be reviewed before they happen.</p>${apps}` : "");
    const cc = box.querySelector("[data-cc-list]");
    if (cc) F.customConnectors.listHtml().then((html) => { cc.innerHTML = html; });
    if (F.logins) { const lb = document.createElement("div"); lb.setAttribute("data-logins", ""); box.appendChild(lb); F.logins.mount(lb); }
  }

  // Custom connectors (MCP servers): assets/custom-connectors.js draws the list and the Add dialog.

  /**
   * Opens Settings. ctx = { user, data, save, onSaved(changed) }.
   */
  function open(ctx, tab = "general") {
    const d = ensureDialog();
    const f = d.querySelector("form");
    const s = ctx.data.settings;
    f.name.value = ctx.user.name;
    f.theme.value = F.theme.get();
    f.style.value = s.style;
    f.instructions.value = s.instructions;
    f.memory.value = (s.memory || []).join("\n");
    f.querySelectorAll("[name=provider]").forEach((r) => (r.checked = r.value === s.provider));
    f.openrouterKey.value = s.openrouterKey;
    f.openrouterModel.value = s.openrouterModel;
    f.geminiKey.value = s.geminiKey || "";
    f.geminiModel.value = s.geminiModel || "gemini-3.8-flash";
    f.apiKey.value = s.apiKey;
    for (const name of ["groqKey","groqModel","zaiKey","zaiBaseUrl","zaiModel","requestyKey","requestyModel","deepseekKey","deepseekModel","cerebrasKey","cerebrasModel","togetherKey","togetherModel","customOpenAIKey","customOpenAIBaseUrl","customOpenAIModel"]) {
      if (f.elements.namedItem(name)) f.elements.namedItem(name).value = s[name] || "";
    }
    f.model.innerHTML = F.MODELS.map((m) => `<option value="${m.id}">${m.chat} — ${m.note}</option>`).join("");
    f.model.value = s.model;
    f.name.closest("label").classList.toggle("hidden", !ctx.user.legacy);
    d.querySelector("[data-acct]").innerHTML = accountPane(ctx.user);
    d.querySelector("[data-err]").textContent = "";
    d.querySelector("[data-or-state]").textContent = s.openrouterKey ? "Key saved" : "";
    const sub = () => {
      const p = f.querySelector("[name=provider]:checked")?.value || "fizz";
      d.querySelectorAll("[data-sub]").forEach((x) => x.classList.toggle("hidden", x.dataset.sub !== p));
    };
    sub();
    // React to native radio changes (including keyboard selection and label activation).
    f.onchange = (e) => { if (e.target?.matches('input[name="provider"]')) sub(); };
    const setTab = (t) => {
      d.querySelectorAll(".dlg-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
      d.querySelectorAll("[data-pane]").forEach((p) => p.classList.toggle("hidden", p.dataset.pane !== t));
      if (t === "connections") renderConnections(d);
      if (t === "plan") F.planSettings?.mount(d.querySelector("[data-plan-box]"));
      d.querySelector(".dlg-actions")?.classList.toggle("hidden", t === "plan"); // nothing to save there
      if (t === "skills") F.skills?.mountSettings(d.querySelector("[data-skills-box]"), { data: ctx.data, save: ctx.save });
      if (t === "tools") { renderTools(d); const tg = d.querySelector("[data-tg-state]"); if (tg) tg.textContent = ctx.data.settings.telegramChat ? "Linked" : "Not linked"; }
    };
    f.cloudSync.checked = s.cloudSync !== false;
    f.reviewChanges.checked = Boolean(s.reviewChanges);
    f.autoFixBuilds.checked = s.autoFixBuilds !== false;
    f.autoVerify.checked = s.autoVerify !== false;
    f.aiReview.checked = s.aiReview !== false;
    f.agentSteps.value = String(Math.min(200, Math.max(5, Number(s.agentSteps) || 40)));
    F.perm.fillSettings(f, ctx.project?.());
    f.contextWindow.value = Number(s.contextWindow) >= 2000 ? String(Math.round(s.contextWindow)) : "";
    f.autoActions.checked = Boolean(s.autoActions);
    setTab(tab);
    F.serverStatus().then((st) => {
      d.querySelector("[data-ai-status]").textContent = st.ai?.configured
        ? `Included with your plan — Free gets ${st.ai.dailyLimit} messages a day, Pro and Supreme much more. See Settings → Plan.`
        : "Not available on this deployment yet. Choose your own account below.";
    });

    d.onclick = async (e) => {
      const t = e.target.closest("button,input");
      if (!t) return;
      if (F.customConnectors && (await F.customConnectors.handleListClick(t, () => renderConnections(d)))) return;
      if (t.dataset.tab) setTab(t.dataset.tab);
      if (t.hasAttribute("data-settings-close")) { d.close("cancel"); return; }
      if (t.name === "provider") sub();
      if (t.hasAttribute("data-test-ai")) {
        const out = d.querySelector("[data-ai-test-state]");
        const providerId = f.querySelector("[name=provider]:checked")?.value || "fizz";
        const draft = {
          ...s,
          provider: providerId,
          apiKey: f.apiKey.value.trim(),
          openrouterKey: f.openrouterKey.value.trim(),
          openrouterModel: f.openrouterModel.value.trim() || "z-ai/glm-4.6",
          geminiKey: f.geminiKey.value.trim(),
          geminiModel: f.geminiModel.value.trim() || "gemini-3.8-flash",
          groqKey: f.groqKey.value.trim(),
          groqModel: f.groqModel.value.trim() || "llama-3.3-70b-versatile",
          zaiKey: f.zaiKey.value.trim(),
          zaiBaseUrl: f.zaiBaseUrl.value.trim() || "https://api.z.ai/api/paas/v4",
          zaiModel: f.zaiModel.value.trim() || "glm-4.6",
          requestyKey: f.requestyKey.value.trim(),
          requestyModel: f.requestyModel.value.trim() || "openai/gpt-4o-mini",
          deepseekKey: f.deepseekKey.value.trim(),
          deepseekModel: f.deepseekModel.value.trim() || "deepseek-chat",
          cerebrasKey: f.cerebrasKey.value.trim(),
          cerebrasModel: f.cerebrasModel.value.trim() || "llama-3.3-70b",
          togetherKey: f.togetherKey.value.trim(),
          togetherModel: f.togetherModel.value.trim() || "meta-llama/Llama-3.3-70B-Instruct-Turbo",
          customOpenAIKey: f.customOpenAIKey.value.trim(),
          customOpenAIBaseUrl: f.customOpenAIBaseUrl.value.trim(),
          customOpenAIModel: f.customOpenAIModel.value.trim(),
          model: f.model.value,
        };
        const providerNames = { fizz: "Fizz AI", anthropic: "Anthropic Claude", gemini: "Google Gemini", openrouter: "OpenRouter", groq: "Groq", zai: "Z.AI", requesty: "Requesty AI", deepseek: "DeepSeek", cerebras: "Cerebras", together: "Together AI", "custom-openai": "custom provider" };
        t.disabled = true;
        out.textContent = "Testing the selected provider…";
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 25000);
        try {
          const result = await F.aiStream(draft, {
            system: "You are checking an AI API connection. Reply with exactly FIZZ_OK and no other text.",
            messages: [{ role: "user", content: "Reply with exactly FIZZ_OK." }],
            signal: controller.signal,
            onText: () => {},
          });
          if (!result.text?.trim()) throw new Error("The provider accepted the request but returned no text.");
          out.textContent = `Connected — ${providerNames[providerId] || providerId} returned a response.`;
        } catch (err) {
          const message = err?.name === "AbortError" ? "Test timed out after 25 seconds. Check provider status, model access and API limits." : err?.message === "NO_KEY" ? "Missing API key. Enter it in the selected provider's settings first." : (err?.message || "Unknown connection error.");
          out.textContent = `Connection failed: ${message}`;
        } finally {
          clearTimeout(timeout);
          t.disabled = false;
        }
        return;
      }
      if (t.hasAttribute("data-or-connect")) { ctx.data.settings.provider = "openrouter"; ctx.save(); F.openrouterConnect(); }
      if (t.hasAttribute("data-or-models")) {
        t.textContent = "Loading…";
        try {
          const r = await fetch("https://openrouter.ai/api/v1/models").then((x) => x.json());
          d.querySelector("#or-models").innerHTML = (r.data || []).map((m) => `<option value="${esc(m.id)}">${esc(m.name || m.id)}</option>`).join("");
          t.textContent = `${(r.data || []).length} models loaded`;
        } catch {
          t.textContent = "Couldn't load models";
        }
      }
      if (t.hasAttribute("data-gemini-models")) {
        const key = f.geminiKey.value.trim();
        const out = d.querySelector("[data-gemini-state]");
        if (!key) { out.textContent = "Paste your key first."; return; }
        out.textContent = "Checking your key…";
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(key)}`);
          const j = await r.json();
          if (!r.ok) throw new Error(j.error?.message || `Error ${r.status}`);
          const models = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent") && /gemini/i.test(m.name)).map((m) => m.name.replace(/^models\//, ""));
          d.querySelector("#gemini-models").innerHTML = models.map((m) => `<option value="${esc(m)}"></option>`).join("");
          out.textContent = `Key works — ${models.length} models available.`;
        } catch (err) { out.textContent = `That key didn't work: ${err.message}`; }
      }
      if (t.hasAttribute("data-test-browser")) {
        // Opens a page in the real cloud browser and reports exactly what happened.
        const out = d.querySelector("[data-browser-state]");
        t.disabled = true;
        const started = Date.now();
        const tick = setInterval(() => { out.textContent = `Starting the cloud browser… ${Math.round((Date.now() - started) / 1000)}s (the first time takes about a minute)`; }, 1000);
        try {
          let r = await F.conn.api("/api/browser", { body: { action: "open", url: "https://example.com" }, auth: true });
          while (r.starting && Date.now() - started < 4 * 60_000) { await new Promise((ok) => setTimeout(ok, 4000)); r = await F.conn.api("/api/browser", { body: { action: "open", url: "https://example.com" }, auth: true }); }
          out.textContent = r.starting ? "Still starting after 4 minutes — try again in a minute." : `Works — opened “${r.page?.title || r.page?.url}” in ${Math.round((Date.now() - started) / 1000)}s (${r.engine}).`;
        } catch (err) {
          out.textContent = `Didn't work: ${err.message}${err.status ? ` (${err.status})` : ""}`;
        } finally { clearInterval(tick); t.disabled = false; }
      }
      if (t.hasAttribute("data-tg-link")) {
        const out = d.querySelector("[data-tg-state]");
        try {
          const r = await F.conn.apps.call("telegram", { method: "GET", path: "/getUpdates", query: { limit: 20 } });
          const msg = (r.data?.result || []).map((u) => u.message || u.edited_message).filter(Boolean).at(-1);
          if (!msg) { out.textContent = "No message found — send your bot a message in Telegram, then press Link again."; return; }
          ctx.data.settings.telegramChat = String(msg.chat.id);
          ctx.data.settings.telegramNotify = true;
          ctx.save();
          await F.conn.apps.call("telegram", { method: "POST", path: "/sendMessage", body: { chat_id: msg.chat.id, text: "Fizz DEV is linked. You'll get a message here when Fizz finishes a task or needs you." } });
          out.textContent = `Linked to ${msg.chat.first_name || msg.chat.title || "your chat"} — a test message was sent.`;
        } catch (err) { out.textContent = `Couldn't link: ${err.message}`; }
      }
      if (t.dataset.appSave) {
        const v = d.querySelector(`[data-app-token="${t.dataset.appSave}"]`)?.value.trim();
        if (!v) { F.toast("Paste the token first."); return; }
        t.disabled = true;
        try { const r = await F.conn.apps.connect(t.dataset.appSave, v); F.toast(`Connected${r.account ? ` · ${r.account}` : ""}`); renderConnections(d); } catch (err) { F.toast(err.message); t.disabled = false; }
      }
      if (t.dataset.appOff) {
        try { await F.conn.apps.disconnect(t.dataset.appOff); F.toast("Disconnected"); renderConnections(d); } catch (err) { F.toast(err.message); }
      }
      if (t.dataset.tokenSave) {
        const v = d.querySelector(`[data-token="${t.dataset.tokenSave}"]`)?.value.trim();
        if (!v) { F.toast("Paste the token first."); return; }
        t.disabled = true;
        try {
          const r = await F.conn.connectToken(t.dataset.tokenSave, v);
          const field = d.querySelector(`[data-token="${t.dataset.tokenSave}"]`);
          if (field) field.value = "";
          F.toast(`Connected${r.account ? ` · ${r.account}` : ""}`);
          renderConnections(d);
        } catch (err) {
          F.toast(err.message);
          t.disabled = false;
        }
      }
      if (t.dataset.connect === "shopify") {
        // Each store signs in on its own: ask which one.
        const shop = (prompt("Your Shopify store's address (e.g. my-store or my-store.myshopify.com):", "") || "").trim();
        if (!shop) return;
        if (!/^[a-z0-9][a-z0-9-]*(\.myshopify\.com)?$/i.test(shop.replace(/^https?:\/\//, "").replace(/\/.*$/, ""))) return F.toast("Use the store's myshopify address, like my-store.myshopify.com (Shopify admin → Settings → Domains).");
        return F.conn.connect("shopify", { shop });
      }
      if (t.dataset.connect) {
        try { await F.conn.connect(t.dataset.connect); renderConnections(d); } catch (err) { F.toast(err.message); }
      }
      if (t.dataset.disconnect) {
        try { await F.conn.disconnect(t.dataset.disconnect); F.toast("Disconnected"); renderConnections(d); } catch (err) { F.toast(err.message); }
      }
      // MCP management is temporarily hidden; backend support remains intact.
      if (t.hasAttribute("data-export")) F.download("fizz-export.json", JSON.stringify({ exportedAt: new Date().toISOString(), user: ctx.user, conversations: ctx.data.conversations, projects: ctx.data.projects }, null, 2));
      if (t.hasAttribute("data-signout")) { d.close(); F.auth.signOut(); }
    };
    f.onsubmit = async (e) => {
      if (e.submitter?.value !== "save") return;
      e.preventDefault();
      const name = f.name.value.trim();
      if (ctx.user.legacy && name && name !== ctx.user.name) { F.auth.rename(name); ctx.user.name = name; }
      F.theme.set(f.theme.value);
      Object.assign(s, {
        provider: f.querySelector("[name=provider]:checked")?.value || "fizz",
        openrouterKey: f.openrouterKey.value.trim(),
        openrouterModel: f.openrouterModel.value.trim() || "z-ai/glm-4.6",
        apiKey: f.apiKey.value.trim(),
        geminiKey: f.geminiKey.value.trim(),
        geminiModel: f.geminiModel.value.trim() || "gemini-3.8-flash",
        groqKey: f.groqKey.value.trim(),
        groqModel: f.groqModel.value.trim() || "llama-3.3-70b-versatile",
        zaiKey: f.zaiKey.value.trim(),
        zaiBaseUrl: f.zaiBaseUrl.value.trim() || "https://api.z.ai/api/paas/v4",
        zaiModel: f.zaiModel.value.trim() || "glm-4.6",
        requestyKey: f.requestyKey.value.trim(),
        requestyModel: f.requestyModel.value.trim() || "openai/gpt-4o-mini",
        deepseekKey: f.deepseekKey.value.trim(),
        deepseekModel: f.deepseekModel.value.trim() || "deepseek-chat",
        cerebrasKey: f.cerebrasKey.value.trim(),
        cerebrasModel: f.cerebrasModel.value.trim() || "llama-3.3-70b",
        togetherKey: f.togetherKey.value.trim(),
        togetherModel: f.togetherModel.value.trim() || "meta-llama/Llama-3.3-70B-Instruct-Turbo",
        customOpenAIKey: f.customOpenAIKey.value.trim(),
        customOpenAIBaseUrl: f.customOpenAIBaseUrl.value.trim(),
        customOpenAIModel: f.customOpenAIModel.value.trim(),
        model: f.model.value,
        style: f.style.value,
        instructions: f.instructions.value.trim(),
        memory: f.memory.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 60),
        cloudSync: f.cloudSync.checked,
        reviewChanges: f.reviewChanges.checked,
        autoFixBuilds: f.autoFixBuilds.checked,
        autoVerify: f.autoVerify.checked,
        aiReview: f.aiReview.checked,
        agentSteps: Math.min(200, Math.max(5, Number(f.agentSteps.value) || 40)),
        contextWindow: Number(f.contextWindow.value) >= 2000 ? Math.round(Number(f.contextWindow.value)) : 0,
        autoActions: f.autoActions.checked,
      });
      const badRules = F.perm.readSettings(f);
      if (badRules.length) F.toast(`Not a rule, so it was left out: ${badRules.slice(0, 3).join(", ")}. Write kind:pattern, e.g. run:npm test`);
      if (s.cloudSync) F.sync?.now();
      ctx.save();
      d.close();
      F.toast(ctx.user.rid ? "Settings saved to your RanEddie ID" : "Settings saved");
      ctx.onSaved?.();
    };
    d.showModal();
    // Open without a focus ring on the first tab (keyboard users still Tab into it).
    const body = d.querySelector(".dlg-body");
    body.tabIndex = -1;
    body.focus();
  }

  /** Call on page load: finishes an OpenRouter sign-in redirect if present. */
  // Fizz and Fizz DEV share one page, so the redirect is processed once and every app is told.
  let redirectRun = null;
  function handleRedirects(ctx) {
    redirectRun ||= processRedirects(ctx);
    redirectRun.then((key) => { if (key) ctx.onSaved?.(); });
  }
  async function processRedirects(ctx) {
    let key = null;
    try {
      key = await F.openrouterFinish();
      if (key) {
        Object.assign(ctx.data.settings, { provider: "openrouter", openrouterKey: key });
        ctx.save();
        F.toast("OpenRouter connected");
      }
    } catch (e) {
      F.toast(e.message);
    }
    const u = new URL(location.href);
    const ok = u.searchParams.get("connected");
    const bad = u.searchParams.get("connect_error");
    const reason = u.searchParams.get("reason");
    if (ok || bad) {
      ["connected", "connect_error", "reason"].forEach((k) => u.searchParams.delete(k));
      history.replaceState(null, "", u.pathname + u.search + u.hash);
      F.toast(ok ? `${ok[0].toUpperCase() + ok.slice(1)} connected` : `Couldn't connect ${bad}${reason ? `: ${reason}` : ""}. Please try again.`);
      F.serverStatus(true);
    }
    return key;
  }

  F.settings = { open, handleRedirects };
})();
