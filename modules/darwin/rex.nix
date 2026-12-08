# Superlogical Rex: the Mac app (pkgs/rex-app) plus the `rex` CLI, terminfo
# entry and ssh guard from the upstream flake. The app runs the server, so
# services.rex stays off (upstream refuses it on macOS).
{
  config,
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
    <!-- Mirrors "rex skill setup" output; managed by modules/darwin/rex.nix. -->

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
  # Rex terminals put the app's own CLI first through REX_BIN_DIR. nix-darwin
  # resets PATH in every shell, so re-add it (upstream's documented snippet).
  environment.interactiveShellInit = ''
    if [ -n "$REX_BIN_DIR" ]; then
      export PATH="$REX_BIN_DIR:$PATH"
    fi
  '';

  # The ssh guard stops ssh from sending TERM=xterm-rex to hosts without the
  # entry. ~/.ssh/config is hand-managed (OrbStack), so install it system-wide;
  # macOS includes ssh_config.d before any Host block, like the Linux packages.
  environment.etc."ssh/ssh_config.d/50-rex.conf".source = "${rex}/share/rex/ssh_config.d/50-rex.conf";

  home-manager.users.${config.system.primaryUser} = {lib, ...}: {
    imports = [inputs.rex.homeManagerModules.default];

    programs.rex = {
      enable = true;
      package = rex;
      # Installed system-wide above instead of through programs.ssh.
      sshGuard = false;
      config = ../../config/rex/init.lua;
    };

    # Rex doesn't watch init.lua; reload it when a running server is reachable.
    home.activation.rexConfigReload = lib.hm.dag.entryAfter ["linkGeneration"] ''
      if ${rex}/bin/rex --autostart=false server status >/dev/null 2>&1; then
        run ${rex}/bin/rex --autostart=false config reload || true
      fi
    '';

    # Home Manager links it into ~/Applications/Home Manager Apps.
    home.packages = [pkgs.rex-app];

    # Agent skill and SessionStart hooks (see agentSkill above). Codex asks
    # once before running a new hook: approve it with /hooks.
    home.file.".claude/skills/rex".source = agentSkill;
    home.file.".agents/skills/rex".source = agentSkill;
    programs.claude-code.settings.hooks.SessionStart = [{hooks = [(sessionStartHook "claude")];}];
    programs.codex.hooks.SessionStart = [{hooks = [(sessionStartHook "codex")];}];

    programs.zsh.initContent = ''
      # rhome: the long-lived Rex sessions that replace tmux's `main` session.
      rhome() {
        local existing label dir
        existing=$(rex ls --json | jq -r '.sessions[].label')
        for spec in dotnix:$HOME/repo/dotnix greptilia:$HOME/repo/greptilia ops:$HOME/repo/greptilia; do
          label=''${spec%%:*} dir=''${spec#*:}
          grep -qxF "$label" <<<"$existing" || rex new "$label" --cwd "$dir" >/dev/null
        done
        grep -qxF herald <<<"$existing" || rex new herald --cwd "$HOME" --keep-open -- herald >/dev/null
        echo "Rex sessions ready: dotnix greptilia ops herald (Cmd+K to switch)"
      }

      # rwt: open a T3 worktree in its own Rex session, nvim above a shell.
      rwt() {
        local dir label
        local -a dirs=("$HOME"/.t3/worktrees/*/*(/Nom))
        (( ''${#dirs} )) || { echo "No T3 worktrees under ~/.t3/worktrees" >&2; return 1; }
        dir=$(print -rl -- $dirs | fzf --prompt='worktree> ' --query="''${1:-}" --select-1) || return
        label=''${dir:t}
        if rex ls --json | jq -e --arg l "$label" '.sessions[] | select(.label == $l)' >/dev/null; then
          echo "Rex session $label already exists (Cmd+K to switch)"
          return
        fi
        rex new "$label" --cwd "$dir" -- nvim >/dev/null
        rex split -s "$label" --split=below --ratio 30 --cwd "$dir" >/dev/null
        echo "Opened Rex session $label (Cmd+K to switch)"
      }
    '';
  };
}
