# Work MacBook (Apple Silicon)
{...}: {
  imports = [../../modules/darwin/workstation.nix];

  networking.hostName = "greptile-mac";

  users.users.chun.home = "/Users/chun";
  system.primaryUser = "chun";

  system.stateVersion = 6;
}
