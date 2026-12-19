# Shared setup for every Mac (greptile-mac, mac-mini). Each host sets only its
# hostname and user, so the Macs stay identical.
{
  config,
  inputs,
  ...
}: {
  imports = [
    ./base.nix
    ./cobra-router.nix
    ./remote-mode.nix
    ./rex.nix
  ];

  nixpkgs.hostPlatform = "aarch64-darwin";

  home-manager.users.${config.system.primaryUser}.imports = [
    ../home/base.nix
    ../home/wakatime.nix

    ../home/darwin.nix
    ../home/greptile.nix
    inputs.dotnix-private.homeModules.darwin
  ];

  homebrew.taps = ["anomalyco/tap"]; # Hex

  homebrew.casks = [
    # Window automation (PaperWM is configured through Home Manager)
    "hammerspoon"
    "codexbar" # Native Claude and Codex usage menu
    "raycast" # Launcher; configured in modules/home/raycast.nix

    # Editors / Terminals
    "antigravity" # Google Antigravity agent manager
    "antigravity-ide" # Google Antigravity IDE
    "antigravity-cli" # Google Antigravity CLI (agy)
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
}
