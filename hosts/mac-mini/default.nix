# Mac mini (Apple Silicon), set up to match greptile-mac
{...}: {
  imports = [../../modules/darwin/workstation.nix];

  # Always-on box: Captain watches run kubectl and pup here, and the Mini went
  # offline 17 times in one day (12-08) when it slept. The display may sleep.
  power.sleep.computer = "never";
  power.restartAfterPowerFailure = true;

  networking.hostName = "mac-mini";

  users.users.chunyu.home = "/Users/chunyu";
  system.primaryUser = "chunyu";

  # Rex's own Tailscale node, signed in to the personal tailnet, so fw12 reaches
  # this Mac while its OS Tailscale stays on the work tailnet.
  dotnix.rex.tailscale.enable = true;

  home-manager.users.chunyu.imports = [./bluebubbles-tunnel.nix];

  system.stateVersion = 6;
}
