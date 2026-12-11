# Rex on NixOS: your account's Rex setup (modules/home/rex.nix), the ssh guard,
# a Rex server that runs from boot, and a reverse link to the Mac mini.
{
  inputs,
  pkgs,
  ...
}: let
  rex = inputs.rex.packages.${pkgs.stdenv.hostPlatform.system}.rex;

  # The mini's OS stays on the work tailnet, so it can't reach this machine.
  # This machine reaches the mini's Rex node on the personal tailnet, and
  # forwards a socket on the mini back to this server. The mini adds it with
  # `rex hosts add fw12 unix:///Users/chunyu/.rex-fw12.sock`. Needs the `mini`
  # host on this machine: `rex hosts add mini https://mac-mini-rex.<tailnet>.ts.net`.
  miniLink = pkgs.writeShellScript "rex-mini-link" ''
    set -eu
    rex=${rex}/bin/rex
    $rex -S mini ls --json | ${pkgs.jq}/bin/jq -e '.sessions[] | select(.label == "fw12-link")' >/dev/null \
      || $rex -S mini new fw12-link >/dev/null
    exec $rex -S mini forward new -s fw12-link -R "~/.rex-fw12.sock:$XDG_RUNTIME_DIR/rex/server.sock"
  '';
in {
  # The ssh guard stops ssh from sending TERM=xterm-rex to hosts without the entry.
  programs.ssh.extraConfig = ''
    Include ${rex}/share/rex/ssh_config.d/50-rex.conf
  '';

  # Keeps chun's user services, the Rex server and the mini link, running
  # without a login.
  users.users.chun.linger = true;

  home-manager.users.chun = {
    imports = [./home/rex.nix];

    services.rex.enable = true;

    systemd.user.services.rex-mini-link = {
      Unit = {
        Description = "Reverse Rex link so the Mac mini reaches this machine";
        Requires = ["rex.service"];
        After = ["rex.service"];
      };
      Service = {
        ExecStart = "${miniLink}";
        Restart = "always";
        RestartSec = 30;
      };
      Install.WantedBy = ["default.target"];
    };
  };
}
