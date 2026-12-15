# Command Line Applications
{
  lib,
  pkgs,
  inputs,
  ...
}: let
  kernel-mail-summary = pkgs.writeShellApplication {
    name = "kernel-mail-summary";
    runtimeInputs = with pkgs; [coreutils curl jq];
    text = builtins.readFile ../../config/mutt/kernel-mail-summary.sh;
  };
  mutt-help = pkgs.writeShellApplication {
    name = "mutt-help";
    runtimeInputs = with pkgs; [bat];
    text = ''
      bat --plain --language markdown --paging always ${../../config/mutt/CHEATSHEET.md}
    '';
  };
in {
  home.packages = with pkgs;
    [
      bat
      btop
      cheat
      commitizen
      delta
      docker
      dog
      duf
      dust
      eza
      fd
      fzf
      gping
      iperf
      jq
      kernel-mail-summary
      lnav
      lsd
      mcfly
      ncdu
      nh
      nix-output-monitor
      nmap
      pokego
      presenterm
      ripgrep
      rsync
      starship
      sops
      termshark
      tldr
      tmux
      mutt-help
      unrar
      unzip
      wget
      xz
      zip
      zoxide
      zstd
    ]
    # Linux-only
    ++ lib.optionals stdenv.hostPlatform.isLinux [
      bpftools
      elfutils
      impala
      inputs.torlink.packages.${pkgs.stdenv.hostPlatform.system}.default
    ];

  # Mutt Configs
  home.file.".config/mutt/" = {
    source = ../../config/mutt;
    recursive = true;
  };

  programs.zsh = {
    enable = true;
    defaultKeymap = "emacs";
    autosuggestion.enable = true;
    enableCompletion = true;
    autocd = true;
    plugins = [
      {
        name = "zsh-nix-shell";
        file = "nix-shell.plugin.zsh";
        src = pkgs.fetchFromGitHub {
          owner = "chisui";
          repo = "zsh-nix-shell";
          rev = "v0.8.0";
          sha256 = "1lzrn0n4fxfcgg65v0qhnj7wnybybqzs4adz7xsrkgmcsr0ii8b7";
        };
      }
    ];
    oh-my-zsh = {
      enable = true;
      plugins = [
        "zoxide"
        "fzf"
      ];
    };

    initContent = ''
      # Only greet real terminals: desktop apps read PATH from `zsh -ilc` stdout
      if [[ -t 1 ]]; then pokego --no-title -r 1-6; fi
      # Set OPENROUTER_API_KEY from sops secret
      if [ -f "/run/secrets/openrouter_api_key" ]; then
        export OPENROUTER_API_KEY=$(cat "/run/secrets/openrouter_api_key")
      fi

      # Set CLAUDE_CODE_OAUTH_TOKEN from sops secret (avoids re-login every 8-24h)
      if [ -f "/run/secrets/claude_code_oauth_token" ]; then
        export CLAUDE_CODE_OAUTH_TOKEN=$(cat "/run/secrets/claude_code_oauth_token")
      fi

      # Skip tmux inside Rex (it keeps sessions itself), T3 Code panes, and Capy
      # terminals: Capy replays its output buffer on tab switch, so the terminal
      # answers tmux's old queries again and the replies land in the shell.
      if [[ -z "$TMUX" && -z "$REX_BLOCK" && "$TERM_PROGRAM" != t3code && "$TERM_PROGRAM" != capy && -t 0 && -t 1 ]]; then tmux; fi

      # cd into the repo/worktree lazygit was in when it quit
      lg() {
        export LAZYGIT_NEW_DIR_FILE=~/.lazygit/newdir
        lazygit "$@"
        if [ -f "$LAZYGIT_NEW_DIR_FILE" ]; then
          cd "$(cat "$LAZYGIT_NEW_DIR_FILE")"
          rm -f "$LAZYGIT_NEW_DIR_FILE" >/dev/null
        fi
      }
    '';

    shellAliases = {
      c = "clear";
      l = "eza -lh --icons=auto";
      ls = "eza --icons=auto";
      ll = "eza -lha --icons=auto --sort=name --group-directories-first";
      ld = "eza -lhD --icons=auto";
      gmail = "MAILBOX=gmail neomutt";
      lmail = "MAILBOX=chunyu neomutt";
    };
  };

  # Shell Config
  programs.starship = {
    enable = true;
    enableBashIntegration = true;
    enableZshIntegration = true;
  };

  # Direnv Config
  programs.direnv = {
    enable = true;
    nix-direnv.enable = true;
  };
}
