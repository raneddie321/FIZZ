/* The Fizz Android app's link to Fizz: it loads this page out of sight and asks it for what lives in the browser
   code — the RanEddie ID session token for Fizz's API, the signed-in profile, and Fizz Code's instructions (the
   same handbook the website sends) — so the app's own screens use the same account, projects and brain.
   The app calls FizzBridge.call(id, method, argsJson) and gets the answer through FizzAndroid.result(id, json). */
(function () {
  "use strict";
  const F = window.FIZZ;
  const C = F.agentCore;

  // The tools the cloud runner can run on its own (anything else is done by the app).
  const TOOLS = [
    "<fizz-run>npm test</fizz-run> runs a shell command in the project's folder in the cloud sandbox and returns its output and exit code.",
    "<fizz-search>query</fizz-search> searches the web; <fizz-fetch url=\"https://…\"/> reads a page.",
    "<fizz-tree path=\"src\" depth=\"3\"/> lists the files under a folder as a tree (path and depth are optional).",
    "<fizz-grep pattern=\"function\\s+render\" path=\"src\" glob=\"*.js\"/> finds lines in the project's files (path:line: text).",
    "<fizz-read path=\"src/app.js\" lines=\"120-260\"/> shows part of a file with line numbers; change it with <fizz-edit> using text copied from what you read.",
    "<fizz-symbols path=\"src/app.js\"/> gives a file's outline with line numbers.",
  ].join("\n");

  function systemPrompt({ mode = "build", text = "", repo = "", branch = "", user = "" } = {}) {
    const brain = F.brain ? F.brain.compose({ text, history: text, files: {}, mode: mode === "chat" ? "ask" : mode }).text : "";
    if (mode === "chat") {
      return `You are Fizz, a helpful AI assistant made by RanEddie. ${user ? `The user's name is ${user}. ` : ""}Today is ${new Date().toDateString()}. Reply in the user's language, clearly and concisely, with Markdown when it helps.`;
    }
    return [
      brain,
      `# THIS SESSION\nFizz Code in the Fizz app${user ? ` for ${user}` : ""}. Today is ${new Date().toDateString()}. ${repo ? `The GitHub repository ${repo}${branch ? ` (branch ${branch})` : ""} is checked out in the cloud sandbox: the project root is the repository root.` : ""} The user may be on a phone: keep prose short.`,
      "BUILD MODE. Your output is executed, not just displayed. Start with a task list:\n<fizz-plan>\n- [ ] first task (file)\n</fizz-plan>\nLook around with the tools before changing code. New files: <fizz-file path=\"relative/path.ext\">complete file</fizz-file>. Changes: <fizz-edit path=\"relative/path.ext\">\n<<<<<<< SEARCH\nexact existing lines\n=======\nreplacement lines\n>>>>>>> REPLACE\n</fizz-edit>. No placeholders. HARD RULES: every reply either writes files / calls a tool, or ends the task with <fizz-done>; never say you will do something — do it in the same reply; after editing, run the project's tests or build; if something fails, read the error, fix the cause and try again. When complete, repeat the plan with tasks marked [x], then <fizz-done>what changed, how you checked it, anything left</fizz-done>. Never push, deploy or delete anything: the user does that from the app.",
      `TOOLS (they run after your files are written; you get the results in the next message):\n${TOOLS}`,
    ].filter(Boolean).join("\n\n");
  }

  const methods = {
    token: () => F.rid?.token() ?? null,
    // The app signed in in a browser tab: make this session from the one-time ticket the server gave it.
    useTicket: async ({ ticket }) => {
      const clerk = await F.rid.load();
      if (!clerk) throw new Error("RanEddie ID isn't available.");
      const si = await clerk.client.signIn.create({ strategy: "ticket", ticket });
      if (si.status !== "complete" || !si.createdSessionId) throw new Error("The sign-in ticket wasn't accepted. Try again.");
      await clerk.setActive({ session: si.createdSessionId });
      return (await F.rid.reconcile()) || null;
    },
    signOut: async () => { const clerk = await F.rid.load(); await clerk?.signOut(); F.auth.setRid?.(null); return true; },
    profile: async () => (await F.rid?.reconcile()) || null,
    status: () => F.serverStatus(true),
    systemPrompt: (args) => systemPrompt(args),
    nextStep: (args) => C.nextStep(args),
  };
  window.FizzBridge = {
    async call(id, method, argsJson) {
      let out;
      try { out = { ok: true, value: await methods[method](JSON.parse(argsJson || "{}")) }; }
      catch (e) { out = { ok: false, error: String(e?.message || e) }; }
      window.FizzAndroid?.result(String(id), JSON.stringify(out));
    },
  };
  window.FizzAndroid?.ready?.();
})();
