# Mac mini (Apple Silicon), set up to match greptile-mac
{...}: {
  imports = [../../modules/darwin/workstation.nix];

  networking.hostName = "mac-mini";

  users.users.chunyu.home = "/Users/chunyu";
  system.primaryUser = "chunyu";

  system.stateVersion = 6;
}
