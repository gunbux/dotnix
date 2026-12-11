# macOS-specific home configuration
# Desktop services live here; other GUI apps use the host's Homebrew casks.
{pkgs, ...}: {
  imports = [
    ./darwin-desktop.nix
    ./raycast.nix
  ];

  # No Homebrew cask exists; the Nix package is the signed release bundle
  # (modules/home/capy.nix).
  capy.app.enable = true;

  # Spotlight and Launchpad skip symlinked apps, so copy Nix-installed apps
  # (Capy, Rex, Stats, Zed) into ~/Applications/Home Manager Apps instead.
  targets.darwin = {
    copyApps.enable = true;
    linkApps.enable = false;
  };

  # The Darwin package wraps wg-quick with wireguard-go on PATH.
  # Keep VPN configs containing private keys outside the Nix store.
  # Tailscale.app (from MDM) keeps its CLI inside the bundle; put it on PATH.
  home.packages = [
    pkgs.wireguard-tools
    (pkgs.writeShellScriptBin "tailscale" ''exec /Applications/Tailscale.app/Contents/MacOS/Tailscale "$@"'')
  ];

  # Ghostty Config
  home.file.".config/ghostty" = {
    source = ../../config/ghostty;
    recursive = true;
    force = true;
  };
}
