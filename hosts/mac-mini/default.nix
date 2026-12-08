# Mac mini (Apple Silicon), set up to match greptile-mac
{...}: {
  imports = [../../modules/darwin/workstation.nix];

  networking.hostName = "mac-mini";

  users.users.chunyu.home = "/Users/chunyu";
  system.primaryUser = "chunyu";

  # Rex's own Tailscale node, signed in to the personal tailnet, so fw12 reaches
  # this Mac while its OS Tailscale stays on the work tailnet.
  dotnix.rex.tailscale.enable = true;

  system.stateVersion = 6;
}
