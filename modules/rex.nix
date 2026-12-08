# Rex on NixOS: your account's Rex setup (modules/home/rex.nix) plus the ssh
# guard. Other machines reach this one with `rex -S ssh://chun@HOST`, which
# starts chun's own server on demand, so services.rex stays off.
{
  inputs,
  pkgs,
  ...
}: let
  rex = inputs.rex.packages.${pkgs.stdenv.hostPlatform.system}.rex;
in {
  # The ssh guard stops ssh from sending TERM=xterm-rex to hosts without the entry.
  programs.ssh.extraConfig = ''
    Include ${rex}/share/rex/ssh_config.d/50-rex.conf
  '';

  home-manager.users.chun.imports = [./home/rex.nix];
}
