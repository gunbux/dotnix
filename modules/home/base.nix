# home-manager configurations
# Ideally, OS-agnostic configurations should go here.
{
  config,
  pkgs,
  lib,
  inputs,
  ...
}: {
  imports = [
    ./ai.nix
    ./cli.nix
    ./dev.nix
    ./git.nix
    ./kitty.nix
    ./kubernetes.nix
    ./neovim.nix
    ./prview.nix
    ./tmux.nix
    ./zed.nix
  ];

  # Let Home Manager install & manage itself
  programs.home-manager.enable = true;

  # Base config for Home Manager
  # The NixOS and nix-darwin modules override these with the system user.
  home.username = lib.mkDefault "chun";
  home.homeDirectory = lib.mkDefault (
    if pkgs.stdenv.hostPlatform.isDarwin
    then "/Users/chun"
    else "/home/chun"
  );
  home.stateVersion = lib.mkForce "23.05";
}
