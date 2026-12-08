# Rex for your own account, on every machine: the `rex` CLI, init.lua, the
# agent skill and the SessionStart hooks. modules/darwin/rex.nix adds the Mac
# app, and modules/rex.nix adds the NixOS side.
{
  inputs,
  lib,
  pkgs,
  ...
}: let
  rex = inputs.rex.packages.${pkgs.stdenv.hostPlatform.system}.rex;

  # What `rex skill setup` installs, kept in Nix because Home Manager owns the
  # agents' settings. The skill is a stub that asks the installed `rex` for its
  # guide, so it follows Rex upgrades. `rex` resolves through PATH, which puts
  # the app's own CLI first inside Rex terminals.
  agentSkill = pkgs.writeTextDir "SKILL.md" ''
    ---
    name: rex
    description: Use the rex CLI to manage Rex sessions, open tabs, arrange panes, run commands, inspect terminal output, and control connected Rex apps.
    metadata:
      rex-stub: "2"
    ---
    <!-- Mirrors "rex skill setup" output; managed by modules/home/rex.nix. -->

    Run `rex __internal skill --feature-session-naming=false` and follow the guide it prints. The guide comes from
    the installed Rex CLI, so it describes the commands available in that version.

    If the command fails, the installed Rex version predates the guide. Start with
    `rex whoami --json`, then use `rex --help` and `rex COMMAND --help`.
  '';
  sessionStartHook = agent:
    {
      type = "command";
      command = "/bin/sh -c 'rex __internal session-start --agent ${agent} --feature-session-naming=false 2>/dev/null || true'";
      timeout = 5;
    }
    // lib.optionalAttrs (agent == "codex") {statusMessage = "Loading Rex terminal context";};
in {
  imports = [inputs.rex.homeManagerModules.default];

  programs.rex = {
    enable = true;
    package = rex;
    # ~/.ssh/config is hand-managed, so the system modules install the guard.
    sshGuard = false;
    config = ../../config/rex/init.lua;
  };

  # Rex doesn't watch init.lua; reload it when a running server is reachable.
  home.activation.rexConfigReload = lib.hm.dag.entryAfter ["linkGeneration"] ''
    if ${rex}/bin/rex --autostart=false server status >/dev/null 2>&1; then
      run ${rex}/bin/rex --autostart=false config reload || true
    fi
  '';

  # Agent skill and SessionStart hooks (see agentSkill above). Codex asks
  # once before running a new hook: approve it with /hooks.
  home.file.".claude/skills/rex".source = agentSkill;
  home.file.".agents/skills/rex".source = agentSkill;
  programs.claude-code.settings.hooks.SessionStart = [{hooks = [(sessionStartHook "claude")];}];
  programs.codex.hooks.SessionStart = [{hooks = [(sessionStartHook "codex")];}];
}
