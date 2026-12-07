# Work MacBook (Apple Silicon)
{...}: {
  imports = [
    ../../modules/darwin/base.nix
    ../../modules/darwin/cobra-router.nix
    ../../modules/darwin/remote-mode.nix
    ../../modules/darwin/rex.nix
  ];

  nixpkgs.hostPlatform = "aarch64-darwin";

  networking.hostName = "greptile-mac";

  users.users.chun.home = "/Users/chun";
  system.primaryUser = "chun";

  homebrew.taps = ["anomalyco/tap"]; # Hex

  homebrew.casks = [
    # Window automation (PaperWM is configured through Home Manager)
    "hammerspoon"
    "codexbar" # Native Claude and Codex usage menu

    # Editors / Terminals
    "cursor"
    "devin-desktop" # Devin Desktop IDE; CLI comes from ai.nix
    "ghostty"
    "kitty"
    "visual-studio-code"

    # Browsers
    "vivaldi"
    "zen"

    # Work
    "orbstack" # Docker runtime
    "postman"
    "zoom"
    # Slack and Tailscale are installed by company MDM (Iru); don't let brew fight it.

    # Personal
    "discord"
    "anomalyco/tap/hex" # Local voice dictation
    "localsend"
    "spotify"
    "t3-code"
    "telegram"
  ];

  system.stateVersion = 6;
}
