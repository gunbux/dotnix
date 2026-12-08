# Superlogical Rex on the Macs: the app (pkgs/rex-app), which runs the server,
# and the ssh guard. Your account's Rex setup is in modules/home/rex.nix.
# services.rex stays off (upstream refuses it on macOS).
{
  config,
  inputs,
  lib,
  pkgs,
  ...
}: let
  rex = inputs.rex.packages.${pkgs.stdenv.hostPlatform.system}.rex;
  cfg = config.dotnix.rex.tailscale;
in {
  options.dotnix.rex.tailscale = {
    enable = lib.mkEnableOption "the app server's own Tailscale node, turned on again after each restart";
    hostname = lib.mkOption {
      type = lib.types.str;
      default = "${config.networking.hostName}-rex";
      description = "Tailnet device name of the node. Node state is kept by name, so a new name is a new node.";
    };
  };

  config = {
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

    home-manager.users.${config.system.primaryUser} = {
      imports = [../home/rex.nix];

      # Home Manager links it into ~/Applications/Home Manager Apps.
      home.packages = [pkgs.rex-app];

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

    # The app starts its server without --tailscale, and `rex server tailscale on`
    # lasts only until that server restarts. Turn the node on again at login and
    # every 5 minutes; `on` is a no-op while the node runs. The first run prints
    # a sign-in link in `rex server status`.
    launchd.user.agents.rex-tailscale = lib.mkIf cfg.enable {
      serviceConfig = {
        ProgramArguments = ["${rex}/bin/rex" "--autostart=false" "server" "tailscale" "on" "--hostname" cfg.hostname];
        RunAtLoad = true;
        StartInterval = 300;
      };
    };
  };
}
